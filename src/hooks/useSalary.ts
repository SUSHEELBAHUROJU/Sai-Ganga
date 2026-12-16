import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type {
  AttendanceRow,
  AttendanceStatus,
  ExtraWage,
  PaymentKind,
  PaymentMethod,
  ProductionLine,
  RateRow,
  SalaryMode,
  SalaryPayment,
  WeeklyEarning,
  WorkerCategory,
} from '../lib/salary'

/*
 * Salary & wages data. Everything is keyed under 'salary' so one
 * invalidation refreshes every salary screen. Payments also book an expense
 * (a database trigger), so saving or voiding one refreshes the expense
 * views too.
 */

export type SalaryWorker = {
  id: string
  category: WorkerCategory
  name: string
  phone: string | null
  salary_mode: SalaryMode
  notes: string | null
  is_active: boolean
  /** Oldest first. */
  rates: (RateRow & { id: string })[]
}

export type ProductionType = {
  id: string
  name: string
  default_rate_per_kg: number
  sort_order: number
  is_active: boolean
  /** Stock figure this work should match in Reports → Stock Check-up. */
  stock_link: StockLink
}

export type StockLink = 'pipes' | 'granules' | null

function invalidateSalary(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: ['salary'] })
}

/** A payment books (or, voided, removes) an expense — refresh what reads expenses. */
function invalidateSalaryMoney(queryClient: QueryClient) {
  invalidateSalary(queryClient)
  queryClient.invalidateQueries({ queryKey: ['expenses'] })
  queryClient.invalidateQueries({ queryKey: ['records'] })
  queryClient.invalidateQueries({ queryKey: ['reports'] })
  queryClient.invalidateQueries({ queryKey: ['stock_check_report'] })
}

/** Supabase returns at most 1,000 rows a request; page through the rest. */
async function fetchAll<T>(
  build: () => { range: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }> },
): Promise<T[]> {
  const all: T[] = []
  const size = 1000
  for (let from = 0; ; from += size) {
    const { data, error } = await build().range(from, from + size - 1)
    if (error) throw error
    const page = (data ?? []) as T[]
    all.push(...page)
    if (page.length < size) return all
  }
}

/* ------------------------------------------------------------------ workers */

export function useSalaryWorkers() {
  return useQuery({
    queryKey: ['salary', 'workers'],
    queryFn: async (): Promise<SalaryWorker[]> => {
      const { data, error } = await supabase
        .from('salary_workers')
        .select('id, category, name, phone, salary_mode, notes, is_active, salary_rates(id, effective_from, rate)')
        .order('name')
      if (error) throw error
      return (data ?? []).map((w) => ({
        id: w.id,
        category: w.category as WorkerCategory,
        name: w.name,
        phone: w.phone,
        salary_mode: w.salary_mode as SalaryMode,
        notes: w.notes,
        is_active: w.is_active,
        rates: (w.salary_rates ?? [])
          .map((r) => ({ id: r.id, effective_from: r.effective_from, rate: Number(r.rate) }))
          .sort((a, b) => a.effective_from.localeCompare(b.effective_from)),
      }))
    },
  })
}

export type NewWorker = {
  category: WorkerCategory
  name: string
  phone: string | null
  salary_mode: SalaryMode
  notes: string | null
  /** Daily wage or monthly salary; null for operators. */
  rate: number | null
  rateFrom: string
}

export function useAddSalaryWorker() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ rate, rateFrom, ...worker }: NewWorker) => {
      const { data, error } = await supabase.from('salary_workers').insert(worker).select('id').single()
      if (error) throw error
      if (rate !== null) {
        const { error: rateError } = await supabase
          .from('salary_rates')
          .insert({ worker_id: data.id, effective_from: rateFrom, rate })
        if (rateError) {
          // Nothing refers to the brand-new worker yet, so take it back out
          // rather than leave someone with no rate.
          await supabase.from('salary_workers').delete().eq('id', data.id)
          throw rateError
        }
      }
      return data.id
    },
    onSuccess: () => invalidateSalary(queryClient),
  })
}

export function useUpdateSalaryWorker() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({
      id,
      ...patch
    }: {
      id: string
      name: string
      phone: string | null
      salary_mode: SalaryMode
      notes: string | null
    }) => {
      const { error } = await supabase.from('salary_workers').update(patch).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => invalidateSalary(queryClient),
  })
}

export function useSetSalaryWorkerActive() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, is_active }: { id: string; is_active: boolean }) => {
      const { error } = await supabase.from('salary_workers').update({ is_active }).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => invalidateSalary(queryClient),
  })
}

/** A new rate from a date (or a correction of the rate already starting that date). */
export function useSetSalaryRate() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { worker_id: string; effective_from: string; rate: number }) => {
      const { error } = await supabase
        .from('salary_rates')
        .upsert(input, { onConflict: 'worker_id,effective_from' })
      if (error) throw error
    },
    onSuccess: () => invalidateSalary(queryClient),
  })
}

export function useDeleteSalaryRate() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('salary_rates').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => invalidateSalary(queryClient),
  })
}

/* --------------------------------------------------------- production types */

export function useProductionTypes() {
  return useQuery({
    queryKey: ['salary', 'production_types'],
    queryFn: async (): Promise<ProductionType[]> => {
      const { data, error } = await supabase
        .from('salary_production_types')
        .select('id, name, default_rate_per_kg, sort_order, is_active, stock_link')
        .order('sort_order')
        .order('name')
      if (error) throw error
      return (data ?? []).map((t) => ({
        ...t,
        default_rate_per_kg: Number(t.default_rate_per_kg),
        stock_link: (t.stock_link === 'pipes' || t.stock_link === 'granules' ? t.stock_link : null) as StockLink,
      }))
    },
  })
}

export function useSaveProductionType() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: {
      id?: string
      name: string
      default_rate_per_kg: number
      is_active?: boolean
      stock_link?: StockLink
    }) => {
      if (input.id) {
        const { id, ...patch } = input
        const { error } = await supabase.from('salary_production_types').update(patch).eq('id', id)
        if (error) throw error
        return
      }
      const { data: last } = await supabase
        .from('salary_production_types')
        .select('sort_order')
        .order('sort_order', { ascending: false })
        .limit(1)
      const { error } = await supabase.from('salary_production_types').insert({
        name: input.name,
        default_rate_per_kg: input.default_rate_per_kg,
        stock_link: input.stock_link ?? null,
        sort_order: (last?.[0]?.sort_order ?? 0) + 1,
      })
      if (error) throw error
    },
    onSuccess: () => {
      invalidateSalary(queryClient)
      queryClient.invalidateQueries({ queryKey: ['stock_audit'] })
    },
  })
}

/* ------------------------------------------------------------ operator work */

export type OperatorWork = { lines: ProductionLine[]; extras: ExtraWage[] }

/** Every operator's production lines and extra wages between two dates. */
export function useOperatorWork(from: string, to: string) {
  return useQuery({
    queryKey: ['salary', 'operator_work', from, to],
    queryFn: async (): Promise<OperatorWork> => {
      const [lines, extras] = await Promise.all([
        fetchAll<any>(() =>
          supabase
            .from('salary_operator_production')
            .select(
              'id, worker_id, work_date, production_type_id, quantity_kg, rate_per_kg, amount, notes, salary_production_types(name)',
            )
            .gte('work_date', from)
            .lte('work_date', to)
            .order('work_date')
            .order('created_at'),
        ),
        fetchAll<any>(() =>
          supabase
            .from('salary_operator_extra_wages')
            .select('id, worker_id, work_date, amount, description')
            .gte('work_date', from)
            .lte('work_date', to)
            .order('work_date')
            .order('created_at'),
        ),
      ])
      return {
        lines: lines.map((l) => ({
          id: l.id,
          worker_id: l.worker_id,
          work_date: l.work_date,
          production_type_id: l.production_type_id,
          type_name: l.salary_production_types?.name ?? 'Production',
          quantity_kg: Number(l.quantity_kg),
          rate_per_kg: Number(l.rate_per_kg),
          amount: Number(l.amount),
          notes: l.notes,
        })),
        extras: extras.map((x) => ({ ...x, amount: Number(x.amount) })),
      }
    },
  })
}

/** The rate each operator was last paid for each production type — prefills a new line. */
export function useLastOperatorRates() {
  return useQuery({
    queryKey: ['salary', 'last_operator_rates'],
    queryFn: async (): Promise<Map<string, number>> => {
      const { data, error } = await supabase
        .from('salary_operator_production')
        .select('worker_id, production_type_id, rate_per_kg')
        .order('work_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(500)
      if (error) throw error
      const map = new Map<string, number>()
      for (const r of data ?? []) {
        const key = `${r.worker_id}:${r.production_type_id}`
        if (!map.has(key)) map.set(key, Number(r.rate_per_kg))
      }
      return map
    },
  })
}

export type ProductionLineInput = {
  worker_id: string
  work_date: string
  production_type_id: string
  quantity_kg: number
  rate_per_kg: number
  notes: string | null
}

export function useSaveProductionLine() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...input }: ProductionLineInput & { id?: string }) => {
      const { error } = id
        ? await supabase.from('salary_operator_production').update(input).eq('id', id)
        : await supabase.from('salary_operator_production').insert(input)
      if (error) throw error
    },
    onSuccess: () => invalidateSalary(queryClient),
  })
}

export function useDeleteProductionLine() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('salary_operator_production').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => invalidateSalary(queryClient),
  })
}

export type ExtraWageInput = { worker_id: string; work_date: string; amount: number; description: string | null }

export function useSaveExtraWage() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...input }: ExtraWageInput & { id?: string }) => {
      const { error } = id
        ? await supabase.from('salary_operator_extra_wages').update(input).eq('id', id)
        : await supabase.from('salary_operator_extra_wages').insert(input)
      if (error) throw error
    },
    onSuccess: () => invalidateSalary(queryClient),
  })
}

export function useDeleteExtraWage() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('salary_operator_extra_wages').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => invalidateSalary(queryClient),
  })
}

/**
 * Every operator's earnings per Mon–Sun week, all time — what each week's
 * "brought forward" is worked out from. Added up in the database
 * (salary_operator_weekly_earnings), so it's one small row per operator-week.
 */
export function useOperatorWeeklyEarnings() {
  return useQuery({
    queryKey: ['salary', 'operator_weekly'],
    queryFn: async (): Promise<WeeklyEarning[]> => {
      const rows = await fetchAll<any>(() =>
        supabase
          .from('salary_operator_weekly_earnings')
          .select('worker_id, week_start, amount')
          .order('week_start')
          .order('worker_id'),
      )
      return rows.map((r) => ({ worker_id: r.worker_id, week_start: r.week_start, amount: Number(r.amount) || 0 }))
    },
  })
}

/* --------------------------------------------------------------- attendance */

export function useSalaryAttendance(from: string, to: string) {
  return useQuery({
    queryKey: ['salary', 'attendance', from, to],
    queryFn: async (): Promise<AttendanceRow[]> => {
      const rows = await fetchAll<any>(() =>
        supabase
          .from('salary_attendance')
          .select('worker_id, att_date, status, over_duty')
          .gte('att_date', from)
          .lte('att_date', to)
          .order('att_date'),
      )
      return rows.map((r) => ({
        worker_id: r.worker_id,
        att_date: r.att_date,
        status: r.status as AttendanceStatus,
        over_duty: Boolean(r.over_duty),
      }))
    },
  })
}

export type AttendanceMark = {
  worker_id: string
  att_date: string
  status: AttendanceStatus | null
  /** Monthly employees: over duty that day. Saved as given — false when left out. */
  over_duty?: boolean
}

/**
 * Marks (or clears, with status null) attendance cells. One row per worker
 * per day — an upsert on that pair, so a second tap changes the mark rather
 * than adding a duplicate. Updates the screen at once and rolls back if the
 * save fails, so tapping through a week feels instant.
 */
export function useSetAttendance() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (marks: AttendanceMark[]) => {
      const set = marks.filter((m) => m.status !== null)
      const clear = marks.filter((m) => m.status === null)
      if (set.length) {
        const { error } = await supabase
          .from('salary_attendance')
          .upsert(
            set.map((m) => ({
              worker_id: m.worker_id,
              att_date: m.att_date,
              status: m.status!,
              over_duty: m.over_duty ?? false,
            })),
            { onConflict: 'worker_id,att_date' },
          )
        if (error) throw error
      }
      for (const m of clear) {
        const { error } = await supabase
          .from('salary_attendance')
          .delete()
          .eq('worker_id', m.worker_id)
          .eq('att_date', m.att_date)
        if (error) throw error
      }
    },
    onMutate: async (marks) => {
      await queryClient.cancelQueries({ queryKey: ['salary', 'attendance'] })
      const snapshots = queryClient.getQueriesData<AttendanceRow[]>({ queryKey: ['salary', 'attendance'] })
      for (const [key, rows] of snapshots) {
        if (!rows) continue
        const [, , from, to] = key as [string, string, string, string]
        let next = rows.filter(
          (r) => !marks.some((m) => m.worker_id === r.worker_id && m.att_date === r.att_date),
        )
        for (const m of marks) {
          if (m.status && m.att_date >= from && m.att_date <= to) {
            next = [
              ...next,
              { worker_id: m.worker_id, att_date: m.att_date, status: m.status, over_duty: m.over_duty ?? false },
            ]
          }
        }
        queryClient.setQueryData(key, next)
      }
      return { snapshots }
    },
    onError: (_err, _marks, context) => {
      for (const [key, rows] of context?.snapshots ?? []) queryClient.setQueryData(key, rows)
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['salary', 'attendance'] }),
  })
}

/* ----------------------------------------------------------------- payments */

/** Every payment ever made (voided ones included — they're shown struck through). */
export function useSalaryPayments() {
  return useQuery({
    queryKey: ['salary', 'payments'],
    queryFn: async (): Promise<SalaryPayment[]> => {
      const rows = await fetchAll<any>(() =>
        supabase
          .from('salary_payments')
          .select('id, worker_id, paid_on, amount, kind, method, period_start, period_end, notes, voided_at, void_reason, created_at')
          .order('paid_on', { ascending: false })
          .order('created_at', { ascending: false }),
      )
      return rows.map((p) => ({ ...p, amount: Number(p.amount) }))
    },
  })
}

export type NewSalaryPayment = {
  worker_id: string
  paid_on: string
  amount: number
  kind: PaymentKind
  method: PaymentMethod
  period_start: string | null
  period_end: string | null
  notes: string | null
}

/**
 * Records payments — usually one, or two when part of a salary is settled
 * from an advance and the rest paid in cash. Never edits an existing one.
 */
export function useRecordSalaryPayments() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (payments: NewSalaryPayment[]) => {
      // The from-advance row first: the database checks there's enough
      // advance left before the rest is taken.
      const ordered = [...payments].sort(
        (a, b) => Number(b.method === 'advance_adjust') - Number(a.method === 'advance_adjust'),
      )
      // One INSERT statement, so the parts are saved together or not at all.
      const { error } = await supabase.from('salary_payments').insert(ordered)
      if (error) throw error
    },
    onSuccess: () => invalidateSalaryMoney(queryClient),
    onError: () => invalidateSalaryMoney(queryClient),
  })
}

export function useVoidSalaryPayment() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const { error } = await supabase
        .from('salary_payments')
        .update({ voided_at: new Date().toISOString(), void_reason: reason })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => invalidateSalaryMoney(queryClient),
  })
}

/** The database's own message for a rule it enforced (P0001), else a fallback. */
export function salaryErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object') {
    const e = error as { code?: string; message?: string }
    if (e.code === 'P0001' && e.message) return e.message
    if (e.code === '23505') return 'That already exists'
  }
  return fallback
}
