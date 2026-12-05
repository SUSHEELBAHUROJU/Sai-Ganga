import { lazy, Suspense, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ChevronRight,
  CloudUpload,
  HandCoins,
  History,
  ArrowUpRight,
  type LucideIcon,
} from 'lucide-react'
import { useLastEntryDates, usePeriodWork } from '../hooks/useDashboard'
import { useCustomerLedgerBalances, useCustomerLedgerPeriod, type CustomerLedgerBalance } from '../hooks/useLedger'
import { useSupplierLedgerBalances } from '../hooks/useSupplierLedger'
import { useCompanySettings } from '../hooks/useCompanySettings'
import { BACKUP_DUE_AFTER_DAYS } from '../lib/backupSchedule'
import { useFinishedGoodsStock, useRawMaterialStock, useScrapStock } from '../hooks/useStock'
import { DashboardCurrentStock } from './dashboard/DashboardCurrentStock'
import { PaymentReceivedModal } from './dashboard/PaymentReceivedModal'

// The passbook carries the PDF statement code, which Home doesn't ship up
// front — it loads the first time a customer is opened.
const CustomerPassbookModal = lazy(() =>
  import('../components/CustomerPassbookModal').then((m) => ({ default: m.CustomerPassbookModal })),
)
import { ACTION_STYLES } from '../lib/actionColors'
import { todayISODate, isoDateDaysAgo, formatFullDate, formatShortDate, daysBetween } from '../lib/date'
import { formatQty, formatRupees } from '../lib/format'

/*
 * Home is laid out by what the app is actually used for (live data, Dec 2026):
 *
 *   sales lines 1,422 (all billed, ~6 per bill) · payments received 239 ·
 *   production 622 · purchases 86 · supplier payments 96 · stock counts 8 ·
 *   expenses 3
 *
 * and by how it's used: entries are made in catch-up sessions (Sunday/Monday
 * heaviest), about 4 days after the day they belong to. So Home leads with
 * Sale, Payment Received and Production, says how far each is entered
 * instead of "today" totals that are nearly always zero, and keeps money
 * owed — ₹ outstanding is what gets acted on — above stock.
 */

const TOP_DEBTORS = 5
/** An entry type this many days behind is flagged for catching up. */
const BEHIND_AFTER_DAYS = 3

function CatchUpPill({ label, to, lastDate, today }: { label: string; to: string; lastDate: string | null | undefined; today: string }) {
  if (lastDate === undefined) return null
  const behind = lastDate ? daysBetween(lastDate, today) : null
  const isBehind = behind === null || behind >= BEHIND_AFTER_DAYS
  return (
    <Link
      to={to}
      className={`flex min-h-[44px] flex-1 flex-col justify-center rounded-xl border px-3 py-1.5 ${
        isBehind
          ? 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40'
          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
      }`}
    >
      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {label}
      </span>
      <span
        className={`text-sm font-bold ${
          isBehind ? 'text-amber-800 dark:text-amber-300' : 'text-slate-900 dark:text-slate-100'
        }`}
      >
        {lastDate ? `up to ${formatShortDate(lastDate)}` : 'none yet'}
      </span>
    </Link>
  )
}

function ActionTile({
  icon: Icon,
  label,
  subtitle,
  gradient,
  to,
  onClick,
  large = false,
}: {
  icon: LucideIcon
  label: string
  subtitle?: string | null
  gradient: string
  to?: string
  onClick?: () => void
  large?: boolean
}) {
  const className = `flex w-full items-center gap-3 rounded-2xl p-4 text-left text-white shadow-md transition-transform active:scale-[0.98] ${gradient} ${
    large ? 'min-h-[88px] sm:min-h-[104px]' : 'min-h-[76px] flex-col items-start justify-between gap-2 sm:min-h-[96px]'
  }`
  const body = (
    <>
      <span
        className={`flex shrink-0 items-center justify-center rounded-xl bg-white/20 ${large ? 'h-14 w-14' : 'h-10 w-10'}`}
      >
        <Icon className={large ? 'h-8 w-8' : 'h-6 w-6'} strokeWidth={2.25} />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className={`font-bold leading-tight ${large ? 'text-lg sm:text-xl' : 'text-[15px]'}`}>{label}</span>
        {subtitle && <span className="text-xs font-medium text-white/90 sm:text-sm">{subtitle}</span>}
      </span>
    </>
  )
  return to ? (
    <Link to={to} className={className}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={className}>
      {body}
    </button>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/60">
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
      <p className="text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">{value}</p>
    </div>
  )
}

export function DashboardPage() {
  const today = todayISODate()
  const weekFrom = isoDateDaysAgo(6)

  const { data: lastDates } = useLastEntryDates()
  const { data: work } = usePeriodWork(weekFrom, today)
  const { data: money } = useCustomerLedgerPeriod(weekFrom, today)
  const { data: customerBalances } = useCustomerLedgerBalances()
  const { data: supplierBalances } = useSupplierLedgerBalances()

  const { data: finishedGoods } = useFinishedGoodsStock()
  const { data: rawMaterials } = useRawMaterialStock()
  const { data: scrap } = useScrapStock()
  const { data: company } = useCompanySettings()

  const [paymentOpen, setPaymentOpen] = useState(false)
  const [paymentFor, setPaymentFor] = useState<CustomerLedgerBalance | null>(null)
  const [passbookId, setPassbookId] = useState<string | null>(null)

  function openPayment(customer: CustomerLedgerBalance | null) {
    setPaymentFor(customer)
    setPaymentOpen(true)
  }

  const debtors = (customerBalances ?? []).filter((c) => c.balance > 0).sort((a, b) => b.balance - a.balance)
  // Looked up live so the passbook's balance follows a payment recorded inside it.
  const passbookCustomer = (customerBalances ?? []).find((c) => c.customer_id === passbookId) ?? null
  const receivable = debtors.reduce((sum, c) => sum + c.balance, 0)
  const creditors = (supplierBalances ?? []).filter((s) => s.balance > 0)
  const payable = creditors.reduce((sum, s) => sum + s.balance, 0)

  // Backup reminder — only once the database records backups (the column
  // exists), otherwise it could never be cleared.
  const backupDaysAgo =
    company && 'last_backup_at' in company
      ? company.last_backup_at
        ? Math.floor((Date.now() - new Date(company.last_backup_at).getTime()) / 86_400_000)
        : null
      : undefined
  const backupDue = backupDaysAgo !== undefined && (backupDaysAgo === null || backupDaysAgo >= BACKUP_DUE_AFTER_DAYS)

  // Negative stock almost always means a production entry hasn't been made
  // yet, so it's flagged as an entry problem, not a stock problem. Reported
  // per category, never blended: pipes (pcs), scrap and raw material (kg).
  const stockFlags = [
    { label: 'pipe sizes', items: (finishedGoods ?? []).filter((p) => p.is_active) },
    { label: 'raw materials', items: (rawMaterials ?? []).filter((m) => m.is_active) },
    { label: 'scrap types', items: (scrap ?? []).filter((s) => s.is_active) },
  ]
  const negative = stockFlags
    .map((g) => ({ label: g.label, count: g.items.filter((i) => (i.current_stock ?? 0) < 0).length }))
    .filter((g) => g.count > 0)
  const low = stockFlags
    .map((g) => ({ label: g.label, count: g.items.filter((i) => i.is_low_stock && (i.current_stock ?? 0) >= 0).length }))
    .filter((g) => g.count > 0)

  const sale = ACTION_STYLES.sale
  const production = ACTION_STYLES.production
  const purchase = ACTION_STYLES.purchase

  return (
    <div className="space-y-6 pb-4">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">Today</p>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">{formatFullDate(today)}</h2>
      </div>

      {/* How far each entry type is filled in — tap to continue entering. */}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-slate-500 dark:text-slate-400">Entries filled in</h3>
        <div className="flex gap-2">
          <CatchUpPill label="Sales" to="/sales/add" lastDate={lastDates?.sale} today={today} />
          <CatchUpPill label="Production" to="/production/add" lastDate={lastDates?.production} today={today} />
          <CatchUpPill label="Payments" to="/ledger" lastDate={lastDates?.payment} today={today} />
        </div>
      </section>

      {/* The three things done most, biggest first. */}
      <section className="space-y-3">
        <ActionTile
          icon={sale.icon}
          label="New Sale Bill"
          subtitle={lastDates?.sale ? `Last sale entered: ${formatShortDate(lastDates.sale)}` : null}
          gradient={sale.gradient}
          to="/sales/add"
          large
        />
        <div className="grid grid-cols-2 gap-3">
          <ActionTile
            icon={HandCoins}
            label="Payment Received"
            subtitle={debtors.length > 0 ? `${debtors.length} customers owe` : null}
            gradient="bg-gradient-to-br from-rose-500 to-red-700"
            onClick={() => openPayment(null)}
          />
          <ActionTile
            icon={production.icon}
            label="Add Production"
            subtitle={lastDates?.production ? `Up to ${formatShortDate(lastDates.production)}` : null}
            gradient={production.gradient}
            to="/production/add"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Link
            to="/purchases/add"
            className={`flex min-h-[48px] items-center gap-2 rounded-xl border bg-white px-3 text-sm font-semibold dark:bg-slate-900 ${purchase.border} ${purchase.text} ${purchase.textDark}`}
          >
            <purchase.icon className="h-5 w-5 shrink-0" />
            Purchase
          </Link>
          <Link
            to="/records"
            className="flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
          >
            <History className="h-5 w-5 shrink-0" />
            Records
          </Link>
        </div>
      </section>

      {/* Money owed — what actually gets acted on after a sale. */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-500 dark:text-slate-400">Customers owe you</h3>
          <span className="text-xs text-slate-400">{debtors.length} customers</span>
        </div>
        <p className="mt-0.5 text-2xl font-bold tabular-nums text-red-600 dark:text-red-400">
          {customerBalances ? formatRupees(receivable) : '…'}
        </p>
        {debtors.length > 0 && (
          <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {debtors.slice(0, TOP_DEBTORS).map((c) => (
              <li key={c.customer_id} className="flex items-center gap-2">
                {/* Name → the customer's passbook (bills, payments, running balance), same as Ledger. */}
                <button
                  type="button"
                  onClick={() => setPassbookId(c.customer_id)}
                  className="flex min-h-[48px] min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800 dark:text-slate-200">
                    {c.name}
                  </span>
                  <span className="shrink-0 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatRupees(c.balance)}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                </button>
                {/* Shortcut straight to the payment form. */}
                <button
                  type="button"
                  onClick={() => openPayment(c)}
                  className="min-h-[36px] shrink-0 rounded-lg bg-rose-50 px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:bg-rose-950/50 dark:text-rose-300"
                >
                  Received
                </button>
              </li>
            ))}
          </ul>
        )}
        <Link
          to="/ledger"
          className="mt-2 flex min-h-[44px] items-center justify-between border-t border-slate-100 pt-2 text-sm font-medium text-slate-600 dark:border-slate-800 dark:text-slate-300"
        >
          {debtors.length > TOP_DEBTORS ? `All ${debtors.length} customers in Ledger` : 'Open Ledger'}
          <ChevronRight className="h-4 w-4 text-slate-400" />
        </Link>
        <Link
          to="/ledger?side=suppliers"
          className="flex min-h-[44px] items-center justify-between gap-3 border-t border-slate-100 pt-2 dark:border-slate-800"
        >
          <span className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
            <ArrowUpRight className="h-4 w-4 text-orange-500" />
            You owe {creditors.length} suppliers
          </span>
          <span className="flex items-center gap-1 text-sm font-bold tabular-nums text-orange-700 dark:text-orange-400">
            {supplierBalances ? formatRupees(payable) : '…'}
            <ChevronRight className="h-4 w-4 text-slate-400" />
          </span>
        </Link>
      </section>

      {/* Last 7 days by entry date — "today" alone is nearly always empty. */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-500 dark:text-slate-400">Last 7 days</h3>
          <span className="text-xs text-slate-400">
            {formatShortDate(weekFrom)} – {formatShortDate(today)}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Sold" value={work ? `${formatQty(Math.round(work.soldKg))} kg` : '…'} />
          <Stat label="Made" value={work ? `${formatQty(Math.round(work.producedKg))} kg` : '…'} />
          <Stat label="Billed" value={money ? formatRupees(money.totalDue) : '…'} />
          <Stat label="Collected" value={money ? formatRupees(money.totalReceived) : '…'} />
        </div>
      </section>

      {negative.length > 0 && (
        <Link
          to="/reports?tab=stock"
          className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-4 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:hover:bg-red-950/70"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 text-red-600 dark:text-red-500" />
          <p className="min-w-0 flex-1 text-sm text-red-900 dark:text-red-200">
            <span className="font-semibold">
              Stock below zero: {negative.map((g) => `${g.count} ${g.label}`).join(' · ')}
            </span>
            <span className="block text-xs text-red-800/80 dark:text-red-300/80">
              Usually a production or purchase entry that hasn't been made yet.
            </span>
          </p>
          <ChevronRight className="h-5 w-5 shrink-0 text-red-400" />
        </Link>
      )}

      {low.length > 0 && (
        <Link
          to="/reports?tab=stock"
          className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/40 dark:hover:bg-amber-950/70"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-500" />
          <p className="min-w-0 flex-1 text-sm font-medium text-amber-900 dark:text-amber-200">
            Running low: {low.map((g) => `${g.count} ${g.label}`).join(' · ')}
          </p>
          <ChevronRight className="h-5 w-5 shrink-0 text-amber-400" />
        </Link>
      )}

      <DashboardCurrentStock />

      {backupDue && (
        <Link
          to="/settings?section=backup"
          className="flex items-center gap-3 rounded-xl border border-sky-200 bg-sky-50 p-4 hover:bg-sky-100 dark:border-sky-900 dark:bg-sky-950/40 dark:hover:bg-sky-950/70"
        >
          <CloudUpload className="h-5 w-5 shrink-0 text-sky-600 dark:text-sky-400" />
          <p className="min-w-0 flex-1 text-sm font-medium text-sky-900 dark:text-sky-200">
            {backupDaysAgo === null
              ? 'No backup of your data yet — tap to save one to Google Drive'
              : `Last backup was ${backupDaysAgo} days ago — tap to save a new one`}
          </p>
          <ChevronRight className="h-5 w-5 shrink-0 text-sky-400" />
        </Link>
      )}

      {passbookId && (
        <Suspense fallback={null}>
          <CustomerPassbookModal
            open={passbookCustomer !== null}
            customer={passbookCustomer}
            onClose={() => setPassbookId(null)}
          />
        </Suspense>
      )}

      <PaymentReceivedModal
        key={paymentFor?.customer_id ?? 'pick'}
        open={paymentOpen}
        initialCustomer={paymentFor}
        onClose={() => setPaymentOpen(false)}
      />
    </div>
  )
}
