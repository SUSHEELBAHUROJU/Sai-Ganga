import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

export const stockPanel = 'rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
export const stockPrimary =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-purple-700 px-4 py-2 text-sm font-semibold text-white hover:bg-purple-800 disabled:opacity-50'
export const stockSecondary =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'

export function StockDetails({
  title,
  value,
  initiallyOpen = false,
  children,
}: {
  title: string
  value?: string
  initiallyOpen?: boolean
  children: ReactNode
}) {
  return (
    <details open={initiallyOpen} className={`group ${stockPanel}`}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100 [&::-webkit-details-marker]:hidden">
        <span className="flex-1">{title}</span>
        {value && <span className="text-right tabular-nums text-slate-600 dark:text-slate-300">{value}</span>}
        <ChevronDown className="size-4 shrink-0 text-slate-500 group-open:rotate-180 dark:text-slate-400" aria-hidden />
      </summary>
      <div className="border-t border-slate-200 px-4 py-3 dark:border-slate-800">{children}</div>
    </details>
  )
}

export function StockLoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="status" className={`${stockPanel} flex flex-wrap items-center justify-between gap-2 p-4`}>
      <p className="text-sm text-slate-700 dark:text-slate-300">{message}</p>
      <button type="button" onClick={onRetry} className={stockSecondary}>Try again</button>
    </div>
  )
}
