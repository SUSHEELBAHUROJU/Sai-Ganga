import { useState } from 'react'
import { HandCoins, History, Wallet } from 'lucide-react'
import type { SalaryWorker } from '../../../hooks/useSalary'
import { formatRupees } from '../../../lib/format'
import { METHOD_LABEL, advanceOutstanding, type Period } from '../../../lib/salary'
import { PaySalaryModal } from './PaySalaryModal'
import { WorkerHistoryModal } from './WorkerHistoryModal'
import { buildWorkerReport, type SalaryRangeData, type WorkerPeriod } from './salaryData'
import { MoneyTriplet, SectionCard, SharePdfButton, StatusBadge } from './shared'
import { loadPdf } from './salaryHelpers'

const dateText = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

/**
 * The money half of a worker's week or month: salary, paid, pending and
 * status; the payments toward it; and Pay, Give Advance, History and the
 * PDF. Shared by all three kinds of worker.
 */
export function PaymentSection({
  worker,
  period,
  periodLabel,
  summary,
  data,
}: {
  worker: SalaryWorker
  period: Period
  periodLabel: string
  summary: WorkerPeriod
  data: SalaryRangeData
}) {
  const [paying, setPaying] = useState<'salary' | 'advance' | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const advanceLeft = advanceOutstanding(data.payments, worker.id)
  const { payment, payments } = summary

  return (
    <SectionCard title="Salary & Payments" action={<StatusBadge status={payment.status} />}>
      <div className="space-y-3">
        <MoneyTriplet payable={payment.payable} paid={payment.paid} pending={payment.pending} />
        {payment.overpaid > 0 && (
          <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
            Paid {formatRupees(payment.overpaid)} more than earned — the work records changed after paying.
          </p>
        )}
        {advanceLeft > 0 && (
          <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
            Advance not yet adjusted: {formatRupees(advanceLeft)}
          </p>
        )}

        {payments.length > 0 && (
          <ul className="space-y-1 text-sm">
            {payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-300">
                  {dateText(p.paid_on)} · {METHOD_LABEL[p.method]}
                  {p.notes ? ` · ${p.notes}` : ''}
                </span>
                <span className="font-semibold tabular-nums text-green-700 dark:text-green-400">{formatRupees(p.amount)}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setPaying('salary')}
            disabled={payment.pending <= 0}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-green-600 text-sm font-bold text-white hover:bg-green-700 disabled:opacity-40"
          >
            <Wallet className="h-4 w-4" />
            Pay
          </button>
          <button
            type="button"
            onClick={() => setPaying('advance')}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 text-sm font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
          >
            <HandCoins className="h-4 w-4" />
            Give Advance
          </button>
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <History className="h-4 w-4" />
            History
          </button>
          <SharePdfButton
            title={`${worker.name} — ${periodLabel}`}
            build={async () =>
              (await loadPdf()).generateSalaryWorkerBlob(buildWorkerReport(worker, [period], data, periodLabel))
            }
          />
        </div>
      </div>

      {paying && (
        <PaySalaryModal
          open
        onClose={() => setPaying(null)}
        worker={worker}
        period={paying === 'salary' ? period : null}
        periodLabel={periodLabel}
        pending={payment.pending}
        advanceLeft={advanceLeft}
        />
      )}
      {historyOpen && <WorkerHistoryModal open onClose={() => setHistoryOpen(false)} worker={worker} />}
    </SectionCard>
  )
}
