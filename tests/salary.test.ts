// Unit tests for the salary calculations (src/lib/salary.ts).
// Run with: npm test   (Node's built-in test runner; Node strips the types)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  advanceOutstanding,
  operatorAccount,
  operatorPeriodPayment,
  cashPaidInRange,
  dailyWagePeriod,
  employeeMonth,
  lineAmount,
  monthPeriod,
  operatorPeriod,
  paymentsForPeriod,
  payPeriodFor,
  periodPayment,
  rateOn,
  settlementSplit,
  shiftMonth,
  shiftWeek,
  sumMoney,
  wageWeekPeriod,
  wageWeeksPaidInMonth,
  weekPeriod,
  weeksStartingInMonth,
  weekdayShort,
  type AttendanceRow,
  type ExtraWage,
  type ProductionLine,
  type SalaryPayment,
} from '../src/lib/salary.ts'

const W = 'worker-1'

function line(work_date: string, kg: number, rate: number, type = 'pipes', type_name = 'Normal Pipes'): ProductionLine {
  return {
    id: `${work_date}-${kg}`,
    worker_id: W,
    work_date,
    production_type_id: type,
    type_name,
    quantity_kg: kg,
    rate_per_kg: rate,
    amount: lineAmount(kg, rate),
    notes: null,
  }
}

function payment(p: Partial<SalaryPayment>): SalaryPayment {
  return {
    id: Math.random().toString(36),
    worker_id: W,
    paid_on: '2026-11-09',
    amount: 0,
    kind: 'salary',
    method: 'cash',
    period_start: '2026-11-02',
    period_end: '2026-11-08',
    notes: null,
    voided_at: null,
    void_reason: null,
    created_at: '2026-11-09T10:00:00Z',
    ...p,
  }
}

test('lineAmount: 1,000 kg × ₹2.50 = ₹2,500', () => {
  assert.equal(lineAmount(1000, 2.5), 2500)
  assert.equal(lineAmount('1000', '2.50'), 2500)
})

test('lineAmount is exact and rounds half away from zero like Postgres round(x, 2)', () => {
  assert.equal(lineAmount('333.333', '2.4567'), 818.9) // 818.8991811
  assert.equal(lineAmount('0.105', '1'), 0.11) // exactly half a paisa → up
  assert.equal(lineAmount(0.1, 0.2), 0.02) // float 0.1×0.2 = 0.020000000000000004
  assert.equal(lineAmount('1.005', '1'), 1.01) // 1.005 is not exact in floating point
  assert.equal(lineAmount('', '2'), 0)
})

test('sumMoney adds in paise, so totals are exact', () => {
  assert.equal(sumMoney([0.1, 0.2]), 0.3)
  assert.equal(sumMoney(['1250.55', 749.45, null]), 2000)
})

test('operator weeks run Monday to Sunday', () => {
  assert.deepEqual(weekPeriod('2026-12-06'), { start: '2026-11-30', end: '2026-12-06' }) // a Sunday
  assert.deepEqual(weekPeriod('2026-11-30'), { start: '2026-11-30', end: '2026-12-06' }) // a Monday
  assert.deepEqual(shiftWeek({ start: '2026-11-30', end: '2026-12-06' }, -1), { start: '2026-11-23', end: '2026-11-29' })
  assert.equal(weekdayShort('2026-11-30'), 'Mon')
})

test('months: bounds, leap years, shifting', () => {
  assert.deepEqual(monthPeriod('2026-02'), { start: '2026-02-01', end: '2026-02-28' })
  assert.deepEqual(monthPeriod('2028-02'), { start: '2028-02-01', end: '2028-02-29' })
  assert.equal(shiftMonth('2026-01', -1), '2025-12')
  assert.equal(shiftMonth('2026-12', 1), '2027-01')
  assert.deepEqual(payPeriodFor('employee', '2026-12-15'), { start: '2026-12-01', end: '2026-12-31' })
  assert.deepEqual(payPeriodFor('operator', '2026-12-15'), { start: '2026-12-14', end: '2026-12-20' })
  assert.deepEqual(payPeriodFor('daily_wage', '2026-12-15'), { start: '2026-12-13', end: '2026-12-19' })
})

test('daily wage weeks run Sunday to Saturday (paid Saturday)', () => {
  const week = { start: '2026-11-29', end: '2026-12-05' }
  assert.deepEqual(wageWeekPeriod('2026-11-29'), week) // the Sunday
  assert.deepEqual(wageWeekPeriod('2026-12-02'), week) // midweek
  assert.deepEqual(wageWeekPeriod('2026-12-05'), week) // the Saturday, pay day
  assert.deepEqual(wageWeekPeriod('2026-12-06'), { start: '2026-12-06', end: '2026-12-12' }) // next Sunday starts a new week
  assert.equal(weekdayShort(week.start), 'Sun')
  assert.equal(weekdayShort(week.end), 'Sat')
})

test('each daily wage week belongs to the month its Saturday (pay day) is in', () => {
  const dec = wageWeeksPaidInMonth('2026-12').map((w) => w.end)
  assert.deepEqual(dec, ['2026-12-05', '2026-12-12', '2026-12-19', '2026-12-26'])
  assert.deepEqual(wageWeeksPaidInMonth('2026-12')[0], { start: '2026-11-29', end: '2026-12-05' }) // starts in Nov, paid in Dec
  const jan = wageWeeksPaidInMonth('2027-01').map((w) => w.end)
  assert.deepEqual(jan, ['2027-01-02', '2027-01-09', '2027-01-16', '2027-01-23', '2027-01-30'])
  const oct = wageWeeksPaidInMonth('2026-10').map((w) => w.end) // 1 Oct 2026 is a Thursday
  assert.equal(oct[0], '2026-10-03')
})

test('each operator week belongs to the month its Monday is in', () => {
  const dec = weeksStartingInMonth('2026-12').map((w) => w.start)
  assert.deepEqual(dec, ['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'])
  const nov = weeksStartingInMonth('2026-11').map((w) => w.start)
  assert.ok(nov.includes('2026-11-30')) // ends 6 Dec, but counted in November
  assert.ok(!dec.includes('2026-11-30'))
})

test('rateOn uses the latest change on or before the date, else the first rate', () => {
  const rates = [
    { effective_from: '2026-11-09', rate: 550 },
    { effective_from: '2026-11-02', rate: 500 },
  ]
  assert.equal(rateOn(rates, '2026-11-01'), 500)
  assert.equal(rateOn(rates, '2026-11-08'), 500)
  assert.equal(rateOn(rates, '2026-11-09'), 550)
  assert.equal(rateOn(rates, '2027-01-01'), 550)
  assert.equal(rateOn([], '2026-11-09'), null)
})

test('operator week: production lines + extra wages, multiple lines a day, grouped by type', () => {
  const week = weekPeriod('2026-11-02')
  const lines = [
    line('2026-11-02', 1000, 2.5),
    line('2026-11-02', 200, 3, 'granules', 'Recycled Pipe Granules'),
    line('2026-11-04', 500.5, 2.5),
    line('2026-11-09', 999, 2.5), // next week — excluded
  ]
  const extras: ExtraWage[] = [
    { id: 'x1', worker_id: W, work_date: '2026-11-03', amount: 400, description: 'Loading' },
    { id: 'x2', worker_id: W, work_date: '2026-10-31', amount: 999, description: 'last week' },
  ]
  const r = operatorPeriod(lines, extras, week)
  assert.equal(r.lines.length, 3)
  assert.equal(r.productionKg, 1700.5)
  assert.equal(r.productionAmount, 2500 + 600 + 1251.25)
  assert.equal(r.extraAmount, 400)
  assert.equal(r.payable, 4751.25)
  assert.deepEqual(r.byType, [
    { name: 'Normal Pipes', kg: 1500.5, amount: 3751.25 },
    { name: 'Recycled Pipe Granules', kg: 200, amount: 600 },
  ])
  assert.deepEqual(
    r.days.map((d) => [d.date, d.total]),
    [
      ['2026-11-02', 3100],
      ['2026-11-03', 400],
      ['2026-11-04', 1251.25],
    ],
  )
})

test('daily wage week: present days × the rate in force each day', () => {
  const week = weekPeriod('2026-11-09')
  const att: AttendanceRow[] = [
    { worker_id: W, att_date: '2026-11-09', status: 'present' },
    { worker_id: W, att_date: '2026-11-10', status: 'present' },
    { worker_id: W, att_date: '2026-11-11', status: 'absent' },
    { worker_id: W, att_date: '2026-11-12', status: 'present' },
  ]
  // Rate rises from Wednesday — Mon and Tue keep the old rate.
  const rates = [
    { effective_from: '2026-11-01', rate: 500 },
    { effective_from: '2026-11-11', rate: 550 },
  ]
  const r = dailyWagePeriod(att, rates, week)
  assert.equal(r.days.length, 7)
  assert.equal(r.present, 3)
  assert.equal(r.absent, 1)
  assert.equal(r.unmarked, 3)
  assert.equal(r.payable, 500 + 500 + 550)
})

test('employee month, fixed: full salary whatever the attendance', () => {
  const att: AttendanceRow[] = [{ worker_id: W, att_date: '2026-11-03', status: 'absent' }]
  const r = employeeMonth(att, [{ effective_from: '2026-11-01', rate: 15000 }], '2026-11', 'fixed')
  assert.equal(r.payable, 15000)
  assert.equal(r.absentDeduction, 0)
  assert.equal(r.counts.absent, 1)
  assert.equal(r.unmarked, 29)
})

test('employee month, attendance-based: one day’s pay cut per absent day; leave, offs and holidays are paid', () => {
  const att: AttendanceRow[] = [
    { worker_id: W, att_date: '2026-11-02', status: 'absent' },
    { worker_id: W, att_date: '2026-11-03', status: 'absent' },
    { worker_id: W, att_date: '2026-11-04', status: 'paid_leave' },
    { worker_id: W, att_date: '2026-11-01', status: 'weekly_off' },
    { worker_id: W, att_date: '2026-11-14', status: 'holiday' },
    { worker_id: W, att_date: '2026-11-05', status: 'present' },
  ]
  const r = employeeMonth(att, [{ effective_from: '2026-10-01', rate: 15000 }], '2026-11', 'attendance')
  assert.equal(r.daysInMonth, 30)
  assert.equal(r.perDay, 500)
  assert.equal(r.absentDeduction, 1000)
  assert.equal(r.payable, 14000)
  assert.deepEqual(r.counts, { present: 1, absent: 2, half_day: 0, paid_leave: 1, weekly_off: 1, holiday: 1 })
})

test('employee month: deduction rounds to the paisa; salary uses the rate in force on the 1st', () => {
  const rates = [
    { effective_from: '2026-10-01', rate: 10000 },
    { effective_from: '2026-12-01', rate: 12000 },
  ]
  const att: AttendanceRow[] = [{ worker_id: W, att_date: '2026-10-10', status: 'absent' }]
  const oct = employeeMonth(att, rates, '2026-10', 'attendance')
  assert.equal(oct.monthlySalary, 10000)
  assert.equal(oct.absentDeduction, 322.58) // 10000 / 31
  assert.equal(oct.payable, 9677.42)
  assert.equal(employeeMonth([], rates, '2026-12', 'attendance').payable, 12000)
})

test('employee month: a half day cuts half a day’s pay; each over duty adds a day’s pay', () => {
  const att: AttendanceRow[] = [
    { worker_id: W, att_date: '2026-11-02', status: 'half_day' },
    { worker_id: W, att_date: '2026-11-03', status: 'half_day' },
    { worker_id: W, att_date: '2026-11-04', status: 'absent' },
    { worker_id: W, att_date: '2026-11-05', status: 'present', over_duty: true },
    { worker_id: W, att_date: '2026-11-08', status: 'weekly_off', over_duty: true },
    { worker_id: W, att_date: '2026-11-09', status: 'half_day', over_duty: true },
  ]
  const rates = [{ effective_from: '2026-11-01', rate: 15000 }]
  const r = employeeMonth(att, rates, '2026-11', 'attendance')
  assert.equal(r.counts.half_day, 3)
  assert.equal(r.overDuty, 3)
  assert.equal(r.absentDeduction, 500)
  assert.equal(r.halfDayDeduction, 750) // 3 × 250
  assert.equal(r.overDutyPay, 1500) // 3 × 500
  assert.equal(r.payable, 15000 - 500 - 750 + 1500)
  assert.equal(r.days.find((d) => d.date === '2026-11-08')?.overDuty, true)

  // Fixed salary: nothing is cut, but over duty is still paid.
  const fixed = employeeMonth(att, rates, '2026-11', 'fixed')
  assert.equal(fixed.halfDayDeduction, 0)
  assert.equal(fixed.overDutyPay, 1500)
  assert.equal(fixed.payable, 16500)

  // Rounded to the paisa line by line: 10000 / 31 / 2 = 161.29.
  const oct = employeeMonth(
    [{ worker_id: W, att_date: '2026-10-10', status: 'half_day' }],
    [{ effective_from: '2026-10-01', rate: 10000 }],
    '2026-10',
    'attendance',
  )
  assert.equal(oct.halfDayDeduction, 161.29)
  assert.equal(oct.payable, 9838.71)
})

test('settling a month: the advance comes off first, the rest is cash', () => {
  assert.deepEqual(settlementSplit(13750, 10399), { fromAdvance: 10399, cash: 3351 })
  assert.deepEqual(settlementSplit(5000, 8000), { fromAdvance: 5000, cash: 0 })
  assert.deepEqual(settlementSplit(5000, 0), { fromAdvance: 0, cash: 5000 })
  assert.deepEqual(settlementSplit(0, 300), { fromAdvance: 0, cash: 0 })
})

test('period payment status: pending, partially paid, paid, overpaid, no work', () => {
  assert.equal(periodPayment(0, []).status, 'no_work')
  assert.equal(periodPayment(2500, []).status, 'pending')
  const partial = periodPayment(2500, [payment({ amount: 1000 }), payment({ amount: 500, method: 'advance_adjust' })])
  assert.deepEqual(partial, { payable: 2500, paid: 1500, fromAdvance: 500, pending: 1000, overpaid: 0, status: 'partial' })
  assert.equal(periodPayment(2500, [payment({ amount: 2500 })]).status, 'paid')
  const over = periodPayment(2000, [payment({ amount: 2500 })])
  assert.equal(over.status, 'paid')
  assert.equal(over.overpaid, 500)
  assert.equal(over.pending, 0)
})

test('payments for a period ignore voided payments, advances and other periods/workers', () => {
  const week = { start: '2026-11-02', end: '2026-11-08' }
  const payments = [
    payment({ amount: 100 }),
    payment({ amount: 200, voided_at: '2026-11-10T00:00:00Z', void_reason: 'wrong' }),
    payment({ amount: 300, kind: 'advance', period_start: null, period_end: null }),
    payment({ amount: 400, period_start: '2026-11-09', period_end: '2026-11-15' }),
    payment({ amount: 500, worker_id: 'someone-else' }),
  ]
  assert.deepEqual(
    paymentsForPeriod(payments, W, week).map((p) => p.amount),
    [100],
  )
})

test('advance outstanding = advances − adjustments, voided ones excluded', () => {
  const payments = [
    payment({ amount: 1000, kind: 'advance', period_start: null, period_end: null }),
    payment({ amount: 600, method: 'advance_adjust' }),
    payment({ amount: 300, kind: 'advance', period_start: null, period_end: null, voided_at: 'x', void_reason: 'y' }),
  ]
  assert.equal(advanceOutstanding(payments, W), 400)
})

test('cash paid in a range counts salary and advances by paid date, not adjustments', () => {
  const payments = [
    payment({ amount: 1000, paid_on: '2026-11-09' }),
    payment({ amount: 250.5, kind: 'advance', paid_on: '2026-11-10', period_start: null, period_end: null }),
    payment({ amount: 600, method: 'advance_adjust', paid_on: '2026-11-10' }),
    payment({ amount: 999, paid_on: '2026-11-20' }),
  ]
  assert.equal(cashPaidInRange(payments, { start: '2026-11-09', end: '2026-11-15' }), 1250.5)
  assert.equal(cashPaidInRange(payments, { start: '2026-11-09', end: '2026-11-15' }, new Set(['nobody'])), 0)
})

test('operator running account: earn 50k, pay 40k, 10k carried into next week', () => {
  const w1 = { start: '2026-11-02', end: '2026-11-08' }
  const w2 = { start: '2026-11-09', end: '2026-11-15' }
  const earnings = [
    { worker_id: W, week_start: '2026-11-02', amount: 50000 },
    { worker_id: W, week_start: '2026-11-09', amount: 30000 },
  ]
  const payments = [
    payment({ amount: 40000, period_start: w1.start, period_end: w1.end, paid_on: '2026-11-09' }),
    payment({ amount: 25000, period_start: w2.start, period_end: w2.end, paid_on: '2026-11-16' }),
  ]
  const a1 = operatorAccount(W, w1, 50000, earnings, payments)
  assert.deepEqual(
    [a1.broughtForward, a1.earned, a1.due, a1.paid, a1.carriedForward],
    [0, 50000, 50000, 40000, 10000],
  )
  assert.equal(operatorPeriodPayment(a1).status, 'partial')
  const a2 = operatorAccount(W, w2, 30000, earnings, payments)
  assert.deepEqual(
    [a2.broughtForward, a2.due, a2.paid, a2.carriedForward],
    [10000, 40000, 25000, 15000],
  )
  assert.equal(operatorPeriodPayment(a2).pending, 15000)
})

test('operator advance: counted in the week given, taken off what is earned next', () => {
  const w1 = { start: '2026-11-02', end: '2026-11-08' }
  const w2 = { start: '2026-11-09', end: '2026-11-15' }
  const earnings = [{ worker_id: W, week_start: '2026-11-09', amount: 8000 }]
  const payments = [
    payment({ amount: 3000, kind: 'advance', period_start: null, period_end: null, paid_on: '2026-11-05' }),
    // Voided and adjust-from-advance rows move no money on the account.
    payment({ amount: 999, period_start: w2.start, period_end: w2.end, voided_at: 'x', void_reason: 'y' }),
    payment({ amount: 500, method: 'advance_adjust', period_start: w2.start, period_end: w2.end }),
  ]
  const a1 = operatorAccount(W, w1, 0, earnings, payments)
  assert.equal(a1.carriedForward, -3000)
  assert.equal(operatorPeriodPayment(a1).overpaid, 3000)
  assert.equal(operatorPeriodPayment(a1).status, 'paid')
  const a2 = operatorAccount(W, w2, 8000, earnings, payments)
  assert.deepEqual([a2.broughtForward, a2.due, a2.paid, a2.carriedForward], [-3000, 5000, 0, 5000])
  assert.equal(operatorPeriodPayment(a2).status, 'pending')
})

test('operator week with nothing earned, paid or brought forward is "no work"', () => {
  const w = { start: '2026-11-02', end: '2026-11-08' }
  assert.equal(operatorPeriodPayment(operatorAccount(W, w, 0, [], [])).status, 'no_work')
})
