import { useMemo, useState } from 'react'
import { LoadingState } from '../../components/States'
import { StickyActionBar } from '../../components/StickyActionBar'
import { useSetAttendance, salaryErrorMessage, type SalaryWorker } from '../../hooks/useSalary'
import { todayISODate } from '../../lib/date'
import { formatRupees } from '../../lib/format'
import { ATTENDANCE_LABEL, ATTENDANCE_SHORT, monthKey, monthPeriod, type AttendanceStatus } from '../../lib/salary'
import { useToast } from '../../lib/toast'
import { BalanceCard, PayButton, PaySheet, PaymentsCard, type PayingState } from './WorkerMoney'
import { monthLabel, payPeriodLabel, summarizeWorkerPeriod } from './salaryData'
import { SectionCard } from './shared'
import { useSalaryRange } from './salaryHelpers'

const STATUSES: AttendanceStatus[] = ['present', 'absent', 'paid_leave', 'weekly_off', 'holiday']

const STATUS_CELL: Record<AttendanceStatus, string> = {
  present: 'bg-green-600 border-green-600 text-white',
  absent: 'bg-red-500 border-red-500 text-white',
  paid_leave: 'bg-sky-500 border-sky-500 text-white',
  weekly_off: 'bg-slate-500 border-slate-500 text-white',
  holiday: 'bg-purple-500 border-purple-500 text-white',
}

/**
 * An employee's month: the balance, a calendar to mark attendance, how the
 * salary works out, payments, and Pay at the bottom.
 *
 * Marking: pick a status, then tap days to paint it; tapping a day already
 * in that status clears it.
 */
export function EmployeeDetail({ worker, month }: { worker: SalaryWorker; month: string }) {
  const today = todayISODate()
  const period = useMemo(() => monthPeriod(month), [month])
  const { data, isLoading } = useSalaryRange(period.start, period.end)
  const setAttendance = useSetAttendance()
  const { showToast } = useToast()
  const [brush, setBrush] = useState<AttendanceStatus>('present')
  const [paying, setPaying] = useState<PayingState>(null)

  const summary = useMemo(() => (data ? summarizeWorkerPeriod(worker, period, data) : null), [data, worker, period])
  const periodLabel = payPeriodLabel('employee', period)

  function save(changes: { att_date: string; status: AttendanceStatus | null }[]) {
    if (changes.length === 0) return
    setAttendance.mutate(
      changes.map((c) => ({ ...c, worker_id: worker.id })),
      { onError: (err) => showToast(salaryErrorMessage(err, 'Could not save attendance'), 'error') },
    )
  }

  if (isLoading || !summary || !summary.employee || !data) return <LoadingState />
  const emp = summary.employee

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
      <BalanceCard summary={summary} data={data} periodWord="month" onAdvance={() => setPaying('advance')} />

      <SectionCard title="Attendance">
        <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
          1. Choose a mark &nbsp;2. Tap the days. Tap a day again to clear it.
        </p>
        <div className="mb-3 grid grid-cols-3 gap-1.5">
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
              onClick={() => save([{ att_date: d.date, status: d.status === brush ? null : brush }])}
              aria-label={`${d.date}: ${d.status ? ATTENDANCE_LABEL[d.status] : 'not marked'}`}
              className={`flex h-12 flex-col items-center justify-center rounded-lg border text-sm font-bold disabled:opacity-25 ${
                d.status
                  ? STATUS_CELL[d.status]
                  : `border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 ${
                      d.date === today ? 'ring-2 ring-teal-500' : ''
                    }`
              }`}
            >
              <span>{Number(d.date.slice(8))}</span>
              <span className="text-[10px] font-semibold leading-none">{d.status ? ATTENDANCE_SHORT[d.status] : ''}</span>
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
            <li className="flex justify-between text-red-600 dark:text-red-400">
              <span>
                Less {emp.counts.absent} absent × {formatRupees(emp.perDay)}
              </span>
              <span className="tabular-nums">−{formatRupees(emp.absentDeduction)}</span>
            </li>
          ) : (
            <li className="text-xs text-slate-500 dark:text-slate-400">Fixed salary — paid in full.</li>
          )}
          <li className="flex justify-between border-t border-slate-200 pt-1 font-bold dark:border-slate-700">
            <span>Salary for {monthLabel(month)}</span>
            <span className="tabular-nums">{formatRupees(emp.payable)}</span>
          </li>
        </ul>
        {emp.mode === 'attendance' && (
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            One day’s pay = {formatRupees(emp.monthlySalary)} ÷ {emp.daysInMonth} days. Only absent days are cut.
          </p>
        )}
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
