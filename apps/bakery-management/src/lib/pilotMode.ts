/**
 * Pilotbetrieb (roadmap §2 D7, §3 „Management app, route by route“, Task F2).
 *
 * Mit `NEXT_PUBLIC_PILOT_MODE=1` zeigt die Management-App nur die Seiten, die
 * in `PILOT_ALLOWED_ROUTES` für den Pilotbetrieb freigegeben sind.
 *
 * Es gibt genau EINE Liste erlaubter Routen: `PILOT_ALLOWED_ROUTES`. Navigation,
 * Seiten-Sperre (admin/layout.tsx) und Heute-Karten fragen alle
 * `isPilotPathAllowed()` - wer eine Seite freigibt, ändert nur diese Liste.
 *
 * Achtung: `NEXT_PUBLIC_*` wird von Next.js beim **Build** in den Code
 * eingesetzt. Auf der Box muss die Variable also beim `next build` gesetzt sein,
 * nicht erst beim `next start`.
 */

/**
 * Ob der Pilotbetrieb aktiv ist. Standard: aus (Entwicklung).
 *
 * `process.env.NEXT_PUBLIC_PILOT_MODE` steht bewusst wörtlich im
 * Default-Parameter: nur so ersetzt Next.js den Ausdruck im Browser-Bundle.
 * Wird bei jedem Aufruf gelesen, damit Tests die Variable umschalten können.
 */
export function isPilotMode(
  value: string | undefined = process.env.NEXT_PUBLIC_PILOT_MODE
): boolean {
  if (!value) return false
  return ['1', 'true', 'on', 'yes', 'ja'].includes(value.trim().toLowerCase())
}

/**
 * Im Pilotbetrieb erlaubte Routen. `/admin` (Heute) gilt nur exakt, jede
 * andere Route schließt ihre Unterseiten ein (`/admin/finance` deckt
 * `/admin/finance/tagesziel`, `/admin/products` deckt `/admin/products/new`).
 *
 * „Keep“-Spalte aus roadmap §3, Anmeldung und die für den Pilotbetrieb
 * freigegebenen Fachseiten.
 */
export const PILOT_ALLOWED_ROUTES: readonly string[] = [
  '/admin', // Heute
  '/admin/login',
  '/admin/products', // inkl. Produktinfo und Infoblatt
  '/admin/delivery/preorders', // Sammelstelle Mörsbach - nicht /admin/delivery
  '/admin/partners', // Backschrank CAP-Markt
  '/admin/reports',
  '/admin/analytics',
  '/admin/kennzahlen',
  '/admin/kassenpflege', // TASK-098, nur Inhaber (persönliche Sitzung)
  '/admin/finance', // inkl. /admin/finance/tagesziel
  '/admin/social-media', // nur Inhaber
  '/admin/beitraege', // TASK-101: Beiträge (Inhaber, Verkauf, Backstube)
  '/admin/settings', // Design / Dunkelmodus
  '/admin/hilfe', // P6: Kurzanleitungen, Papierbetrieb (alle Rollen)
  '/admin/users', // Benutzer & Stationen (F1, nur Inhaber)
  // Dienstplan, Mitarbeiter, Urlaub (TASK-042): im Pilot für den Inhaber
  // freigegeben (Entscheidung 2026-11-08). Nur Inhaber mit persönlicher
  // Sitzung - das regeln ROLE_ACCESS und PERSONAL_ONLY_ROUTES (roles.ts).
  '/admin/dienstplan',
  // Rest am Abend: im Pilot freigegeben (Entscheidung 2026-11-08). Zählen
  // dürfen Verkauf und Inhaber, die Auswertung (/admin/rest/auswertung)
  // bleibt Inhaber - das regelt ROLE_ACCESS (roles.ts).
  '/admin/rest',
  // Abgleich Produktion ↔ Kasse: nur Inhaber (ROLE_ACCESS in roles.ts,
  // API: GET /api/abgleich `inhaber`) - ein Kontrollwerkzeug, Hinweise statt
  // Beweise.
  '/admin/abgleich',
  // Kundenkarte der Kunden-App (TASK-105): Theke für Verkauf und Inhaber,
  // Einstellungen nur Inhaber (ROLE_ACCESS in roles.ts).
  '/admin/kundenkarte',
  // Rezepte aus hq (Owner-Wunsch 2026-11-11, aus M5 vorgezogen): lesen
  // Inhaber, Backstubenleitung und Backstube, anlegen/ändern nur Inhaber und
  // Backstubenleitung - das regelt ROLE_ACCESS (roles.ts).
  '/admin/rezepte',
  // Ausgangsrechnungen mit ZUGFeRD-PDF: im Pilot für den Inhaber sichtbar
  // (nur er darf sie - ROLE_ACCESS in roles.ts, API: /api/invoices `inhaber`).
  '/admin/rechnungen',
  // Partnerportal (TASK-106): nur Inhaber mit persönlicher Anmeldung (roles.ts).
  '/admin/geschaeftskunden',
  // Vorbestellungen und Backzettel (M1/M2):
  '/admin/preorders',
  '/admin/preorders/abholliste', // P2 (liegt unter /admin/preorders)
  '/admin/backzettel',
  '/backstube',
]

/**
 * Seiten, die es gibt, die der Pilotbetrieb aber sperrt (B12). Nur diese
 * schreibt der Proxy auf „Im Pilotbetrieb nicht verfügbar“ um; jede andere
 * gesperrte `/admin`-Adresse hat keine Seite mehr (die Demo-Seiten sind seit
 * B12 gelöscht) und bekommt die deutsche 404 statt eines Pilot-Hinweises.
 * `pilotMode.spec.ts` prüft, dass jede `page.tsx` unter `app/admin` entweder
 * in `PILOT_ALLOWED_ROUTES` oder hier steht.
 */
export const PILOT_HIDDEN_ROUTES: readonly string[] = [
  '/admin/sitzung-pruefen', // Ziel des Proxys, nicht zum direkten Aufruf
]

/** Ob `pathname` eine vorhandene, im Pilotbetrieb gesperrte Seite ist. */
export function isPilotHiddenPath(pathname: string): boolean {
  return matchesRoute(pathname, PILOT_HIDDEN_ROUTES)
}

/** `pathname` ohne Query, Hash und abschließenden Schrägstrich. */
function normalizePath(pathname: string): string {
  const path = pathname.split(/[?#]/)[0] || '/'
  return path.length > 1 ? path.replace(/\/+$/, '') : path
}

/** Ob `pathname` unter einer der `routes` liegt (Heute nur exakt). */
export function matchesRoute(
  pathname: string,
  routes: readonly string[] = PILOT_ALLOWED_ROUTES
): boolean {
  const path = normalizePath(pathname)
  return routes.some((route) =>
    route === '/admin'
      ? path === '/admin'
      : path === route || path.startsWith(`${route}/`)
  )
}

/**
 * Ob `pathname` im aktuellen Modus erreichbar ist.
 *
 * Ohne Pilotbetrieb ist alles erlaubt. Im Pilotbetrieb wird nur der
 * `/admin`-Bereich geprüft - außerhalb liegen nur Weiterleitungen (`/`,
 * `/reports`, `/analytics`) und `/backstube`, die alle auf Erlaubtes zeigen.
 */
export function isPilotPathAllowed(
  pathname: string,
  pilot: boolean = isPilotMode()
): boolean {
  if (!pilot) return true
  const path = normalizePath(pathname)
  if (path !== '/admin' && !path.startsWith('/admin/')) return true
  return matchesRoute(path)
}
