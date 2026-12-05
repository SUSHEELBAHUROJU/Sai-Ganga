import { History } from 'lucide-react'
import { daysBetween, todayISODate } from '../lib/date'

/** "Sat, 28 Nov · 7 days ago" — the weekday helps place it on a paper register. */
function whenText(date: string): string {
  const d = new Date(`${date}T00:00:00`)
  const label = d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
  const ago = daysBetween(date, todayISODate())
  const agoText = ago <= 0 ? 'today' : ago === 1 ? 'yesterday' : `${ago} days ago`
  return `${label} · ${agoText}`
}

/**
 * "Where did I leave off?" at the top of an entry screen: the last entry's
 * date and what it held, so a catch-up session starts from the right day and
 * the same day isn't entered twice.
 */
export function LastEntryCard({
  title,
  date,
  headline,
  detail,
  accentClass,
  loading,
  emptyText,
}: {
  title: string
  date: string | null
  /** The main figure — e.g. "1,240 kg · 310 pcs" or "Bill 245 · Ramesh Traders". */
  headline?: string
  detail?: string
  /** Left border colour, matching the screen's action colour. */
  accentClass: string
  loading: boolean
  emptyText: string
}) {
  return (
    <div
      className={`flex items-start gap-3 rounded-xl border border-l-4 border-slate-200 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900 ${accentClass}`}
    >
      <History className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {title}
          {date && <span className="font-medium normal-case tracking-normal"> · {whenText(date)}</span>}
        </p>
        {loading ? (
          <p className="text-sm text-slate-400">Loading…</p>
        ) : date ? (
          <>
            {headline && (
              <p className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">{headline}</p>
            )}
            {detail && <p className="truncate text-xs text-slate-500 dark:text-slate-400">{detail}</p>}
          </>
        ) : (
          <p className="text-sm text-slate-400 dark:text-slate-500">{emptyText}</p>
        )}
      </div>
    </div>
  )
}
