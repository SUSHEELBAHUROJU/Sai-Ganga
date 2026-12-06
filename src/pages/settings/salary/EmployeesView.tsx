import { useMemo, useState } from 'react'
import { BriefcaseBusiness, ChevronRight, Plus } from 'lucide-react'
import { EmptyState, LoadingState } from '../../../components/States'
import { todayISODate } from '../../../lib/date'
import { formatRupees } from '../../../lib/format'
import { cashPaidInRange, monthKey, monthPeriod, rateOn, shiftMonth, sumMoney } from '../../../lib/salary'
import { EmployeeMonthModal } from './EmployeeMonthModal'
import { WorkerFormModal } from './WorkerFormModal'
import { buildConsolidatedReport, monthLabel, summarizeWorkerPeriod, workersForPeriods } from './salaryData'
import { MoneyTriplet, PeriodNav, SharePdfButton, StatusBadge } from './shared'
import { loadPdf, useSalaryRange } from './salaryHelpers'

/** Permanent employees, one month at a time: salary, attendance cuts and what's still to pay. */
export function EmployeesView() {
  const today = todayISODate()
  const [month, setMonth] = useState(() => monthKey(today))
  const [showRemoved, setShowRemoved] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const period = useMemo(() => monthPeriod(month), [month])
  const { workers, data, isLoading } = useSalaryRange(period.start, period.end)

  const rows = useMemo(() => {
    if (!workers || !data) return []
    const listed = workersForPeriods(workers, 'employee', [period], data)
    const extra = showRemoved ? workers.filter((w) => w.category === 'employee' && !listed.includes(w)) : []
    return [...listed, ...extra].map((w) => summarizeWorkerPeriod(w, period, data))
  }, [workers, data, period, showRemoved])

  const openWorker = workers?.find((w) => w.id === openId) ?? null
  const label = monthLabel(month)

  return (
    <div className="space-y-4">
      <PeriodNav
        label={label}
        onPrev={() => setMonth(shiftMonth(month, -1))}
        onNext={() => setMonth(shiftMonth(month, 1))}
        nextDisabled={month >= monthKey(today)}
      />

      <button
        type="button"
        onClick={() => setAddOpen(true)}
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-teal-600 px-4 text-sm font-semibold text-white hover:bg-teal-700"
      >
        <Plus className="h-4 w-4" />
        Add Employee
      </button>

      {isLoading || !data || !workers ? (
        <LoadingState />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={BriefcaseBusiness}
          title="No employees yet"
          hint="Add staff on a monthly salary — supervisor, accountant, watchman."
          actionLabel="Add Employee"
          onAction={() => setAddOpen(true)}
        />
      ) : (
        <>
          <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <p className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">{label}</p>
            <MoneyTriplet
              payable={sumMoney(rows.map((r) => r.payment.payable))}
              paid={sumMoney(rows.map((r) => r.payment.paid))}
              pending={sumMoney(rows.map((r) => r.payment.pending))}
            />
          </div>

          <ul className="space-y-2">
            {rows.map((r) => {
              const salary = rateOn(r.worker.rates, period.start)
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
                        {salary !== null ? `${formatRupees(salary)}/month · ` : ''}
                        {r.workText} · payable {formatRupees(r.payment.payable)}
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
              label="Share All Employees"
              title={`Employee salaries — ${label}`}
              build={async () =>
                (await loadPdf()).generateSalaryConsolidatedBlob(
                  buildConsolidatedReport(
                    workers,
                    [{ category: 'employee', periods: [period] }],
                    data,
                    label,
                    cashPaidInRange(
                      data.payments,
                      period,
                      new Set(workers.filter((w) => w.category === 'employee').map((w) => w.id)),
                    ),
                  ),
                )
              }
            />
          </div>
        </>
      )}

      {addOpen && <WorkerFormModal open onClose={() => setAddOpen(false)} category="employee" worker={null} />}
      {openWorker && <EmployeeMonthModal worker={openWorker} initialMonth={month} onClose={() => setOpenId(null)} />}
    </div>
  )
}
