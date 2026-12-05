import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { Modal } from '../../components/Modal'
import { RecordPaymentModal } from '../../components/RecordPaymentModal'
import { useCustomerLedgerBalances, type CustomerLedgerBalance } from '../../hooks/useLedger'
import { formatRupees } from '../../lib/format'

/**
 * "Payment Received" straight from Home: pick the customer, then the usual
 * payment form. Customers who owe money come first, biggest balance on top —
 * that's who pays. Recording a payment is the second most common thing done
 * in the app, and used to sit four taps deep (More → Ledger → customer →
 * Record Payment).
 */
export function PaymentReceivedModal({
  open,
  onClose,
  initialCustomer = null,
}: {
  open: boolean
  onClose: () => void
  /** Skip the picker and go straight to the form for this customer. */
  initialCustomer?: CustomerLedgerBalance | null
}) {
  const { data: balances } = useCustomerLedgerBalances()
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<CustomerLedgerBalance | null>(null)
  const customer = picked ?? initialCustomer

  const list = useMemo(() => {
    const q = search.trim().toLowerCase()
    return [...(balances ?? [])]
      .filter((c) => !q || c.name.toLowerCase().includes(q) || (c.phone ?? '').includes(q))
      .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name))
  }, [balances, search])

  function close() {
    setPicked(null)
    setSearch('')
    onClose()
  }

  if (!open) return null

  if (customer) {
    return (
      <RecordPaymentModal
        open
        onClose={close}
        customerId={customer.customer_id}
        customerName={customer.name}
        outstandingBalance={Math.max(customer.balance, 0)}
      />
    )
  }

  return (
    <Modal title="Payment Received — From Whom?" open onClose={close}>
      <div className="space-y-3">
        <label className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 dark:border-slate-700 dark:bg-slate-900">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer or phone"
            className="min-h-[44px] w-full bg-transparent text-base text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100"
          />
        </label>
        <ul className="max-h-[55vh] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
          {list.map((c) => (
            <li key={c.customer_id}>
              <button
                type="button"
                onClick={() => setPicked(c)}
                className="flex min-h-[52px] w-full items-center justify-between gap-3 px-1 text-left hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <span className="min-w-0 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {c.name}
                </span>
                <span
                  className={`shrink-0 text-sm tabular-nums ${
                    c.balance > 0
                      ? 'font-bold text-red-600 dark:text-red-400'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {c.balance > 0 ? `owes ${formatRupees(c.balance)}` : c.balance < 0 ? 'advance' : 'settled'}
                </span>
              </button>
            </li>
          ))}
          {list.length === 0 && (
            <li className="py-6 text-center text-sm text-slate-400">No customer matches “{search}”.</li>
          )}
        </ul>
      </div>
    </Modal>
  )
}
