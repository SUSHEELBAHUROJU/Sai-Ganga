import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { formatExpensePeriod } from '../lib/expensePeriod'
import { formatShortDate } from '../lib/date'
import { formatQty, formatRupees } from '../lib/format'

/**
 * cost: expenses counted in the period they pay for (August's electricity
 *   bill is in August even if paid in September), shared by days when a
 *   period runs past the report's range.
 * paid: expenses counted on the day the money went out — the cash view.
 * Purchases are counted on their purchase date either way.
 */
export type ExpenseBasis = 'cost' | 'paid'

export type PurchaseReportLine = {
  entry_date: string
  supplier: string
  item: string
  quantityKg: number
  /** The rate the purchase was priced at. null on rows old enough to predate
   *  per-kg pricing and to carry no cost to derive it from. */
  ratePerKg: number | null
  /** null on rows recorded before a purchase price was required — shown as
   *  "—" rather than 0.00, which would read as "this cost nothing". */
  purchasePrice: number | null
  /** GST and other charges on the supplier's bill. */
  extra: number
  transport: number
  total: number | null
}

export type ExpenseReportLine = {
  entry_date: string
  category: string
  amount: number
  notes: string | null
}

export type ExpenseReport = {
  purchases: PurchaseReportLine[]
  salaries: ExpenseReportLine[]
  otherExpenses: ExpenseReportLine[]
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

/**
 * Everything that money went out on in a period: both kinds of purchase plus
 * every recorded expense. Rows are fetched directly rather than aggregated in
 * Postgres because the report lists each transaction individually — the same
 * reasoning useDailyReport applies to its purchase lists, and the volumes here
 * (purchases and expenses for a month) are small.
 *
 * Legacy rows are tolerated throughout: cost was optional before it became
 * mandatory, and suppliers were free text, so both are coalesced rather than
 * assumed present.
 */
export function useExpenseReport(fromDate: string, toDate: string, basis: ExpenseBasis = 'cost') {
  return useQuery({
    queryKey: ['reports', 'expenses', fromDate, toDate, basis],
    queryFn: async (): Promise<ExpenseReport> => {
      const [rawPurchases, scrapPurchases, expenses, returns] = await Promise.all([
        supabase
          .from('raw_material_purchases')
          .select(
            'entry_date, total_qty_kg, cost, price_per_kg, extra_charges, transport_charges, supplier_name, raw_material_types(name), raw_material_suppliers(name)',
          )
          .gte('entry_date', fromDate)
          .lte('entry_date', toDate)
          .order('entry_date', { ascending: true }),
        supabase
          .from('scrap_purchases')
          .select(
            'entry_date, quantity_kg, cost, price_per_kg, extra_charges, transport_charges, scrap_dealers(name), scrap_types(name)',
          )
          .gte('entry_date', fromDate)
          .lte('entry_date', toDate)
          .order('entry_date', { ascending: true }),
        basis === 'cost'
          ? supabase.rpc('expense_allocations', { p_from: fromDate, p_to: toDate })
          : supabase
              .from('expenses')
              .select('entry_date, period_start, period_end, amount, units, notes, expense_categories(name, is_salary)')
              .gte('entry_date', fromDate)
              .lte('entry_date', toDate)
              .order('entry_date', { ascending: true }),
        // Material sent back comes off the money spent, on the day it went back.
        supabase
          .from('raw_material_purchase_returns')
          .select(
            'return_date, quantity_kg, raw_material_purchases(total_qty_kg, cost, price_per_kg, extra_charges, supplier_name, raw_material_types(name), raw_material_suppliers(name))',
          )
          .gte('return_date', fromDate)
          .lte('return_date', toDate)
          .order('return_date', { ascending: true }),
      ])

      for (const result of [rawPurchases, scrapPurchases, expenses, returns]) {
        if (result.error) throw result.error
      }

      const toLine = (
        entry_date: string,
        supplier: string,
        item: string,
        quantityKg: number,
        costRaw: unknown,
        extraRaw: unknown,
        transportRaw: unknown,
        rateRaw: unknown,
      ): PurchaseReportLine => {
        const purchasePrice = costRaw == null ? null : Number(costRaw) || 0
        const extra = Number(extraRaw) || 0
        const transport = Number(transportRaw) || 0
        // Older rows stored only a total; show the rate it implies rather than
        // a blank column.
        const ratePerKg =
          rateRaw != null
            ? Number(rateRaw) || 0
            : purchasePrice !== null && quantityKg > 0
              ? Math.round((purchasePrice / quantityKg) * 100) / 100
              : null
        return {
          entry_date,
          supplier,
          item,
          quantityKg,
          ratePerKg,
          purchasePrice,
          extra,
          transport,
          total: purchasePrice === null ? null : purchasePrice + extra + transport,
        }
      }

      const purchases: PurchaseReportLine[] = [
        ...((rawPurchases.data ?? []) as any[]).map((r) =>
          toLine(
            r.entry_date,
            r.raw_material_suppliers?.name ?? r.supplier_name ?? '—',
            r.raw_material_types?.name ?? 'Raw material',
            Number(r.total_qty_kg) || 0,
            r.cost,
            r.extra_charges,
            r.transport_charges,
            r.price_per_kg,
          ),
        ),
        ...((scrapPurchases.data ?? []) as any[]).map((r) =>
          toLine(
            r.entry_date,
            r.scrap_dealers?.name ?? '—',
            r.scrap_types?.name ?? 'Scrap',
            Number(r.quantity_kg) || 0,
            r.cost,
            r.extra_charges,
            r.transport_charges,
            r.price_per_kg,
          ),
        ),
        ...((returns.data ?? []) as any[]).map((r) => {
          const p = r.raw_material_purchases
          const qty = Number(r.quantity_kg) || 0
          const rate =
            p?.price_per_kg != null
              ? Number(p.price_per_kg)
              : p?.cost != null && Number(p.total_qty_kg) > 0
                ? Number(p.cost) / Number(p.total_qty_kg)
                : null
          // The returned kg's share of the GST / other charges comes back too.
          const totalQty = Number(p?.total_qty_kg) || 0
          const extraBack =
            totalQty > 0 ? Math.round((qty * (Number(p?.extra_charges) || 0) * 100) / totalQty) / 100 : 0
          // Negative quantity and price, so the purchase totals net it off.
          return toLine(
            r.return_date,
            p?.raw_material_suppliers?.name ?? p?.supplier_name ?? '—',
            `Returned: ${p?.raw_material_types?.name ?? 'Raw material'}`,
            -qty,
            rate === null ? null : -Math.round(qty * rate * 100) / 100,
            -extraBack,
            0,
            rate,
          )
        }),
      ].sort((a, b) => a.entry_date.localeCompare(b.entry_date))

      const salaries: ExpenseReportLine[] = []
      const otherExpenses: ExpenseReportLine[] = []
      for (const row of (expenses.data ?? []) as any[]) {
        const fullAmount = Number(row.amount) || 0
        const isCost = basis === 'cost'
        const amount = isCost ? Number(row.allocated_amount) || 0 : fullAmount
        const partial = isCost && row.overlap_days < row.period_days
        // One description line carrying everything the owner needs to
        // recognise the entry: what it's for, what share is counted here,
        // when it was paid, meter units, and the typed note.
        const detail = [
          formatExpensePeriod(row.period_start, row.period_end, row.entry_date),
          partial ? `${row.overlap_days} of ${row.period_days} days of ${formatRupees(fullAmount)}` : null,
          isCost && (row.entry_date < fromDate || row.entry_date > toDate)
            ? `paid ${formatShortDate(row.entry_date)}`
            : null,
          row.units != null ? `${formatQty(Number(row.units))} units` : null,
          row.notes,
        ]
          .filter(Boolean)
          .join(' · ')
        const line: ExpenseReportLine = {
          entry_date: row.entry_date,
          category: (isCost ? row.category_name : row.expense_categories?.name) ?? 'Uncategorised',
          amount: Math.round(amount * 100) / 100,
          notes: detail || null,
        }
        const isSalary = isCost ? row.is_salary : row.expense_categories?.is_salary
        if (isSalary) salaries.push(line)
        else otherExpenses.push(line)
      }

      const sum = (nums: number[]) => nums.reduce((a, b) => a + b, 0)
      const purchaseCost = sum(purchases.map((p) => p.purchasePrice ?? 0))
      const extra = sum(purchases.map((p) => p.extra))
      const transport = sum(purchases.map((p) => p.transport))
      const salaryTotal = sum(salaries.map((s) => s.amount))
      const otherTotal = sum(otherExpenses.map((e) => e.amount))

      return {
        purchases,
        salaries,
        otherExpenses,
        totals: {
          purchaseCost,
          extra,
          transport,
          purchaseTotal: purchaseCost + extra + transport,
          salaries: salaryTotal,
          otherExpenses: otherTotal,
          grandTotal: purchaseCost + extra + transport + salaryTotal + otherTotal,
        },
      }
    },
  })
}
