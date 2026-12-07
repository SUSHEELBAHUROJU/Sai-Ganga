import { useState } from 'react'
import { HandCoins, History } from 'lucide-react'
import { formatRupees } from '../../lib/format'
import { METHOD_LABEL, advanceOutstanding, settlementSplit, sumMoney, type Period } from '../../lib/salary'
import { PaySalaryModal } from './PaySalaryModal'
import { SettleSalaryModal } from './SettleSalaryModal'
import { WorkerHistoryModal } from './WorkerHistoryModal'
import { buildWorkerReport, type SalaryRangeData, type WorkerPeriod } from './salaryData'
import { SectionCard, SharePdfButton, StatusBadge } from './shared'
import { loadPdf } from './salaryHelpers'

const dateText = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

export type PayingState = 'salary' | 'advance' | null

/** What the Pay button can pay now; operators can always pay (extra becomes an advance). */
function payInfo(summary: WorkerPeriod) {
  const toPay = summary.payment.pending
  return { toPay, canPay: summary.account !== null || toPay > 0 }
}

/**
 * The big balance card at the top of a worker's page: what's left to pay
 * this week / month, and how it was worked out.
 */
export function BalanceCard({
  summary,
  data,
  periodWord,
  onAdvance,
}: {
  summary: WorkerPeriod
  data: SalaryRangeData
  periodWord: 'week' | 'month'
  onAdvance: () => void
}) {
  const { payment, account, worker } = summary
  // Operators run on an account: an advance is already inside the balance.
  const advanceLeft = account ? 0 : advanceOutstanding(data.payments, worker.id)

  let headline: { label: string; amount: string; tone: string }
  if (payment.pending > 0) {
    headline = { label: 'To pay', amount: formatRupees(payment.pending), tone: 'text-red-600 dark:text-red-400' }
  } else if (account && payment.overpaid > 0) {
    headline = {
      label: 'Advance with him',
      amount: formatRupees(payment.overpaid),
      tone: 'text-amber-700 dark:text-amber-400',
    }
  } else if (payment.status === 'no_work') {
    headline = { label: 'To pay', amount: formatRupees(0), tone: 'text-slate-400' }
  } else {
    headline = { label: 'Fully paid', amount: '✓', tone: 'text-green-700 dark:text-green-400' }
  }

  const line = (label: string, value: string, className = '') => (
    <li className={`flex items-baseline justify-between gap-2 py-1 ${className}`}>
      <span>{label}</span>
      <span className="text-right font-semibold tabular-nums">{value}</span>
    </li>
  )

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">{headline.label}</p>
          <p className={`text-3xl font-bold tabular-nums ${headline.tone}`}>{headline.amount}</p>
        </div>
        <StatusBadge status={payment.status} />
      </div>

      <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100 text-sm text-slate-700 dark:divide-slate-800 dark:border-slate-800 dark:text-slate-300">
        {account ? (
          <>
            {account.broughtForward !== 0 &&
              line(
                account.broughtForward > 0 ? 'Balance from last week' : 'Advance from last week',
                account.broughtForward > 0
                  ? `+ ${formatRupees(account.broughtForward)}`
                  : `− ${formatRupees(-account.broughtForward)}`,
                account.broughtForward < 0 ? 'text-amber-700 dark:text-amber-400' : '',
              )}
            {line('Earned this week', `+ ${formatRupees(account.earned)}`)}
            {line('Paid this week', `− ${formatRupees(account.paid)}`, 'text-green-700 dark:text-green-400')}
          </>
        ) : (
          <>
            {line(`Earned this ${periodWord}`, formatRupees(payment.payable))}
            {line('Paid', `− ${formatRupees(payment.paid)}`, 'text-green-700 dark:text-green-400')}
          </>
        )}
      </ul>

      {account && payment.pending > 0 && (
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Whatever is not paid moves to next week.</p>
      )}
      {!account && payment.overpaid > 0 && (
        <p className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-400">
          Paid {formatRupees(payment.overpaid)} more than earned — the work was changed after paying.
        </p>
      )}
      {advanceLeft > 0 && (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          Advance not yet adjusted: {formatRupees(advanceLeft)}
        </p>
      )}

      <button
        type="button"
        onClick={onAdvance}
        className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-2 border-amber-300 bg-amber-50 text-sm font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
      >
        <HandCoins className="h-4 w-4" />
        Give Advance
      </button>
    </section>
  )
}

/**
 * A monthly employee's month: the salary, and whether it has been settled.
 * They are settled in full each month — nothing is carried to the next — so
 * there is no "to pay" balance here, only what will be handed over.
 */
export function SettleCard({
  summary,
  data,
  monthText,
  onAdvance,
}: {
  summary: WorkerPeriod
  data: SalaryRangeData
  monthText: string
  onAdvance: () => void
}) {
  const { payment, worker, payments } = summary
  const advanceLeft = advanceOutstanding(data.payments, worker.id)
  const settled = payment.paid > 0
  const split = settlementSplit(payment.pending, advanceLeft)
  const cashPaid = sumMoney(payments.filter((p) => p.method !== 'advance_adjust').map((p) => p.amount))
  const lastDate = payments.map((p) => p.paid_on).sort().at(-1)

  const line = (label: string, value: string, className = '') => (
    <li className={`flex items-baseline justify-between gap-2 py-1 ${className}`}>
      <span>{label}</span>
      <span className="text-right font-semibold tabular-nums">{value}</span>
    </li>
  )

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Salary for {monthText}
          </p>
          <p className="text-3xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatRupees(payment.payable)}
          </p>
        </div>
        <StatusBadge status={payment.status} category="employee" />
      </div>

      <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100 text-sm text-slate-700 dark:divide-slate-800 dark:border-slate-800 dark:text-slate-300">
        {settled && (
          <>
            {payment.fromAdvance > 0 &&
              line('Taken from advance', formatRupees(payment.fromAdvance), 'text-amber-700 dark:text-amber-400')}
            {line(
              `Given in hand${lastDate ? ` · ${dateText(lastDate)}` : ''}`,
              formatRupees(cashPaid),
              'text-green-700 dark:text-green-400',
            )}
          </>
        )}
        {payment.pending > 0 && (
          <>
            {settled && line('Salary went up after settling', formatRupees(payment.pending))}
            {split.fromAdvance > 0 &&
              line('Advance to deduct', `− ${formatRupees(split.fromAdvance)}`, 'text-amber-700 dark:text-amber-400')}
            {line(settled ? 'Still to give' : 'To give when settling', formatRupees(split.cash), 'font-bold')}
          </>
        )}
      </ul>

      {payment.overpaid > 0 && (
        <p className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-400">
          Settled {formatRupees(payment.overpaid)} more than the salary — attendance was changed after settling.
        </p>
      )}
      {advanceLeft > 0 && (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          Advance with {worker.name}: {formatRupees(advanceLeft)}
        </p>
      )}

      <button
        type="button"
        onClick={onAdvance}
        className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border-2 border-amber-300 bg-amber-50 text-sm font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
      >
        <HandCoins className="h-4 w-4" />
        Give Advance
      </button>
    </section>
  )
}

/** Payments made for this week / month, plus the full history and the slip PDF. */
export function PaymentsCard({
  summary,
  period,
  periodLabel,
  data,
}: {
  summary: WorkerPeriod
  period: Period
  periodLabel: string
  data: SalaryRangeData
}) {
  const [historyOpen, setHistoryOpen] = useState(false)
  const { worker, payments } = summary
  return (
    <SectionCard title="Payments">
      {payments.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Nothing paid for this period yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {payments.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 py-2">
              <span className="min-w-0">
                <span className="block font-medium text-slate-800 dark:text-slate-200">
                  {dateText(p.paid_on)} · {p.kind === 'advance' ? 'Advance · ' : ''}
                  {METHOD_LABEL[p.method]}
                </span>
                {p.notes && <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{p.notes}</span>}
              </span>
              <span
                className={`shrink-0 font-bold tabular-nums ${
                  p.kind === 'advance' ? 'text-amber-700 dark:text-amber-400' : 'text-green-700 dark:text-green-400'
                }`}
              >
                {formatRupees(p.amount)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setHistoryOpen(true)}
          className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border-2 border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <History className="h-4 w-4" />
          History
        </button>
        <SharePdfButton
          variant="outline"
          label="Share Slip"
          title={`${worker.name} — ${periodLabel}`}
          build={async () =>
            (await loadPdf()).generateSalaryWorkerBlob(buildWorkerReport(worker, [period], data, periodLabel))
          }
        />
      </div>
      {historyOpen && <WorkerHistoryModal open onClose={() => setHistoryOpen(false)} worker={worker} />}
    </SectionCard>
  )
}

/** The Pay / Give Advance sheet, opened from the page's buttons. */
export function PaySheet({
  paying,
  onClose,
  summary,
  period,
  periodLabel,
  data,
}: {
  paying: PayingState
  onClose: () => void
  summary: WorkerPeriod
  period: Period
  periodLabel: string
  data: SalaryRangeData
}) {
  if (!paying) return null
  const { worker, account, payment } = summary
  if (paying === 'salary' && summary.employee) {
    return (
      <SettleSalaryModal
        onClose={onClose}
        worker={worker}
        period={period}
        periodLabel={periodLabel}
        toSettle={payment.pending}
        advanceLeft={advanceOutstanding(data.payments, worker.id)}
        unmarked={summary.employee.unmarked}
      />
    )
  }
  return (
    <PaySalaryModal
      open
      onClose={onClose}
      worker={worker}
      period={paying === 'salary' ? period : null}
      periodLabel={periodLabel}
      pending={payment.pending}
      advanceLeft={account ? 0 : advanceOutstanding(data.payments, worker.id)}
      runningAccount={account !== null}
    />
  )
}

/** The Pay button for the bottom bar; for a monthly employee, Settle. */
export function PayButton({ summary, onPay }: { summary: WorkerPeriod; onPay: () => void }) {
  const { toPay, canPay } = payInfo(summary)
  if (summary.employee) {
    const settled = summary.payment.paid > 0
    return (
      <button
        type="button"
        onClick={onPay}
        disabled={!canPay}
        className="inline-flex min-h-[52px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-green-600 px-3 text-base font-bold text-white shadow-sm hover:bg-green-700 disabled:bg-slate-300 disabled:text-slate-600 dark:disabled:bg-slate-700 dark:disabled:text-slate-400"
      >
        {canPay ? (settled ? 'Settle the difference' : 'Settle Salary') : settled ? 'Settled ✓' : 'No salary'}
      </button>
    )
  }
  return (
    <button
      type="button"
      onClick={onPay}
      disabled={!canPay}
      className="inline-flex min-h-[52px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-green-600 px-3 text-base font-bold text-white shadow-sm hover:bg-green-700 disabled:bg-slate-300 disabled:text-slate-600 dark:disabled:bg-slate-700 dark:disabled:text-slate-400"
    >
      {toPay > 0 ? `Pay ${formatRupees(toPay)}` : canPay ? 'Pay' : 'All paid ✓'}
    </button>
  )
}
