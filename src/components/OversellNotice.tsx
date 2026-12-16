import { AlertTriangle } from 'lucide-react'
import { formatQty } from '../lib/format'

export type OversoldLine = {
  pipeProductId: string
  label: string
  /** Pieces this sale needs. */
  wantPcs: number
  /** Pieces in stock for it (can be below zero already). */
  havePcs: number
}

/**
 * Pipes on a sale beyond what stock shows for them. Pieces are counted per
 * size across every line, net of what is already staged.
 */
export function findOversold(
  wanted: Map<string, { label: string; pcs: number }>,
  stockPcs: (pipeProductId: string) => number | null,
): OversoldLine[] {
  const out: OversoldLine[] = []
  for (const [pipeProductId, { label, pcs }] of wanted) {
    const have = stockPcs(pipeProductId)
    if (have !== null && pcs > have) out.push({ pipeProductId, label, wantPcs: pcs, havePcs: have })
  }
  return out
}

export function oversoldSentence(lines: OversoldLine[]): string {
  return lines
    .map((l) => `${l.label}: selling ${formatQty(l.wantPcs)} pcs, ${formatQty(Math.max(l.havePcs, 0))} in stock`)
    .join('. ')
}

/** Shown, never blocking: production is often entered after the sale. */
export function OversellNotice({ lines }: { lines: OversoldLine[] }) {
  if (lines.length === 0) return null
  return (
    <div
      role="status"
      className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
    >
      <p className="flex items-center gap-1.5 font-semibold">
        <AlertTriangle className="size-4 shrink-0" aria-hidden /> More than in stock
      </p>
      <ul className="mt-1.5 space-y-0.5">
        {lines.map((l) => (
          <li key={l.pipeProductId}>
            {l.label}: selling <span className="font-semibold">{formatQty(l.wantPcs)} pcs</span>, stock shows{' '}
            {formatQty(l.havePcs)} pcs
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-xs">
        If these pipes were made, enter that production first. Otherwise check the pieces — saving takes stock below zero.
      </p>
    </div>
  )
}
