import { useState } from 'react'
import { Chip } from '../../../components/Chip'
import { SummaryView } from './SummaryView'
import { OperatorsView } from './OperatorsView'
import { DailyWagesView } from './DailyWagesView'
import { EmployeesView } from './EmployeesView'

type View = 'summary' | 'operators' | 'daily' | 'employees'

const VIEWS: { value: View; label: string }[] = [
  { value: 'summary', label: 'Summary' },
  { value: 'operators', label: 'Operators' },
  { value: 'daily', label: 'Daily Wages' },
  { value: 'employees', label: 'Employees' },
]

/**
 * Settings → Salary & Wages. Three ways people are paid, one tab each:
 * operators per kg (weekly), daily wage by attendance (weekly), employees a
 * monthly salary — plus a Summary across all three.
 */
export function SalaryTab() {
  const [view, setView] = useState<View>('summary')
  return (
    <div className="space-y-4">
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
