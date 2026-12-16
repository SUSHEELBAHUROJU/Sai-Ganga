import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { LoadingState } from '../../components/States'
import {
  MOVEMENT_MAX_DAYS,
  useDailyStockMovement,
  type StockMovementItem,
  type StockMovementKind,
} from '../../hooks/useStockAudit'
import { daysBetween, formatShortDate } from '../../lib/date'
import { formatPipeProductLabel, formatQty } from '../../lib/format'

const KINDS: { kind: StockMovementKind; label: string }[] = [
  { kind: 'pipe', label: 'Pipes' },
  { kind: 'raw', label: 'Raw material' },
  { kind: 'scrap', label: 'Scrap' },
]

const OUT_LABEL: Record<StockMovementKind, string> = {
  pipe: 'Sold',
  raw: 'Used',
  scrap: 'Recycled',
}

const IN_LABEL: Record<StockMovementKind, string> = {
  pipe: 'Made',
  raw: 'In',
  scrap: 'In',
}

function itemName(item: StockMovementItem): string {
  return item.kind === 'pipe'
    ? formatPipeProductLabel(item.diameter_inches ?? 0, item.weight_kg ?? 0)
    : (item.name ?? 'Unknown')
}

/** Pipes are stored in pieces; shown in kg with pieces alongside. */
function Amount({ item, value, signed }: { item: StockMovementItem; value: number; signed?: boolean }) {
  const sign = signed && value > 0 ? '+' : ''
  if (item.kind !== 'pipe') return <>{sign}{formatQty(Math.round(value * 100) / 100)} kg</>
  return (
    <>
      {sign}
      {formatQty(value * (item.weight_kg ?? 0))} kg
      <span className="ml-1 text-xs font-normal text-slate-500 dark:text-slate-400">{formatQty(value)} pcs</span>
    </>
  )
}

function ItemCard({ item }: { item: StockMovementItem }) {
  const [open, setOpen] = useState(false)
  const first = item.days[0]
  const last = item.days[item.days.length - 1]
  const totalIn = item.days.reduce((s, d) => s + d.inward, 0)
  const totalOut = item.days.reduce((s, d) => s + d.outward, 0)
  const wentNegative = item.days.find((d) => d.closing < -0.005 && d.opening >= -0.005)
  const active = item.days.filter((d) => Math.abs(d.inward) > 0.005 || Math.abs(d.outward) > 0.005 || d.counted !== null)

  return (
    <li className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-12 w-full items-start gap-2 px-4 py-3 text-left"
      >
        {open ? (
          <ChevronDown className="mt-0.5 size-4 shrink-0 text-slate-400" aria-hidden />
        ) : (
          <ChevronRight className="mt-0.5 size-4 shrink-0 text-slate-400" aria-hidden />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="font-semibold text-slate-900 dark:text-slate-100">{itemName(item)}</span>
            <span className={`tabular-nums text-sm font-semibold ${last.closing < 0 ? 'text-red-700 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'}`}>
              <Amount item={item} value={first.opening} /> → <Amount item={item} value={last.closing} />
            </span>
          </div>
          <p className="mt-0.5 text-xs tabular-nums text-slate-600 dark:text-slate-400">
            {IN_LABEL[item.kind]} <Amount item={item} value={totalIn} /> · {OUT_LABEL[item.kind]}{' '}
            <Amount item={item} value={totalOut} />
            {wentNegative && (
              <span className="ml-1 font-semibold text-red-700 dark:text-red-400">
                · below zero from {formatShortDate(wentNegative.day)}
              </span>
            )}
          </p>
        </div>
      </button>
      {open && (
        <div className="overflow-x-auto border-t border-slate-100 px-2 pb-2 dark:border-slate-800">
          {active.length === 0 ? (
            <p className="px-2 py-3 text-sm text-slate-600 dark:text-slate-400">No movement in these dates.</p>
          ) : (
            <table className="w-full min-w-[30rem] text-sm tabular-nums">
              <thead>
                <tr className="text-left text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-2 py-2 font-medium">Day</th>
                  <th className="px-2 py-2 text-right font-medium">Opening</th>
                  <th className="px-2 py-2 text-right font-medium">{IN_LABEL[item.kind]}</th>
                  <th className="px-2 py-2 text-right font-medium">{OUT_LABEL[item.kind]}</th>
                  <th className="px-2 py-2 text-right font-medium">Closing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {active.map((d) => (
                  <tr key={d.day}>
                    <td className="px-2 py-1.5 text-slate-700 dark:text-slate-300">
                      {formatShortDate(d.day)}
                      {d.counted !== null && (
                        <span className="ml-1 rounded bg-purple-100 px-1 text-xs text-purple-800 dark:bg-purple-950/60 dark:text-purple-300">
                          counted
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right"><Amount item={item} value={d.opening} /></td>
                    <td className="px-2 py-1.5 text-right">{d.inward ? <Amount item={item} value={d.inward} /> : '—'}</td>
                    <td className={`px-2 py-1.5 text-right ${d.outward < 0 ? 'text-amber-800 dark:text-amber-300' : ''}`}>
                      {d.outward < -0.005 ? (
                        <>found <Amount item={item} value={-d.outward} /></>
                      ) : d.outward ? (
                        <Amount item={item} value={d.outward} />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className={`px-2 py-1.5 text-right font-semibold ${d.closing < 0 ? 'text-red-700 dark:text-red-400' : ''}`}>
                      <Amount item={item} value={d.closing} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {item.kind === 'raw' && (
            <p className="px-2 pt-1 text-xs text-slate-600 dark:text-slate-400">
              Material used is only known from stock counts, so it shows on count days. “Found” means the count was more than
              expected.
            </p>
          )}
        </div>
      )}
    </li>
  )
}

export function StockMovementTab({ fromDate, toDate }: { fromDate: string; toDate: string }) {
  const [kind, setKind] = useState<StockMovementKind>('pipe')
  const movement = useDailyStockMovement(fromDate, toDate)
  const truncated = daysBetween(fromDate, toDate) + 1 > MOVEMENT_MAX_DAYS

  const items = useMemo(
    () =>
      (movement.data ?? [])
        .filter((i) => i.kind === kind)
        // Leave out sizes and materials with nothing in stock and nothing moving.
        .filter((i) => i.days.some((d) => Math.abs(d.opening) > 0.005 || Math.abs(d.closing) > 0.005 || d.inward || d.outward))
        .sort((a, b) => {
          // Below-zero first, then by name.
          const an = a.days.some((d) => d.closing < -0.005) ? 0 : 1
          const bn = b.days.some((d) => d.closing < -0.005) ? 0 : 1
          return an - bn || itemName(a).localeCompare(itemName(b), undefined, { numeric: true })
        }),
    [movement.data, kind],
  )

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Stock type" className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
        {KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            aria-pressed={kind === k.kind}
            onClick={() => setKind(k.kind)}
            className={`min-h-11 flex-1 rounded-lg text-sm font-semibold ${
              kind === k.kind
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {k.label}
          </button>
        ))}
      </div>

      {truncated && (
        <p className="text-sm text-amber-800 dark:text-amber-300">
          Showing the first {MOVEMENT_MAX_DAYS} days of the range. Pick a shorter range to see the rest.
        </p>
      )}

      {movement.isLoading ? (
        <LoadingState label="Working out day by day…" />
      ) : movement.isError ? (
        <p className="text-sm text-red-700 dark:text-red-400">Couldn’t load stock movement.</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-600 dark:text-slate-400">Nothing in stock and nothing moved in these dates.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <ItemCard key={item.id} item={item} />
          ))}
        </ul>
      )}
    </div>
  )
}
