import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { Chip } from '../../components/Chip'
import { Field } from '../../components/Field'
import { useRecordSalaryPayments, salaryErrorMessage, type NewSalaryPayment, type SalaryWorker } from '../../hooks/useSalary'
import { isFutureISODate, todayISODate } from '../../lib/date'
import { formatRupees } from '../../lib/format'
import { fromPaise, settlementSplit, toPaise, type Period } from '../../lib/salary'
import { useToast } from '../../lib/toast'
import { inputClass, labelClass, parseMoneyInput } from './salaryHelpers'

type CashMethod = 'cash' | 'upi' | 'bank'

const METHODS: { value: CashMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'bank', label: 'Bank' },
]

/**
 * Settle a monthly employee's salary for the month — all of it, at once.
 * Nothing is carried to the next month, so there is no "pay part now": the
 * advance with them comes off (they can change how much), and the rest is
 * what is handed over. Saved as two payments: one from the advance, one in
 * cash / UPI / bank.
 */
export function SettleSalaryModal({
  onClose,
  worker,
  period,
  periodLabel,
  toSettle,
  advanceLeft,
  unmarked,
}: {
  onClose: () => void
  worker: SalaryWorker
  period: Period
  periodLabel: string
  /** The month's salary not yet settled. */
  toSettle: number
  /** Advance given and not yet taken off a salary. */
  advanceLeft: number
  /** Days of the month with no attendance mark — they count as paid days. */
  unmarked: number
}) {
  const record = useRecordSalaryPayments()
  const { showToast } = useToast()
  const split = settlementSplit(toSettle, advanceLeft)
  const maxAdvancePaise = toPaise(split.fromAdvance)

  const [fromAdvance, setFromAdvance] = useState(split.fromAdvance > 0 ? String(split.fromAdvance) : '')
  const [method, setMethod] = useState<CashMethod>('cash')
  const [date, setDate] = useState(todayISODate())
  const [note, setNote] = useState('')

  const advParsed = parseMoneyInput(fromAdvance, 'From advance')
  const advPaise = 'value' in advParsed ? toPaise(advParsed.value) : 0
  const advanceTooMuch = advPaise > maxAdvancePaise
  const cashPaise = Math.max(0, toPaise(toSettle) - advPaise)

  function handleSave() {
    if ('error' in advParsed) return showToast(advParsed.error, 'error')
    if (advanceTooMuch) {
      return showToast(`At most ${formatRupees(fromPaise(maxAdvancePaise))} can come from the advance`, 'error')
    }
    if (!date || isFutureISODate(date)) return showToast('Settlement date cannot be in the future', 'error')
    if (toPaise(toSettle) <= 0) return showToast('Nothing to settle for this month', 'error')

    const base = {
      worker_id: worker.id,
      paid_on: date,
      kind: 'salary',
      period_start: period.start,
      period_end: period.end,
      notes: note.trim() || null,
    } as const
    const payments: NewSalaryPayment[] = []
    if (advPaise > 0) payments.push({ ...base, amount: fromPaise(advPaise), method: 'advance_adjust' })
    if (cashPaise > 0) payments.push({ ...base, amount: fromPaise(cashPaise), method })

    record.mutate(payments, {
      onSuccess: () => {
        showToast(`${periodLabel} settled for ${worker.name}`)
        onClose()
      },
      onError: (err) => showToast(salaryErrorMessage(err, 'Could not save the settlement'), 'error'),
    })
  }

  const line = (label: string, value: string, className = '') => (
    <div className={`flex items-baseline justify-between gap-2 py-1 ${className}`}>
      <span>{label}</span>
      <span className="font-semibold tabular-nums">{value}</span>
    </div>
  )

  return (
    <Modal title="Settle Salary" open onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm dark:bg-slate-800/60">
          <p className="font-semibold text-slate-900 dark:text-slate-100">{worker.name}</p>
          <p className="text-slate-500 dark:text-slate-400">{periodLabel}</p>
        </div>

        {unmarked > 0 && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
            {unmarked} {unmarked === 1 ? 'day is' : 'days are'} not marked and counted as paid. Mark attendance first if
            any of them were absent or half days.
          </p>
        )}

        {advanceLeft > 0 && (
          <div>
            <span className={labelClass}>Take from advance (₹)</span>
            <input
              type="text"
              inputMode="decimal"
              value={fromAdvance}
              onChange={(e) => setFromAdvance(e.target.value)}
              placeholder="0"
              className={inputClass}
            />
            <p className={`mt-1 text-xs ${advanceTooMuch ? 'font-semibold text-red-600' : 'text-slate-500 dark:text-slate-400'}`}>
              Advance with {worker.name}: {formatRupees(advanceLeft)}. Up to {formatRupees(fromPaise(maxAdvancePaise))} can
              come off this month.
            </p>
          </div>
        )}

        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 px-3 py-1 text-sm text-slate-700 dark:divide-slate-800 dark:border-slate-700 dark:text-slate-300">
          {line('Salary', formatRupees(toSettle))}
          {advPaise > 0 && !advanceTooMuch && line('From advance', `− ${formatRupees(fromPaise(advPaise))}`, 'text-amber-700 dark:text-amber-400')}
          <div className="flex items-baseline justify-between gap-2 py-2">
            <span className="font-bold text-slate-900 dark:text-slate-100">Give in hand</span>
            <span className="text-2xl font-bold tabular-nums text-green-700 dark:text-green-400">
              {formatRupees(fromPaise(cashPaise))}
            </span>
          </div>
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

        <Field label="Settled on" type="date" value={date} max={todayISODate()} onChange={(e) => setDate(e.target.value)} />
        <Field label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Paid by Ramesh" />

        <button
          type="button"
          onClick={handleSave}
          disabled={record.isPending || advanceTooMuch}
          className="w-full rounded-lg bg-green-600 py-3 text-base font-bold text-white hover:bg-green-700 disabled:opacity-50"
        >
          {record.isPending ? 'Saving…' : 'Settle Salary'}
        </button>
      </div>
    </Modal>
  )
}
