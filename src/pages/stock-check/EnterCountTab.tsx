import { useState } from 'react'
import { CalendarDays, Clock } from 'lucide-react'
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

/** Counted this much over expected (kg) needs a reason; under it is normal rounding. */
const GAIN_TOLERANCE_KG = 0.5

const REASON_CHOICES = ['Earlier count was wrong', 'Bags not counted last time', 'Bag weight is different']

function nowHHMM(): string {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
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
  // Older counts have no time (= end of day); a new count starts at now.
  const [countTime, setCountTime] = useState(editing ? (editing.count_time?.slice(0, 5) ?? '') : nowHHMM())
  const [reasons, setReasons] = useState<Record<string, string>>(() =>
    Object.fromEntries((editing?.items ?? []).filter((i) => i.reason).map((i) => [i.raw_material_type_id, i.reason ?? ''])),
  )
  const [showStock, setShowStock] = useState(false)
  const expected = useExpectedRawMaterialStock(countDate, countTime || null)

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
    if (!editing && !countTime) {
      showToast('Enter the time the stock was counted', 'error')
      return
    }
    // Keep previously counted materials that have since been hidden in Settings.
    const items = editing?.items.filter((item) => !activeTypes.some((type) => type.id === item.raw_material_type_id)) ?? []
    for (const { type, line, kg } of rows) {
      if (kg === null || !Number.isFinite(kg)) {
        showToast(`Enter the stock left for ${type.name}. Use 0 if none is left.`, 'error')
        return
      }
      const expectedKg = expected.data?.get(type.id)
      const gain = expectedKg === undefined ? 0 : kg - expectedKg
      const reason = (reasons[type.id] ?? '').trim()
      if (gain > GAIN_TOLERANCE_KG && !reason) {
        showToast(`${type.name} is ${formatQty(gain)} kg more than expected. Add the missing entry, or say why.`, 'error')
        return
      }
      items.push({
        raw_material_type_id: type.id,
        entry_mode: line.mode,
        pack_kg: line.mode === 'bag' ? Number(line.packKg) : null,
        num_bags: line.mode === 'bag' ? Number(line.bags) : null,
        quantity_kg: Math.round(kg * 100) / 100,
        reason: gain > GAIN_TOLERANCE_KG ? reason : null,
      })
    }

    saveCount.mutate(
      { count_date: countDate, count_time: countTime || null, notes: notes.trim() || null, items },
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
        <div className="w-full border-t border-slate-200 pt-3 dark:border-slate-800">
          <label className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
            <Clock className="size-4 shrink-0" aria-hidden />
            Counted at
            <input
              type="time"
              value={countTime}
              required={!editing}
              onChange={(event) => setCountTime(event.target.value)}
              className="min-h-11 rounded-lg border border-slate-300 bg-white px-2.5 text-base text-slate-900 outline-none focus:border-purple-500 sm:text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            {editing && !countTime && <span className="text-slate-500 dark:text-slate-400">End of day</span>}
          </label>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            Production is split at this time. Purchases dated {countDate === todayISODate() ? 'today' : 'this day'} count as
            received before it.
          </p>
        </div>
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
                  {difference !== null && difference > GAIN_TOLERANCE_KG && (
                    <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/30">
                      <p className="text-sm text-amber-900 dark:text-amber-200">
                        <span className="font-semibold">{formatQty(difference)} kg more than expected</span> (
                        {formatQty(expectedKg ?? 0)} kg). Material can’t appear by itself — if a purchase or recycling
                        entry is missing, add it and this goes away. Otherwise say why:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {REASON_CHOICES.map((choice) => (
                          <button
                            key={choice}
                            type="button"
                            aria-pressed={reasons[type.id] === choice}
                            onClick={() => setReasons((prev) => ({ ...prev, [type.id]: choice }))}
                            className={`min-h-10 rounded-full border px-3 text-sm ${
                              reasons[type.id] === choice
                                ? 'border-amber-600 bg-amber-600 text-white'
                                : 'border-amber-300 bg-white text-amber-900 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200'
                            }`}
                          >
                            {choice}
                          </button>
                        ))}
                      </div>
                      <Field
                        label="Reason"
                        id={`reason-${type.id}`}
                        aria-label={`Why ${type.name} is more than expected`}
                        value={reasons[type.id] ?? ''}
                        onChange={(event) => setReasons((prev) => ({ ...prev, [type.id]: event.target.value }))}
                      />
                    </div>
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
