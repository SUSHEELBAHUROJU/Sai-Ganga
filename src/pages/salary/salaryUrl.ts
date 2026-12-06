import { useSearchParams } from 'react-router-dom'
import { isValidISODate, todayISODate } from '../../lib/date'
import { monthKey, weekPeriod, type Period, type WorkerCategory } from '../../lib/salary'

/**
 * The salary screens keep their tab and the week / month on show in the URL,
 * so going back from a worker's page lands on the same list, same week.
 */

export type SalaryTab = 'operators' | 'daily' | 'monthly' | 'summary'

const TABS: SalaryTab[] = ['operators', 'daily', 'monthly', 'summary']
const TAB_KEY = 'saiganga.salary.tab'

export const TAB_FOR_CATEGORY: Record<WorkerCategory, SalaryTab> = {
  operator: 'operators',
  daily_wage: 'daily',
  employee: 'monthly',
}

const isTab = (v: string | null): v is SalaryTab => v !== null && (TABS as string[]).includes(v)

/** The tab used last on this phone; Operators the first time. */
function storedTab(): SalaryTab {
  try {
    const v = localStorage.getItem(TAB_KEY)
    return isTab(v) ? v : 'operators'
  } catch {
    return 'operators'
  }
}

const isMonthKey = (v: string | null): v is string => v !== null && /^\d{4}-(0[1-9]|1[0-2])$/.test(v)

export function useSalaryParams() {
  const [params, setParams] = useSearchParams()
  const today = todayISODate()
  const thisWeek = weekPeriod(today)
  const thisMonth = monthKey(today)

  const tabParam = params.get('tab')
  const tab: SalaryTab = isTab(tabParam) ? tabParam : storedTab()

  const weekParam = params.get('week')
  const week = weekPeriod(isValidISODate(weekParam) && weekParam <= today ? weekParam : today)

  const monthParam = params.get('month')
  const month = isMonthKey(monthParam) && monthParam <= thisMonth ? monthParam : thisMonth

  const by: 'week' | 'month' = params.get('by') === 'month' ? 'month' : 'week'

  /** Changing what's on show replaces the history entry: Back still goes to where you came from. */
  function update(changes: Record<string, string | null>) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        for (const [k, v] of Object.entries(changes)) {
          if (v === null) next.delete(k)
          else next.set(k, v)
        }
        return next
      },
      { replace: true },
    )
  }

  return {
    tab,
    setTab(t: SalaryTab) {
      try {
        localStorage.setItem(TAB_KEY, t)
      } catch {
        // Private mode — the tab just isn't remembered.
      }
      update({ tab: t })
    },
    week,
    setWeek: (p: Period) => update({ week: p.start === thisWeek.start ? null : p.start }),
    month,
    setMonth: (m: string) => update({ month: m === thisMonth ? null : m }),
    by,
    setBy: (b: 'week' | 'month') => update({ by: b === 'week' ? null : b }),
  }
}

/** A worker's page for a week (operators, daily wage) or a month (employees). */
export function workerPath(workerId: string, category: WorkerCategory, period: Period): string {
  const q = category === 'employee' ? `month=${monthKey(period.start)}` : `week=${period.start}`
  return `/salary/${workerId}?${q}`
}
