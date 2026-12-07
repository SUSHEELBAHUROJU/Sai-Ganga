import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BriefcaseBusiness } from 'lucide-react'
import { EmptyState, LoadingState } from '../../components/States'
import { formatRupees } from '../../lib/format'
import { advanceOutstanding, cashPaidInRange, monthPeriod, rateOn, sumMoney } from '../../lib/salary'
import { WorkerFormModal } from './WorkerFormModal'
import { buildConsolidatedReport, monthLabel, summarizeWorkerPeriod, workersForPeriods } from './salaryData'
import { HeroFigure, ListHeader, MonthNav, SharePdfButton, ShowRemovedToggle, WorkerCard } from './shared'
import { loadPdf, useSalaryRange } from './salaryHelpers'
import { workerPath } from './salaryUrl'

/**
 * Staff on a monthly salary, one month at a time. Each month is settled in
 * full (month end or early next month), so the list shows the salary and
 * who is settled — no running "to pay". Tap a name to mark attendance or settle.
 */
export function EmployeesView({ month, onMonthChange }: { month: string; onMonthChange: (m: string) => void }) {
  const navigate = useNavigate()
  const [showRemoved, setShowRemoved] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const period = useMemo(() => monthPeriod(month), [month])
  const { workers, data, isLoading } = useSalaryRange(period.start, period.end)

  const rows = useMemo(() => {
    if (!workers || !data) return []
    const listed = workersForPeriods(workers, 'employee', [period], data)
    const extra = showRemoved ? workers.filter((w) => w.category === 'employee' && !listed.includes(w)) : []
    return [...listed, ...extra].map((w) => summarizeWorkerPeriod(w, period, data))
  }, [workers, data, period, showRemoved])

  const label = monthLabel(month)

  return (
    <div className="space-y-4">
      <MonthNav month={month} onChange={onMonthChange} />

      {isLoading || !data || !workers ? (
        <LoadingState />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={BriefcaseBusiness}
          title="No monthly staff yet"
          hint="Add staff on a monthly salary — supervisor, accountant, watchman."
          actionLabel="Add Employee"
          onAction={() => setAddOpen(true)}
        />
      ) : (
        <>
          <MonthHero
            label={label}
            salary={sumMoney(rows.map((r) => r.payment.payable))}
            settled={sumMoney(rows.map((r) => r.payment.paid))}
            settledCount={rows.filter((r) => r.payment.status === 'paid').length}
            count={rows.filter((r) => r.payment.status !== 'no_work').length}
            advance={sumMoney(rows.map((r) => advanceOutstanding(data.payments, r.worker.id)))}
          />

          <ListHeader count={rows.length} noun={['employee', 'employees']} addLabel="Add" onAdd={() => setAddOpen(true)} />

          <div className="space-y-2">
            {rows.map((r) => {
              const salary = rateOn(r.worker.rates, period.start)
              return (
                <WorkerCard
                  key={r.worker.id}
                  row={r}
                  detail={`${salary !== null ? `${formatRupees(salary)}/month · ` : ''}${r.workText}`}
                  onOpen={() => navigate(workerPath(r.worker.id, 'employee', period))}
                />
              )
            })}
          </div>
          <p className="text-center text-xs text-slate-500 dark:text-slate-400">
            Tap a name to mark attendance, give an advance or settle the month.
          </p>

          <div className="grid pt-2">
            <SharePdfButton
              variant="outline"
              label="Share Report"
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
          <ShowRemovedToggle checked={showRemoved} onChange={setShowRemoved} />
        </>
      )}

      {addOpen && <WorkerFormModal open onClose={() => setAddOpen(false)} category="employee" worker={null} />}
    </div>
  )
}

/** The month's salary bill and how much of it is settled. */
function MonthHero({
  label,
  salary,
  settled,
  settledCount,
  count,
  advance,
}: {
  label: string
  salary: number
  settled: number
  settledCount: number
  count: number
  advance: number
}) {
  return (
    <div className="rounded-2xl bg-gradient-to-br from-teal-600 to-teal-800 p-4 text-white shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-teal-100">Salary for {label}</p>
      <p className="mt-0.5 text-3xl font-bold tabular-nums">{formatRupees(salary)}</p>
      <p className="text-sm font-semibold text-teal-100">
        {count > 0 && settledCount === count ? 'Everyone is settled ✓' : `${settledCount} of ${count} settled`}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <HeroFigure label="Settled" value={formatRupees(settled)} />
        <HeroFigure label="Advance with staff" value={formatRupees(advance)} />
      </div>
    </div>
  )
}
