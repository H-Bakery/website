/**
 * Sidebar navigation model for the management app.
 * Kept outside layout.tsx so it can be imported by tests and other pages
 * (Next.js restricts the exports of layout/page files).
 */

import { isPilotMode, isPilotPathAllowed } from '../../lib/pilotMode'

/** Public URL of the customer shop (linked from the sidebar). */
const SHOP_URL = process.env.NEXT_PUBLIC_SHOP_URL || 'http://localhost:4200'

export const NAV_GROUPS = [
  { id: 'start', heading: null },
  { id: 'backen', heading: 'Backen' },
  { id: 'laden', heading: 'Laden' },
  { id: 'auswertung', heading: 'Auswertung' },
  { id: 'buero', heading: 'Büro' },
  { id: 'sortiment', heading: 'Sortiment' },
  { id: 'konto', heading: null },
] as const

type NavGroup = (typeof NAV_GROUPS)[number]['id']

export interface NavItem {
  group: NavGroup
  label: string
  href?: string
  icon?: string
  description?: string
  external?: boolean
  submenu?: NavItem[]
  /**
   * Für Rollen, die `path` nicht öffnen dürfen, steht `description` statt der
   * normalen Beschreibung da (der Fahrer liest Vorbestellungen nur - kein
   * „Erfassen“ im Menü, wenn „Neue Vorbestellung“ für ihn gesperrt ist).
   */
  readOnly?: { path: string; description: string }
}

/**
 * Whether `href` should be highlighted for the current `pathname`.
 * The dashboard (`/admin`) only matches exactly, every other item also matches
 * nested routes (e.g. `/admin/products/new` highlights "Produkte").
 */
export function isNavItemActive(
  pathname: string,
  href?: string,
  siblings: readonly (string | undefined)[] = []
): boolean {
  if (!href) return false
  if (href === '/admin') return pathname === '/admin'
  const matches = (candidate: string) =>
    pathname === candidate || pathname.startsWith(`${candidate}/`)
  if (!matches(href)) return false
  // Ein genauerer Eintrag gewinnt: auf /admin/preorders/abholliste ist
  // „Abholliste“ markiert, nicht zusätzlich „Vorbestellungen“.
  return !siblings.some(
    (other) =>
      !!other &&
      other !== href &&
      other.length > href.length &&
      other.startsWith(`${href}/`) &&
      matches(other)
  )
}

/** Alle `href` einer Navigation (inkl. Untermenüs) - für `isNavItemActive`. */
export function navHrefs(items: readonly NavItem[]): string[] {
  return items.flatMap((item) => [
    ...(item.href ? [item.href] : []),
    ...navHrefs(item.submenu ?? []),
  ])
}

export const MANAGEMENT_NAVIGATION: NavItem[] = [
  {
    group: 'start',
    label: 'Dashboard',
    href: '/admin',
    icon: 'dashboard',
    description: 'Übersicht',
  },
  {
    group: 'backen',
    label: 'Backzettel',
    href: '/admin/backzettel',
    icon: 'baking',
    description: 'Tagesplan der Backstube',
  },
  {
    group: 'backen',
    label: 'Backstube',
    href: '/backstube',
    icon: 'production',
    description: 'Tablet-Ansicht der Backstube',
  },
  {
    group: 'backen',
    // Rezepte aus hq (Owner-Wunsch 2026-11-11): direkt unter den
    // Backstube-Bildschirmen. Lesen: Inhaber, Backstubenleitung, Backstube;
    // anlegen und ändern: Inhaber und Backstubenleitung (ROLE_ACCESS).
    label: 'Rezepte',
    href: '/admin/rezepte',
    icon: 'recipes',
    description: 'Nachschlagen, anlegen, ändern',
    readOnly: {
      path: '/admin/rezepte/neu',
      description: 'Nachschlagen und drucken',
    },
  },
  {
    group: 'laden',
    label: 'Vorbestellungen',
    href: '/admin/preorders',
    icon: 'orders',
    // kurz genug für die 280-px-Seitenleiste (sonst „Tagesübersi…“)
    description: 'Erfassen, Liste, Übersicht',
    readOnly: {
      path: '/admin/preorders/neu',
      description: 'Liste und Tagesübersicht',
    },
  },
  {
    group: 'laden',
    label: 'Abholliste',
    href: '/admin/preorders/abholliste',
    icon: 'pickup',
    description: 'Übergabe abhaken, drucken',
  },
  {
    group: 'laden',
    label: 'Sammelstelle Mörsbach',
    href: '/admin/delivery/preorders',
    // Eigenes Symbol (Ort) - der Warenkorb gehört „Vorbestellungen“. Der
    // Schlüssel muss in `iconMap` (layout.tsx) stehen, sonst fehlt das Symbol.
    icon: 'pickuppoint',
    description: 'Vorbestellungen Kindergarten',
  },
  {
    group: 'laden',
    label: 'Verkaufspartner',
    href: '/admin/partners',
    icon: 'partners',
    description: 'Backschrank & Lieferpartner',
  },
  {
    group: 'laden',
    // M4: Zählung bei Ladenschluss (Verkauf, Laden-Tablet). Im Pilot
    // freigegeben (Entscheidung 2026-11-08).
    label: 'Rest am Abend',
    href: '/admin/rest',
    icon: 'unsold',
    // kurz genug für die 280-px-Seitenleiste (sonst „…“)
    description: 'Zählen bei Ladenschluss',
  },
  {
    group: 'auswertung',
    label: 'Kassenberichte',
    href: '/admin/reports',
    icon: 'reports',
    description: 'Tagesabschlüsse der Kasse',
  },
  {
    group: 'auswertung',
    label: 'Analysen',
    href: '/admin/analytics',
    icon: 'analytics',
    description: 'Umsatz & Produkte',
  },
  {
    group: 'auswertung',
    // Abgleich Produktion ↔ Kasse: nur Inhaber (ROLE_ACCESS; API:
    // GET /api/abgleich `inhaber`).
    label: 'Abgleich',
    href: '/admin/abgleich',
    icon: 'abgleich',
    description: 'Produktion ↔ Kasse',
  },
  {
    group: 'auswertung',
    // M4: nur Inhaber (ROLE_ACCESS; API: GET /api/rest/summary).
    label: 'Rest-Auswertung',
    href: '/admin/rest/auswertung',
    icon: 'restsummary',
    description: 'Gebacken, verkauft, übrig',
  },
  {
    group: 'buero',
    label: 'Finanzen',
    href: '/admin/finance',
    icon: 'finance',
    description: 'Einnahmen und Ausgaben',
  },
  {
    group: 'buero',
    label: 'Belege',
    href: '/admin/finance/belege',
    icon: 'receipts',
    description: 'Belege erfassen und mit Buchungen abgleichen',
  },
  {
    group: 'buero',
    label: 'Monatsanalyse',
    href: '/admin/finance/monat',
    icon: 'monthreport',
    description: 'Auffälligkeiten im Monat',
  },
  {
    group: 'buero',
    label: 'Jahresabschluss',
    href: '/admin/finance/jahr',
    icon: 'yearreport',
    description: 'Einnahmen und Ausgaben im Jahr',
  },
  {
    group: 'buero',
    label: 'Tagesziel',
    href: '/admin/finance/tagesziel',
    icon: 'target',
    description: 'Break-even-Ampel',
  },
  {
    group: 'buero',
    // Ausgangsrechnungen (ZUGFeRD/Factur-X) - nur Inhaber (ROLE_ACCESS; API:
    // /api/invoices `inhaber`). Im Pilot sichtbar (PILOT_ALLOWED_ROUTES).
    label: 'Rechnungen',
    href: '/admin/rechnungen',
    icon: 'invoices',
    description: 'Ausstellen, PDF mit ZUGFeRD',
  },
  {
    group: 'buero',
    // TASK-042: Schichten (Verkauf), Abwesenheiten und Urlaubskonten - nur
    // Inhaber mit persönlicher Sitzung (PERSONAL_ONLY_ROUTES). Im Pilot für
    // den Inhaber freigegeben (Entscheidung 2026-11-08, PILOT_ALLOWED_ROUTES).
    label: 'Dienstplan',
    href: '/admin/dienstplan',
    icon: 'dienstplan',
    description: 'Schichten, Urlaub & Mitarbeiter',
  },
  {
    group: 'sortiment',
    label: 'Produkte',
    href: '/admin/products',
    icon: 'products',
    description: 'Produktverwaltung',
    readOnly: {
      path: '/admin/products/new',
      description: 'Sortiment nachschlagen',
    },
  },
  {
    group: 'sortiment',
    label: 'Social Media',
    href: '/admin/social-media',
    icon: 'socialmedia',
    description: 'Beiträge gestalten',
  },
  {
    group: 'konto',
    // F1: Konten, Rollen, Passwörter, PINs und Stationen - nur Inhaber
    // (ROLE_ACCESS in src/lib/roles.ts, API: /api/users nur `inhaber`).
    label: 'Benutzer',
    href: '/admin/users',
    icon: 'users',
    description: 'Konten, Rollen & PINs',
  },
  {
    group: 'konto',
    label: 'Einstellungen',
    href: '/admin/settings',
    icon: 'settings',
    description: 'Darstellung, Passwort & PIN',
  },
  {
    group: 'konto',
    label: 'Hilfe',
    href: '/admin/hilfe',
    icon: 'help',
    description: 'Kurzanleitung & Papierbetrieb',
  },
  {
    group: 'konto',
    label: 'Shop',
    href: SHOP_URL,
    icon: 'shop',
    description: 'Zum Online-Shop',
    external: true,
  },
]

/** Entfernt alles, was im Pilotbetrieb gesperrt ist (auch externe Links). */
export function filterNavigationForPilot(items: NavItem[]): NavItem[] {
  return items.flatMap((item): NavItem[] => {
    if (item.submenu) {
      const submenu = filterNavigationForPilot(item.submenu)
      return submenu.length > 0 ? [{ ...item, submenu }] : []
    }
    // Der Shop läuft nicht auf der Bäckerei-Box.
    if (item.external || !item.href) return []
    return isPilotPathAllowed(item.href, true) ? [item] : []
  })
}

export function getNavigation(pilot: boolean = isPilotMode()): NavItem[] {
  return pilot
    ? filterNavigationForPilot(MANAGEMENT_NAVIGATION)
    : MANAGEMENT_NAVIGATION
}
