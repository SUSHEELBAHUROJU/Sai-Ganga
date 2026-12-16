import { useState } from 'react'
import { Check, Pencil, Trash2, Wallet } from 'lucide-react'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { LoadingState, EmptyState } from '../../components/States'
import { useRawMaterialTypes } from '../../hooks/useRawMaterialTypes'
import { useStockCounts, useDeleteStockCount, type StockCount } from '../../hooks/useStockChecks'
import { useToast } from '../../lib/toast'
import { formatDateLabel } from '../../lib/date'
import { formatQty } from '../../lib/format'
import { formatClock } from '../../lib/runTime'
import { StockDetails, StockLoadError, stockPrimary, stockSecondary } from './weekParts'

export function SavedCountsTab({
  highlightDate,
  onEdit,
  onNewCount,
  onOpenCosts,
}: {
  highlightDate: string | null
  onEdit: (count: StockCount) => void
  onNewCount: () => void
  onOpenCosts: (date: string) => void
}) {
  const counts = useStockCounts()
  const { data: materialTypes } = useRawMaterialTypes()
  const deleteCount = useDeleteStockCount()
  const { showToast } = useToast()
  const [deleting, setDeleting] = useState<StockCount | null>(null)
  const [confirmationDate, setConfirmationDate] = useState(highlightDate)

  function handleDelete() {
    if (!deleting || deleteCount.isPending) return
    deleteCount.mutate(deleting.id, {
      onSuccess: () => {
        showToast('Stock count removed')
        if (confirmationDate === deleting.count_date) setConfirmationDate(null)
        setDeleting(null)
      },
      onError: () => showToast('Could not remove stock count', 'error'),
    })
  }

  if (counts.isLoading) return <LoadingState />
  if (counts.isError) return <StockLoadError message="Couldn’t load saved counts." onRetry={() => void counts.refetch()} />

  const history = counts.data ?? []
  if (history.length === 0) {
    return <EmptyState title="No saved counts yet" hint="Your first count records how much material you have on hand." actionLabel="Record a count" onAction={onNewCount} />
  }

  const names = new Map((materialTypes ?? []).map((type) => [type.id, type.name]))
  const firstDate = history.at(-1)?.count_date
  const savedHasPeriod = confirmationDate && history.some((count) => count.count_date < confirmationDate)

  return (
    <section aria-label="Count history" className="space-y-2">
      {confirmationDate && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-purple-200 bg-purple-50 p-4 dark:border-purple-900 dark:bg-purple-950/30">
          <div role="status">
            <p className="flex items-center gap-2 font-semibold text-purple-950 dark:text-purple-100">
              <Check className="size-4 shrink-0" aria-hidden /> Count saved
            </p>
            <p className="mt-1 text-sm text-purple-900 dark:text-purple-200">
              {savedHasPeriod
                ? 'Use this count to calculate your cost per kg of pipe.'
                : 'The first report uses this count and the next one.'}
            </p>
          </div>
          {savedHasPeriod && (
            <button type="button" onClick={() => onOpenCosts(confirmationDate)} className={stockPrimary}>
              Open My Costs
            </button>
          )}
        </div>
      )}

      {history.map((count) => {
        const totalKg = count.items.reduce((sum, item) => sum + (Number(item.quantity_kg) || 0), 0)
        return (
          <StockDetails
            key={count.id}
            title={`${formatDateLabel(count.count_date)}${count.count_time ? ` · ${formatClock(count.count_time.slice(0, 5))}` : ''}`}
            value={`${formatQty(totalKg)} kg`}
            initiallyOpen={count.count_date === highlightDate}
          >
            <dl className="space-y-2">
              {count.items.map((item) => (
                <div key={item.raw_material_type_id} className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                  <dt className="min-w-0 break-words text-slate-700 dark:text-slate-300">
                    {names.get(item.raw_material_type_id) ?? 'Unknown material'}
                    {item.entry_mode === 'bag' && (
                      <span className="block text-xs text-slate-600 dark:text-slate-400">
                        {formatQty(item.num_bags ?? 0)} bags × {formatQty(item.pack_kg ?? 0)} kg
                      </span>
                    )}
                  </dt>
                  <dd className="shrink-0 font-semibold text-slate-900 dark:text-slate-100">{formatQty(item.quantity_kg)} kg</dd>
                  {item.reason && (
                    <dd className="w-full basis-full text-xs text-amber-800 dark:text-amber-300">More than expected: {item.reason}</dd>
                  )}
                </div>
              ))}
            </dl>
            {count.notes && <p className="mt-3 break-words text-sm text-slate-600 dark:text-slate-400">{count.notes}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => onEdit(count)} className={stockSecondary}>
                <Pencil className="size-4" aria-hidden /> Edit count
              </button>
              {count.count_date !== firstDate && count.count_date !== confirmationDate && (
                <button type="button" onClick={() => onOpenCosts(count.count_date)} className={stockSecondary}>
                  <Wallet className="size-4" aria-hidden /> My Costs
                </button>
              )}
              <button
                type="button"
                onClick={() => setDeleting(count)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
              >
                <Trash2 className="size-4" aria-hidden /> Remove
              </button>
            </div>
          </StockDetails>
        )
      })}

      <ConfirmDialog
        open={deleting !== null}
        title="Remove this stock count?"
        message={deleting
          ? `Removing the count for ${formatDateLabel(deleting.count_date)} also removes any My Costs saved for the period ending on that date. Stock and reports are recalculated.`
          : ''}
        confirmLabel="Remove"
        danger
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />
    </section>
  )
}
