import { Clock } from 'lucide-react'
import { todayISODate } from '../lib/date'
import { formatHours, moveRunStart, runHours, runProblem, type RunTime } from '../lib/runTime'

const inputClass =
  'min-h-11 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-base font-medium text-slate-900 outline-none focus:border-teal-500 focus:ring-1 focus:ring-teal-500 sm:text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'

/**
 * Start and end of a production run, date and time each. Changing the start
 * date carries the end date along, so a night shift stays overnight.
 */
export function RunTimeField({
  value,
  onChange,
  label = 'Production time',
}: {
  value: RunTime
  onChange: (run: RunTime) => void
  label?: string
}) {
  const problem = runProblem(value)
  const today = todayISODate()

  return (
    <fieldset className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
      <legend className="flex items-center gap-1.5 px-1 text-sm font-semibold text-slate-700 dark:text-slate-300">
        <Clock className="size-4" aria-hidden /> {label}
      </legend>
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-2">
        <span className="text-sm text-slate-600 dark:text-slate-400">Started</span>
        <input
          type="date"
          aria-label="Start date"
          max={today}
          value={value.startDate}
          onChange={(e) => e.target.value && onChange(moveRunStart(value, e.target.value))}
          className={inputClass}
        />
        <input
          type="time"
          aria-label="Start time"
          value={value.startTime}
          onChange={(e) => onChange({ ...value, startTime: e.target.value })}
          className={inputClass}
        />
        <span className="text-sm text-slate-600 dark:text-slate-400">Ended</span>
        <input
          type="date"
          aria-label="End date"
          min={value.startDate}
          max={today}
          value={value.endDate}
          onChange={(e) => onChange({ ...value, endDate: e.target.value })}
          className={inputClass}
        />
        <input
          type="time"
          aria-label="End time"
          value={value.endTime}
          onChange={(e) => onChange({ ...value, endTime: e.target.value })}
          className={inputClass}
        />
      </div>
      <p
        role={problem ? 'alert' : undefined}
        className={`mt-2 text-xs ${problem ? 'font-semibold text-red-700 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}`}
      >
        {problem ?? `${formatHours(runHours(value))}${value.endDate !== value.startDate ? ' · ends next day or later' : ''}`}
      </p>
    </fieldset>
  )
}
