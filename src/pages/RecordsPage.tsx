import { useState } from 'react'
import {
  History,
  Pencil,
  SearchX,
  Trash2,
  Receipt,
  ChevronDown,
  ChevronUp,
  Layers,
  Download,
  Share2,
  CalendarClock,
  Undo2,
  Lock,
  SlidersHorizontal,
} from 'lucide-react'
import {
  useRecords,
  groupRecordsByTransaction,
  buildRecordsReport,
  describeRecord,
  describeRecordAmountText,
  RECORD_KIND_LABEL,
  rawPurchaseReturnedKg,
  purchaseMoney,
  purchasePriceText,
  type EntryRecord,
  type RecordKind,
  type RawPurchaseRecordRow,
  type SaleRecordRow,
  type GroupedTransaction,
} from '../hooks/useRecords'
import { useDeleteRecord, BilledSaleError } from '../hooks/useRecordMutations'
import { useBill } from '../hooks/useBills'
import { useBillPaymentStatuses } from '../hooks/useLedger'
import { Chip } from '../components/Chip'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { AmountKgPcs } from '../components/AmountKgPcs'
import { EditRecordModal } from './records/EditRecordModal'
import { ChangeEntriesDateModal } from './records/ChangeEntriesDateModal'
import { CreateBillModal } from '../components/CreateBillModal'
import { EditBillModal } from '../components/EditBillModal'
import { BillPdfModal } from '../components/BillPdfModal'
import { ReturnPurchaseModal } from '../components/ReturnPurchaseModal'
import { useToast } from '../lib/toast'
import {
  formatDateLabel,
  todayISODate,
  isoDateDaysAgo,
  clampRangeEnd,
  clampRangeStart,
  MAX_QUERY_RANGE_DAYS,
  isFutureISODate,
  FUTURE_DATE_MESSAGE,
  formatRangeLabel,
} from '../lib/date'
import { formatPipeProductLabel, piecesToKg, formatQty, formatRupees } from '../lib/format'
import { generateRecordsReportBlob } from '../lib/pdfGenerator'
import { LoadingState, EmptyState } from '../components/States'

const ALL_KINDS = Object.keys(RECORD_KIND_LABEL) as RecordKind[]

const KIND_BADGE: Record<RecordKind, string> = {
  production: 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
  sale: 'bg-green-100 text-green-700 dark:bg-green-950/60 dark:text-green-300',
  recycling: 'bg-teal-100 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300',
  raw_material_purchase: 'bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300',
  scrap_purchase: 'bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300',
  factory_waste: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
  expense: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
}

/** Kinds whose Records cards offer "Change Date" for a whole session at once. */
const REDATABLE_KINDS: RecordKind[] = ['production', 'recycling']

const RANGE_PRESETS = [
  { label: 'Today', days: 0 },
  { label: 'Last 7 days', days: 6 },
  { label: 'Last 30 days', days: 29 },
]

export function RecordsPage() {
  const today = todayISODate()
  const [fromDate, setFromDate] = useState(isoDateDaysAgo(6))
  const [toDate, setToDate] = useState(today)
  const [kinds, setKinds] = useState<RecordKind[]>([])
  // Filters show open when Records opens; the user can still fold them away.
  const [filtersOpen, setFiltersOpen] = useState(true)

  const [editing, setEditing] = useState<EntryRecord | null>(null)
  const [returning, setReturning] = useState<RawPurchaseRecordRow | null>(null)
  const [deleting, setDeleting] = useState<EntryRecord | null>(null)
  const [changingDate, setChangingDate] = useState<{
    date: string
    candidates: EntryRecord[]
    initialSelectedIds: string[]
  } | null>(null)
  const [sharing, setSharing] = useState(false)

  // Track collapsed groups (true = collapsed)
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})

  // Billing state
  const [createBillModalData, setCreateBillModalData] = useState<{
    saleEntryIds?: string[]
    entryDate?: string
    customerId?: string | null
    customerName?: string
    lines?: {
      pipeProductId?: string
      description: string
      weightKg: number
      quantityPcs?: number
    }[]
  } | null>(null)

  const [selectedBillId, setSelectedBillId] = useState<string | null>(null)
  const [editingBillId, setEditingBillId] = useState<string | null>(null)
  const { data: activeViewBill } = useBill(selectedBillId)
  const { data: activeEditBill } = useBill(editingBillId)

  const { data: recordsResult, isLoading } = useRecords({ fromDate, toDate, kinds })
  const deleteRecord = useDeleteRecord()
  const { showToast } = useToast()
  const { data: billStatuses } = useBillPaymentStatuses()

  const transactionGroups = groupRecordsByTransaction(recordsResult?.records ?? [])

  function toggleKind(kind: RecordKind) {
    setKinds((prev) => (prev.includes(kind) ? prev.filter((k) => k !== kind) : [...prev, kind]))
  }

  function applyPreset(days: number) {
    setFromDate(isoDateDaysAgo(days))
    setToDate(today)
  }

  function jumpToDay(date: string) {
    setFromDate(date)
    setToDate(date)
  }

  function toggleGroupCollapse(groupId: string, currentlyCollapsed: boolean) {
    setCollapsedGroups((prev) => ({ ...prev, [groupId]: !currentlyCollapsed }))
  }

  function handleDelete() {
    if (!deleting) return
    deleteRecord.mutate(
      { kind: deleting.kind, id: deleting.row.id },
      {
        onSuccess: () => {
          showToast(`${RECORD_KIND_LABEL[deleting.kind]} entry deleted`)
          setDeleting(null)
        },
        onError: (err) => {
          // A rule the database enforces (e.g. an expense booked by a salary
          // payment, which is only removed by voiding the payment) explains itself.
          const dbRule = (err as { code?: string } | null)?.code === 'P0001'
          showToast(err instanceof BilledSaleError || dbRule ? err.message : 'Could not delete entry', 'error')
        },
      },
    )
  }

  /** Opens Change Date listing every production / recycling entry on that
   *  day, with the clicked group pre-ticked — a session saved in two sittings
   *  lands in two groups, and both can be moved together. */
  function openChangeDate(date: string, dayGroups: GroupedTransaction[], group: GroupedTransaction) {
    setChangingDate({
      date,
      candidates: dayGroups.filter((g) => REDATABLE_KINDS.includes(g.kind)).flatMap((g) => g.items),
      initialSelectedIds: group.items.map((i) => i.row.id),
    })
  }

  function handleCreateBillForGroup(group: GroupedTransaction) {
    const saleRows = group.items.map((i) => i.row as SaleRecordRow)
    const saleEntryIds = saleRows.map((s) => s.id)
    const lines = saleRows.map((s) => {
      const p = s.pipe_products
      const label = p ? formatPipeProductLabel(p.diameter_inches, p.weight_kg) : 'Pipe Product'
      const kg = p ? piecesToKg(s.quantity, p.weight_kg) : 0
      return {
        pipeProductId: s.pipe_product_id,
        description: label,
        weightKg: kg,
        quantityPcs: s.quantity,
      }
    })

    const firstSale = saleRows[0]
    setCreateBillModalData({
      saleEntryIds,
      entryDate: group.date,
      customerId: firstSale?.customer_id || null,
      customerName: firstSale?.customers?.name || group.title || 'Cash Customer',
      lines,
    })
  }

  const isSingleDay = fromDate === toDate
  const isFiltered = kinds.length > 0 || fromDate !== isoDateDaysAgo(6) || toDate !== today
  const activePreset = RANGE_PRESETS.find((p) => fromDate === isoDateDaysAgo(p.days) && toDate === today)
  const filterSummary = `${activePreset ? activePreset.label : formatRangeLabel(fromDate, toDate)} · ${
    kinds.length === 0 ? 'All types' : kinds.map((k) => RECORD_KIND_LABEL[k]).join(', ')
  }`
  const entryCount = recordsResult?.records.length ?? 0
  const pdfDisabled = isLoading || entryCount === 0

  function resetFilters() {
    setKinds([])
    applyPreset(6)
  }

  /** The report for whatever the filters currently select, or null when the
   *  filters match nothing. */
  function buildPdf() {
    const records = recordsResult?.records ?? []
    if (records.length === 0) return null
    const kindsLabel =
      kinds.length === 0 ? 'All Types' : kinds.map((k) => RECORD_KIND_LABEL[k]).join(', ')
    return generateRecordsReportBlob(
      { ...buildRecordsReport(records), kindsLabel },
      formatRangeLabel(fromDate, toDate),
    )
  }

  function saveToDevice(url: string, filename: string) {
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  }

  function handleDownloadPdf() {
    try {
      const pdf = buildPdf()
      if (!pdf) {
        showToast('Nothing to download for these filters', 'error')
        return
      }
      saveToDevice(pdf.url, pdf.filename)
      URL.revokeObjectURL(pdf.url)
      showToast(`Downloaded ${pdf.filename}`)
    } catch {
      showToast('Could not generate the PDF', 'error')
    }
  }

  /** Hands the PDF to the phone's share sheet (WhatsApp, email, Drive…), and
   *  falls back to a plain download on desktop browsers without one. */
  async function handleSharePdf() {
    setSharing(true)
    let objectUrl: string | null = null
    try {
      const pdf = buildPdf()
      if (!pdf) {
        showToast('Nothing to share for these filters', 'error')
        return
      }
      objectUrl = pdf.url

      if (typeof navigator !== 'undefined' && 'share' in navigator && 'canShare' in navigator) {
        try {
          if (navigator.canShare({ files: [pdf.file] })) {
            await navigator.share({
              title: `Records — ${formatRangeLabel(fromDate, toDate)}`,
              files: [pdf.file],
            })
            return
          }
        } catch (err) {
          // A cancelled share sheet is not a failure — don't fall through to a
          // download the user didn't ask for.
          if ((err as { name?: string })?.name === 'AbortError') return
        }
      }

      saveToDevice(pdf.url, pdf.filename)
      showToast('PDF downloaded — attach it in WhatsApp or email')
    } catch {
      showToast('Could not generate the PDF', 'error')
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      setSharing(false)
    }
  }

  return (
    <div className="space-y-5 pb-4">
      <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Records</h2>

      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setFiltersOpen((v) => !v)}
          aria-expanded={filtersOpen}
          className="-m-1 flex min-h-[44px] w-[calc(100%+0.5rem)] items-center justify-between gap-3 rounded-lg p-1 text-left"
        >
          <span className="flex min-w-0 items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
            <span className="truncate text-sm font-semibold text-slate-800 dark:text-slate-200">{filterSummary}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-teal-700 dark:text-teal-400">
            {filtersOpen ? 'Hide' : 'Filters'}
            {filtersOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </span>
        </button>

        {filtersOpen && (
        <>
        <div className="flex flex-wrap gap-2">
          {RANGE_PRESETS.map((preset) => (
            <Chip
              key={preset.label}
              label={preset.label}
              selected={fromDate === isoDateDaysAgo(preset.days) && toDate === today}
              onClick={() => applyPreset(preset.days)}
            />
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
            <span className="mb-1 block">From</span>
            <input
              type="date"
              value={fromDate}
              max={toDate}
              onChange={(e) => {
                const next = e.target.value
                setFromDate(next)
                setToDate((prev) => clampRangeEnd(next, prev))
              }}
              className="min-h-[44px] min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-base sm:text-sm text-slate-900 outline-none focus:border-teal-500 focus:ring-1 focus:ring-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </label>
          <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
            <span className="mb-1 block">To</span>
            <input
              type="date"
              value={toDate}
              min={fromDate}
              max={today}
              onChange={(e) => {
                let next = e.target.value
                if (isFutureISODate(next)) {
                  showToast(FUTURE_DATE_MESSAGE, 'error')
                  next = today
                }
                setToDate(next)
                setFromDate((prev) => clampRangeStart(prev, next))
              }}
              className="min-h-[44px] min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-base sm:text-sm text-slate-900 outline-none focus:border-teal-500 focus:ring-1 focus:ring-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </label>
        </div>
        <p className="text-xs text-slate-400 dark:text-slate-500">
          Ranges are limited to {MAX_QUERY_RANGE_DAYS} days at a time.
        </p>
        </>
        )}
        {recordsResult?.truncated && (
          <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
            This range has a lot of activity — showing the most recent 1000 entries per type. Narrow
            the date range or type filter to see everything.
          </p>
        )}

        {filtersOpen && (
        <div>
          <span className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
            Type
          </span>
          <div className="flex flex-wrap gap-2">
            <Chip label="All" selected={kinds.length === 0} onClick={() => setKinds([])} />
            {ALL_KINDS.map((kind) => (
              <Chip
                key={kind}
                label={RECORD_KIND_LABEL[kind]}
                selected={kinds.includes(kind)}
                onClick={() => toggleKind(kind)}
              />
            ))}
          </div>
        </div>
        )}

        <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {entryCount === 0
              ? 'No entries in this selection.'
              : `${entryCount} ${entryCount === 1 ? 'entry' : 'entries'} · ${formatRangeLabel(fromDate, toDate)} · report is grouped day by day`}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={pdfDisabled}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-800/70"
            >
              <Download className="h-4 w-4" />
              Download PDF
            </button>
            <button
              type="button"
              onClick={handleSharePdf}
              disabled={pdfDisabled || sharing}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-teal-600 text-sm font-semibold text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Share2 className="h-4 w-4" />
              {sharing ? 'Preparing…' : 'Share PDF'}
            </button>
          </div>
        </div>
      </div>

      {isLoading && <LoadingState />}

      {!isLoading &&
        transactionGroups.length === 0 &&
        (isFiltered ? (
          <EmptyState
            icon={SearchX}
            title="No entries for these dates"
            hint="Choose more dates, or tap All under Type."
            actionLabel="Show All"
            onAction={resetFilters}
          />
        ) : (
          <EmptyState
            icon={History}
            title="No entries yet"
            hint="Once you log production, sales, purchases or recycling, they'll show up here to review or correct."
            actionLabel="Add your first production"
            actionTo="/production/add"
          />
        ))}

      <div className="space-y-6">
        {transactionGroups.map(([date, groups]) => (
          <div key={date}>
            <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-slate-200 pb-1.5 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300">
                {formatDateLabel(date)}
              </h3>
              {!isSingleDay && (
                <button
                  type="button"
                  onClick={() => jumpToDay(date)}
                  className="-mr-2 flex min-h-[44px] shrink-0 items-center rounded-lg px-2 text-xs font-medium text-teal-600 hover:bg-teal-50 dark:text-teal-400 dark:hover:bg-teal-950/40"
                >
                  View this day
                </button>
              )}
            </div>

            <div className="space-y-3 pt-1">
              {groups.map((group) => {
                const isMultiItem = group.items.length > 1
                // Multi-item groups default closed — the header total already
                // says what happened, and the customer/supplier/dealer it's
                // all under is right there too, so the line-by-line list is
                // opt-in detail rather than something to scroll past every time.
                const isCollapsed = isMultiItem ? (collapsedGroups[group.id] ?? true) : false
                const isSale = group.kind === 'sale'
                const saleBill = group.bill
                const isVoided = saleBill?.status === 'voided'

                return (
                  <div
                    key={group.id}
                    className={`rounded-xl border border-slate-200 bg-white shadow-sm transition-all dark:border-slate-800 dark:bg-slate-900 ${isVoided ? 'border-dashed opacity-70' : ''}`}
                  >
                    {/* Group Card Header */}
                    <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 sm:p-4">
                      <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${KIND_BADGE[group.kind]}`}
                        >
                          {RECORD_KIND_LABEL[group.kind]}
                        </span>

                        <span className="font-semibold text-slate-900 dark:text-slate-100 text-sm sm:text-base">
                          {group.title}
                        </span>

                        {isMultiItem && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                            <Layers className="h-3 w-3" />
                            {group.items.length} items
                          </span>
                        )}

                        {/* Bill Badges & Edit Bill Action on Sales Group */}
                        {isSale && (
                          saleBill ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setSelectedBillId(saleBill.id)}
                                className="inline-flex min-h-[44px] items-center gap-1 rounded-md bg-teal-100 px-2.5 py-1 font-mono text-xs font-bold text-teal-800 hover:bg-teal-200 dark:bg-teal-950/80 dark:text-teal-300 dark:hover:bg-teal-900"
                              >
                                <Receipt className="h-3.5 w-3.5" />
                                {saleBill.bill_number}
                              </button>
                              {saleBill.status === 'active' && billStatuses?.get(saleBill.id) && (
                                <span
                                  className={`rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
                                    billStatuses.get(saleBill.id)!.payment_status === 'paid'
                                      ? 'bg-green-100 text-green-700 dark:bg-green-950/60 dark:text-green-300'
                                      : billStatuses.get(saleBill.id)!.payment_status === 'partial'
                                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                        : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                                  }`}
                                >
                                  {billStatuses.get(saleBill.id)!.payment_status}
                                </span>
                              )}
                              {saleBill.status === 'voided' && (
                                <span className="rounded-md bg-slate-200 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                                  Cancelled
                                </span>
                              )}
                              {saleBill.status === 'active' && (
                                <button
                                  type="button"
                                  onClick={() => setEditingBillId(saleBill.id)}
                                  className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                  Edit Bill
                                </button>
                              )}
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleCreateBillForGroup(group)}
                              className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-teal-300 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300"
                            >
                              <Receipt className="h-3.5 w-3.5" />
                              + Create Bill
                            </button>
                          )
                        )}

                        {REDATABLE_KINDS.includes(group.kind) && (
                          <button
                            type="button"
                            onClick={() => openChangeDate(date, groups, group)}
                            className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          >
                            <CalendarClock className="h-3.5 w-3.5" />
                            Change Date
                          </button>
                        )}
                      </div>

                      {/* Header Right Side (Total + Expand Toggle) */}
                      <div className="flex items-center gap-3 shrink-0">
                        <div className={`text-right ${isVoided ? 'line-through decoration-slate-400' : ''}`}>
                          {group.totalAmount !== null ? (
                            <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                              {formatRupees(group.totalAmount)}
                            </span>
                          ) : group.totalPcs > 0 ? (
                            <AmountKgPcs kg={group.totalKg} pcs={group.totalPcs} />
                          ) : (
                            <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                              {formatQty(group.totalKg)} kg
                            </span>
                          )}
                          {group.totalMoney !== null && group.totalMoney > 0 && (
                            <span className="block text-sm font-semibold text-orange-700 dark:text-orange-400">
                              ₹{group.totalMoney.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                            </span>
                          )}
                        </div>

                        {isMultiItem && (
                          <button
                            type="button"
                            onClick={() => toggleGroupCollapse(group.id, isCollapsed)}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
                            aria-label="Toggle group items"
                          >
                            {isCollapsed ? (
                              <ChevronDown className="h-5 w-5" />
                            ) : (
                              <ChevronUp className="h-5 w-5" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Group Items Detail List */}
                    {(!isCollapsed || !isMultiItem) && (
                      <div className="border-t border-slate-100 bg-slate-50/50 p-2 sm:p-3 dark:border-slate-800/80 dark:bg-slate-950/40 rounded-b-xl space-y-1.5">
                        {group.items.map((item) => {
                          // Not itemSub: every item in a group already shares
                          // the same customer/supplier/dealer, which the
                          // group header names once — repeating it on each
                          // line was pure noise.
                          const { title: itemTitle, amount, amountKgPcs } = describeRecord(item)
                          const returnedKg =
                            item.kind === 'raw_material_purchase' ? rawPurchaseReturnedKg(item.row) : 0
                          const itemMoney = purchaseMoney(item)
                          // A billed sale line changes only through its bill —
                          // editing it here would move stock but leave the
                          // bill and the customer's due on the old figures.
                          const lockedByBill = item.kind === 'sale' && saleBill !== null

                          return (
                            <div
                              key={`${item.kind}:${item.row.id}`}
                              className="flex flex-wrap items-center justify-between gap-x-3 rounded-lg border border-slate-200/70 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
                            >
                              <div className="min-w-0 flex-1">
                                <span className="font-medium text-slate-800 dark:text-slate-200">
                                  {/* Purchases always name the material — the card heading is the supplier. */}
                                  {isMultiItem || itemMoney ? itemTitle : group.subtitle || itemTitle}
                                </span>

                                {returnedKg > 0 && (
                                  <p className="font-semibold text-orange-700 dark:text-orange-400">
                                    Returned {formatQty(returnedKg)} kg
                                  </p>
                                )}

                                {/* "Billed: <customer>" is written automatically on billed
                                    sales and only repeats the card's header. */}
                                {item.row.notes && !(lockedByBill && item.row.notes.startsWith('Billed: ')) && (
                                  <p className="truncate italic text-slate-400 dark:text-slate-500">
                                    {item.row.notes}
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                {/* A purchase's kg is in its price line below. */}
                                {!itemMoney && (
                                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                                    {amountKgPcs ? (
                                      <AmountKgPcs kg={amountKgPcs.kg} pcs={amountKgPcs.pcs} />
                                    ) : (
                                      amount
                                    )}
                                  </span>
                                )}

                                <div className="-mr-1 ml-1 flex items-center">
                                  {item.kind === 'raw_material_purchase' && (
                                    <button
                                      type="button"
                                      aria-label="Return to supplier"
                                      title="Return to supplier"
                                      onClick={() => setReturning(item.row)}
                                      className="flex h-11 w-11 items-center justify-center rounded-full text-slate-400 hover:bg-orange-50 hover:text-orange-600 dark:hover:bg-orange-950/50"
                                    >
                                      <Undo2 className="h-4 w-4" />
                                    </button>
                                  )}
                                  {lockedByBill ? (
                                    <span
                                      title={`On bill ${saleBill?.bill_number} — use Edit Bill`}
                                      aria-label={`On bill ${saleBill?.bill_number}`}
                                      className="flex h-11 w-11 items-center justify-center text-slate-300 dark:text-slate-600"
                                    >
                                      <Lock className="h-4 w-4" />
                                    </span>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        aria-label={`Edit ${RECORD_KIND_LABEL[item.kind]} entry`}
                                        onClick={() => setEditing(item)}
                                        className="flex h-11 w-11 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
                                      >
                                        <Pencil className="h-4 w-4" />
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`Delete ${RECORD_KIND_LABEL[item.kind]} entry`}
                                        onClick={() => setDeleting(item)}
                                        className="flex h-11 w-11 items-center justify-center rounded-full text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>

                              {/* Full width, so it isn't squeezed beside the buttons. */}
                              {itemMoney && (
                                <p className="w-full pb-0.5 text-slate-500 dark:text-slate-400">{purchasePriceText(itemMoney)}</p>
                              )}
                            </div>
                          )
                        })}
                        {isSale && saleBill && (
                          <p className="flex items-start gap-1.5 px-1 pt-1 text-xs text-slate-500 dark:text-slate-400">
                            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>
                              {saleBill.status === 'active'
                                ? `To change or remove these pipes, use Edit Bill — that keeps stock, bill ${saleBill.bill_number} and the customer's due in step.`
                                : `Bill ${saleBill.bill_number} is cancelled — its pipes are back in stock and the customer does not owe it.`}
                            </span>
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>

      <EditRecordModal record={editing} onClose={() => setEditing(null)} />

      <ReturnPurchaseModal purchase={returning} onClose={() => setReturning(null)} />

      {changingDate && (
        <ChangeEntriesDateModal
          date={changingDate.date}
          candidates={changingDate.candidates}
          initialSelectedIds={changingDate.initialSelectedIds}
          onClose={() => setChangingDate(null)}
        />
      )}

      <CreateBillModal
        open={createBillModalData !== null}
        onClose={() => setCreateBillModalData(null)}
        initialData={createBillModalData ?? undefined}
      />

      <BillPdfModal
        open={selectedBillId !== null}
        bill={activeViewBill ?? null}
        onClose={() => setSelectedBillId(null)}
        onEditBill={(b) => setEditingBillId(b.id)}
      />

      <EditBillModal
        open={editingBillId !== null}
        bill={activeEditBill ?? null}
        onClose={() => setEditingBillId(null)}
      />

      <ConfirmDialog
        open={deleting !== null}
        title={`Delete ${deleting ? RECORD_KIND_LABEL[deleting.kind] : ''}?`}
        message={
          deleting
            ? `Are you sure you want to delete this ${RECORD_KIND_LABEL[deleting.kind]} entry (${describeRecordAmountText(deleting)})? This will reverse the stock adjustments made by this entry.${
                deleting.kind === 'raw_material_purchase' && rawPurchaseReturnedKg(deleting.row) > 0
                  ? ` Its ${formatQty(rawPurchaseReturnedKg(deleting.row))} kg of returns will be removed too.`
                  : ''
              }`
            : ''
        }
        confirmLabel="Delete"
        danger
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  )
}
