import jsPDF from 'jspdf'
import type { BillLineItem, BillRow } from '../hooks/useBills'
import type { CustomerLedgerBalance, PassbookEntry, CustomerLedgerPeriodData } from '../hooks/useLedger'
import {
  supplierPaymentModeText,
  type SupplierLedgerBalance,
  type SupplierPassbookEntry,
  type SupplierLedgerPeriodData,
} from '../hooks/useSupplierLedger'
import type { RecordKind } from '../hooks/useRecords'
import type { ProductionCostReport } from '../hooks/useProductionCost'
import {
  costPerKgProduced,
  costBreakdown,
  myCostSummary,
  materialCostPerKg,
  runningCostPerKg,
  yieldPercent,
  type CostBreakdown,
  type CostPartKey,
  type MyCosts,
  type StockCheckPeriod,
} from '../hooks/useStockChecks'
import { formatInvoiceDate, formatStatementDate, todayISODate } from './date'
import { formatPipeProductLabel } from './format'
import { LOGO_ASPECT, LOGO_DATA_URL } from './pdfLogo'
import { pdfCompany as company } from './pdfCompany'

/* ==========================================================================
 * Bill PDF — compact two-copy A4 layout
 *
 * One A4 sheet carries two identical invoices, top and bottom half, so the
 * page can be cut once across the middle and both halves are a complete,
 * self-contained bill (one for the customer, one for the office).
 *
 * This is a purpose-built print template, not the old full-page invoice
 * scaled down: everything that only made sense on a full sheet is gone
 * (amount-in-words block, boxed address cards, tall signature area, footer
 * blurbs) so what's left is the information actually needed on a physical
 * bill at a readable size.
 * ========================================================================== */

type Rgb = readonly [number, number, number]

const NAVY: Rgb = [15, 31, 69]
const RED: Rgb = [210, 31, 31]
const DARK_TEXT: Rgb = [30, 41, 59]
const MUTED_TEXT: Rgb = [100, 116, 139]
const BAND_BG: Rgb = [235, 242, 250]
const ROW_ALT_BG: Rgb = [243, 246, 250]
const BORDER_GRAY: Rgb = [214, 222, 233]

const GREEN: Rgb = [21, 128, 61]
const AMBER: Rgb = [180, 83, 9]

function drawLogo(doc: jsPDF, x: number, y: number, width: number): number {
  const height = width * LOGO_ASPECT
  doc.addImage(LOGO_DATA_URL, 'JPEG', x, y, width, height, 'sai-ganga-logo', 'FAST')
  return height
}

const PAGE_W = 210
const PAGE_H = 297
const MARGIN_X = 10
const MARGIN_Y = 8
/** Blank strip around the cut line so scissors don't clip either copy. */
const CUT_GUTTER = 7
const COPY_H = (PAGE_H - MARGIN_Y * 2 - CUT_GUTTER) / 2

/** Vertical cost of everything in a copy that isn't an item row. */
const HEAD_H = 15
/**
 * Meta block depth. Grows only when the address actually wraps to a second
 * line — a fixed two-line allowance would push every bill's table down and
 * cost a row of items on sheets where the address fits on one line.
 */
const META_H_BASE = 13.5
const META_H_PER_EXTRA_LINE = 4
const THEAD_H = 5.8
const QTY_BAND_H = 5.6
const SUM_ROW_H = 4.6
const GRAND_H = 8.6
const FOOT_H = 5.5

/** Width available to the customer name / address column. */
const META_TEXT_W = 100
/** Address is capped at two lines; the full address lives in the app. */
const ADDR_MAX_LINES = 2

/** Rows breathe at MAX; they tighten toward MIN as the item count grows. */
const ROW_H_MAX = 5.6
const ROW_H_MIN = 4

const COL = {
  sl: MARGIN_X + 3,
  desc: MARGIN_X + 8,
  qty: MARGIN_X + 98,
  kg: MARGIN_X + 123,
  rate: MARGIN_X + 148,
  amount: PAGE_W - MARGIN_X - 2,
} as const

const money = (n: number | null | undefined) =>
  (n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const num = (n: number | null | undefined) =>
  (n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })

/**
 * line_items is a jsonb column, so depending on how the row was fetched it can
 * arrive already parsed or still a string — EditBillModal guards the same way.
 * A malformed value must not take the whole PDF down.
 */
function normalizeLineItems(raw: unknown): BillLineItem[] {
  let items: unknown = raw
  if (typeof items === 'string') {
    try {
      items = JSON.parse(items)
    } catch {
      return []
    }
  }
  return Array.isArray(items) ? (items as BillLineItem[]) : []
}

type SummaryLine = { label: string; value: string }

function summaryLinesFor(bill: BillRow): SummaryLine[] {
  const lines: SummaryLine[] = [
    { label: 'Subtotal', value: `Rs. ${money(bill.subtotal ?? bill.grand_total)}` },
  ]
  if ((bill.discount ?? 0) > 0) {
    lines.push({ label: 'Discount', value: `- Rs. ${money(bill.discount)}` })
  }
  if ((bill.tax ?? 0) > 0) {
    lines.push({ label: 'Tax / GST', value: `+ Rs. ${money(bill.tax)}` })
  }
  if ((bill.transport_charges ?? 0) > 0) {
    lines.push({ label: 'Transport', value: `+ Rs. ${money(bill.transport_charges)}` })
  }
  return lines
}

type CopyOptions = {
  /** Items to print in this copy (a slice, when a bill needs more than one sheet). */
  items: BillLineItem[]
  /** Whole-bill quantity totals — shown only on the sheet carrying the totals. */
  totalPcs: number
  totalKg: number
  summary: SummaryLine[]
  rowH: number
  /** False on a continuation sheet, where the money totals come later. */
  showTotals: boolean
  /** e.g. "Sheet 1 of 2", or null for a single-sheet bill. */
  sheetLabel: string | null
  /** Index of this copy's first item within the whole bill, for row numbering. */
  startIndex: number
  /** Pre-wrapped address lines and the meta depth they imply — measured once
   *  so every copy and the row-capacity maths agree on where the table starts. */
  addrLines: string[]
  metaH: number
}

/**
 * Largest of `sizes` at which `text` fits `maxW` on one line. Used for the
 * customer name: a long trading name would otherwise be cut mid-word, and
 * losing "… Pvt Ltd" off a bill is not acceptable. Assumes the caller has
 * already selected the font family/style.
 */
function fitFontSize(doc: jsPDF, text: string, maxW: number, sizes: number[]): number {
  for (const size of sizes) {
    doc.setFontSize(size)
    if (doc.getTextWidth(text) <= maxW) return size
  }
  return sizes[sizes.length - 1]
}

/** Address as it will be drawn: wrapped to the meta column, capped at 2 lines. */
function wrapAddress(doc: jsPDF, address: string | null): string[] {
  if (!address?.trim()) return []
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  return (doc.splitTextToSize(address, META_TEXT_W) as string[]).slice(0, ADDR_MAX_LINES)
}

/** Draws one complete invoice into a half-page starting at `top`. */
function drawInvoiceCopy(doc: jsPDF, bill: BillRow, top: number, opts: CopyOptions): void {
  const contentWidth = PAGE_W - MARGIN_X * 2
  const isVoided = bill.status === 'voided'
  let y = top

  // ---------------------------------------------------------------- header
  // Logo on the left, the INVOICE badge on the right. No address, phone or
  // GSTIN — the owner wants none of those on any PDF.
  const logoH = drawLogo(doc, MARGIN_X, y, 46)

  // A voided bill must be unmistakable on paper, so it takes over the badge.
  const badgeLabel = isVoided ? 'CANCELLED' : 'INVOICE'
  const badgeW = isVoided ? 28 : 22
  const badgeH = 6.4
  const badgeX = PAGE_W - MARGIN_X - badgeW
  doc.setFillColor(...(isVoided ? RED : NAVY))
  doc.rect(badgeX, y + 0.4, badgeW, badgeH, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.5)
  doc.setTextColor(255, 255, 255)
  doc.text(badgeLabel, badgeX + badgeW / 2, y + 4.8, { align: 'center' })

  if (opts.sheetLabel) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(...MUTED_TEXT)
    doc.text(opts.sheetLabel, PAGE_W - MARGIN_X, y + 10.6, { align: 'right' })
  }

  y += Math.max(logoH, 11.5) + 1.6
  doc.setFillColor(...NAVY)
  doc.rect(MARGIN_X, y, contentWidth, 0.8, 'F')
  doc.setFillColor(...RED)
  doc.rect(MARGIN_X, y + 0.8, contentWidth, 0.4, 'F')
  y += 1.2

  // ------------------------------------------------------------------ meta
  // Two plain columns instead of the old bordered cards — same information,
  // roughly a third of the height.
  const metaTop = y + 4
  const rightColX = MARGIN_X + 112

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(6.8)
  doc.setTextColor(...RED)
  doc.text('BILL TO', MARGIN_X, metaTop)
  doc.text('INVOICE DETAILS', rightColX, metaTop)

  const customerName = bill.customer_name || 'Cash Customer'
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(fitFontSize(doc, customerName, META_TEXT_W, [9.5, 9, 8.5, 8, 7.6]))
  doc.setTextColor(...NAVY)
  doc.text(doc.splitTextToSize(customerName, META_TEXT_W)[0], MARGIN_X, metaTop + 4.6)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(...DARK_TEXT)
  opts.addrLines.forEach((line, i) => {
    doc.text(line, MARGIN_X, metaTop + 8.9 + i * 3.3)
  })

  const metaRow = (label: string, value: string, offsetY: number) => {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.8)
    doc.setTextColor(...MUTED_TEXT)
    doc.text(label, rightColX, metaTop + offsetY)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.6)
    doc.setTextColor(...NAVY)
    doc.text(value, rightColX + 22, metaTop + offsetY)
  }

  metaRow('Invoice No', bill.bill_number, 4.6)
  metaRow('Date', formatInvoiceDate(bill.bill_date), 8.9)

  y = top + HEAD_H + opts.metaH

  // ----------------------------------------------------------- items table
  doc.setFillColor(...NAVY)
  doc.rect(MARGIN_X, y, contentWidth, THEAD_H, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(6.8)
  doc.setTextColor(255, 255, 255)
  const headBase = y + THEAD_H - 1.9
  doc.text('#', COL.sl, headBase)
  doc.text('ITEM DESCRIPTION', COL.desc, headBase)
  doc.text('QTY', COL.qty, headBase, { align: 'right' })
  doc.text('WEIGHT', COL.kg, headBase, { align: 'right' })
  doc.text('RATE/KG', COL.rate, headBase, { align: 'right' })
  doc.text('AMOUNT', COL.amount, headBase, { align: 'right' })
  y += THEAD_H

  const { rowH } = opts
  const descWidth = COL.qty - COL.desc - 5
  opts.items.forEach((item, i) => {
    if (i % 2 === 1) {
      doc.setFillColor(...ROW_ALT_BG)
      doc.rect(MARGIN_X, y, contentWidth, rowH, 'F')
    }

    const base = y + rowH - (rowH >= 5 ? 1.8 : 1.4)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(rowH >= 5 ? 7.8 : 7)
    doc.setTextColor(...DARK_TEXT)

    doc.text(String(opts.startIndex + i + 1), COL.sl, base)
    doc.text(
      doc.splitTextToSize(item.description || 'Pipe Product', descWidth)[0],
      COL.desc,
      base,
    )
    doc.text(item.quantity_pcs != null ? `${num(item.quantity_pcs)} pcs` : '-', COL.qty, base, {
      align: 'right',
    })
    doc.text(`${num(item.weight_kg)} kg`, COL.kg, base, { align: 'right' })
    doc.text(money(item.price_per_kg), COL.rate, base, { align: 'right' })

    doc.setFont('helvetica', 'bold')
    doc.setTextColor(...NAVY)
    doc.text(money(item.amount), COL.amount, base, { align: 'right' })

    doc.setDrawColor(...BORDER_GRAY)
    doc.setLineWidth(0.15)
    doc.line(MARGIN_X, y + rowH, PAGE_W - MARGIN_X, y + rowH)

    y += rowH
  })

  if (!opts.showTotals) {
    doc.setFont('helvetica', 'bolditalic')
    doc.setFontSize(7.5)
    doc.setTextColor(...MUTED_TEXT)
    doc.text('Continued on next sheet...', COL.amount, y + 4.4, { align: 'right' })
    return
  }

  // ------------------------------------------------------- quantity totals
  doc.setFillColor(...BAND_BG)
  doc.rect(MARGIN_X, y, contentWidth, QTY_BAND_H, 'F')
  doc.setDrawColor(...BORDER_GRAY)
  doc.setLineWidth(0.25)
  doc.rect(MARGIN_X, y, contentWidth, QTY_BAND_H, 'S')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  doc.setTextColor(...NAVY)
  doc.text('TOTAL', COL.desc, y + QTY_BAND_H - 1.8)
  if (opts.totalPcs > 0) {
    doc.text(`${num(opts.totalPcs)} pcs`, COL.qty, y + QTY_BAND_H - 1.8, { align: 'right' })
  }
  doc.text(`${num(opts.totalKg)} kg`, COL.kg, y + QTY_BAND_H - 1.8, { align: 'right' })
  y += QTY_BAND_H + 2

  // -------------------------------------------------------- money summary
  const sumWidth = 66
  const sumX = PAGE_W - MARGIN_X - sumWidth

  opts.summary.forEach((line) => {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.8)
    doc.setTextColor(...DARK_TEXT)
    doc.text(line.label, sumX, y + SUM_ROW_H - 1.5)
    doc.text(line.value, COL.amount, y + SUM_ROW_H - 1.5, { align: 'right' })
    y += SUM_ROW_H
  })

  doc.setFillColor(...NAVY)
  doc.rect(sumX, y, sumWidth, GRAND_H, 'F')
  doc.setFillColor(...RED)
  doc.rect(sumX, y, 1.8, GRAND_H, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.setTextColor(255, 255, 255)
  doc.text('GRAND TOTAL', sumX + 4.5, y + GRAND_H - 2.9)
  doc.text(`Rs. ${money(bill.grand_total)}`, COL.amount, y + GRAND_H - 2.9, { align: 'right' })

  // Notes sit beside the summary block, in the space it leaves free.
  if (bill.notes) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(...MUTED_TEXT)
    const noteWidth = sumX - MARGIN_X - 6
    doc.text(doc.splitTextToSize(bill.notes, noteWidth)[0], MARGIN_X, y - 1)
  }

  // ---------------------------------------------------------------- footer
  // Flows directly under the total rather than being pinned to the bottom of
  // the half: pinning it left a dead gap mid-invoice on a short bill. Any
  // slack now collects below the footer, reading as margin instead of a hole.
  const footBase = Math.min(y + GRAND_H + 4.2, top + COPY_H - 1.5)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(6.5)
  doc.setTextColor(...MUTED_TEXT)
  doc.text('Computer-generated invoice. Thank you for your business!', MARGIN_X, footBase)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  doc.setTextColor(...NAVY)
  doc.text(`For ${company.businessName}`, COL.amount, footBase, { align: 'right' })
}

export function generateBillPdfDoc(bill: BillRow): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })

  const allItems = normalizeLineItems(bill.line_items)
  const summary = summaryLinesFor(bill)

  const totalPcs = allItems.reduce((sum, i) => sum + (i.quantity_pcs ?? 0), 0)
  const totalKg = allItems.reduce((sum, i) => sum + (i.weight_kg ?? 0), 0)

  const addrLines = wrapAddress(doc, bill.customer_address)
  // The customer is printed by name and address only — no phone number.
  const metaH = META_H_BASE + Math.max(0, addrLines.length - 1) * META_H_PER_EXTRA_LINE

  // Space left for item rows once the fixed sections are accounted for. The
  // totals overhead is charged to every sheet (not just the last) so each
  // sheet holds the same number of rows and the cut line never moves.
  const overhead =
    HEAD_H + metaH + THEAD_H + QTY_BAND_H + summary.length * SUM_ROW_H + GRAND_H + FOOT_H
  const itemsSpace = COPY_H - overhead
  const perSheet = Math.max(1, Math.floor(itemsSpace / ROW_H_MIN))

  // An empty bill still prints as a valid (zero-item) invoice rather than
  // producing a blank page.
  const sheets: BillLineItem[][] = []
  for (let i = 0; i < allItems.length; i += perSheet) {
    sheets.push(allItems.slice(i, i + perSheet))
  }
  if (sheets.length === 0) sheets.push([])

  sheets.forEach((sheetItems, sheetIndex) => {
    if (sheetIndex > 0) doc.addPage()

    const isLastSheet = sheetIndex === sheets.length - 1
    const rowH = sheetItems.length
      ? Math.min(ROW_H_MAX, Math.max(ROW_H_MIN, itemsSpace / sheetItems.length))
      : ROW_H_MAX

    const opts: CopyOptions = {
      items: sheetItems,
      totalPcs,
      totalKg,
      summary,
      rowH,
      showTotals: isLastSheet,
      sheetLabel: sheets.length > 1 ? `Sheet ${sheetIndex + 1} of ${sheets.length}` : null,
      startIndex: sheetIndex * perSheet,
      addrLines,
      metaH,
    }

    // Two identical copies: top half and bottom half of the same sheet.
    drawInvoiceCopy(doc, bill, MARGIN_Y, opts)
    drawInvoiceCopy(doc, bill, MARGIN_Y + COPY_H + CUT_GUTTER, opts)

    // Cut guide dead-centre, in the gutter between the two copies.
    const cutY = MARGIN_Y + COPY_H + CUT_GUTTER / 2
    doc.setDrawColor(...BORDER_GRAY)
    doc.setLineWidth(0.3)
    doc.setLineDashPattern([1.6, 1.6], 0)
    doc.line(MARGIN_X, cutY, PAGE_W - MARGIN_X, cutY)
    doc.setLineDashPattern([], 0)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6)
    doc.setTextColor(...MUTED_TEXT)
    doc.text('cut here', PAGE_W / 2, cutY - 1.2, { align: 'center' })
  })

  return doc
}

export function generateBillPdfBlob(bill: BillRow): {
  blob: Blob
  file: File
  filename: string
  url: string
} {
  const doc = generateBillPdfDoc(bill)
  const filename = `Bill_${bill.bill_number.replace(/[^a-zA-Z0-9_-]/g, '')}.pdf`
  const blob = doc.output('blob')
  const file = new File([blob], filename, { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)

  return { blob, file, filename, url }
}

const CUSTOMER_PAYMENT_APP: Record<string, string> = { phonepe: 'PhonePe', gpay: 'GPay', other: 'Other' }

function customerParticulars(entry: PassbookEntry): string {
  if (entry.bill_number) {
    return `Bill ${entry.bill_number}${entry.bill_total_kg ? ` - ${num(entry.bill_total_kg)} kg pipes` : ''}`
  }
  if (entry.type === 'due') return entry.note ? `Due - ${entry.note}` : 'Due added'
  const mode =
    entry.payment_mode === 'online'
      ? `Online${entry.payment_app ? ` (${CUSTOMER_PAYMENT_APP[entry.payment_app] ?? entry.payment_app})` : ''}`
      : entry.payment_mode === 'cash'
        ? 'Cash'
        : ''
  const base = entry.paid_to_party_name
    ? `Paid to ${entry.paid_to_party_name} (our supplier)`
    : 'Payment received'
  const withMode = mode ? `${base} - ${mode}` : base
  return entry.note ? `${withMode} - ${entry.note}` : withMode
}

/**
 * Customer account statement: every bill and payment, oldest first, with the
 * running balance in words (Due / Advance) — the page a customer is sent to
 * see what they owe and how it was arrived at.
 */
export function generateLedgerStatementDoc(
  customer: CustomerLedgerBalance,
  entries: PassbookEntry[],
  dateRange?: { fromDate: string; toDate: string } | null,
  openingBalance?: number,
): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const sortedAsc = [...entries].sort(
    (a, b) => a.entry_date.localeCompare(b.entry_date) || a.created_at.localeCompare(b.created_at),
  )
  const periodLabel = dateRange
    ? `${reportDate(dateRange.fromDate)} to ${reportDate(dateRange.toDate)}`
    : 'All Time'

  let y = drawReportHeader(doc, 'Account Statement', periodLabel)
  y = drawPartyBlock(doc, y, 'Statement for', customer.name)

  const billed = sortedAsc.filter((e) => e.type === 'due').reduce((sum, e) => sum + e.amount, 0)
  const received = sortedAsc.filter((e) => e.type === 'received').reduce((sum, e) => sum + e.amount, 0)
  const hasOpening = openingBalance !== undefined && Boolean(dateRange)
  const closing = sortedAsc.length
    ? sortedAsc[sortedAsc.length - 1].running_balance
    : hasOpening
      ? (openingBalance ?? 0)
      : customer.balance
  const closingText = customerBalanceText(closing)

  y = drawKeyFigures(doc, y, [
    ...(hasOpening ? [{ label: 'Opening balance', value: customerBalanceText(openingBalance ?? 0), tone: 'gray' as const }] : []),
    { label: 'Bills', value: rs(billed), tone: 'red', note: `${sortedAsc.filter((e) => e.type === 'due').length} entries` },
    { label: 'Payments received', value: rs(received), tone: 'green', note: `${sortedAsc.filter((e) => e.type === 'received').length} entries` },
    {
      label: closing > 0.004 ? 'Balance due' : closing < -0.004 ? 'Advance with us' : 'Balance',
      value: closing > 0.004 || closing < -0.004 ? rs(Math.abs(closing)) : 'Fully Paid',
      tone: closing > 0.004 ? 'red' : closing < -0.004 ? 'green' : 'navy',
    },
  ])

  const rows: string[][] = []
  if (hasOpening && dateRange) {
    rows.push([reportDate(dateRange.fromDate), 'Opening balance', '', '', customerBalanceText(openingBalance ?? 0)])
  }
  for (const entry of sortedAsc) {
    rows.push([
      reportDate(entry.entry_date),
      customerParticulars(entry),
      entry.type === 'due' ? money(entry.amount) : '',
      entry.type === 'received' ? money(entry.amount) : '',
      customerBalanceText(entry.running_balance),
    ])
  }

  y = drawSectionTitle(doc, y, 'Transactions')
  y = drawReportTable(
    doc,
    y,
    [
      { header: 'DATE', x: 2 },
      { header: 'PARTICULARS', x: 22, width: 86 },
      { header: 'BILL AMOUNT', x: 132, align: 'right', color: () => RED },
      { header: 'RECEIVED', x: 156, align: 'right', color: () => GREEN },
      { header: 'BALANCE', x: 184, align: 'right', bold: true, color: balanceTone },
    ],
    rows,
    'No transactions in this period.',
    sortedAsc.length ? ['', 'TOTAL', money(billed), money(received), closingText] : undefined,
  )

  y = drawNote(
    doc,
    y + 1,
    'Bill Amount is added to the balance; Received is taken off. "Due" is money still to be paid to us; "Advance" is extra paid, used for the next bill.',
  )

  drawSummaryBlock(
    doc,
    y,
    [
      ...(hasOpening ? [{ label: 'Opening balance', value: customerBalanceText(openingBalance ?? 0) }] : []),
      { label: '+ Bills', value: rs(billed) },
      { label: '- Payments received', value: rs(received) },
    ],
    {
      label: closing > 0.004 ? 'BALANCE DUE' : closing < -0.004 ? 'ADVANCE' : 'BALANCE',
      value: closing > 0.004 || closing < -0.004 ? rs(Math.abs(closing)) : 'Fully Paid',
    },
  )

  return finishReport(doc)
}

export function generateLedgerStatementBlob(
  customer: CustomerLedgerBalance,
  entries: PassbookEntry[],
  dateRange?: { fromDate: string; toDate: string } | null,
  openingBalance?: number,
): { blob: Blob; file: File; filename: string; url: string } {
  const doc = generateLedgerStatementDoc(customer, entries, dateRange, openingBalance)
  const rangePart = dateRange ? `_${dateRange.fromDate}_to_${dateRange.toDate}` : '_All_Time'
  const filename = `Statement_${customer.name.replace(/[^a-zA-Z0-9_-]/g, '_')}${rangePart}.pdf`
  const blob = doc.output('blob')
  const file = new File([blob], filename, { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)

  return { blob, file, filename, url }
}

/* ==========================================================================
 * Business reports — Expense/Purchase and Sales
 *
 * Full-page A4 (unlike the two-copy invoice, which is a customer handout):
 * these are internal documents that get filed or shared with an accountant,
 * so they run long and paginate rather than being cut in half.
 * ========================================================================== */

const REPORT_MARGIN = 12
/** Lowest y any report content may reach — the page footer sits below it. */
const REPORT_BOTTOM = 279
const REPORT_W = PAGE_W - REPORT_MARGIN * 2

/** dd-mm-yyyy. The invoice's spelled-out date is too wide for a report table
 *  that carries a row per transaction — it ran into the next column. */
function reportDate(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}-${m}-${y}`
}

/** What every page of a report repeats: its title and the period it covers. */
type ReportContext = { title: string; periodLabel: string }
const reportContexts = new WeakMap<jsPDF, ReportContext>()

/**
 * First-page header: the logo on the left; the report's title, period and
 * generation date on the right; a navy-and-red rule beneath — the logo's own
 * colours. No address, phone or GSTIN on any PDF.
 */
function drawReportHeader(doc: jsPDF, title: string, periodLabel: string): number {
  reportContexts.set(doc, { title, periodLabel })
  const top = 10
  const logoH = drawLogo(doc, REPORT_MARGIN, top, 62)

  const infoY = top + logoH

  const right = PAGE_W - REPORT_MARGIN
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15)
  doc.setTextColor(...NAVY)
  doc.text(title.toUpperCase(), right, top + 6, { align: 'right' })
  doc.setFillColor(...RED)
  doc.rect(right - 28, top + 8.2, 28, 0.9, 'F')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(...DARK_TEXT)
  doc.text(periodLabel, right, top + 13.6, { align: 'right' })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(...MUTED_TEXT)
  doc.text(`Generated on ${reportDate(todayISODate())}`, right, top + 17.6, { align: 'right' })

  const ruleY = Math.max(infoY, top + 20.5) + 1
  doc.setFillColor(...NAVY)
  doc.rect(REPORT_MARGIN, ruleY, REPORT_W, 1, 'F')
  doc.setFillColor(...RED)
  doc.rect(REPORT_MARGIN, ruleY + 1, REPORT_W, 0.5, 'F')
  return ruleY + 5
}

/** Slim header for page 2 onwards: small logo, title and period on one line. */
function drawContinuationHeader(doc: jsPDF): number {
  const ctx = reportContexts.get(doc)
  const top = 9
  const logoH = drawLogo(doc, REPORT_MARGIN, top, 36)
  if (ctx) {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    doc.setTextColor(...NAVY)
    doc.text(ctx.title, PAGE_W - REPORT_MARGIN, top + 4.2, { align: 'right' })
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(...MUTED_TEXT)
    doc.text(`${ctx.periodLabel}  (continued)`, PAGE_W - REPORT_MARGIN, top + 8, { align: 'right' })
  }
  const ruleY = top + logoH + 2
  doc.setFillColor(...NAVY)
  doc.rect(REPORT_MARGIN, ruleY, REPORT_W, 0.6, 'F')
  return ruleY + 5
}

/** Starts a new page, with the continuation header, and returns the y to draw at. */
function newReportPage(doc: jsPDF): number {
  doc.addPage()
  return drawContinuationHeader(doc)
}

/** Moves to a new page when `needed` mm won't fit below `y`. */
function ensureSpace(doc: jsPDF, y: number, needed: number): number {
  return y + needed > REPORT_BOTTOM ? newReportPage(doc) : y
}

/**
 * Footer on every page, drawn once the page count is known: the shop's name
 * on the left, "Page x of y" on the right. Also used for the statements and
 * the bill-free documents, so every PDF ends the same way.
 */
function finishReport(doc: jsPDF): jsPDF {
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    const y = PAGE_H - 9
    doc.setDrawColor(...BORDER_GRAY)
    doc.setLineWidth(0.3)
    doc.line(REPORT_MARGIN, y - 4, PAGE_W - REPORT_MARGIN, y - 4)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.5)
    doc.setTextColor(...NAVY)
    doc.text(company.businessName, REPORT_MARGIN, y)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(...MUTED_TEXT)
    doc.text('Computer-generated report', PAGE_W / 2, y, { align: 'center' })
    doc.text(`Page ${i} of ${pages}`, PAGE_W - REPORT_MARGIN, y, { align: 'right' })
  }
  return doc
}

type Tone = 'navy' | 'red' | 'green' | 'gray'
const TONE: Record<Tone, Rgb> = { navy: NAVY, red: RED, green: GREEN, gray: MUTED_TEXT }

/** One headline number for the top of a report. */
type KeyFigure = { label: string; value: string; tone?: Tone; note?: string }

/**
 * The figures someone opens the report for, as a row of boxes right under
 * the header — so the answer is on top instead of at the end of the tables.
 */
function drawKeyFigures(doc: jsPDF, y: number, figures: KeyFigure[]): number {
  if (figures.length === 0) return y
  const gap = 3
  const boxW = (REPORT_W - gap * (figures.length - 1)) / figures.length
  const boxH = figures.some((f) => f.note) ? 17 : 14.5
  figures.forEach((f, i) => {
    const x = REPORT_MARGIN + i * (boxW + gap)
    const color = TONE[f.tone ?? 'navy']
    doc.setFillColor(...BAND_BG)
    doc.rect(x, y, boxW, boxH, 'F')
    doc.setFillColor(...color)
    doc.rect(x, y, 1.4, boxH, 'F')

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(6.8)
    doc.setTextColor(...MUTED_TEXT)
    doc.text(f.label.toUpperCase(), x + 4, y + 4.8)

    doc.setFontSize(fitFontSize(doc, f.value, boxW - 6, [13, 12, 11, 10, 9]))
    // Grey marks a secondary figure: grey bar, but the number stays readable.
    doc.setTextColor(...(f.tone === 'gray' ? DARK_TEXT : color))
    doc.text(f.value, x + 4, y + 11)

    if (f.note) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(6.8)
      doc.setTextColor(...MUTED_TEXT)
      doc.text(fitToWidth(doc, f.note, boxW - 6), x + 4, y + 15)
    }
  })
  return y + boxH + 3
}

/** A short line of explanation under the header (what the figures mean). */
function drawNote(doc: jsPDF, y: number, text: string): number {
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(7.6)
  doc.setTextColor(...MUTED_TEXT)
  const lines = doc.splitTextToSize(text, REPORT_W) as string[]
  lines.forEach((line, i) => doc.text(line, REPORT_MARGIN, y + 3 + i * 3.6))
  return y + 3 + lines.length * 3.6
}

type ReportColumn = {
  header: string
  /** x offset from the left margin. */
  x: number
  align?: 'left' | 'right'
  width?: number
  /** Colour for a cell's text — e.g. red for what was billed, green for what was paid. */
  color?: (cell: string, row: string[]) => Rgb | undefined
  bold?: boolean
}

/**
 * One line of `text` that fits `width`, ending in "..." when the value was
 * longer. Cutting silently made a long trading name read as a different,
 * shorter one; the ellipsis says the name continues. Assumes the caller has
 * already set the font it will draw with.
 */
function fitToWidth(doc: jsPDF, text: string, width: number): string {
  const lines = doc.splitTextToSize(text, width) as string[]
  if (lines.length <= 1) return lines[0] ?? ''

  let candidate = lines[0]
  while (candidate.length > 1 && doc.getTextWidth(`${candidate}...`) > width) {
    candidate = candidate.slice(0, -1)
  }
  return `${candidate.trimEnd()}...`
}

const TABLE_HEAD_H = 7
const TABLE_ROW_H = 6.6

/** Shared table renderer for every report, so they stay visually identical
 *  and none has to reimplement paging, banding, or header repetition. A
 *  `totalRow` is drawn bold on a tinted band, closing the table. */
function drawReportTable(
  doc: jsPDF,
  startY: number,
  columns: ReportColumn[],
  rows: string[][],
  emptyMessage: string,
  totalRow?: string[],
): number {
  let y = startY

  const drawHeader = () => {
    doc.setFillColor(...NAVY)
    doc.rect(REPORT_MARGIN, y, REPORT_W, TABLE_HEAD_H, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.6)
    doc.setTextColor(255, 255, 255)
    columns.forEach((col) => {
      doc.text(col.header, REPORT_MARGIN + col.x, y + 4.7, {
        align: col.align === 'right' ? 'right' : 'left',
      })
    })
    y += TABLE_HEAD_H
  }

  y = ensureSpace(doc, y, TABLE_HEAD_H + TABLE_ROW_H * 2)
  drawHeader()

  if (rows.length === 0) {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(8.4)
    doc.setTextColor(...MUTED_TEXT)
    doc.text(emptyMessage, REPORT_MARGIN + 3, y + 5.4)
    doc.setDrawColor(...BORDER_GRAY)
    doc.setLineWidth(0.2)
    doc.line(REPORT_MARGIN, y + 8, PAGE_W - REPORT_MARGIN, y + 8)
    return y + 8
  }

  const drawRow = (row: string[], i: number, isTotal: boolean) => {
    if (y + TABLE_ROW_H > REPORT_BOTTOM) {
      y = newReportPage(doc)
      drawHeader()
    }

    if (isTotal) {
      doc.setFillColor(...BAND_BG)
      doc.rect(REPORT_MARGIN, y, REPORT_W, TABLE_ROW_H + 0.4, 'F')
      doc.setDrawColor(...NAVY)
      doc.setLineWidth(0.4)
      doc.line(REPORT_MARGIN, y, PAGE_W - REPORT_MARGIN, y)
    } else if (i % 2 === 1) {
      doc.setFillColor(...ROW_ALT_BG)
      doc.rect(REPORT_MARGIN, y, REPORT_W, TABLE_ROW_H, 'F')
    }

    doc.setFontSize(8.2)
    columns.forEach((col, ci) => {
      const raw = row[ci] ?? ''
      if (!raw) return
      const align = col.align === 'right' ? 'right' : 'left'
      doc.setFont('helvetica', isTotal || col.bold ? 'bold' : 'normal')
      doc.setTextColor(...(isTotal ? NAVY : (col.color?.(raw, row) ?? DARK_TEXT)))
      const text = col.width ? fitToWidth(doc, raw, col.width) : raw
      doc.text(text, REPORT_MARGIN + col.x, y + 4.5, { align })
    })

    if (!isTotal) {
      doc.setDrawColor(...BORDER_GRAY)
      doc.setLineWidth(0.15)
      doc.line(REPORT_MARGIN, y + TABLE_ROW_H, PAGE_W - REPORT_MARGIN, y + TABLE_ROW_H)
    }
    y += TABLE_ROW_H + (isTotal ? 0.4 : 0)
  }

  rows.forEach((row, i) => drawRow(row, i, false))
  if (totalRow) drawRow(totalRow, 0, true)

  return y
}

/** Section heading inside a report: a short red bar and the title. */
function drawSectionTitle(doc: jsPDF, y: number, label: string): number {
  y = ensureSpace(doc, y + 5, 22) // keep a heading with at least a couple of rows
  doc.setFillColor(...RED)
  doc.rect(REPORT_MARGIN, y - 3.2, 1.2, 4.2, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.setTextColor(...NAVY)
  doc.text(label, REPORT_MARGIN + 3.2, y)
  return y + 3
}

/** Closing figures, boxed on the right with the main result highlighted. */
function drawSummaryBlock(
  doc: jsPDF,
  y: number,
  rows: { label: string; value: string }[],
  grand: { label: string; value: string },
): number {
  const width = 92
  const x = PAGE_W - REPORT_MARGIN - width
  const rowH = 6
  // Keep the whole block on one page — a summary split across a page break
  // is exactly the part someone flips to first.
  let cursor = ensureSpace(doc, y + 4, rows.length * rowH + 14)

  doc.setDrawColor(...BORDER_GRAY)
  doc.setLineWidth(0.3)
  doc.rect(x, cursor, width, rows.length * rowH + 2, 'S')
  cursor += 1
  rows.forEach((row, i) => {
    if (i > 0) {
      doc.setDrawColor(...ROW_ALT_BG)
      doc.line(x + 2, cursor, x + width - 2, cursor)
    }
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.6)
    doc.setTextColor(...MUTED_TEXT)
    doc.text(row.label, x + 3, cursor + 4.2)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(...DARK_TEXT)
    doc.text(row.value, PAGE_W - REPORT_MARGIN - 3, cursor + 4.2, { align: 'right' })
    cursor += rowH
  })
  cursor += 1

  doc.setFillColor(...NAVY)
  doc.rect(x, cursor, width, 10, 'F')
  doc.setFillColor(...RED)
  doc.rect(x, cursor, 1.8, 10, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10.5)
  doc.setTextColor(255, 255, 255)
  doc.text(grand.label, x + 4.5, cursor + 6.6)
  doc.text(grand.value, PAGE_W - REPORT_MARGIN - 3, cursor + 6.6, { align: 'right' })

  return cursor + 10
}

const rs = (n: number | null | undefined) => `Rs. ${money(n)}`

/** Who a statement is for — name only (no phone numbers on any PDF). */
function drawPartyBlock(doc: jsPDF, y: number, label: string, name: string): number {
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7)
  doc.setTextColor(...RED)
  doc.text(label.toUpperCase(), REPORT_MARGIN, y + 1)
  doc.setFontSize(fitFontSize(doc, name, REPORT_W - 60, [14, 13, 12, 11]))
  doc.setTextColor(...NAVY)
  doc.text(name, REPORT_MARGIN, y + 7.2)
  return y + 12
}

/** "12,000.00 Due" / "500.00 Advance" / "Fully Paid" — a customer's balance in words. */
function customerBalanceText(balance: number): string {
  if (balance > 0.004) return `${money(balance)} Due`
  if (balance < -0.004) return `${money(-balance)} Advance`
  return 'Fully Paid'
}

const balanceTone = (text: string): Rgb =>
  text.endsWith('Due') || text.endsWith('To Pay') ? RED : text.endsWith('Advance') ? GREEN : DARK_TEXT

export type ExpenseReportData = {
  purchases: {
    entry_date: string
    supplier: string
    item: string
    quantityKg: number
    ratePerKg: number | null
    purchasePrice: number | null
    extra: number
    transport: number
    total: number | null
  }[]
  salaries: { entry_date: string; category: string; amount: number; notes: string | null }[]
  otherExpenses: { entry_date: string; category: string; amount: number; notes: string | null }[]
  totals: {
    purchaseCost: number
    extra: number
    transport: number
    purchaseTotal: number
    salaries: number
    otherExpenses: number
    grandTotal: number
  }
}

export function generateExpenseReportDoc(
  report: ExpenseReportData,
  periodLabel: string,
): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  let y = drawReportHeader(doc, 'Expense Report', periodLabel)
  const t = report.totals
  y = drawKeyFigures(doc, y, [
    { label: 'Total expenses', value: rs(t.grandTotal), tone: 'red' },
    { label: 'Purchases + transport', value: rs(t.purchaseTotal) },
    { label: 'Salaries', value: rs(t.salaries) },
    { label: 'Other expenses', value: rs(t.otherExpenses) },
  ])

  y = drawSectionTitle(doc, y, `Purchases (${report.purchases.length})`)
  y = drawReportTable(
    doc,
    y,
    [
      { header: 'DATE', x: 2 },
      { header: 'SUPPLIER', x: 21, width: 40 },
      { header: 'ITEM', x: 63, width: 28 },
      { header: 'QTY (KG)', x: 108, align: 'right' },
      { header: 'RATE/KG', x: 126, align: 'right' },
      { header: 'GST/OTHER', x: 146, align: 'right' },
      { header: 'TRANSPORT', x: 165, align: 'right' },
      { header: 'TOTAL (Rs.)', x: 186, align: 'right', bold: true },
    ],
    report.purchases.map((p) => [
      reportDate(p.entry_date),
      p.supplier,
      p.item,
      num(p.quantityKg),
      p.ratePerKg === null ? '-' : money(p.ratePerKg),
      money(p.extra),
      money(p.transport),
      p.total === null ? '-' : money(p.total),
    ]),
    'No purchases in this period.',
    report.purchases.length
      ? ['TOTAL', '', '', num(report.purchases.reduce((s, p) => s + p.quantityKg, 0)), '', money(t.transport), money(t.purchaseTotal)]
      : undefined,
  )

  y = drawSectionTitle(doc, y, `Salaries (${report.salaries.length})`)
  y = drawReportTable(
    doc,
    y,
    [
      { header: 'DATE', x: 2 },
      { header: 'TYPE', x: 24, width: 50 },
      { header: 'DESCRIPTION', x: 78, width: 74 },
      { header: 'AMOUNT (Rs.)', x: 184, align: 'right', bold: true },
    ],
    report.salaries.map((s) => [reportDate(s.entry_date), s.category, s.notes ?? '', money(s.amount)]),
    'No salary payments in this period.',
    report.salaries.length ? ['TOTAL', '', '', money(t.salaries)] : undefined,
  )

  y = drawSectionTitle(doc, y, `Other Expenses (${report.otherExpenses.length})`)
  y = drawReportTable(
    doc,
    y,
    [
      { header: 'DATE', x: 2 },
      { header: 'TYPE', x: 24, width: 50 },
      { header: 'DESCRIPTION', x: 78, width: 74 },
      { header: 'AMOUNT (Rs.)', x: 184, align: 'right', bold: true },
    ],
    report.otherExpenses.map((e) => [reportDate(e.entry_date), e.category, e.notes ?? '', money(e.amount)]),
    'No other expenses in this period.',
    report.otherExpenses.length ? ['TOTAL', '', '', money(t.otherExpenses)] : undefined,
  )

  y = drawSectionTitle(doc, y, 'Summary')
  drawSummaryBlock(
    doc,
    y,
    [
      { label: 'Total Purchase Cost', value: `Rs. ${money(report.totals.purchaseCost)}` },
      { label: 'Total GST / Other Charges', value: `Rs. ${money(report.totals.extra)}` },
      { label: 'Total Transport', value: `Rs. ${money(report.totals.transport)}` },
      { label: 'Total Salaries', value: `Rs. ${money(report.totals.salaries)}` },
      { label: 'Total Other Expenses', value: `Rs. ${money(report.totals.otherExpenses)}` },
    ],
    { label: 'TOTAL EXPENSES', value: `Rs. ${money(report.totals.grandTotal)}` },
  )

  return finishReport(doc)
}

export type SalesReportData = {
  /** One entry per bill — see SalesReportLine. */
  lines: {
    bill_date: string
    bill_number: string
    customer: string
    weightKg: number
    amount: number
  }[]
  totals: { quantityPcs: number; weightKg: number; salesAmount: number; billCount: number }
}

export function generateSalesReportDoc(report: SalesReportData, periodLabel: string): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  let y = drawReportHeader(doc, 'Sales Report', periodLabel)
  const t = report.totals
  y = drawKeyFigures(doc, y, [
    { label: 'Total sales', value: rs(t.salesAmount), tone: 'green' },
    { label: 'Bills raised', value: String(t.billCount) },
    { label: 'Weight sold', value: `${num(t.weightKg)} kg` },
    {
      label: 'Average rate',
      value: t.weightKg > 0 ? `${rs(t.salesAmount / t.weightKg)}/kg` : '-',
      tone: 'gray',
    },
  ])

  y = drawSectionTitle(doc, y, `Bills (${report.lines.length})`)
  y = drawReportTable(
    doc,
    y,
    [
      { header: 'S.NO', x: 2 },
      { header: 'DATE', x: 13 },
      { header: 'BILL NO', x: 33 },
      { header: 'CUSTOMER', x: 52, width: 82 },
      { header: 'WEIGHT (KG)', x: 154, align: 'right' },
      { header: 'AMOUNT (Rs.)', x: 184, align: 'right', bold: true },
    ],
    report.lines.map((l, i) => [
      String(i + 1),
      reportDate(l.bill_date),
      l.bill_number,
      l.customer,
      num(l.weightKg),
      money(l.amount),
    ]),
    'No sales in this period.',
    report.lines.length ? ['', '', '', 'TOTAL', num(t.weightKg), money(t.salesAmount)] : undefined,
  )

  y = drawSectionTitle(doc, y, 'Summary')
  drawSummaryBlock(
    doc,
    y,
    [
      { label: 'Bills Raised', value: String(report.totals.billCount) },
      { label: 'Total Quantity Sold', value: `${num(report.totals.quantityPcs)} pcs` },
      { label: 'Total Weight Sold', value: `${num(report.totals.weightKg)} kg` },
    ],
    { label: 'TOTAL SALES', value: `Rs. ${money(report.totals.salesAmount)}` },
  )

  return finishReport(doc)
}

export type RecordsReportData = {
  /** "All Types" or a comma-joined list — printed under the period so the
   *  PDF says which filter produced it, matching the on-screen Type chips. */
  kindsLabel: string
  days: {
    entry_date: string
    lines: (
      | {
          type: 'entry'
          kind: RecordKind
          kindLabel: string
          details: string
          qty: string
          amount: number | null
        }
      | { type: 'subtotal'; label: string; qty: string }
    )[]
    entryCount: number
    amount: number
  }[]
  summary: { label: string; qty: string | null; amount: number | null }[]
  totalEntries: number
}

/** The same colour each kind wears in the app (nav, Home cards, Records
 *  badges), so a printed row is recognisable at a glance the same way. */
const KIND_SWATCH: Record<RecordKind, Rgb> = {
  production: [37, 99, 235],
  sale: [22, 163, 74],
  recycling: [13, 148, 136],
  raw_material_purchase: [234, 88, 12],
  scrap_purchase: [234, 88, 12],
  factory_waste: [100, 116, 139],
  expense: [225, 29, 72],
}

const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
]
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/** "Tuesday, 04 August 2026" — the day heading. Spelled out because this is
 *  the line someone scans for when hunting a particular day. */
function reportDayLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(d.getTime())) return iso
  const day = String(d.getDate()).padStart(2, '0')
  return `${WEEKDAY_NAMES[d.getDay()]}, ${day} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`
}

/** Column geometry, shared by the header and the rows so they can't drift. */
const REC_COL = { sno: 2, type: 12, details: 44, qty: 154, amount: 186 } as const
const REC_DETAILS_W = 82
const REC_ROW_H = 6
const REC_SUBTOTAL_H = 5.8
const REC_DAY_H = 6.4

/**
 * The entries table, grouped under a heading per day rather than repeating the
 * date on every row — the printed report is read a day at a time, the way the
 * Records screen is. Its own renderer (not the shared drawReportTable) because
 * of the day headings and the per-kind colour swatch.
 */
function drawRecordsDays(doc: jsPDF, startY: number, days: RecordsReportData['days']): number {
  const contentWidth = PAGE_W - REPORT_MARGIN * 2
  let y = startY

  const drawColumnHeader = () => {
    doc.setFillColor(...NAVY)
    doc.rect(REPORT_MARGIN, y, contentWidth, 6.5, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.5)
    doc.setTextColor(255, 255, 255)
    doc.text('S.NO', REPORT_MARGIN + REC_COL.sno, y + 4.4)
    doc.text('TYPE', REPORT_MARGIN + REC_COL.type, y + 4.4)
    doc.text('DETAILS', REPORT_MARGIN + REC_COL.details, y + 4.4)
    doc.text('QTY', REPORT_MARGIN + REC_COL.qty, y + 4.4, { align: 'right' })
    doc.text('AMOUNT (Rs.)', REPORT_MARGIN + REC_COL.amount, y + 4.4, { align: 'right' })
    y += 6.5
  }

  const drawDayHeading = (
    day: RecordsReportData['days'][number],
    continued: boolean,
  ) => {
    doc.setFillColor(...BAND_BG)
    doc.rect(REPORT_MARGIN, y, contentWidth, REC_DAY_H, 'F')
    doc.setFillColor(...RED)
    doc.rect(REPORT_MARGIN, y, 1.3, REC_DAY_H, 'F')

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.4)
    doc.setTextColor(...NAVY)
    doc.text(
      continued ? `${reportDayLabel(day.entry_date)} (continued)` : reportDayLabel(day.entry_date),
      REPORT_MARGIN + 4.5,
      y + 4.4,
    )

    const count = `${day.entryCount} ${day.entryCount === 1 ? 'entry' : 'entries'}`
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.6)
    doc.setTextColor(...MUTED_TEXT)
    doc.text(
      day.amount > 0 ? `${count}  ·  Rs. ${money(day.amount)} spent` : count,
      PAGE_W - REPORT_MARGIN - 2.5,
      y + 4.4,
      { align: 'right' },
    )
    y += REC_DAY_H
  }

  drawColumnHeader()

  if (days.length === 0) {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(8)
    doc.setTextColor(...MUTED_TEXT)
    doc.text('No entries match these filters.', REPORT_MARGIN + 3, y + 5)
    return y + 9
  }

  days.forEach((day, dayIndex) => {
    if (dayIndex > 0) y += 2.5

    // Never leave a day heading stranded at the foot of a page.
    if (y + REC_DAY_H + REC_ROW_H > REPORT_BOTTOM) {
      y = newReportPage(doc)
      drawColumnHeader()
    }
    drawDayHeading(day, false)

    let serial = 0
    day.lines.forEach((line) => {
      const rowH = line.type === 'subtotal' ? REC_SUBTOTAL_H : REC_ROW_H
      if (y + rowH > REPORT_BOTTOM) {
        y = newReportPage(doc)
        drawColumnHeader()
        drawDayHeading(day, true)
      }

      if (line.type === 'subtotal') {
        // Closes the rows above it — a bill's weight, or the day's output.
        doc.setDrawColor(...NAVY)
        doc.setLineWidth(0.35)
        doc.line(REPORT_MARGIN + REC_COL.details, y + 0.4, PAGE_W - REPORT_MARGIN, y + 0.4)

        doc.setFont('helvetica', 'bold')
        doc.setFontSize(7.6)
        doc.setTextColor(...NAVY)
        doc.text(line.label, REPORT_MARGIN + REC_COL.details, y + 4.1)
        doc.text(line.qty, REPORT_MARGIN + REC_COL.qty, y + 4.1, { align: 'right' })
        y += rowH
        return
      }

      serial += 1
      if (serial % 2 === 0) {
        doc.setFillColor(...ROW_ALT_BG)
        doc.rect(REPORT_MARGIN, y, contentWidth, rowH, 'F')
      }

      doc.setFillColor(...KIND_SWATCH[line.kind])
      doc.rect(REPORT_MARGIN + REC_COL.type, y + 2, 1.8, 1.8, 'F')

      doc.setFont('helvetica', 'normal')
      doc.setFontSize(7.8)
      doc.setTextColor(...DARK_TEXT)
      doc.text(String(serial), REPORT_MARGIN + REC_COL.sno, y + 4.2)
      doc.text(line.kindLabel, REPORT_MARGIN + REC_COL.type + 3.2, y + 4.2)
      doc.text(fitToWidth(doc, line.details, REC_DETAILS_W), REPORT_MARGIN + REC_COL.details, y + 4.2)
      doc.text(line.qty, REPORT_MARGIN + REC_COL.qty, y + 4.2, { align: 'right' })
      if (line.amount !== null) {
        doc.text(money(line.amount), REPORT_MARGIN + REC_COL.amount, y + 4.2, { align: 'right' })
      }

      doc.setDrawColor(...BORDER_GRAY)
      doc.setLineWidth(0.15)
      doc.line(REPORT_MARGIN, y + rowH, PAGE_W - REPORT_MARGIN, y + rowH)
      y += rowH
    })
  })

  return y
}

export function generateRecordsReportDoc(report: RecordsReportData, periodLabel: string): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  let y = drawReportHeader(doc, 'Records Report', periodLabel)
  y = drawKeyFigures(doc, y, [
    { label: 'Entries', value: String(report.totalEntries) },
    { label: 'Days', value: String(report.days.length) },
    ...report.summary.slice(0, 2).map((s) => ({
      label: s.label,
      value: s.amount !== null ? rs(s.amount) : (s.qty ?? '-'),
      tone: 'gray' as const,
    })),
  ])
  y = drawNote(doc, y - 2, `Showing: ${report.kindsLabel}`)

  y = drawSectionTitle(doc, y, 'Day-by-day Entries')
  y = drawRecordsDays(doc, y, report.days)

  y = drawSectionTitle(doc, y, 'Summary')
  drawSummaryBlock(
    doc,
    y,
    report.summary.map((s) => ({
      label: s.label,
      value: s.amount !== null ? `Rs. ${money(s.amount)}` : (s.qty ?? ''),
    })),
    { label: 'TOTAL ENTRIES', value: String(report.totalEntries) },
  )

  return finishReport(doc)
}

function reportBlob(doc: jsPDF, filename: string) {
  const blob = doc.output('blob')
  const file = new File([blob], filename, { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  return { blob, file, filename, url }
}

const slug = (text: string) => text.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '')

export function generateExpenseReportBlob(report: ExpenseReportData, periodLabel: string) {
  return reportBlob(
    generateExpenseReportDoc(report, periodLabel),
    `Expense_Report_${slug(periodLabel)}.pdf`,
  )
}

export function generateSalesReportBlob(report: SalesReportData, periodLabel: string) {
  return reportBlob(
    generateSalesReportDoc(report, periodLabel),
    `Sales_Report_${slug(periodLabel)}.pdf`,
  )
}

export function generateRecordsReportBlob(report: RecordsReportData, periodLabel: string) {
  return reportBlob(
    generateRecordsReportDoc(report, periodLabel),
    `Records_Report_${slug(periodLabel)}.pdf`,
  )
}

export type CurrentStockReportData = {
  /** "As on 5 Dec 2026" — stock is a moment, not a period. */
  asOnLabel: string
  pipes: { label: string; pcs: number; kg: number }[]
  scrap: { name: string; kg: number }[]
  rawMaterials: { name: string; kg: number }[]
}

/**
 * Live stock as a one-page PDF to send on WhatsApp. Pipes, scrap and raw
 * material stay in separate tables with their own totals — they're different
 * stocks and are never added together. Below-zero rows print in red.
 */
export function generateCurrentStockReportDoc(report: CurrentStockReportData): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  let y = drawReportHeader(doc, 'Current Stock', report.asOnLabel)

  const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0)
  const pipesKg = sum(report.pipes.map((p) => p.kg))
  const pipesPcs = sum(report.pipes.map((p) => p.pcs))
  const scrapKg = sum(report.scrap.map((s) => s.kg))
  const rawKg = sum(report.rawMaterials.map((m) => m.kg))
  const redIfNegative = (cell: string) => (cell.trim().startsWith('-') ? RED : undefined)

  y = drawKeyFigures(doc, y, [
    { label: 'Finished pipes', value: `${num(pipesKg)} kg`, tone: pipesKg < 0 ? 'red' : 'navy', note: `${num(pipesPcs)} pcs` },
    { label: 'Scrap', value: `${num(scrapKg)} kg`, tone: scrapKg < 0 ? 'red' : 'navy' },
    { label: 'Raw materials', value: `${num(rawKg)} kg`, tone: rawKg < 0 ? 'red' : 'navy' },
  ])

  y = drawSectionTitle(doc, y, `Finished Pipes (${report.pipes.length} sizes)`)
  y = drawReportTable(
    doc,
    y,
    [
      { header: 'S.NO', x: 2 },
      { header: 'PIPE SIZE', x: 16, width: 90 },
      { header: 'PIECES', x: 150, align: 'right', color: redIfNegative },
      { header: 'WEIGHT (KG)', x: 184, align: 'right', bold: true, color: redIfNegative },
    ],
    report.pipes.map((p, i) => [String(i + 1), p.label, num(p.pcs), num(p.kg)]),
    'No pipe sizes.',
    report.pipes.length ? ['', 'TOTAL', num(pipesPcs), num(pipesKg)] : undefined,
  )

  const kgTable = (title: string, rows: { name: string; kg: number }[], total: number, empty: string) => {
    y = drawSectionTitle(doc, y, title)
    y = drawReportTable(
      doc,
      y,
      [
        { header: 'S.NO', x: 2 },
        { header: 'NAME', x: 16, width: 120 },
        { header: 'STOCK (KG)', x: 184, align: 'right', bold: true, color: redIfNegative },
      ],
      rows.map((r, i) => [String(i + 1), r.name, num(r.kg)]),
      empty,
      rows.length ? ['', 'TOTAL', num(total)] : undefined,
    )
  }
  kgTable('Scrap', report.scrap, scrapKg, 'No scrap types.')
  kgTable('Raw Materials', report.rawMaterials, rawKg, 'No raw material types.')

  return finishReport(doc)
}

export function generateCurrentStockReportBlob(report: CurrentStockReportData) {
  return reportBlob(generateCurrentStockReportDoc(report), `Current_Stock_${slug(report.asOnLabel)}.pdf`)
}

/** The same colour for each part as on screen (purple, amber, sky, slate, rose). */
const PART_RGB: Record<CostPartKey, Rgb> = {
  material: [147, 51, 234],
  electricity: [245, 158, 11],
  wages: [14, 165, 233],
  other: [148, 163, 184],
  expenses: [251, 113, 133],
}

const sharePct = (n: number) => `${n >= 10 ? Math.round(n) : num(Math.round(n * 10) / 10)}%`

/**
 * "Cost of 1 kg Pipe — Breakdown": a coloured bar of each part's share, then
 * a table — each part's Rs. in 1 kg of pipe and its share of the price, with
 * its pieces under it (each material with the kg of it in 1 kg of pipe).
 */
function drawCostBreakdown(doc: jsPDF, y: number, breakdown: CostBreakdown, sourceNote: string): number {
  y = drawSectionTitle(doc, y, 'Cost of 1 kg Pipe - Breakdown')
  y = ensureSpace(doc, y, 40)
  y = drawNote(doc, y - 1, sourceNote) + 2

  // Bar
  const barH = 6
  let x = REPORT_MARGIN
  breakdown.parts.forEach((p) => {
    const w = (REPORT_W * Math.max(p.share, 0.6)) / 100
    doc.setFillColor(...PART_RGB[p.key])
    doc.rect(x, y, Math.min(w, REPORT_MARGIN + REPORT_W - x), barH, 'F')
    x += w
  })
  y += barH + 4.5
  // Legend
  x = REPORT_MARGIN
  doc.setFontSize(8)
  breakdown.parts.forEach((p) => {
    const text = `${p.label} ${sharePct(p.share)}`
    doc.setFillColor(...PART_RGB[p.key])
    doc.circle(x + 1.3, y - 1.1, 1.3, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(...DARK_TEXT)
    doc.text(text, x + 3.6, y)
    x += doc.getTextWidth(text) + 9
  })
  y += 4

  // Table
  const col = { kg: 120, rs: 154, share: 184 }
  const drawHead = () => {
    doc.setFillColor(...NAVY)
    doc.rect(REPORT_MARGIN, y, REPORT_W, TABLE_HEAD_H, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.6)
    doc.setTextColor(255, 255, 255)
    doc.text('PART', REPORT_MARGIN + 2, y + 4.7)
    doc.text('KG IN 1 KG PIPE', REPORT_MARGIN + col.kg, y + 4.7, { align: 'right' })
    doc.text('Rs. IN 1 KG PIPE', REPORT_MARGIN + col.rs, y + 4.7, { align: 'right' })
    doc.text('SHARE', REPORT_MARGIN + col.share, y + 4.7, { align: 'right' })
    y += TABLE_HEAD_H
  }
  drawHead()

  const row = (label: string, kgPerKg: number | undefined, perKg: number, share: number, isPart: boolean, color?: Rgb) => {
    if (y + TABLE_ROW_H > REPORT_BOTTOM) {
      y = newReportPage(doc)
      drawHead()
    }
    if (isPart) {
      doc.setFillColor(...ROW_ALT_BG)
      doc.rect(REPORT_MARGIN, y, REPORT_W, TABLE_ROW_H, 'F')
    }
    doc.setFont('helvetica', isPart ? 'bold' : 'normal')
    doc.setFontSize(8.2)
    doc.setTextColor(...(isPart ? NAVY : DARK_TEXT))
    if (color) {
      doc.setFillColor(...color)
      doc.circle(REPORT_MARGIN + 3.4, y + 3.3, 1.3, 'F')
    }
    doc.text(fitToWidth(doc, label, 90), REPORT_MARGIN + (isPart ? 6.5 : 10), y + 4.5)
    if (kgPerKg !== undefined) doc.text(`${kgPerKg.toLocaleString('en-IN', { maximumFractionDigits: 3 })} kg`, REPORT_MARGIN + col.kg, y + 4.5, { align: 'right' })
    doc.text(money(perKg), REPORT_MARGIN + col.rs, y + 4.5, { align: 'right' })
    doc.text(sharePct(share), REPORT_MARGIN + col.share, y + 4.5, { align: 'right' })
    doc.setDrawColor(...BORDER_GRAY)
    doc.setLineWidth(0.15)
    doc.line(REPORT_MARGIN, y + TABLE_ROW_H, PAGE_W - REPORT_MARGIN, y + TABLE_ROW_H)
    y += TABLE_ROW_H
  }

  breakdown.parts.forEach((p) => {
    row(p.label, p.kgPerKg, p.perKg, p.share, true, PART_RGB[p.key])
    // A lone piece is shown only when its name adds something (e.g. "Tea & snacks" under Other costs).
    const showItems = p.items.length > 1 || (p.items.length === 1 && (p.key === 'material' || p.items[0].label.toLowerCase() !== p.label.toLowerCase()))
    if (showItems) p.items.forEach((i) => row(i.label, i.kgPerKg, i.perKg, i.share, false))
  })

  // Total
  y = ensureSpace(doc, y, TABLE_ROW_H + 4)
  doc.setFillColor(...NAVY)
  doc.rect(REPORT_MARGIN, y, REPORT_W, TABLE_ROW_H + 1, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(255, 255, 255)
  doc.text(`COST OF 1 KG PIPE  (Rs. ${money(breakdown.totalCost)} / ${num(breakdown.producedKg)} kg)`, REPORT_MARGIN + 2, y + 5)
  doc.text(money(breakdown.costPerKg), REPORT_MARGIN + col.rs, y + 5, { align: 'right' })
  doc.text('100%', REPORT_MARGIN + col.share, y + 5, { align: 'right' })
  return y + TABLE_ROW_H + 1
}

/**
 * Weekly stock check: what was consumed (at each material's latest price), what was
 * produced (per pipe size), and the result — cost per kg of pipe and waste.
 */
export function generateStockCheckReportDoc(period: StockCheckPeriod): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const periodLabel = stockCheckPeriodLabel(period)
  let y = drawReportHeader(doc, 'Stock Check Report', periodLabel)
  {
    const cpk = costPerKgProduced(period)
    const yp = yieldPercent(period)
    y = drawKeyFigures(doc, y, [
      { label: 'Cost / kg of pipe', value: cpk === null ? '-' : rs(cpk), tone: 'red' },
      { label: 'Pipe produced', value: `${num(period.produced_kg)} kg`, tone: 'green', note: `${num(period.produced_pcs)} pieces` },
      { label: 'Material used', value: `${num(period.consumed_kg)} kg`, note: rs(period.consumed_cost) },
      { label: 'Output %', value: yp === null ? '-' : `${num(yp)}%`, tone: 'gray', note: `Waste ${num(period.waste_kg)} kg` },
    ])
  }
  {
    const breakdown = costBreakdown(period)
    if (breakdown) {
      y = drawCostBreakdown(
        doc,
        y,
        breakdown,
        'From the app: material at its latest purchase price, and the salaries, current bill and other expenses recorded in the app.',
      )
    }
  }

  y = drawSectionTitle(doc, y, 'Material Used')
  y = drawReportTable(
    doc,
    y,
    [
      { header: 'MATERIAL', x: 2, width: 34 },
      { header: 'OPENING', x: 56, align: 'right' },
      { header: 'PURCHASED', x: 76, align: 'right' },
      { header: 'RETURNED', x: 94, align: 'right' },
      { header: 'RECYCLED', x: 112, align: 'right' },
      { header: 'CLOSING', x: 130, align: 'right' },
      { header: 'USED (KG)', x: 149, align: 'right' },
      { header: 'RATE', x: 164, align: 'right' },
      { header: 'COST (Rs.)', x: 184, align: 'right' },
    ],
    [
      ...period.materials.map((m) => [
        m.material_name,
        num(m.opening_kg),
        num(m.purchased_kg),
        m.returned_kg ? `-${num(m.returned_kg)}` : '0',
        num(m.recycled_kg),
        num(m.closing_kg),
        num(m.consumed_kg),
        m.consumed_kg ? money(m.consumed_cost / m.consumed_kg) : '-',
        money(m.consumed_cost),
      ]),
    ],
    'No materials counted.',
    period.materials.length
      ? ['TOTAL', '', '', '', '', '', num(period.consumed_kg), '', money(period.consumed_cost)]
      : undefined,
  )

  y = drawSectionTitle(doc, y, 'Pipes Made')
  y = drawReportTable(
    doc,
    y,
    [
      { header: 'S.NO', x: 2 },
      { header: 'PIPE SIZE', x: 14 },
      { header: 'PIECES', x: 150, align: 'right' },
      { header: 'WEIGHT (KG)', x: 184, align: 'right' },
    ],
    [
      ...period.production.map((p, i) => [
        String(i + 1),
        // The PDF font has no "×" glyph.
        formatPipeProductLabel(p.diameter_inches, p.weight_kg).replace('×', 'x'),
        num(p.pcs),
        num(p.kg),
      ]),
    ],
    'No production recorded in this period.',
    period.production.length ? ['', 'TOTAL', num(period.produced_pcs), num(period.produced_kg)] : undefined,
  )

  const perKg = (amount: number) => (period.produced_kg > 0 ? money(amount / period.produced_kg) : '-')
  y = drawSectionTitle(doc, y, 'Salary, Rent & Bills')
  y = drawReportTable(
    doc,
    y,
    [
      { header: 'EXPENSE', x: 2, width: 90 },
      { header: 'AMOUNT (Rs.)', x: 150, align: 'right' },
      { header: 'PER KG (Rs.)', x: 184, align: 'right' },
    ],
    [
      ...period.overheads.map((o) => [
        o.units != null ? `${o.category_name} (${num(Number(o.units))} units)` : o.category_name,
        money(Number(o.amount)),
        perKg(Number(o.amount)),
      ]),
    ],
    'No salaries, rent or bills recorded for these days.',
    period.overheads.length ? ['TOTAL', money(period.overhead_cost), perKg(period.overhead_cost)] : undefined,
  )

  const yieldPct = yieldPercent(period)
  const costPerKg = costPerKgProduced(period)
  const materialPerKg = materialCostPerKg(period)
  const runningPerKg = runningCostPerKg(period)
  const wastePct = period.consumed_kg > 0 ? (period.waste_kg / period.consumed_kg) * 100 : null

  y = drawSectionTitle(doc, y, 'Result')
  y = drawSummaryBlock(
    doc,
    y,
    [
      { label: 'Material Used', value: `${num(period.consumed_kg)} kg` },
      { label: 'Material Cost', value: `Rs. ${money(period.consumed_cost)}` },
      { label: 'Salary, Rent & Bills', value: `Rs. ${money(period.overhead_cost)}` },
      { label: 'Pipe Produced', value: `${num(period.produced_kg)} kg` },
      { label: 'Material / kg', value: materialPerKg === null ? '-' : `Rs. ${money(materialPerKg)}` },
      { label: 'Salary, rent & bills / kg', value: runningPerKg === null ? '-' : `Rs. ${money(runningPerKg)}` },
      ...(period.units !== null && period.produced_kg > 0
        ? [{ label: 'Electricity units / kg', value: num(period.units / period.produced_kg) }]
        : []),
      { label: 'Output %', value: yieldPct === null ? '-' : `${num(yieldPct)}%` },
      {
        label: 'Waste (used - made)',
        value: `${num(period.waste_kg)} kg${wastePct === null ? '' : ` (${num(wastePct)}%)`}`,
      },
      { label: 'Factory Waste Recorded', value: `${num(period.factory_waste_kg)} kg` },
    ],
    { label: 'COST / KG PIPE', value: costPerKg === null ? '-' : `Rs. ${money(costPerKg)}` },
  )

  return finishReport(doc)
}

export function stockCheckPeriodLabel(period: StockCheckPeriod): string {
  return `${formatStatementDate(period.prev_count_date)} to ${formatStatementDate(period.count_date)}`
}

export function generateStockCheckReportBlob(period: StockCheckPeriod) {
  return reportBlob(generateStockCheckReportDoc(period), `Stock_Check_${period.count_date}.pdf`)
}

/**
 * The owner's own costing of a week (My Costs) — their material prices,
 * operator pay, electricity and other costs. Only their figures: no app
 * rates or app cost per kg.
 */
export function generateMyCostsReportDoc(period: StockCheckPeriod, myCosts: MyCosts): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const mine = myCostSummary(period, myCosts)
  let y = drawReportHeader(doc, 'My Cost Report', stockCheckPeriodLabel(period))
  y = drawKeyFigures(doc, y, [
    { label: 'Cost / kg of pipe', value: mine.costPerKg === null ? '-' : rs(mine.costPerKg), tone: 'red' },
    { label: 'Total cost', value: rs(mine.totalCost) },
    { label: 'Material cost', value: rs(mine.materialCost), note: `${num(mine.usedKg)} kg used` },
    { label: 'Pipe produced', value: `${num(period.produced_kg)} kg`, tone: 'green', note: `${num(period.produced_pcs)} pieces` },
  ])
  {
    // Material in vs pipe out: what was consumed and how much of it was lost.
    const wastePct = period.consumed_kg > 0 ? (period.waste_kg / period.consumed_kg) * 100 : null
    y = drawKeyFigures(doc, y - 1, [
      {
        label: 'Material used',
        value: `${num(period.consumed_kg)} kg`,
        tone: 'gray',
        note: period.produced_kg > 0 ? `${(period.consumed_kg / period.produced_kg).toLocaleString('en-IN', { maximumFractionDigits: 3 })} kg per kg pipe` : undefined,
      },
      {
        label: 'Wastage',
        value: `${num(period.waste_kg)} kg`,
        tone: 'red',
        note: wastePct === null ? undefined : `${num(Math.round(wastePct * 10) / 10)}% of material used`,
      },
      { label: 'Recycled used', value: `${num(period.recycled_used_kg)} kg`, tone: 'gray' },
    ])
  }
  {
    const breakdown = costBreakdown(period, myCosts)
    if (breakdown) y = drawCostBreakdown(doc, y, breakdown, 'From your own costs: your material prices, wages, electricity and other costs.')
  }

  y = drawSectionTitle(doc, y, 'Materials Used')
  y = drawReportTable(
    doc,
    y,
    [
      { header: 'MATERIAL', x: 2, width: 90 },
      { header: 'USED (KG)', x: 130, align: 'right' },
      { header: 'RATE (Rs./KG)', x: 158, align: 'right' },
      { header: 'COST (Rs.)', x: 184, align: 'right' },
    ],
    [
      ...mine.lines.map((l) => [
        l.material.material_name,
        num(l.material.consumed_kg),
        money(l.manualRate ?? l.appRate),
        money(l.cost),
      ]),
    ],
    'No material used.',
    ['TOTAL', num(mine.usedKg), '', money(mine.materialCost)],
  )

  const perKgRow = (label: string, kg: number, rate: number, amount: number) =>
    rate > 0 ? [{ label: `${label} ${num(kg)} kg x Rs. ${money(rate)}`, value: `Rs. ${money(amount)}` }] : []
  y = drawSectionTitle(doc, y, 'Cost to Make')
  drawSummaryBlock(
    doc,
    y,
    [
      { label: 'Material', value: `Rs. ${money(mine.materialCost)}` },
      ...perKgRow('Operator - pipe', period.produced_kg, myCosts.operatorPipeRate, mine.operatorPipe),
      ...perKgRow('Operator - recycled', period.recycled_used_kg, myCosts.operatorRecycledRate, mine.operatorRecycled),
      ...perKgRow('Electricity - pipe', period.produced_kg, myCosts.electricityPipeRate, mine.electricityPipe),
      ...perKgRow(
        'Electricity - recycled',
        period.recycled_used_kg,
        myCosts.electricityRecycledRate,
        mine.electricityRecycled,
      ),
      ...myCosts.extras.map((e) => ({ label: e.name.slice(0, 30), value: `Rs. ${money(e.amount)}` })),
      ...(myCosts.includeAppExpenses ? [{ label: 'Other expenses', value: `Rs. ${money(mine.appExpenses)}` }] : []),
      { label: 'Total cost', value: `Rs. ${money(mine.totalCost)}` },
      { label: 'Material used', value: `${num(period.consumed_kg)} kg` },
      { label: 'Pipe produced', value: `${num(period.produced_kg)} kg` },
      {
        label: 'Wastage (used - made)',
        value: `${num(period.waste_kg)} kg${period.consumed_kg > 0 ? ` (${num(Math.round((period.waste_kg / period.consumed_kg) * 1000) / 10)}%)` : ''}`,
      },
    ],
    { label: 'COST / KG PIPE', value: mine.costPerKg === null ? '-' : `Rs. ${money(mine.costPerKg)}` },
  )

  return finishReport(doc)
}

export function generateMyCostsReportBlob(period: StockCheckPeriod, myCosts: MyCosts) {
  return reportBlob(generateMyCostsReportDoc(period, myCosts), `My_Costs_${period.count_date}.pdf`)
}

/**
 * Cost to make 1 kg of pipe over a month: material (latest prices, from stock counts),
 * running costs (expenses counted in the month they're for), and production.
 */
export function generateProductionCostReportDoc(report: ProductionCostReport, periodLabel: string): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  let y = drawReportHeader(doc, 'Production Cost Report', periodLabel)
  {
    const matPerKg = report.coveredProducedKg > 0 && report.coveredFrom ? report.materialCost / report.coveredProducedKg : null
    const runPerKg = report.producedKg > 0 ? report.overheadCost / report.producedKg : null
    y = drawKeyFigures(doc, y, [
      {
        label: 'Cost / kg of pipe',
        value: matPerKg !== null && runPerKg !== null ? rs(matPerKg + runPerKg) : '-',
        tone: 'red',
      },
      { label: 'Material / kg', value: matPerKg === null ? '-' : rs(matPerKg) },
      { label: 'Salary, rent & bills / kg', value: runPerKg === null ? '-' : rs(runPerKg) },
      { label: 'Pipe produced', value: `${num(report.producedKg)} kg`, tone: 'green', note: `${num(report.producedPcs)} pieces` },
    ])
  }

  const notes: string[] = []
  if (!report.coveredFrom) notes.push('No stock counts cover this period - material cost is not known.')
  else if (report.coveredTo) {
    notes.push(
      `Material counted for ${reportDate(report.coveredFrom)} to ${reportDate(report.coveredTo)}; material per kg uses the ${num(report.coveredProducedKg)} kg of pipe made on those days.`,
    )
  }
  if (report.isEstimated) notes.push('Part of the material is a share (by pipe made each day) of a stock-check week crossing the month - estimated.')
  if (report.unpricedKg > 0.01) notes.push(`${num(report.unpricedKg)} kg used has no purchase price and is not in the cost.`)
  if (notes.length) y = drawNote(doc, y - 2, notes.join(' '))

  y = drawSectionTitle(doc, y, 'Material Used')
  y = drawReportTable(
    doc,
    y,
    [
      { header: 'MATERIAL', x: 2, width: 70 },
      { header: 'USED (KG)', x: 120, align: 'right' },
      { header: 'RATE', x: 150, align: 'right' },
      { header: 'COST (Rs.)', x: 184, align: 'right' },
    ],
    [
      ...report.materials.map((m) => [
        m.material_name,
        num(m.consumed_kg),
        m.consumed_kg ? money(m.consumed_cost / m.consumed_kg) : '-',
        money(m.consumed_cost),
      ]),
    ],
    'No stock counts cover this period.',
    report.materials.length ? ['TOTAL', num(report.materialKg), '', money(report.materialCost)] : undefined,
  )

  const perKg = (amount: number) => (report.producedKg > 0 ? money(amount / report.producedKg) : '-')
  y = drawSectionTitle(doc, y, 'Salary, Rent & Bills')
  y = drawReportTable(
    doc,
    y,
    [
      { header: 'EXPENSE', x: 2, width: 90 },
      { header: 'AMOUNT (Rs.)', x: 150, align: 'right' },
      { header: 'PER KG (Rs.)', x: 184, align: 'right' },
    ],
    [
      ...report.overheads.map((o) => [
        o.units !== null ? `${o.name} (${num(o.units)} units)` : o.name,
        money(o.amount),
        perKg(o.amount),
      ]),
    ],
    'No salaries, rent or bills recorded for this period.',
    report.overheads.length ? ['TOTAL', money(report.overheadCost), perKg(report.overheadCost)] : undefined,
  )

  y = drawSectionTitle(doc, y, 'Pipes Made')
  y = drawReportTable(
    doc,
    y,
    [
      { header: 'S.NO', x: 2 },
      { header: 'PIPE SIZE', x: 14 },
      { header: 'PIECES', x: 150, align: 'right' },
      { header: 'WEIGHT (KG)', x: 184, align: 'right' },
    ],
    [
      ...report.production.map((p, i) => [
        String(i + 1),
        formatPipeProductLabel(p.diameter_inches, p.weight_kg).replace('×', 'x'),
        num(p.pcs),
        num(p.kg),
      ]),
    ],
    'No production recorded in this period.',
    report.production.length ? ['', 'TOTAL', num(report.producedPcs), num(report.producedKg)] : undefined,
  )

  const materialPerKg = report.coveredProducedKg > 0 && report.coveredFrom ? report.materialCost / report.coveredProducedKg : null
  const runningPerKg = report.producedKg > 0 ? report.overheadCost / report.producedKg : null
  const total = materialPerKg !== null && runningPerKg !== null ? materialPerKg + runningPerKg : null

  y = drawSectionTitle(doc, y, 'Result')
  y = drawSummaryBlock(
    doc,
    y,
    [
      { label: 'Pipe Produced', value: `${num(report.producedKg)} kg` },
      { label: 'Material / kg', value: materialPerKg === null ? '-' : `Rs. ${money(materialPerKg)}` },
      { label: 'Salary, rent & bills / kg', value: runningPerKg === null ? '-' : `Rs. ${money(runningPerKg)}` },
      ...(report.units !== null && report.producedKg > 0
        ? [{ label: 'Electricity units / kg', value: num(report.units / report.producedKg) }]
        : []),
    ],
    { label: 'COST / KG PIPE', value: total === null ? '-' : `Rs. ${money(total)}` },
  )

  return finishReport(doc)
}

export function generateProductionCostReportBlob(report: ProductionCostReport, periodLabel: string) {
  return reportBlob(generateProductionCostReportDoc(report, periodLabel), `Production_Cost_${slug(periodLabel)}.pdf`)
}

/** Balance wording for the supplier statement — "To Pay" / "Advance" rather
 *  than accounting Cr/Dr, since the owner and supplier both read it. */
function supplierBalanceLabel(balance: number): string {
  if (balance > 0) return `${money(balance)} To Pay`
  if (balance < 0) return `${money(-balance)} Advance`
  return 'Fully Paid'
}

function supplierParticulars(entry: SupplierPassbookEntry): string {
  if (entry.kind === 'purchase') {
    const rate = entry.price_per_kg != null ? ` @ Rs. ${money(entry.price_per_kg)}` : ''
    return `Purchase - ${entry.item_name ?? 'Material'} ${num(entry.quantity_kg)} kg${rate}`
  }
  if (entry.kind === 'return') {
    const rate = entry.price_per_kg != null ? ` @ Rs. ${money(entry.price_per_kg)}` : ''
    const base = `Returned - ${entry.item_name ?? 'Material'} ${num(entry.quantity_kg)} kg${rate}`
    return entry.note ? `${base} - ${entry.note}` : base
  }
  if (entry.kind === 'payment' && entry.paid_by_customer_name) {
    return `Paid by customer ${entry.paid_by_customer_name} - ${supplierPaymentModeText(entry.payment_mode, entry.payment_app)}`
  }
  if (entry.kind === 'payment') {
    const parts = [
      `Paid - ${supplierPaymentModeText(entry.payment_mode, entry.payment_app)}`,
      entry.paid_to ? `to ${entry.paid_to}` : null,
    ].filter(Boolean)
    const extras = [
      entry.bank_account,
      entry.reference_no ? `Ref ${entry.reference_no}` : null,
      entry.paid_by ? `by ${entry.paid_by}` : null,
    ].filter(Boolean)
    return extras.length ? `${parts.join(' ')} (${extras.join(', ')})` : parts.join(' ')
  }
  const label = entry.kind === 'refund' ? 'Money back from supplier' : 'Old due'
  return entry.note ? `${label} - ${entry.note}` : label
}

/**
 * Supplier / scrap dealer statement: every purchase (material cost only) and
 * every payment, oldest first, with the running balance. Paginates like the
 * business reports — an active supplier's history runs well past one page.
 */
export function generateSupplierStatementDoc(
  party: SupplierLedgerBalance,
  entries: SupplierPassbookEntry[],
  dateRange?: { fromDate: string; toDate: string } | null,
  openingBalance?: number,
): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  // Passbook RPC returns newest first; a statement reads top-down in time.
  const sortedAsc = [...entries].reverse()
  const periodLabel = dateRange
    ? `${reportDate(dateRange.fromDate)} to ${reportDate(dateRange.toDate)}`
    : sortedAsc.length
      ? `${reportDate(sortedAsc[0].entry_date)} to ${reportDate(sortedAsc[sortedAsc.length - 1].entry_date)}`
      : 'All Time'

  let y = drawReportHeader(doc, 'Supplier Statement', periodLabel)
  y = drawPartyBlock(
    doc,
    y,
    party.party_type === 'supplier' ? 'Raw material supplier' : 'Scrap dealer',
    party.name,
  )

  const tableRows: string[][] = []
  if (openingBalance !== undefined && dateRange) {
    tableRows.push([
      reportDate(dateRange.fromDate),
      'Opening Balance',
      '',
      '',
      supplierBalanceLabel(openingBalance),
    ])
  }

  for (const entry of sortedAsc) {
    const purchaseCol =
      entry.kind === 'purchase' || entry.kind === 'due'
        ? money(entry.amount)
        : entry.kind === 'return'
          ? `-${money(entry.amount)}`
          : ''
    const paidCol =
      entry.kind === 'payment' ? money(entry.amount) : entry.kind === 'refund' ? `-${money(entry.amount)}` : ''
    tableRows.push([
      reportDate(entry.entry_date),
      supplierParticulars(entry),
      purchaseCol,
      paidCol,
      supplierBalanceLabel(entry.running_balance),
    ])
  }

  const periodPurchased = sortedAsc.reduce((sum, e) => {
    if (e.kind === 'purchase' || e.kind === 'due') return sum + e.amount
    if (e.kind === 'return') return sum - e.amount
    return sum
  }, 0)
  const periodPaid = sortedAsc.reduce((sum, e) => {
    if (e.kind === 'payment') return sum + e.amount
    if (e.kind === 'refund') return sum - e.amount
    return sum
  }, 0)
  const finalBalance =
    sortedAsc.length > 0 ? sortedAsc[sortedAsc.length - 1].running_balance : (openingBalance ?? party.balance)

  y = drawKeyFigures(doc, y, [
    ...(openingBalance !== undefined && dateRange
      ? [{ label: 'Opening balance', value: supplierBalanceLabel(openingBalance), tone: 'gray' as const }]
      : []),
    { label: 'Purchases', value: rs(periodPurchased), tone: 'red', note: 'material cost, after returns' },
    { label: 'Paid to them', value: rs(periodPaid), tone: 'green', note: 'after refunds' },
    {
      label: finalBalance > 0.004 ? 'We owe them' : finalBalance < -0.004 ? 'Advance with them' : 'Balance',
      value: Math.abs(finalBalance) > 0.004 ? rs(Math.abs(finalBalance)) : 'Fully Paid',
      tone: finalBalance > 0.004 ? 'red' : finalBalance < -0.004 ? 'green' : 'navy',
    },
  ])

  // Separate Purchase / Paid columns rather than one signed amount — the
  // sign doesn't survive black-and-white printing or a WhatsApp forward.
  y = drawSectionTitle(doc, y, 'Transactions')
  y = drawReportTable(
    doc,
    y,
    [
      { header: 'DATE', x: 2 },
      { header: 'PARTICULARS', x: 22, width: 84 },
      { header: 'PURCHASE', x: 128, align: 'right', color: () => RED },
      { header: 'PAID', x: 151, align: 'right', color: () => GREEN },
      { header: 'BALANCE', x: 184, align: 'right', bold: true, color: balanceTone },
    ],
    tableRows,
    'No purchases or payments yet.',
    sortedAsc.length ? ['', 'TOTAL', money(periodPurchased), money(periodPaid), supplierBalanceLabel(finalBalance)] : undefined,
  )
  y = drawNote(doc, y + 1, '"To Pay" is what we still owe the supplier; "Advance" is money paid before delivery. Transport is not included.')

  drawSummaryBlock(
    doc,
    y,
    // The same figures as the boxes at the top, worked out from the rows above.
    [
      ...(openingBalance !== undefined && dateRange
        ? [{ label: 'Opening balance', value: supplierBalanceLabel(openingBalance) }]
        : []),
      { label: '+ Purchases', value: rs(periodPurchased) },
      { label: '- Paid', value: rs(periodPaid) },
    ],
    {
      label: finalBalance < 0 ? 'ADVANCE' : 'TO PAY',
      value: `Rs. ${money(Math.abs(finalBalance))}`,
    },
  )

  return finishReport(doc)
}

export function generateSupplierStatementBlob(
  party: SupplierLedgerBalance,
  entries: SupplierPassbookEntry[],
  dateRange?: { fromDate: string; toDate: string } | null,
  openingBalance?: number,
) {
  const rangePart = dateRange ? `_${dateRange.fromDate}_to_${dateRange.toDate}` : '_All_Time'
  return reportBlob(
    generateSupplierStatementDoc(party, entries, dateRange, openingBalance),
    `Supplier_Statement_${slug(party.name)}${rangePart}.pdf`,
  )
}

export function generateCustomerLedgerReportDoc(
  balances: CustomerLedgerBalance[],
  periodData: CustomerLedgerPeriodData | null,
  periodLabel: string,
): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  let y = drawReportHeader(doc, 'Customer Ledger Report', periodLabel)

  const totalOwed = balances.reduce((sum, c) => sum + Math.max(0, c.balance), 0)
  const totalAdvance = balances.reduce((sum, c) => sum + Math.max(0, -c.balance), 0)
  const owingCount = balances.filter((c) => c.balance > 0.004).length
  y = drawKeyFigures(doc, y, [
    { label: 'Customers owe us', value: rs(totalOwed), tone: 'red', note: `${owingCount} of ${balances.length} customers` },
    ...(periodData
      ? [
          { label: 'Billed in period', value: rs(periodData.totalDue) },
          { label: 'Received in period', value: rs(periodData.totalReceived), tone: 'green' as const },
        ]
      : [{ label: 'Advance with us', value: rs(totalAdvance), tone: 'green' as const }]),
  ])

  const rows = balances.map((c) => {
    const act = periodData?.customerActivity.get(c.customer_id)
    const dueCol = periodData ? (act?.due ? money(act.due) : '-') : money(c.total_due)
    const recvCol = periodData ? (act?.received ? money(act.received) : '-') : money(c.total_received)
    return [c.name, dueCol, recvCol, customerBalanceText(c.balance)]
  })

  y = drawSectionTitle(doc, y, `Customers (${balances.length})`)
  y = drawReportTable(
    doc,
    y,
    [
      { header: 'CUSTOMER', x: 2, width: 96 },
      { header: periodData ? 'BILLED (PERIOD)' : 'TOTAL BILLED', x: 126, align: 'right' },
      { header: periodData ? 'RECEIVED (PERIOD)' : 'TOTAL RECEIVED', x: 155, align: 'right' },
      { header: 'BALANCE', x: 184, align: 'right', bold: true, color: balanceTone },
    ],
    rows,
    'No customers found.',
  )

  drawSummaryBlock(
    doc,
    y,
    periodData
      ? [
          { label: 'Period Billed', value: `Rs. ${money(periodData.totalDue)}` },
          { label: 'Period Received', value: `Rs. ${money(periodData.totalReceived)}` },
        ]
      : [{ label: 'Customers', value: String(balances.length) }],
    {
      label: 'TOTAL OWED',
      value: `Rs. ${money(totalOwed)}`,
    },
  )

  return finishReport(doc)
}

export function generateCustomerLedgerReportBlob(
  balances: CustomerLedgerBalance[],
  periodData: CustomerLedgerPeriodData | null,
  periodLabel: string,
) {
  return reportBlob(
    generateCustomerLedgerReportDoc(balances, periodData, periodLabel),
    `Customer_Ledger_${slug(periodLabel)}.pdf`,
  )
}

export function generateSupplierLedgerReportDoc(
  balances: SupplierLedgerBalance[],
  periodData: SupplierLedgerPeriodData | null,
  periodLabel: string,
): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  let y = drawReportHeader(doc, 'Supplier Ledger Report', periodLabel)

  let payableTop = 0
  let advanceTop = 0
  for (const p of balances) {
    if (p.balance > 0) payableTop += p.balance
    else advanceTop -= p.balance
  }
  y = drawKeyFigures(doc, y, [
    {
      label: 'We owe suppliers',
      value: rs(payableTop),
      tone: 'red',
      note: `${balances.filter((p) => p.balance > 0.004).length} of ${balances.length} suppliers`,
    },
    ...(periodData
      ? [
          { label: 'Purchased in period', value: rs(periodData.totalPurchased) },
          { label: 'Paid in period', value: rs(periodData.totalPaid), tone: 'green' as const },
        ]
      : [{ label: 'Advance with them', value: rs(advanceTop), tone: 'green' as const }]),
  ])
  y = drawSectionTitle(doc, y, `Suppliers (${balances.length})`)

  const rows = balances.map((p) => {
    const act = periodData?.partyActivity.get(`${p.party_type}:${p.party_id}`)
    const purchaseCol = periodData ? (act?.purchased ? money(act.purchased) : '-') : money(p.total_purchased)
    const paidCol = periodData ? (act?.paid ? money(act.paid) : '-') : money(p.total_paid)
    return [
      p.name,
      p.party_type === 'supplier' ? 'Raw Material' : 'Scrap Dealer',
      purchaseCol,
      paidCol,
      supplierBalanceLabel(p.balance),
    ]
  })

  y = drawReportTable(
    doc,
    y,
    [
      { header: 'PARTY', x: 2, width: 60 },
      { header: 'TYPE', x: 65, width: 35 },
      { header: periodData ? 'PURCHASED (PERIOD)' : 'TOTAL PURCHASED', x: 125, align: 'right' },
      { header: periodData ? 'PAID (PERIOD)' : 'TOTAL PAID', x: 155, align: 'right' },
      { header: 'BALANCE', x: 184, align: 'right', bold: true, color: balanceTone },
    ],
    rows,
    'No suppliers found.',
  )

  let payable = 0
  let advance = 0
  for (const p of balances) {
    if (p.balance > 0) payable += p.balance
    else advance -= p.balance
  }

  drawSummaryBlock(
    doc,
    y,
    periodData
      ? [
          { label: 'Period Purchases', value: `Rs. ${money(periodData.totalPurchased)}` },
          { label: 'Period Paid', value: `Rs. ${money(periodData.totalPaid)}` },
        ]
      : [{ label: 'Advance With Them', value: `Rs. ${money(advance)}` }],
    {
      label: 'YOU OWE',
      value: `Rs. ${money(payable)}`,
    },
  )

  return finishReport(doc)
}

export function generateSupplierLedgerReportBlob(
  balances: SupplierLedgerBalance[],
  periodData: SupplierLedgerPeriodData | null,
  periodLabel: string,
) {
  return reportBlob(
    generateSupplierLedgerReportDoc(balances, periodData, periodLabel),
    `Supplier_Ledger_${slug(periodLabel)}.pdf`,
  )
}

/* ==========================================================================
 * Salary & wages
 *
 * One section per worker, drawn from the saved records themselves (each
 * production line, extra wage, attendance mark and payment) rather than
 * only the totals — so the person paid can check every line. The same
 * section is used alone (one worker's slip) and in the consolidated report,
 * one worker after another after the summary tables.
 * ========================================================================== */

export type SalaryReportPayment = {
  date: string
  /** "Week 30 Nov – 6 Dec" / "December 2026" / "Advance". */
  forLabel: string
  method: string
  note: string
  amount: number
  voided: boolean
  /** Listed but left out of the total — an advance (not paid toward the period), or
   *  on an operator's account a from-advance adjustment (no money moved). */
  notInTotal: boolean
}

/** One pay period's figures — a week, or the month for employees. */
export type SalaryReportPeriod = {
  label: string
  work: string
  payable: number
  paid: number
  pending: number
  status: string
}

type SalaryTotals = {
  payable: number
  paid: number
  fromAdvance: number
  pending: number
  overpaid: number
  advanceOutstanding: number
  periods: SalaryReportPeriod[]
  payments: SalaryReportPayment[]
}

export type OperatorSalaryReport = SalaryTotals & {
  kind: 'operator'
  name: string
  periodLabel: string
  /** Production lines and extra wages, by date. Extra wages have kg and rate null. */
  lines: { date: string; produced: string; kg: number | null; rate: number | null; amount: number }[]
  byType: { name: string; kg: number; amount: number }[]
  productionKg: number
  productionAmount: number
  extraAmount: number
  /** Running account: owed from before these weeks (negative = advance he held). */
  broughtForward: number
  /** Owed after these weeks' payments (negative = advance with him). */
  carriedForward: number
}

export type DailyWageSalaryReport = SalaryTotals & {
  kind: 'daily_wage'
  name: string
  periodLabel: string
  days: { date: string; status: string; rate: number; wage: number }[]
  present: number
  absent: number
  unmarked: number
}

export type EmployeeSalaryReport = SalaryTotals & {
  kind: 'employee'
  name: string
  periodLabel: string
  days: { date: string; status: string; overDuty: boolean }[]
  counts: { label: string; days: number }[]
  mode: 'fixed' | 'attendance'
  monthlySalary: number
  daysInMonth: number
  perDay: number
  absentDays: number
  absentDeduction: number
  halfDays: number
  halfDayDeduction: number
  overDutyDays: number
  overDutyPay: number
  /** Not yet settled: the advance that will come off when it is. */
  advanceToDeduct: number
}

export type SalaryWorkerReport = OperatorSalaryReport | DailyWageSalaryReport | EmployeeSalaryReport

export type SalaryConsolidatedReport = {
  periodLabel: string
  sections: {
    title: string
    /** Monthly staff: settled each month, so shown as settled / not settled rather than pending. */
    settled?: boolean
    rows: {
      name: string
      work: string
      payable: number
      paid: number
      fromAdvance: number
      pending: number
      status: string
    }[]
  }[]
  cashPaidOut: number
  advanceOutstanding: number
  workers: SalaryWorkerReport[]
}

const SALARY_TITLE: Record<SalaryWorkerReport['kind'], string> = {
  operator: 'Operator Salary',
  daily_wage: 'Daily Wage Salary',
  employee: 'Employee Salary',
}

const SALARY_PARTY: Record<SalaryWorkerReport['kind'], string> = {
  operator: 'Operator',
  daily_wage: 'Daily wage employee',
  employee: 'Employee',
}

const weekdayOf = (iso: string) => WEEKDAY_NAMES[new Date(`${iso}T00:00:00`).getDay()].slice(0, 3)

const attendanceColor = (cell: string): Rgb | undefined =>
  cell === 'Absent'
    ? RED
    : cell.startsWith('Present')
      ? GREEN
      : cell.startsWith('Half Day')
        ? AMBER
        : cell === 'Not marked'
          ? MUTED_TEXT
          : undefined


const statusColor = (cell: string): Rgb | undefined =>
  cell === 'Paid' || cell === 'Settled'
    ? GREEN
    : cell === 'Pending' || cell === 'Partially Paid'
      ? RED
      : cell === 'Part settled'
        ? DARK_TEXT
        : MUTED_TEXT

function drawSalaryPeriods(doc: jsPDF, y: number, periods: SalaryReportPeriod[]): number {
  y = drawSectionTitle(doc, y, 'Pay Periods')
  return drawReportTable(
    doc,
    y,
    [
      { header: 'PERIOD', x: 2, width: 50 },
      { header: 'WORK', x: 54, width: 34 },
      { header: 'SALARY', x: 112, align: 'right' },
      { header: 'PAID', x: 136, align: 'right', color: () => GREEN },
      { header: 'PENDING', x: 160, align: 'right', color: (c) => (c === money(0) ? undefined : RED) },
      { header: 'STATUS', x: 163, color: statusColor },
    ],
    periods.map((p) => [p.label, p.work, money(p.payable), money(p.paid), money(p.pending), p.status]),
    'No pay periods.',
    periods.length > 1
      ? [
          'TOTAL',
          '',
          money(sumOf(periods.map((p) => p.payable))),
          money(sumOf(periods.map((p) => p.paid))),
          money(sumOf(periods.map((p) => p.pending))),
          '',
        ]
      : undefined,
  )
}

const sumOf = (ns: number[]) => Math.round(ns.reduce((a, b) => a + Math.round(b * 100), 0)) / 100

function drawSalaryPayments(
  doc: jsPDF,
  y: number,
  payments: SalaryReportPayment[],
  totalLabel = 'PAID FOR SALARY',
): number {
  y = drawSectionTitle(doc, y, 'Payments')
  const towardSalary = payments.filter((p) => !p.voided && !p.notInTotal)
  return drawReportTable(
    doc,
    y,
    [
      { header: 'DATE', x: 2 },
      { header: 'FOR', x: 24, width: 46 },
      { header: 'METHOD', x: 72, width: 24 },
      { header: 'NOTE', x: 98, width: 60 },
      {
        header: 'AMOUNT (Rs.)',
        x: 184,
        align: 'right',
        bold: true,
        color: (_c, row) => (row[2] === 'VOIDED' ? MUTED_TEXT : GREEN),
      },
    ],
    payments.map((p) => [
      reportDate(p.date),
      p.forLabel,
      p.voided ? 'VOIDED' : p.method,
      p.note,
      p.voided ? `(${money(p.amount)})` : money(p.amount),
    ]),
    'No payments recorded for this period.',
    towardSalary.length ? ['', '', '', totalLabel, money(sumOf(towardSalary.map((p) => p.amount)))] : undefined,
  )
}

/**
 * A monthly employee's salary worked out, then how it was settled. They are
 * settled in full each month — nothing is carried over — so this shows what
 * they received, never a pending balance.
 */
function drawEmployeeSettlement(doc: jsPDF, y: number, r: EmployeeSalaryReport): number {
  const minus = (v: number) => `- ${rs(v)}`
  const rows = [{ label: 'Monthly salary', value: rs(r.monthlySalary) }]
  if (r.absentDeduction > 0) {
    rows.push({ label: `Less ${r.absentDays} ${r.absentDays === 1 ? 'day' : 'days'} absent`, value: minus(r.absentDeduction) })
  }
  if (r.halfDayDeduction > 0) {
    rows.push({ label: `Less ${r.halfDays} half ${r.halfDays === 1 ? 'day' : 'days'}`, value: minus(r.halfDayDeduction) })
  }
  if (r.overDutyPay > 0) {
    rows.push({ label: `Add ${r.overDutyDays} over duty`, value: `+ ${rs(r.overDutyPay)}` })
  }
  const settled = r.paid > 0
  if (settled) {
    rows.push({ label: 'Salary for the month', value: rs(r.payable) })
    if (r.fromAdvance > 0) rows.push({ label: 'Taken from advance', value: minus(r.fromAdvance) })
    const cash = sumOf([r.paid, -r.fromAdvance])
    if (r.advanceOutstanding > 0) rows.push({ label: 'Advance still with employee', value: rs(r.advanceOutstanding) })
    return drawSummaryBlock(doc, y, rows, { label: 'RECEIVED IN HAND', value: rs(cash) })
  }
  if (r.advanceToDeduct > 0) {
    rows.push({ label: 'Salary for the month', value: rs(r.payable) })
    rows.push({ label: 'Advance to deduct', value: minus(r.advanceToDeduct) })
    return drawSummaryBlock(doc, y, rows, { label: 'NET SALARY', value: rs(sumOf([r.payable, -r.advanceToDeduct])) })
  }
  return drawSummaryBlock(doc, y, rows, { label: 'SALARY FOR THE MONTH', value: rs(r.payable) })
}

/** Short text for a calendar cell. */
const GRID_STATUS: Record<string, string> = {
  Present: 'Present',
  Absent: 'Absent',
  'Half Day': 'Half Day',
  'Paid Leave': 'Leave',
  'Weekly Off': 'Week Off',
  Holiday: 'Holiday',
  'Not marked': '-',
}

/**
 * A month as a Monday-first calendar: each day's mark, and "+ Over duty"
 * under it. Far shorter than a row per day, so the slip keeps to one page.
 */
function drawMonthGrid(doc: jsPDF, startY: number, days: { date: string; status: string; overDuty: boolean }[]): number {
  if (days.length === 0) return startY
  const headH = 6
  const cellH = 10.5
  const cellW = REPORT_W / 7
  const lead = (new Date(`${days[0].date}T00:00:00`).getDay() + 6) % 7
  const weeks = Math.ceil((lead + days.length) / 7)
  let y = ensureSpace(doc, startY, headH + weeks * cellH + 2)
  const x0 = REPORT_MARGIN

  doc.setFillColor(...NAVY)
  doc.rect(x0, y, REPORT_W, headH, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.6)
  doc.setTextColor(255, 255, 255)
  ;['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].forEach((d, i) =>
    doc.text(d, x0 + i * cellW + cellW / 2, y + 4.2, { align: 'center' }),
  )
  y += headH

  days.forEach((d, i) => {
    const slot = lead + i
    const cx = x0 + (slot % 7) * cellW
    const cy = y + Math.floor(slot / 7) * cellH
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6.8)
    doc.setTextColor(...MUTED_TEXT)
    doc.text(String(Number(d.date.slice(8))), cx + 1.6, cy + 3.2)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(...(attendanceColor(d.status) ?? DARK_TEXT))
    doc.text(GRID_STATUS[d.status] ?? d.status, cx + cellW / 2, cy + (d.overDuty ? 5.6 : 6.8), { align: 'center' })
    if (d.overDuty) {
      doc.setFontSize(6.8)
      doc.setTextColor(...NAVY)
      doc.text('+ Over duty', cx + cellW / 2, cy + 9, { align: 'center' })
    }
  })

  doc.setDrawColor(...BORDER_GRAY)
  doc.setLineWidth(0.2)
  doc.rect(x0, y, REPORT_W, weeks * cellH, 'S')
  for (let c = 1; c < 7; c++) doc.line(x0 + c * cellW, y, x0 + c * cellW, y + weeks * cellH)
  for (let w = 1; w < weeks; w++) doc.line(x0, y + w * cellH, x0 + REPORT_W, y + w * cellH)
  return y + weeks * cellH
}

/** One worker's section: who, the saved records, the calculation and the payments. */
function drawSalaryWorker(doc: jsPDF, startY: number, r: SalaryWorkerReport): number {
  let y = drawPartyBlock(doc, startY, `${SALARY_PARTY[r.kind]} · ${r.periodLabel}`, r.name)

  if (r.kind === 'operator') {
    const cf = r.carriedForward
    y = drawKeyFigures(doc, y, [
      { label: 'Produced', value: `${num(r.productionKg)} kg` },
      { label: 'Earned', value: rs(r.payable) },
      { label: 'Paid', value: rs(r.paid), tone: 'green' },
      cf < 0
        ? { label: 'Advance with him', value: rs(-cf), tone: 'gray' }
        : { label: 'Carry forward', value: rs(cf), tone: cf > 0 ? 'red' : 'gray' },
    ])
    y = drawSectionTitle(doc, y, 'Day-wise Production & Extra Wages')
    y = drawReportTable(
      doc,
      y,
      [
        { header: 'DATE', x: 2 },
        { header: 'DAY', x: 24 },
        { header: 'PRODUCED / WORK', x: 36, width: 70 },
        { header: 'QTY (KG)', x: 128, align: 'right' },
        { header: 'RATE/KG', x: 152, align: 'right' },
        { header: 'AMOUNT (Rs.)', x: 184, align: 'right', bold: true },
      ],
      r.lines.map((l) => [
        reportDate(l.date),
        weekdayOf(l.date),
        l.produced,
        l.kg === null ? '' : num(l.kg),
        l.rate === null ? '' : l.rate.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 }),
        money(l.amount),
      ]),
      'No production or extra wages recorded.',
      r.lines.length ? ['', '', 'TOTAL', num(r.productionKg), '', money(r.payable)] : undefined,
    )
    if (r.byType.length) {
      y = drawSectionTitle(doc, y, 'Production Totals')
      y = drawReportTable(
        doc,
        y,
        [
          { header: 'PRODUCED', x: 2, width: 100 },
          { header: 'QTY (KG)', x: 140, align: 'right' },
          { header: 'AMOUNT (Rs.)', x: 184, align: 'right', bold: true },
        ],
        r.byType.map((t) => [t.name, num(t.kg), money(t.amount)]),
        '',
        ['TOTAL PRODUCTION', num(r.productionKg), money(r.productionAmount)],
      )
    }
    if (r.periods.length > 1) y = drawSalaryPeriods(doc, y, r.periods)
    // Running account: what was owed before, plus what was earned, less what was paid.
    const bf = r.broughtForward
    const due = Math.round((bf + r.payable) * 100) / 100
    y = drawSummaryBlock(
      doc,
      y,
      [
        {
          label: bf < 0 ? 'Brought forward (advance held)' : 'Brought forward (still to pay)',
          value: bf < 0 ? `- ${rs(-bf)}` : rs(bf),
        },
        { label: 'Production amount', value: rs(r.productionAmount) },
        { label: 'Extra daily wages', value: rs(r.extraAmount) },
        { label: 'Total due', value: rs(due) },
        { label: 'Paid', value: `- ${rs(r.paid)}` },
      ],
      cf < 0
        ? { label: 'ADVANCE WITH HIM', value: rs(-cf) }
        : { label: 'CARRY FORWARD', value: rs(cf) },
    )
    return drawSalaryPayments(doc, y, r.payments, 'PAID')
  } else if (r.kind === 'daily_wage') {
    y = drawKeyFigures(doc, y, [
      { label: 'Days present', value: String(r.present), note: `${r.absent} absent${r.unmarked ? ` · ${r.unmarked} not marked` : ''}` },
      { label: 'Wage', value: rs(r.payable) },
      { label: 'Received', value: rs(r.paid), tone: 'green' },
    ])
    y = drawSectionTitle(doc, y, 'Attendance (Sunday to Saturday)')
    y = drawReportTable(
      doc,
      y,
      [
        { header: 'DATE', x: 2 },
        { header: 'DAY', x: 26 },
        { header: 'ATTENDANCE', x: 42, color: attendanceColor },
        { header: 'DAILY WAGE (Rs.)', x: 140, align: 'right' },
        { header: 'WAGE (Rs.)', x: 184, align: 'right', bold: true },
      ],
      r.days.map((d) => [reportDate(d.date), weekdayOf(d.date), d.status, money(d.rate), money(d.wage)]),
      'No days in this period.',
      ['', '', `${r.present} PRESENT · ${r.absent} ABSENT`, '', money(r.payable)],
    )
    if (r.periods.length > 1) y = drawSalaryPeriods(doc, y, r.periods)
    // Paid in cash on the Saturday: the payments below are what was received.
    return drawSalaryPayments(doc, y, r.payments, 'RECEIVED')
  } else {
    const extras = [
      r.halfDays ? `${r.halfDays} half ${r.halfDays === 1 ? 'day' : 'days'}` : '',
      r.overDutyDays ? `${r.overDutyDays} over duty` : '',
    ].filter(Boolean)
    y = drawKeyFigures(doc, y, [
      { label: 'Monthly salary', value: rs(r.monthlySalary), tone: 'gray' },
      { label: 'Salary for the month', value: rs(r.payable), note: extras.join(' · ') || undefined },
      r.paid > 0
        ? { label: 'Settled', value: rs(r.paid), tone: 'green', note: r.fromAdvance > 0 ? `incl. Rs. ${money(r.fromAdvance)} from advance` : undefined }
        : { label: 'Settled', value: 'Not yet', tone: 'gray' },
    ])
    y = drawSectionTitle(doc, y, 'Monthly Attendance')
    y = drawMonthGrid(doc, y, r.days)
    // The month's counts on one line, so the slip stays on one page.
    doc.setFillColor(...BAND_BG)
    doc.rect(REPORT_MARGIN, y + 1, REPORT_W, 7.5, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.2)
    doc.setTextColor(...DARK_TEXT)
    doc.text(
      fitToWidth(
        doc,
        [...r.counts.filter((c) => c.days > 0).map((c) => `${c.label}: ${c.days}`), `Days in month: ${r.daysInMonth}`].join('   |   '),
        REPORT_W - 6,
      ),
      REPORT_MARGIN + 3,
      y + 6,
    )
    y += 10
    y = drawNote(
      doc,
      y,
      `One day's pay = Rs. ${money(r.monthlySalary)} / ${r.daysInMonth} days = Rs. ${money(r.perDay)}. ` +
        (r.mode === 'fixed'
          ? 'Fixed monthly salary - absent days and half days are not cut. '
          : 'A full day is cut for each day absent and half a day for each half day; paid leave, weekly offs and holidays are paid. ') +
        'Each over duty adds one day\'s pay. Salary is settled every month; nothing is carried forward.',
    )
    y = drawEmployeeSettlement(doc, y, r)
    return drawSalaryPayments(doc, y, r.payments, 'SETTLED')
  }
}

/** The two copies of a wage slip or register: one kept, one given to the workers. */
const WAGE_COPIES = ['Office copy', 'Employee copy'] as const

/*
 * Daily wage is paid in cash on the Saturday, so its slip and register are
 * receipts: they show what each worker received — no pending or due — and
 * both copies share one A4 sheet, top and bottom, with a cut line between
 * (the same halves as the bill).
 */
const WAGE_COPY_TOPS = [MARGIN_Y, MARGIN_Y + COPY_H + CUT_GUTTER] as const

/** What a daily wage worker is handed: the payment recorded, or the week's wage when none is recorded yet. */
const wageReceived = (paid: number, wage: number) => (paid > 0 ? paid : wage)

/** Compact header for one half-page copy: logo left; title, week and which copy right. */
function drawWageCopyHeader(doc: jsPDF, top: number, title: string, periodLabel: string, copy: string): number {
  const logoH = drawLogo(doc, REPORT_MARGIN, top, 44)
  const right = PAGE_W - REPORT_MARGIN
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.setTextColor(...NAVY)
  doc.text(title.toUpperCase(), right, top + 4.5, { align: 'right' })
  doc.setFillColor(...RED)
  doc.rect(right - 24, top + 6.1, 24, 0.8, 'F')
  doc.setFontSize(8.6)
  doc.setTextColor(...DARK_TEXT)
  doc.text(periodLabel, right, top + 10.6, { align: 'right' })
  doc.setFontSize(7.4)
  doc.setTextColor(...MUTED_TEXT)
  doc.text(copy.toUpperCase(), right, top + 14.4, { align: 'right' })
  const ruleY = Math.max(top + logoH, top + 15.5) + 1
  doc.setFillColor(...NAVY)
  doc.rect(REPORT_MARGIN, ruleY, REPORT_W, 0.8, 'F')
  doc.setFillColor(...RED)
  doc.rect(REPORT_MARGIN, ruleY + 0.8, REPORT_W, 0.4, 'F')
  return ruleY + 5
}

/** Dashed "cut here" line in the gutter between the two copies. */
function drawCutLine(doc: jsPDF) {
  const cutY = MARGIN_Y + COPY_H + CUT_GUTTER / 2
  doc.setDrawColor(...BORDER_GRAY)
  doc.setLineWidth(0.3)
  doc.setLineDashPattern([1.6, 1.6], 0)
  doc.line(MARGIN_X, cutY, PAGE_W - MARGIN_X, cutY)
  doc.setLineDashPattern([], 0)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(6)
  doc.setTextColor(...MUTED_TEXT)
  doc.text('cut here', PAGE_W / 2, cutY - 1.2, { align: 'center' })
}

/** "Received Rs. X" with a line to sign on. */
function drawReceivedSignature(doc: jsPDF, y: number, name: string, amount: number): number {
  doc.setDrawColor(...BORDER_GRAY)
  doc.setLineWidth(0.3)
  doc.rect(REPORT_MARGIN, y, REPORT_W, 22, 'S')
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.6)
  doc.setTextColor(...DARK_TEXT)
  const amountText = amount > 0 ? `Rs. ${money(amount)}` : 'Rs. ______________'
  doc.text(`I, ${name}, have received ${amountText} for the week above.`, REPORT_MARGIN + 3, y + 6)
  doc.setDrawColor(...DARK_TEXT)
  doc.line(REPORT_MARGIN + 3, y + 17, REPORT_MARGIN + 70, y + 17)
  doc.line(PAGE_W - REPORT_MARGIN - 70, y + 17, PAGE_W - REPORT_MARGIN - 3, y + 17)
  doc.setFontSize(7.5)
  doc.setTextColor(...MUTED_TEXT)
  doc.text('Employee signature', REPORT_MARGIN + 3, y + 20.5)
  doc.text('Paid by (signature)', PAGE_W - REPORT_MARGIN - 70, y + 20.5)
  return y + 22
}

/** One copy of a daily wage slip: the worker, the week day by day, and the amount received. */
function drawDailyWageSlipCopy(doc: jsPDF, top: number, r: DailyWageSalaryReport, copy: string) {
  let y = drawWageCopyHeader(doc, top, 'Daily Wage Slip', r.periodLabel, copy)
  const x0 = REPORT_MARGIN

  // Who
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.4)
  doc.setTextColor(...MUTED_TEXT)
  doc.text('EMPLOYEE', x0, y + 2)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.setTextColor(...DARK_TEXT)
  doc.text(fitToWidth(doc, r.name, 120), x0, y + 8)
  const rates = [...new Set(r.days.map((d) => d.rate))]
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.6)
  doc.setTextColor(...MUTED_TEXT)
  doc.text(`Daily wage Rs. ${rates.map((x) => money(x)).join(' / ')}`, PAGE_W - REPORT_MARGIN, y + 8, { align: 'right' })
  y += 13

  // The week, one column per day.
  const cellW = REPORT_W / r.days.length
  doc.setFillColor(...NAVY)
  doc.rect(x0, y, REPORT_W, 6.5, 'F')
  r.days.forEach((d, i) => {
    const cx = x0 + i * cellW + cellW / 2
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.6)
    doc.setTextColor(255, 255, 255)
    doc.text(`${weekdayOf(d.date).toUpperCase()} ${Number(d.date.slice(8))}`, cx, y + 4.4, { align: 'center' })
    doc.setFontSize(8.4)
    doc.setTextColor(...(d.status === 'Present' ? GREEN : d.status === 'Absent' ? RED : MUTED_TEXT))
    doc.text(d.status === 'Not marked' ? '-' : d.status, cx, y + 11.6, { align: 'center' })
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(...DARK_TEXT)
    doc.text(d.wage > 0 ? money(d.wage) : '-', cx, y + 17.6, { align: 'center' })
  })
  doc.setDrawColor(...BORDER_GRAY)
  doc.setLineWidth(0.2)
  doc.rect(x0, y, REPORT_W, 20.5, 'S')
  for (let i = 1; i < r.days.length; i++) doc.line(x0 + i * cellW, y, x0 + i * cellW, y + 20.5)
  doc.line(x0, y + 14, x0 + REPORT_W, y + 14)
  y += 24

  // The amount received.
  const received = wageReceived(r.paid, r.payable)
  doc.setFillColor(...BAND_BG)
  doc.rect(x0, y, REPORT_W, 13, 'F')
  doc.setFillColor(...GREEN)
  doc.rect(x0, y, 1.4, 13, 'F')
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.6)
  doc.setTextColor(...DARK_TEXT)
  doc.text(
    `${r.present} ${r.present === 1 ? 'day' : 'days'} present${rates.length === 1 ? ` x Rs. ${money(rates[0])}` : ''}`,
    x0 + 4,
    y + 8,
  )
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.4)
  doc.setTextColor(...MUTED_TEXT)
  doc.text('AMOUNT RECEIVED', PAGE_W - REPORT_MARGIN - 48, y + 8, { align: 'right' })
  doc.setFontSize(13)
  doc.setTextColor(...GREEN)
  doc.text(rs(received), PAGE_W - REPORT_MARGIN - 3, y + 8.6, { align: 'right' })
  y += 17

  drawReceivedSignature(doc, y, r.name, received)
}

export function generateSalaryWorkerDoc(r: SalaryWorkerReport): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  if (r.kind === 'daily_wage') {
    // Both copies on one sheet; each is signed when the wage is handed over.
    WAGE_COPIES.forEach((copy, i) => drawDailyWageSlipCopy(doc, WAGE_COPY_TOPS[i], r, copy))
    drawCutLine(doc)
    return doc
  }
  const y = drawReportHeader(doc, SALARY_TITLE[r.kind], r.periodLabel)
  drawSalaryWorker(doc, y, r)
  return finishReport(doc)
}

export function generateSalaryWorkerBlob(r: SalaryWorkerReport) {
  return reportBlob(generateSalaryWorkerDoc(r), `Salary_${slug(r.name)}_${slug(r.periodLabel)}.pdf`)
}

/**
 * All three kinds of worker for a period: grand totals, a summary table per
 * kind, then every worker's own section with their saved records.
 */
export function generateSalaryConsolidatedDoc(report: SalaryConsolidatedReport): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  let y = drawReportHeader(doc, 'Salary Report', report.periodLabel)

  const all = report.sections.flatMap((s) => s.rows)
  const payable = sumOf(all.map((r) => r.payable))
  const paid = sumOf(all.map((r) => r.paid))
  // Monthly staff carry nothing over: their month is settled or not yet, never "pending".
  const pending = sumOf(report.sections.filter((s) => !s.settled).flatMap((s) => s.rows.map((r) => r.pending)))
  const notSettled = sumOf(report.sections.filter((s) => s.settled).flatMap((s) => s.rows.map((r) => r.pending)))
  const onlyMonthly = report.sections.length > 0 && report.sections.every((s) => s.settled)
  y = drawKeyFigures(doc, y, [
    { label: 'Total salary', value: rs(payable) },
    { label: onlyMonthly ? 'Settled' : 'Paid', value: rs(paid), tone: 'green' },
    onlyMonthly
      ? { label: 'Not settled yet', value: rs(notSettled), tone: 'gray' }
      : { label: 'Pending', value: rs(pending), tone: pending > 0 ? 'red' : 'gray' },
    { label: 'Cash paid out', value: rs(report.cashPaidOut), tone: 'gray', note: 'salary + advances, by paid date' },
  ])

  for (const section of report.sections) {
    y = drawSectionTitle(doc, y, section.title)
    if (section.settled) {
      y = drawSettledSection(doc, y, section.rows)
      continue
    }
    y = drawReportTable(
      doc,
      y,
      [
        { header: 'S.NO', x: 2 },
        { header: 'NAME', x: 14, width: 46 },
        { header: 'WORK', x: 62, width: 34 },
        { header: 'SALARY', x: 118, align: 'right' },
        { header: 'PAID', x: 140, align: 'right', color: () => GREEN },
        { header: 'PENDING', x: 162, align: 'right', color: (c) => (c === money(0) ? undefined : RED) },
        { header: 'STATUS', x: 165, width: 21, color: statusColor },
      ],
      section.rows.map((r, i) => [
        String(i + 1),
        r.name,
        r.work,
        money(r.payable),
        money(r.paid),
        money(r.pending),
        r.status,
      ]),
      'No one in this period.',
      section.rows.length
        ? [
            '',
            'TOTAL',
            '',
            money(sumOf(section.rows.map((r) => r.payable))),
            money(sumOf(section.rows.map((r) => r.paid))),
            money(sumOf(section.rows.map((r) => r.pending))),
            '',
          ]
        : undefined,
    )
  }

  y = drawSummaryBlock(
    doc,
    y,
    [
      ...report.sections.map((s) => ({ label: s.title, value: rs(sumOf(s.rows.map((r) => r.payable))) })),
      { label: 'Grand total salary', value: rs(payable) },
      { label: onlyMonthly ? 'Settled' : 'Paid', value: rs(paid) },
      ...(report.advanceOutstanding > 0 ? [{ label: 'Advances not yet adjusted', value: rs(report.advanceOutstanding) }] : []),
      ...(notSettled > 0 && !onlyMonthly ? [{ label: 'Monthly salary not settled yet', value: rs(notSettled) }] : []),
    ],
    onlyMonthly
      ? { label: 'SETTLED', value: rs(paid) }
      : { label: 'GRAND PENDING', value: rs(pending) },
  )

  for (const worker of report.workers) {
    y = newReportPage(doc)
    y = drawSalaryWorker(doc, y, worker)
  }

  return finishReport(doc)
}

/** Monthly staff: the month's salary, how it was settled, and whether it has been. */
function drawSettledSection(
  doc: jsPDF,
  y: number,
  rows: SalaryConsolidatedReport['sections'][number]['rows'],
): number {
  const cash = (r: (typeof rows)[number]) => sumOf([r.paid, -r.fromAdvance])
  return drawReportTable(
    doc,
    y,
    [
      { header: 'S.NO', x: 2 },
      { header: 'NAME', x: 14, width: 44 },
      { header: 'ATTENDANCE', x: 60, width: 40 },
      { header: 'SALARY', x: 120, align: 'right' },
      { header: 'FROM ADVANCE', x: 144, align: 'right' },
      { header: 'IN HAND', x: 164, align: 'right', color: () => GREEN },
      { header: 'STATUS', x: 166, width: 20, color: statusColor },
    ],
    rows.map((r, i) => [
      String(i + 1),
      r.name,
      r.work,
      money(r.payable),
      money(r.fromAdvance),
      money(cash(r)),
      r.status,
    ]),
    'No one in this period.',
    rows.length
      ? [
          '',
          'TOTAL',
          '',
          money(sumOf(rows.map((r) => r.payable))),
          money(sumOf(rows.map((r) => r.fromAdvance))),
          money(sumOf(rows.map(cash))),
          '',
        ]
      : undefined,
  )
}

export function generateSalaryConsolidatedBlob(report: SalaryConsolidatedReport) {
  return reportBlob(generateSalaryConsolidatedDoc(report), `Salary_Report_${slug(report.periodLabel)}.pdf`)
}

/* --------------------------------------------------- daily wage register */

export type DailyWageRegisterReport = {
  periodLabel: string
  /** The seven dates, Sunday first. */
  days: string[]
  rows: {
    name: string
    /** 'P', 'A' or '' (not marked), one per day. */
    marks: string[]
    present: number
    /** "500" — or "500/550" when the rate changed during the week. */
    rateText: string
    /** Paid in cash on the Saturday: the payment recorded, else the week's wage. */
    received: number
  }[]
}

const REG_HEAD_H = 9
const REG_TOTAL_H = 7
/** Room under the table for the Prepared by / Approved by lines (line 9 mm down, label under it). */
const REG_SIGN_H = 14
/** x offsets from the margin; widths add up to the 186 mm page width. */
const REG = {
  sno: 0,
  name: 7,
  day0: 47,
  dayW: 7,
  days: 96,
  rate: 107,
  amount: 124,
  sign: 148,
  end: 186,
} as const

/**
 * The register grid. `paginate` lets a long list run onto more pages (with
 * the header repeated); a half-page copy is sized beforehand so it fits.
 */
function drawRegisterTable(
  doc: jsPDF,
  startY: number,
  report: DailyWageRegisterReport,
  rowH: number,
  paginate: boolean,
): number {
  let y = startY
  const x0 = REPORT_MARGIN
  const vlines = [
    REG.name,
    ...report.days.map((_, i) => REG.day0 + i * REG.dayW),
    REG.days,
    REG.rate,
    REG.amount,
    REG.sign,
  ]
  const grid = (top: number, h: number) => {
    doc.setDrawColor(...BORDER_GRAY)
    doc.setLineWidth(0.2)
    for (const v of vlines) doc.line(x0 + v, top, x0 + v, top + h)
    doc.rect(x0, top, REPORT_W, h, 'S')
  }

  const drawHeader = () => {
    doc.setFillColor(...NAVY)
    doc.rect(x0, y, REPORT_W, REG_HEAD_H, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.2)
    doc.setTextColor(255, 255, 255)
    const one = y + 5.8
    const l1 = y + 3.9
    const l2 = y + 7.6
    doc.text('#', x0 + 3.5, one, { align: 'center' })
    doc.text('NAME', x0 + REG.name + 1.5, one)
    report.days.forEach((d, i) => {
      const cx = x0 + REG.day0 + i * REG.dayW + REG.dayW / 2
      doc.text(weekdayOf(d).slice(0, 2).toUpperCase(), cx, l1, { align: 'center' })
      doc.text(String(Number(d.slice(8))), cx, l2, { align: 'center' })
    })
    doc.text('DAYS', x0 + (REG.days + REG.rate) / 2, one, { align: 'center' })
    doc.text('RATE', x0 + REG.amount - 1.5, one, { align: 'right' })
    doc.text('AMOUNT', x0 + REG.sign - 1.5, l1, { align: 'right' })
    doc.text('RECEIVED', x0 + REG.sign - 1.5, l2, { align: 'right' })
    doc.text('SIGNATURE', x0 + (REG.sign + REG.end) / 2, one, { align: 'center' })
    y += REG_HEAD_H
  }

  if (paginate) y = ensureSpace(doc, y, REG_HEAD_H + rowH * 2)
  drawHeader()

  report.rows.forEach((r, i) => {
    if (paginate && y + rowH > REPORT_BOTTOM) {
      y = newReportPage(doc)
      drawHeader()
    }
    if (i % 2 === 1) {
      doc.setFillColor(...ROW_ALT_BG)
      doc.rect(x0, y, REG.sign, rowH, 'F')
    }
    const mid = y + rowH / 2 + 1.2
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.2)
    doc.setTextColor(...DARK_TEXT)
    doc.text(String(i + 1), x0 + 3.5, mid, { align: 'center' })
    doc.setFont('helvetica', 'bold')
    doc.text(fitToWidth(doc, r.name, REG.day0 - REG.name - 3), x0 + REG.name + 1.5, mid)
    r.marks.forEach((m, d) => {
      if (!m) return
      doc.setTextColor(...(m === 'P' ? GREEN : RED))
      doc.text(m, x0 + REG.day0 + d * REG.dayW + REG.dayW / 2, mid, { align: 'center' })
    })
    doc.setTextColor(...DARK_TEXT)
    doc.text(String(r.present), x0 + (REG.days + REG.rate) / 2, mid, { align: 'center' })
    doc.setFont('helvetica', 'normal')
    doc.text(fitToWidth(doc, r.rateText, REG.amount - REG.rate - 3), x0 + REG.amount - 1.5, mid, { align: 'right' })
    doc.setFont('helvetica', 'bold')
    doc.text(r.received > 0 ? money(r.received) : '-', x0 + REG.sign - 1.5, mid, { align: 'right' })
    grid(y, rowH)
    y += rowH
  })

  // Totals
  if (paginate && y + REG_TOTAL_H > REPORT_BOTTOM) {
    y = newReportPage(doc)
    drawHeader()
  }
  doc.setFillColor(...BAND_BG)
  doc.rect(x0, y, REPORT_W, REG_TOTAL_H, 'F')
  doc.setDrawColor(...NAVY)
  doc.setLineWidth(0.4)
  doc.line(x0, y, x0 + REPORT_W, y)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.2)
  doc.setTextColor(...NAVY)
  doc.text('TOTAL', x0 + REG.name + 1.5, y + 4.8)
  doc.text(String(report.rows.reduce((n, r) => n + r.present, 0)), x0 + (REG.days + REG.rate) / 2, y + 4.8, {
    align: 'center',
  })
  doc.text(money(sumOf(report.rows.map((r) => r.received))), x0 + REG.sign - 1.5, y + 4.8, { align: 'right' })
  return y + REG_TOTAL_H
}

/** Prepared by / Approved by lines under the register. */
function drawRegisterSignOff(doc: jsPDF, y: number) {
  doc.setDrawColor(...DARK_TEXT)
  doc.setLineWidth(0.3)
  doc.line(REPORT_MARGIN, y, REPORT_MARGIN + 60, y)
  doc.line(PAGE_W - REPORT_MARGIN - 60, y, PAGE_W - REPORT_MARGIN, y)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(...MUTED_TEXT)
  doc.text('Prepared by', REPORT_MARGIN, y + 4)
  doc.text('Approved by', PAGE_W - REPORT_MARGIN - 60, y + 4)
}

/** "P = present · A = absent · 4 workers · Total received Rs. 7,600". */
function registerLegend(report: DailyWageRegisterReport): string {
  const n = report.rows.length
  return `P = present, A = absent. ${n} ${n === 1 ? 'employee' : 'employees'} - total received ${rs(
    sumOf(report.rows.map((r) => r.received)),
  )}. Each employee signs on receiving the amount.`
}

/**
 * The week's daily wage register: every worker's Sunday–Saturday attendance
 * and the amount received, with a box for each to sign. Two copies — one for
 * the office file, one for the workers — on one sheet when the list fits in
 * half a page; otherwise each copy on its own pages.
 */
export function generateDailyWageRegisterDoc(report: DailyWageRegisterReport): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })

  // Half a sheet minus the header, legend, table header, total, sign-off and
  // a little air above the cut line.
  const fixed = 22 + 8 + REG_HEAD_H + REG_TOTAL_H + REG_SIGN_H + 4
  const rowH = Math.min(9, (COPY_H - fixed) / Math.max(1, report.rows.length))

  if (rowH >= 6.5) {
    WAGE_COPIES.forEach((copy, i) => {
      let y = drawWageCopyHeader(doc, WAGE_COPY_TOPS[i], 'Daily Wage Register', report.periodLabel, copy)
      y = drawNote(doc, y, registerLegend(report))
      y = drawRegisterTable(doc, y + 1, report, rowH, false)
      drawRegisterSignOff(doc, y + 9)
    })
    drawCutLine(doc)
    return doc
  }

  // Too many workers for half a page: each copy on its own page(s).
  WAGE_COPIES.forEach((copy, i) => {
    if (i > 0) doc.addPage()
    let y = drawReportHeader(doc, 'Daily Wage Register', `${report.periodLabel} · ${copy}`)
    y = drawNote(doc, y, registerLegend(report))
    y = drawRegisterTable(doc, y + 2, report, 11, true)
    y = ensureSpace(doc, y + 16, 12)
    drawRegisterSignOff(doc, y)
  })
  return finishReport(doc)
}

export function generateDailyWageRegisterBlob(report: DailyWageRegisterReport) {
  return reportBlob(generateDailyWageRegisterDoc(report), `Daily_Wage_Register_${slug(report.periodLabel)}.pdf`)
}
