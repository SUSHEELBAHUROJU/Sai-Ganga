import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Factory, Tags } from 'lucide-react'
import { EmptyState, LoadingState } from '../../components/States'
import { formatRupees } from '../../lib/format'
import { cashPaidInRange, sumMoney, type Period } from '../../lib/salary'
import { ProductionTypesModal } from './ProductionTypesModal'
import { WorkerFormModal } from './WorkerFormModal'
import { buildConsolidatedReport, kgText, summarizeWorkerPeriod, weekLabel, workersForPeriods } from './salaryData'
import { ListHeader, SharePdfButton, ShowRemovedToggle, ToPayHero, WeekNav, WorkerCard } from './shared'
import { loadPdf, useSalaryRange } from './salaryHelpers'
import { workerPath } from './salaryUrl'

/** Operators, one week at a time: who has money to collect, tap a name to enter work or pay. */
export function OperatorsView({ week, onWeekChange }: { week: Period; onWeekChange: (p: Period) => void }) {
  const navigate = useNavigate()
  const [showRemoved, setShowRemoved] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [typesOpen, setTypesOpen] = useState(false)
  const { workers, data, isLoading } = useSalaryRange(week.start, week.end)

  const rows = useMemo(() => {
    if (!workers || !data) return []
    const listed = workersForPeriods(workers, 'operator', [week], data)
    const extra = showRemoved ? workers.filter((w) => w.category === 'operator' && !listed.includes(w)) : []
    return [...listed, ...extra].map((w) => summarizeWorkerPeriod(w, week, data))
  }, [workers, data, week, showRemoved])

  const totalKg = rows.reduce((kg, r) => kg + (r.operator?.productionKg ?? 0), 0)
  const label = `Week ${weekLabel(week)}`

  return (
    <div className="space-y-4">
      <WeekNav week={week} onChange={onWeekChange} />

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
          <ToPayHero
            title="To pay operators"
            toPay={sumMoney(rows.map((r) => r.payment.pending))}
            earned={sumMoney(rows.map((r) => r.payment.payable))}
            paid={sumMoney(rows.map((r) => r.payment.paid))}
            advance={sumMoney(rows.map((r) => r.payment.overpaid))}
            extra={`${kgText(totalKg)} produced this week. To pay includes anything left unpaid from earlier weeks.`}
          />

          <ListHeader count={rows.length} noun={['operator', 'operators']} addLabel="Add" onAdd={() => setAddOpen(true)} />

          <div className="space-y-2">
            {rows.map((r) => (
              <WorkerCard
                key={r.worker.id}
                row={r}
                detail={
                  r.operator && (r.operator.lines.length || r.operator.extras.length)
                    ? `${kgText(r.operator.productionKg)} · earned ${formatRupees(r.payment.payable)}`
                    : 'No work this week'
                }
                onOpen={() => navigate(workerPath(r.worker.id, 'operator', week))}
              />
            ))}
          </div>
          <p className="text-center text-xs text-slate-500 dark:text-slate-400">
            Tap a name to add work or pay.
          </p>

          <div className="grid grid-cols-2 gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTypesOpen(true)}
              className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border-2 border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Tags className="h-4 w-4" />
              Rates per kg
            </button>
            <SharePdfButton
              variant="outline"
              label="Share Report"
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
          <ShowRemovedToggle checked={showRemoved} onChange={setShowRemoved} />
        </>
      )}

      {addOpen && <WorkerFormModal open onClose={() => setAddOpen(false)} category="operator" worker={null} />}
      <ProductionTypesModal open={typesOpen} onClose={() => setTypesOpen(false)} />
    </div>
  )
}
