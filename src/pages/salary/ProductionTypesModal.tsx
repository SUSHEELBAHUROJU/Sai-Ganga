import { useEffect, useState } from 'react'
import { Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { Modal } from '../../components/Modal'
import {
  useProductionTypes,
  useSaveProductionType,
  salaryErrorMessage,
  type ProductionType,
  type StockLink,
} from '../../hooks/useSalary'
import { useToast } from '../../lib/toast'
import { inputClass, labelClass } from './salaryHelpers'

const LINK_LABEL: Record<Exclude<StockLink, null>, string> = {
  pipes: 'Matches pipe production',
  granules: 'Matches recycled granules',
}

const rateText = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 4 })} / kg`

/**
 * What operators produce (Normal Pipes, Recycled Pipe Granules, …) and the
 * usual rate per kg for each. The rate only prefills a new line — every
 * saved line keeps the rate it was paid at, so changing it here never
 * changes a past week.
 */
export function ProductionTypesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data: types } = useProductionTypes()
  const save = useSaveProductionType()
  const { showToast } = useToast()
  const [editing, setEditing] = useState<ProductionType | 'new' | null>(null)
  const [name, setName] = useState('')
  const [rate, setRate] = useState('')
  const [link, setLink] = useState<StockLink>(null)

  useEffect(() => {
    if (!open) setEditing(null)
  }, [open])

  function startEdit(t: ProductionType | 'new') {
    setEditing(t)
    setName(t === 'new' ? '' : t.name)
    setRate(t === 'new' || t.default_rate_per_kg === 0 ? '' : String(t.default_rate_per_kg))
    setLink(t === 'new' ? null : t.stock_link)
  }

  function handleSave() {
    if (!name.trim()) return showToast('Enter what is produced', 'error')
    const text = rate.trim() || '0'
    if (!/^\d+(\.\d{1,4})?$/.test(text)) return showToast('Rate per kg: up to 4 decimals', 'error')
    save.mutate(
      { id: editing === 'new' ? undefined : editing?.id, name: name.trim(), default_rate_per_kg: Number(text), stock_link: link },
      {
        onSuccess: () => {
          showToast('Saved')
          setEditing(null)
        },
        onError: (err) => showToast(salaryErrorMessage(err, 'Could not save'), 'error'),
      },
    )
  }

  function setActive(t: ProductionType, is_active: boolean) {
    save.mutate(
      { id: t.id, name: t.name, default_rate_per_kg: t.default_rate_per_kg, is_active },
      {
        onSuccess: () => showToast(is_active ? `${t.name} restored` : `${t.name} removed — past lines are kept`),
        onError: () => showToast('Could not update', 'error'),
      },
    )
  }

  return (
    <Modal title="Production Types & Rates" open={open} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          The usual rate fills in when you add a line. Each saved line keeps its own rate, so changing a rate here never
          changes past weeks.
        </p>
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {(types ?? []).map((t) => (
            <li key={t.id} className={`flex items-center gap-2 px-3 py-2 ${t.is_active ? '' : 'opacity-60'}`}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {t.name}
                  {!t.is_active && <span className="ml-1 text-xs font-normal text-slate-500">(removed)</span>}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t.default_rate_per_kg > 0 ? rateText(t.default_rate_per_kg) : 'No usual rate set'}
                  {t.stock_link && ` · ${LINK_LABEL[t.stock_link]}`}
                </p>
              </div>
              {t.is_active ? (
                <>
                  <button
                    type="button"
                    aria-label={`Edit ${t.name}`}
                    onClick={() => startEdit(t)}
                    className="flex h-10 w-10 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${t.name}`}
                    onClick={() => setActive(t, false)}
                    className="flex h-10 w-10 items-center justify-center rounded-full text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  aria-label={`Restore ${t.name}`}
                  onClick={() => setActive(t, true)}
                  className="flex h-10 w-10 items-center justify-center rounded-full text-slate-400 hover:bg-teal-50 hover:text-teal-600 dark:hover:bg-teal-950/50"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>

        {editing ? (
          <div className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/50 p-3 dark:border-teal-900 dark:bg-teal-950/20">
            <label className="block">
              <span className={labelClass}>What is produced</span>
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="e.g. Drip Pipes" />
            </label>
            <label className="block">
              <span className={labelClass}>Usual rate (₹ per kg)</span>
              <input
                type="text"
                inputMode="decimal"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
                className={inputClass}
                placeholder="e.g. 2.50"
              />
            </label>
            <label className="block">
              <span className={labelClass}>Check against stock</span>
              <select
                value={link ?? ''}
                onChange={(e) => setLink((e.target.value || null) as StockLink)}
                className={inputClass}
              >
                <option value="">Don’t check</option>
                <option value="pipes">Pipe production (Add Production → Pipes)</option>
                <option value="granules">Recycled granules (Add Production → Granules)</option>
              </select>
              <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">
                Reports → Stock Check-up compares the operators’ kg with what was entered in stock.
              </span>
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-[44px] flex-1 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={save.isPending}
                className="min-h-[44px] flex-1 rounded-lg bg-teal-600 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {save.isPending ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => startEdit('new')}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-slate-300 py-2.5 text-sm font-semibold text-slate-600 hover:border-teal-500 hover:text-teal-700 dark:border-slate-700 dark:text-slate-300"
          >
            <Plus className="h-4 w-4" />
            Add Production Type
          </button>
        )}
      </div>
    </Modal>
  )
}
