import { useState } from 'react'
import { useAddScrapPurchase } from '../../hooks/useScrapPurchases'
import { useScrapTypes } from '../../hooks/useScrapTypes'
import { useScrapDealers } from '../../hooks/useScrapDealers'
import { ScrapDealerPicker } from '../../components/ScrapDealerPicker'
import { PurchaseCostSummary } from '../../components/PurchaseCostSummary'
import { Chip } from '../../components/Chip'
import { Field } from '../../components/Field'
import { NumberStepper } from '../../components/NumberStepper'
import { StickyActionBar } from '../../components/StickyActionBar'
import { SaveButton } from '../../components/SaveButton'
import { ACTION_STYLES } from '../../lib/actionColors'
import { useToast } from '../../lib/toast'
import {
  firstError,
  validateQuantity,
  validateCost,
  validateOptionalTransport,
  validateOptionalCharge,
} from '../../lib/validate'
import { purchaseCost, formatRupees } from '../../lib/format'

const purchaseStyle = ACTION_STYLES.purchase
const purchaseAccentClass = `${purchaseStyle.text} ${purchaseStyle.textDark} bg-current/10 hover:bg-current/20`

export function ScrapPurchaseForm({ entryDate }: { entryDate: string }) {
  const addPurchase = useAddScrapPurchase()
  const { data: dealers } = useScrapDealers()
  const { data: scrapTypes } = useScrapTypes()
  const { showToast } = useToast()

  const [dealerId, setDealerId] = useState('')
  const [scrapTypeId, setScrapTypeId] = useState('')
  const [quantityKg, setQuantityKg] = useState('')
  const [pricePerKg, setPricePerKg] = useState('')
  const [extra, setExtra] = useState('')
  const [transport, setTransport] = useState('')
  const [notes, setNotes] = useState('')

  const activeScrapTypes = (scrapTypes ?? []).filter((t) => t.is_active)
  // Rate × weight, recomputed as either one is typed.
  const qtyValue = Number(quantityKg) || 0
  const materialCost = purchaseCost(Number(pricePerKg) || 0, qtyValue)
  const extraCharges = Number(extra) || 0
  const transportCost = Number(transport) || 0
  // What the supplier is owed: the goods plus GST / other charges on their bill.
  const supplierAmount = materialCost + extraCharges

  function handleSave() {
    const problem = firstError(
      dealerId ? null : 'Select a scrap dealer',
      scrapTypeId ? null : 'Select a scrap type',
      validateQuantity(quantityKg, 'quantity'),
      validateCost(pricePerKg),
      validateOptionalCharge(extra, 'GST / other charges'),
      validateOptionalTransport(transport),
    )
    if (problem) {
      showToast(problem, 'error')
      return
    }

    addPurchase.mutate(
      {
        entry_date: entryDate,
        scrap_dealer_id: dealerId,
        scrap_type_id: scrapTypeId,
        quantity_kg: qtyValue,
        price_per_kg: Number(pricePerKg),
        cost: materialCost,
        extra_charges: extraCharges,
        transport_charges: transportCost,
        notes: notes.trim() || null,
      },
      {
        onSuccess: () => {
          // Material cost + GST / other charges (not transport) goes onto the dealer's ledger.
          const dealer = (dealers ?? []).find((d) => d.id === dealerId)
          showToast(
            dealer
<<<<<<< HEAD
              ? `Purchase Added — ${formatRupees(materialCost)} added to ${dealer.name}'s ledger`
=======
              ? `Purchase Added — ₹${formatQty(supplierAmount)} added to ${dealer.name}'s ledger`
>>>>>>> dcdb6e1 (feat: add extra charges for purchases, including GST and other supplier charges)
              : 'Purchase Added!',
          )
          setQuantityKg('')
          setPricePerKg('')
          setExtra('')
          setTransport('')
          setNotes('')
        },
        onError: () => showToast('Could not save scrap purchase', 'error'),
      },
    )
  }

  return (
    <div className="space-y-6 pb-2">
      <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
            Scrap Dealer
          </span>
          <ScrapDealerPicker value={dealerId || null} onChange={setDealerId} />
        </div>

        <div>
          <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">
            Scrap Type
          </span>
          <div className="flex flex-wrap gap-2">
            {activeScrapTypes.map((t) => (
              <Chip
                key={t.id}
                label={t.name}
                selected={scrapTypeId === t.id}
                selectedClass={purchaseStyle.chipSelected}
                onClick={() => setScrapTypeId(t.id)}
              />
            ))}
          </div>
        </div>

        <NumberStepper
          label="How Many Kilograms?"
          value={quantityKg}
          onChange={setQuantityKg}
          allowDecimal
          step={5}
          accentClass={purchaseAccentClass}
        />

        <Field
          label="Price per kg (₹)"
          type="number"
          min="0"
          inputMode="decimal"
          value={pricePerKg}
          onChange={(e) => setPricePerKg(e.target.value)}
          placeholder="Rate agreed with the dealer"
        />

        <Field
          label="GST / Other Charges (₹, optional)"
          type="number"
          min="0"
          inputMode="decimal"
          value={extra}
          onChange={(e) => setExtra(e.target.value)}
          placeholder="Total GST or other charges on the bill"
        />

        <Field
          label="Transport Charges (₹, optional)"
          type="number"
          min="0"
          inputMode="decimal"
          value={transport}
          onChange={(e) => setTransport(e.target.value)}
          placeholder="0"
        />

        <PurchaseCostSummary
          pricePerKg={Number(pricePerKg) || 0}
          quantityKg={qtyValue}
          materialCost={materialCost}
          extraCharges={extraCharges}
          transport={transportCost}
        />

        <Field
          label="Notes (optional)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Notes"
        />
      </div>

      <StickyActionBar>
        <SaveButton
          accent="purchase"
          onClick={handleSave}
          pending={addPurchase.isPending}
          label="Save Scrap Purchase"
        />
      </StickyActionBar>
    </div>
  )
}
