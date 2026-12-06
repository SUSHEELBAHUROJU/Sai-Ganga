import { useMemo, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Modal } from '../../../components/Modal'
import { Chip } from '../../../components/Chip'
import { LoadingState } from '../../../components/States'
import { ConfirmDialog } from '../../../components/ConfirmDialog'
import {
  useDeleteExtraWage,
  useDeleteProductionLine,
  useLastOperatorRates,
  useProductionTypes,
  useSaveExtraWage,
  useSaveProductionLine,
  salaryErrorMessage,
  type SalaryWorker,
} from '../../../hooks/useSalary'
import { todayISODate } from '../../../lib/date'
import { formatQty, formatRupees } from '../../../lib/format'
import {
  inPeriod,
  lineAmount,
  periodDates,
  shiftWeek,
  weekdayShort,
  type ExtraWage,
  type Period,
  type ProductionLine,
} from '../../../lib/salary'
import { useToast } from '../../../lib/toast'
import { PaymentSection } from './PaymentSection'
import { WorkerFormModal } from './WorkerFormModal'
import { payPeriodLabel, summarizeWorkerPeriod, weekLabel } from './salaryData'
import { PeriodNav, SectionCard } from './shared'
import { inputClass, labelClass, useSalaryRange } from './salaryHelpers'

const dayTitle = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })

const rateText = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 4 })

type Draft =
  | { kind: 'production'; id?: string; date: string; typeId: string; kg: string; rate: string; notes: string }
  | { kind: 'extra'; id?: string; date: string; amount: string; description: string }

/** Mon … Sun as chips; days after today can't be picked. */
function DayChips({ week, value, onChange }: { week: Period; value: string; onChange: (d: string) => void }) {
  const today = todayISODate()
  return (
    <div className="grid grid-cols-7 gap-1">
      {periodDates(week).map((d) => {
        const selected = d === value
        const future = d > today
        return (
          <button
            key={d}
            type="button"
            disabled={future}
            onClick={() => onChange(d)}
            className={`flex min-h-[48px] flex-col items-center justify-center rounded-lg border text-xs font-semibold transition-colors disabled:opacity-30 ${
              selected
                ? 'border-blue-600 bg-blue-600 text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            <span>{weekdayShort(d)}</span>
            <span className="text-[11px] font-normal">{Number(d.slice(8))}</span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * One operator's week: every production line and extra wage day by day,
 * adding and correcting them, and paying the week.
 */
export function OperatorWeekModal({
  open,
  onClose,
  worker,
  initialWeek,
}: {
  open: boolean
  onClose: () => void
  worker: SalaryWorker
  initialWeek: Period
}) {
  const [week, setWeek] = useState(initialWeek)
  const { data, isLoading } = useSalaryRange(week.start, week.end)
  const { data: types } = useProductionTypes()
  const { data: lastRates } = useLastOperatorRates()
  const saveLine = useSaveProductionLine()
  const deleteLine = useDeleteProductionLine()
  const saveExtra = useSaveExtraWage()
  const deleteExtra = useDeleteExtraWage()
  const { showToast } = useToast()

  const [draft, setDraft] = useState<Draft | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<
    { kind: 'production'; line: ProductionLine } | { kind: 'extra'; extra: ExtraWage } | null
  >(null)

  const summary = useMemo(() => (data ? summarizeWorkerPeriod(worker, week, data) : null), [data, worker, week])
  const activeTypes = (types ?? []).filter((t) => t.is_active)
  const today = todayISODate()
  const periodLabel = payPeriodLabel('operator', week)

  function defaultDay() {
    return inPeriod(today, week) ? today : week.start
  }

  function suggestedRate(typeId: string): string {
    const last = lastRates?.get(`${worker.id}:${typeId}`)
    const fallback = types?.find((t) => t.id === typeId)?.default_rate_per_kg ?? 0
    const rate = last ?? fallback
    return rate > 0 ? String(rate) : ''
  }

  function startProduction(line?: ProductionLine) {
    if (line) {
      setDraft({
        kind: 'production',
        id: line.id,
        date: line.work_date,
        typeId: line.production_type_id,
        kg: String(line.quantity_kg),
        rate: String(line.rate_per_kg),
        notes: line.notes ?? '',
      })
      return
    }
    const typeId = activeTypes[0]?.id ?? ''
    setDraft({ kind: 'production', date: defaultDay(), typeId, kg: '', rate: suggestedRate(typeId), notes: '' })
  }

  function startExtra(extra?: ExtraWage) {
    setDraft(
      extra
        ? { kind: 'extra', id: extra.id, date: extra.work_date, amount: String(extra.amount), description: extra.description ?? '' }
        : { kind: 'extra', date: defaultDay(), amount: '', description: '' },
    )
  }

  function handleSaveDraft() {
    if (!draft) return
    if (draft.date > today) return showToast('Date can’t be in the future', 'error')
    if (draft.kind === 'production') {
      if (!draft.typeId) return showToast('Choose what was produced', 'error')
      if (!/^\d+(\.\d{1,3})?$/.test(draft.kg.trim()) || Number(draft.kg) <= 0) {
        return showToast('Enter the quantity in kg (up to 3 decimals)', 'error')
      }
      if (!/^\d+(\.\d{1,4})?$/.test(draft.rate.trim())) return showToast('Enter the rate per kg (up to 4 decimals)', 'error')
      const wasNew = !draft.id
      saveLine.mutate(
        {
          id: draft.id,
          worker_id: worker.id,
          work_date: draft.date,
          production_type_id: draft.typeId,
          quantity_kg: Number(draft.kg),
          rate_per_kg: Number(draft.rate),
          notes: draft.notes.trim() || null,
        },
        {
          onSuccess: () => {
            showToast(`Saved — ${formatRupees(lineAmount(draft.kg, draft.rate))}`)
            // Keep the form open for the next line of the same day.
            setDraft(wasNew ? { ...draft, kg: '', notes: '' } : null)
          },
          onError: (err) => showToast(salaryErrorMessage(err, 'Could not save'), 'error'),
        },
      )
      return
    }
    if (!/^\d+(\.\d{1,2})?$/.test(draft.amount.trim()) || Number(draft.amount) <= 0) {
      return showToast('Enter the extra wage in rupees', 'error')
    }
    saveExtra.mutate(
      {
        id: draft.id,
        worker_id: worker.id,
        work_date: draft.date,
        amount: Number(draft.amount),
        description: draft.description.trim() || null,
      },
      {
        onSuccess: () => {
          showToast('Extra wage saved')
          setDraft(null)
        },
        onError: (err) => showToast(salaryErrorMessage(err, 'Could not save'), 'error'),
      },
    )
  }

  function handleDelete() {
    if (!confirmDelete) return
    const done = {
      onSuccess: () => {
        showToast('Deleted')
        setConfirmDelete(null)
        setDraft(null)
      },
      onError: () => showToast('Could not delete', 'error'),
    }
    if (confirmDelete.kind === 'production') deleteLine.mutate(confirmDelete.line.id, done)
    else deleteExtra.mutate(confirmDelete.extra.id, done)
  }

  const op = summary?.operator
  const saving = saveLine.isPending || saveExtra.isPending
  const previewAmount =
    draft?.kind === 'production' && draft.kg && draft.rate ? lineAmount(draft.kg, draft.rate) : null

  return (
    <>
      <Modal
        title={worker.name}
        open={open && !editOpen && !confirmDelete}
        onClose={onClose}
        maxWidthClass="md:max-w-xl"
      >
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <PeriodNav
                label={`Week ${weekLabel(week)}`}
                sublabel="Monday to Sunday"
                onPrev={() => {
                  setDraft(null)
                  setWeek(shiftWeek(week, -1))
                }}
                onNext={() => {
                  setDraft(null)
                  setWeek(shiftWeek(week, 1))
                }}
                nextDisabled={week.end >= today}
              />
            </div>
            <button
              type="button"
              aria-label={`Edit ${worker.name}`}
              onClick={() => setEditOpen(true)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
            >
              <Pencil className="h-4 w-4" />
            </button>
          </div>
          {!worker.is_active && (
            <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Removed from the list — shown because this week has work or payments.
            </p>
          )}

          {isLoading || !summary || !op || !data ? (
            <LoadingState />
          ) : (
            <>
              {draft ? (
                <div className="space-y-3 rounded-xl border-2 border-blue-200 bg-blue-50/40 p-3 dark:border-blue-900 dark:bg-blue-950/20">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {draft.id ? 'Edit' : 'Add'} {draft.kind === 'production' ? 'production' : 'extra wage'}
                  </p>
                  <DayChips week={week} value={draft.date} onChange={(date) => setDraft({ ...draft, date })} />
                  {draft.kind === 'production' ? (
                    <>
                      <div>
                        <span className={labelClass}>What was produced</span>
                        <div className="flex flex-wrap gap-2">
                          {activeTypes.map((t) => (
                            <Chip
                              key={t.id}
                              label={t.name}
                              selected={draft.typeId === t.id}
                              selectedClass="border-blue-600 bg-blue-600 text-white"
                              onClick={() =>
                                setDraft({ ...draft, typeId: t.id, rate: draft.id ? draft.rate : suggestedRate(t.id) })
                              }
                            />
                          ))}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="block">
                          <span className={labelClass}>Quantity (kg)</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={draft.kg}
                            onChange={(e) => setDraft({ ...draft, kg: e.target.value })}
                            placeholder="0"
                            className={`${inputClass} text-lg font-bold`}
                          />
                        </label>
                        <label className="block">
                          <span className={labelClass}>Rate per kg (₹)</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={draft.rate}
                            onChange={(e) => setDraft({ ...draft, rate: e.target.value })}
                            placeholder="0.00"
                            className={`${inputClass} text-lg font-bold`}
                          />
                        </label>
                      </div>
                      {previewAmount !== null && (
                        <p className="text-sm font-semibold text-blue-800 dark:text-blue-300">
                          {formatQty(Number(draft.kg) || 0)} kg × ₹{rateText(Number(draft.rate) || 0)} = {formatRupees(previewAmount)}
                        </p>
                      )}
                      <label className="block">
                        <span className={labelClass}>Note (optional)</span>
                        <input
                          value={draft.notes}
                          onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                          placeholder="e.g. Night shift"
                          className={inputClass}
                        />
                      </label>
                    </>
                  ) : (
                    <>
                      <label className="block">
                        <span className={labelClass}>Extra wage (₹)</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={draft.amount}
                          onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
                          placeholder="0"
                          className={`${inputClass} text-lg font-bold`}
                        />
                      </label>
                      <label className="block">
                        <span className={labelClass}>Work done</span>
                        <input
                          value={draft.description}
                          onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                          placeholder="e.g. Loading, machine cleaning"
                          className={inputClass}
                        />
                      </label>
                    </>
                  )}
                  <div className="flex gap-2">
                    {draft.id && (
                      <button
                        type="button"
                        aria-label="Delete"
                        onClick={() => {
                          if (draft.kind === 'production') {
                            const line = op.lines.find((l) => l.id === draft.id)
                            if (line) setConfirmDelete({ kind: 'production', line })
                          } else {
                            const extra = op.extras.find((x) => x.id === draft.id)
                            if (extra) setConfirmDelete({ kind: 'extra', extra })
                          }
                        }}
                        className="flex min-h-[44px] w-11 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDraft(null)}
                      className="min-h-[44px] flex-1 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {draft.id ? 'Cancel' : 'Done'}
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveDraft}
                      disabled={saving}
                      className="min-h-[44px] flex-[2] rounded-lg bg-blue-600 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {saving ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => startProduction()}
                    disabled={activeTypes.length === 0 || week.start > today}
                    className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" />
                    Production
                  </button>
                  <button
                    type="button"
                    onClick={() => startExtra()}
                    disabled={week.start > today}
                    className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border-2 border-blue-600 text-sm font-bold text-blue-700 hover:bg-blue-50 disabled:opacity-40 dark:text-blue-300 dark:hover:bg-blue-950/40"
                  >
                    <Plus className="h-4 w-4" />
                    Extra Wage
                  </button>
                </div>
              )}

              <SectionCard title="Day by day">
                {op.days.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">Nothing entered for this week yet.</p>
                ) : (
                  <div className="space-y-3">
                    {op.days.map((day) => (
                      <div key={day.date}>
                        <div className="mb-1 flex items-baseline justify-between">
                          <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{dayTitle(day.date)}</p>
                          <p className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                            {formatRupees(day.total)}
                          </p>
                        </div>
                        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100 dark:divide-slate-800 dark:border-slate-800">
                          {day.lines.map((l) => (
                            <li key={l.id}>
                              <button
                                type="button"
                                onClick={() => startProduction(l)}
                                className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                <span className="min-w-0">
                                  <span className="block truncate text-sm font-medium text-slate-800 dark:text-slate-200">
                                    {l.type_name}
                                    {l.notes ? <span className="text-slate-500"> · {l.notes}</span> : null}
                                  </span>
                                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                                    {formatQty(l.quantity_kg)} kg × ₹{rateText(l.rate_per_kg)}
                                  </span>
                                </span>
                                <span className="shrink-0 text-sm font-semibold tabular-nums">{formatRupees(l.amount)}</span>
                              </button>
                            </li>
                          ))}
                          {day.extras.map((x) => (
                            <li key={x.id}>
                              <button
                                type="button"
                                onClick={() => startExtra(x)}
                                className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                <span className="min-w-0">
                                  <span className="block truncate text-sm font-medium text-amber-800 dark:text-amber-300">
                                    Extra wage{x.description ? ` · ${x.description}` : ''}
                                  </span>
                                </span>
                                <span className="shrink-0 text-sm font-semibold tabular-nums">{formatRupees(x.amount)}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>

              {op.days.length > 0 && (
                <SectionCard title="Week totals">
                  <ul className="space-y-1 text-sm">
                    {op.byType.map((t) => (
                      <li key={t.name} className="flex justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-300">
                          {t.name} · {formatQty(t.kg)} kg
                        </span>
                        <span className="tabular-nums">{formatRupees(t.amount)}</span>
                      </li>
                    ))}
                    {op.extraAmount > 0 && (
                      <li className="flex justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-300">Extra daily wages</span>
                        <span className="tabular-nums">{formatRupees(op.extraAmount)}</span>
                      </li>
                    )}
                    <li className="flex justify-between gap-2 border-t border-slate-200 pt-1 font-bold dark:border-slate-700">
                      <span>Total · {formatQty(op.productionKg)} kg</span>
                      <span className="tabular-nums">{formatRupees(op.payable)}</span>
                    </li>
                  </ul>
                </SectionCard>
              )}

              <PaymentSection worker={worker} period={week} periodLabel={periodLabel} summary={summary} data={data} />
            </>
          )}
        </div>
      </Modal>

      {editOpen && <WorkerFormModal open onClose={() => setEditOpen(false)} category="operator" worker={worker} />}

      <ConfirmDialog
        open={confirmDelete !== null}
        title="Delete this entry?"
        message={
          confirmDelete?.kind === 'production'
            ? `${confirmDelete.line.type_name} · ${formatQty(confirmDelete.line.quantity_kg)} kg on ${dayTitle(confirmDelete.line.work_date)} — ${formatRupees(confirmDelete.line.amount)}`
            : confirmDelete
              ? `Extra wage on ${dayTitle(confirmDelete.extra.work_date)} — ${formatRupees(confirmDelete.extra.amount)}`
              : ''
        }
        confirmLabel="Delete"
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  )
}
