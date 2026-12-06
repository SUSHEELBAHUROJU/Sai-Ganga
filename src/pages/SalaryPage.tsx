import { BriefcaseBusiness, Factory, PieChart, Users, type LucideIcon } from 'lucide-react'
import { SummaryView } from './salary/SummaryView'
import { OperatorsView } from './salary/OperatorsView'
import { DailyWagesView } from './salary/DailyWagesView'
import { EmployeesView } from './salary/EmployeesView'
import { useSalaryParams, type SalaryTab } from './salary/salaryUrl'

const TABS: { value: SalaryTab; label: string; icon: LucideIcon; tone: string }[] = [
  { value: 'operators', label: 'Operators', icon: Factory, tone: 'bg-blue-600' },
  { value: 'daily', label: 'Daily Wage', icon: Users, tone: 'bg-green-600' },
  { value: 'monthly', label: 'Monthly', icon: BriefcaseBusiness, tone: 'bg-purple-600' },
  { value: 'summary', label: 'Summary', icon: PieChart, tone: 'bg-teal-600' },
]

/**
 * Salary & Wages (More → Salary). One tab per way of paying — operators per
 * kg weekly, daily wage by attendance weekly, monthly staff — plus a Summary.
 * The tab and the week / month live in the URL, and the last tab used is
 * where it opens next time.
 */
export function SalaryPage() {
  const { tab, setTab, week, setWeek, wageWeek, setWageWeek, month, setMonth, by, setBy } = useSalaryParams()
  return (
    <div className="space-y-4 pb-4">
      <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Salary &amp; Wages</h2>

      <nav aria-label="Salary sections" className="grid grid-cols-4 gap-1.5">
        {TABS.map(({ value, label, icon: Icon, tone }) => {
          const selected = tab === value
          return (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              aria-current={selected ? 'page' : undefined}
              className={`flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-2xl border-2 px-1 text-xs font-bold transition-colors ${
                selected
                  ? `${tone} border-transparent text-white shadow-sm`
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="leading-tight">{label}</span>
            </button>
          )
        })}
      </nav>

      {tab === 'operators' && <OperatorsView week={week} onWeekChange={setWeek} />}
      {tab === 'daily' && <DailyWagesView week={wageWeek} onWeekChange={setWageWeek} />}
      {tab === 'monthly' && <EmployeesView month={month} onMonthChange={setMonth} />}
      {tab === 'summary' && (
        <SummaryView
          by={by}
          onByChange={setBy}
          week={week}
          onWeekChange={setWeek}
          month={month}
          onMonthChange={setMonth}
        />
      )}
    </div>
  )
}
