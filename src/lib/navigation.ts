import { Home, History, Settings, Wallet, Receipt, ClipboardList, HandCoins, type LucideIcon } from 'lucide-react'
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
// phones (the four entry screens + Ledger); the rest sit under "More", most
// used first.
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
    label: 'Produce',
    icon: ACTION_STYLES.production.icon,
    badgeClass: ACTION_STYLES.production.solid,
  },
  {
    path: '/purchases/add',
    label: 'Purchase',
    icon: ACTION_STYLES.purchase.icon,
    badgeClass: ACTION_STYLES.purchase.solid,
  },
  { path: '/ledger', label: 'Ledger', icon: Wallet, badgeClass: 'bg-red-500' },
]

// Under More: Records first, then Salary and Stock Check (entered every
// week), then the rest. Each has its own colour so they're told apart at a
// glance — Stock Check keeps the purple its screen already uses.
export const SECONDARY_NAV_ITEMS: NavItem[] = [
  { path: '/records', label: 'Records', icon: History, badgeClass: 'bg-indigo-600' },
  { path: '/salary', label: 'Salary', icon: HandCoins, badgeClass: 'bg-amber-500' },
  { path: '/stock-check', label: 'Stock Check', icon: ClipboardList, badgeClass: 'bg-purple-600' },
  { path: '/reports', label: 'Reports', icon: ACTION_STYLES.stock.icon, badgeClass: 'bg-teal-600' },
  { path: '/expenses', label: 'Expenses', icon: Receipt, badgeClass: 'bg-rose-500' },
  { path: '/settings', label: 'Settings', icon: Settings, badgeClass: 'bg-slate-500' },
]

export const NAV_ITEMS: NavItem[] = [...PRIMARY_NAV_ITEMS, ...SECONDARY_NAV_ITEMS]
