/**
 * Salary & wages — the calculations, kept free of React and Supabase so they
 * can be unit tested (tests/salary.test.ts) and so the screen, the PDF and
 * the summary all work a figure out the same way.
 *
 * What a worker earned is never stored; it is always worked out here from
 * the saved records:
 *   operator   — Σ production lines (kg × rate per kg) + Σ extra daily wages, per Mon–Sun week
 *   daily_wage — Σ daily rate for each day marked Present, per Sun–Sat week (paid Saturday)
 *   employee   — monthly salary, settled in full each month (no carry
 *                forward). In 'attendance' mode less one day's pay
 *                (salary ÷ days in month) for each day Absent and half of
 *                it for each Half Day; in either mode plus one day's pay for
 *                each Over Duty
 *
 * Money is added up in whole paise (integers), never as floating rupees, so
 * a column of amounts always totals to the paisa.
 *
 * No runtime imports: Node runs the unit tests on this file directly.
 */

export type WorkerCategory = 'operator' | 'daily_wage' | 'employee'
export type SalaryMode = 'fixed' | 'attendance'
export type AttendanceStatus = 'present' | 'absent' | 'half_day' | 'paid_leave' | 'weekly_off' | 'holiday'
export type PaymentKind = 'salary' | 'advance'
export type PaymentMethod = 'cash' | 'upi' | 'bank' | 'advance_adjust'
export type PaymentStatus = 'no_work' | 'pending' | 'partial' | 'paid'

export type Period = { start: string; end: string }
export type RateRow = { effective_from: string; rate: number }

export type ProductionLine = {
  id: string
  worker_id: string
  work_date: string
  production_type_id: string
  type_name: string
  quantity_kg: number
  rate_per_kg: number
  /** Stored by the database: round(kg × rate, 2). */
  amount: number
  notes: string | null
}

export type ExtraWage = {
  id: string
  worker_id: string
  work_date: string
  amount: number
  description: string | null
}

export type AttendanceRow = {
  worker_id: string
  att_date: string
  status: AttendanceStatus
  /** Monthly employees: an extra duty that day, paid one more day's pay. */
  over_duty?: boolean
}

export type SalaryPayment = {
  id: string
  worker_id: string
  paid_on: string
  amount: number
  kind: PaymentKind
  method: PaymentMethod
  period_start: string | null
  period_end: string | null
  notes: string | null
  voided_at: string | null
  void_reason: string | null
  created_at: string
}

export const CATEGORY_LABEL: Record<WorkerCategory, string> = {
  operator: 'Operator',
  daily_wage: 'Daily Wage',
  employee: 'Employee',
}

export const ATTENDANCE_LABEL: Record<AttendanceStatus, string> = {
  present: 'Present',
  absent: 'Absent',
  half_day: 'Half Day',
  paid_leave: 'Paid Leave',
  weekly_off: 'Weekly Off',
  holiday: 'Holiday',
}

/** One letter for a calendar cell. */
export const ATTENDANCE_SHORT: Record<AttendanceStatus, string> = {
  present: 'P',
  absent: 'A',
  half_day: '½',
  paid_leave: 'L',
  weekly_off: 'W',
  holiday: 'H',
}

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'Cash',
  upi: 'UPI',
  bank: 'Bank',
  advance_adjust: 'From advance',
}

export const STATUS_LABEL: Record<PaymentStatus, string> = {
  no_work: 'No work',
  pending: 'Pending',
  partial: 'Partially Paid',
  paid: 'Paid',
}

/** Monthly staff are settled once a month, nothing carried over — so "settled", not "pending". */
export const SETTLE_LABEL: Record<PaymentStatus, string> = {
  no_work: 'No salary',
  pending: 'Not settled',
  partial: 'Part settled',
  paid: 'Settled',
}

export const statusLabel = (category: WorkerCategory, status: PaymentStatus) =>
  (category === 'employee' ? SETTLE_LABEL : STATUS_LABEL)[status]

/* ------------------------------------------------------------------ money */

/** Rupees → whole paise. Inputs carry at most 2 decimals (numeric(…,2) columns). */
export function toPaise(rupees: number | string | null | undefined): number {
  return Math.round((Number(rupees) || 0) * 100)
}

export function fromPaise(paise: number): number {
  return paise / 100
}

/** Exact rupee total of a list of amounts. */
export function sumMoney(amounts: (number | string | null | undefined)[]): number {
  return fromPaise(amounts.reduce<number>((total, a) => total + toPaise(a), 0))
}

/** A decimal string as an integer scaled by 10^scale ("2.5", 4 → 25000n). */
function scaled(value: number | string, scale: number): bigint {
  const text = typeof value === 'number' ? value.toFixed(scale) : value.trim()
  if (!/^-?\d*(\.\d*)?$/.test(text) || text === '' || text === '-' || text === '.') return 0n
  const negative = text.startsWith('-')
  const [whole = '0', frac = ''] = text.replace('-', '').split('.')
  const digits = BigInt((whole || '0') + frac.padEnd(scale, '0').slice(0, scale))
  return negative ? -digits : digits
}

/**
 * kg × rate per kg in rupees, exact and rounded half away from zero to the
 * paisa — the same as the database's round(quantity_kg * rate_per_kg, 2), so
 * the amount shown while typing is the amount that gets saved.
 */
export function lineAmount(quantityKg: number | string, ratePerKg: number | string): number {
  const product = scaled(quantityKg, 3) * scaled(ratePerKg, 4) // scale 7
  const divisor = 100000n // scale 7 → scale 2 (paise)
  const negative = product < 0n
  const abs = negative ? -product : product
  let paise = abs / divisor
  if ((abs % divisor) * 2n >= divisor) paise += 1n
  return fromPaise(Number(negative ? -paise : paise))
}

/* ------------------------------------------------------------------ dates */

function parseISO(iso: string): Date {
  return new Date(`${iso}T00:00:00`)
}

function toISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function addDays(iso: string, days: number): string {
  const d = parseISO(iso)
  d.setDate(d.getDate() + days)
  return toISO(d)
}

/** The Monday of the week holding `iso`. */
export function weekStart(iso: string): string {
  const day = parseISO(iso).getDay() // 0 = Sunday
  return addDays(iso, day === 0 ? -6 : 1 - day)
}

/** The Monday–Sunday week holding `iso` — an operator's pay week. */
export function weekPeriod(iso: string): Period {
  const start = weekStart(iso)
  return { start, end: addDays(start, 6) }
}

/** The Sunday–Saturday week holding `iso` — a daily wage worker's pay week, paid on the Saturday. */
export function wageWeekPeriod(iso: string): Period {
  const start = addDays(iso, -parseISO(iso).getDay())
  return { start, end: addDays(start, 6) }
}

/** The pay week holding `iso` for a weekly-paid worker. */
export function payWeekFor(category: 'operator' | 'daily_wage', iso: string): Period {
  return category === 'daily_wage' ? wageWeekPeriod(iso) : weekPeriod(iso)
}

/** "2026-12" for any date in December 2026. */
export function monthKey(iso: string): string {
  return iso.slice(0, 7)
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

export function monthPeriod(month: string): Period {
  return { start: `${month}-01`, end: `${month}-${String(daysInMonth(month)).padStart(2, '0')}` }
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + by, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function shiftWeek(period: Period, by: number): Period {
  const start = addDays(period.start, by * 7)
  return { start, end: addDays(start, 6) }
}

/** Every date of a period, in order. */
export function periodDates(period: Period): string[] {
  const dates: string[] = []
  for (let d = period.start; d <= period.end; d = addDays(d, 1)) dates.push(d)
  return dates
}

/**
 * The weeks counted in a month: those whose Monday falls in it. Each week
 * belongs to exactly one month this way, so monthly totals of weekly pay
 * never count a week twice.
 */
export function weeksStartingInMonth(month: string): Period[] {
  const { start, end } = monthPeriod(month)
  let monday = weekStart(start)
  if (monday < start) monday = addDays(monday, 7)
  const weeks: Period[] = []
  for (; monday <= end; monday = addDays(monday, 7)) weeks.push({ start: monday, end: addDays(monday, 6) })
  return weeks
}

/**
 * Daily wage weeks counted in a month: those whose Saturday — pay day —
 * falls in it. Each week belongs to exactly one month, the one its wages
 * were paid in.
 */
export function wageWeeksPaidInMonth(month: string): Period[] {
  const { start, end } = monthPeriod(month)
  let saturday = addDays(start, (6 - parseISO(start).getDay() + 7) % 7)
  const weeks: Period[] = []
  for (; saturday <= end; saturday = addDays(saturday, 7)) weeks.push({ start: addDays(saturday, -6), end: saturday })
  return weeks
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export function weekdayShort(iso: string): string {
  return WEEKDAYS[parseISO(iso).getDay()]
}

export const inPeriod = (date: string, period: Period) => date >= period.start && date <= period.end
export const samePeriod = (a: Period, b: Period) => a.start === b.start && a.end === b.end

/** The pay period holding a date: the month for employees, else the worker's pay week. */
export function payPeriodFor(category: WorkerCategory, iso: string): Period {
  return category === 'employee' ? monthPeriod(monthKey(iso)) : payWeekFor(category, iso)
}

/* ------------------------------------------------------------------ rates */

/**
 * The rate in force on a date: the latest change on or before it. A date
 * before the first rate uses the first rate — the worker was added after
 * work had already begun.
 */
export function rateOn(rates: RateRow[], date: string): number | null {
  if (rates.length === 0) return null
  const sorted = [...rates].sort((a, b) => a.effective_from.localeCompare(b.effective_from))
  let rate = sorted[0].rate
  for (const r of sorted) {
    if (r.effective_from <= date) rate = r.rate
    else break
  }
  return Number(rate)
}

/* ------------------------------------------------------------ calculations */

export type OperatorPeriod = {
  lines: ProductionLine[]
  extras: ExtraWage[]
  productionKg: number
  productionAmount: number
  extraAmount: number
  payable: number
  /** Kg and amount per production type, in first-seen order. */
  byType: { name: string; kg: number; amount: number }[]
  /** Dates that have any work, with that day's total. */
  days: { date: string; lines: ProductionLine[]; extras: ExtraWage[]; total: number }[]
}

export function operatorPeriod(lines: ProductionLine[], extras: ExtraWage[], period: Period): OperatorPeriod {
  const byDateThenTime = <T extends { work_date: string }>(a: T, b: T) => a.work_date.localeCompare(b.work_date)
  const ls = lines.filter((l) => inPeriod(l.work_date, period)).sort(byDateThenTime)
  const xs = extras.filter((x) => inPeriod(x.work_date, period)).sort(byDateThenTime)

  const types = new Map<string, { name: string; kgMilli: number; paise: number }>()
  for (const l of ls) {
    const t = types.get(l.production_type_id) ?? { name: l.type_name, kgMilli: 0, paise: 0 }
    t.kgMilli += Math.round(l.quantity_kg * 1000)
    t.paise += toPaise(l.amount)
    types.set(l.production_type_id, t)
  }

  const dates = [...new Set([...ls.map((l) => l.work_date), ...xs.map((x) => x.work_date)])].sort()
  const days = dates.map((date) => {
    const dl = ls.filter((l) => l.work_date === date)
    const dx = xs.filter((x) => x.work_date === date)
    return { date, lines: dl, extras: dx, total: sumMoney([...dl.map((l) => l.amount), ...dx.map((x) => x.amount)]) }
  })

  const productionAmount = sumMoney(ls.map((l) => l.amount))
  const extraAmount = sumMoney(xs.map((x) => x.amount))
  return {
    lines: ls,
    extras: xs,
    productionKg: ls.reduce((kg, l) => kg + Math.round(l.quantity_kg * 1000), 0) / 1000,
    productionAmount,
    extraAmount,
    payable: fromPaise(toPaise(productionAmount) + toPaise(extraAmount)),
    byType: [...types.values()].map((t) => ({ name: t.name, kg: t.kgMilli / 1000, amount: fromPaise(t.paise) })),
    days,
  }
}

export type DailyWagePeriod = {
  days: { date: string; status: AttendanceStatus | null; rate: number; wage: number }[]
  present: number
  absent: number
  unmarked: number
  payable: number
}

export function dailyWagePeriod(attendance: AttendanceRow[], rates: RateRow[], period: Period): DailyWagePeriod {
  const marks = new Map(attendance.map((a) => [a.att_date, a.status]))
  let paise = 0
  let present = 0
  let absent = 0
  let unmarked = 0
  const days = periodDates(period).map((date) => {
    const status = marks.get(date) ?? null
    const rate = rateOn(rates, date) ?? 0
    const wage = status === 'present' ? rate : 0
    if (status === 'present') present++
    else if (status === 'absent') absent++
    else unmarked++
    paise += toPaise(wage)
    return { date, status, rate, wage }
  })
  return { days, present, absent, unmarked, payable: fromPaise(paise) }
}

export type EmployeeMonth = {
  days: { date: string; status: AttendanceStatus | null; overDuty: boolean }[]
  counts: Record<AttendanceStatus, number>
  unmarked: number
  /** Days with an over duty. */
  overDuty: number
  daysInMonth: number
  monthlySalary: number
  /** One day's pay: monthly salary ÷ days in the month. */
  perDay: number
  /** Cut for days absent — zero in 'fixed' mode. */
  absentDeduction: number
  /** Cut for half days (half a day's pay each) — zero in 'fixed' mode. */
  halfDayDeduction: number
  /** One day's pay per over duty, in either mode. */
  overDutyPay: number
  payable: number
  mode: SalaryMode
}

export function employeeMonth(
  attendance: AttendanceRow[],
  rates: RateRow[],
  month: string,
  mode: SalaryMode,
): EmployeeMonth {
  const period = monthPeriod(month)
  const marks = new Map(attendance.map((a) => [a.att_date, a]))
  const counts: Record<AttendanceStatus, number> = {
    present: 0,
    absent: 0,
    half_day: 0,
    paid_leave: 0,
    weekly_off: 0,
    holiday: 0,
  }
  let unmarked = 0
  let overDuty = 0
  const days = periodDates(period).map((date) => {
    const mark = marks.get(date)
    const status = mark?.status ?? null
    const od = Boolean(mark?.over_duty)
    if (status) counts[status]++
    else unmarked++
    if (od) overDuty++
    return { date, status, overDuty: od }
  })

  const total = days.length
  const salaryPaise = toPaise(rateOn(rates, period.start) ?? 0)
  // Each line is rounded to the paisa on its own, so the lines shown always add up.
  const cuts = mode === 'attendance'
  const absentPaise = cuts ? Math.round((salaryPaise * counts.absent) / total) : 0
  const halfPaise = cuts ? Math.round((salaryPaise * counts.half_day) / (2 * total)) : 0
  const overDutyPaise = Math.round((salaryPaise * overDuty) / total)
  return {
    days,
    counts,
    unmarked,
    overDuty,
    daysInMonth: total,
    monthlySalary: fromPaise(salaryPaise),
    perDay: fromPaise(Math.round(salaryPaise / total)),
    absentDeduction: fromPaise(absentPaise),
    halfDayDeduction: fromPaise(halfPaise),
    overDutyPay: fromPaise(overDutyPaise),
    payable: fromPaise(Math.max(0, salaryPaise - absentPaise - halfPaise + overDutyPaise)),
    mode,
  }
}

/**
 * Settling a month: the advance still with the employee comes off first (as
 * much as the salary covers), the rest is handed over.
 */
export function settlementSplit(toSettle: number, advanceLeft: number): { fromAdvance: number; cash: number } {
  const due = Math.max(0, toPaise(toSettle))
  const adv = Math.min(Math.max(0, toPaise(advanceLeft)), due)
  return { fromAdvance: fromPaise(adv), cash: fromPaise(due - adv) }
}

/* --------------------------------------------------------------- payments */

export const isLive = (p: SalaryPayment) => p.voided_at === null

/** Live payments made toward exactly this pay period. */
export function paymentsForPeriod(payments: SalaryPayment[], workerId: string, period: Period): SalaryPayment[] {
  return payments.filter(
    (p) =>
      isLive(p) &&
      p.worker_id === workerId &&
      p.kind === 'salary' &&
      p.period_start === period.start &&
      p.period_end === period.end,
  )
}

export type PeriodPayment = {
  payable: number
  /** Everything settled toward the period, cash and from-advance. */
  paid: number
  /** Of `paid`, the part settled from an advance. */
  fromAdvance: number
  pending: number
  /** Paid beyond what was earned (e.g. attendance corrected after paying). */
  overpaid: number
  status: PaymentStatus
}

export function periodPayment(payable: number, payments: SalaryPayment[]): PeriodPayment {
  const payablePaise = toPaise(payable)
  const paidPaise = payments.reduce((t, p) => t + toPaise(p.amount), 0)
  const advancePaise = payments.filter((p) => p.method === 'advance_adjust').reduce((t, p) => t + toPaise(p.amount), 0)
  const status: PaymentStatus =
    payablePaise <= 0 && paidPaise <= 0
      ? 'no_work'
      : paidPaise <= 0
        ? 'pending'
        : paidPaise < payablePaise
          ? 'partial'
          : 'paid'
  return {
    payable: fromPaise(payablePaise),
    paid: fromPaise(paidPaise),
    fromAdvance: fromPaise(advancePaise),
    pending: fromPaise(Math.max(0, payablePaise - paidPaise)),
    overpaid: fromPaise(Math.max(0, paidPaise - payablePaise)),
    status,
  }
}

/** Advance given and not yet settled against a salary. Mirrors salary_advance_outstanding(). */
export function advanceOutstanding(payments: SalaryPayment[], workerId: string): number {
  let paise = 0
  for (const p of payments) {
    if (!isLive(p) || p.worker_id !== workerId) continue
    if (p.kind === 'advance') paise += toPaise(p.amount)
    if (p.method === 'advance_adjust') paise -= toPaise(p.amount)
  }
  return fromPaise(paise)
}

/** Cash that actually went out in a date range (salary and advances; not adjustments). */
export function cashPaidInRange(payments: SalaryPayment[], period: Period, workerIds?: Set<string>): number {
  return sumMoney(
    payments
      .filter(
        (p) =>
          isLive(p) &&
          p.method !== 'advance_adjust' &&
          inPeriod(p.paid_on, period) &&
          (!workerIds || workerIds.has(p.worker_id)),
      )
      .map((p) => p.amount),
  )
}

/* -------------------------------------------------- operator running account */

/*
 * Operators are paid on a running account rather than week by week. Earn
 * ₹50,000 this week, get ₹40,000 now, and the ₹10,000 left is brought
 * forward into next week, where it can be paid along with that week's pay.
 * Paying more than is due — or giving an advance — takes the balance below
 * zero: money he has received ahead, taken off what he earns next.
 *
 *   brought forward + earned this week − paid this week = carried forward
 *
 * A payment counts in the week it was paid for (its period); an advance,
 * which has no period, counts in the week of the day it was given. Only
 * cash/UPI/bank counts — an "adjust from advance" row moves no money.
 */

export type WeeklyEarning = { worker_id: string; week_start: string; amount: number }

/** The Mon–Sun week a payment counts in, on an operator's running account. */
export function operatorPaymentWeek(p: SalaryPayment): Period {
  return p.kind === 'salary' && p.period_start && p.period_end
    ? { start: p.period_start, end: p.period_end }
    : weekPeriod(p.paid_on)
}

export type OperatorAccount = {
  /** Owed from earlier weeks (negative: advance he already holds). */
  broughtForward: number
  earned: number
  /** broughtForward + earned. */
  due: number
  /** Cash/UPI/bank paid in this week, salary and advances. */
  paid: number
  /** due − paid: owed into next week (negative: advance with him). */
  carriedForward: number
  /** The payments counted in this week. */
  payments: SalaryPayment[]
}

/**
 * One operator's account for one week. `earnings` are their weekly totals
 * (any weeks — earlier ones make up what's brought forward); `thisWeekEarned`
 * is the week's own total worked out from its lines, so the account agrees
 * exactly with the day-by-day list shown beside it.
 */
export function operatorAccount(
  workerId: string,
  week: Period,
  thisWeekEarned: number,
  earnings: WeeklyEarning[],
  payments: SalaryPayment[],
): OperatorAccount {
  const counted = payments.filter((p) => isLive(p) && p.worker_id === workerId && p.method !== 'advance_adjust')
  let earlierEarned = 0
  for (const e of earnings) {
    if (e.worker_id === workerId && e.week_start < week.start) earlierEarned += toPaise(e.amount)
  }
  let earlierPaid = 0
  let paidNow = 0
  const inWeek: SalaryPayment[] = []
  for (const p of counted) {
    const w = operatorPaymentWeek(p)
    if (w.start < week.start) earlierPaid += toPaise(p.amount)
    else if (w.start === week.start) {
      paidNow += toPaise(p.amount)
      inWeek.push(p)
    }
  }
  const bf = earlierEarned - earlierPaid
  const due = bf + toPaise(thisWeekEarned)
  return {
    broughtForward: fromPaise(bf),
    earned: thisWeekEarned,
    due: fromPaise(due),
    paid: fromPaise(paidNow),
    carriedForward: fromPaise(due - paidNow),
    payments: inWeek,
  }
}

/** The account's figures in the same shape as any other period, for lists and totals. */
export function operatorPeriodPayment(a: OperatorAccount): PeriodPayment {
  const earned = toPaise(a.earned)
  const paid = toPaise(a.paid)
  const cf = toPaise(a.carriedForward)
  const bf = toPaise(a.broughtForward)
  const status: PaymentStatus =
    earned <= 0 && paid <= 0 && bf === 0
      ? 'no_work'
      : cf <= 0
        ? 'paid'
        : paid > 0
          ? 'partial'
          : 'pending'
  return {
    payable: a.earned,
    paid: a.paid,
    fromAdvance: 0,
    pending: fromPaise(Math.max(0, cf)),
    overpaid: fromPaise(Math.max(0, -cf)),
    status,
  }
}
