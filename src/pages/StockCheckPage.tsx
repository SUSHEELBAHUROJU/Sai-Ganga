import { useState } from 'react'
import { ClipboardList, History, PencilLine, Wallet } from 'lucide-react'
import { EnterCountTab } from './stock-check/EnterCountTab'
import { SavedCountsTab } from './stock-check/SavedCountsTab'
import { StockCheckResults } from './stock-check/StockCheckResults'
import { recentCountRange } from './stock-check/weekUtils'
import { useStockCounts, type StockCount } from '../hooks/useStockChecks'

const SECTIONS = [
  { key: 'count', label: 'Count', icon: PencilLine },
  { key: 'saved', label: 'History', icon: History },
  { key: 'report', label: 'Report', icon: ClipboardList },
  { key: 'mine', label: 'My Costs', icon: Wallet },
] as const

type Section = (typeof SECTIONS)[number]['key']

export function StockCheckPage() {
  const [section, setSection] = useState<Section>('count')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [savedDate, setSavedDate] = useState<string | null>(null)
  const [range, setRange] = useState(recentCountRange)
  const [periodDate, setPeriodDate] = useState<string | null>(null)
  const counts = useStockCounts()
  const editing = counts.data?.find((count) => count.id === editingId) ?? null

  function openSection(next: Section) {
    if (next === section) return
    setEditingId(null)
    setSavedDate(null)
    setSection(next)
  }

  function startEdit(count: StockCount) {
    setEditingId(count.id)
    setSavedDate(null)
    setSection('count')
  }

  function openCostsForCount(date: string) {
    setPeriodDate(date)
    if (date < range.fromDate || date > range.toDate) setRange({ fromDate: date, toDate: date })
    openSection('mine')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-4">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Stock Check</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Count what’s left each week to see material used and the cost of making pipe.
        </p>
      </header>

      <nav aria-label="Stock check sections" className="grid grid-cols-4 gap-1 rounded-xl bg-slate-200/60 p-1 dark:bg-slate-800/70">
        {SECTIONS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            aria-current={section === key ? 'true' : undefined}
            onClick={() => openSection(key)}
            className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-1 text-xs font-semibold sm:text-sm ${
              section === key
                ? 'bg-white text-purple-800 shadow-sm dark:bg-slate-950 dark:text-purple-300'
                : 'text-slate-600 hover:bg-white/60 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Icon className="hidden size-4 shrink-0 sm:block" aria-hidden />
            {label}
          </button>
        ))}
      </nav>

      {section === 'count' && (
        <EnterCountTab
          key={editing?.id ?? 'new'}
          editing={editing}
          counts={counts}
          onEdit={startEdit}
          onCancelEdit={() => openSection('saved')}
          onSaved={(date) => {
            setEditingId(null)
            setSavedDate(date)
            setSection('saved')
          }}
        />
      )}
      {section === 'saved' && (
        <SavedCountsTab
          highlightDate={savedDate}
          onEdit={startEdit}
          onNewCount={() => openSection('count')}
          onOpenCosts={openCostsForCount}
        />
      )}
      {(section === 'report' || section === 'mine') && (
        <StockCheckResults
          view={section}
          range={range}
          onChangeRange={(next) => {
            setRange(next)
            setPeriodDate(null)
          }}
          selectedDate={periodDate}
          onSelectDate={setPeriodDate}
          countTotal={counts.data?.length}
          onNewCount={() => openSection('count')}
          onOpenCosts={openCostsForCount}
        />
      )}
    </div>
  )
}
