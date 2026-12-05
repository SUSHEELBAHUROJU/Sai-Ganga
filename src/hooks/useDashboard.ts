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
