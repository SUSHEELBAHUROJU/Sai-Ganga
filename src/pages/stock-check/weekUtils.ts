import { useState } from 'react'
import type { StockCheckPeriod } from '../../hooks/useStockChecks'
import { useToast } from '../../lib/toast'
import { formatShortDate, isoDateFromDate, todayISODate } from '../../lib/date'
import { formatQty } from '../../lib/format'

/** Helpers shared by the Weekly Report and My Costs tabs. */

export function recentCountRange() {
  const d = new Date()
  const toDate = todayISODate()
  d.setMonth(d.getMonth() - 3)
  return { fromDate: isoDateFromDate(d), toDate }
}

export function countPeriodLabel(period: StockCheckPeriod): string {
  const startYear = period.prev_count_date.slice(0, 4)
  const endYear = period.count_date.slice(0, 4)
  const start = formatShortDate(period.prev_count_date)
  const end = formatShortDate(period.count_date)
  return `${start}${startYear === endYear ? '' : ` ${startYear}`} – ${end} ${endYear}`
}

export const pct = (n: number | null) => (n === null ? '—' : `${formatQty(n)}%`)
export const wastePercent = (p: StockCheckPeriod) =>
  p.consumed_kg > 0 ? (p.waste_kg / p.consumed_kg) * 100 : null

/** Hands a generated PDF to the share sheet, or downloads it where sharing files isn't supported. */
export function useSharePdf() {
  const { showToast } = useToast()
  const [sharing, setSharing] = useState(false)

  async function share(pdf: { file: File; url: string; filename: string }, title: string) {
    setSharing(true)
    try {
      const { file, url, filename } = pdf
      if (typeof navigator !== 'undefined' && 'share' in navigator && 'canShare' in navigator) {
        try {
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({ title, files: [file] })
            return
          }
        } catch (err: any) {
          if (err?.name === 'AbortError') return
        }
      }
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      showToast(`Downloaded ${filename}`)
    } catch {
      showToast('Could not generate the report', 'error')
    } finally {
      setSharing(false)
    }
  }

  return { share, sharing }
}
