import { useState } from 'react'
import { HandCoins, History, Wallet } from 'lucide-react'
import type { SalaryWorker } from '../../hooks/useSalary'
import { formatRupees } from '../../lib/format'
import { METHOD_LABEL, advanceOutstanding, type OperatorAccount, type Period } from '../../lib/salary'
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
  const { payment, payments, account } = summary
  // Operators run on an account: the advance is already inside the balance.
  const advanceLeft = account ? 0 : advanceOutstanding(data.payments, worker.id)
  const payDue = account ? Math.max(0, account.due) : payment.pending

  return (
    <SectionCard title="Salary & Payments" action={<StatusBadge status={payment.status} />}>
      <div className="space-y-3">
        {account ? (
          <OperatorAccountLines account={account} />
        ) : (
          <MoneyTriplet payable={payment.payable} paid={payment.paid} pending={payment.pending} />
        )}
        {!account && payment.overpaid > 0 && (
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
                  {dateText(p.paid_on)} · {p.kind === 'advance' ? 'Advance · ' : ''}
                  {METHOD_LABEL[p.method]}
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
            disabled={payDue <= 0}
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

/**
 * An operator's week as a running account:
 *   brought forward + earned this week − paid this week = carried forward.
 * A balance below zero is money he has received ahead (an advance).
 */
function OperatorAccountLines({ account }: { account: OperatorAccount }) {
  const balance = (n: number) =>
    n < 0 ? `${formatRupees(-n)} advance with him` : n > 0 ? `${formatRupees(n)} to pay` : 'Nothing'
  const row = (label: string, value: string, className = '') => (
    <li className={`flex items-baseline justify-between gap-2 ${className}`}>
      <span>{label}</span>
      <span className="text-right tabular-nums">{value}</span>
    </li>
  )
  const cf = account.carriedForward
  return (
    <ul className="space-y-1 text-sm text-slate-700 dark:text-slate-300">
      {row(
        'Brought forward',
        balance(account.broughtForward),
        account.broughtForward < 0 ? 'text-amber-700 dark:text-amber-400' : '',
      )}
      {row('Earned this week', formatRupees(account.earned))}
      {row('Total due', formatRupees(account.due), 'border-t border-slate-200 pt-1 font-semibold dark:border-slate-700')}
      {row('Paid this week', `− ${formatRupees(account.paid)}`, 'text-green-700 dark:text-green-400')}
      {row(
        cf < 0 ? 'Advance with him' : 'Carry to next week',
        formatRupees(Math.abs(cf)),
        `rounded-lg px-2 py-1.5 text-base font-bold ${
          cf > 0
            ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
            : cf < 0
              ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
              : 'bg-green-50 text-green-800 dark:bg-green-950/40 dark:text-green-300'
        }`,
      )}
    </ul>
  )
}
