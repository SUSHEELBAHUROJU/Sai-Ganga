import { useState } from 'react'
import { RunTimeField } from '../components/RunTimeField'
import { useEntryDate } from '../hooks/useEntryDate'
import { ACTION_STYLES } from '../lib/actionColors'
import { defaultRun, type RunTime } from '../lib/runTime'
import { PipesTab } from './production/PipesTab'
import { RecycledGranulesTab } from './production/RecycledGranulesTab'

type Tab = 'pipes' | 'granules'

export function AddProductionPage() {
  // ?date= from the dashboard's missed-day nudges seeds the start date.
  const [initialDate] = useEntryDate()
  const [run, setRun] = useState<RunTime>(() => defaultRun(initialDate))
  const [tab, setTab] = useState<Tab>('pipes')

  return (
    <div className="space-y-6 pb-4">
      <div className="space-y-3">
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Add Production</h2>
        <RunTimeField value={run} onChange={setRun} />
      </div>

      <div className="flex gap-2 rounded-2xl border border-slate-200 bg-slate-100 p-1.5 dark:border-slate-800 dark:bg-slate-800">
        <button
          type="button"
          onClick={() => setTab('pipes')}
          className={`min-h-[48px] flex-1 rounded-xl text-base font-bold transition-colors ${
            tab === 'pipes'
              ? `${ACTION_STYLES.production.gradient} text-white shadow-sm`
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          Pipes
        </button>
        <button
          type="button"
          onClick={() => setTab('granules')}
          className={`min-h-[48px] flex-1 rounded-xl text-base font-bold transition-colors ${
            tab === 'granules'
              ? `${ACTION_STYLES.recycling.gradient} text-white shadow-sm`
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          Recycled Granules
        </button>
      </div>

      {/*
        Both tabs stay mounted and are only hidden via CSS — switching tabs
        must not lose unsaved input, and conditionally rendering one or the
        other would unmount it and wipe its local state (cart lines, the
        recycling form fields, etc).
      */}
      <div className={tab === 'pipes' ? '' : 'hidden'}>
        <PipesTab run={run} />
      </div>
      <div className={tab === 'granules' ? '' : 'hidden'}>
        <RecycledGranulesTab run={run} />
      </div>
    </div>
  )
}
