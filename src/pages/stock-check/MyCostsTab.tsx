import { useRef, useState } from 'react'
import { PencilLine, Plus, Share2, X } from 'lucide-react'
import { CostBreakdownTable } from '../../components/CostBreakdownView'
import { SaveButton } from '../../components/SaveButton'
import { LoadingState } from '../../components/States'
import { StickyActionBar } from '../../components/StickyActionBar'
import {
  costBreakdown,
  costPerKgProduced,
  myCostSummary,
  newWeekMyCosts,
  useAllMyCosts,
  useSaveMyCosts,
  type MyCosts,
  type StockCheckPeriod,
} from '../../hooks/useStockChecks'
import { generateMyCostsReportBlob, stockCheckPeriodLabel } from '../../lib/pdfGenerator'
import { useToast } from '../../lib/toast'
import { formatQty, formatRupees } from '../../lib/format'
import { StockDetails, StockLoadError, stockPanel, stockPrimary, stockSecondary } from './weekParts'
import { pct, useSharePdf, wastePercent } from './weekUtils'

const perKg = (amount: number | null) => amount === null ? '—' : `${formatRupees(amount)}/kg`
const inputStyle =
  'min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 focus:border-purple-500 focus:outline-none focus:ring-1 focus:ring-purple-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100'

type ExtraInput = { id: number; name: string; amount: string }

function costsKey(costs: MyCosts) {
  return JSON.stringify([
    [...costs.rates].sort(([a], [b]) => a.localeCompare(b)),
    costs.operatorPipeRate,
    costs.operatorRecycledRate,
    costs.electricityPipeRate,
    costs.electricityRecycledRate,
    costs.extras.map((extra) => [extra.name, extra.amount]),
    costs.includeAppExpenses,
  ])
}

function RupeeInput({
  value,
  onChange,
  label,
  placeholder,
  unit = '₹',
}: {
  value: string
  onChange: (value: string) => void
  label: string
  placeholder?: string
  unit?: '₹' | '₹/kg'
}) {
  return (
    <span className="flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 focus-within:border-purple-500 focus-within:ring-1 focus-within:ring-purple-500 dark:border-slate-700 dark:bg-slate-950">
      <span aria-hidden className="shrink-0 text-xs text-slate-600 dark:text-slate-400">{unit}</span>
      <input
        type="number"
        inputMode="decimal"
        min="0"
        step="any"
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="min-h-11 w-full min-w-0 bg-transparent text-base text-slate-900 outline-none placeholder:text-slate-500 dark:text-slate-100 dark:placeholder:text-slate-400"
      />
    </span>
  )
}

function RateFields({
  title,
  period,
  pipe,
  recycled,
  onPipeChange,
  onRecycledChange,
}: {
  title: string
  period: StockCheckPeriod
  pipe: string
  recycled: string
  onPipeChange: (value: string) => void
  onRecycledChange: (value: string) => void
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {[
        { label: 'Pipe made', kg: period.produced_kg, value: pipe, onChange: onPipeChange },
        { label: 'Recycled material used', kg: period.recycled_used_kg, value: recycled, onChange: onRecycledChange },
      ].map(({ label, kg, value, onChange }) => (
        <label key={label} className="space-y-1">
          <span className="block text-sm font-medium text-slate-800 dark:text-slate-200">{label}</span>
          <span className="block text-sm text-slate-600 dark:text-slate-400">{formatQty(kg)} kg in this period</span>
          <RupeeInput label={`${title} per kg of ${label.toLowerCase()}`} unit="₹/kg" value={value} onChange={onChange} placeholder="0" />
        </label>
      ))}
    </div>
  )
}

function MyCostsForm({
  period,
  seed,
  saved,
  onClose,
}: {
  period: StockCheckPeriod
  seed: MyCosts
  saved: MyCosts | undefined
  onClose: () => void
}) {
  const saveCosts = useSaveMyCosts()
  const { showToast } = useToast()
  const [rateInputs, setRateInputs] = useState(() =>
    Object.fromEntries([...seed.rates].map(([id, rate]) => [id, String(rate)])),
  )
  const asInput = (value: number) => value > 0 ? String(value) : ''
  const [operatorPipe, setOperatorPipe] = useState(() => asInput(seed.operatorPipeRate))
  const [operatorRecycled, setOperatorRecycled] = useState(() => asInput(seed.operatorRecycledRate))
  const [electricityPipe, setElectricityPipe] = useState(() => asInput(seed.electricityPipeRate))
  const [electricityRecycled, setElectricityRecycled] = useState(() => asInput(seed.electricityRecycledRate))
  const [extras, setExtras] = useState<ExtraInput[]>(() =>
    seed.extras.map(({ name, amount }, id) => ({ id, name, amount: String(amount) })),
  )
  const nextExtraId = useRef(seed.extras.length)
  const [includeAppExpenses, setIncludeAppExpenses] = useState(seed.includeAppExpenses)

  const amountOf = (value: string) => Math.max(0, Number(value) || 0)
  const costs: MyCosts = {
    rates: new Map(Object.entries(rateInputs)
      .filter(([, value]) => value !== '')
      .map(([id, value]) => [id, amountOf(value)])),
    operatorPipeRate: amountOf(operatorPipe),
    operatorRecycledRate: amountOf(operatorRecycled),
    electricityPipeRate: amountOf(electricityPipe),
    electricityRecycledRate: amountOf(electricityRecycled),
    extras: extras
      .map((extra) => ({ name: extra.name.trim() || 'Other cost', amount: amountOf(extra.amount) }))
      .filter((extra) => extra.amount > 0),
    includeAppExpenses,
  }
  const summary = myCostSummary(period, costs)

  function updateExtra(id: number, patch: Partial<ExtraInput>) {
    setExtras((items) => items.map((item) => item.id === id ? { ...item, ...patch } : item))
  }

  function handleSave(form: HTMLFormElement) {
    if (saveCosts.isPending) return
    const invalid = form.querySelector<HTMLInputElement>('input:invalid')
    if (invalid) {
      const section = invalid.closest('details')
      if (section) section.open = true
      invalid.reportValidity()
      return
    }
    if (saved && costsKey(costs) === costsKey(saved)) {
      onClose()
      return
    }
    saveCosts.mutate({ countId: period.count_id, costs }, {
      onSuccess: () => {
        showToast('My Costs saved')
        onClose()
      },
      onError: () => showToast('Could not save your costs', 'error'),
    })
  }

  return (
    <form
      noValidate
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        handleSave(event.currentTarget)
      }}
    >
      <div className={`${stockPanel} flex flex-wrap items-center justify-between gap-3 p-4`}>
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{saved ? 'Edit my costs' : 'Enter my costs'}</h2>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
            {formatQty(period.produced_kg)} kg of pipe made · App cost {perKg(costPerKgProduced(period))}
          </p>
        </div>
        <button type="button" onClick={onClose} disabled={saveCosts.isPending} className={stockSecondary}>Cancel</button>
      </div>

      <StockDetails title="Material prices" value={formatRupees(summary.materialCost)} initiallyOpen>
        {summary.lines.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-400">No material usage was recorded for this period.</p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-slate-600 dark:text-slate-400">Leave a price blank to use the app’s purchase rate.</p>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {summary.lines.map(({ material, appRate, manualRate }) => (
                <label key={material.raw_material_type_id} className="grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-3 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_9rem]">
                  <span className="min-w-0 break-words text-sm font-medium text-slate-800 dark:text-slate-200">
                    {material.material_name}
                    <span className="mt-0.5 block font-normal text-slate-600 dark:text-slate-400">
                      {formatQty(material.consumed_kg)} kg used · {material.unpriced_kg > 0.01 ? 'No purchase price' : `App ${perKg(appRate)}`}
                    </span>
                    {material.unpriced_kg > 0.01 && manualRate === null && (
                      <span className="mt-0.5 block font-normal text-amber-800 dark:text-amber-300">Enter a price to include this material.</span>
                    )}
                  </span>
                  <RupeeInput
                    label={`${material.material_name} price per kg`}
                    unit="₹/kg"
                    value={rateInputs[material.raw_material_type_id] ?? ''}
                    placeholder={material.unpriced_kg > 0.01 ? undefined : formatQty(appRate)}
                    onChange={(value) => setRateInputs((rates) => ({ ...rates, [material.raw_material_type_id]: value }))}
                  />
                </label>
              ))}
            </div>
          </div>
        )}
      </StockDetails>

      <StockDetails title="Operator pay" value={formatRupees(summary.operatorPipe + summary.operatorRecycled)}>
        <RateFields title="Operator pay" period={period} pipe={operatorPipe} recycled={operatorRecycled} onPipeChange={setOperatorPipe} onRecycledChange={setOperatorRecycled} />
      </StockDetails>

      <StockDetails title="Electricity" value={formatRupees(summary.electricityPipe + summary.electricityRecycled)}>
        <RateFields title="Electricity" period={period} pipe={electricityPipe} recycled={electricityRecycled} onPipeChange={setElectricityPipe} onRecycledChange={setElectricityRecycled} />
      </StockDetails>

      <StockDetails title="Other costs" value={formatRupees(summary.extrasCost + summary.appExpenses)}>
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-400">Enter the total for the period, such as day wages or repairs.</p>
          {extras.map((extra, index) => (
            <div key={extra.id} className="grid grid-cols-[minmax(0,1fr)_6rem_auto] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_9rem_auto]">
              <input
                type="text"
                aria-label={`Cost ${index + 1} name`}
                placeholder="Cost name"
                value={extra.name}
                onChange={(event) => updateExtra(extra.id, { name: event.target.value })}
                className={inputStyle}
              />
              <RupeeInput
                label={`${extra.name || `Cost ${index + 1}`} amount`}
                value={extra.amount}
                onChange={(amount) => updateExtra(extra.id, { amount })}
                placeholder="0"
              />
              <button
                type="button"
                aria-label={`Remove ${extra.name || `cost ${index + 1}`}`}
                onClick={() => setExtras((items) => items.filter((item) => item.id !== extra.id))}
                className="flex size-11 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => {
              const id = nextExtraId.current++
              setExtras((items) => [...items, { id, name: '', amount: '' }])
            }}
            className={stockSecondary}
          >
            <Plus className="size-4" aria-hidden /> Add an expense
          </button>
          {(period.overhead_cost > 0 || seed.includeAppExpenses) && (
            <label className="flex min-h-11 items-start gap-2 border-t border-slate-200 pt-3 text-sm dark:border-slate-800">
              <input
                type="checkbox"
                className="mt-1 size-4 shrink-0 accent-purple-700"
                checked={includeAppExpenses}
                onChange={(event) => setIncludeAppExpenses(event.target.checked)}
              />
              <span>
                <span className="block font-medium text-slate-800 dark:text-slate-200">
                  Include app expenses ({formatRupees(period.overhead_cost)})
                </span>
                <span className="block text-slate-600 dark:text-slate-400">
                  Leave this off if these expenses are already covered by the costs you entered.
                </span>
              </span>
            </label>
          )}
        </div>
      </StockDetails>

      {summary.costPerKg === null && (
        <p className="text-sm text-slate-600 dark:text-slate-400">Record pipe production for this period to calculate a cost per kg.</p>
      )}

      <StickyActionBar>
        <div className="mx-auto grid max-w-3xl grid-cols-[minmax(0,1fr)_minmax(8.5rem,1fr)] items-center gap-3">
          <div>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Your cost per kg of pipe</p>
            <p className="break-words text-lg font-bold tabular-nums text-purple-900 dark:text-purple-200">
              {summary.costPerKg === null ? '—' : formatRupees(summary.costPerKg)}
            </p>
            <p className="break-words text-xs text-slate-600 dark:text-slate-400">{formatRupees(summary.totalCost)} total</p>
          </div>
          <SaveButton accent="stock" type="submit" label="Save costs" pending={saveCosts.isPending} />
        </div>
      </StickyActionBar>
    </form>
  )
}

export function MyCostsTab({ period }: { period: StockCheckPeriod }) {
  const allMyCosts = useAllMyCosts()
  const saved = allMyCosts.data?.get(period.count_id)
  const [editing, setEditing] = useState(false)
  const { share, sharing } = useSharePdf()

  // The mounted form keeps its initial values even if saved costs refresh.
  if (editing && allMyCosts.data) {
    return <MyCostsForm period={period} saved={saved} seed={saved ?? newWeekMyCosts(allMyCosts.data)} onClose={() => setEditing(false)} />
  }
  if (allMyCosts.isLoading) return <LoadingState label="Loading your costs…" />
  if (allMyCosts.isError) return <StockLoadError message="Couldn’t load My Costs." onRetry={() => void allMyCosts.refetch()} />

  const summary = saved && myCostSummary(period, saved)
  const breakdown = saved && costBreakdown(period, saved)
  const appCost = costPerKgProduced(period)
  const wastageShare = wastePercent(period)

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-xl border border-purple-200 bg-white dark:border-purple-900 dark:bg-slate-900">
        <div className="bg-purple-50 p-4 sm:p-5 dark:bg-purple-950/40">
          <h2 className="text-sm font-semibold text-purple-900 dark:text-purple-200">My Costs</h2>
          {summary ? (
            <>
              <p className="mt-1 break-words text-3xl font-bold tracking-tight text-purple-950 dark:text-purple-100">
                {summary.costPerKg === null ? '—' : formatRupees(summary.costPerKg)}
                {summary.costPerKg !== null && <span className="ml-1.5 text-base font-medium tracking-normal">per kg of pipe</span>}
              </p>
              <p className="mt-1 text-sm text-purple-900 dark:text-purple-200">
                {formatRupees(summary.totalCost)} total · {formatQty(period.produced_kg)} kg of pipe made
              </p>
            </>
          ) : (
            <>
              <p className="mt-1 text-xl font-bold tracking-tight text-purple-950 dark:text-purple-100">Set up your cost per kg</p>
              <p className="mt-1 text-sm text-purple-900 dark:text-purple-200">Use your material prices, operator pay, electricity and other expenses.</p>
            </>
          )}
          {appCost !== null && (
            <p className="mt-2 text-sm text-purple-900 dark:text-purple-200">App calculation {perKg(appCost)}</p>
          )}
          <p className="mt-2 text-sm text-purple-900 dark:text-purple-200">
            Wastage <strong>{formatQty(period.waste_kg)} kg</strong>
            {wastageShare !== null && ` · ${pct(wastageShare)} of material used`}
          </p>
          {period.produced_kg <= 0 && (
            <p className="mt-2 text-sm text-purple-900 dark:text-purple-200">Record pipe production for this period to calculate a cost per kg.</p>
          )}
          {summary?.lines.some((line) => line.material.unpriced_kg > 0.01 && line.manualRate === null) && (
            <p className="mt-2 text-sm text-amber-800 dark:text-amber-300">Some material is missing a price. Edit your costs to add one.</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2 border-t border-purple-100 p-4 dark:border-purple-900">
          <button type="button" onClick={() => setEditing(true)} className={stockPrimary}>
            <PencilLine className="hidden size-4 min-[360px]:block" aria-hidden /> {saved ? 'Edit my costs' : 'Enter my costs'}
          </button>
          {saved && (
            <button
              type="button"
              onClick={() => share(generateMyCostsReportBlob(period, saved), `My Costs — ${stockCheckPeriodLabel(period)}`)}
              disabled={sharing}
              className={stockSecondary}
            >
              <Share2 className="size-4" aria-hidden /> {sharing ? 'Preparing…' : 'Share PDF'}
            </button>
          )}
        </div>
      </div>

      {breakdown && (
        <StockDetails title="Cost breakdown">
          <CostBreakdownTable breakdown={breakdown} />
        </StockDetails>
      )}
    </div>
  )
}
