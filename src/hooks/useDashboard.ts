import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'

/**
 * How far each kind of entry has been filled in — the latest date that has a
 * sale, a production entry and a payment received.
 *
 * The owner doesn't enter work as it happens: entries arrive in catch-up
 * sessions (mostly Sunday/Monday), on average ~4 days after the day they
 * belong to. "Today: 0 kg" says nothing in that pattern; "production is
 * entered up to 28 Nov" says exactly what's left to do.
 */
export type LastEntryDates = {
  sale: string | null
  production: string | null
  payment: string | null
}

export function useLastEntryDates() {
  return useQuery({
    queryKey: ['dashboard', 'last_entry_dates'],
    queryFn: async (): Promise<LastEntryDates> => {
      const [sale, production, payment] = await Promise.all([
        supabase.from('sales_entries').select('entry_date').order('entry_date', { ascending: false }).limit(1),
        supabase
          .from('production_entries')
          .select('entry_date')
          .order('entry_date', { ascending: false })
          .limit(1),
        supabase
          .from('ledger_transactions')
          .select('date')
          .eq('type', 'received')
          .order('date', { ascending: false })
          .limit(1),
      ])
      for (const r of [sale, production, payment]) if (r.error) throw r.error
      return {
        sale: sale.data?.[0]?.entry_date ?? null,
        production: production.data?.[0]?.entry_date ?? null,
        payment: payment.data?.[0]?.date ?? null,
      }
    },
  })
}

export type PeriodWork = { producedKg: number; soldKg: number }

/** Pipe kg made and sold between two dates (by entry date; voided bills excluded). */
export function usePeriodWork(fromDate: string, toDate: string) {
  return useQuery({
    queryKey: ['dashboard', 'period_work', fromDate, toDate],
    queryFn: async (): Promise<PeriodWork> => {
      const { data, error } = await supabase.rpc('rpc_daily_series', { p_from: fromDate, p_to: toDate })
      if (error) throw error
      let producedKg = 0
      let soldKg = 0
      for (const row of data ?? []) {
        producedKg += Number(row.produced_kg) || 0
        soldKg += Number(row.sold_kg) || 0
      }
      return { producedKg, soldKg }
    },
  })
}

/*
 * "Where did I leave off?" — shown at the top of the entry screens, because
 * entries are made in catch-up sessions days later and the first question is
 * which day was entered last. Keyed under 'dashboard' so every save (which
 * already invalidates 'dashboard') refreshes them.
 */

export type LastProduction = { date: string; pcs: number; kg: number; sizes: number }

/** The latest production date, with everything made that day. */
export function useLastProduction() {
  return useQuery({
    queryKey: ['dashboard', 'last_production'],
    queryFn: async (): Promise<LastProduction | null> => {
      const latest = await supabase
        .from('production_entries')
        .select('entry_date')
        .order('entry_date', { ascending: false })
        .limit(1)
      if (latest.error) throw latest.error
      const date = latest.data?.[0]?.entry_date
      if (!date) return null

      const { data, error } = await supabase
        .from('production_entries')
        .select('pipe_product_id, quantity, pipe_products(weight_kg)')
        .eq('entry_date', date)
      if (error) throw error
      let pcs = 0
      let kg = 0
      const sizes = new Set<string>()
      for (const row of data ?? []) {
        const weight = Number((row.pipe_products as { weight_kg?: number } | null)?.weight_kg) || 0
        pcs += row.quantity
        kg += row.quantity * weight
        sizes.add(row.pipe_product_id)
      }
      return { date, pcs, kg, sizes: sizes.size }
    },
  })
}

export type LastGranules = { date: string; kg: number; sources: string[] }

/** The latest recycled-granules date, with the kg made that day and from what scrap. */
export function useLastGranules() {
  return useQuery({
    queryKey: ['dashboard', 'last_granules'],
    queryFn: async (): Promise<LastGranules | null> => {
      const latest = await supabase
        .from('recycling_entries')
        .select('entry_date')
        .eq('output_mode', 'granules')
        .order('entry_date', { ascending: false })
        .limit(1)
      if (latest.error) throw latest.error
      const date = latest.data?.[0]?.entry_date
      if (!date) return null

      const { data, error } = await supabase
        .from('recycling_entries')
        .select('total_output_kg, scrap_types(name)')
        .eq('output_mode', 'granules')
        .eq('entry_date', date)
      if (error) throw error
      let kg = 0
      const sources = new Set<string>()
      for (const row of data ?? []) {
        kg += Number(row.total_output_kg) || 0
        const name = (row.scrap_types as { name?: string } | null)?.name
        if (name) sources.add(name)
      }
      return { date, kg, sources: [...sources] }
    },
  })
}

export type LastSaleBill = {
  billNumber: string
  date: string
  customerName: string
  kg: number
  amount: number
}

/** The latest active bill (by bill date, then by when it was made) and the kg on it. */
export function useLastSaleBill() {
  return useQuery({
    queryKey: ['dashboard', 'last_sale_bill'],
    queryFn: async (): Promise<LastSaleBill | null> => {
      const latest = await supabase
        .from('bills')
        .select('id, bill_number, bill_date, customer_name, grand_total')
        .eq('status', 'active')
        .order('bill_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(1)
      if (latest.error) throw latest.error
      const bill = latest.data?.[0]
      if (!bill) return null

      const { data, error } = await supabase
        .from('sales_entries')
        .select('quantity, pipe_products(weight_kg)')
        .eq('bill_id', bill.id)
      if (error) throw error
      const kg = (data ?? []).reduce(
        (sum, row) =>
          sum + row.quantity * (Number((row.pipe_products as { weight_kg?: number } | null)?.weight_kg) || 0),
        0,
      )
      return {
        billNumber: bill.bill_number,
        date: bill.bill_date,
        customerName: bill.customer_name,
        kg,
        amount: Number(bill.grand_total) || 0,
      }
    },
  })
}
