import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search } from 'lucide-react'
import { LoadingState } from '../../components/States'
import { formatRupees } from '../../lib/format'
import {
  cashPaidInRange,
  monthPeriod,
  sumMoney,
  wageWeekPeriod,
  wageWeeksPaidInMonth,
  weeksStartingInMonth,
  type Period,
  type WorkerCategory,
} from '../../lib/salary'
import {
  SECTION_TITLE,
  buildConsolidatedReport,
  monthLabel,
  summarizeGroup,
  wageWeekLabel,
  workerAdvance,
  weekLabel,
  type ConsolidatedGroup,
} from './salaryData'
import { Avatar, BalanceTag, MonthNav, SettleTag, SharePdfButton, ToPayHero, WeekNav } from './shared'
import { inputClass, loadPdf, useSalaryRange } from './salaryHelpers'
import { workerPath } from './salaryUrl'

const CARD_TONE: Record<WorkerCategory, string> = {
  operator: 'border-blue-600 bg-blue-600',
  daily_wage: 'border-green-600 bg-green-600',
  employee: 'border-purple-600 bg-purple-600',
}

/**
 * Everyone together for a week or a month: the total still to pay, a card
 * per kind of worker (tap one to show only them), each person a tap away,
 * and the consolidated PDF.
 *
 * Week covers the weekly-paid (operators, daily wage). Month adds the
 * monthly staff; each weekly worker's week is counted in one month only.
 */
export function SummaryView({
  by,
  onByChange,
  week,
  onWeekChange,
  month,
  onMonthChange,
}: {
  by: 'week' | 'month'
  onByChange: (b: 'week' | 'month') => void
  week: Period
  onWeekChange: (p: Period) => void
  month: string
  onMonthChange: (m: string) => void
}) {
  const navigate = useNavigate()
  const [category, setCategory] = useState<WorkerCategory | null>(null)
  const [search, setSearch] = useState('')

  // Operators' weeks run Monday–Sunday, daily wage Sunday–Saturday. A week
  // view pairs each operator week with the daily wage week sharing six of
  // its days; a month view counts operator weeks by their Monday and daily
  // wage weeks by their Saturday (pay day).
  const { groups, range, label, openWeek, dailyNote } = useMemo(() => {
    if (by === 'week') {
      const dailyWeek = wageWeekPeriod(week.start)
      const g: ConsolidatedGroup[] = [
        { category: 'operator', periods: [week] },
        { category: 'daily_wage', periods: [dailyWeek] },
      ]
      return {
        groups: g,
        range: { start: dailyWeek.start, end: week.end },
        label: `Week ${weekLabel(week)}`,
        openWeek: { operator: week, daily_wage: dailyWeek } as Record<'operator' | 'daily_wage', Period | null>,
        dailyNote: `Daily wage week: ${wageWeekLabel(dailyWeek)}`,
      }
    }
    const m = monthPeriod(month)
    const opWeeks = weeksStartingInMonth(month)
    const dwWeeks = wageWeeksPaidInMonth(month)
    const g: ConsolidatedGroup[] = [
      { category: 'operator', periods: opWeeks },
      { category: 'daily_wage', periods: dwWeeks },
      { category: 'employee', periods: [m] },
    ]
    const all = [m, ...opWeeks, ...dwWeeks]
    const r: Period = {
      start: all.reduce((a, p) => (p.start < a ? p.start : a), m.start),
      end: all.reduce((a, p) => (p.end > a ? p.end : a), m.end),
    }
    return {
      groups: g,
      range: r,
      label: monthLabel(month),
      openWeek: { operator: opWeeks.at(-1) ?? null, daily_wage: dwWeeks.at(-1) ?? null },
      dailyNote: null,
    }
  }, [by, week, month])

  const { workers, data, isLoading } = useSalaryRange(range.start, range.end)

  const filteredWorkers = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (workers ?? []).filter((w) => !q || w.name.toLowerCase().includes(q))
  }, [workers, search])

  // Every group's rows (for the cards), then only the chosen one (for the list and the PDF).
  const allSections = useMemo(
    () => (data ? groups.map((g) => ({ group: g, rows: summarizeGroup(filteredWorkers, g, data) })) : []),
    [data, groups, filteredWorkers],
  )
  const activeCategory = category && groups.some((g) => g.category === category) ? category : null
  const sections = activeCategory ? allSections.filter((s) => s.group.category === activeCategory) : allSections
  const visibleGroups = sections.map((s) => s.group)

  const rows = sections.flatMap((s) => s.rows)
  const ids = new Set(rows.map((r) => r.worker.id))
  // Cash that went out in the dates shown (the Mon–Sun week, which holds the
  // daily wage pay day too) — what the Expenses report shows for salaries.
  const cashRange = by === 'week' ? week : monthPeriod(month)
  const cashOut = data ? cashPaidInRange(data.payments, cashRange, ids) : 0
  const advances = data ? sumMoney(rows.map((r) => workerAdvance(r.worker, data))) : 0

  function open(workerId: string, cat: WorkerCategory) {
    if (cat === 'employee') return navigate(workerPath(workerId, cat, monthPeriod(month)))
    const p = openWeek[cat]
    if (p) navigate(workerPath(workerId, cat, p))
  }

  const segment = (value: 'week' | 'month', text: string) => (
    <button
      type="button"
      onClick={() => onByChange(value)}
      aria-pressed={by === value}
      className={`min-h-[44px] rounded-lg text-sm font-bold ${
        by === value ? 'bg-white text-teal-700 shadow-sm dark:bg-slate-900 dark:text-teal-300' : 'text-slate-600 dark:text-slate-300'
      }`}
    >
      {text}
    </button>
  )

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
        {segment('week', 'By Week')}
        {segment('month', 'By Month')}
      </div>

      {by === 'week' ? (
        <WeekNav week={week} onChange={onWeekChange} />
      ) : (
        <MonthNav month={month} onChange={onMonthChange} />
      )}

      {isLoading || !data || !workers ? (
        <LoadingState />
      ) : (
        <>
          <ToPayHero
            title={activeCategory ? `To pay — ${SECTION_TITLE[activeCategory]}` : 'To pay — everyone'}
            toPay={sumMoney(rows.map((r) => r.pending))}
            earned={sumMoney(rows.map((r) => r.payable))}
            paid={sumMoney(rows.map((r) => r.paid))}
            advance={advances}
            extra={`Cash paid out in these dates (salary expense): ${formatRupees(cashOut)}`}
          />

          <div className={`grid gap-2 ${groups.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {allSections.map(({ group, rows: groupRows }) => {
              const selected = activeCategory === group.category
              return (
                <button
                  key={group.category}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setCategory(selected ? null : group.category)}
                  className={`min-w-0 rounded-2xl border-2 p-2.5 text-left transition-colors ${
                    selected
                      ? `${CARD_TONE[group.category]} text-white`
                      : 'border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100'
                  }`}
                >
                  <span className={`block truncate text-xs font-bold ${selected ? 'text-white/90' : 'text-slate-500 dark:text-slate-400'}`}>
                    {SECTION_TITLE[group.category]}
                  </span>
                  <span className="block truncate text-base font-bold tabular-nums">
                    {formatRupees(sumMoney(groupRows.map((r) => r.pending)))}
                  </span>
                  <span className={`block text-[11px] ${selected ? 'text-white/80' : 'text-slate-500 dark:text-slate-400'}`}>
                    {group.category === 'employee' ? 'not settled' : 'to pay'} · {groupRows.length}
                  </span>
                </button>
              )
            })}
          </div>
          {by === 'week' && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {dailyNote}. Monthly staff are in <b>By Month</b>.
            </p>
          )}

          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search a name"
              className={`${inputClass} pl-9`}
            />
          </label>

          {sections.map((s) => (
            <section key={s.group.category}>
              <h3 className="mb-2 px-1 text-sm font-bold text-slate-700 dark:text-slate-300">
                {SECTION_TITLE[s.group.category]}
              </h3>
              {s.rows.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-slate-300 px-3 py-4 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  {search ? 'No one matches that name.' : 'No one here yet — add them in their tab.'}
                </p>
              ) : (
                <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                  {s.rows.map((r) => (
                    <li key={r.worker.id}>
                      <button
                        type="button"
                        onClick={() => open(r.worker.id, s.group.category)}
                        className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-slate-50 active:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Avatar name={r.worker.name} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {r.worker.name}
                          </span>
                          <span className="line-clamp-2 block text-xs text-slate-500 dark:text-slate-400">
                            {s.group.category === 'employee'
                              ? `${r.work} · salary ${formatRupees(r.payable)}`
                              : `${r.work} · earned ${formatRupees(r.payable)} · paid ${formatRupees(r.paid)}`}
                          </span>
                        </span>
                        {s.group.category === 'employee' ? (
                          <SettleTag payable={r.payable} paid={r.paid} pending={r.pending} status={r.status} />
                        ) : (
                          <BalanceTag pending={r.pending} overpaid={r.overpaid} status={r.status} />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}

          <div className="grid">
            <SharePdfButton
              label={activeCategory ? `Share ${SECTION_TITLE[activeCategory]} Report` : 'Share Full Report'}
              title={`Salary report — ${label}`}
              build={async () =>
                (await loadPdf()).generateSalaryConsolidatedBlob(
                  buildConsolidatedReport(filteredWorkers, visibleGroups, data, label, cashOut),
                )
              }
            />
          </div>
        </>
      )}
    </div>
  )
}
