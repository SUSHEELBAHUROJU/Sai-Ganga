import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'

/*
 * Reports → Stock Check-up and Stock Movement. Everything here is read live
 * from Postgres (see 20261216000000_stock_accuracy.sql); entry saves that can
 * change it invalidate ['stock_audit'].
 */

const KEY = ['stock_audit']

export type BillSalesMismatch = {
  bill_id: string
  bill_number: string
  bill_date: string
  customer_name: string
  pipe_product_id: string
  diameter_inches: number
  weight_kg: number
  bill_pcs: number
  stock_pcs: number
}

/** Active bills whose sale rows (what stock deducts) differ from the bill. */
export function useBillSalesMismatches() {
  return useQuery({
    queryKey: [...KEY, 'bill_sales'],
    staleTime: 0,
    queryFn: async (): Promise<BillSalesMismatch[]> => {
      const { data, error } = await supabase.rpc('rpc_bill_sales_mismatches')
      if (error) throw error
      return (data ?? []).map((r) => ({
        ...r,
        diameter_inches: Number(r.diameter_inches),
        weight_kg: Number(r.weight_kg),
        bill_pcs: Number(r.bill_pcs),
        stock_pcs: Number(r.stock_pcs),
      }))
    },
  })
}

/** Rewrites a bill's sale rows from its line items, so stock matches the bill. */
export function useResyncBillSales() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (billId: string) => {
      const { error } = await supabase.rpc('resync_bill_sales', { p_bill_id: billId })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: KEY })
      queryClient.invalidateQueries({ queryKey: ['finished_goods_stock'] })
      queryClient.invalidateQueries({ queryKey: ['records'] })
      queryClient.invalidateQueries({ queryKey: ['reports'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export type ReconciliationDay = {
  day: string
  stock_link: 'pipes' | 'granules'
  operator_kg: number
  stock_kg: number
}

/** Operator kg (Salary) vs stock kg (Add Production) per day and kind. */
export function useProductionReconciliation(fromDate: string, toDate: string) {
  return useQuery({
    queryKey: [...KEY, 'reconciliation', fromDate, toDate],
    staleTime: 0,
    queryFn: async (): Promise<ReconciliationDay[]> => {
      const { data, error } = await supabase.rpc('rpc_production_reconciliation', { p_from: fromDate, p_to: toDate })
      if (error) throw error
      return (data ?? []).map((r) => ({
        day: r.day,
        stock_link: r.stock_link === 'granules' ? 'granules' : 'pipes',
        operator_kg: Number(r.operator_kg) || 0,
        stock_kg: Number(r.stock_kg) || 0,
      }))
    },
  })
}

export type DuplicateRecyclingPair = {
  source_scrap_type_id: string
  scrap_name: string
  first_id: string
  first_date: string
  first_kg: number
  second_id: string
  second_date: string
  second_kg: number
  same_kg: boolean
  runs_overlap: boolean
}

export function usePossibleDuplicateRecycling(fromDate: string, toDate: string) {
  return useQuery({
    queryKey: [...KEY, 'duplicate_recycling', fromDate, toDate],
    staleTime: 0,
    queryFn: async (): Promise<DuplicateRecyclingPair[]> => {
      const { data, error } = await supabase.rpc('rpc_possible_duplicate_recycling', { p_from: fromDate, p_to: toDate })
      if (error) throw error
      return (data ?? []).map((r) => ({ ...r, first_kg: Number(r.first_kg), second_kg: Number(r.second_kg) }))
    },
  })
}

export type StockMovementKind = 'pipe' | 'raw' | 'scrap'

export type StockMovementDay = {
  day: string
  opening: number
  inward: number
  outward: number
  closing: number
  /** Raw material counted that day. */
  counted: number | null
}

export type StockMovementItem = {
  kind: StockMovementKind
  id: string
  name: string | null
  diameter_inches: number | null
  /** Pipes: kg per piece. Their figures are in pcs. */
  weight_kg: number | null
  days: StockMovementDay[]
}

/** Longest range the movement report covers in one go (the RPC caps it too). */
export const MOVEMENT_MAX_DAYS = 93

/** Daily opening / in / out / closing per item, grouped by item. */
export function useDailyStockMovement(fromDate: string, toDate: string) {
  return useQuery({
    queryKey: [...KEY, 'movement', fromDate, toDate],
    staleTime: 0,
    queryFn: async (): Promise<StockMovementItem[]> => {
      const { data, error } = await supabase.rpc('rpc_daily_stock_movement', { p_from: fromDate, p_to: toDate })
      if (error) throw error
      const items = new Map<string, StockMovementItem>()
      for (const r of data ?? []) {
        const key = `${r.item_kind}:${r.item_id}`
        let item = items.get(key)
        if (!item) {
          item = {
            kind: r.item_kind as StockMovementKind,
            id: r.item_id,
            name: r.item_name,
            diameter_inches: r.diameter_inches === null ? null : Number(r.diameter_inches),
            weight_kg: r.weight_kg === null ? null : Number(r.weight_kg),
            days: [],
          }
          items.set(key, item)
        }
        item.days.push({
          day: r.day,
          opening: Number(r.opening) || 0,
          inward: Number(r.inward) || 0,
          outward: Number(r.outward) || 0,
          closing: Number(r.closing) || 0,
          counted: r.counted === null ? null : Number(r.counted),
        })
      }
      return [...items.values()]
    },
  })
}
