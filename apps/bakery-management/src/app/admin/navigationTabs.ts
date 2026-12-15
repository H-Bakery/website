import type { SectionTab } from '../../components/layout'

export const BACKZETTEL_TABS = [
  { label: 'Tage', href: '/admin/backzettel' },
  { label: 'Grundmengen', href: '/admin/backzettel/grundmengen' },
] satisfies readonly SectionTab[]

export const FINANCE_TABS = [
  { label: 'Übersicht', href: '/admin/finance', match: 'exact' },
  { label: 'Buchungen', href: '/admin/finance/buchungen' },
  { label: 'Konten', href: '/admin/finance/konten' },
  { label: 'Belege', href: '/admin/finance/belege' },
  { label: 'Monat', href: '/admin/finance/monat' },
  { label: 'Jahr', href: '/admin/finance/jahr' },
  { label: 'Kennzahlen', href: '/admin/finance/kennzahlen' },
  { label: 'Tagesziel', href: '/admin/finance/tagesziel' },
] satisfies readonly SectionTab[]

export const KASSE_TABS = [
  { label: 'Tage', href: '/admin/reports' },
  { label: 'Übersicht', href: '/admin/analytics', match: 'exact' },
  { label: 'Umsatz', href: '/admin/analytics/revenue' },
  { label: 'Produkte', href: '/admin/analytics/products' },
] satisfies readonly SectionTab[]

export const ABGLEICH_TABS = [
  { label: 'Abgleich', href: '/admin/abgleich' },
  { label: 'Rest-Auswertung', href: '/admin/rest/auswertung' },
] satisfies readonly SectionTab[]

export const PREORDER_TABS = [
  { label: 'Liste', href: '/admin/preorders' },
  { label: 'Tagesübersicht', href: '/admin/preorders/tag', match: 'exact' },
  { label: 'WhatsApp-Eingang', href: '/admin/preorders/eingang' },
  { label: 'Sammelstelle Mörsbach', href: '/admin/delivery/preorders' },
] satisfies readonly SectionTab[]

export const DIENSTPLAN_TABS = [
  { label: 'Plan', href: '/admin/dienstplan', match: 'exact' },
  { label: 'Stunden & Lohn', href: '/admin/dienstplan/stunden' },
  { label: 'Mitarbeiter', href: '/admin/dienstplan/mitarbeiter' },
] as const satisfies readonly SectionTab[]

/** Rechnungen und das Partnerportal (TASK-106): beides Büro, nur Inhaber. */
export const RECHNUNGEN_TABS = [
  { label: 'Rechnungen', href: '/admin/rechnungen' },
  { label: 'Partnerportal', href: '/admin/geschaeftskunden' },
] satisfies readonly SectionTab[]
