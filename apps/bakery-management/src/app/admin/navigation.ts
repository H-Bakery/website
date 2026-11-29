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
  /** Weitere Pfade, auf denen dieser Menüeintrag markiert wird. */
  activePaths?: readonly string[]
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
 * Markiert den Eintrag mit dem genauesten passenden Pfad. So gehört
 * /admin/rest/auswertung zu „Abgleich“, obwohl /admin/rest auch passt.
 */
export function isNavItemActive(
  pathname: string,
  href?: string,
  navigation: readonly NavItem[] = MANAGEMENT_NAVIGATION
): boolean {
  if (!href) return false
  let activeHref: string | undefined
  let bestMatchLength = 0
  for (const item of navItems(navigation)) {
    if (!item.href || item.external) continue
    for (const path of [item.href, ...(item.activePaths ?? [])]) {
      if (
        path.length > bestMatchLength &&
        (pathname === path ||
          (path !== '/admin' && pathname.startsWith(`${path}/`)))
      ) {
        activeHref = item.href
        bestMatchLength = path.length
      }
    }
  }
  return activeHref === href
}

function navItems(items: readonly NavItem[]): NavItem[] {
  return items.flatMap((item) => [item, ...navItems(item.submenu ?? [])])
}

/** Alle Linkziele einer Navigation (inkl. Untermenüs). */
export function navHrefs(items: readonly NavItem[]): string[] {
  return navItems(items).flatMap(({ href }) => (href ? [href] : []))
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
    activePaths: ['/admin/analytics'],
    icon: 'reports',
    description: 'Tagesabschlüsse & Analysen',
  },
  {
    group: 'auswertung',
    // Abgleich Produktion ↔ Kasse: nur Inhaber (ROLE_ACCESS; API:
    // GET /api/abgleich `inhaber`).
    label: 'Abgleich',
    href: '/admin/abgleich',
    activePaths: ['/admin/rest/auswertung'],
    icon: 'abgleich',
    description: 'Produktion ↔ Kasse',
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
