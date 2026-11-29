import type { SectionTab } from '../../components/layout'

export const FINANCE_TABS = [
  { label: 'Übersicht', href: '/admin/finance', match: 'exact' },
  { label: 'Buchungen', href: '/admin/finance/buchungen' },
  { label: 'Belege', href: '/admin/finance/belege' },
  { label: 'Monat', href: '/admin/finance/monat' },
  { label: 'Jahr', href: '/admin/finance/jahr' },
  { label: 'Tagesziel', href: '/admin/finance/tagesziel' },
] satisfies readonly SectionTab[]
