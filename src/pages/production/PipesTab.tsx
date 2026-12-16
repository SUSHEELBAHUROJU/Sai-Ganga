import { useMemo, useState } from 'react'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { usePipeProducts } from '../../hooks/usePipeProducts'
import { useAddProductionEntries, useProductionEntriesByDate } from '../../hooks/useProductionEntries'
import { PipeLineItemForm, type PendingLine } from '../../components/PipeLineItemForm'
import { LineItemsList } from '../../components/LineItemsList'
import { AmountKgPcs } from '../../components/AmountKgPcs'
import { StickyActionBar } from '../../components/StickyActionBar'
import { SaveButton } from '../../components/SaveButton'
import { useToast } from '../../lib/toast'
import { formatDateLabel } from '../../lib/date'
import { piecesToKg, formatPipeProductLabel, formatQty } from '../../lib/format'
import { LastEntryCard } from '../../components/LastEntryCard'
import { useLastProduction } from '../../hooks/useDashboard'
import { rememberRunTimes, runProblem, runsOverlap, runTimestamps, formatRun, type RunTime } from '../../lib/runTime'

type Line = PendingLine & { localId: string }
type ProductSummaryRow = { label: string; pcs: number; kg: number }

export function PipesTab({ run }: { run: RunTime }) {
  const entryDate = run.startDate
  const { data: pipeProducts, isLoading } = usePipeProducts()
  const addEntries = useAddProductionEntries()
  const { showToast } = useToast()

  const [lines, setLines] = useState<Line[]>([])
  // Lines whose pipe is already recorded for a run overlapping this one.
  const [repeats, setRepeats] = useState<string[] | null>(null)

  const { data: todayEntries } = useProductionEntriesByDate(entryDate)
  const { data: lastProduction, isLoading: loadingLast } = useLastProduction()

  const todaySummary = useMemo(() => {
    const map = new Map<string, ProductSummaryRow>()
    let totalPcs = 0
    let totalKg = 0
    for (const entry of todayEntries ?? []) {
      const product = entry.pipe_products
      const label = product
        ? formatPipeProductLabel(product.diameter_inches, product.weight_kg)
        : 'Unknown'
      const kg = product ? piecesToKg(entry.quantity, product.weight_kg) : 0
      const existing = map.get(label) ?? { label, pcs: 0, kg: 0 }
      existing.pcs += entry.quantity
      existing.kg += kg
      map.set(label, existing)
      totalPcs += entry.quantity
      totalKg += kg
    }
    return { rows: Array.from(map.values()), totalPcs, totalKg }
  }, [todayEntries])

  function handleAddLine(line: PendingLine) {
    setLines((prev) => [...prev, { ...line, localId: crypto.randomUUID() }])
  }

  function handleRemoveLine(localId: string) {
    setLines((prev) => prev.filter((l) => l.localId !== localId))
  }

  function handleUpdateQuantity(localId: string, newQuantity: number) {
    setLines((prev) =>
      prev.map((l) => (l.localId === localId ? { ...l, quantity: newQuantity } : l)),
    )
  }

  function handleSave() {
    if (lines.length === 0) return
    const problem = runProblem(run)
    if (problem) {
      showToast(problem, 'error')
      return
    }
    // Saving the same pipe for the same run again adds to it — usually a
    // batch entered twice, so ask first.
    const times = runTimestamps(run)
    const found = lines.flatMap((l) =>
      (todayEntries ?? [])
        .filter((e) => e.pipe_product_id === l.pipeProductId && runsOverlap(e, times))
        .map((e) => `${l.label}: ${formatQty(e.quantity)} pcs already saved for ${formatRun(e.started_at, e.ended_at)}`),
    )
    if (found.length > 0) {
      setRepeats(found)
      return
    }
    save()
  }

  function save() {
    setRepeats(null)
    const times = runTimestamps(run)
    addEntries.mutate(
      lines.map((l) => ({
        entry_date: entryDate,
        pipe_product_id: l.pipeProductId,
        quantity: l.quantity,
        ...times,
      })),
      {
        onSuccess: () => {
          showToast('Production Added!')
          rememberRunTimes(run)
          setLines([])
        },
        onError: () => showToast('Could not save production', 'error'),
      },
    )
  }

  return (
    <div className="space-y-6 pb-2">
      <LastEntryCard
        title="Last pipe production"
        date={lastProduction?.date ?? null}
        headline={
          lastProduction
            ? `${formatQty(Math.round(lastProduction.kg))} kg · ${formatQty(lastProduction.pcs)} pcs`
            : undefined
        }
        detail={
          lastProduction
            ? `${lastProduction.sizes} pipe size${lastProduction.sizes === 1 ? '' : 's'} that day`
            : undefined
        }
        accentClass="border-l-blue-500"
        loading={loadingLast}
        emptyText="No pipe production entered yet."
      />

      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        {isLoading ? (
          <p className="text-sm text-slate-500">Loading pipe sizes…</p>
        ) : (
          <PipeLineItemForm
            pipeProducts={pipeProducts ?? []}
            onAdd={handleAddLine}
            accent="production"
            disabledProductIds={lines.map((l) => l.pipeProductId)}
          />
        )}
      </div>

      <LineItemsList
        lines={lines}
        onRemove={handleRemoveLine}
        onUpdateQuantity={handleUpdateQuantity}
      />

      <StickyActionBar>
        <SaveButton
          accent="production"
          onClick={handleSave}
          disabled={lines.length === 0}
          pending={addEntries.isPending}
          label={`Save Production${lines.length > 0 ? ` (${lines.length})` : ''}`}
        />
      </StickyActionBar>

      <ConfirmDialog
        open={repeats !== null}
        title="Already saved for this time?"
        message={`${(repeats ?? []).join('. ')}. Saving adds these pieces on top. Save only if this is more production, not the same batch again.`}
        confirmLabel="Save anyway"
        danger={false}
        onConfirm={save}
        onCancel={() => setRepeats(null)}
      />

      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="mb-3 text-sm font-semibold text-slate-500 dark:text-slate-400">
          {formatDateLabel(entryDate)}'s production so far
        </h3>
        {todaySummary.rows.length === 0 ? (
          <p className="text-sm text-slate-400 dark:text-slate-500">No production logged yet.</p>
        ) : (
          <div className="space-y-1.5">
            {todaySummary.rows.map((row) => (
              <div key={row.label} className="flex justify-between text-sm">
                <span className="text-slate-700 dark:text-slate-300">{row.label}</span>
                <AmountKgPcs kg={row.kg} pcs={row.pcs} />
              </div>
            ))}
            <div className="mt-2 flex justify-between border-t border-slate-200 pt-2 text-sm font-semibold dark:border-slate-800">
              <span>Total</span>
              <AmountKgPcs kg={todaySummary.totalKg} pcs={todaySummary.totalPcs} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
