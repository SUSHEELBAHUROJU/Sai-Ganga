import { useMemo, useState, type ReactNode } from 'react'
import { CheckCircle2, AlertTriangle } from 'lucide-react'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { LoadingState } from '../../components/States'
import { useFinishedGoodsStock } from '../../hooks/useStock'
import { useStockCheckReport, useStockCounts } from '../../hooks/useStockChecks'
import {
  useBillSalesMismatches,
  usePossibleDuplicateRecycling,
  useProductionReconciliation,
  useResyncBillSales,
  type BillSalesMismatch,
  type ReconciliationDay,
} from '../../hooks/useStockAudit'
import { formatShortDate } from '../../lib/date'
import { formatPipeProductLabel, formatQty } from '../../lib/format'
import { useToast } from '../../lib/toast'

/** Differences at or under this many kg are rounding, not a problem. */
const KG_TOLERANCE = 1

function Section({
  title,
  issues,
  okText,
  loading,
  children,
}: {
  title: string
  issues: number
  okText: string
  loading?: boolean
  children?: ReactNode
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
        <h3 className="font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
        {!loading &&
          (issues > 0 ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
              <AlertTriangle className="size-3.5" aria-hidden /> {issues} to check
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-800 dark:bg-green-950/60 dark:text-green-300">
              <CheckCircle2 className="size-3.5" aria-hidden /> OK
            </span>
          ))}
      </header>
      <div className="px-4 py-3 text-sm">
        {loading ? <LoadingState /> : issues === 0 ? <p className="text-slate-600 dark:text-slate-400">{okText}</p> : children}
      </div>
    </section>
  )
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">{children}</p>
}

const signedKg = (kg: number) => `${kg > 0 ? '+' : ''}${formatQty(Math.round(kg * 100) / 100)} kg`

/* --------------------------------------------------------------- bills */

function BillsSection() {
  const mismatches = useBillSalesMismatches()
  const resync = useResyncBillSales()
  const { showToast } = useToast()
  const [confirming, setConfirming] = useState<BillSalesMismatch[] | null>(null)

  const byBill = useMemo(() => {
    const map = new Map<string, BillSalesMismatch[]>()
    for (const m of mismatches.data ?? []) map.set(m.bill_id, [...(map.get(m.bill_id) ?? []), m])
    return [...map.values()]
  }, [mismatches.data])

  return (
    <Section
      title="Bills vs stock sold"
      issues={byBill.length}
      loading={mismatches.isLoading}
      okText="Every active bill took exactly its own pipes out of stock. Cancelled bills are not counted."
    >
      <ul className="space-y-3">
        {byBill.map((lines) => (
          <li key={lines[0].bill_id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <p className="font-semibold text-slate-900 dark:text-slate-100">
              Bill {lines[0].bill_number} · {formatShortDate(lines[0].bill_date)} · {lines[0].customer_name}
            </p>
            <ul className="mt-1 space-y-0.5 text-slate-700 dark:text-slate-300">
              {lines.map((l) => (
                <li key={l.pipe_product_id}>
                  {formatPipeProductLabel(l.diameter_inches, l.weight_kg)}: bill {formatQty(l.bill_pcs)} pcs, stock took{' '}
                  {formatQty(l.stock_pcs)} pcs ({signedKg((l.stock_pcs - l.bill_pcs) * l.weight_kg)})
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setConfirming(lines)}
              className="mt-2 min-h-10 rounded-lg border border-teal-600 px-3 text-sm font-semibold text-teal-700 hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-teal-950/40"
            >
              Match stock to bill
            </button>
          </li>
        ))}
      </ul>
      <Hint>
        Left over from before bills and stock were saved together. The bill is what the customer was charged; matching
        stock to it puts back (or takes out) the difference.
      </Hint>
      <ConfirmDialog
        open={confirming !== null}
        title={`Match stock to bill ${confirming?.[0].bill_number ?? ''}?`}
        message="Stock sold for this bill will be set to the pipes on the bill. The bill and the customer’s balance don’t change. If the bill itself is wrong, edit the bill instead."
        confirmLabel="Match stock"
        danger={false}
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          if (!confirming) return
          resync.mutate(confirming[0].bill_id, {
            onSuccess: () => {
              showToast(`Stock now matches bill ${confirming[0].bill_number}`)
              setConfirming(null)
            },
            onError: () => showToast('Could not update stock for this bill', 'error'),
          })
        }}
      />
    </Section>
  )
}

/* --------------------------------------------------- operator production */

type WeekRow = {
  weekStart: string
  operatorKg: number
  stockKg: number
  days: ReconciliationDay[]
}

function weekStart(iso: string): string {
  const d = new Date(`${iso}T00:00:00`)
  const offset = (d.getDay() + 6) % 7 // Monday = 0
  d.setDate(d.getDate() - offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const LINK_TITLE = { pipes: 'Pipes', granules: 'Recycled granules' } as const

function OperatorSection({ fromDate, toDate }: { fromDate: string; toDate: string }) {
  const rec = useProductionReconciliation(fromDate, toDate)

  const groups = useMemo(() => {
    const out: { link: 'pipes' | 'granules'; weeks: WeekRow[]; firstOperatorDay: string | null }[] = []
    for (const link of ['pipes', 'granules'] as const) {
      const rows = (rec.data ?? []).filter((r) => r.stock_link === link)
      // Compare only from when operators' work started being entered.
      const firstOperatorDay = rows.find((r) => r.operator_kg > 0)?.day ?? null
      if (!firstOperatorDay) {
        out.push({ link, weeks: [], firstOperatorDay })
        continue
      }
      const weeks = new Map<string, WeekRow>()
      for (const r of rows) {
        if (r.day < firstOperatorDay) continue
        const key = weekStart(r.day)
        const w = weeks.get(key) ?? { weekStart: key, operatorKg: 0, stockKg: 0, days: [] }
        w.operatorKg += r.operator_kg
        w.stockKg += r.stock_kg
        w.days.push(r)
        weeks.set(key, w)
      }
      out.push({ link, weeks: [...weeks.values()].sort((a, b) => b.weekStart.localeCompare(a.weekStart)), firstOperatorDay })
    }
    return out
  }, [rec.data])

  const offDays = groups.reduce(
    (n, g) => n + g.weeks.reduce((m, w) => m + w.days.filter((d) => Math.abs(d.operator_kg - d.stock_kg) > KG_TOLERANCE).length, 0),
    0,
  )
  const noOperatorData = groups.every((g) => g.firstOperatorDay === null)

  return (
    <Section
      title="Operator work vs production entered"
      issues={offDays}
      loading={rec.isLoading}
      okText={
        noOperatorData
          ? 'No operator production in these dates (Salary → Operators), or no production type is set to check against stock.'
          : 'Operators’ kg match the production entered, day by day.'
      }
    >
      <div className="space-y-4">
        {groups
          .filter((g) => g.weeks.length > 0)
          .map((g) => (
            <div key={g.link}>
              <h4 className="mb-1.5 font-semibold text-slate-800 dark:text-slate-200">{LINK_TITLE[g.link]}</h4>
              <ul className="space-y-2">
                {g.weeks.map((w) => {
                  const diff = w.stockKg - w.operatorKg
                  const badDays = w.days.filter((d) => Math.abs(d.operator_kg - d.stock_kg) > KG_TOLERANCE)
                  return (
                    <li key={w.weekStart} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          Week of {formatShortDate(w.weekStart)}
                        </span>
                        <span className="tabular-nums text-slate-700 dark:text-slate-300">
                          Operators {formatQty(Math.round(w.operatorKg))} kg · Stock {formatQty(Math.round(w.stockKg))} kg
                          {Math.abs(diff) > KG_TOLERANCE && (
                            <span className="ml-1 font-semibold text-amber-800 dark:text-amber-300">({signedKg(diff)})</span>
                          )}
                        </span>
                      </div>
                      {badDays.length > 0 && (
                        <ul className="mt-1.5 space-y-0.5 text-xs text-slate-700 dark:text-slate-300">
                          {badDays.map((d) => (
                            <li key={d.day} className="tabular-nums">
                              {formatShortDate(d.day)}: operators {formatQty(Math.round(d.operator_kg))} kg, stock{' '}
                              {formatQty(Math.round(d.stock_kg))} kg
                              {d.stock_kg === 0 && ' — no production entered'}
                              {d.operator_kg === 0 && ' — no operator work entered'}
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
      </div>
      <Hint>
        A day short and the next day over by the same kg usually means the same run was dated differently in Salary and in
        Add Production — production is dated by the day its run started. A week that matches in total is fine.
      </Hint>
    </Section>
  )
}

/* ----------------------------------------------------- negative pipe stock */

function NegativeStockSection() {
  const { data, isLoading } = useFinishedGoodsStock()
  const rows = (data ?? [])
    .filter((p) => (p.current_stock ?? 0) < 0)
    .map((p) => ({
      id: p.pipe_product_id ?? '',
      label: formatPipeProductLabel(p.diameter_inches ?? 0, p.weight_kg ?? 0),
      pcs: Number(p.current_stock ?? 0),
      kg: Number(p.current_stock ?? 0) * Number(p.weight_kg ?? 0),
      neverMade: Number(p.produced_qty ?? 0) === 0 && Number(p.opening_qty ?? 0) === 0,
    }))
    .sort((a, b) => a.kg - b.kg)
  const totalKg = rows.reduce((s, r) => s + r.kg, 0)

  return (
    <Section
      title="Pipes below zero"
      issues={rows.length}
      loading={isLoading}
      okText="No pipe size has sold more than was made."
    >
      <ul className="space-y-1">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-slate-800 dark:text-slate-200">
              {r.label}
              {r.neverMade && (
                <span className="ml-1.5 rounded bg-red-100 px-1.5 py-0.5 text-xs font-semibold text-red-800 dark:bg-red-950/60 dark:text-red-300">
                  sold, never made
                </span>
              )}
            </span>
            <span className="tabular-nums font-semibold text-red-700 dark:text-red-400">
              {formatQty(r.pcs)} pcs · {formatQty(r.kg)} kg
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 border-t border-slate-100 pt-2 font-semibold tabular-nums dark:border-slate-800">
        Total {formatQty(Math.round(totalKg))} kg
      </p>
      <Hint>
        “Sold, never made” sizes usually mean production was entered under a different size, or the bill has the wrong
        size. Reports → Stock Movement shows the day each size went below zero.
      </Hint>
    </Section>
  )
}

/* ------------------------------------------------------ recycling repeats */

function DuplicateRecyclingSection({ fromDate, toDate }: { fromDate: string; toDate: string }) {
  const { data, isLoading } = usePossibleDuplicateRecycling(fromDate, toDate)
  const pairs = data ?? []
  return (
    <Section
      title="Recycling saved twice?"
      issues={pairs.length}
      loading={isLoading}
      okText="No two granule entries look like the same batch."
    >
      <ul className="space-y-1.5">
        {pairs.map((p) => (
          <li key={`${p.first_id}:${p.second_id}`} className="text-slate-800 dark:text-slate-200">
            <span className="font-medium">{p.scrap_name}</span>: {formatQty(p.first_kg)} kg on {formatShortDate(p.first_date)} and{' '}
            {formatQty(p.second_kg)} kg on {formatShortDate(p.second_date)}
            <span className="text-slate-600 dark:text-slate-400">
              {' '}
              — {p.runs_overlap ? 'run times overlap' : 'same kg a day apart'}
            </span>
          </li>
        ))}
      </ul>
      <Hint>If one is the same batch entered twice, delete it in Records. Different batches can be left as they are.</Hint>
    </Section>
  )
}

/* -------------------------------------------------- counts above expected */

function CountGainsSection({ fromDate, toDate }: { fromDate: string; toDate: string }) {
  const report = useStockCheckReport(fromDate, toDate)
  const counts = useStockCounts()
  const reasons = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of counts.data ?? []) for (const i of c.items) if (i.reason) map.set(`${c.id}:${i.raw_material_type_id}`, i.reason)
    return map
  }, [counts.data])

  const gains = (report.data ?? []).flatMap((period) =>
    period.materials
      .filter((m) => m.consumed_kg < -0.5)
      .map((m) => ({ period, m, reason: reasons.get(`${period.count_id}:${m.raw_material_type_id}`) ?? null })),
  )

  return (
    <Section
      title="Counts higher than expected"
      issues={gains.filter((g) => !g.reason).length}
      loading={report.isLoading || counts.isLoading}
      okText={
        gains.length > 0
          ? `${gains.length} count${gains.length === 1 ? ' was' : 's were'} higher than expected, each with a reason given.`
          : 'No count found more material than the entries say there could be.'
      }
    >
      <ul className="space-y-1.5">
        {gains.map(({ period, m, reason }) => (
          <li key={`${period.count_id}:${m.raw_material_type_id}`}>
            <span className="font-medium text-slate-900 dark:text-slate-100">{m.material_name}</span>{' '}
            <span className="text-slate-700 dark:text-slate-300">
              counted {formatQty(m.closing_kg)} kg on {formatShortDate(m.count_date)}, {formatQty(-m.consumed_kg)} kg more
              than {formatShortDate(m.opening_count_date)}’s count plus what came in
            </span>
            {reason && <span className="block text-xs text-slate-600 dark:text-slate-400">Reason: {reason}</span>}
          </li>
        ))}
      </ul>
      <Hint>
        Usually a purchase or recycling entry is missing or dated after the count. Add or re-date it and the count period
        recalculates by itself.
      </Hint>
    </Section>
  )
}

export function StockCheckupTab({ fromDate, toDate }: { fromDate: string; toDate: string }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Checks that look for entries that are missing, doubled or out of step. Bills and pipes below zero cover all time;
        the rest use the dates above.
      </p>
      <BillsSection />
      <NegativeStockSection />
      <OperatorSection fromDate={fromDate} toDate={toDate} />
      <CountGainsSection fromDate={fromDate} toDate={toDate} />
      <DuplicateRecyclingSection fromDate={fromDate} toDate={toDate} />
    </div>
  )
}
