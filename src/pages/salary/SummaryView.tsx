import { useMemo, useState } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import { Chip } from '../../components/Chip'
import { LoadingState } from '../../components/States'
import { todayISODate } from '../../lib/date'
import { formatRupees } from '../../lib/format'
import {
  cashPaidInRange,
  monthKey,
  monthPeriod,
  shiftMonth,
  shiftWeek,
  sumMoney,
  weekPeriod,
  weeksStartingInMonth,
  type Period,
  type WorkerCategory,
} from '../../lib/salary'
import { WorkerHistoryModal } from './WorkerHistoryModal'
import {
  SECTION_TITLE,
  buildConsolidatedReport,
  monthLabel,
  summarizeGroup,
  workerAdvance,
  weekLabel,
  type ConsolidatedGroup,
} from './salaryData'
import { MoneyTriplet, PeriodNav, SharePdfButton, StatusBadge } from './shared'
import { inputClass, loadPdf, useSalaryRange } from './salaryHelpers'

type Mode = 'week' | 'month'
type CategoryFilter = 'all' | WorkerCategory

const CATEGORY_FILTERS: { value: CategoryFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'operator', label: 'Operators' },
  { value: 'daily_wage', label: 'Daily Wages' },
  { value: 'employee', label: 'Employees' },
]

/**
 * Salary dashboard: what's payable, paid and pending for a week or a month,
 * by kind of worker, with filters, each person's history a tap away, and
 * the consolidated PDF.
 *
 * Week view covers the weekly-paid (operators, daily wage). Month view adds
 * employees' month and counts each weekly worker's weeks that start in that
 * month, so a week is never counted in two months.
 */
export function SummaryView() {
  const today = todayISODate()
  const [mode, setMode] = useState<Mode>('week')
  const [week, setWeek] = useState(() => weekPeriod(today))
  const [month, setMonth] = useState(() => monthKey(today))
  const [category, setCategory] = useState<CategoryFilter>('all')
  const [search, setSearch] = useState('')
  const [historyId, setHistoryId] = useState<string | null>(null)

  const { groups, range, label, sublabel } = useMemo(() => {
    if (mode === 'week') {
      const g: ConsolidatedGroup[] = [
        { category: 'operator', periods: [week] },
        { category: 'daily_wage', periods: [week] },
      ]
      return { groups: g, range: week, label: `Week ${weekLabel(week)}`, sublabel: 'Monday to Sunday' }
    }
    const m = monthPeriod(month)
    const weeks = weeksStartingInMonth(month)
    const g: ConsolidatedGroup[] = [
      { category: 'operator', periods: weeks },
      { category: 'daily_wage', periods: weeks },
      { category: 'employee', periods: [m] },
    ]
    const r: Period = {
      start: weeks.length && weeks[0].start < m.start ? weeks[0].start : m.start,
      end: weeks.length && weeks[weeks.length - 1].end > m.end ? weeks[weeks.length - 1].end : m.end,
    }
    return {
      groups: g,
      range: r,
      label: monthLabel(month),
      sublabel: weeks.length
        ? `Weekly pay: ${weeks.length} weeks, ${weekLabel({ start: weeks[0].start, end: weeks[weeks.length - 1].end })}`
        : undefined,
    }
  }, [mode, week, month])

  const { workers, data, isLoading } = useSalaryRange(range.start, range.end)

  const visibleGroups = useMemo(
    () => groups.filter((g) => category === 'all' || g.category === category),
    [groups, category],
  )
  const filteredWorkers = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (workers ?? []).filter((w) => !q || w.name.toLowerCase().includes(q))
  }, [workers, search])

  const sections = useMemo(
    () =>
      data
        ? visibleGroups.map((g) => ({ category: g.category, rows: summarizeGroup(filteredWorkers, g, data) }))
        : [],
    [data, visibleGroups, filteredWorkers],
  )

  const allRows = sections.flatMap((s) => s.rows)
  const ids = new Set(
    filteredWorkers.filter((w) => visibleGroups.some((g) => g.category === w.category)).map((w) => w.id),
  )
  // "Expenses": cash that went out in the dates shown — what the Expenses report shows for salaries.
  const cashRange = mode === 'week' ? week : monthPeriod(month)
  const cashOut = data ? cashPaidInRange(data.payments, cashRange, ids) : 0
  const advances = data
    ? sumMoney(filteredWorkers.filter((w) => ids.has(w.id)).map((w) => workerAdvance(w, data)))
    : 0
  const historyWorker = workers?.find((w) => w.id === historyId) ?? null

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <Chip label="Week" selected={mode === 'week'} onClick={() => setMode('week')} />
        <Chip label="Month" selected={mode === 'month'} onClick={() => setMode('month')} />
      </div>

      {mode === 'week' ? (
        <PeriodNav
          label={label}
          sublabel={sublabel}
          onPrev={() => setWeek(shiftWeek(week, -1))}
          onNext={() => setWeek(shiftWeek(week, 1))}
          nextDisabled={week.end >= today}
        />
      ) : (
        <PeriodNav
          label={label}
          sublabel={sublabel}
          onPrev={() => setMonth(shiftMonth(month, -1))}
          onNext={() => setMonth(shiftMonth(month, 1))}
          nextDisabled={month >= monthKey(today)}
        />
      )}

      <div className="flex flex-wrap gap-2">
        {CATEGORY_FILTERS.map((c) => (
          <Chip key={c.value} label={c.label} selected={category === c.value} onClick={() => setCategory(c.value)} />
        ))}
      </div>

      <label className="relative block">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by worker name"
          className={`${inputClass} pl-9`}
        />
      </label>

      {isLoading || !data || !workers ? (
        <LoadingState />
      ) : (
        <>
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <MoneyTriplet
              payable={sumMoney(allRows.map((r) => r.payable))}
              paid={sumMoney(allRows.map((r) => r.paid))}
              pending={sumMoney(allRows.map((r) => r.pending))}
            />
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg bg-slate-50 px-2.5 py-2 dark:bg-slate-800/60">
                <p className="font-semibold text-slate-500 dark:text-slate-400">
                  {mode === 'week' ? 'Weekly' : 'Monthly'} salary expense
                </p>
                <p className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">{formatRupees(cashOut)}</p>
                <p className="text-slate-500 dark:text-slate-400">cash paid out these dates</p>
              </div>
              <div className="rounded-lg bg-slate-50 px-2.5 py-2 dark:bg-slate-800/60">
                <p className="font-semibold text-slate-500 dark:text-slate-400">Advances out</p>
                <p
                  className={`text-sm font-bold tabular-nums ${advances > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100'}`}
                >
                  {formatRupees(advances)}
                </p>
                <p className="text-slate-500 dark:text-slate-400">not yet adjusted</p>
              </div>
            </div>
            <SharePdfButton
              label="Share Consolidated PDF"
              title={`Salary report — ${label}`}
              build={async () =>
                (await loadPdf()).generateSalaryConsolidatedBlob(
                  buildConsolidatedReport(filteredWorkers, visibleGroups, data, label, cashOut),
                )
              }
            />
          </div>

          {mode === 'week' && (category === 'all' || category === 'employee') && (
            <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Employees are paid monthly — switch to Month to include them.
            </p>
          )}

          {sections.map((s) => (
            <section key={s.category}>
              <div className="mb-2 flex items-baseline justify-between px-1">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {SECTION_TITLE[s.category]}
                </h3>
                <span className="text-xs font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                  {formatRupees(sumMoney(s.rows.map((r) => r.payable)))}
                </span>
              </div>
              {s.rows.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-300 px-3 py-4 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  {search ? 'No one matches that name.' : 'No one here yet — add them in their tab.'}
                </p>
              ) : (
                <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                  {s.rows.map((r) => (
                    <li key={r.worker.id}>
                      <button
                        type="button"
                        onClick={() => setHistoryId(r.worker.id)}
                        className="flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{r.worker.name}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {r.work} · {formatRupees(r.payable)} · paid {formatRupees(r.paid)}
                            {r.pending > 0 && (
                              <span className="font-semibold text-red-600 dark:text-red-400"> · {formatRupees(r.pending)} pending</span>
                            )}
                          </p>
                        </div>
                        <StatusBadge status={r.status} />
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </>
      )}

      {historyWorker && <WorkerHistoryModal open onClose={() => setHistoryId(null)} worker={historyWorker} />}
    </div>
  )
}
