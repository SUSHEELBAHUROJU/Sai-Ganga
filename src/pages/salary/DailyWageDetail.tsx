import { useMemo, useState } from 'react'
import { LoadingState } from '../../components/States'
import { StickyActionBar } from '../../components/StickyActionBar'
import { useSetAttendance, salaryErrorMessage, type SalaryWorker } from '../../hooks/useSalary'
import { todayISODate } from '../../lib/date'
import { formatRupees } from '../../lib/format'
import { rateOn, type AttendanceStatus, type Period } from '../../lib/salary'
import { useToast } from '../../lib/toast'
import { BalanceCard, PayButton, PaySheet, PaymentsCard, type PayingState } from './WorkerMoney'
import { dayShort, payPeriodLabel, summarizeWorkerPeriod } from './salaryData'
import { PresentAbsentButtons, SectionCard } from './shared'
import { useSalaryRange } from './salaryHelpers'

/** A daily wage worker's week: balance, each day's Present / Absent, payments, Pay at the bottom. */
export function DailyWageDetail({ worker, week }: { worker: SalaryWorker; week: Period }) {
  const { data, isLoading } = useSalaryRange(week.start, week.end)
  const setAttendance = useSetAttendance()
  const { showToast } = useToast()
  const [paying, setPaying] = useState<PayingState>(null)
  const today = todayISODate()

  const summary = useMemo(() => (data ? summarizeWorkerPeriod(worker, week, data) : null), [data, worker, week])
  const periodLabel = payPeriodLabel('daily_wage', week)

  function mark(date: string, status: AttendanceStatus | null) {
    setAttendance.mutate([{ worker_id: worker.id, att_date: date, status }], {
      onError: (err) => showToast(salaryErrorMessage(err, 'Could not save attendance'), 'error'),
    })
  }

  if (isLoading || !summary || !summary.daily || !data) return <LoadingState />
  const dw = summary.daily
  const rate = rateOn(worker.rates, week.end)

  return (
    <>
      <BalanceCard summary={summary} data={data} periodWord="week" onAdvance={() => setPaying('advance')} />

      <SectionCard
        title="Attendance"
        action={
          <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {dw.present} {dw.present === 1 ? 'day' : 'days'} · {formatRupees(dw.payable)}
          </span>
        }
      >
        {rate !== null && (
          <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">Daily wage {formatRupees(rate)}</p>
        )}
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {dw.days.map((d) => (
            <li key={d.date} className="flex items-center gap-2 py-2">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-slate-800 dark:text-slate-200">{dayShort(d.date)}</span>
                <span
                  className={`block text-xs font-semibold ${
                    d.status === 'present'
                      ? 'text-green-700 dark:text-green-400'
                      : d.status === 'absent'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-slate-400'
                  }`}
                >
                  {d.status === 'present' ? formatRupees(d.wage) : d.status === 'absent' ? 'Absent' : 'Not marked'}
                </span>
              </span>
              <PresentAbsentButtons
                status={d.status}
                disabled={d.date > today}
                onChange={(next) => mark(d.date, next)}
                label={`${worker.name} ${dayShort(d.date)}`}
              />
            </li>
          ))}
        </ul>
      </SectionCard>

      <PaymentsCard summary={summary} period={week} periodLabel={periodLabel} data={data} />

      <StickyActionBar>
        <div className="flex">
          <PayButton summary={summary} onPay={() => setPaying('salary')} />
        </div>
      </StickyActionBar>

      <PaySheet
        paying={paying}
        onClose={() => setPaying(null)}
        summary={summary}
        period={week}
        periodLabel={periodLabel}
        data={data}
      />
    </>
  )
}
