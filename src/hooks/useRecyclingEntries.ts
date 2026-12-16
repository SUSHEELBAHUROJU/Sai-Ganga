import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type { OutputEntryMode } from '../components/GranuleOutputField'

export type NewGranulesRecyclingEntry = {
  entry_date: string
  source_scrap_type_id: string
  output_entry_mode: OutputEntryMode
  /** Only meaningful in 'bag' mode; null for a direct total. */
  output_pack_kg: number | null
  num_bags: number | null
  /** Granules produced — entered independently, adds to granule stock. */
  total_output_kg: number
  notes: string | null
  /** Run start/end, local "YYYY-MM-DDTHH:MM"; the row's date follows the start. */
  started_at: string
  ended_at: string
}

export type SimilarRecyclingEntry = {
  id: string
  entry_date: string
  total_output_kg: number
  started_at: string | null
  ended_at: string | null
}

/**
 * Granule entries from the same scrap, dated within a day of this one, that
 * look like the same batch: the same kg, or a run that overlaps in time.
 */
export async function findSimilarRecyclingEntries(input: NewGranulesRecyclingEntry): Promise<SimilarRecyclingEntry[]> {
  const day = (offset: number) => {
    const d = new Date(`${input.entry_date}T00:00:00`)
    d.setDate(d.getDate() + offset)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  const { data, error } = await supabase
    .from('recycling_entries')
    .select('id, entry_date, total_output_kg, started_at, ended_at')
    .eq('output_mode', 'granules')
    .eq('source_scrap_type_id', input.source_scrap_type_id)
    .gte('entry_date', day(-1))
    .lte('entry_date', day(1))
  if (error) throw error
  return ((data ?? []) as SimilarRecyclingEntry[]).filter(
    (e) =>
      Number(e.total_output_kg) === input.total_output_kg ||
      (e.started_at !== null &&
        e.ended_at !== null &&
        e.started_at.slice(0, 16) < input.ended_at &&
        input.started_at < e.ended_at.slice(0, 16)),
  )
}

export function useAddGranulesRecyclingEntry() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: NewGranulesRecyclingEntry) => {
      const { error } = await supabase
        .from('recycling_entries')
        .insert({ ...input, output_mode: 'granules' })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['recycling_entries'] })
      queryClient.invalidateQueries({ queryKey: ['raw_material_stock'] })
      // The scrap the batch used comes off scrap stock.
      queryClient.invalidateQueries({ queryKey: ['scrap_stock'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['stock_check_report'] })
      queryClient.invalidateQueries({ queryKey: ['stock_audit'] })
    },
  })
}
