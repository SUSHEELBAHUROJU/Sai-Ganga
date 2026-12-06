import { useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Modal } from '../../components/Modal'
import { Chip } from '../../components/Chip'
import { LoadingState } from '../../components/States'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { StickyActionBar } from '../../components/StickyActionBar'
import {
  useDeleteExtraWage,
  useDeleteProductionLine,
  useLastOperatorRates,
  useProductionTypes,
  useSaveExtraWage,
  useSaveProductionLine,
  salaryErrorMessage,
  type SalaryWorker,
} from '../../hooks/useSalary'
import { todayISODate } from '../../lib/date'
import { formatQty, formatRupees } from '../../lib/format'
import {
  inPeriod,
  lineAmount,
  periodDates,
  weekdayShort,
  type ExtraWage,
  type Period,
  type ProductionLine,
} from '../../lib/salary'
import { useToast } from '../../lib/toast'
import { BalanceCard, PayButton, PaySheet, PaymentsCard, type PayingState } from './WorkerMoney'
import { kgText, payPeriodLabel, summarizeWorkerPeriod } from './salaryData'
import { SectionCard } from './shared'
import { inputClass, labelClass, useSalaryRange } from './salaryHelpers'

const dayTitle = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })

const rateText = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 4 })

type Draft =
  | { kind: 'production'; id?: string; date: string; typeId: string; kg: string; rate: string; notes: string }
  | { kind: 'extra'; id?: string; date: string; amount: string; description: string }

/** Mon … Sun as big buttons; days after today can't be picked. */
function DayPicker({ week, value, onChange }: { week: Period; value: string; onChange: (d: string) => void }) {
  const today = todayISODate()
  return (
    <div className="grid grid-cols-7 gap-1">
      {periodDates(week).map((d) => {
        const selected = d === value
        return (
          <button
            key={d}
            type="button"
            disabled={d > today}
            onClick={() => onChange(d)}
            className={`flex min-h-[52px] flex-col items-center justify-center rounded-xl border-2 text-xs font-bold transition-colors disabled:opacity-25 ${
              selected
                ? 'border-blue-600 bg-blue-600 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            <span>{weekdayShort(d)}</span>
            <span className="text-sm">{Number(d.slice(8))}</span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * An operator's week on his own page: the balance on top, the work day by
 * day, payments, and Add Work / Pay pinned at the bottom.
 */
export function OperatorDetail({ worker, week }: { worker: SalaryWorker; week: Period }) {
  const { data, isLoading } = useSalaryRange(week.start, week.end)
  const { data: types } = useProductionTypes()
  const { data: lastRates } = useLastOperatorRates()
  const saveLine = useSaveProductionLine()
  const deleteLine = useDeleteProductionLine()
  const saveExtra = useSaveExtraWage()
  const deleteExtra = useDeleteExtraWage()
  const { showToast } = useToast()

  const [draft, setDraft] = useState<Draft | null>(null)
  const [paying, setPaying] = useState<PayingState>(null)
  const [confirmDelete, setConfirmDelete] = useState<
    { kind: 'production'; line: ProductionLine } | { kind: 'extra'; extra: ExtraWage } | null
  >(null)

  const summary = useMemo(() => (data ? summarizeWorkerPeriod(worker, week, data) : null), [data, worker, week])
  const activeTypes = (types ?? []).filter((t) => t.is_active)
  const today = todayISODate()
  const periodLabel = payPeriodLabel('operator', week)

  const defaultDay = () => (inPeriod(today, week) ? today : week.start)

  function suggestedRate(typeId: string): string {
    const last = lastRates?.get(`${worker.id}:${typeId}`)
    const fallback = types?.find((t) => t.id === typeId)?.default_rate_per_kg ?? 0
    const rate = last ?? fallback
    return rate > 0 ? String(rate) : ''
  }

  function newProduction(date = defaultDay()): Draft {
    const typeId = activeTypes[0]?.id ?? ''
    return { kind: 'production', date, typeId, kg: '', rate: suggestedRate(typeId), notes: '' }
  }

  function editProduction(line: ProductionLine) {
    setDraft({
      kind: 'production',
      id: line.id,
      date: line.work_date,
      typeId: line.production_type_id,
      kg: String(line.quantity_kg),
      rate: String(line.rate_per_kg),
      notes: line.notes ?? '',
    })
  }

  function editExtra(extra: ExtraWage) {
    setDraft({
      kind: 'extra',
      id: extra.id,
      date: extra.work_date,
      amount: String(extra.amount),
      description: extra.description ?? '',
    })
  }

  function startAdd() {
    if (activeTypes.length === 0) {
      setDraft({ kind: 'extra', date: defaultDay(), amount: '', description: '' })
      return
    }
    setDraft(newProduction())
  }

  function handleSave() {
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
            showToast(`Saved — ${formatRupees(lineAmount(draft.kg, draft.rate))}. Add the next one or close.`)
            // Keep the sheet open for the next line of the same day.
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

  if (isLoading || !summary || !summary.operator || !data) return <LoadingState />
  const op = summary.operator
  const saving = saveLine.isPending || saveExtra.isPending
  const previewAmount =
    draft?.kind === 'production' && draft.kg && draft.rate ? lineAmount(draft.kg, draft.rate) : null

  return (
    <>
      <BalanceCard summary={summary} data={data} periodWord="week" onAdvance={() => setPaying('advance')} />

      <SectionCard
        title="Work this week"
        action={
          op.days.length > 0 ? (
            <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {kgText(op.productionKg)} · {formatRupees(op.payable)}
            </span>
          ) : undefined
        }
      >
        {op.days.length === 0 ? (
          <div className="py-2 text-center">
            <p className="text-sm text-slate-500 dark:text-slate-400">Nothing entered for this week yet.</p>
            <button
              type="button"
              onClick={startAdd}
              className="mt-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              Add Work
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {op.days.map((day) => (
              <div key={day.date}>
                <div className="mb-1 flex items-baseline justify-between">
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-300">{dayTitle(day.date)}</p>
                  <p className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatRupees(day.total)}
                  </p>
                </div>
                <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {day.lines.map((l) => (
                    <li key={l.id}>
                      <button
                        type="button"
                        onClick={() => editProduction(l)}
                        className="flex min-h-[52px] w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-50 active:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-slate-800 dark:text-slate-200">
                            {l.type_name}
                            {l.notes ? <span className="font-normal text-slate-500"> · {l.notes}</span> : null}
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
                        onClick={() => editExtra(x)}
                        className="flex min-h-[52px] w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-50 active:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <span className="min-w-0 truncate text-sm font-semibold text-amber-800 dark:text-amber-300">
                          Extra wage{x.description ? ` · ${x.description}` : ''}
                        </span>
                        <span className="shrink-0 text-sm font-semibold tabular-nums">{formatRupees(x.amount)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <p className="text-xs text-slate-500 dark:text-slate-400">Tap an entry to change or delete it.</p>

            {(op.byType.length > 1 || op.extraAmount > 0) && (
              <ul className="space-y-1 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
                {op.byType.map((t) => (
                  <li key={t.name} className="flex justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-300">
                      {t.name} · {kgText(t.kg)}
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
                  <span>Week total</span>
                  <span className="tabular-nums">{formatRupees(op.payable)}</span>
                </li>
              </ul>
            )}
          </div>
        )}
      </SectionCard>

      <PaymentsCard summary={summary} period={week} periodLabel={periodLabel} data={data} />

      <StickyActionBar>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={startAdd}
            disabled={week.start > today}
            className="inline-flex min-h-[52px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 text-base font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-40"
          >
            <Plus className="h-5 w-5" />
            Add Work
          </button>
          <PayButton summary={summary} onPay={() => setPaying('salary')} />
        </div>
      </StickyActionBar>

      <Modal
        title={draft?.id ? 'Change entry' : 'Add work'}
        open={draft !== null && !confirmDelete}
        onClose={() => setDraft(null)}
      >
        {draft && (
          <div className="space-y-4">
            {!draft.id && (
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                {(['production', 'extra'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    disabled={k === 'production' && activeTypes.length === 0}
                    onClick={() =>
                      draft.kind !== k &&
                      setDraft(
                        k === 'production'
                          ? newProduction(draft.date)
                          : { kind: 'extra', date: draft.date, amount: '', description: '' },
                      )
                    }
                    className={`min-h-[44px] rounded-lg text-sm font-bold disabled:opacity-40 ${
                      draft.kind === k
                        ? 'bg-white text-blue-700 shadow-sm dark:bg-slate-900 dark:text-blue-300'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {k === 'production' ? 'Production (kg)' : 'Extra wage (₹)'}
                  </button>
                ))}
              </div>
            )}

            <div>
              <span className={labelClass}>Day</span>
              <DayPicker week={week} value={draft.date} onChange={(date) => setDraft({ ...draft, date })} />
            </div>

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
                  <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-800 dark:bg-blue-950/40 dark:text-blue-300">
                    {formatQty(Number(draft.kg) || 0)} kg × ₹{rateText(Number(draft.rate) || 0)} ={' '}
                    {formatRupees(previewAmount)}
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
                  className="flex min-h-[52px] w-14 items-center justify-center rounded-xl border-2 border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-5 w-5" />
                </button>
              )}
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="min-h-[52px] flex-1 rounded-xl bg-blue-600 text-base font-bold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        )}
      </Modal>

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

      <PaySheet
        paying={paying}
        onClose={() => setPaying(null)}
        summary={summary}
        period={week}
        periodLabel={periodLabel}
        data={data}
      />
    </>
  )
}
