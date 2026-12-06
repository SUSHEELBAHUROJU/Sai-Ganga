import { useMemo, useState } from 'react'
import { ChevronRight, Pencil, Plus, Users } from 'lucide-react'
import { EmptyState, LoadingState } from '../../../components/States'
import { Modal } from '../../../components/Modal'
import { useSetAttendance, salaryErrorMessage, type SalaryWorker } from '../../../hooks/useSalary'
import { todayISODate } from '../../../lib/date'
import { formatRupees } from '../../../lib/format'
import {
  ATTENDANCE_LABEL,
  cashPaidInRange,
  periodDates,
  rateOn,
  shiftWeek,
  sumMoney,
  weekPeriod,
  weekdayShort,
  type AttendanceStatus,
  type Period,
} from '../../../lib/salary'
import { useToast } from '../../../lib/toast'
import { PaymentSection } from './PaymentSection'
import { WorkerFormModal } from './WorkerFormModal'
import {
  buildConsolidatedReport,
  payPeriodLabel,
  summarizeWorkerPeriod,
  weekLabel,
  workersForPeriods,
  type SalaryRangeData,
} from './salaryData'
import { MoneyTriplet, PeriodNav, SectionCard, SharePdfButton, StatusBadge } from './shared'
import { loadPdf, useSalaryRange } from './salaryHelpers'

/** Tap order for a daily wage cell: not marked → Present → Absent → not marked. */
const NEXT: Record<'none' | 'present' | 'absent', AttendanceStatus | null> = {
  none: 'present',
  present: 'absent',
  absent: null,
}

const CELL_CLASS = {
  present: 'bg-green-600 text-white border-green-600',
  absent: 'bg-red-500 text-white border-red-500',
  none: 'bg-white text-slate-300 border-slate-200 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-600',
}

/**
 * Daily wage workers, one Monday–Sunday week at a time: workers down the
 * side, days across, tap a cell for Present / Absent. Wages follow from the
 * marks and each worker's daily rate.
 */
export function DailyWagesView() {
  const today = todayISODate()
  const [week, setWeek] = useState(() => weekPeriod(today))
  const [showRemoved, setShowRemoved] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const { workers, data, isLoading } = useSalaryRange(week.start, week.end)
  const setAttendance = useSetAttendance()
  const { showToast } = useToast()

  const rows = useMemo(() => {
    if (!workers || !data) return []
    const listed = workersForPeriods(workers, 'daily_wage', [week], data)
    const extra = showRemoved ? workers.filter((w) => w.category === 'daily_wage' && !listed.includes(w)) : []
    return [...listed, ...extra].map((w) => summarizeWorkerPeriod(w, week, data))
  }, [workers, data, week, showRemoved])

  const days = periodDates(week)
  const label = `Week ${weekLabel(week)}`
  const openWorker = workers?.find((w) => w.id === openId) ?? null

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

  function cycle(worker: SalaryWorker, date: string) {
    const current = marks.get(`${worker.id}:${date}`)
    const key = current === 'present' || current === 'absent' ? current : 'none'
    save([{ worker_id: worker.id, att_date: date, status: NEXT[key] }])
  }

  /** Everyone not yet marked that day becomes Present — the usual case, in one tap. */
  function markDayPresent(date: string) {
    const changes = rows
      .filter((r) => r.worker.is_active && !marks.has(`${r.worker.id}:${date}`))
      .map((r) => ({ worker_id: r.worker.id, att_date: date, status: 'present' as const }))
    if (changes.length === 0) return showToast('Everyone is already marked for that day')
    save(changes)
    showToast(`${changes.length} marked present`)
  }

  return (
    <div className="space-y-4">
      <PeriodNav
        label={label}
        sublabel="Monday to Sunday"
        onPrev={() => setWeek(shiftWeek(week, -1))}
        onNext={() => setWeek(shiftWeek(week, 1))}
        nextDisabled={week.end >= today}
      />

      <button
        type="button"
        onClick={() => setAddOpen(true)}
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-teal-600 px-4 text-sm font-semibold text-white hover:bg-teal-700"
      >
        <Plus className="h-4 w-4" />
        Add Worker
      </button>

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
          <SectionCard title="Attendance">
            <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
              Tap a box: <b className="text-green-700 dark:text-green-400">P</b> present →{' '}
              <b className="text-red-600 dark:text-red-400">A</b> absent → clear. Tap a day to mark everyone present.
            </p>
            <div className="-mx-1 overflow-x-auto px-1">
              <table className="w-full border-separate border-spacing-1 text-center">
                <thead>
                  <tr>
                    <th className="sticky left-0 z-10 bg-white text-left text-xs font-semibold text-slate-500 dark:bg-slate-900">
                      Worker
                    </th>
                    {days.map((d) => (
                      <th key={d} className="p-0">
                        <button
                          type="button"
                          disabled={d > today}
                          onClick={() => markDayPresent(d)}
                          className="flex min-h-[40px] w-full min-w-[34px] flex-col items-center justify-center rounded-md text-[11px] font-semibold text-slate-600 hover:bg-green-50 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-green-950/40"
                        >
                          <span>{weekdayShort(d).slice(0, 2)}</span>
                          <span className="font-normal">{Number(d.slice(8))}</span>
                        </button>
                      </th>
                    ))}
                    <th className="text-xs font-semibold text-slate-500">Days</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.worker.id}>
                      <td className="sticky left-0 z-10 max-w-[96px] bg-white pr-1 text-left dark:bg-slate-900">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{r.worker.name}</p>
                      </td>
                      {days.map((d) => {
                        const status = marks.get(`${r.worker.id}:${d}`)
                        const key = status === 'present' || status === 'absent' ? status : 'none'
                        return (
                          <td key={d} className="p-0">
                            <button
                              type="button"
                              disabled={d > today}
                              aria-label={`${r.worker.name} ${d}: ${status ? ATTENDANCE_LABEL[status] : 'not marked'}`}
                              onClick={() => cycle(r.worker, d)}
                              className={`h-10 w-full min-w-[34px] rounded-md border text-sm font-bold transition-colors disabled:opacity-30 ${CELL_CLASS[key]}`}
                            >
                              {key === 'present' ? 'P' : key === 'absent' ? 'A' : '–'}
                            </button>
                          </td>
                        )
                      })}
                      <td className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">{r.daily?.present ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>

          <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <p className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">This week</p>
            <MoneyTriplet
              payable={sumMoney(rows.map((r) => r.payment.payable))}
              paid={sumMoney(rows.map((r) => r.payment.paid))}
              pending={sumMoney(rows.map((r) => r.payment.pending))}
            />
          </div>

          <ul className="space-y-2">
            {rows.map((r) => {
              const rate = rateOn(r.worker.rates, week.end)
              return (
                <li key={r.worker.id}>
                  <button
                    type="button"
                    onClick={() => setOpenId(r.worker.id)}
                    className={`flex w-full items-center gap-3 rounded-xl border p-3.5 text-left shadow-sm hover:bg-slate-50 dark:hover:bg-slate-800 ${
                      r.worker.is_active
                        ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                        : 'border-dashed border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                        {r.worker.name}
                        {!r.worker.is_active && <span className="ml-1 text-xs font-normal text-slate-500">(removed)</span>}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {r.daily?.present ?? 0} present · {r.daily?.absent ?? 0} absent
                        {rate !== null ? ` · ${formatRupees(rate)}/day` : ''} · {formatRupees(r.payment.payable)}
                        {r.payment.pending > 0 && (
                          <span className="font-semibold text-red-600 dark:text-red-400">
                            {' '}
                            · {formatRupees(r.payment.pending)} pending
                          </span>
                        )}
                      </p>
                    </div>
                    <StatusBadge status={r.payment.status} />
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                  </button>
                </li>
              )
            })}
          </ul>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex min-h-[44px] items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
              <input
                type="checkbox"
                checked={showRemoved}
                onChange={(e) => setShowRemoved(e.target.checked)}
                className="h-5 w-5 rounded border-slate-300"
              />
              Show removed
            </label>
            <SharePdfButton
              label="Share All Workers"
              title={`Daily wages — ${label}`}
              build={async () =>
                (await loadPdf()).generateSalaryConsolidatedBlob(
                  buildConsolidatedReport(
                    workers,
                    [{ category: 'daily_wage', periods: [week] }],
                    data,
                    label,
                    cashPaidInRange(
                      data.payments,
                      week,
                      new Set(workers.filter((w) => w.category === 'daily_wage').map((w) => w.id)),
                    ),
                  ),
                )
              }
            />
          </div>
        </>
      )}

      {addOpen && <WorkerFormModal open onClose={() => setAddOpen(false)} category="daily_wage" worker={null} />}
      {openWorker && data && (
        <DailyWageWorkerModal worker={openWorker} week={week} data={data} onClose={() => setOpenId(null)} />
      )}
    </div>
  )
}

/** One daily wage worker's week: each day's mark and wage, then paying it. */
function DailyWageWorkerModal({
  worker,
  week,
  data,
  onClose,
}: {
  worker: SalaryWorker
  week: Period
  data: SalaryRangeData
  onClose: () => void
}) {
  const [editOpen, setEditOpen] = useState(false)
  const summary = summarizeWorkerPeriod(worker, week, data)
  const dw = summary.daily!
  const periodLabel = payPeriodLabel('daily_wage', week)

  return (
    <>
      <Modal title={worker.name} open={!editOpen} onClose={onClose} maxWidthClass="md:max-w-xl">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">{periodLabel}</p>
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Pencil className="h-4 w-4" />
              Edit / Rate
            </button>
          </div>

          <SectionCard title="Attendance">
            <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
              {dw.days.map((d) => (
                <li key={d.date} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="w-24 text-slate-600 dark:text-slate-300">
                    {weekdayShort(d.date)} {Number(d.date.slice(8))}
                  </span>
                  <span
                    className={`flex-1 font-semibold ${
                      d.status === 'present'
                        ? 'text-green-700 dark:text-green-400'
                        : d.status === 'absent'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-400'
                    }`}
                  >
                    {d.status ? ATTENDANCE_LABEL[d.status] : 'Not marked'}
                  </span>
                  <span className="tabular-nums text-slate-900 dark:text-slate-100">{formatRupees(d.wage)}</span>
                </li>
              ))}
              <li className="flex items-center justify-between gap-2 pt-2 font-bold">
                <span>
                  {dw.present} present · {dw.absent} absent
                  {dw.unmarked ? ` · ${dw.unmarked} not marked` : ''}
                </span>
                <span className="tabular-nums">{formatRupees(dw.payable)}</span>
              </li>
            </ul>
          </SectionCard>

          <PaymentSection worker={worker} period={week} periodLabel={periodLabel} summary={summary} data={data} />
        </div>
      </Modal>
      {editOpen && <WorkerFormModal open onClose={() => setEditOpen(false)} category="daily_wage" worker={worker} />}
    </>
  )
}
