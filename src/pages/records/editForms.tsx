import { useState, useEffect, type ReactNode } from 'react'
import { usePipeProducts } from '../../hooks/usePipeProducts'
import { useRawMaterialTypes } from '../../hooks/useRawMaterialTypes'
import { useScrapTypes } from '../../hooks/useScrapTypes'
import { useExpenseCategories } from '../../hooks/useExpenseCategories'
import type {
  ProductionRecordRow,
  SaleRecordRow,
  RecyclingRecordRow,
  RawPurchaseRecordRow,
  ScrapPurchaseRecordRow,
  FactoryWasteRecordRow,
  ExpenseRecordRow,
} from '../../hooks/useRecords'
import type { EntryMode } from '../../hooks/useRawMaterialPurchases'
import { DateField } from '../../components/DateField'
import { RunTimeField } from '../../components/RunTimeField'
import { defaultRun, runFromTimestamps, runProblem, runTimestamps, type RunTime } from '../../lib/runTime'
import { Chip } from '../../components/Chip'
import { Field } from '../../components/Field'
import { PackSizeField } from '../../components/PackSizeField'
import {
  GranuleOutputField,
  granuleTotalKg,
  type GranuleOutput,
} from '../../components/GranuleOutputField'
import { PipeProductPicker } from '../../components/PipeProductPicker'
import { CustomerPicker } from '../../components/CustomerPicker'
import { ScrapDealerPicker } from '../../components/ScrapDealerPicker'
import { SupplierPicker } from '../../components/SupplierPicker'
import { PurchaseCostSummary } from '../../components/PurchaseCostSummary'
import { ExpensePeriodFields } from '../../components/ExpensePeriodFields'
import {
  expensePeriodFromRow,
  parseUnits,
  resolveExpensePeriod,
  type ExpensePeriodInput,
  type ExpensePeriodType,
} from '../../lib/expensePeriod'
import { formatQty, purchaseCost } from '../../lib/format'

/** A form reports its patch (or null when invalid) via `onValidChange`. */
export type EditFormProps<Row> = {
  row: Row
  onChange: (patch: Record<string, unknown> | null) => void
}

function FormShell({ children }: { children: ReactNode }) {
  return <div className="space-y-4">{children}</div>
}

function DateRow({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">Date</span>
      <DateField value={value} onChange={onChange} />
    </div>
  )
}

/**
 * When a production / recycling entry happened: its run (start → end) when
 * one was recorded, else just its date with a way to add the run.
 */
function WhenRow({
  entryDate,
  run,
  onDate,
  onRun,
}: {
  entryDate: string
  run: RunTime | null
  onDate: (v: string) => void
  onRun: (run: RunTime | null) => void
}) {
  if (run) {
    return (
      <div className="space-y-1.5">
        <RunTimeField value={run} onChange={onRun} />
        <button
          type="button"
          onClick={() => onRun(null)}
          className="min-h-10 text-sm font-medium text-slate-600 underline-offset-2 hover:underline dark:text-slate-400"
        >
          Remove time — keep date only
        </button>
      </div>
    )
  }
  return (
    <div className="space-y-1.5">
      <DateRow value={entryDate} onChange={onDate} />
      <button
        type="button"
        onClick={() => onRun(defaultRun(entryDate))}
        className="min-h-10 text-sm font-semibold text-teal-700 underline-offset-2 hover:underline dark:text-teal-400"
      >
        + Add start and end time
      </button>
    </div>
  )
}

/** The date and run columns of a patch; null when the run can't be saved. */
function whenPatch(entryDate: string, run: RunTime | null) {
  if (!run) return { entry_date: entryDate, started_at: null, ended_at: null }
  if (runProblem(run)) return null
  return { entry_date: run.startDate, ...runTimestamps(run) }
}

/**
 * Seed the rate field of a purchase edit form. Rows recorded before purchases
 * were priced per kg only stored a total, so fall back to the rate that total
 * implies — the figure stays editable and the cost recomputes from it.
 */
function initialPricePerKg(
  pricePerKg: number | null,
  cost: number | null,
  quantityKg: number,
): string {
  if (pricePerKg !== null) return String(pricePerKg)
  if (cost !== null && quantityKg > 0) return String(Math.round((cost / quantityKg) * 100) / 100)
  return ''
}

function TotalPreview({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-teal-50 px-4 py-3 text-center dark:bg-teal-950/40">
      <p className="text-xs font-medium text-teal-700 dark:text-teal-400">{label}</p>
      <p className="text-2xl font-bold text-teal-700 dark:text-teal-300">{formatQty(value)} kg</p>
    </div>
  )
}

export function EditProductionForm({ row, onChange }: EditFormProps<ProductionRecordRow>) {
  const { data: pipeProducts } = usePipeProducts()
  const [entryDate, setEntryDate] = useState(row.entry_date)
  const [productId, setProductId] = useState(row.pipe_product_id)
  const [quantity, setQuantity] = useState(String(row.quantity))
  const [notes, setNotes] = useState(row.notes ?? '')
  const [run, setRun] = useState<RunTime | null>(runFromTimestamps(row.started_at, row.ended_at))

  function emit(next: { entryDate?: string; productId?: string; quantity?: string; notes?: string; run?: RunTime | null }) {
    const date = next.entryDate ?? entryDate
    const pipe = next.productId ?? productId
    const qty = Number(next.quantity ?? quantity)
    const note = next.notes ?? notes
    const when = whenPatch(date, 'run' in next ? (next.run ?? null) : run)
    onChange(
      qty > 0 && pipe && when
        ? { ...when, pipe_product_id: pipe, quantity: qty, notes: note.trim() || null }
        : null,
    )
  }

  useEffect(() => {
    emit({})
  }, [])

  return (
    <FormShell>
      <WhenRow
        entryDate={entryDate}
        run={run}
        onDate={(v) => {
          setEntryDate(v)
          emit({ entryDate: v })
        }}
        onRun={(next) => {
          setRun(next)
          if (next) setEntryDate(next.startDate)
          emit({ run: next, entryDate: next?.startDate })
        }}
      />
      <PipeProductPicker
        pipeProducts={pipeProducts ?? []}
        value={productId}
        onChange={(v) => {
          setProductId(v)
          emit({ productId: v })
        }}
      />
      <Field
        label="Quantity (pcs)"
        type="number"
        min="0"
        inputMode="numeric"
        value={quantity}
        onChange={(e) => {
          setQuantity(e.target.value)
          emit({ quantity: e.target.value })
        }}
      />
      <Field
        label="Notes (optional)"
        value={notes}
        onChange={(e) => {
          setNotes(e.target.value)
          emit({ notes: e.target.value })
        }}
      />
    </FormShell>
  )
}

export function EditSaleForm({ row, onChange }: EditFormProps<SaleRecordRow>) {
  const { data: pipeProducts } = usePipeProducts()
  const [entryDate, setEntryDate] = useState(row.entry_date)
  const [customerId, setCustomerId] = useState(row.customer_id ?? '')
  const [productId, setProductId] = useState(row.pipe_product_id)
  const [quantity, setQuantity] = useState(String(row.quantity))
  const [notes, setNotes] = useState(row.notes ?? '')

  function emit(next: {
    entryDate?: string
    customerId?: string
    productId?: string
    quantity?: string
    notes?: string
  }) {
    const date = next.entryDate ?? entryDate
    const customer = next.customerId !== undefined ? next.customerId : customerId
    const pipe = next.productId ?? productId
    const qty = Number(next.quantity ?? quantity)
    const note = next.notes ?? notes
    onChange(
      qty > 0 && pipe
        ? {
            entry_date: date,
            customer_id: customer ? customer.trim() || null : null,
            pipe_product_id: pipe,
            quantity: qty,
            notes: note.trim() || null,
          }
        : null,
    )
  }

  useEffect(() => {
    emit({})
  }, [])

  return (
    <FormShell>
      <DateRow
        value={entryDate}
        onChange={(v) => {
          setEntryDate(v)
          emit({ entryDate: v })
        }}
      />
      <div>
        <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
          Customer
        </span>
        <CustomerPicker
          value={customerId || null}
          onChange={(v) => {
            setCustomerId(v)
            emit({ customerId: v })
          }}
        />
      </div>
      <PipeProductPicker
        pipeProducts={pipeProducts ?? []}
        value={productId}
        onChange={(v) => {
          setProductId(v)
          emit({ productId: v })
        }}
      />
      <Field
        label="Quantity (pcs)"
        type="number"
        min="0"
        inputMode="numeric"
        value={quantity}
        onChange={(e) => {
          setQuantity(e.target.value)
          emit({ quantity: e.target.value })
        }}
      />
      <Field
        label="Notes (optional)"
        value={notes}
        onChange={(e) => {
          setNotes(e.target.value)
          emit({ notes: e.target.value })
        }}
      />
    </FormShell>
  )
}

export function EditRecyclingForm({ row, onChange }: EditFormProps<RecyclingRecordRow>) {
  const { data: scrapTypes } = useScrapTypes()

  const [entryDate, setEntryDate] = useState(row.entry_date)
  const [sourceScrapTypeId, setSourceScrapTypeId] = useState(row.source_scrap_type_id)
  const [output, setOutput] = useState<GranuleOutput>({
    mode: row.output_entry_mode === 'direct_kg' ? 'direct_kg' : 'bag',
    packKg: row.output_pack_kg ?? 25,
    numBags: row.num_bags === null ? '' : String(row.num_bags),
    directKg: row.output_entry_mode === 'direct_kg' ? String(row.total_output_kg ?? '') : '',
  })
  const [notes, setNotes] = useState(row.notes ?? '')
  const [run, setRun] = useState<RunTime | null>(runFromTimestamps(row.started_at, row.ended_at))

  const selectableScrapTypes = (scrapTypes ?? []).filter(
    (t) => t.is_active || t.id === sourceScrapTypeId,
  )

  function emit(next: {
    entryDate?: string
    sourceScrapTypeId?: string
    output?: GranuleOutput
    notes?: string
    run?: RunTime | null
  }) {
    const date = next.entryDate ?? entryDate
    const src = next.sourceScrapTypeId ?? sourceScrapTypeId
    const out = next.output ?? output
    const producedValue = granuleTotalKg(out)
    const note = next.notes ?? notes
    const when = whenPatch(date, 'run' in next ? (next.run ?? null) : run)

    if (!src || !when) {
      onChange(null)
      return
    }

    const outputValid =
      out.mode === 'bag' ? Boolean(out.packKg) && Number(out.numBags) > 0 : producedValue > 0
    onChange(
      outputValid
        ? {
            ...when,
            source_scrap_type_id: src,
            output_mode: 'granules',
            output_entry_mode: out.mode,
            output_pack_kg: out.mode === 'bag' ? out.packKg : null,
            num_bags: out.mode === 'bag' ? Number(out.numBags) : null,
            total_output_kg: producedValue,
            pipe_product_id: null,
            pipe_quantity: null,
            notes: note.trim() || null,
          }
        : null,
    )
  }

  return (
    <FormShell>
      <WhenRow
        entryDate={entryDate}
        run={run}
        onDate={(v) => {
          setEntryDate(v)
          emit({ entryDate: v })
        }}
        onRun={(next) => {
          setRun(next)
          if (next) setEntryDate(next.startDate)
          emit({ run: next, entryDate: next?.startDate })
        }}
      />
      <div>
        <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
          Source Material
        </span>
        <div className="flex flex-wrap gap-2">
          {selectableScrapTypes.map((t) => (
            <Chip
              key={t.id}
              label={t.name}
              selected={sourceScrapTypeId === t.id}
              onClick={() => {
                setSourceScrapTypeId(t.id)
                emit({ sourceScrapTypeId: t.id })
              }}
            />
          ))}
        </div>
      </div>
      <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
        <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
          Granules Made
        </span>
        <div className="mt-2">
          <GranuleOutputField
            value={output}
            onChange={(v) => {
              setOutput(v)
              emit({ output: v })
            }}
          />
        </div>
      </div>
      <Field
        label="Notes (optional)"
        value={notes}
        onChange={(e) => {
          setNotes(e.target.value)
          emit({ notes: e.target.value })
        }}
      />
    </FormShell>
  )
}

export function EditRawPurchaseForm({ row, onChange }: EditFormProps<RawPurchaseRecordRow>) {
  const { data: materialTypes } = useRawMaterialTypes()
  const [entryDate, setEntryDate] = useState(row.entry_date)
  const [typeId, setTypeId] = useState(row.raw_material_type_id)
  const [supplierId, setSupplierId] = useState(row.supplier_id ?? '')
  const [entryMode, setEntryMode] = useState<EntryMode>(row.entry_mode as EntryMode)
  const [packKg, setPackKg] = useState<number | null>(row.pack_kg ?? 25)
  const [numBags, setNumBags] = useState(row.num_bags === null ? '' : String(row.num_bags))
  const [directKg, setDirectKg] = useState(
    row.entry_mode === 'direct_kg' ? String(row.total_qty_kg) : '',
  )
  const [pricePerKg, setPricePerKg] = useState(
    initialPricePerKg(row.price_per_kg, row.cost, row.total_qty_kg),
  )
  const [extra, setExtra] = useState(row.extra_charges ? String(row.extra_charges) : '')
  const [transport, setTransport] = useState(
    row.transport_charges ? String(row.transport_charges) : '',
  )
  const [notes, setNotes] = useState(row.notes ?? '')

  const selectableTypes = (materialTypes ?? []).filter((t) => t.is_active || t.id === typeId)
  const total =
    entryMode === 'bag' ? (packKg ?? 0) * Number(numBags || 0) : Number(directKg || 0)
  const materialCost = purchaseCost(Number(pricePerKg) || 0, total)

  function emit(next: {
    entryDate?: string
    typeId?: string
    supplierId?: string
    entryMode?: EntryMode
    packKg?: number
    numBags?: string
    directKg?: string
    pricePerKg?: string
    extra?: string
    transport?: string
    notes?: string
  }) {
    const date = next.entryDate ?? entryDate
    const material = next.typeId ?? typeId
    const supplier = next.supplierId !== undefined ? next.supplierId : supplierId
    const mode = next.entryMode ?? entryMode
    const pack = next.packKg ?? packKg
    const bags = next.numBags ?? numBags
    const direct = next.directKg ?? directKg
    const priceText = next.pricePerKg ?? pricePerKg
    const extraText = next.extra ?? extra
    const transportText = next.transport ?? transport
    const note = next.notes ?? notes

    const totalQty = mode === 'bag' ? (pack ?? 0) * Number(bags || 0) : Number(direct || 0)
    const priceValue = Number(priceText)
    // The rate and the supplier are mandatory, so an edit without them is not a valid patch —
    // the Save button stays disabled rather than writing a null cost the DB
    // check constraint would reject anyway. Cost is always recomputed here, so
    // changing the pack size or bag count re-prices the purchase.
    onChange(
      material && supplier && totalQty > 0 && priceText.trim() !== '' && priceValue > 0
        ? {
            entry_date: date,
            raw_material_type_id: material,
            supplier_id: supplier,
            entry_mode: mode,
            pack_kg: mode === 'bag' ? pack : null,
            num_bags: mode === 'bag' ? Number(bags) : null,
            total_qty_kg: totalQty,
            price_per_kg: priceValue,
            cost: purchaseCost(priceValue, totalQty),
            extra_charges: Number(extraText) || 0,
            transport_charges: Number(transportText) || 0,
            notes: note.trim() || null,
          }
        : null,
    )
  }

  return (
    <FormShell>
      <DateRow
        value={entryDate}
        onChange={(v) => {
          setEntryDate(v)
          emit({ entryDate: v })
        }}
      />
      <div>
        <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
          Material Type
        </span>
        <div className="flex flex-wrap gap-2">
          {selectableTypes.map((t) => (
            <Chip
              key={t.id}
              label={t.name}
              selected={typeId === t.id}
              onClick={() => {
                setTypeId(t.id)
                emit({ typeId: t.id })
              }}
            />
          ))}
        </div>
      </div>
      <div>
        <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
          Supplier
        </span>
        <SupplierPicker
          value={supplierId || null}
          onChange={(v) => {
            setSupplierId(v)
            emit({ supplierId: v })
          }}
        />
        {!supplierId && (
          <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">
            {row.supplier_name
              ? `Recorded earlier as “${row.supplier_name}” — pick a supplier above to save.`
              : 'Pick a supplier above to save.'}
          </p>
        )}
      </div>
      <div>
        <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
          Packed As
        </span>
        <div className="flex flex-wrap gap-2">
          <Chip
            label="By Bags"
            selected={entryMode === 'bag'}
            onClick={() => {
              setEntryMode('bag')
              emit({ entryMode: 'bag' })
            }}
          />
          <Chip
            label="Direct Total"
            selected={entryMode === 'direct_kg'}
            onClick={() => {
              setEntryMode('direct_kg')
              emit({ entryMode: 'direct_kg' })
            }}
          />
        </div>
      </div>
      {entryMode === 'bag' ? (
        <>
          <div>
            <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
              Pack Size
            </span>
            <PackSizeField
              value={packKg}
              onChange={(v) => {
                setPackKg(v)
                emit({ packKg: v })
              }}
            />
          </div>
          <Field
            label="Number of Bags"
            type="number"
            min="0"
            inputMode="numeric"
            value={numBags}
            onChange={(e) => {
              setNumBags(e.target.value)
              emit({ numBags: e.target.value })
            }}
          />
        </>
      ) : (
        <Field
          label="Total Quantity (kg)"
          type="number"
          min="0"
          inputMode="decimal"
          value={directKg}
          onChange={(e) => {
            setDirectKg(e.target.value)
            emit({ directKg: e.target.value })
          }}
        />
      )}
      <TotalPreview label="Total Quantity" value={total} />
      <Field
        label="Price per kg (₹)"
        type="number"
        min="0"
        inputMode="decimal"
        value={pricePerKg}
        onChange={(e) => {
          setPricePerKg(e.target.value)
          emit({ pricePerKg: e.target.value })
        }}
      />
      <Field
        label="GST / Other Charges (₹, optional)"
        type="number"
        min="0"
        inputMode="decimal"
        value={extra}
        onChange={(e) => {
          setExtra(e.target.value)
          emit({ extra: e.target.value })
        }}
      />
      <Field
        label="Transport Charges (₹, optional)"
        type="number"
        min="0"
        inputMode="decimal"
        value={transport}
        onChange={(e) => {
          setTransport(e.target.value)
          emit({ transport: e.target.value })
        }}
      />
      <PurchaseCostSummary
        pricePerKg={Number(pricePerKg) || 0}
        quantityKg={total}
        materialCost={materialCost}
        extraCharges={Number(extra) || 0}
        transport={Number(transport) || 0}
      />
      <Field
        label="Notes (optional)"
        value={notes}
        onChange={(e) => {
          setNotes(e.target.value)
          emit({ notes: e.target.value })
        }}
      />
    </FormShell>
  )
}

export function EditScrapPurchaseForm({ row, onChange }: EditFormProps<ScrapPurchaseRecordRow>) {
  const { data: scrapTypes } = useScrapTypes()
  const [entryDate, setEntryDate] = useState(row.entry_date)
  const [dealerId, setDealerId] = useState(row.scrap_dealer_id ?? '')
  const [scrapTypeId, setScrapTypeId] = useState(row.scrap_type_id)
  const [quantity, setQuantity] = useState(String(row.quantity_kg))
  const [pricePerKg, setPricePerKg] = useState(
    initialPricePerKg(row.price_per_kg, row.cost, row.quantity_kg),
  )
  const [extra, setExtra] = useState(row.extra_charges ? String(row.extra_charges) : '')
  const [transport, setTransport] = useState(
    row.transport_charges ? String(row.transport_charges) : '',
  )
  const [notes, setNotes] = useState(row.notes ?? '')

  const selectableScrapTypes = (scrapTypes ?? []).filter((t) => t.is_active || t.id === scrapTypeId)
  const materialCost = purchaseCost(Number(pricePerKg) || 0, Number(quantity) || 0)

  function emit(next: {
    entryDate?: string
    dealerId?: string
    scrapTypeId?: string
    quantity?: string
    pricePerKg?: string
    extra?: string
    transport?: string
    notes?: string
  }) {
    const date = next.entryDate ?? entryDate
    const dealer = next.dealerId ?? dealerId
    const scrapType = next.scrapTypeId ?? scrapTypeId
    const qty = Number(next.quantity ?? quantity)
    const priceText = next.pricePerKg ?? pricePerKg
    const extraText = next.extra ?? extra
    const transportText = next.transport ?? transport
    const note = next.notes ?? notes
    const priceValue = Number(priceText)
    // Cost follows the rate and the quantity — editing either re-prices it.
    // The dealer is mandatory, like the rate.
    onChange(
      dealer && scrapType && qty > 0 && priceText.trim() !== '' && priceValue > 0
        ? {
            entry_date: date,
            scrap_dealer_id: dealer,
            scrap_type_id: scrapType,
            quantity_kg: qty,
            price_per_kg: priceValue,
            cost: purchaseCost(priceValue, qty),
            extra_charges: Number(extraText) || 0,
            transport_charges: Number(transportText) || 0,
            notes: note.trim() || null,
          }
        : null,
    )
  }

  return (
    <FormShell>
      <DateRow
        value={entryDate}
        onChange={(v) => {
          setEntryDate(v)
          emit({ entryDate: v })
        }}
      />
      <div>
        <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
          Scrap Dealer
        </span>
        <ScrapDealerPicker
          value={dealerId || null}
          onChange={(v) => {
            setDealerId(v)
            emit({ dealerId: v })
          }}
        />
        {!dealerId && (
          <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">Pick a scrap dealer above to save.</p>
        )}
      </div>
      <div>
        <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
          Scrap Type
        </span>
        <div className="flex flex-wrap gap-2">
          {selectableScrapTypes.map((t) => (
            <Chip
              key={t.id}
              label={t.name}
              selected={scrapTypeId === t.id}
              onClick={() => {
                setScrapTypeId(t.id)
                emit({ scrapTypeId: t.id })
              }}
            />
          ))}
        </div>
      </div>
      <Field
        label="Quantity (kg)"
        type="number"
        min="0"
        inputMode="decimal"
        value={quantity}
        onChange={(e) => {
          setQuantity(e.target.value)
          emit({ quantity: e.target.value })
        }}
      />
      <Field
        label="Price per kg (₹)"
        type="number"
        min="0"
        inputMode="decimal"
        value={pricePerKg}
        onChange={(e) => {
          setPricePerKg(e.target.value)
          emit({ pricePerKg: e.target.value })
        }}
      />
      <Field
        label="GST / Other Charges (₹, optional)"
        type="number"
        min="0"
        inputMode="decimal"
        value={extra}
        onChange={(e) => {
          setExtra(e.target.value)
          emit({ extra: e.target.value })
        }}
      />
      <Field
        label="Transport Charges (₹, optional)"
        type="number"
        min="0"
        inputMode="decimal"
        value={transport}
        onChange={(e) => {
          setTransport(e.target.value)
          emit({ transport: e.target.value })
        }}
      />
      <PurchaseCostSummary
        pricePerKg={Number(pricePerKg) || 0}
        quantityKg={Number(quantity) || 0}
        materialCost={materialCost}
        extraCharges={Number(extra) || 0}
        transport={Number(transport) || 0}
      />
      <Field
        label="Notes (optional)"
        value={notes}
        onChange={(e) => {
          setNotes(e.target.value)
          emit({ notes: e.target.value })
        }}
      />
    </FormShell>
  )
}

export function EditFactoryWasteForm({ row, onChange }: EditFormProps<FactoryWasteRecordRow>) {
  const { data: scrapTypes } = useScrapTypes()
  const [entryDate, setEntryDate] = useState(row.entry_date)
  const [scrapTypeId, setScrapTypeId] = useState(row.scrap_type_id)
  const [quantity, setQuantity] = useState(String(row.quantity_kg))
  const [notes, setNotes] = useState(row.notes ?? '')

  const selectableScrapTypes = (scrapTypes ?? []).filter((t) => t.is_active || t.id === scrapTypeId)

  function emit(next: {
    entryDate?: string
    scrapTypeId?: string
    quantity?: string
    notes?: string
  }) {
    const date = next.entryDate ?? entryDate
    const scrapType = next.scrapTypeId ?? scrapTypeId
    const qty = Number(next.quantity ?? quantity)
    const note = next.notes ?? notes
    onChange(
      scrapType && qty > 0
        ? { entry_date: date, scrap_type_id: scrapType, quantity_kg: qty, notes: note.trim() || null }
        : null,
    )
  }

  return (
    <FormShell>
      <DateRow
        value={entryDate}
        onChange={(v) => {
          setEntryDate(v)
          emit({ entryDate: v })
        }}
      />
      <div>
        <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
          Scrap Type
        </span>
        <div className="flex flex-wrap gap-2">
          {selectableScrapTypes.map((t) => (
            <Chip
              key={t.id}
              label={t.name}
              selected={scrapTypeId === t.id}
              onClick={() => {
                setScrapTypeId(t.id)
                emit({ scrapTypeId: t.id })
              }}
            />
          ))}
        </div>
      </div>
      <Field
        label="Quantity (kg)"
        type="number"
        min="0"
        inputMode="decimal"
        value={quantity}
        onChange={(e) => {
          setQuantity(e.target.value)
          emit({ quantity: e.target.value })
        }}
      />
      <Field
        label="Notes (optional)"
        value={notes}
        onChange={(e) => {
          setNotes(e.target.value)
          emit({ notes: e.target.value })
        }}
      />
    </FormShell>
  )
}

export function EditExpenseForm({ row, onChange }: EditFormProps<ExpenseRecordRow>) {
  const { data: categories } = useExpenseCategories()
  const [entryDate, setEntryDate] = useState(row.entry_date)
  const [categoryId, setCategoryId] = useState(row.category_id)
  const [amount, setAmount] = useState(String(row.amount))
  const [notes, setNotes] = useState(row.notes ?? '')
  const [periodInput, setPeriodInput] = useState<ExpensePeriodInput>(() => expensePeriodFromRow(row))

  // A category that has since been removed still shows while it's the one
  // this expense uses — editing an old record must not silently re-bucket it.
  const selectableCategories = (categories ?? []).filter(
    (c) => c.is_active || c.id === categoryId,
  )

  function emit(next: {
    entryDate?: string
    categoryId?: string
    amount?: string
    notes?: string
    period?: ExpensePeriodInput
  }) {
    const date = next.entryDate ?? entryDate
    const category = next.categoryId ?? categoryId
    const amountText = next.amount ?? amount
    const note = next.notes ?? notes
    const periodValue = next.period ?? periodInput
    const amountValue = Number(amountText)
    const categoryRow = (categories ?? []).find((c) => c.id === category)
    const period = resolveExpensePeriod(
      (categoryRow?.period_type ?? 'one_time') as ExpensePeriodType,
      date,
      periodValue,
    )
    const units = parseUnits(periodValue.units)
    const unitsOk = units === null || (!Number.isNaN(units) && units >= 0)

    onChange(
      category && amountText.trim() !== '' && amountValue > 0 && !('error' in period) && unitsOk
        ? {
            entry_date: date,
            category_id: category,
            amount: amountValue,
            notes: note.trim() || null,
            period_start: period.period_start,
            period_end: period.period_end,
            units: categoryRow?.tracks_units ? units : null,
          }
        : null,
    )
  }

  return (
    <FormShell>
      <DateRow
        value={entryDate}
        onChange={(v) => {
          setEntryDate(v)
          emit({ entryDate: v })
        }}
      />
      <div>
        <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
          Expense Type
        </span>
        <div className="flex flex-wrap gap-2">
          {selectableCategories.map((c) => (
            <Chip
              key={c.id}
              label={c.name}
              selected={categoryId === c.id}
              onClick={() => {
                setCategoryId(c.id)
                emit({ categoryId: c.id })
              }}
            />
          ))}
        </div>
      </div>
      <ExpensePeriodFields
        category={(categories ?? []).find((c) => c.id === categoryId)}
        paidDate={entryDate}
        value={periodInput}
        editingId={row.id}
        onChange={(next) => {
          setPeriodInput(next)
          emit({ period: next })
        }}
      />
      <Field
        label="Amount (₹)"
        type="number"
        min="0"
        inputMode="decimal"
        value={amount}
        onChange={(e) => {
          setAmount(e.target.value)
          emit({ amount: e.target.value })
        }}
      />
      <Field
        label="Description (optional)"
        value={notes}
        onChange={(e) => {
          setNotes(e.target.value)
          emit({ notes: e.target.value })
        }}
      />
    </FormShell>
  )
}
