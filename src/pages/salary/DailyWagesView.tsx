import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCheck, Users } from 'lucide-react'
import { EmptyState, LoadingState } from '../../components/States'
import { useSetAttendance, salaryErrorMessage, type SalaryWorker } from '../../hooks/useSalary'
import { todayISODate } from '../../lib/date'
import { formatRupees } from '../../lib/format'
import { inPeriod, periodDates, sumMoney, weekdayShort, type AttendanceStatus, type Period } from '../../lib/salary'
import { useToast } from '../../lib/toast'
import { WorkerFormModal } from './WorkerFormModal'
import { buildDailyWageRegister, dayShort, summarizeWorkerPeriod, wageWeekLabel, workersForPeriods } from './salaryData'
import {
  ListHeader,
  PresentAbsentButtons,
  SharePdfButton,
  ShowRemovedToggle,
  ToPayHero,
  WeekNav,
  WorkerCard,
} from './shared'
import { loadPdf, useSalaryRange } from './salaryHelpers'
import { workerPath } from './salaryUrl'

const DOT: Record<'present' | 'absent' | 'none', string> = {
  present: 'bg-green-600',
  absent: 'bg-red-500',
  none: 'bg-slate-200 dark:bg-slate-700',
}

/**
 * Daily wage workers, one week at a time. Pick a day on the strip, then
 * tap Present or Absent beside each name — one tap per person. The dots
 * under a name show the whole week at a glance.
 */
export function DailyWagesView({ week, onWeekChange }: { week: Period; onWeekChange: (p: Period) => void }) {
  const navigate = useNavigate()
  const today = todayISODate()
  const [showRemoved, setShowRemoved] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [pickedDay, setPickedDay] = useState<string | null>(null)
  const { workers, data, isLoading } = useSalaryRange(week.start, week.end)
  const setAttendance = useSetAttendance()
  const { showToast } = useToast()

  // Today when looking at this week, else its Sunday — unless a day was picked in this week.
  const day = pickedDay && inPeriod(pickedDay, week) ? pickedDay : inPeriod(today, week) ? today : week.start
  const days = periodDates(week)

  const rows = useMemo(() => {
    if (!workers || !data) return []
    const listed = workersForPeriods(workers, 'daily_wage', [week], data)
    const extra = showRemoved ? workers.filter((w) => w.category === 'daily_wage' && !listed.includes(w)) : []
    return [...listed, ...extra].map((w) => summarizeWorkerPeriod(w, week, data))
  }, [workers, data, week, showRemoved])

  const marks = useMemo(() => {
    const m = new Map<string, AttendanceStatus>()
    for (const a of data?.attendance ?? []) m.set(`${a.worker_id}:${a.att_date}`, a.status)
    return m
  }, [data])

  function save(changes: { worker_id: string; att_date: string; status: AttendanceStatus | null }[]) {
    if (changes.length === 0) return
    setAttendance.mutate(changes, {
      onError: (err) => showToast(salaryErrorMessage(err, 'Could not save attendance'), 'error'),
    })
  }

  function mark(worker: SalaryWorker, status: AttendanceStatus | null) {
    save([{ worker_id: worker.id, att_date: day, status }])
  }

  /** Everyone not yet marked on the chosen day becomes Present — the usual case, in one tap. */
  function markAllPresent() {
    const changes = rows
      .filter((r) => r.worker.is_active && !marks.has(`${r.worker.id}:${day}`))
      .map((r) => ({ worker_id: r.worker.id, att_date: day, status: 'present' as const }))
    if (changes.length === 0) return showToast('Everyone is already marked for this day')
    save(changes)
    showToast(`${changes.length} marked present for ${dayShort(day)}`)
  }

  const markedOnDay = rows.filter((r) => marks.has(`${r.worker.id}:${day}`)).length
  const presentOnDay = rows.filter((r) => marks.get(`${r.worker.id}:${day}`) === 'present').length
  const label = `Week ${wageWeekLabel(week, true)}`

  return (
    <div className="space-y-4">
      <WeekNav week={week} onChange={onWeekChange} category="daily_wage" />

      {isLoading || !data || !workers ? (
        <LoadingState />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No daily wage workers yet"
          hint="Add the workers you pay by the day, with their daily wage. Then mark who came each day."
          actionLabel="Add Worker"
          onAction={() => setAddOpen(true)}
        />
      ) : (
        <>
          <ToPayHero
            title="To pay daily wages"
            toPay={sumMoney(rows.map((r) => r.payment.pending))}
            earned={sumMoney(rows.map((r) => r.payment.payable))}
            paid={sumMoney(rows.map((r) => r.payment.paid))}
            extra={`Pay day: ${new Date(`${week.end}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}`}
          />

          {/* Day strip: which day the Present / Absent buttons below are for. */}
          <section className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <p className="mb-2 text-sm font-bold text-slate-900 dark:text-slate-100">Mark attendance for</p>
            <div className="grid grid-cols-7 gap-1">
              {days.map((d) => {
                const selected = d === day
                const allMarked = rows.every((r) => marks.has(`${r.worker.id}:${d}`))
                return (
                  <button
                    key={d}
                    type="button"
                    disabled={d > today}
                    onClick={() => setPickedDay(d)}
                    aria-pressed={selected}
                    className={`relative flex min-h-[60px] flex-col items-center justify-center rounded-xl pb-1 border-2 text-xs font-bold transition-colors disabled:opacity-25 ${
                      selected
                        ? 'border-teal-600 bg-teal-600 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    <span>{weekdayShort(d)}</span>
                    <span className="text-base leading-tight">{Number(d.slice(8))}</span>
                    {allMarked && d <= today && (
                      <span
                        aria-label="all marked"
                        className={`absolute bottom-1 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full ${selected ? 'bg-white' : 'bg-green-500'}`}
                      />
                    )}
                  </button>
                )
              })}
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                <b>{dayShort(day)}</b>: {presentOnDay} present
                {markedOnDay < rows.length && (
                  <span className="text-slate-500 dark:text-slate-400"> · {rows.length - markedOnDay} not marked</span>
                )}
              </p>
              <button
                type="button"
                onClick={markAllPresent}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-green-600 px-3 text-sm font-bold text-white shadow-sm hover:bg-green-700"
              >
                <CheckCheck className="h-4 w-4" />
                All Present
              </button>
            </div>
          </section>

          <ListHeader count={rows.length} noun={['worker', 'workers']} addLabel="Add" onAdd={() => setAddOpen(true)} />

          <div className="space-y-2">
            {rows.map((r) => {
              const status = marks.get(`${r.worker.id}:${day}`)
              return (
                <WorkerCard
                  key={r.worker.id}
                  row={r}
                  detail={`${r.daily?.present ?? 0} ${r.daily?.present === 1 ? 'day' : 'days'} · earned ${formatRupees(r.payment.payable)}`}
                  onOpen={() => navigate(workerPath(r.worker.id, 'daily_wage', week))}
                >
                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-3.5 py-2.5 dark:border-slate-800">
                    <span className="flex gap-1" aria-label="This week">
                      {days.map((d) => {
                        const s = marks.get(`${r.worker.id}:${d}`)
                        const key = s === 'present' || s === 'absent' ? s : 'none'
                        return (
                          <span
                            key={d}
                            title={`${dayShort(d)}: ${key === 'none' ? 'not marked' : key}`}
                            className={`h-2.5 w-2.5 rounded-full ${DOT[key]} ${d === day ? 'ring-2 ring-teal-500 ring-offset-1 dark:ring-offset-slate-900' : ''}`}
                          />
                        )
                      })}
                    </span>
                    <PresentAbsentButtons
                      status={status}
                      disabled={day > today}
                      onChange={(next) => mark(r.worker, next)}
                      label={`${r.worker.name} ${dayShort(day)}`}
                    />
                  </div>
                </WorkerCard>
              )
            })}
          </div>
          <p className="text-center text-xs text-slate-500 dark:text-slate-400">Tap a name to see the week or pay.</p>

          <div className="grid pt-2">
            <SharePdfButton
              variant="outline"
              label="Share Register PDF"
              title={`Daily wage register — ${label}`}
              build={async () =>
                (await loadPdf()).generateDailyWageRegisterBlob(buildDailyWageRegister(workers, week, data, label))
              }
            />
          </div>
          <ShowRemovedToggle checked={showRemoved} onChange={setShowRemoved} />
        </>
      )}

      {addOpen && <WorkerFormModal open onClose={() => setAddOpen(false)} category="daily_wage" worker={null} />}
    </div>
  )
}
