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
  href: string
  /** Weitere Pfade, auf denen dieser Menüeintrag markiert wird. */
  activePaths?: readonly string[]
  icon: string
  description: string
  external?: boolean
  /**
   * Für Rollen, die `path` nicht öffnen dürfen, steht `description` statt der
   * normalen Beschreibung da (der Fahrer liest Vorbestellungen nur - kein
   * „Erfassen“ im Menü, wenn „Neue Vorbestellung“ für ihn gesperrt ist).
   */
  readOnly?: { path: string; description: string }
}

/**
 * Markiert den Eintrag mit dem genauesten passenden Pfad. So gehört
 * /admin/rest/auswertung zu „Rest & Abgleich“, obwohl /admin/rest auch passt.
 */
export function getActiveNavHref(
  pathname: string,
  navigation: readonly NavItem[]
): string | undefined {
  let activeHref: string | undefined
  let bestMatchLength = 0
  for (const item of navigation) {
    if (item.external) continue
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
  return activeHref
}

export const MANAGEMENT_NAVIGATION: NavItem[] = [
  {
    group: 'start',
    label: 'Heute',
    href: '/admin',
    icon: 'today',
    description: 'Aufgaben des Tages',
  },
  {
    // TASK-105: Kunden-App - Stempel und Gutscheine an der Theke (Verkauf,
    // Inhaber); die Einstellungen öffnet der Inhaber von dort. Oben neben
    // „Heute“: an der Theke geht es schnell, und „Laden“ hat schon vier.
    group: 'start',
    label: 'Kundenkarte',
    href: '/admin/kundenkarte',
    icon: 'kundenkarte',
    description: 'Scannen, Stempel, Gutscheine',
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
    label: 'Backstube-Tablet',
    href: '/backstube',
    icon: 'production',
    description: 'Backzettel zum Abhaken',
  },
  {
    group: 'backen',
    // Rezepte aus hq (Owner-Wunsch 2026-11-11): direkt unter den
    // Backstube-Bildschirmen. Lesen: Inhaber, Backstubenleitung, Backstube;
    // anlegen und ändern: Inhaber und Backstubenleitung (ROLE_ACCESS).
    label: 'Rezepte',
    href: '/admin/rezepte',
    icon: 'recipes',
    description: 'Nachschlagen und ändern',
    readOnly: {
      path: '/admin/rezepte/neu',
      description: 'Nachschlagen und drucken',
    },
  },
  {
    group: 'backen',
    // TASK-101: Entwürfe des Marketing-Assistenten freigeben, Fotos/Videos
    // hochladen, Ausverkauf melden (Inhaber, Verkauf, Backstube).
    label: 'Beiträge',
    href: '/admin/beitraege',
    icon: 'beitraege',
    description: 'Freigeben und hochladen',
  },
  {
    group: 'laden',
    label: 'Vorbestellungen',
    href: '/admin/preorders',
    activePaths: ['/admin/delivery/preorders'],
    icon: 'orders',
    // kurz genug für die 280-px-Seitenleiste (sonst „Tagesübersi…“)
    description: 'Erfassen und nachsehen',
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
    description: 'Übergabe und Druck',
  },
  {
    group: 'laden',
    label: 'Backschrank',
    href: '/admin/partners',
    icon: 'partners',
    description: 'Besuche und Bestückung',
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
    label: 'Kasse',
    href: '/admin/reports',
    activePaths: ['/admin/analytics'],
    icon: 'reports',
    description: 'Abschlüsse und Analysen',
  },
  {
    group: 'auswertung',
    // Abgleich Produktion ↔ Kasse: nur Inhaber (ROLE_ACCESS; API:
    // GET /api/abgleich `inhaber`).
    label: 'Rest & Abgleich',
    href: '/admin/abgleich',
    activePaths: ['/admin/rest/auswertung'],
    icon: 'abgleich',
    description: 'Rest und Differenzen',
  },
  {
    group: 'auswertung',
    label: 'Kennzahlen',
    href: '/admin/kennzahlen',
    icon: 'kennzahlen',
    description: 'Trends und Experimente',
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
    description: 'Erstellen und drucken',
  },
  {
    group: 'buero',
    // TASK-042: Schichten (Verkauf), Abwesenheiten und Urlaubskonten - nur
    // Inhaber mit persönlicher Sitzung (PERSONAL_ONLY_ROUTES). Im Pilot für
    // den Inhaber freigegeben (Entscheidung 2026-11-08, PILOT_ALLOWED_ROUTES).
    label: 'Dienstplan',
    href: '/admin/dienstplan',
    icon: 'dienstplan',
    description: 'Schichten und Urlaub',
  },
  {
    group: 'sortiment',
    label: 'Produkte',
    href: '/admin/products',
    icon: 'products',
    description: 'Sortiment und Preise',
    readOnly: {
      path: '/admin/products/new',
      description: 'Sortiment nachschlagen',
    },
  },
  {
    group: 'sortiment',
    // TASK-098: was in der Kasse zu ändern ist - nur Inhaber mit persönlicher
    // Sitzung (PERSONAL_ONLY_ROUTES; API: /api/kassenpflege `inhaber`).
    label: 'Preise an der Kasse',
    href: '/admin/kassenpflege',
    icon: 'kassenpflege',
    description: 'Preise und Tasten angleichen',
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
    label: 'Benutzer & Stationen',
    href: '/admin/users',
    icon: 'users',
    description: 'Konten, Rollen, Stationen',
  },
  {
    group: 'konto',
    label: 'Einstellungen',
    href: '/admin/settings',
    icon: 'settings',
    description: 'Darstellung, eigene PIN',
  },
  {
    group: 'konto',
    label: 'Hilfe',
    href: '/admin/hilfe',
    icon: 'help',
    description: 'Anleitungen und Vordrucke',
  },
  {
    group: 'konto',
    label: 'Onlineladen',
    href: SHOP_URL,
    icon: 'shop',
    description: 'Sortiment für Kunden',
    external: true,
  },
]

export function getNavigation(pilot: boolean = isPilotMode()): NavItem[] {
  // Der Onlineladen läuft außerhalb des Pilotbetriebs.
  return pilot
    ? MANAGEMENT_NAVIGATION.filter(
        ({ href, external }) => !external && isPilotPathAllowed(href, pilot)
      )
    : MANAGEMENT_NAVIGATION
}
