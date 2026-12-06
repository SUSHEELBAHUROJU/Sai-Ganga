import { useMemo, useState } from 'react'
import { Pencil } from 'lucide-react'
import { Modal } from '../../../components/Modal'
import { LoadingState } from '../../../components/States'
import { useSetAttendance, salaryErrorMessage, type SalaryWorker } from '../../../hooks/useSalary'
import { todayISODate } from '../../../lib/date'
import { formatRupees } from '../../../lib/format'
import {
  ATTENDANCE_LABEL,
  ATTENDANCE_SHORT,
  monthKey,
  monthPeriod,
  shiftMonth,
  type AttendanceStatus,
} from '../../../lib/salary'
import { useToast } from '../../../lib/toast'
import { PaymentSection } from './PaymentSection'
import { WorkerFormModal } from './WorkerFormModal'
import { monthLabel, payPeriodLabel, summarizeWorkerPeriod } from './salaryData'
import { PeriodNav, SectionCard } from './shared'
import { useSalaryRange } from './salaryHelpers'

const STATUSES: AttendanceStatus[] = ['present', 'absent', 'paid_leave', 'weekly_off', 'holiday']

const STATUS_CELL: Record<AttendanceStatus, string> = {
  present: 'bg-green-600 border-green-600 text-white',
  absent: 'bg-red-500 border-red-500 text-white',
  paid_leave: 'bg-sky-500 border-sky-500 text-white',
  weekly_off: 'bg-slate-500 border-slate-500 text-white',
  holiday: 'bg-purple-500 border-purple-500 text-white',
}

const BRUSH_SELECTED: Record<AttendanceStatus, string> = {
  present: 'border-green-600 bg-green-600 text-white',
  absent: 'border-red-500 bg-red-500 text-white',
  paid_leave: 'border-sky-500 bg-sky-500 text-white',
  weekly_off: 'border-slate-500 bg-slate-500 text-white',
  holiday: 'border-purple-500 bg-purple-500 text-white',
}

/**
 * One employee's month: a calendar to mark Present / Absent / Paid Leave /
 * Weekly Off / Holiday, the salary it works out to, and paying it.
 * Pick a status, then tap days to paint it; tapping a day already in that
 * status clears it.
 */
export function EmployeeMonthModal({
  worker,
  initialMonth,
  onClose,
}: {
  worker: SalaryWorker
  initialMonth: string
  onClose: () => void
}) {
  const today = todayISODate()
  const [month, setMonth] = useState(initialMonth)
  const period = useMemo(() => monthPeriod(month), [month])
  const { data, isLoading } = useSalaryRange(period.start, period.end)
  const setAttendance = useSetAttendance()
  const { showToast } = useToast()
  const [brush, setBrush] = useState<AttendanceStatus>('present')
  const [editOpen, setEditOpen] = useState(false)

  const summary = useMemo(() => (data ? summarizeWorkerPeriod(worker, period, data) : null), [data, worker, period])
  const emp = summary?.employee
  const periodLabel = payPeriodLabel('employee', period)

  function save(changes: { att_date: string; status: AttendanceStatus | null }[]) {
    if (changes.length === 0) return
    setAttendance.mutate(
      changes.map((c) => ({ ...c, worker_id: worker.id })),
      { onError: (err) => showToast(salaryErrorMessage(err, 'Could not save attendance'), 'error') },
    )
  }

  function tapDay(date: string, current: AttendanceStatus | null) {
    save([{ att_date: date, status: current === brush ? null : brush }])
  }

  function markSundaysOff() {
    if (!emp) return
    const changes = emp.days
      .filter((d) => new Date(`${d.date}T00:00:00`).getDay() === 0 && d.status === null)
      .map((d) => ({ att_date: d.date, status: 'weekly_off' as const }))
    if (changes.length === 0) return showToast('No unmarked Sundays this month')
    save(changes)
  }

  function fillPresent() {
    if (!emp) return
    const changes = emp.days
      .filter((d) => d.status === null && d.date <= today)
      .map((d) => ({ att_date: d.date, status: 'present' as const }))
    if (changes.length === 0) return showToast('Every day up to today is marked')
    save(changes)
  }

  // Calendar cells: blanks before the 1st so it lines up under Mon … Sun.
  const leading = (new Date(`${period.start}T00:00:00`).getDay() + 6) % 7

  return (
    <>
      <Modal title={worker.name} open={!editOpen} onClose={onClose} maxWidthClass="md:max-w-xl">
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <PeriodNav
                label={monthLabel(month)}
                onPrev={() => setMonth(shiftMonth(month, -1))}
                onNext={() => setMonth(shiftMonth(month, 1))}
                nextDisabled={month >= monthKey(today)}
              />
            </div>
            <button
              type="button"
              aria-label={`Edit ${worker.name}`}
              onClick={() => setEditOpen(true)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
            >
              <Pencil className="h-4 w-4" />
            </button>
          </div>

          {isLoading || !summary || !emp || !data ? (
            <LoadingState />
          ) : (
            <>
              <SectionCard title="Attendance">
                <div className="mb-3 flex flex-wrap gap-1.5">
                  {STATUSES.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setBrush(s)}
                      className={`min-h-[40px] rounded-full border-2 px-3 text-xs font-bold ${
                        brush === s
                          ? BRUSH_SELECTED[s]
                          : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {ATTENDANCE_SHORT[s]} · {ATTENDANCE_LABEL[s]}
                    </button>
                  ))}
                </div>
                <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
                  Tap days to mark them <b>{ATTENDANCE_LABEL[brush]}</b>. Tap again to clear.
                </p>
                <div className="grid grid-cols-7 gap-1 text-center">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                    <span key={d} className="text-[11px] font-semibold text-slate-500">
                      {d}
                    </span>
                  ))}
                  {Array.from({ length: leading }, (_, i) => (
                    <span key={`blank-${i}`} />
                  ))}
                  {emp.days.map((d) => {
                    const future = d.date > today
                    return (
                      <button
                        key={d.date}
                        type="button"
                        disabled={future}
                        onClick={() => tapDay(d.date, d.status)}
                        aria-label={`${d.date}: ${d.status ? ATTENDANCE_LABEL[d.status] : 'not marked'}`}
                        className={`flex h-11 flex-col items-center justify-center rounded-md border text-xs font-bold disabled:opacity-30 ${
                          d.status
                            ? STATUS_CELL[d.status]
                            : 'border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-900'
                        }`}
                      >
                        <span>{Number(d.date.slice(8))}</span>
                        <span className="text-[10px] font-semibold">{d.status ? ATTENDANCE_SHORT[d.status] : ''}</span>
                      </button>
                    )
                  })}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={markSundaysOff}
                    className="min-h-[40px] rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Sundays → Weekly Off
                  </button>
                  <button
                    type="button"
                    onClick={fillPresent}
                    className="min-h-[40px] rounded-lg border border-green-600 text-xs font-semibold text-green-700 hover:bg-green-50 dark:text-green-400 dark:hover:bg-green-950/40"
                  >
                    Unmarked → Present
                  </button>
                </div>
              </SectionCard>

              <SectionCard title="Salary calculation">
                <ul className="space-y-1 text-sm">
                  {STATUSES.map((s) => (
                    <li key={s} className="flex justify-between">
                      <span className="text-slate-600 dark:text-slate-300">{ATTENDANCE_LABEL[s]}</span>
                      <span className="tabular-nums">{emp.counts[s]} days</span>
                    </li>
                  ))}
                  {emp.unmarked > 0 && (
                    <li className="flex justify-between text-slate-400">
                      <span>Not marked</span>
                      <span className="tabular-nums">{emp.unmarked} days</span>
                    </li>
                  )}
                  <li className="flex justify-between border-t border-slate-200 pt-1 dark:border-slate-700">
                    <span className="text-slate-600 dark:text-slate-300">Monthly salary</span>
                    <span className="tabular-nums">{formatRupees(emp.monthlySalary)}</span>
                  </li>
                  {emp.mode === 'attendance' ? (
                    <li className="flex justify-between text-red-600 dark:text-red-400">
                      <span>
                        Less {emp.counts.absent} absent × {formatRupees(emp.perDay)}/day
                      </span>
                      <span className="tabular-nums">−{formatRupees(emp.absentDeduction)}</span>
                    </li>
                  ) : (
                    <li className="text-xs text-slate-500 dark:text-slate-400">Fixed salary — paid in full.</li>
                  )}
                  <li className="flex justify-between border-t border-slate-200 pt-1 font-bold dark:border-slate-700">
                    <span>Payable for {monthLabel(month)}</span>
                    <span className="tabular-nums">{formatRupees(emp.payable)}</span>
                  </li>
                </ul>
                {emp.mode === 'attendance' && (
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                    One day’s pay = {formatRupees(emp.monthlySalary)} ÷ {emp.daysInMonth} days. Paid leave, weekly offs,
                    holidays and unmarked days are paid.
                  </p>
                )}
              </SectionCard>

              <PaymentSection worker={worker} period={period} periodLabel={periodLabel} summary={summary} data={data} />
            </>
          )}
        </div>
      </Modal>
      {editOpen && <WorkerFormModal open onClose={() => setEditOpen(false)} category="employee" worker={worker} />}
    </>
  )
}
