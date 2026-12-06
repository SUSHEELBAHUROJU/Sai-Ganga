import { useMemo, useState } from 'react'
import { ChevronRight, Factory, Plus, Tags } from 'lucide-react'
import { EmptyState, LoadingState } from '../../components/States'
import { todayISODate } from '../../lib/date'
import { formatQty, formatRupees } from '../../lib/format'
import { cashPaidInRange, shiftWeek, sumMoney, weekPeriod } from '../../lib/salary'
import { OperatorWeekModal } from './OperatorWeekModal'
import { ProductionTypesModal } from './ProductionTypesModal'
import { WorkerFormModal } from './WorkerFormModal'
import { buildConsolidatedReport, summarizeWorkerPeriod, weekLabel, workersForPeriods } from './salaryData'
import { MoneyTriplet, PeriodNav, SharePdfButton, StatusBadge } from './shared'
import { loadPdf, useSalaryRange } from './salaryHelpers'

/** Operators, one week at a time: kg produced, salary and what's still to pay. */
export function OperatorsView() {
  const today = todayISODate()
  const [week, setWeek] = useState(() => weekPeriod(today))
  const [showRemoved, setShowRemoved] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [typesOpen, setTypesOpen] = useState(false)
  const { workers, data, isLoading } = useSalaryRange(week.start, week.end)

  const rows = useMemo(() => {
    if (!workers || !data) return []
    const listed = workersForPeriods(workers, 'operator', [week], data)
    const extra = showRemoved
      ? workers.filter((w) => w.category === 'operator' && !listed.includes(w))
      : []
    return [...listed, ...extra].map((w) => summarizeWorkerPeriod(w, week, data))
  }, [workers, data, week, showRemoved])

  const openWorker = workers?.find((w) => w.id === openId) ?? null
  const totalKg = rows.reduce((kg, r) => kg + (r.operator?.productionKg ?? 0), 0)
  const label = `Week ${weekLabel(week)}`

  return (
    <div className="space-y-4">
      <PeriodNav
        label={label}
        sublabel="Monday to Sunday"
        onPrev={() => setWeek(shiftWeek(week, -1))}
        onNext={() => setWeek(shiftWeek(week, 1))}
        nextDisabled={week.end >= today}
      />

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-teal-600 px-4 text-sm font-semibold text-white hover:bg-teal-700"
        >
          <Plus className="h-4 w-4" />
          Add Operator
        </button>
        <button
          type="button"
          onClick={() => setTypesOpen(true)}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Tags className="h-4 w-4" />
          Production Rates
        </button>
      </div>

      {isLoading || !data || !workers ? (
        <LoadingState />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Factory}
          title="No operators yet"
          hint="Add the machine operators you pay per kg. Then enter what each one produced every day."
          actionLabel="Add Operator"
          onAction={() => setAddOpen(true)}
        />
      ) : (
        <>
          <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <p className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              This week · {formatQty(totalKg)} kg produced
            </p>
            <MoneyTriplet
              payable={sumMoney(rows.map((r) => r.payment.payable))}
              paid={sumMoney(rows.map((r) => r.payment.paid))}
              pending={sumMoney(rows.map((r) => r.payment.pending))}
            />
          </div>

          <ul className="space-y-2">
            {rows.map((r) => (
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
                      {r.workText} · {formatRupees(r.payment.payable)}
                      {r.payment.pending > 0 && (
                        <span className="font-semibold text-red-600 dark:text-red-400">
                          {' '}
                          · {formatRupees(r.payment.pending)} {r.account ? 'to carry' : 'pending'}
                        </span>
                      )}
                      {r.account && r.payment.overpaid > 0 && (
                        <span className="font-semibold text-amber-700 dark:text-amber-400">
                          {' '}
                          · {formatRupees(r.payment.overpaid)} advance with him
                        </span>
                      )}
                    </p>
                  </div>
                  <StatusBadge status={r.payment.status} />
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                </button>
              </li>
            ))}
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
              label="Share All Operators"
              title={`Operator salaries — ${label}`}
              build={async () =>
                (await loadPdf()).generateSalaryConsolidatedBlob(
                  buildConsolidatedReport(
                    workers,
                    [{ category: 'operator', periods: [week] }],
                    data,
                    label,
                    cashPaidInRange(
                      data.payments,
                      week,
                      new Set(workers.filter((w) => w.category === 'operator').map((w) => w.id)),
                    ),
                  ),
                )
              }
            />
          </div>
        </>
      )}

      {addOpen && <WorkerFormModal open onClose={() => setAddOpen(false)} category="operator" worker={null} />}
      <ProductionTypesModal open={typesOpen} onClose={() => setTypesOpen(false)} />
      {openWorker && (
        <OperatorWeekModal open onClose={() => setOpenId(null)} worker={openWorker} initialWeek={week} />
      )}
    </div>
  )
}
