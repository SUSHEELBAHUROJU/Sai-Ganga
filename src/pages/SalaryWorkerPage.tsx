import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Pencil, UserX } from 'lucide-react'
import { EmptyState, LoadingState } from '../components/States'
import { useSalaryWorkers } from '../hooks/useSalary'
import { CATEGORY_LABEL, rateOn } from '../lib/salary'
import { formatRupees } from '../lib/format'
import { todayISODate } from '../lib/date'
import { OperatorDetail } from './salary/OperatorDetail'
import { DailyWageDetail } from './salary/DailyWageDetail'
import { EmployeeDetail } from './salary/EmployeeDetail'
import { WorkerFormModal } from './salary/WorkerFormModal'
import { Avatar, MonthNav, WeekNav } from './salary/shared'
import { TAB_FOR_CATEGORY, useSalaryParams } from './salary/salaryUrl'

/**
 * One person's salary page (/salary/:workerId?week=… or ?month=…): their
 * balance, the week's work or the month's attendance, payments, and the
 * main actions pinned at the bottom. A full page rather than a pop-up, so
 * the phone's back button simply returns to the list.
 */
export function SalaryWorkerPage() {
  const { workerId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { data: workers, isLoading } = useSalaryWorkers()
  const { week, setWeek, wageWeek, setWageWeek, month, setMonth } = useSalaryParams()
  const [editOpen, setEditOpen] = useState(false)

  const worker = workers?.find((w) => w.id === workerId) ?? null

  function goBack() {
    // Opened from the list: step back so the list keeps its week and scroll.
    // Opened from a link or a refresh: go to the right tab instead of leaving the app.
    if (location.key !== 'default') navigate(-1)
    else navigate(`/salary?tab=${worker ? TAB_FOR_CATEGORY[worker.category] : ''}`)
  }

  if (isLoading) return <LoadingState />
  if (!worker) {
    return (
      <EmptyState
        icon={UserX}
        title="Worker not found"
        hint="They may have been deleted. Go back to the salary list."
        actionLabel="Back to Salary"
        actionTo="/salary"
      />
    )
  }

  const rate = rateOn(worker.rates, todayISODate())
  const rateText =
    rate === null
      ? null
      : worker.category === 'daily_wage'
        ? `${formatRupees(rate)}/day`
        : worker.category === 'employee'
          ? `${formatRupees(rate)}/month`
          : null

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={goBack}
          aria-label="Back"
          className="-ml-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <ArrowLeft className="h-6 w-6" />
        </button>
        <Avatar name={worker.name} large />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-bold text-slate-900 dark:text-slate-100">{worker.name}</h2>
          <p className="truncate text-sm text-slate-500 dark:text-slate-400">
            {CATEGORY_LABEL[worker.category]}
            {rateText ? ` · ${rateText}` : ''}
            {!worker.is_active ? ' · removed' : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditOpen(true)}
          aria-label={`Edit ${worker.name}`}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
        >
          <Pencil className="h-5 w-5" />
        </button>
      </div>

      {worker.category === 'employee' ? (
        <MonthNav month={month} onChange={setMonth} />
      ) : worker.category === 'daily_wage' ? (
        <WeekNav week={wageWeek} onChange={setWageWeek} category="daily_wage" />
      ) : (
        <WeekNav week={week} onChange={setWeek} />
      )}

      {/* Keyed by period: a half-filled entry for one week never carries into another. */}
      {worker.category === 'operator' && <OperatorDetail key={week.start} worker={worker} week={week} />}
      {worker.category === 'daily_wage' && <DailyWageDetail key={wageWeek.start} worker={worker} week={wageWeek} />}
      {worker.category === 'employee' && <EmployeeDetail key={month} worker={worker} month={month} />}

      {editOpen && (
        <WorkerFormModal open onClose={() => setEditOpen(false)} category={worker.category} worker={worker} />
      )}
    </div>
  )
}
