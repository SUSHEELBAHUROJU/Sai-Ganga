import { useState } from 'react'
import { RotateCcw, Trash2, UserMinus } from 'lucide-react'
import { Modal } from '../../components/Modal'
import { Chip } from '../../components/Chip'
import { Field } from '../../components/Field'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import {
  useAddSalaryWorker,
  useDeleteSalaryRate,
  useSetSalaryRate,
  useSetSalaryWorkerActive,
  useUpdateSalaryWorker,
  salaryErrorMessage,
  type SalaryWorker,
} from '../../hooks/useSalary'
import { todayISODate } from '../../lib/date'
import { formatRupees } from '../../lib/format'
import { CATEGORY_LABEL, monthKey, type SalaryMode, type WorkerCategory } from '../../lib/salary'
import { useToast } from '../../lib/toast'
import { inputClass, labelClass, parseMoneyInput } from './salaryHelpers'
import { monthLabel } from './salaryData'

const RATE_LABEL: Record<WorkerCategory, string> = {
  operator: '',
  daily_wage: 'Daily wage (₹ per day)',
  employee: 'Monthly salary (₹)',
}

const MODES: { value: SalaryMode; label: string; hint: string }[] = [
  { value: 'fixed', label: 'Fixed salary', hint: 'Full salary every month, plus any over duty. Absent and half days are not cut.' },
  {
    value: 'attendance',
    label: 'By attendance',
    hint: 'One day’s pay (salary ÷ days in month) is cut for each day Absent, half of it for a Half Day; over duty adds a day. Leave, offs and holidays are paid.',
  },
]

/** Where a rate starts: any date for a daily wage, the 1st of a month for a salary. */
function RateStartField({
  category,
  value,
  onChange,
}: {
  category: WorkerCategory
  value: string
  onChange: (iso: string) => void
}) {
  if (category === 'employee') {
    return (
      <label className="block">
        <span className={labelClass}>From month</span>
        <input
          type="month"
          value={monthKey(value)}
          onChange={(e) => e.target.value && onChange(`${e.target.value}-01`)}
          className={inputClass}
        />
      </label>
    )
  }
  return <Field label="From date" type="date" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} />
}

function defaultRateStart(category: WorkerCategory) {
  const today = todayISODate()
  return category === 'employee' ? `${monthKey(today)}-01` : today
}

/** Add a worker, or edit one: name, phone, salary style, and the rate history. */
export function WorkerFormModal({
  open,
  onClose,
  category,
  worker,
}: {
  open: boolean
  onClose: () => void
  category: WorkerCategory
  /** Set when editing. */
  worker: SalaryWorker | null
}) {
  const add = useAddSalaryWorker()
  const update = useUpdateSalaryWorker()
  const setRate = useSetSalaryRate()
  const deleteRate = useDeleteSalaryRate()
  const setActive = useSetSalaryWorkerActive()
  const { showToast } = useToast()

  // Mounted fresh each time it opens, so the fields start from the worker as saved.
  const [name, setName] = useState(worker?.name ?? '')
  const [phone, setPhone] = useState(worker?.phone ?? '')
  const [notes, setNotes] = useState(worker?.notes ?? '')
  const [mode, setMode] = useState<SalaryMode>(worker?.salary_mode ?? 'fixed')
  const [rate, setRateText] = useState('')
  const [rateFrom, setRateFrom] = useState(() => defaultRateStart(category))
  const [confirmRemove, setConfirmRemove] = useState(false)

  const hasRate = category !== 'operator'

  const rateText = (r: number) => (category === 'employee' ? `${formatRupees(r)} / month` : `${formatRupees(r)} / day`)
  const rateStartText = (iso: string) =>
    category === 'employee'
      ? `From ${monthLabel(monthKey(iso))}`
      : `From ${new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`

  function handleSave() {
    if (!name.trim()) return showToast('Enter the name', 'error')
    const parsed = parseMoneyInput(rate, RATE_LABEL[category] || 'Rate')
    if ('error' in parsed) return showToast(parsed.error, 'error')

    if (!worker) {
      if (hasRate && parsed.value === null) return showToast(`Enter the ${RATE_LABEL[category].toLowerCase()}`, 'error')
      add.mutate(
        {
          category,
          name: name.trim(),
          phone: phone.trim() || null,
          notes: notes.trim() || null,
          salary_mode: mode,
          rate: hasRate ? parsed.value : null,
          rateFrom,
        },
        {
          onSuccess: () => {
            showToast(`${name.trim()} added`)
            onClose()
          },
          onError: (err) =>
            showToast(
              (err as { code?: string })?.code === '23505'
                ? `There is already a ${CATEGORY_LABEL[category].toLowerCase()} named ${name.trim()}`
                : salaryErrorMessage(err, 'Could not add'),
              'error',
            ),
        },
      )
      return
    }

    update.mutate(
      { id: worker.id, name: name.trim(), phone: phone.trim() || null, notes: notes.trim() || null, salary_mode: mode },
      {
        onSuccess: () => {
          showToast('Saved')
          onClose()
        },
        onError: (err) =>
          showToast(
            (err as { code?: string })?.code === '23505'
              ? `There is already a ${CATEGORY_LABEL[category].toLowerCase()} named ${name.trim()}`
              : salaryErrorMessage(err, 'Could not save'),
            'error',
          ),
      },
    )
  }

  function handleAddRate() {
    if (!worker) return
    const parsed = parseMoneyInput(rate, RATE_LABEL[category])
    if ('error' in parsed) return showToast(parsed.error, 'error')
    if (parsed.value === null) return showToast('Enter the new rate', 'error')
    setRate.mutate(
      { worker_id: worker.id, effective_from: rateFrom, rate: parsed.value },
      {
        onSuccess: () => {
          showToast(`New rate saved — ${rateStartText(rateFrom).toLowerCase()}`)
          setRateText('')
        },
        onError: (err) => showToast(salaryErrorMessage(err, 'Could not save the rate'), 'error'),
      },
    )
  }

  function handleActive(is_active: boolean) {
    if (!worker) return
    setActive.mutate(
      { id: worker.id, is_active },
      {
        onSuccess: () => {
          showToast(is_active ? `${worker.name} restored` : `${worker.name} removed — past records are kept`)
          setConfirmRemove(false)
          onClose()
        },
        onError: () => showToast('Could not update', 'error'),
      },
    )
  }

  const saving = add.isPending || update.isPending

  return (
    <>
      <Modal
        title={worker ? `Edit ${worker.name}` : `Add ${CATEGORY_LABEL[category]}`}
        open={open && !confirmRemove}
        onClose={onClose}
      >
        <div className="space-y-4">
          <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" />
          <Field label="Phone (optional)" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />

          {category === 'employee' && (
            <div>
              <span className={labelClass}>How is the salary worked out?</span>
              <div className="flex flex-wrap gap-2">
                {MODES.map((m) => (
                  <Chip key={m.value} label={m.label} selected={mode === m.value} onClick={() => setMode(m.value)} />
                ))}
              </div>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{MODES.find((m) => m.value === mode)?.hint}</p>
            </div>
          )}

          {hasRate && !worker && (
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className={labelClass}>{RATE_LABEL[category]}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={rate}
                  onChange={(e) => setRateText(e.target.value)}
                  placeholder="0"
                  className={inputClass}
                />
              </label>
              <RateStartField category={category} value={rateFrom} onChange={setRateFrom} />
            </div>
          )}

          <Field label="Note (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="w-full rounded-lg bg-teal-600 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
          >
            {saving ? 'Saving…' : worker ? 'Save Changes' : `Add ${CATEGORY_LABEL[category]}`}
          </button>

          {worker && hasRate && (
            <div className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {category === 'employee' ? 'Monthly salary' : 'Daily wage'} history
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                A change applies from its date on — earlier {category === 'employee' ? 'months' : 'weeks'} keep the old rate.
              </p>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {[...worker.rates].reverse().map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                    <span className="text-slate-600 dark:text-slate-300">{rateStartText(r.effective_from)}</span>
                    <span className="flex items-center gap-1">
                      <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{rateText(r.rate)}</span>
                      {worker.rates.length > 1 && (
                        <button
                          type="button"
                          aria-label="Delete this rate"
                          onClick={() =>
                            deleteRate.mutate(r.id, {
                              onSuccess: () => showToast('Rate removed'),
                              onError: () => showToast('Could not remove the rate', 'error'),
                            })
                          }
                          className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className={labelClass}>New rate (₹)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={rate}
                    onChange={(e) => setRateText(e.target.value)}
                    placeholder="0"
                    className={inputClass}
                  />
                </label>
                <RateStartField category={category} value={rateFrom} onChange={setRateFrom} />
              </div>
              <button
                type="button"
                onClick={handleAddRate}
                disabled={setRate.isPending}
                className="w-full rounded-lg border border-teal-600 py-2.5 text-sm font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50 dark:text-teal-300 dark:hover:bg-teal-950/40"
              >
                {setRate.isPending ? 'Saving…' : 'Save New Rate'}
              </button>
            </div>
          )}

          {worker &&
            (worker.is_active ? (
              <button
                type="button"
                onClick={() => setConfirmRemove(true)}
                className="flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
              >
                <UserMinus className="h-4 w-4" />
                Remove from list
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleActive(true)}
                className="flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-semibold text-teal-700 hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-teal-950/40"
              >
                <RotateCcw className="h-4 w-4" />
                Restore to list
              </button>
            ))}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmRemove}
        title={`Remove ${worker?.name ?? ''}?`}
        message="They leave the active list. Their attendance, production and payments are all kept, and unpaid weeks still show until settled. You can restore them later."
        confirmLabel="Remove"
        onConfirm={() => handleActive(false)}
        onCancel={() => setConfirmRemove(false)}
      />
    </>
  )
}
