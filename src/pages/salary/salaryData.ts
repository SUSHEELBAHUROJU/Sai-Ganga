import {
  ATTENDANCE_LABEL,
  METHOD_LABEL,
  settlementSplit,
  statusLabel,
  dailyWagePeriod,
  employeeMonth,
  monthKey,
  operatorPeriod,
  paymentsForPeriod,
  periodPayment,
  advanceOutstanding,
  inPeriod,
  periodDates,
  weekPeriod,
  operatorAccount,
  operatorPeriodPayment,
  sumMoney,
  type AttendanceRow,
  type DailyWagePeriod,
  type EmployeeMonth,
  type OperatorAccount,
  type OperatorPeriod,
  type Period,
  type PaymentStatus,
  type PeriodPayment,
  type SalaryPayment,
  type WeeklyEarning,
  type WorkerCategory,
} from '../../lib/salary'
import type { OperatorWork, SalaryWorker } from '../../hooks/useSalary'
import { todayISODate } from '../../lib/date'
import type {
  DailyWageRegisterReport,
  SalaryConsolidatedReport,
  SalaryReportPayment,
  SalaryReportPeriod,
  SalaryWorkerReport,
} from '../../lib/pdfGenerator'

/** "4,070.5 kg" — grouped the Indian way, like rupees. */
export const kgText = (kg: number) => `${kg.toLocaleString('en-IN', { maximumFractionDigits: 3 })} kg`

/* ------------------------------------------------------------------ labels */

const shortDate = (iso: string, withYear = false) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {}),
  })

/** A day as "Mon 30". */
export const dayShort = (iso: string) =>
  `${new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' })} ${Number(iso.slice(8))}`

/** "30 Nov – 6 Dec 2026". */
export function weekLabel(period: Period): string {
  return `${shortDate(period.start)} – ${shortDate(period.end, true)}`
}

/** "December 2026". */
export function monthLabel(month: string): string {
  return new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
}

/** "Sun 29 Nov – Sat 5 Dec" — a daily wage week, its days spelt out so pay day is plain. */
export function wageWeekLabel(period: Period, withYear = false): string {
  return `Sun ${shortDate(period.start)} – Sat ${shortDate(period.end, withYear)}`
}

/** The label for a worker's pay period — a week, or a month for employees. */
export function payPeriodLabel(category: WorkerCategory, period: Period): string {
  if (category === 'employee') return monthLabel(monthKey(period.start))
  return category === 'daily_wage' ? `Week ${wageWeekLabel(period, true)}` : `Week ${weekLabel(period)}`
}

export function paymentForLabel(category: WorkerCategory, p: SalaryPayment): string {
  if (p.kind === 'advance') return 'Advance'
  return payPeriodLabel(category, { start: p.period_start!, end: p.period_end! })
}

/* ------------------------------------------------------------------ figures */

export type WorkerPeriod = {
  worker: SalaryWorker
  period: Period
  operator: OperatorPeriod | null
  daily: DailyWagePeriod | null
  employee: EmployeeMonth | null
  payment: PeriodPayment
  /** Operators only: the running account for the week. */
  account: OperatorAccount | null
  /** Live payments toward this period (for operators: counted in this week). */
  payments: SalaryPayment[]
  /** "1,250 kg" / "5 days" / "1 absent". */
  workText: string
}

export type SalaryRangeData = {
  work: OperatorWork
  attendance: AttendanceRow[]
  payments: SalaryPayment[]
  /** Operators' earnings per week, all time — for what's brought forward. */
  operatorWeekly: WeeklyEarning[]
}

/** What one worker earned in one pay period, and what has been paid toward it. */
export function summarizeWorkerPeriod(worker: SalaryWorker, period: Period, data: SalaryRangeData): WorkerPeriod {
  const payments = paymentsForPeriod(data.payments, worker.id, period)
  if (worker.category === 'operator') {
    const op = operatorPeriod(
      data.work.lines.filter((l) => l.worker_id === worker.id),
      data.work.extras.filter((x) => x.worker_id === worker.id),
      period,
    )
    const extra = op.extraAmount > 0 ? ' + extra' : ''
    const account = operatorAccount(worker.id, period, op.payable, data.operatorWeekly, data.payments)
    return {
      worker,
      period,
      operator: op,
      daily: null,
      employee: null,
      payment: operatorPeriodPayment(account),
      account,
      payments: account.payments,
      workText: op.lines.length || op.extras.length ? `${kgText(op.productionKg)}${extra}` : 'No work',
    }
  }
  const attendance = data.attendance.filter((a) => a.worker_id === worker.id)
  if (worker.category === 'daily_wage') {
    const dw = dailyWagePeriod(attendance, worker.rates, period)
    return {
      worker,
      period,
      operator: null,
      daily: dw,
      employee: null,
      account: null,
      payment: periodPayment(dw.payable, payments),
      payments,
      workText: `${dw.present} ${dw.present === 1 ? 'day' : 'days'}`,
    }
  }
  const emp = employeeMonth(attendance, worker.rates, monthKey(period.start), worker.salary_mode)
  return {
    worker,
    period,
    operator: null,
    daily: null,
    employee: emp,
    account: null,
    payment: periodPayment(emp.payable, payments),
    payments,
    workText: employeeWorkText(emp),
  }
}

/** "2 absent · 1 half day · 2 over duty" — what changed the month's salary. */
export function employeeWorkText(emp: EmployeeMonth): string {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  const parts: string[] = []
  if (emp.mode === 'fixed') parts.push('Fixed')
  else {
    parts.push(`${emp.counts.absent} absent`)
    if (emp.counts.half_day) parts.push(plural(emp.counts.half_day, 'half day', 'half days'))
  }
  if (emp.overDuty) parts.push(`${emp.overDuty} over duty`)
  if (emp.mode === 'attendance' && emp.unmarked) parts.push(`${emp.unmarked} unmarked`)
  return parts.join(' · ')
}

/**
 * Who belongs in a list for these periods: everyone active, plus anyone
 * removed since who still has work or payments in them — removing a worker
 * must not make their unpaid week disappear.
 */
export function workersForPeriods(
  workers: SalaryWorker[],
  category: WorkerCategory,
  periods: Period[],
  data: SalaryRangeData,
): SalaryWorker[] {
  return workers.filter((w) => {
    if (w.category !== category) return false
    if (w.is_active) return true
    return periods.some((p) => {
      const s = summarizeWorkerPeriod(w, p, data)
      return s.payment.payable > 0 || s.payment.paid > 0 || s.payment.pending > 0 || s.payment.overpaid > 0
    })
  })
}

/** A worker's figures added up over several periods (e.g. the weeks of a month). */
export function combinePeriods(rows: WorkerPeriod[]) {
  // An operator's balance carries from week to week, so what's pending over
  // several weeks is the last week's balance, not the weeks added together.
  const last = rows[rows.length - 1]
  const running = last?.account != null
  return {
    payable: sumMoney(rows.map((r) => r.payment.payable)),
    paid: sumMoney(rows.map((r) => r.payment.paid)),
    fromAdvance: sumMoney(rows.map((r) => r.payment.fromAdvance)),
    pending: running ? last.payment.pending : sumMoney(rows.map((r) => r.payment.pending)),
    overpaid: running ? last.payment.overpaid : sumMoney(rows.map((r) => r.payment.overpaid)),
  }
}

/**
 * Money a worker holds ahead of what he has earned. For an operator it's
 * his running balance this week when it's below zero; for everyone else,
 * advances given and not yet adjusted against a salary.
 */
export function workerAdvance(worker: SalaryWorker, data: SalaryRangeData): number {
  if (worker.category !== 'operator') return advanceOutstanding(data.payments, worker.id)
  const week = weekPeriod(todayISODate())
  const earned = sumMoney(
    data.operatorWeekly.filter((e) => e.worker_id === worker.id && e.week_start === week.start).map((e) => e.amount),
  )
  const account = operatorAccount(worker.id, week, earned, data.operatorWeekly, data.payments)
  return Math.max(0, -account.carriedForward)
}

/* ------------------------------------------------------------------- PDFs */

function reportPayments(worker: SalaryWorker, periods: Period[], all: SalaryPayment[]): SalaryReportPayment[] {
  const range = { start: periods[0].start, end: periods[periods.length - 1].end }
  return all
    .filter(
      (p) =>
        p.worker_id === worker.id &&
        (p.kind === 'salary'
          ? periods.some((per) => per.start === p.period_start && per.end === p.period_end)
          : inPeriod(p.paid_on, range)),
    )
    .sort((a, b) => a.paid_on.localeCompare(b.paid_on) || a.created_at.localeCompare(b.created_at))
    .map((p) => ({
      date: p.paid_on,
      forLabel: paymentForLabel(worker.category, p),
      method: METHOD_LABEL[p.method],
      note: p.voided_at ? `Voided: ${p.void_reason ?? ''}` : (p.notes ?? ''),
      amount: p.amount,
      voided: p.voided_at !== null,
      // On an operator's running account an advance is paid money like any
      // other, and a from-advance adjustment moves none.
      notInTotal: worker.category === 'operator' ? p.method === 'advance_adjust' : p.kind === 'advance',
    }))
}

/** One worker's PDF data for one or more consecutive pay periods. */
export function buildWorkerReport(
  worker: SalaryWorker,
  periods: Period[],
  data: SalaryRangeData,
  periodLabel: string,
): SalaryWorkerReport {
  const rows = periods.map((p) => summarizeWorkerPeriod(worker, p, data))
  const totals = combinePeriods(rows)
  const range = { start: periods[0].start, end: periods[periods.length - 1].end }
  const common = {
    name: worker.name,
    periodLabel,
    ...totals,
    // An operator's advance is inside his running balance (shown as carried forward).
    advanceOutstanding: worker.category === 'operator' ? 0 : advanceOutstanding(data.payments, worker.id),
    payments: reportPayments(worker, periods, data.payments),
    periods: rows.map(
      (r): SalaryReportPeriod => ({
        label: payPeriodLabel(worker.category, r.period),
        work: r.workText,
        payable: r.payment.payable,
        paid: r.payment.paid,
        pending: r.payment.pending,
        status: statusLabel(worker.category, r.payment.status),
      }),
    ),
  }

  if (worker.category === 'operator') {
    const op = operatorPeriod(
      data.work.lines.filter((l) => l.worker_id === worker.id),
      data.work.extras.filter((x) => x.worker_id === worker.id),
      range,
    )
    const lines = [
      ...op.lines.map((l) => ({
        date: l.work_date,
        produced: l.notes ? `${l.type_name} (${l.notes})` : l.type_name,
        kg: l.quantity_kg,
        rate: l.rate_per_kg,
        amount: l.amount,
      })),
      ...op.extras.map((x) => ({
        date: x.work_date,
        produced: `Extra wage${x.description ? ` - ${x.description}` : ''}`,
        kg: null,
        rate: null,
        amount: x.amount,
      })),
    ].sort((a, b) => a.date.localeCompare(b.date))
    return {
      kind: 'operator',
      ...common,
      lines,
      byType: op.byType,
      productionKg: op.productionKg,
      productionAmount: op.productionAmount,
      extraAmount: op.extraAmount,
      broughtForward: rows[0].account?.broughtForward ?? 0,
      carriedForward: rows[rows.length - 1].account?.carriedForward ?? 0,
    }
  }

  const attendance = data.attendance.filter((a) => a.worker_id === worker.id)
  if (worker.category === 'daily_wage') {
    const dw = dailyWagePeriod(attendance, worker.rates, range)
    return {
      kind: 'daily_wage',
      ...common,
      days: dw.days.map((d) => ({
        date: d.date,
        status: d.status ? ATTENDANCE_LABEL[d.status] : 'Not marked',
        rate: d.rate,
        wage: d.wage,
      })),
      present: dw.present,
      absent: dw.absent,
      unmarked: dw.unmarked,
    }
  }

  const emp = employeeMonth(attendance, worker.rates, monthKey(range.start), worker.salary_mode)
  return {
    kind: 'employee',
    ...common,
    days: emp.days.map((d) => ({
      date: d.date,
      status: d.status ? ATTENDANCE_LABEL[d.status] : 'Not marked',
      overDuty: d.overDuty,
    })),
    counts: [
      ...(Object.keys(ATTENDANCE_LABEL) as (keyof typeof ATTENDANCE_LABEL)[]).map((s) => ({
        label: ATTENDANCE_LABEL[s],
        days: emp.counts[s],
      })),
      { label: 'Not marked', days: emp.unmarked },
      { label: 'Over duty (extra)', days: emp.overDuty },
    ],
    mode: emp.mode,
    monthlySalary: emp.monthlySalary,
    daysInMonth: emp.daysInMonth,
    perDay: emp.perDay,
    absentDays: emp.counts.absent,
    absentDeduction: emp.absentDeduction,
    halfDays: emp.counts.half_day,
    halfDayDeduction: emp.halfDayDeduction,
    overDutyDays: emp.overDuty,
    overDutyPay: emp.overDutyPay,
    // Not settled yet: what will come off the advance when it is.
    advanceToDeduct: settlementSplit(totals.pending, common.advanceOutstanding).fromAdvance,
  }
}

export type ConsolidatedGroup = { category: WorkerCategory; periods: Period[] }

export const SECTION_TITLE: Record<WorkerCategory, string> = {
  operator: 'Operators',
  daily_wage: 'Daily Wages',
  employee: 'Employees',
}

export type GroupRow = {
  worker: SalaryWorker
  work: string
  payable: number
  paid: number
  pending: number
  /** Of `paid`, the part taken from an advance. */
  fromAdvance: number
  /** Operators only: money with him ahead of what he earned (an advance). */
  overpaid: number
  status: PaymentStatus
}

/** Each worker of one kind over their pay periods (a week, the weeks of a month, or a month), added up. */
export function summarizeGroup(workers: SalaryWorker[], group: ConsolidatedGroup, data: SalaryRangeData): GroupRow[] {
  if (group.periods.length === 0) return []
  return workersForPeriods(workers, group.category, group.periods, data).map((w) => {
    const per = group.periods.map((p) => summarizeWorkerPeriod(w, p, data))
    const t = combinePeriods(per)
    const status: PaymentStatus = per.every((r) => r.payment.status === 'no_work')
      ? 'no_work'
      : t.pending <= 0
        ? 'paid'
        : t.paid > 0
          ? 'partial'
          : 'pending'
    const work =
      group.category === 'operator'
        ? kgText(per.reduce((kg, r) => kg + (r.operator?.productionKg ?? 0), 0))
        : group.category === 'daily_wage'
          ? ((n) => `${n} ${n === 1 ? 'day' : 'days'}`)(per.reduce((d, r) => d + (r.daily?.present ?? 0), 0))
          : per[0].workText
    return {
      worker: w,
      work,
      payable: t.payable,
      paid: t.paid,
      pending: t.pending,
      fromAdvance: t.fromAdvance,
      overpaid: group.category === 'operator' ? t.overpaid : 0,
      status,
    }
  })
}

/** Every worker of the chosen kinds over their periods: summary tables plus each one's detail. */
export function buildConsolidatedReport(
  workers: SalaryWorker[],
  groups: ConsolidatedGroup[],
  data: SalaryRangeData,
  periodLabel: string,
  cashPaidOut: number,
): SalaryConsolidatedReport {
  const sections: SalaryConsolidatedReport['sections'] = []
  const details: SalaryWorkerReport[] = []
  for (const g of groups) {
    if (g.periods.length === 0) continue
    const rows = summarizeGroup(workers, g, data)
    sections.push({
      title: SECTION_TITLE[g.category],
      // Monthly staff are settled each month: their table shows settled, not pending.
      settled: g.category === 'employee',
      rows: rows.map((r) => ({
        name: r.worker.name,
        work: r.work,
        payable: r.payable,
        paid: r.paid,
        fromAdvance: r.fromAdvance,
        pending: r.pending,
        status: statusLabel(g.category, r.status),
      })),
    })
    for (const r of rows) {
      const label = g.category === 'employee' ? monthLabel(monthKey(g.periods[0].start)) : periodLabel
      details.push(buildWorkerReport(r.worker, g.periods, data, label))
    }
  }
  return {
    periodLabel,
    sections,
    cashPaidOut,
    advanceOutstanding: sumMoney(
      workers.filter((w) => groups.some((g) => g.category === w.category)).map((w) => workerAdvance(w, data)),
    ),
    workers: details,
  }
}

/** The week's register for every daily wage worker: marks, wage, paid — for the signature sheet. */
export function buildDailyWageRegister(
  workers: SalaryWorker[],
  week: Period,
  data: SalaryRangeData,
  periodLabel: string,
): DailyWageRegisterReport {
  const people = workersForPeriods(workers, 'daily_wage', [week], data)
  return {
    periodLabel,
    days: periodDates(week),
    rows: people.map((w) => {
      const s = summarizeWorkerPeriod(w, week, data)
      const dw = s.daily!
      const rates = [...new Set(dw.days.map((d) => d.rate))]
      return {
        name: w.name,
        marks: dw.days.map((d) => (d.status === 'present' ? 'P' : d.status === 'absent' ? 'A' : '')),
        present: dw.present,
        rateText: rates.map((r) => r.toLocaleString('en-IN', { maximumFractionDigits: 2 })).join('/'),
        // Paid in cash on the Saturday: what was recorded, else the week's wage.
        received: s.payment.paid > 0 ? s.payment.paid : s.payment.payable,
      }
    }),
  }
}
