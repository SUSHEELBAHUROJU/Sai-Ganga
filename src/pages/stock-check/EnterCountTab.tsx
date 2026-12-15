import { useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { DateField } from '../../components/DateField'
import { Field } from '../../components/Field'
import { StickyActionBar } from '../../components/StickyActionBar'
import { SaveButton } from '../../components/SaveButton'
import { LoadingState } from '../../components/States'
import { useRawMaterialTypes, type RawMaterialType } from '../../hooks/useRawMaterialTypes'
import {
  useStockCounts,
  useSaveStockCount,
  useExpectedRawMaterialStock,
  type StockCount,
  type StockCountItem,
} from '../../hooks/useStockChecks'
import type { EntryMode } from '../../hooks/useRawMaterialPurchases'
import { useToast } from '../../lib/toast'
import { daysBetween, formatDateLabel, formatShortDate, todayISODate } from '../../lib/date'
import { formatQty } from '../../lib/format'
import { StockDetails, StockLoadError, stockPanel, stockSecondary } from './weekParts'

type LineInput = { mode: EntryMode; packKg: string; bags: string; kg: string }

function initialLine(type: RawMaterialType, item: StockCountItem | undefined): LineInput {
  return {
    mode: item?.entry_mode ?? 'bag',
    packKg: String(item?.pack_kg ?? type.default_pack_kg ?? 25),
    bags: item?.num_bags == null ? '' : String(item.num_bags),
    kg: item?.entry_mode === 'direct_kg' ? String(item.quantity_kg) : '',
  }
}

function measuredKg(line: LineInput): number | null {
  const value = line.mode === 'bag' ? line.bags : line.kg
  const amount = Number(value)
  if (value.trim() === '' || !Number.isFinite(amount) || amount < 0) return null
  if (line.mode === 'direct_kg') return amount
  const packKg = Number(line.packKg)
  return Number.isFinite(packKg) && packKg > 0 ? packKg * amount : null
}

export function EnterCountTab({
  editing,
  counts,
  onEdit,
  onCancelEdit,
  onSaved,
}: {
  editing: StockCount | null
  counts: ReturnType<typeof useStockCounts>
  onEdit: (count: StockCount) => void
  onCancelEdit: () => void
  onSaved: (countDate: string) => void
}) {
  const materials = useRawMaterialTypes()
  const saveCount = useSaveStockCount()
  const { showToast } = useToast()
  const [countDate, setCountDate] = useState(editing?.count_date ?? todayISODate)
  const [lines, setLines] = useState<Record<string, LineInput>>({})
  const [notes, setNotes] = useState(editing?.notes ?? '')
  const [showStock, setShowStock] = useState(false)
  const expected = useExpectedRawMaterialStock(countDate)

  const activeTypes = (materials.data ?? []).filter((type) => type.is_active)
  const rows = activeTypes.map((type) => {
    const line = lines[type.id] ?? initialLine(type, editing?.items.find((item) => item.raw_material_type_id === type.id))
    return { type, line, kg: measuredKg(line) }
  })
  const countEntered = rows.filter((row) => row.kg !== null).length
  const clash = editing ? undefined : counts.data?.find((count) => count.count_date === countDate)
  const lastCount = counts.data?.[0]
  const due = lastCount && daysBetween(lastCount.count_date, todayISODate()) >= 7

  function updateLine(id: string, line: LineInput, patch: Partial<LineInput>) {
    setLines((prev) => ({ ...prev, [id]: { ...line, ...patch } }))
  }

  function handleSave() {
    if (clash || saveCount.isPending) return
    // Keep previously counted materials that have since been hidden in Settings.
    const items = editing?.items.filter((item) => !activeTypes.some((type) => type.id === item.raw_material_type_id)) ?? []
    for (const { type, line, kg } of rows) {
      if (kg === null || !Number.isFinite(kg)) {
        showToast(`Enter the stock left for ${type.name}. Use 0 if none is left.`, 'error')
        return
      }
      items.push({
        raw_material_type_id: type.id,
        entry_mode: line.mode,
        pack_kg: line.mode === 'bag' ? Number(line.packKg) : null,
        num_bags: line.mode === 'bag' ? Number(line.bags) : null,
        quantity_kg: Math.round(kg * 100) / 100,
      })
    }

    saveCount.mutate(
      { count_date: countDate, notes: notes.trim() || null, items },
      {
        onSuccess: () => onSaved(countDate),
        onError: () => showToast('Could not save stock count', 'error'),
      },
    )
  }

  if (materials.isLoading || counts.isLoading) return <LoadingState />
  if (materials.isError || counts.isError) {
    return (
      <StockLoadError
        message="Couldn’t load the stock count form."
        onRetry={() => {
          if (materials.isError) void materials.refetch()
          if (counts.isError) void counts.refetch()
        }}
      />
    )
  }

  return (
    <form className="space-y-3" onSubmit={(event) => {
      event.preventDefault()
      handleSave()
    }}>
      <div className={`${stockPanel} flex flex-wrap items-center justify-between gap-3 p-4`}>
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{editing ? 'Edit count' : 'New count'}</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {editing ? formatDateLabel(countDate) : 'Enter the stock left at the end of the day.'}
          </p>
        </div>
        {editing
          ? <button type="button" onClick={onCancelEdit} className={stockSecondary}>Cancel</button>
          : <DateField value={countDate} onChange={setCountDate} />
        }
        {!editing && lastCount && (
          <p className={`flex w-full items-center gap-2 border-t border-slate-200 pt-3 text-sm dark:border-slate-800 ${
            due ? 'text-amber-800 dark:text-amber-300' : 'text-slate-600 dark:text-slate-400'
          }`}>
            <CalendarDays className="size-4 shrink-0" aria-hidden />
            Last counted {formatShortDate(lastCount.count_date)}{due ? ' · Weekly count due' : ''}
          </p>
        )}
      </div>

      {clash && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/30">
          <p className="text-sm text-amber-900 dark:text-amber-200">A count is already saved for this date.</p>
          <button type="button" className={stockSecondary} onClick={() => onEdit(clash)}>Edit saved count</button>
        </div>
      )}

      {rows.length === 0 ? (
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Add an active material in Settings → Raw Materials to start a count.
        </p>
      ) : (
        <div className={stockPanel}>
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">Material left</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">Enter 0 if none is left.</p>
            </div>
            <p className="pt-0.5 text-sm font-medium tabular-nums text-purple-800 dark:text-purple-300">
              {countEntered} of {rows.length} entered
            </p>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {rows.map(({ type, line, kg }) => {
              const expectedKg = expected.data?.get(type.id)
              const difference = kg !== null && expectedKg !== undefined ? kg - expectedKg : null
              return (
                <div key={type.id} className="space-y-2.5 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="min-w-0 flex-1 break-words text-sm font-semibold text-slate-900 dark:text-slate-100">{type.name}</h4>
                    <div role="group" aria-label={`Unit for ${type.name}`} className="flex shrink-0 gap-0.5 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
                      {(['bag', 'direct_kg'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          aria-pressed={line.mode === mode}
                          onClick={() => updateLine(type.id, line, { mode })}
                          className={`min-h-10 min-w-11 rounded-md px-2 text-sm font-semibold ${
                            line.mode === mode
                              ? 'bg-white text-purple-800 shadow-sm dark:bg-slate-950 dark:text-purple-300'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {mode === 'bag' ? 'Bags' : 'kg'}
                        </button>
                      ))}
                    </div>
                  </div>
                  {line.mode === 'bag' ? (
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Bags left" id={`bags-${type.id}`} aria-label={`${type.name} bags left`} type="number" inputMode="decimal" min="0" step="any" required value={line.bags} onChange={(event) => updateLine(type.id, line, { bags: event.target.value })} />
                      <Field label="kg per bag" id={`pack-${type.id}`} aria-label={`${type.name} kg per bag`} type="number" inputMode="decimal" min="0.01" step="any" required value={line.packKg} onChange={(event) => updateLine(type.id, line, { packKg: event.target.value })} />
                    </div>
                  ) : (
                    <Field label="kg left" id={`kg-${type.id}`} aria-label={`${type.name} kg left`} type="number" inputMode="decimal" min="0" step="any" required value={line.kg} onChange={(event) => updateLine(type.id, line, { kg: event.target.value })} />
                  )}
                  {line.mode === 'bag' && kg !== null && (
                    <p className="text-sm font-semibold text-purple-800 dark:text-purple-300">{formatQty(kg)} kg left</p>
                  )}
                  {showStock && expectedKg !== undefined && (
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      {formatQty(expectedKg)} kg before use
                      {difference !== null && difference < -0.01 ? ` · ${formatQty(-difference)} kg used` : ''}
                    </p>
                  )}
                  {difference !== null && difference > 0.01 && (
                    <p className="text-sm text-amber-800 dark:text-amber-300">
                      {formatQty(difference)} kg more than expected. Check the count and stock entries.
                    </p>
                  )}
                </div>
              )
            })}
          </div>
          {expected.data && expected.data.size > 0 && (
            <button
              type="button"
              aria-pressed={showStock}
              onClick={() => setShowStock((value) => !value)}
              className="min-h-11 w-full border-t border-slate-200 px-4 text-left text-sm font-semibold text-purple-800 dark:border-slate-800 dark:text-purple-300"
            >
              {showStock ? 'Hide stock before use' : 'Compare with stock before use'}
            </button>
          )}
        </div>
      )}

      {(rows.length > 0 || editing) && (
        <>
          <StockDetails title="Notes (optional)" initiallyOpen={Boolean(editing?.notes)}>
            <Field label="Count notes" value={notes} onChange={(event) => setNotes(event.target.value)} />
          </StockDetails>
          <StickyActionBar>
            <div className="mx-auto max-w-3xl">
              <SaveButton
                accent="stock"
                type="submit"
                disabled={Boolean(clash)}
                pending={saveCount.isPending}
                label={editing ? 'Update count' : 'Save count'}
              />
            </div>
          </StickyActionBar>
        </>
      )}
    </form>
  )
}
