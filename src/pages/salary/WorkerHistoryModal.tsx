import { useMemo, useState } from 'react'
import { Ban } from 'lucide-react'
import { Modal } from '../../components/Modal'
import { LoadingState } from '../../components/States'
import { useVoidSalaryPayment, salaryErrorMessage, type SalaryWorker } from '../../hooks/useSalary'
import { todayISODate } from '../../lib/date'
import { formatRupees } from '../../lib/format'
import {
  METHOD_LABEL,
  monthKey,
  monthPeriod,
  shiftMonth,
  shiftWeek,
  payWeekFor,
  type Period,
  type SalaryPayment,
} from '../../lib/salary'
import { useToast } from '../../lib/toast'
import { buildWorkerReport, payPeriodLabel, paymentForLabel, summarizeWorkerPeriod, workerAdvance } from './salaryData'
import { SharePdfButton, StatusBadge } from './shared'
import { inputClass, loadPdf, useSalaryRange } from './salaryHelpers'

const HISTORY_PERIODS = 12

/** The worker's last 12 pay periods, newest first. */
function recentPeriods(worker: SalaryWorker): Period[] {
  const today = todayISODate()
  if (worker.category === 'employee') {
    const month = monthKey(today)
    return Array.from({ length: HISTORY_PERIODS }, (_, i) => monthPeriod(shiftMonth(month, -i)))
  }
  const week = payWeekFor(worker.category, today)
  return Array.from({ length: HISTORY_PERIODS }, (_, i) => shiftWeek(week, -i))
}

const dateText = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

/** Individual salary and payment history: what each recent period earned and every payment made. */
export function WorkerHistoryModal({
  open,
  onClose,
  worker,
}: {
  open: boolean
  onClose: () => void
  worker: SalaryWorker
}) {
  const periods = useMemo(() => recentPeriods(worker), [worker])
  const from = periods[periods.length - 1].start
  const to = periods[0].end
  const { data, isLoading } = useSalaryRange(from, to)
  const voidPayment = useVoidSalaryPayment()
  const { showToast } = useToast()
  const [voiding, setVoiding] = useState<SalaryPayment | null>(null)
  const [reason, setReason] = useState('')

  const rows = useMemo(
    () => (data ? periods.map((p) => summarizeWorkerPeriod(worker, p, data)) : []),
    [data, periods, worker],
  )
  const payments = useMemo(
    () => (data?.payments ?? []).filter((p) => p.worker_id === worker.id),
    [data, worker.id],
  )
  const advanceLeft = data ? workerAdvance(worker, data) : 0

  function handleVoid() {
    if (!voiding) return
    if (!reason.trim()) return showToast('Say why this payment is being voided', 'error')
    voidPayment.mutate(
      { id: voiding.id, reason: reason.trim() },
      {
        onSuccess: () => {
          showToast('Payment voided — it stays in the history, struck through')
          setVoiding(null)
          setReason('')
        },
        onError: (err) => showToast(salaryErrorMessage(err, 'Could not void the payment'), 'error'),
      },
    )
  }

  return (
    <>
      <Modal title={`${worker.name} — History`} open={open && !voiding} onClose={onClose} maxWidthClass="md:max-w-xl">
        {isLoading || !data ? (
          <LoadingState />
        ) : (
          <div className="space-y-5">
            {advanceLeft > 0 && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                {worker.category === 'operator' ? 'Advance with him' : 'Advance not yet adjusted'}: {formatRupees(advanceLeft)}
              </p>
            )}

            <section>
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Last {HISTORY_PERIODS} {worker.category === 'employee' ? 'months' : 'weeks'}
              </h4>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {rows.map((r) => (
                  <li key={r.period.start} className="flex items-center gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {payPeriodLabel(worker.category, r.period)}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {r.workText} · {formatRupees(r.payment.payable)} · {worker.category === 'employee' ? 'settled' : 'paid'}{' '}
                        {formatRupees(r.payment.paid)}
                        {r.payment.pending > 0 && worker.category !== 'employee' && (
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
                    <StatusBadge status={r.payment.status} category={worker.category} />
                    <SharePdfButton
                      compact
                      label={`Share ${payPeriodLabel(worker.category, r.period)} PDF`}
                      title={`${worker.name} — ${payPeriodLabel(worker.category, r.period)}`}
                      build={async () =>
                        (await loadPdf()).generateSalaryWorkerBlob(
                          buildWorkerReport(worker, [r.period], data, payPeriodLabel(worker.category, r.period)),
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            </section>

            <section>
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                All payments
              </h4>
              {payments.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">No payments yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {payments.map((p) => {
                    const voided = p.voided_at !== null
                    return (
                      <li key={p.id} className="flex items-center gap-2 px-3 py-2">
                        <div className={`min-w-0 flex-1 ${voided ? 'opacity-60' : ''}`}>
                          <p
                            className={`text-sm font-bold tabular-nums ${
                              voided
                                ? 'text-slate-500 line-through'
                                : p.kind === 'advance'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-green-700 dark:text-green-400'
                            }`}
                          >
                            {formatRupees(p.amount)}{' '}
                            <span className="text-xs font-semibold text-slate-500 no-underline dark:text-slate-400">
                              {METHOD_LABEL[p.method]}
                            </span>
                          </p>
                          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                            {dateText(p.paid_on)} · {paymentForLabel(worker.category, p)}
                            {p.notes ? ` · ${p.notes}` : ''}
                          </p>
                          {voided && (
                            <p className="truncate text-xs font-semibold text-red-600 dark:text-red-400">
                              Voided: {p.void_reason}
                            </p>
                          )}
                        </div>
                        {!voided && (
                          <button
                            type="button"
                            onClick={() => {
                              setReason('')
                              setVoiding(p)
                            }}
                            className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Void
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </div>
        )}
      </Modal>

      <Modal title="Void this payment?" open={voiding !== null} onClose={() => setVoiding(null)}>
        {voiding && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {formatRupees(voiding.amount)} on {dateText(voiding.paid_on)} ({METHOD_LABEL[voiding.method]}). It stays in
              the history, struck through, and stops counting as paid
              {voiding.method !== 'advance_adjust' ? '; its expense entry is removed' : ''}. To correct an amount, void it
              and record the right one.
            </p>
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">Reason</span>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Wrong amount entered"
                className={inputClass}
              />
            </label>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setVoiding(null)}
                className="min-h-[44px] rounded-lg px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleVoid}
                disabled={voidPayment.isPending}
                className="min-h-[44px] rounded-lg bg-red-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                {voidPayment.isPending ? 'Voiding…' : 'Void Payment'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  )
}
