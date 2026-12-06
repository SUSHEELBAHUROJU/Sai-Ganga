import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Share2 } from 'lucide-react'
import { STATUS_LABEL, type PaymentStatus } from '../../../lib/salary'
import { formatRupees } from '../../../lib/format'
import { useSharePdf } from '../../stock-check/weekUtils'

/** ‹ This week › — steps a week or a month at a time. */
export function PeriodNav({
  label,
  sublabel,
  onPrev,
  onNext,
  nextDisabled,
}: {
  label: string
  sublabel?: string
  onPrev: () => void
  onNext: () => void
  nextDisabled?: boolean
}) {
  const btn =
    'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-800'
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-1 py-1 dark:border-slate-800 dark:bg-slate-900">
      <button type="button" aria-label="Previous" onClick={onPrev} className={btn}>
        <ChevronLeft className="h-5 w-5" />
      </button>
      <div className="min-w-0 text-center">
        <p className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">{label}</p>
        {sublabel && <p className="truncate text-xs text-slate-500 dark:text-slate-400">{sublabel}</p>}
      </div>
      <button type="button" aria-label="Next" onClick={onNext} disabled={nextDisabled} className={btn}>
        <ChevronRight className="h-5 w-5" />
      </button>
    </div>
  )
}

const STATUS_CLASS: Record<PaymentStatus, string> = {
  paid: 'bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300',
  partial: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  pending: 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300',
  no_work: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
}

export function StatusBadge({ status }: { status: PaymentStatus }) {
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${STATUS_CLASS[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  )
}

/** Salary · Paid · Pending, side by side. */
export function MoneyTriplet({ payable, paid, pending }: { payable: number; paid: number; pending: number }) {
  return (
    <div className="grid grid-cols-3 gap-2 text-center">
      <Figure label="Salary" value={formatRupees(payable)} />
      <Figure label="Paid" value={formatRupees(paid)} className="text-green-700 dark:text-green-400" />
      <Figure
        label="Pending"
        value={formatRupees(pending)}
        className={pending > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}
      />
    </div>
  )
}

function Figure({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className="min-w-0 rounded-lg bg-slate-50 px-2 py-2 dark:bg-slate-800/60">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</p>
      <p className={`truncate text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100 ${className ?? ''}`}>
        {value}
      </p>
    </div>
  )
}

export function SharePdfButton({
  build,
  title,
  label = 'Share PDF',
  compact = false,
}: {
  build: () => Promise<{ file: File; url: string; filename: string }>
  title: string
  label?: string
  compact?: boolean
}) {
  const { share, sharing } = useSharePdf()
  return (
    <button
      type="button"
      disabled={sharing}
      onClick={async () => share(await build(), title)}
      className={
        compact
          ? 'flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-green-700 hover:bg-green-50 disabled:opacity-50 dark:text-green-400 dark:hover:bg-green-950/40'
          : 'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-green-600 px-3.5 text-sm font-semibold text-white shadow-sm hover:bg-green-700 disabled:opacity-60'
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
    <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">{title}</h4>
        {action}
      </div>
      {children}
    </section>
  )
}
