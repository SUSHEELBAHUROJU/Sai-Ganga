import type { CostBreakdown, CostPartKey } from '../hooks/useStockChecks'
import { formatQty, formatRupees } from '../lib/format'

/** One colour per part, the same on the bar, the legend and the table. */
const PART_COLOR: Record<CostPartKey, string> = {
  material: 'bg-purple-600',
  electricity: 'bg-amber-500',
  wages: 'bg-sky-500',
  other: 'bg-slate-400',
  expenses: 'bg-rose-400',
}

const rupees = (n: number) => `${formatRupees(Math.round(n * 100) / 100)}`
/** Kg of a material in 1 kg of pipe — three decimals, since it is usually below 1. */
const kg3 = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 3 })
const pct = (n: number) => `${n >= 10 ? Math.round(n) : formatQty(Math.round(n * 10) / 10)}%`

/**
 * What 1 kg of pipe's price is made of: each part's ₹ per kg and share, with
 * its pieces under it — each material with the kg of it in 1 kg of pipe.
 */
export function CostBreakdownTable({ breakdown }: { breakdown: CostBreakdown }) {
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
      <table className="w-full text-left text-xs">
        <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
          <tr>
            <th className="px-3 py-1.5 font-semibold">Cost</th>
            <th className="whitespace-nowrap px-2 py-1.5 text-right font-semibold">₹/kg of pipe</th>
            <th className="px-3 py-1.5 text-right font-semibold">Share</th>
          </tr>
        </thead>
        <tbody>
          {breakdown.parts.map((part) => (
            <PartRows key={part.key} part={part} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function PartRows({ part }: { part: CostBreakdown['parts'][number] }) {
  // A lone piece is shown only when its name adds something (e.g. "Tea & snacks" under Other costs).
  const showItems =
    part.items.length > 1 ||
    (part.items.length === 1 && (part.key === 'material' || part.items[0].label.toLowerCase() !== part.label.toLowerCase()))
  return (
    <>
      <tr className="border-t border-slate-100 text-slate-900 dark:border-slate-800 dark:text-slate-100">
        <td className="px-3 py-2 font-semibold">
          <span className="flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${PART_COLOR[part.key]}`} aria-hidden />
            {part.label}
            {part.kgPerKg !== undefined && (
              <span className="font-normal text-slate-500 dark:text-slate-400">· {kg3(part.kgPerKg)} kg</span>
            )}
          </span>
        </td>
        <td className="px-2 py-2 text-right font-semibold">{rupees(part.perKg)}</td>
        <td className="px-3 py-2 text-right font-bold">{pct(part.share)}</td>
      </tr>
      {showItems &&
        part.items.map((item, index) => (
          <tr key={`${item.label}-${index}`} className="text-slate-600 dark:text-slate-300">
            <td className="break-words py-1 pl-7 pr-3">
              {item.label}
              {item.kgPerKg !== undefined && (
                <span className="text-slate-400 dark:text-slate-500"> · {kg3(item.kgPerKg)} kg</span>
              )}
            </td>
            <td className="px-2 py-1 text-right">{rupees(item.perKg)}</td>
            <td className="px-3 py-1 text-right">{pct(item.share)}</td>
          </tr>
        ))}
    </>
  )
}
