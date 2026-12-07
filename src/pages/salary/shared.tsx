import type { ReactNode } from 'react'
import { Check, ChevronLeft, ChevronRight, RotateCcw, Share2, X } from 'lucide-react'
import { todayISODate } from '../../lib/date'
import {
  monthKey,
  payWeekFor,
  shiftMonth,
  shiftWeek,
  statusLabel,
  type AttendanceStatus,
  type PaymentStatus,
  type Period,
  type WorkerCategory,
} from '../../lib/salary'
import { formatRupees } from '../../lib/format'
import { useSharePdf } from '../stock-check/weekUtils'
import { monthLabel, wageWeekLabel, weekLabel, type WorkerPeriod } from './salaryData'

/* ------------------------------------------------------------ period nav */

/** ‹ period › with a "back to this week" link when looking at another one. */
function PeriodNav({
  label,
  current,
  currentLabel,
  onPrev,
  onNext,
  onReset,
}: {
  label: string
  current: boolean
  currentLabel: string
  onPrev: () => void
  onNext: () => void
  onReset: () => void
}) {
  const btn =
    'flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 active:bg-slate-200 disabled:opacity-25 dark:text-slate-200 dark:hover:bg-slate-800'
  return (
    <div className="flex items-center justify-between gap-1 rounded-2xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
      <button type="button" aria-label="Previous" onClick={onPrev} className={btn}>
        <ChevronLeft className="h-6 w-6" />
      </button>
      <div className="min-w-0 flex-1 text-center">
        <p className="truncate text-base font-bold text-slate-900 dark:text-slate-100">{label}</p>
        {current ? (
          <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">{currentLabel}</p>
        ) : (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 rounded-full px-2 text-xs font-semibold text-teal-700 underline-offset-2 hover:underline dark:text-teal-400"
          >
            <RotateCcw className="h-3 w-3" />
            Go to {currentLabel.toLowerCase()}
          </button>
        )}
      </div>
      <button type="button" aria-label="Next" onClick={onNext} disabled={current} className={btn}>
        <ChevronRight className="h-6 w-6" />
      </button>
    </div>
  )
}

/**
 * A pay week — Monday–Sunday for operators, Sunday–Saturday for daily wage —
 * one step at a time; can't step past the current one.
 */
export function WeekNav({
  week,
  onChange,
  category = 'operator',
}: {
  week: Period
  onChange: (p: Period) => void
  category?: 'operator' | 'daily_wage'
}) {
  const thisWeek = payWeekFor(category, todayISODate())
  return (
    <PeriodNav
      label={category === 'daily_wage' ? wageWeekLabel(week) : weekLabel(week)}
      current={week.start >= thisWeek.start}
      currentLabel="This week"
      onPrev={() => onChange(shiftWeek(week, -1))}
      onNext={() => onChange(shiftWeek(week, 1))}
      onReset={() => onChange(thisWeek)}
    />
  )
}

export function MonthNav({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  const thisMonth = monthKey(todayISODate())
  return (
    <PeriodNav
      label={monthLabel(month)}
      current={month >= thisMonth}
      currentLabel="This month"
      onPrev={() => onChange(shiftMonth(month, -1))}
      onNext={() => onChange(shiftMonth(month, 1))}
      onReset={() => onChange(thisMonth)}
    />
  )
}

/* ------------------------------------------------------------- hero card */

/**
 * The one number that matters on a list: how much is still to pay. Earned
 * and paid sit underneath; `extra` adds a line such as kg produced.
 */
export function ToPayHero({
  title,
  toPay,
  earned,
  paid,
  advance = 0,
  extra,
}: {
  title: string
  toPay: number
  earned: number
  paid: number
  advance?: number
  extra?: ReactNode
}) {
  return (
    <div className="rounded-2xl bg-gradient-to-br from-teal-600 to-teal-800 p-4 text-white shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-teal-100">{title}</p>
      <p className="mt-0.5 text-3xl font-bold tabular-nums">{formatRupees(toPay)}</p>
      {toPay <= 0 && earned > 0 && <p className="text-sm font-semibold text-teal-100">Everyone is paid ✓</p>}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <HeroFigure label="Earned" value={formatRupees(earned)} />
        <HeroFigure label="Paid" value={formatRupees(paid)} />
      </div>
      {advance > 0 && (
        <p className="mt-2 rounded-lg bg-amber-400/20 px-2.5 py-1.5 text-xs font-semibold text-amber-100">
          Advance given out: {formatRupees(advance)}
        </p>
      )}
      {extra && <div className="mt-2 text-xs text-teal-100">{extra}</div>}
    </div>
  )
}

export function HeroFigure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-white/10 px-3 py-2">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-teal-100">{label}</p>
      <p className="truncate text-base font-bold tabular-nums">{value}</p>
    </div>
  )
}

/* ------------------------------------------------------------ worker card */

/**
 * Right-hand side of a worker row: what's left to pay, else where they
 * stand. `overpaid` only means an advance for operators (running account).
 */
export function BalanceTag({
  pending,
  overpaid,
  status,
}: {
  pending: number
  overpaid: number
  status: PaymentStatus
}) {
  if (pending > 0) {
    return <Tag amount={formatRupees(pending)} caption="to pay" className="text-red-600 dark:text-red-400" />
  }
  if (overpaid > 0) {
    return <Tag amount={formatRupees(overpaid)} caption="advance" className="text-amber-700 dark:text-amber-400" />
  }
  if (status === 'no_work') {
    return <Tag amount="—" caption="no work" className="text-slate-400" />
  }
  return <Tag amount="Paid" caption="✓ settled" className="text-green-700 dark:text-green-400" />
}

/**
 * Right-hand side of a monthly employee's row. They are settled in full each
 * month, so it says settled or not — never "to pay".
 */
export function SettleTag({ payable, paid, pending, status }: { payable: number; paid: number; pending: number; status: PaymentStatus }) {
  if (status === 'no_work') return <Tag amount="—" caption="no salary" className="text-slate-400" />
  if (status === 'paid') {
    return <Tag amount={formatRupees(paid)} caption="✓ settled" className="text-green-700 dark:text-green-400" />
  }
  if (status === 'partial') {
    return <Tag amount={formatRupees(pending)} caption="more to settle" className="text-amber-700 dark:text-amber-400" />
  }
  return <Tag amount={formatRupees(payable)} caption="not settled" className="text-slate-800 dark:text-slate-200" />
}

function Tag({ amount, caption, className }: { amount: string; caption: string; className: string }) {
  return (
    <span className="shrink-0 text-right">
      <span className={`block text-base font-bold tabular-nums ${className}`}>{amount}</span>
      <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {caption}
      </span>
    </span>
  )
}

/** One person in a list: name and a line about their work, what's to pay on the right. Tap to open. */
export function WorkerCard({
  row,
  detail,
  onOpen,
  children,
}: {
  row: WorkerPeriod
  detail: ReactNode
  onOpen: () => void
  children?: ReactNode
}) {
  const { payment } = row
  const removed = !row.worker.is_active
  return (
    <div
      className={`rounded-2xl border shadow-sm ${
        removed
          ? 'border-dashed border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/50'
          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
      }`}
    >
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-3 rounded-2xl p-3.5 text-left hover:bg-slate-50 active:bg-slate-100 dark:hover:bg-slate-800/60"
      >
        <Avatar name={row.worker.name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold text-slate-900 dark:text-slate-100">
            {row.worker.name}
            {removed && <span className="ml-1 text-xs font-normal text-slate-500">(removed)</span>}
          </span>
          <span className="line-clamp-2 block text-sm text-slate-500 dark:text-slate-400">{detail}</span>
        </span>
        {row.worker.category === 'employee' ? (
          <SettleTag payable={payment.payable} paid={payment.paid} pending={payment.pending} status={payment.status} />
        ) : (
          <BalanceTag pending={payment.pending} overpaid={row.account ? payment.overpaid : 0} status={payment.status} />
        )}
        <ChevronRight className="h-5 w-5 shrink-0 text-slate-300 dark:text-slate-600" />
      </button>
      {children}
    </div>
  )
}

const AVATAR_COLORS = [
  'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300',
  'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300',
  'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300',
  'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300',
]

/** First letter in a coloured circle — quicker to spot a person than reading every name. */
export function Avatar({ name, large = false }: { name: string; large?: boolean }) {
  const letter = name.trim().charAt(0).toUpperCase() || '?'
  const color = AVATAR_COLORS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % AVATAR_COLORS.length]
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-full font-bold ${color} ${
        large ? 'h-12 w-12 text-xl' : 'h-10 w-10 text-base'
      }`}
    >
      {letter}
    </span>
  )
}

/* -------------------------------------------------------- present / absent */

/**
 * Two big buttons for one day. Tapping the one already lit clears the day.
 */
export function PresentAbsentButtons({
  status,
  disabled,
  onChange,
  label,
}: {
  status: AttendanceStatus | null | undefined
  disabled?: boolean
  onChange: (next: AttendanceStatus | null) => void
  /** For screen readers: whose day this is. */
  label: string
}) {
  const base =
    'flex h-12 w-14 flex-col items-center justify-center rounded-xl border-2 text-[11px] font-bold transition-colors disabled:opacity-30'
  const present = status === 'present'
  const absent = status === 'absent'
  return (
    <span className="flex shrink-0 gap-1.5">
      <button
        type="button"
        disabled={disabled}
        aria-pressed={present}
        aria-label={`${label}: present`}
        onClick={() => onChange(present ? null : 'present')}
        className={`${base} ${
          present
            ? 'border-green-600 bg-green-600 text-white'
            : 'border-slate-200 bg-white text-slate-500 hover:border-green-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
        }`}
      >
        <Check className="h-5 w-5" strokeWidth={3} />
        Present
      </button>
      <button
        type="button"
        disabled={disabled}
        aria-pressed={absent}
        aria-label={`${label}: absent`}
        onClick={() => onChange(absent ? null : 'absent')}
        className={`${base} ${
          absent
            ? 'border-red-500 bg-red-500 text-white'
            : 'border-slate-200 bg-white text-slate-500 hover:border-red-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
        }`}
      >
        <X className="h-5 w-5" strokeWidth={3} />
        Absent
      </button>
    </span>
  )
}

/* ---------------------------------------------------------------- misc */

const STATUS_CLASS: Record<PaymentStatus, string> = {
  paid: 'bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300',
  partial: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  pending: 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300',
  no_work: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
}

/** Monthly employees read Settled / Not settled; the weekly-paid, Paid / Pending. */
export function StatusBadge({ status, category = 'operator' }: { status: PaymentStatus; category?: WorkerCategory }) {
  const tone = category === 'employee' && status === 'pending' ? STATUS_CLASS.no_work : STATUS_CLASS[status]
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${tone}`}>
      {statusLabel(category, status)}
    </span>
  )
}

export function SharePdfButton({
  build,
  title,
  label = 'Share PDF',
  compact = false,
  variant = 'solid',
}: {
  build: () => Promise<{ file: File; url: string; filename: string }>
  title: string
  label?: string
  compact?: boolean
  /** outline: a quieter button among other tools. */
  variant?: 'solid' | 'outline'
}) {
  const { share, sharing } = useSharePdf()
  return (
    <button
      type="button"
      disabled={sharing}
      onClick={async () => share(await build(), title)}
      className={
        compact
          ? 'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-green-700 hover:bg-green-50 disabled:opacity-50 dark:text-green-400 dark:hover:bg-green-950/40'
          : variant === 'outline'
            ? 'inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border-2 border-green-600 px-3.5 text-sm font-semibold text-green-700 hover:bg-green-50 disabled:opacity-60 dark:text-green-400 dark:hover:bg-green-950/40'
            : 'inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl bg-green-600 px-3.5 text-sm font-semibold text-white shadow-sm hover:bg-green-700 disabled:opacity-60'
      }
      aria-label={compact ? label : undefined}
    >
      <Share2 className="h-4 w-4" />
      {!compact && (sharing ? 'Preparing…' : label)}
    </button>
  )
}

export function SectionCard({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

/** "4 operators" with an Add button beside it. */
export function ListHeader({ count, noun, addLabel, onAdd }: { count: number; noun: [string, string]; addLabel: string; onAdd: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2 pt-1">
      <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300">
        {count} {count === 1 ? noun[0] : noun[1]}
      </h3>
      <button
        type="button"
        onClick={onAdd}
        className="inline-flex min-h-[44px] items-center gap-1 rounded-xl bg-teal-600 px-4 text-sm font-bold text-white shadow-sm hover:bg-teal-700"
      >
        + {addLabel}
      </button>
    </div>
  )
}

/** A quiet checkbox at the bottom of a list. */
export function ShowRemovedToggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-[44px] items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5 rounded border-slate-300"
      />
      Show removed people
    </label>
  )
}
