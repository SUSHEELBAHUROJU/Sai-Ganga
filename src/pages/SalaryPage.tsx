import { useState } from 'react'
import { Chip } from '../components/Chip'
import { SummaryView } from './salary/SummaryView'
import { OperatorsView } from './salary/OperatorsView'
import { DailyWagesView } from './salary/DailyWagesView'
import { EmployeesView } from './salary/EmployeesView'

type View = 'summary' | 'operators' | 'daily' | 'employees'

const VIEWS: { value: View; label: string }[] = [
  { value: 'summary', label: 'Summary' },
  { value: 'operators', label: 'Operators' },
  { value: 'daily', label: 'Daily Wages' },
  { value: 'employees', label: 'Employees' },
]

/**
 * Salary & Wages (More → Salary). Three ways people are paid, one tab each:
 * operators per kg (weekly), daily wage by attendance (weekly), employees a
 * monthly salary — plus a Summary across all three.
 */
export function SalaryPage() {
  const [view, setView] = useState<View>('summary')
  return (
    <div className="space-y-4 pb-4">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Salary &amp; Wages</h2>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Attendance, production pay and payments</p>
      </div>
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {VIEWS.map((v) => (
          <Chip key={v.value} label={v.label} selected={view === v.value} onClick={() => setView(v.value)} />
        ))}
      </div>
      {view === 'summary' && <SummaryView />}
      {view === 'operators' && <OperatorsView />}
      {view === 'daily' && <DailyWagesView />}
      {view === 'employees' && <EmployeesView />}
    </div>
  )
}
