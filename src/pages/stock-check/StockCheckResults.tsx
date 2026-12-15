import { CalendarRange, ChevronDown } from 'lucide-react'
import { DateRangeField } from '../../components/DateRangeField'
import { EmptyState, LoadingState } from '../../components/States'
import { useStockCheckReport } from '../../hooks/useStockChecks'
import { formatRangeLabel } from '../../lib/date'
import { MyCostsTab } from './MyCostsTab'
import { WeeklyReportTab } from './WeeklyReportTab'
import { StockLoadError, stockPanel } from './weekParts'
import { countPeriodLabel, recentCountRange } from './weekUtils'

type DateRange = ReturnType<typeof recentCountRange>

export function StockCheckResults({
  view,
  range,
  onChangeRange,
  selectedDate,
  onSelectDate,
  countTotal,
  onNewCount,
  onOpenCosts,
}: {
  view: 'report' | 'mine'
  range: DateRange
  onChangeRange: (range: DateRange) => void
  selectedDate: string | null
  onSelectDate: (date: string) => void
  countTotal: number | undefined
  onNewCount: () => void
  onOpenCosts: (date: string) => void
}) {
  const report = useStockCheckReport(range.fromDate, range.toDate)
  const period = report.data?.find((item) => item.count_date === selectedDate) ?? report.data?.[0]
  const needsCounts = countTotal !== undefined && countTotal < 2

  if (!period && report.isError) {
    return <StockLoadError message="Couldn’t load the count periods." onRetry={() => void report.refetch()} />
  }

  return (
    <section aria-label={view === 'mine' ? 'My Costs' : 'Weekly report'} className="space-y-4">
      <div className={stockPanel}>
        {period && (
          <label className="block px-4 py-3">
            <span className="mb-1.5 block text-sm font-semibold text-slate-800 dark:text-slate-200">Count period</span>
            <span className="relative block">
              <select
                value={period.count_date}
                onChange={(event) => onSelectDate(event.target.value)}
                className="min-h-11 w-full appearance-none rounded-lg border border-slate-300 bg-white py-2 pl-3 pr-9 text-base font-medium text-slate-900 focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {report.data?.map((item) => (
                  <option key={item.count_id} value={item.count_date}>{countPeriodLabel(item)}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" aria-hidden />
            </span>
          </label>
        )}

        {!needsCounts && (
          <details className={period ? 'group border-t border-slate-200 dark:border-slate-800' : 'group'}>
            <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-0.5 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 [&::-webkit-details-marker]:hidden">
              <CalendarRange className="size-4 shrink-0" aria-hidden />
              <span className="flex-1">Filter dates</span>
              <span className="text-xs text-slate-600 dark:text-slate-400">{formatRangeLabel(range.fromDate, range.toDate)}</span>
              <ChevronDown className="size-4 shrink-0 group-open:rotate-180" aria-hidden />
            </summary>
            <div className="space-y-2 px-4 pb-3">
              <p className="text-sm text-slate-600 dark:text-slate-400">Filter by the date of the closing count.</p>
              <DateRangeField {...range} onChange={onChangeRange} />
              <button
                type="button"
                onClick={() => onChangeRange(recentCountRange())}
                className="min-h-11 text-sm font-semibold text-purple-800 dark:text-purple-300"
              >
                Show last 3 months
              </button>
            </div>
          </details>
        )}

        {!period && !report.isLoading && (
          <EmptyState
            title={needsCounts ? 'Two counts are needed' : 'No count periods in these dates'}
            hint={
              needsCounts
                ? 'Save two stock counts on different dates to see the material used and what it cost between them.'
                : 'Change the date filter to find a period with a closing count.'
            }
            actionLabel={needsCounts ? 'Record a count' : undefined}
            onAction={needsCounts ? onNewCount : undefined}
          />
        )}
        {!period && report.isLoading && <div className="px-4"><LoadingState label="Loading count periods…" /></div>}
      </div>

      {report.isError && (
        <StockLoadError message="Couldn’t load the count periods." onRetry={() => void report.refetch()} />
      )}
      {period && (view === 'mine'
        ? <MyCostsTab key={period.count_id} period={period} />
        : <WeeklyReportTab key={period.count_id} period={period} onOpenCosts={() => onOpenCosts(period.count_date)} />
      )}
    </section>
  )
}
