import { useMemo, useState } from 'react'
import { LoadingState } from '../../components/States'
import { StickyActionBar } from '../../components/StickyActionBar'
import { useSetAttendance, salaryErrorMessage, type SalaryWorker } from '../../hooks/useSalary'
import { todayISODate } from '../../lib/date'
import { formatRupees } from '../../lib/format'
import { ATTENDANCE_LABEL, ATTENDANCE_SHORT, monthKey, monthPeriod, type AttendanceStatus } from '../../lib/salary'
import { useToast } from '../../lib/toast'
import { PayButton, PaySheet, PaymentsCard, SettleCard, type PayingState } from './WorkerMoney'
import { monthLabel, payPeriodLabel, summarizeWorkerPeriod } from './salaryData'
import { SectionCard } from './shared'
import { useSalaryRange } from './salaryHelpers'

const STATUSES: AttendanceStatus[] = ['present', 'absent', 'half_day', 'paid_leave', 'weekly_off', 'holiday']

const STATUS_CELL: Record<AttendanceStatus, string> = {
  present: 'bg-green-600 border-green-600 text-white',
  absent: 'bg-red-500 border-red-500 text-white',
  half_day: 'bg-amber-500 border-amber-500 text-white',
  paid_leave: 'bg-sky-500 border-sky-500 text-white',
  weekly_off: 'bg-slate-500 border-slate-500 text-white',
  holiday: 'bg-purple-500 border-purple-500 text-white',
}

/** What a tap paints: an attendance mark, or over duty on top of the day's mark. */
type Brush = AttendanceStatus | 'over_duty'

/**
 * An employee's month: the salary and whether it's settled, a calendar to
 * mark attendance, how the salary works out, payments, and Settle at the
 * bottom.
 *
 * Marking: pick a mark, then tap days to paint it; tapping a day already
 * in that mark clears it. Over Duty is added on top of a day's mark (an
 * unmarked day becomes Present) and tapped again to take it off.
 */
export function EmployeeDetail({ worker, month }: { worker: SalaryWorker; month: string }) {
  const today = todayISODate()
  const period = useMemo(() => monthPeriod(month), [month])
  const { data, isLoading } = useSalaryRange(period.start, period.end)
  const setAttendance = useSetAttendance()
  const { showToast } = useToast()
  const [brush, setBrush] = useState<Brush>('present')
  const [paying, setPaying] = useState<PayingState>(null)

  const summary = useMemo(() => (data ? summarizeWorkerPeriod(worker, period, data) : null), [data, worker, period])
  const periodLabel = payPeriodLabel('employee', period)

  function save(changes: { att_date: string; status: AttendanceStatus | null; over_duty?: boolean }[]) {
    if (changes.length === 0) return
    setAttendance.mutate(
      changes.map((c) => ({ ...c, worker_id: worker.id })),
      { onError: (err) => showToast(salaryErrorMessage(err, 'Could not save attendance'), 'error') },
    )
  }

  if (isLoading || !summary || !summary.employee || !data) return <LoadingState />
  const emp = summary.employee

  /** One tap on a day with the chosen brush. */
  function paint(d: (typeof emp.days)[number]) {
    if (brush === 'over_duty') {
      if (d.status === 'absent') return showToast('Absent that day — change the mark before adding over duty', 'error')
      return save([{ att_date: d.date, status: d.status ?? 'present', over_duty: !d.overDuty }])
    }
    if (d.status === brush) return save([{ att_date: d.date, status: null }])
    // Over duty stays with the day when its mark changes — unless it's now absent.
    save([{ att_date: d.date, status: brush, over_duty: brush !== 'absent' && d.overDuty }])
  }

  function markSundaysOff() {
    const changes = emp.days
      .filter((d) => new Date(`${d.date}T00:00:00`).getDay() === 0 && d.status === null)
      .map((d) => ({ att_date: d.date, status: 'weekly_off' as const }))
    if (changes.length === 0) return showToast('No unmarked Sundays this month')
    save(changes)
  }

  function fillPresent() {
    const changes = emp.days
      .filter((d) => d.status === null && d.date <= today)
      .map((d) => ({ att_date: d.date, status: 'present' as const }))
    if (changes.length === 0) return showToast('Every day up to today is marked')
    save(changes)
  }

  // Blank cells before the 1st so dates line up under Mon … Sun.
  const leading = (new Date(`${period.start}T00:00:00`).getDay() + 6) % 7
  const isCurrentMonth = month === monthKey(today)

  return (
    <>
      <SettleCard summary={summary} data={data} monthText={monthLabel(month)} onAdvance={() => setPaying('advance')} />

      <SectionCard title="Attendance">
        <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
          1. Choose a mark &nbsp;2. Tap the days. Tap a day again to clear it.
        </p>
        <div className="mb-1.5 grid grid-cols-3 gap-1.5">
          {STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setBrush(s)}
              aria-pressed={brush === s}
              className={`min-h-[44px] rounded-xl border-2 px-1 text-xs font-bold ${
                brush === s
                  ? STATUS_CELL[s]
                  : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              {ATTENDANCE_LABEL[s]}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setBrush('over_duty')}
          aria-pressed={brush === 'over_duty'}
          className={`mb-3 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-2 px-2 text-xs font-bold ${
            brush === 'over_duty'
              ? 'border-indigo-600 bg-indigo-600 text-white'
              : 'border-indigo-200 bg-white text-indigo-700 dark:border-indigo-900 dark:bg-slate-900 dark:text-indigo-300'
          }`}
        >
          <span className="rounded bg-indigo-100 px-1 text-[10px] text-indigo-800">OD</span>
          + Over Duty — one extra day’s pay
        </button>
        <div className="grid grid-cols-7 gap-1 text-center">
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
            <span key={i} className="text-[11px] font-bold text-slate-500">
              {d}
            </span>
          ))}
          {Array.from({ length: leading }, (_, i) => (
            <span key={`blank-${i}`} />
          ))}
          {emp.days.map((d) => (
            <button
              key={d.date}
              type="button"
              disabled={d.date > today}
              onClick={() => paint(d)}
              aria-label={`${d.date}: ${d.status ? ATTENDANCE_LABEL[d.status] : 'not marked'}${d.overDuty ? ', over duty' : ''}`}
              className={`relative flex h-12 flex-col items-center justify-center rounded-lg border text-sm font-bold disabled:opacity-25 ${
                d.status
                  ? STATUS_CELL[d.status]
                  : `border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 ${
                      d.date === today ? 'ring-2 ring-teal-500' : ''
                    }`
              }`}
            >
              <span>{Number(d.date.slice(8))}</span>
              <span className="text-[10px] font-semibold leading-none">{d.status ? ATTENDANCE_SHORT[d.status] : ''}</span>
              {d.overDuty && (
                <span className="absolute -right-1 -top-1.5 rounded-full bg-indigo-600 px-1 text-[9px] font-bold leading-[14px] text-white ring-2 ring-white dark:ring-slate-900">
                  OD
                </span>
              )}
            </button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={markSundaysOff}
            className="min-h-[44px] rounded-xl border-2 border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            All Sundays → Weekly Off
          </button>
          <button
            type="button"
            onClick={fillPresent}
            className="min-h-[44px] rounded-xl border-2 border-green-600 text-xs font-semibold text-green-700 hover:bg-green-50 dark:text-green-400 dark:hover:bg-green-950/40"
          >
            Rest {isCurrentMonth ? 'till today' : 'of month'} → Present
          </button>
        </div>
      </SectionCard>

      <SectionCard title="How the salary works out">
        <ul className="space-y-1 text-sm">
          {STATUSES.filter((s) => emp.counts[s] > 0).map((s) => (
            <li key={s} className="flex justify-between">
              <span className="text-slate-600 dark:text-slate-300">{ATTENDANCE_LABEL[s]}</span>
              <span className="tabular-nums">{emp.counts[s]} {emp.counts[s] === 1 ? 'day' : 'days'}</span>
            </li>
          ))}
          {emp.overDuty > 0 && (
            <li className="flex justify-between">
              <span className="text-slate-600 dark:text-slate-300">Over duty</span>
              <span className="tabular-nums">{emp.overDuty}</span>
            </li>
          )}
          {emp.unmarked > 0 && (
            <li className="flex justify-between text-slate-400">
              <span>Not marked</span>
              <span className="tabular-nums">{emp.unmarked} {emp.unmarked === 1 ? 'day' : 'days'}</span>
            </li>
          )}
          <li className="flex justify-between border-t border-slate-200 pt-1 dark:border-slate-700">
            <span className="text-slate-600 dark:text-slate-300">Monthly salary</span>
            <span className="tabular-nums">{formatRupees(emp.monthlySalary)}</span>
          </li>
          {emp.mode === 'attendance' ? (
            <>
              <li className="flex justify-between text-red-600 dark:text-red-400">
                <span>
                  Less {emp.counts.absent} absent × {formatRupees(emp.perDay)}
                </span>
                <span className="tabular-nums">−{formatRupees(emp.absentDeduction)}</span>
              </li>
              {emp.counts.half_day > 0 && (
                <li className="flex justify-between text-red-600 dark:text-red-400">
                  <span>
                    Less {emp.counts.half_day} half {emp.counts.half_day === 1 ? 'day' : 'days'} × ½ day
                  </span>
                  <span className="tabular-nums">−{formatRupees(emp.halfDayDeduction)}</span>
                </li>
              )}
            </>
          ) : (
            <li className="text-xs text-slate-500 dark:text-slate-400">Fixed salary — absent and half days are not cut.</li>
          )}
          {emp.overDuty > 0 && (
            <li className="flex justify-between text-indigo-700 dark:text-indigo-300">
              <span>
                Add {emp.overDuty} over duty × {formatRupees(emp.perDay)}
              </span>
              <span className="tabular-nums">+{formatRupees(emp.overDutyPay)}</span>
            </li>
          )}
          <li className="flex justify-between border-t border-slate-200 pt-1 font-bold dark:border-slate-700">
            <span>Salary for {monthLabel(month)}</span>
            <span className="tabular-nums">{formatRupees(emp.payable)}</span>
          </li>
        </ul>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          One day’s pay = {formatRupees(emp.monthlySalary)} ÷ {emp.daysInMonth} days.
          {emp.mode === 'attendance' ? ' Absent cuts a day, half day cuts half.' : ''} Each over duty adds a day. Settled
          in full every month — nothing carries over.
        </p>
      </SectionCard>

      <PaymentsCard summary={summary} period={period} periodLabel={periodLabel} data={data} />

      <StickyActionBar>
        <div className="flex">
          <PayButton summary={summary} onPay={() => setPaying('salary')} />
        </div>
      </StickyActionBar>

      <PaySheet
        paying={paying}
        onClose={() => setPaying(null)}
        summary={summary}
        period={period}
        periodLabel={periodLabel}
        data={data}
      />
    </>
  )
}
