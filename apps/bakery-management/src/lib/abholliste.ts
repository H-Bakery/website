/**
 * Abholliste (P2, roadmap §6 M1): Gruppierung, Suche, erlaubte Aktionen und
 * Vorgaben für Tag und Abholort. Reine Funktionen ohne API-Aufrufe - die
 * Seite (`admin/preorders/abholliste`) zeigt an, was `/api/preorders/day`
 * liefert; Status und Summen rechnet der Server.
 */

import {
  JS_WEEKDAY_LABELS,
  LADEN_PICKUP,
  canWritePreorders,
  formatShortDate,
  isBusinessDate,
  owesRefund,
  isProductionDay,
  jsWeekdayOf,
  shiftDate,
  type PickupPoint,
  type Preorder,
  type PreorderQuery,
  type PreorderStatusChange,
} from './preordersTypes'

// Wie ein Code entsteht (`LA-…` Laden, `MO-…` aus der Kennung der
// Sammelstelle), steht einmal im API-Projekt; hier wird es nur gelesen, um
// einen abgetippten Code seiner Abholliste zuzuordnen. Der Querverweis ist
// für Nx und die Modulgrenzen-Regel ausgeblendet (wie in `lib/invoicesApi.ts`).
interface PreorderCodeCore {
  LADEN_CODE_PREFIX: string
  codePrefixFor: (pickupPointId: string | null) => string
}
// nx-ignore-next-line
const codeCore: PreorderCodeCore = require('../../../bakery-api/src/services/delivery-preorders.core') // eslint-disable-line @typescript-eslint/no-var-requires, @nx/enforce-module-boundaries

export const ABHOLLISTE_PATH = '/admin/preorders/abholliste'

/** Gruppierung der Liste: nach Abholzeit oder nach Name (Anfangsbuchstabe). */
export type AbholSort = 'zeit' | 'name'

export interface AbholGroup {
  key: string
  label: string
  preorders: Preorder[]
}

/** Schlüssel der Gruppe „storniert“ - steht immer am Ende, ohne Aktionen. */
export const CANCELLED_GROUP = 'storniert'

const NO_TIME = 'ohne-uhrzeit'

/**
 * Anrede vorn weg: „Frau Müller“, „Familie Schmidt“, „Hr. Dr. Weber“ stehen
 * unter M, S, W - sonst landete in „Nach Name“ alles unter F und H
 * (UI-Runde 1). Bleibt nichts übrig, zählt der ganze Name.
 */
const SALUTATION =
  /^(?:(?:frau|herrn?|familie|fam\.?|fr\.|hr\.|dr\.|prof\.)\s+)+/i

export function nameSortKey(name: string | null): string {
  const trimmed = (name ?? '').trim()
  return trimmed.replace(SALUTATION, '') || trimmed
}

function byName(a: Preorder, b: Preorder): number {
  return (
    nameSortKey(a.customerName).localeCompare(
      nameSortKey(b.customerName),
      'de',
      { sensitivity: 'base' }
    ) || a.code.localeCompare(b.code)
  )
}

function initialOf(name: string | null): string {
  const letter = nameSortKey(name)
    .charAt(0)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
  return /[A-Z]/.test(letter) ? letter : '#'
}

/**
 * Gruppen für Bildschirm und Druck. Stornierte stehen gesammelt am Ende
 * (nie in einer Zeitgruppe - sie werden nicht übergeben). Innerhalb einer
 * Gruppe nach Name, dann Code.
 *
 * - `zeit`: je Abholzeit (`08:30 Uhr`), Bestellungen ohne Uhrzeit danach;
 *   an einer Sammelstelle gibt es keine Uhrzeit, dort heißt die Gruppe nach
 *   dem Übergabefenster.
 * - `name`: je Anfangsbuchstabe (ohne Anrede, `nameSortKey`).
 */
export function groupPreorders(
  preorders: readonly Preorder[],
  sort: AbholSort,
  options: { window?: string | null } = {}
): AbholGroup[] {
  const active = preorders.filter((p) => p.status !== 'storniert')
  const cancelled = preorders.filter((p) => p.status === 'storniert')
  const groups = new Map<string, AbholGroup>()
  for (const p of active) {
    let key: string
    let label: string
    if (sort === 'name') {
      key = initialOf(p.customerName)
      label = key
    } else if (p.pickupTime) {
      key = p.pickupTime
      label = `${p.pickupTime} Uhr`
    } else {
      key = NO_TIME
      label = options.window ? `Übergabe ${options.window} Uhr` : 'Ohne Uhrzeit'
    }
    const group = groups.get(key) ?? { key, label, preorders: [] }
    group.preorders.push(p)
    groups.set(key, group)
  }
  const ordered = Array.from(groups.values()).sort((a, b) => {
    if (a.key === NO_TIME) return 1
    if (b.key === NO_TIME) return -1
    if (a.key === '#') return 1
    if (b.key === '#') return -1
    return a.key.localeCompare(b.key, 'de')
  })
  for (const group of ordered) group.preorders.sort(byName)
  if (cancelled.length > 0) {
    ordered.push({
      key: CANCELLED_GROUP,
      label: 'Storniert',
      preorders: [...cancelled].sort(byName),
    })
  }
  return ordered
}

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .trim()
}

/**
 * Suche nach Name oder Code. Eine kurze Zahl (`3`, `03`) heißt die laufende
 * Nummer am Ende des Codes (`LA-2026-11-17-03`) - das ruft man an der Theke
 * zu; ab drei Ziffern zählt auch die Telefonnummer.
 */
export function matchesSearch(preorder: Preorder, query: string): boolean {
  const q = normalize(query)
  if (!q) return true
  if (/^\d{1,2}$/.test(q)) {
    // Nur die laufende Nummer - sonst passte „4“ auf jedes Datum mit 4.
    const number = preorder.code.match(/-(\d+)$/)
    return Boolean(number && Number(number[1]) === Number(q))
  }
  if (normalize(preorder.customerName ?? '').includes(q)) return true
  if (normalize(preorder.code).includes(q)) return true
  // Ein ganzer Code ohne führende Null (`la-2026-11-17-3`): „Zur Abholliste
  // dieses Tages“ nimmt ihn so mit - dort muss er die Bestellung finden.
  const typed = parsePreorderCode(query)
  if (typed) {
    const own = parsePreorderCode(preorder.code)
    if (
      own &&
      own.prefix === typed.prefix &&
      own.date === typed.date &&
      own.number === typed.number
    ) {
      return true
    }
  }
  const digits = q.replace(/\D/g, '')
  if (
    digits.length >= 3 &&
    digits.length === q.replace(/[\s/+-]/g, '').length &&
    (preorder.customerPhone ?? '').replace(/\D/g, '').includes(digits)
  ) {
    return true
  }
  return false
}

/** Noch zu übergeben: offen oder bereit, nicht als „nicht abgeholt“ markiert. */
export function isWaiting(preorder: Preorder): boolean {
  return (
    (preorder.status === 'offen' || preorder.status === 'bereit') &&
    !preorder.notCollected
  )
}

export function waitingForPickup(preorders: readonly Preorder[]): Preorder[] {
  return preorders.filter(
    (preorder) => isWaiting(preorder) && !preorder.anonymizedAt
  )
}

export interface AbholActions {
  /** Großer Haken: übergeben (→ `abgeholt`). */
  handover: boolean
  /** `offen` → `bereit` (gepackt). Fahrer dürfen das nicht (API). */
  ready: boolean
  /** Am Tagesende: `bereit` + „nicht abgeholt“. */
  notCollected: boolean
  /** „Nicht abgeholt“ zurücknehmen (kommt doch noch). */
  clearNotCollected: boolean
  markPaid: boolean
  /**
   * Zu viel bezahlt (billiger geworden oder storniert): Geld zurückgegeben
   * (W4-Verifikation Runde 3). Nicht storniert → `paid: true` (der bezahlte
   * Betrag gilt wieder als passend), storniert → `paid: false` - das darf
   * nur der Verkauf (API 403 `paid_undo_forbidden` für den Fahrer).
   */
  markRefunded: boolean
  markUnpaid: boolean
  /** Übergabe zurücknehmen (→ `bereit`). */
  undoHandover: boolean
}

const NONE: AbholActions = {
  handover: false,
  ready: false,
  notCollected: false,
  clearNotCollected: false,
  markPaid: false,
  markRefunded: false,
  markUnpaid: false,
  undoHandover: false,
}

/** Bezahlt, aber seitdem teurer geworden - der Rest ist noch offen. */
export function owesRest(preorder: Preorder): boolean {
  return (
    preorder.paid &&
    preorder.status !== 'storniert' &&
    (preorder.paymentBalance ?? 0) > 0
  )
}

/**
 * Was die Rolle an dieser Bestellung tun darf - so, wie die API es zulässt
 * (`POST /api/preorders/:id/status`): Fahrer nur übergeben, „nicht
 * abgeholt" und bezahlt; Verkauf und Inhaber alles. Stornierte und
 * anonymisierte bleiben unberührt.
 *
 * „Nicht abgeholt“ gibt es erst ab dem Abholtag (`today`, Geschäftstag
 * Berlin) - davor kann noch jemand kommen, und die API lehnt es mit 409
 * `not_collected_too_early` ab (W4). Ohne bekannten Tag: nicht anbieten.
 */
export function abholActions(
  preorder: Preorder,
  role: string | null | undefined,
  today?: string | null
): AbholActions {
  if (!role || preorder.anonymizedAt) return NONE
  const writer = canWritePreorders(role)
  const driver = role === 'fahrer'
  if (!writer && !driver) return NONE
  if (preorder.status === 'storniert') {
    // Storniert, aber schon bezahlt: nur noch das Geld zurückgeben.
    return { ...NONE, markRefunded: writer && owesRefund(preorder) }
  }
  const open = preorder.status === 'offen' || preorder.status === 'bereit'
  return {
    handover: open,
    ready: writer && preorder.status === 'offen',
    notCollected:
      open &&
      !preorder.notCollected &&
      isDayEndAllowed(preorder.pickupDate, today ?? ''),
    clearNotCollected: writer && preorder.notCollected,
    // Bezahlt, aber teurer geworden: der Rest ist noch zu kassieren
    // (W4-Verifikation Runde 2).
    markPaid: !preorder.paid || owesRest(preorder),
    markRefunded: owesRefund(preorder),
    markUnpaid: writer && preorder.paid,
    undoHandover: writer && preorder.status === 'abgeholt',
  }
}

/** Vorheriger/nächster Abholtag: im Laden Produktionstage, sonst Wochen. */
export function stepPickupDay(
  date: string,
  direction: 1 | -1,
  point: Pick<PickupPoint, 'weekday'> | null
): string {
  if (point) {
    let day = shiftDate(date, direction)
    for (let i = 0; i < 7 && jsWeekdayOf(day) !== point.weekday; i++) {
      day = shiftDate(day, direction)
    }
    return day
  }
  let day = shiftDate(date, direction)
  while (!isProductionDay(day)) day = shiftDate(day, direction)
  return day
}

/**
 * Vorgabetag: im Laden heute (Montag → Dienstag), an einer Sammelstelle ihr
 * nächster Liefertag ab heute (samstags früh also heute).
 */
export function defaultPickupDate(
  today: string,
  point: Pick<PickupPoint, 'weekday'> | null
): string {
  if (point) {
    let day = today
    for (let i = 0; i < 7 && jsWeekdayOf(day) !== point.weekday; i++) {
      day = shiftDate(day, 1)
    }
    return day
  }
  let day = today
  while (!isProductionDay(day)) day = shiftDate(day, 1)
  return day
}

/** Kennung der Sammelstelle, nach der der Menüpunkt „Sammelstelle Mörsbach“ heißt. */
export const MOERSBACH_POINT_ID = 'kindergarten-moersbach'

/** Beginn des Übergabefensters in Minuten (`09:00-09:30` → 540), sonst `null`. */
function windowStart(window: string | null | undefined): number | null {
  const match = /^\s*(\d{1,2})[:.](\d{2})/.exec(window ?? '')
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

/**
 * Vorgabe-Sammelstelle: aktiv, an `date` beliefert (wenn eine das ist), dann
 * `preferId` (der Menüpunkt nennt Mörsbach), dann das früheste
 * Übergabefenster, dann der Name. Die API liefert alphabetisch - „die erste“
 * war deshalb an einem Samstag mit zwei Stellen die spätere (UI-Runde 1:
 * der Fahrer landete in Oberdorf statt in Mörsbach).
 */
export function preferredPickupPoint<
  P extends Pick<PickupPoint, 'id' | 'name' | 'weekday' | 'window' | 'active'>
>(
  points: readonly P[],
  { date, preferId }: { date?: string; preferId?: string } = {}
): P | null {
  const active = points.filter((p) => p.active !== false)
  if (active.length === 0) return null
  const weekday = date && isBusinessDate(date) ? jsWeekdayOf(date) : null
  const served = active.filter((p) => p.weekday === weekday)
  const candidates = served.length > 0 ? served : active
  const preferred = preferId
    ? candidates.find((p) => p.id === preferId)
    : undefined
  if (preferred) return preferred
  return [...candidates].sort((a, b) => {
    const sa = windowStart(a.window) ?? Number.POSITIVE_INFINITY
    const sb = windowStart(b.window) ?? Number.POSITIVE_INFINITY
    return sa !== sb ? sa - sb : a.name.localeCompare(b.name, 'de')
  })[0]
}

/**
 * Vorgabe-Abholort: Fahrer fahren zur Sammelstelle (die an `date` beliefert
 * wird, mit dem frühesten Übergabefenster), alle anderen stehen im Laden.
 */
export function defaultPickupPlace(
  role: string | null | undefined,
  points: readonly PickupPoint[],
  date?: string
): string {
  if (role !== 'fahrer') return LADEN_PICKUP
  return preferredPickupPoint(points, { date })?.id ?? LADEN_PICKUP
}

/** Gültiger Ort aus der URL: `laden` oder eine bekannte Sammelstelle. */
export function isPickupPlace(
  value: string | null | undefined,
  points: readonly Pick<PickupPoint, 'id'>[]
): value is string {
  if (!value) return false
  return value === LADEN_PICKUP || points.some((p) => p.id === value)
}

/** „Laden“ oder der Name der Sammelstelle. */
export function placeLabel(
  place: string,
  points: readonly Pick<PickupPoint, 'id' | 'name'>[]
): string {
  if (place === LADEN_PICKUP) return 'Laden'
  return points.find((p) => p.id === place)?.name ?? place
}

/** Ob der Tag vorbei ist oder läuft - erst dann gibt es „nicht abgeholt“. */
export function isDayEndAllowed(date: string, today: string): boolean {
  return isBusinessDate(date) && isBusinessDate(today) && date <= today
}

/** Hinweis, wenn ein Tag an einer Sammelstelle kein Liefertag ist. */
export function wrongWeekdayNotice(
  date: string,
  point: Pick<PickupPoint, 'weekday' | 'name'> | null
): string | null {
  if (!point || !isBusinessDate(date)) return null
  if (jsWeekdayOf(date) === point.weekday) return null
  return `${point.name} wird nur ${
    JS_WEEKDAY_LABELS[point.weekday] ?? 'am Liefertag'
  }s beliefert.`
}

/** `09:14` aus einem ISO-Zeitpunkt (Ortszeit), sonst `''`. */
export function formatClock(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
}

/** Längster Suchbegriff in der URL - wie die Vorbestellungsliste und die API. */
export const MAX_SEARCH_LENGTH = 100

/** Ort in der URL: `laden` oder die Kennung einer Sammelstelle. */
const PLACE_PARAM = /^[a-z0-9-]{1,64}$/

function searchParamOf(value: string | null | undefined): string | undefined {
  const q = (value ?? '').trim().slice(0, MAX_SEARCH_LENGTH).trim()
  return q || undefined
}

function firstOf(query: PreorderQuery, key: string): string | undefined {
  const raw = query[key]
  return Array.isArray(raw) ? raw[0] : raw
}

/**
 * Seiten-URL der Abholliste. `q` ist die Suche - sie steht in der Adresse,
 * damit Neuladen und der Rückweg aus einer Bestellung sie behalten.
 */
export function abhollisteHref(
  date?: string,
  place?: string,
  q?: string
): string {
  const params = new URLSearchParams()
  if (date && isBusinessDate(date)) params.set('date', date)
  if (place) params.set('point', place)
  const search = searchParamOf(q)
  if (search) params.set('q', search)
  const query = params.toString()
  return query ? `${ABHOLLISTE_PATH}?${query}` : ABHOLLISTE_PATH
}

export interface AbhollisteParams {
  date?: string
  /** `laden` oder die Kennung einer Sammelstelle (geprüft wird im Client). */
  place?: string
  q?: string
}

/** Tag, Ort und Suche aus der URL der Abholliste; Ungültiges fällt weg. */
export function abhollisteParamsFromQuery(
  query: PreorderQuery
): AbhollisteParams {
  const date = firstOf(query, 'date')
  const point = firstOf(query, 'point')
  const q = searchParamOf(firstOf(query, 'q'))
  return {
    ...(isBusinessDate(date) ? { date } : {}),
    ...(point && PLACE_PARAM.test(point) ? { place: point } : {}),
    ...(q ? { q } : {}),
  }
}

/** `von=abholliste` an einer Bestellung: der Rückweg führt auf die Liste. */
export const ABHOLLISTE_ORIGIN = 'abholliste'
export const ABHOLLISTE_BACK_LABEL = 'Zurück zur Abholliste'

/**
 * „Bestellung öffnen“ aus der Abholliste: die Bestellung mit Herkunft (Tag,
 * Ort, Suche). Die App läuft am iPad ohne Browserleiste - ohne diesen
 * Rückweg führte „Zurück“ auf alle Vorbestellungen und die Suche war weg.
 */
export function preorderHrefFromAbholliste(
  id: number,
  { date, place, q }: { date: string; place: string; q?: string }
): string {
  const params = new URLSearchParams({ von: ABHOLLISTE_ORIGIN })
  if (isBusinessDate(date)) params.set('date', date)
  if (place) params.set('point', place)
  const search = searchParamOf(q)
  if (search) params.set('q', search)
  return `/admin/preorders/${id}?${params.toString()}`
}

/**
 * Rückweg der Bestellansicht aus ihrer URL: mit gültiger Herkunft
 * (`von=abholliste`, Tag, Ort) zurück auf dieselbe Liste mit derselben
 * Suche, sonst `null` (dann „Alle Vorbestellungen“).
 */
export function abhollisteBackFromQuery(
  query: PreorderQuery
): { href: string; label: string } | null {
  if (firstOf(query, 'von') !== ABHOLLISTE_ORIGIN) return null
  const date = firstOf(query, 'date')
  const point = firstOf(query, 'point')
  if (!isBusinessDate(date) || !point || !PLACE_PARAM.test(point)) return null
  return {
    href: abhollisteHref(date, point, firstOf(query, 'q')),
    label: ABHOLLISTE_BACK_LABEL,
  }
}

/* ------------------------------------------------------------------ *
 * Suche über den Tag hinaus
 * ------------------------------------------------------------------ */

export interface PreorderCodeParts {
  /** `LA` (Laden) oder das Kürzel einer Sammelstelle, groß geschrieben. */
  prefix: string
  date: string
  number: number
}

const CODE_PATTERN = /^([a-z]{1,2})-(\d{4}-\d{2}-\d{2})-(\d{1,4})$/i

/**
 * Ein vollständiger Code vom Abholzettel (`LA-2026-11-17-03`, auch klein
 * getippt), sonst `null` - auch bei einem Tag, den es nicht gibt.
 */
export function parsePreorderCode(text: string): PreorderCodeParts | null {
  const match = CODE_PATTERN.exec(text.trim())
  if (!match || !isBusinessDate(match[2])) return null
  return {
    prefix: match[1].toUpperCase(),
    date: match[2],
    number: Number(match[3]),
  }
}

export interface AbholTarget {
  date: string
  /** `laden` oder die Kennung einer Sammelstelle. */
  place: string
}

/**
 * Auf welche Abholliste ein Code gehört - so zugeordnet, wie die API den
 * Code vergibt (`codePrefixFor`): `LA` ist der Laden, sonst die
 * Sammelstelle(n) mit diesem Kürzel. Teilen sich mehrere ein Kürzel, gehen
 * die vor, die an dem Tag beliefert werden. `null`: kein Code; leer: kein
 * bekannter Ort.
 */
export function codeTargets(
  text: string,
  points: readonly Pick<PickupPoint, 'id' | 'weekday'>[]
): AbholTarget[] | null {
  const code = parsePreorderCode(text)
  if (!code) return null
  const places: string[] = []
  if (code.prefix === codeCore.LADEN_CODE_PREFIX) places.push(LADEN_PICKUP)
  const matching = points.filter(
    (p) => codeCore.codePrefixFor(p.id) === code.prefix
  )
  const weekday = jsWeekdayOf(code.date)
  const served = matching.filter((p) => p.weekday === weekday)
  for (const p of served.length > 0 ? served : matching) places.push(p.id)
  return places.map((place) => ({ date: code.date, place }))
}

/** Wie weit die Suche über den Tag hinaus reicht (Tage zurück / voraus). */
export const REMOTE_SEARCH_DAYS_BACK = 14
export const REMOTE_SEARCH_DAYS_AHEAD = 30

/** Zeitraum der Suche über alle Tage: zwei Wochen zurück, 30 Tage voraus. */
export function remoteSearchRange(today: string): { from: string; to: string } {
  return {
    from: shiftDate(today, -REMOTE_SEARCH_DAYS_BACK),
    to: shiftDate(today, REMOTE_SEARCH_DAYS_AHEAD),
  }
}

/**
 * Lohnt die Suche an anderen Tagen? Nicht für eine laufende Nummer (`3`,
 * `03` - die gilt nur auf dieser Liste) und nicht für einen Buchstaben.
 */
export function wantsRemoteSearch(query: string): boolean {
  const q = query.trim()
  return q.length >= 2 && !/^\d{1,2}$/.test(q)
}

/** „nicht abgeholt“, „offen“, „bereit“, „abgeholt“, „storniert“. */
export function statusWord(
  preorder: Pick<Preorder, 'status' | 'notCollected'>
): string {
  if (preorder.status === 'bereit' && preorder.notCollected) {
    return 'nicht abgeholt'
  }
  return preorder.status
}

/** Ort der Abholliste einer Bestellung: `laden` oder die Sammelstelle. */
export function preorderPlace(
  preorder: Pick<Preorder, 'pickupPointId' | 'pickupPoint'>
): string {
  return preorder.pickupPointId ?? LADEN_PICKUP
}

/** „Di 17.11. · Laden“ - Tag und Ort einer anderen Abholliste. */
export function targetLabel(
  target: AbholTarget,
  points: readonly Pick<PickupPoint, 'id' | 'name'>[]
): string {
  return `${formatShortDate(target.date)} · ${placeLabel(target.place, points)}`
}

/** „Di 17.11. · Laden · Erika Beispiel (nicht abgeholt)“ - ein Treffer anderswo. */
export function searchHitLabel(
  preorder: Pick<
    Preorder,
    | 'pickupDate'
    | 'pickupPointId'
    | 'pickupPoint'
    | 'customerName'
    | 'code'
    | 'status'
    | 'notCollected'
  >,
  points: readonly Pick<PickupPoint, 'id' | 'name'>[]
): string {
  const place = preorder.pickupPointId
    ? preorder.pickupPoint?.name ?? placeLabel(preorder.pickupPointId, points)
    : 'Laden'
  return `${formatShortDate(preorder.pickupDate)} · ${place} · ${
    preorder.customerName || preorder.code
  } (${statusWord(preorder)})`
}

/* ------------------------------------------------------------------ *
 * Sammelaktionen (W4): Meldungen
 * ------------------------------------------------------------------ */

export type AbholBulkKind = 'ready' | 'dayEnd'

/** Ergebnis je Bestellung, wie `POST /api/preorders/bulk-status` es liefert. */
export interface AbholBulkResult {
  id: number
  result: 'ok' | 'conflict' | 'anonymized' | 'not_found' | 'refused'
  message?: string
}

export interface AbholBulkReport {
  /** Erfolgsmeldung (Snackbar), `null` wenn nichts geändert wurde. */
  done: string | null
  /** Je Fehlerart ein Satz, in fester Reihenfolge. */
  problems: string[]
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/**
 * Deutsche Meldungen zu einer Sammelaktion - je Fehlerart ein eigener Satz,
 * damit „inzwischen geändert“ (neu laden hilft) nicht wie „anonymisiert“
 * (bleibt so) oder „abgelehnt“ (Regel der API) aussieht.
 */
export function describeBulkResults(
  kind: AbholBulkKind,
  results: AbholBulkResult[],
  codes: Map<number, string> = new Map()
): AbholBulkReport {
  const by = (r: AbholBulkResult['result']) =>
    results.filter((x) => x.result === r)
  const ok = by('ok').length
  const what = kind === 'ready' ? 'als bereit' : 'als nicht abgeholt'
  const problems: string[] = []
  const conflicts = by('conflict').length
  if (conflicts > 0) {
    problems.push(
      `${count(
        conflicts,
        'Bestellung wurde',
        'Bestellungen wurden'
      )} inzwischen an anderer Stelle geändert und nicht angefasst.`
    )
  }
  const anonymized = by('anonymized').length
  if (anonymized > 0) {
    problems.push(
      `${count(
        anonymized,
        'Bestellung ist',
        'Bestellungen sind'
      )} schon anonymisiert (Datenschutz) und ${
        anonymized === 1 ? 'lässt' : 'lassen'
      } sich nicht mehr ändern.`
    )
  }
  const missing = by('not_found').length
  if (missing > 0) {
    problems.push(
      `${count(missing, 'Bestellung gibt', 'Bestellungen gibt')} es nicht mehr.`
    )
  }
  for (const r of by('refused')) {
    const code = codes.get(r.id)
    problems.push(
      `${code ?? `Bestellung ${r.id}`}: ${r.message || 'vom Server abgelehnt.'}`
    )
  }
  return {
    done:
      ok > 0
        ? `${count(ok, 'Bestellung', 'Bestellungen')} ${what} markiert.`
        : null,
    problems,
  }
}

/**
 * Meldung, wenn der ganze Sammel-Request scheitert. Der Server schreibt in
 * einer Transaktion - ohne Antwort oder bei 5xx ist **nichts** gespeichert.
 */
export function bulkRequestFailedMessage(
  kind: 'offline' | 'server' | 'refused',
  message?: string
): string {
  if (kind === 'offline') {
    return 'Keine Verbindung zum Server - es wurde nichts gespeichert. Bitte WLAN prüfen und erneut versuchen.'
  }
  if (kind === 'server') {
    return 'Der Server hat einen Fehler gemeldet - es wurde nichts gespeichert. Bitte gleich noch einmal versuchen.'
  }
  return message || 'Das hat nicht geklappt - es wurde nichts gespeichert.'
}

/**
 * Hinweis, wenn stilles Nachladen scheitert: die Liste bleibt stehen,
 * aber sie kann veraltet sein. `since` = Uhrzeit des letzten Stands.
 */
export function staleListMessage(
  kind: 'offline' | 'server' | 'refused',
  since: string
): string {
  const stand = since ? ` Angezeigt wird der Stand von ${since}.` : ''
  if (kind === 'offline') {
    return `Keine Verbindung zum Server - die Liste konnte nicht neu geladen werden.${stand}`
  }
  if (kind === 'server') {
    return `Der Server hat beim Neuladen einen Fehler gemeldet.${stand}`
  }
  return `Die Liste konnte nicht neu geladen werden.${stand}`
}

/**
 * Steht die gewünschte Änderung schon so am Server? Dann war ein scheinbar
 * gescheiterter Tipp (verlorene Antwort im WLAN-Loch) oder ein 409 auf den
 * zweiten Versuch in Wahrheit erfolgreich (W4-Verifikation).
 */
export function changeAlreadyApplied(
  preorder: Preorder,
  change: PreorderStatusChange
): boolean {
  if (change.status !== undefined && preorder.status !== change.status) {
    return false
  }
  if (change.paid !== undefined && Boolean(preorder.paid) !== change.paid) {
    return false
  }
  if (
    change.externalPayment !== undefined &&
    Boolean(preorder.externalPayment) !== change.externalPayment
  ) {
    return false
  }
  if (change.cashTopUp && !preorder.mixedPayment) return false
  // `paid: true` auf einer bezahlten Bestellung heißt „Rest kassiert“ bzw.
  // „erstattet“ - erledigt erst, wenn kein Betrag mehr offen ist.
  if (change.paid === true && (preorder.paymentBalance ?? 0) !== 0) {
    return false
  }
  if (
    change.notCollected !== undefined &&
    Boolean(preorder.notCollected) !== change.notCollected
  ) {
    return false
  }
  return true
}

/**
 * Ist eine Übergabe aus dem Stand `before` am frischen Stand `fresh` noch
 * dieselbe Übergabe (W4-Verifikation Runde 6)? Ja, wenn sich nur geändert
 * hat, was für Ware und Geld keine Rolle spielt - `offen → bereit`,
 * „nicht abgeholt“, die Anmerkung, Name oder Telefon. Nein, sobald die
 * Bestellung übergeben oder storniert ist, Artikel, Betrag oder Zahlung
 * anders sind oder sie auf einen anderen Tag/Ort gewandert ist. Nur dann
 * darf die Abholliste die Übergabe nach einem 409 still mit der frischen
 * Fassung wiederholen.
 */
export function handoverStillMatches(
  before: Preorder,
  fresh: Preorder
): boolean {
  const waiting = (s: Preorder['status']) => s === 'offen' || s === 'bereit'
  if (!waiting(before.status) || !waiting(fresh.status)) return false
  const cents = (n: number | null | undefined) =>
    n === null || n === undefined ? null : Math.round(n * 100)
  if (cents(before.total) !== cents(fresh.total)) return false
  if (Boolean(before.paid) !== Boolean(fresh.paid)) return false
  if (Boolean(before.externalPayment) !== Boolean(fresh.externalPayment))
    return false
  if (cents(before.paidAmount) !== cents(fresh.paidAmount)) return false
  if (cents(before.paymentBalance) !== cents(fresh.paymentBalance)) {
    return false
  }
  if (before.pickupDate !== fresh.pickupDate) return false
  if ((before.pickupPointId ?? null) !== (fresh.pickupPointId ?? null)) {
    return false
  }
  const items = (p: Preorder) =>
    p.items
      .map((i) => `${i.productId}|${i.variant}|${i.quantity}`)
      .sort()
      .join(',')
  return items(before) === items(fresh)
}

/**
 * Meldung, wenn ein einzelner Tipp ohne Antwort blieb (`offline`) oder der
 * Server 5xx meldete. `reloaded`: ob die Liste danach frisch geladen werden
 * konnte - nur dann ist sicher, dass nichts gespeichert wurde. Ohne frische
 * Liste ist es **unklar**: die Anfrage kann den Server erreicht haben, bevor
 * die Verbindung abriss.
 */
export function singleRequestFailedMessage(
  kind: 'offline' | 'server',
  reloaded: boolean
): string {
  if (reloaded) {
    return kind === 'offline'
      ? 'Keine Verbindung zum Server - es wurde nichts gespeichert. Bitte erneut versuchen.'
      : 'Der Server hat einen Fehler gemeldet - es wurde nichts gespeichert. Bitte gleich noch einmal versuchen.'
  }
  return kind === 'offline'
    ? 'Keine Verbindung zum Server - ob das gespeichert wurde, ist unklar. Die Liste lädt neu, sobald das WLAN wieder da ist; bitte dann prüfen, bevor erneut getippt wird.'
    : 'Der Server hat einen Fehler gemeldet - ob das gespeichert wurde, ist unklar. Bitte die Liste neu laden und prüfen, bevor erneut getippt wird.'
}
