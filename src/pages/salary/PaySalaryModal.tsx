import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { Chip } from '../../components/Chip'
import { Field } from '../../components/Field'
import { useRecordSalaryPayments, salaryErrorMessage, type NewSalaryPayment, type SalaryWorker } from '../../hooks/useSalary'
import { isFutureISODate, todayISODate } from '../../lib/date'
import { formatRupees } from '../../lib/format'
import { toPaise, fromPaise, type Period } from '../../lib/salary'
import { useToast } from '../../lib/toast'
import { inputClass, labelClass, parseMoneyInput } from './salaryHelpers'

type CashMethod = 'cash' | 'upi' | 'bank'

const METHODS: { value: CashMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'bank', label: 'Bank' },
]

/**
 * Pay a worker — toward a pay period (period set) or as an advance (period
 * null). A salary can be settled partly from advance already given, the
 * rest in cash/UPI/bank; the two parts are saved as two payments. Nothing
 * here edits an earlier payment.
 */
export function PaySalaryModal({
  open,
  onClose,
  worker,
  period,
  periodLabel,
  pending,
  advanceLeft,
  runningAccount = false,
}: {
  open: boolean
  onClose: () => void
  worker: SalaryWorker
  /** null → giving an advance. */
  period: Period | null
  periodLabel: string
  /** What's due now: the period's pending amount, or an operator's total due. */
  pending: number
  advanceLeft: number
  /**
   * Operators: paid on a running account. Any amount can be paid — less
   * carries the rest into next week, more becomes an advance.
   */
  runningAccount?: boolean
}) {
  const record = useRecordSalaryPayments()
  const { showToast } = useToast()
  const isAdvance = period === null

  // Mounted fresh each time it opens: a salary starts at the full pending amount.
  const [amount, setAmount] = useState(isAdvance || pending <= 0 ? '' : String(pending))
  const [fromAdvance, setFromAdvance] = useState('')
  const [method, setMethod] = useState<CashMethod>('cash')
  const [date, setDate] = useState(todayISODate())
  const [note, setNote] = useState('')

  const cashParsed = parseMoneyInput(amount, 'Amount')
  const advParsed = parseMoneyInput(fromAdvance, 'From advance')
  const cashPaise = 'value' in cashParsed ? toPaise(cashParsed.value) : 0
  const advPaise = 'value' in advParsed ? toPaise(advParsed.value) : 0
  const totalPaise = cashPaise + advPaise
  const pendingPaise = toPaise(pending)
  const leftAfter = fromPaise(Math.max(0, pendingPaise - totalPaise))

  /** Use advance first, as much as covers the pending amount; the rest in cash. */
  function applyAdvance() {
    const adv = Math.min(toPaise(advanceLeft), pendingPaise)
    setFromAdvance(adv > 0 ? String(fromPaise(adv)) : '')
    const rest = pendingPaise - adv
    setAmount(rest > 0 ? String(fromPaise(rest)) : '')
  }

  function handleSave() {
    if ('error' in cashParsed) return showToast(cashParsed.error, 'error')
    if ('error' in advParsed) return showToast(advParsed.error, 'error')
    if (!date || isFutureISODate(date)) return showToast('Payment date cannot be in the future', 'error')
    if (totalPaise <= 0) return showToast('Enter the amount paid', 'error')
    if (advPaise > toPaise(advanceLeft)) {
      return showToast(`Only ${formatRupees(advanceLeft)} of advance is left to adjust`, 'error')
    }
    if (!isAdvance && !runningAccount && totalPaise > pendingPaise) {
      return showToast(
        pendingPaise > 0
          ? `That is more than the ${formatRupees(pending)} pending — give the extra as an advance instead`
          : 'Nothing is pending for this period — give it as an advance instead',
        'error',
      )
    }

    const base = {
      worker_id: worker.id,
      paid_on: date,
      kind: isAdvance ? 'advance' : 'salary',
      period_start: period?.start ?? null,
      period_end: period?.end ?? null,
      notes: note.trim() || null,
    } as const
    const payments: NewSalaryPayment[] = []
    if (advPaise > 0) payments.push({ ...base, amount: fromPaise(advPaise), method: 'advance_adjust' })
    if (cashPaise > 0) payments.push({ ...base, amount: fromPaise(cashPaise), method })

    record.mutate(payments, {
      onSuccess: () => {
        showToast(
          isAdvance
            ? `Advance of ${formatRupees(fromPaise(totalPaise))} given to ${worker.name}`
            : `${formatRupees(fromPaise(totalPaise))} paid to ${worker.name}`,
        )
        onClose()
      },
      onError: (err) => showToast(salaryErrorMessage(err, 'Could not save the payment'), 'error'),
    })
  }

  return (
    <Modal title={isAdvance ? 'Give Advance' : 'Pay Salary'} open={open} onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm dark:bg-slate-800/60">
          <p className="font-semibold text-slate-900 dark:text-slate-100">{worker.name}</p>
          <p className="text-slate-500 dark:text-slate-400">
            {isAdvance
              ? runningAccount
                ? 'Advance — counts in the week of the date below, taken off what he earns next'
                : 'Advance — taken off a later salary'
              : periodLabel}
          </p>
          {!isAdvance && (
            <p className="mt-1 font-semibold text-red-600 dark:text-red-400">
              {runningAccount ? 'Total due' : 'Pending'} {formatRupees(pending)}
            </p>
          )}
          {advanceLeft > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-400">Advance not yet adjusted: {formatRupees(advanceLeft)}</p>
          )}
        </div>

        {!isAdvance && advanceLeft > 0 && pending > 0 && (
          <div>
            <span className={labelClass}>Take from advance (₹)</span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                inputMode="decimal"
                value={fromAdvance}
                onChange={(e) => setFromAdvance(e.target.value)}
                placeholder="0"
                className={inputClass}
              />
              <button
                type="button"
                onClick={applyAdvance}
                className="shrink-0 whitespace-nowrap rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
              >
                Use advance
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">No cash moves for this part.</p>
          </div>
        )}

        <div>
          <span className={labelClass}>{isAdvance ? 'Advance amount (₹)' : 'Amount paid now (₹)'}</span>
          <div className="flex items-center gap-2">
            <input
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className={`${inputClass} text-lg font-bold`}
            />
            {!isAdvance && pending > 0 && (
              <button
                type="button"
                onClick={() => {
                  setFromAdvance('')
                  setAmount(String(pending))
                }}
                className="shrink-0 whitespace-nowrap rounded-lg bg-green-600 px-3.5 py-2.5 text-sm font-semibold text-white hover:bg-green-700"
              >
                Pay full
              </button>
            )}
          </div>
          {!isAdvance && totalPaise > 0 && totalPaise <= pendingPaise && (
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {leftAfter > 0
                ? runningAccount
                  ? `${formatRupees(leftAfter)} will be carried to next week`
                  : `${formatRupees(leftAfter)} will still be pending`
                : 'Fully paid after this'}
            </p>
          )}
          {!isAdvance && runningAccount && totalPaise > pendingPaise && (
            <p className="mt-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
              {formatRupees(fromPaise(totalPaise - pendingPaise))} more than due — it will be an advance, taken off
              next week’s pay
            </p>
          )}
        </div>

        {cashPaise > 0 && (
          <div>
            <span className={labelClass}>Paid by</span>
            <div className="flex flex-wrap gap-2">
              {METHODS.map((m) => (
                <Chip key={m.value} label={m.label} selected={method === m.value} onClick={() => setMethod(m.value)} />
              ))}
            </div>
          </div>
        )}

        <Field label="Payment date" type="date" value={date} max={todayISODate()} onChange={(e) => setDate(e.target.value)} />
        <Field label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Paid by Ramesh" />

        <button
          type="button"
          onClick={handleSave}
          disabled={record.isPending}
          className="w-full rounded-lg bg-green-600 py-3 text-base font-bold text-white hover:bg-green-700 disabled:opacity-50"
        >
          {record.isPending ? 'Saving…' : isAdvance ? 'Save Advance' : `Save Payment${totalPaise > 0 ? ` — ${formatRupees(fromPaise(totalPaise))}` : ''}`}
        </button>
      </div>
    </Modal>
  )
}
