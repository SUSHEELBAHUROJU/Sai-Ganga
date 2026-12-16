import { isoDateFromDate, todayISODate } from './date'

/**
 * When a production or recycling run happened: start and end, each a local
 * date and time. Stored as wall-clock timestamps ("2026-12-15T20:00") so they
 * compare directly with the plain dates used everywhere else; the stock check
 * splits a run that straddles a count by time.
 */
export type RunTime = {
  startDate: string
  startTime: string
  endDate: string
  endTime: string
}

/** Longest run the database accepts. */
export const MAX_RUN_DAYS = 31

const LAST_TIMES_KEY = 'sai-ganga:last-run-times'
const DEFAULT_TIMES = { start: '08:00', end: '20:00' }

export function addDaysISO(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`)
  d.setDate(d.getDate() + days)
  return isoDateFromDate(d)
}

function lastTimes(): { start: string; end: string } {
  try {
    const saved = JSON.parse(localStorage.getItem(LAST_TIMES_KEY) ?? 'null')
    if (saved && /^\d{2}:\d{2}$/.test(saved.start) && /^\d{2}:\d{2}$/.test(saved.end)) return saved
  } catch {
    // Fall through to the default shift.
  }
  return DEFAULT_TIMES
}

/** Next entry starts from the shift times used last. */
export function rememberRunTimes(run: RunTime) {
  try {
    localStorage.setItem(LAST_TIMES_KEY, JSON.stringify({ start: run.startTime, end: run.endTime }))
  } catch {
    // Private mode / storage full: the default shift is fine.
  }
}

/** A run starting on `startDate` at the last-used times; overnight when the end time is earlier. */
export function defaultRun(startDate: string): RunTime {
  const { start, end } = lastTimes()
  return { startDate, startTime: start, endDate: end <= start ? addDaysISO(startDate, 1) : startDate, endTime: end }
}

/** Keeps the run's length when its start date moves. */
export function moveRunStart(run: RunTime, startDate: string): RunTime {
  const gap = Math.round(
    (new Date(`${run.endDate}T00:00:00`).getTime() - new Date(`${run.startDate}T00:00:00`).getTime()) / 86_400_000,
  )
  return { ...run, startDate, endDate: addDaysISO(startDate, gap) }
}

export function runTimestamps(run: RunTime): { started_at: string; ended_at: string } {
  return { started_at: `${run.startDate}T${run.startTime}`, ended_at: `${run.endDate}T${run.endTime}` }
}

export function runHours(run: RunTime): number {
  const { started_at, ended_at } = runTimestamps(run)
  return (new Date(ended_at).getTime() - new Date(started_at).getTime()) / 3_600_000
}

/** What is wrong with a run, in words, or null when it can be saved. */
export function runProblem(run: RunTime): string | null {
  if (!run.startDate || !run.startTime) return 'Enter when production started'
  if (!run.endDate || !run.endTime) return 'Enter when production ended'
  if (run.endDate > todayISODate()) return 'Production can’t end on a future date'
  const hours = runHours(run)
  if (!Number.isFinite(hours) || hours <= 0) return 'End time must be after the start time'
  if (hours > MAX_RUN_DAYS * 24) return `A run can be at most ${MAX_RUN_DAYS} days long`
  return null
}

/** A stored run back into form fields; null for entries saved without times. */
export function runFromTimestamps(startedAt: string | null, endedAt: string | null): RunTime | null {
  if (!startedAt || !endedAt) return null
  const [startDate, start] = startedAt.split('T')
  const [endDate, end] = endedAt.split('T')
  return { startDate, startTime: start.slice(0, 5), endDate, endTime: end.slice(0, 5) }
}

export function formatClock(time: string): string {
  const [h, m] = time.split(':').map(Number)
  const suffix = h >= 12 ? 'PM' : 'AM'
  const hour = h % 12 === 0 ? 12 : h % 12
  return `${hour}:${String(m).padStart(2, '0')} ${suffix}`
}

function formatDay(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

/** "8:00 AM – 8:00 PM", or with dates when the run crosses midnight. */
export function formatRun(startedAt: string | null, endedAt: string | null): string | null {
  const run = runFromTimestamps(startedAt, endedAt)
  if (!run) return null
  if (run.startDate === run.endDate) return `${formatClock(run.startTime)} – ${formatClock(run.endTime)}`
  return `${formatDay(run.startDate)} ${formatClock(run.startTime)} – ${formatDay(run.endDate)} ${formatClock(run.endTime)}`
}

export function formatHours(hours: number): string {
  const whole = Math.floor(hours)
  const minutes = Math.round((hours - whole) * 60)
  return minutes ? `${whole} h ${minutes} min` : `${whole} h`
}

/** Two runs share some time. */
export function runsOverlap(
  a: { started_at: string | null; ended_at: string | null },
  b: { started_at: string; ended_at: string },
): boolean {
  if (!a.started_at || !a.ended_at) return false
  return a.started_at.slice(0, 16) < b.ended_at && b.started_at < a.ended_at.slice(0, 16)
}
