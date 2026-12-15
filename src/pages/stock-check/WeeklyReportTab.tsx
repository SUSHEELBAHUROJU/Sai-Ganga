import { Share2, Wallet } from 'lucide-react'
import { CostPerKgBreakdown } from '../../components/CostPerKgBreakdown'
import { costPerKgProduced, yieldPercent, type StockCheckPeriod } from '../../hooks/useStockChecks'
import { generateStockCheckReportBlob, stockCheckPeriodLabel } from '../../lib/pdfGenerator'
import { formatShortDate } from '../../lib/date'
import { formatPipeProductLabel, formatQty, formatRupees } from '../../lib/format'
import { StockDetails, stockPanel, stockPrimary, stockSecondary } from './weekParts'
import { pct, useSharePdf, wastePercent } from './weekUtils'

export function WeeklyReportTab({
  period,
  onOpenCosts,
}: {
  period: StockCheckPeriod
  onOpenCosts: () => void
}) {
  const { share, sharing } = useSharePdf()
  const cost = costPerKgProduced(period)
  const recordedMoreThanAvailable = period.materials.some((material) => material.consumed_kg < 0)
  const madeMoreThanUsed = period.produced_kg > 0 && period.waste_kg < -0.01

  return (
    <div className="space-y-3">
      <div className={`${stockPanel} p-4`}>
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Weekly report</h2>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
          {[
            ['Material used', `${formatQty(period.consumed_kg)} kg`],
            ['Pipe made', `${formatQty(period.produced_kg)} kg`],
            ['App cost per kg', cost === null ? '—' : formatRupees(cost)],
            ['Used minus pipe made', `${formatQty(period.waste_kg)} kg`],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-slate-600 dark:text-slate-400">{label}</dt>
              <dd className="mt-0.5 break-words text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">{value}</dd>
            </div>
          ))}
        </dl>
        {(period.unpriced_kg > 0.01 || recordedMoreThanAvailable || madeMoreThanUsed) && (
          <div className="mt-3 space-y-1 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            {period.unpriced_kg > 0.01 && (
              <p>{formatQty(period.unpriced_kg)} kg has no purchase price. That material contributes ₹0 to the app cost.</p>
            )}
            {recordedMoreThanAvailable && <p>Some materials were counted above available stock. Review the material details.</p>}
            {madeMoreThanUsed && <p>More pipe was made than material used. Check counts, purchases and production entries.</p>}
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={onOpenCosts} className={stockPrimary}>
            <Wallet className="size-4" aria-hidden /> Use my own rates
          </button>
          <button
            type="button"
            onClick={() => share(generateStockCheckReportBlob(period), `Stock Check — ${stockCheckPeriodLabel(period)}`)}
            disabled={sharing}
            className={stockSecondary}
          >
            <Share2 className="size-4" aria-hidden /> {sharing ? 'Preparing…' : 'Share PDF'}
          </button>
        </div>
      </div>

      <StockDetails title="Material usage by type">
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {period.materials.map((material) => {
            const rate = material.consumed_kg ? material.consumed_cost / material.consumed_kg : null
            return (
              <li key={material.raw_material_type_id} className="space-y-1 py-3 first:pt-0 last:pb-0">
                <div className="flex justify-between gap-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <span className="min-w-0 break-words">{material.material_name}</span>
                  <span className="shrink-0">{formatQty(material.consumed_kg)} kg used</span>
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {formatQty(material.opening_kg)} kg at start + {formatQty(material.purchased_kg)} kg bought
                  {material.returned_kg ? ` − ${formatQty(material.returned_kg)} kg returned` : ''}
                  {material.recycled_kg ? ` + ${formatQty(material.recycled_kg)} kg recycled` : ''}
                  {' − '}{formatQty(material.closing_kg)} kg left
                </p>
                <p className="text-sm font-medium text-purple-800 dark:text-purple-300">
                  {formatRupees(material.consumed_cost)}{rate === null ? '' : ` at ${formatRupees(rate)}/kg`}
                </p>
                {material.opening_count_date !== period.prev_count_date && (
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    This material’s starting stock came from the {formatShortDate(material.opening_count_date)} count.
                  </p>
                )}
                {material.unpriced_kg > 0.01 && (
                  <p className="text-sm text-amber-800 dark:text-amber-300">{formatQty(material.unpriced_kg)} kg has no purchase price.</p>
                )}
              </li>
            )
          })}
        </ul>
      </StockDetails>

      <StockDetails title="Production and waste">
        {period.production.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-400">No production recorded for this period.</p>
        ) : (
          <dl className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
            {period.production.map((pipe) => (
              <div key={pipe.pipe_product_id} className="flex justify-between gap-2">
                <dt>{formatPipeProductLabel(pipe.diameter_inches, pipe.weight_kg)}</dt>
                <dd className="text-right">{formatQty(pipe.pcs)} pcs · {formatQty(pipe.kg)} kg</dd>
              </div>
            ))}
          </dl>
        )}
        <dl className="mt-3 space-y-2 border-t border-slate-200 pt-3 text-sm text-slate-700 dark:border-slate-800 dark:text-slate-300">
          <div className="flex justify-between gap-2"><dt>Material that became pipe</dt><dd>{pct(yieldPercent(period))}</dd></div>
          <div className="flex justify-between gap-2"><dt>Material used minus pipe made</dt><dd>{formatQty(period.waste_kg)} kg ({pct(wastePercent(period))})</dd></div>
          <div className="flex justify-between gap-2"><dt>Factory waste recorded</dt><dd>{formatQty(period.factory_waste_kg)} kg</dd></div>
        </dl>
      </StockDetails>

      <StockDetails title="How the app calculates cost">
        <CostPerKgBreakdown
          materialCost={period.consumed_cost}
          materialProducedKg={period.produced_kg}
          overheads={period.overheads.map((expense) => ({ name: expense.category_name, amount: Number(expense.amount) || 0 }))}
          producedKg={period.produced_kg}
          units={period.units}
        />
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          The app uses the latest material prices and this period’s share of recorded running costs.
        </p>
      </StockDetails>
    </div>
  )
}
