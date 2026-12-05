import { Home, History, Settings, Wallet, Receipt, ClipboardList, type LucideIcon } from 'lucide-react'
import { ACTION_STYLES } from './actionColors'

export type NavItem = {
  path: string
  label: string
  icon: LucideIcon
  /** Solid badge color behind the icon — same color everywhere this concept appears. */
  badgeClass: string
}

// Ordered by how much each screen is actually used (live data, Dec 2026):
// sales ~1,400 lines, payments ~340 (customer + supplier), production ~620,
// purchases ~90, stock counts 8, expenses 3. Primary = the bottom bar on
// phones; the rest sit under "More", most used first. Purchase also has its
// own button on Home, so it stays one tap away.
export const PRIMARY_NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Home', icon: Home, badgeClass: 'bg-brand-red' },
  {
    path: '/sales/add',
    label: 'Sale',
    icon: ACTION_STYLES.sale.icon,
    badgeClass: ACTION_STYLES.sale.solid,
  },
  {
    path: '/production/add',
    label: 'Production',
    icon: ACTION_STYLES.production.icon,
    badgeClass: ACTION_STYLES.production.solid,
  },
  { path: '/ledger', label: 'Ledger', icon: Wallet, badgeClass: 'bg-red-500' },
]

export const SECONDARY_NAV_ITEMS: NavItem[] = [
  {
    path: '/purchases/add',
    label: 'Purchase',
    icon: ACTION_STYLES.purchase.icon,
    badgeClass: ACTION_STYLES.purchase.solid,
  },
  { path: '/records', label: 'Records', icon: History, badgeClass: 'bg-slate-500' },
  { path: '/reports', label: 'Reports', icon: ACTION_STYLES.stock.icon, badgeClass: ACTION_STYLES.stock.solid },
  { path: '/stock-check', label: 'Stock Check', icon: ClipboardList, badgeClass: 'bg-purple-600' },
  { path: '/expenses', label: 'Expenses', icon: Receipt, badgeClass: 'bg-rose-500' },
  { path: '/settings', label: 'Settings', icon: Settings, badgeClass: 'bg-slate-500' },
]

export const NAV_ITEMS: NavItem[] = [...PRIMARY_NAV_ITEMS, ...SECONDARY_NAV_ITEMS]
