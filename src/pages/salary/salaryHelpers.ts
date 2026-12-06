import { useEffect, useMemo } from 'react'
import {
  useOperatorWeeklyEarnings,
  useOperatorWork,
  useSalaryAttendance,
  useSalaryPayments,
  useSalaryWorkers,
} from '../../hooks/useSalary'
import type { SalaryRangeData } from './salaryData'

// The PDF library is large, so it's fetched in the background once a salary
// screen opens: by the time Share is tapped it's ready, and the share sheet
// can open straight away (browsers only allow sharing right after a tap).
export const loadPdf = () => import('../../lib/pdfGenerator')

/** Workers, payments and the work records between two dates — what every salary screen needs. */
export function useSalaryRange(from: string, to: string) {
  const workers = useSalaryWorkers()
  const work = useOperatorWork(from, to)
  const attendance = useSalaryAttendance(from, to)
  const payments = useSalaryPayments()
  const weekly = useOperatorWeeklyEarnings()

  useEffect(() => {
    void loadPdf()
  }, [])

  const data = useMemo<SalaryRangeData | null>(
    () =>
      work.data && attendance.data && payments.data && weekly.data
        ? { work: work.data, attendance: attendance.data, payments: payments.data, operatorWeekly: weekly.data }
        : null,
    [work.data, attendance.data, payments.data, weekly.data],
  )

  return {
    workers: workers.data ?? null,
    data,
    isLoading: workers.isLoading || work.isLoading || attendance.isLoading || payments.isLoading || weekly.isLoading,
    error: workers.error ?? work.error ?? attendance.error ?? payments.error ?? weekly.error,
  }
}

/**
 * A rupee amount typed into a field: null when blank, an error when it isn't
 * a non-negative number with at most two decimals.
 */
export function parseMoneyInput(raw: string, label: string): { value: number | null } | { error: string } {
  const text = raw.trim()
  if (text === '') return { value: null }
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return { error: `${label}: enter rupees, up to 2 decimals` }
  return { value: Number(text) }
}

export const inputClass =
  'w-full rounded-lg border border-slate-300 px-3 py-2.5 text-base text-slate-900 outline-none focus:border-teal-500 focus:ring-1 focus:ring-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'

export const labelClass = 'mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300'
