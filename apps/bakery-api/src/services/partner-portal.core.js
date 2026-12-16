/**
 * Regeln des Partnerportals (TASK-106) - dependency-freies CommonJS, wie die
 * anderen `*.core.js`: die API (`partner-portal.service.ts`) und die Tests
 * benutzen dieselbe Datei.
 *
 * Kein Geld, keine Backschrank-Formel hier: die Zahlen des Backschranks
 * kommen aus `partner-stats.core.js`, Rechnungen aus `invoice.core.js`. Diese
 * Datei prüft Eingaben und bildet Status für die Sicht des Partners ab.
 */

'use strict'

const {
  hasNameControlChars,
  hasTextControlChars,
} = require('./control-chars.core')

const KUNDE_ARTEN = ['backschrank', 'verein', 'gastro', 'sonstige']
const ART_LABELS = {
  backschrank: 'Backschrank',
  verein: 'Verein',
  gastro: 'Gastronomie',
  sonstige: 'Sonstiges',
}

const INVITE_DAYS = 7
const MAX_ITEMS = 50
const MAX_QUANTITY = 999
const MAX_NOTE = 500
const MAX_OPEN_REQUESTS = 20
/** Stück je Partner in 24 Stunden (alle Anfragen zusammen). */
const MAX_DAILY_PIECES = 2000
const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const LOGIN = /^[a-z0-9][a-z0-9._@+-]{2,253}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function fail(status, error, message, extra) {
  return { ok: false, status, error, message, ...(extra ? { extra } : {}) }
}

/** Login: E-Mail oder Benutzername, klein geschrieben. `null`, wenn unbrauchbar. */
function normalizeLogin(value) {
  const login = text(value).toLowerCase()
  return LOGIN.test(login) ? login : null
}

/** Geschäftskunde aus dem Formular der Verwaltung (Anlegen und Ändern). */
function validateKunde(body, existing) {
  const src =
    body && typeof body === 'object' && !Array.isArray(body) ? body : {}
  const pick = (key, fallback) => (src[key] === undefined ? fallback : src[key])
  const name = text(pick('name', existing && existing.name))
  if (!name) return fail(400, 'name_required', 'Bitte einen Namen angeben.')
  if (name.length > 120 || hasNameControlChars(name)) {
    return fail(
      400,
      'invalid_name',
      'Der Name ist zu lang oder enthält unzulässige Zeichen.'
    )
  }
  const art = pick('art', (existing && existing.art) || 'sonstige')
  if (!KUNDE_ARTEN.includes(art)) {
    return fail(
      400,
      'invalid_art',
      'Bitte die Art wählen: Backschrank, Verein, Gastronomie oder Sonstiges.'
    )
  }
  const optional = (key, max) => {
    const raw = pick(key, existing && existing[key])
    if (raw === null || raw === undefined || raw === '') return { value: null }
    if (typeof raw !== 'string') return { error: key }
    const value = raw.trim()
    if (value.length > max || hasTextControlChars(value)) return { error: key }
    return { value: value || null }
  }
  const out = { name, art }
  for (const [key, max, label] of [
    ['contactName', 120, 'Ansprechpartner'],
    ['phone', 40, 'Telefon'],
    ['street', 120, 'Straße'],
    ['zip', 16, 'PLZ'],
    ['city', 120, 'Ort'],
    ['notes', 2000, 'Notiz'],
  ]) {
    const r = optional(key, max)
    if (r.error)
      return fail(
        400,
        `invalid_${key}`,
        `${label}: zu lang oder unzulässige Zeichen.`
      )
    out[key] =
      key === 'street' || key === 'zip' || key === 'city'
        ? r.value || ''
        : r.value
  }
  const email = optional('email', 254)
  if (email.error || (email.value && !EMAIL.test(email.value))) {
    return fail(400, 'invalid_email', 'Die E-Mail-Adresse ist ungültig.')
  }
  out.email = email.value
  const partnerId = pick('partnerId', existing && existing.partnerId)
  if (partnerId === null || partnerId === undefined || partnerId === '') {
    out.partnerId = null
  } else if (Number.isSafeInteger(partnerId) && partnerId > 0) {
    out.partnerId = partnerId
  } else {
    return fail(400, 'invalid_partner', 'Der Backschrank-Partner ist ungültig.')
  }
  if (out.partnerId !== null && art !== 'backschrank') {
    return fail(
      400,
      'partner_needs_backschrank',
      'Ein Backschrank lässt sich nur bei der Art „Backschrank“ verknüpfen.'
    )
  }
  const active = pick('active', existing ? existing.active : true)
  if (typeof active !== 'boolean')
    return fail(400, 'invalid_active', 'Aktiv muss ja oder nein sein.')
  out.active = active
  return { ok: true, value: out }
}

/** Einladung: Login + Name der Person. */
function validateInvite(body) {
  const src = body && typeof body === 'object' ? body : {}
  const login = normalizeLogin(src.login)
  if (!login) {
    return fail(
      400,
      'invalid_login',
      'Bitte eine E-Mail-Adresse oder einen Benutzernamen angeben (3 bis 254 Zeichen, ohne Leerzeichen).'
    )
  }
  const displayName = text(src.displayName) || login
  if (displayName.length > 120 || hasNameControlChars(displayName)) {
    return fail(
      400,
      'invalid_name',
      'Der Name ist zu lang oder enthält unzulässige Zeichen.'
    )
  }
  return { ok: true, value: { login, displayName } }
}

/**
 * Eine Bestellung aus dem Portal. `ctx`: `earliest` (frühester Abholtag, schon
 * mit Vorlauf der Positionen gerechnet - kommt vom Dienst), `isClosed(date)` →
 * `{ message } | null`, `lastDate`, `lookup(productId)` → Produkt | null.
 * Preis und Name kommen immer aus dem Katalog, nie aus der Anfrage.
 */
function validateOrder(body, ctx) {
  const src =
    body && typeof body === 'object' && !Array.isArray(body) ? body : {}
  if (
    src.requestId !== undefined &&
    src.requestId !== null &&
    (typeof src.requestId !== 'string' || !REQUEST_ID.test(src.requestId))
  ) {
    return fail(
      400,
      'invalid_request_id',
      'requestId muss 8 bis 64 Zeichen aus Buchstaben, Ziffern, „-“ und „_“ sein.'
    )
  }
  if (!Array.isArray(src.items) || src.items.length === 0) {
    return fail(
      400,
      'items_required',
      'Bitte mindestens ein Produkt auswählen.'
    )
  }
  if (src.items.length > MAX_ITEMS) {
    return fail(
      400,
      'too_many_items',
      `Höchstens ${MAX_ITEMS} verschiedene Produkte je Bestellung.`
    )
  }
  const merged = new Map()
  for (const raw of src.items) {
    const productId =
      raw && typeof raw.productId === 'string' ? raw.productId : ''
    const quantity = raw ? raw.quantity : undefined
    if (!productId)
      return fail(400, 'invalid_item', 'Ein Produkt fehlt oder ist ungültig.')
    if (
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_QUANTITY
    ) {
      return fail(
        400,
        'invalid_quantity',
        `Die Menge muss eine ganze Zahl von 1 bis ${MAX_QUANTITY} sein.`
      )
    }
    merged.set(productId, (merged.get(productId) || 0) + quantity)
  }
  const items = []
  for (const [productId, quantity] of merged) {
    if (quantity > MAX_QUANTITY) {
      return fail(
        400,
        'invalid_quantity',
        `Die Menge muss eine ganze Zahl von 1 bis ${MAX_QUANTITY} sein.`
      )
    }
    const product = ctx.lookup(productId)
    if (
      !product ||
      product.available === false ||
      typeof product.price !== 'number'
    ) {
      return fail(
        422,
        'product_unavailable',
        'Ein Produkt der Bestellung gibt es nicht (mehr) - bitte die Auswahl prüfen.',
        { productId }
      )
    }
    items.push({
      productId: product.id,
      name: product.name,
      unitPrice: product.price,
      quantity,
    })
  }
  const date = typeof src.pickupDate === 'string' ? src.pickupDate : ''
  if (
    !DATE.test(date) ||
    Number.isNaN(Date.parse(`${date}T00:00:00Z`)) ||
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date
  ) {
    return fail(
      400,
      'invalid_pickup_date',
      'Bitte einen gültigen Wunschtermin wählen.'
    )
  }
  const earliest = ctx.earliest(items)
  if (date < earliest.date) {
    return fail(422, 'lead_time', earliest.message, { earliest: earliest.date })
  }
  if (date > ctx.lastDate) {
    return fail(
      422,
      'too_far_ahead',
      'Der Wunschtermin liegt zu weit in der Zukunft.'
    )
  }
  const closed = ctx.isClosed(date)
  if (closed) return fail(422, 'closed_day', closed.message)
  let pickupTime = null
  if (
    src.pickupTime !== undefined &&
    src.pickupTime !== null &&
    src.pickupTime !== ''
  ) {
    if (typeof src.pickupTime !== 'string' || !TIME.test(src.pickupTime)) {
      return fail(
        400,
        'invalid_pickup_time',
        'Die Uhrzeit bitte als HH:MM angeben.'
      )
    }
    pickupTime = src.pickupTime
  }
  let note = null
  if (src.note !== undefined && src.note !== null && src.note !== '') {
    if (
      typeof src.note !== 'string' ||
      src.note.trim().length > MAX_NOTE ||
      hasTextControlChars(src.note)
    ) {
      return fail(
        400,
        'invalid_note',
        `Die Anmerkung darf höchstens ${MAX_NOTE} Zeichen lang sein und keine Steuerzeichen enthalten.`
      )
    }
    note = src.note.trim() || null
  }
  const totalCents = items.reduce(
    (sum, i) => sum + Math.round(i.unitPrice * 100) * i.quantity,
    0
  )
  return {
    ok: true,
    value: {
      pickupDate: date,
      pickupTime,
      note,
      items,
      totalCents,
      requestId: typeof src.requestId === 'string' ? src.requestId : null,
    },
  }
}

/** Status einer Vorbestellung aus Sicht des Partners. */
const PREORDER_STATUS = {
  offen: { code: 'bestaetigt', label: 'Bestätigt' },
  bereit: { code: 'bereit', label: 'Bereit zur Abholung' },
  abgeholt: { code: 'abgeholt', label: 'Abgeholt' },
  storniert: { code: 'storniert', label: 'Storniert' },
}

/** Status einer Anfrage aus dem Portal aus Sicht des Partners. */
const REQUEST_STATUS = {
  neu: { code: 'angefragt', label: 'Angefragt - wartet auf Bestätigung' },
  uebernommen: { code: 'bestaetigt', label: 'Bestätigt' },
  verworfen: { code: 'abgelehnt', label: 'Abgelehnt' },
}

const ISO_WEEK_CACHE = new Map()

/** Montag (`YYYY-MM-DD`) der ISO-Woche eines Tages. */
function weekStart(date) {
  if (ISO_WEEK_CACHE.has(date)) return ISO_WEEK_CACHE.get(date)
  const d = new Date(`${date}T00:00:00Z`)
  const shift = (d.getUTCDay() + 6) % 7
  d.setUTCDate(d.getUTCDate() - shift)
  const out = d.toISOString().slice(0, 10)
  // Begrenzt: Daten kommen aus Anfragen, der Speicher soll nicht mitwachsen.
  if (ISO_WEEK_CACHE.size >= 500) ISO_WEEK_CACHE.clear()
  ISO_WEEK_CACHE.set(date, out)
  return out
}

/**
 * Fasst die Tageszeilen der Backschrank-Auswertung (`byDay` aus
 * `partner-stats.core.js`) je Woche zusammen. Nur Summen der bereits
 * gerechneten Tageswerte - keine zweite Formel; eine Woche mit offenem oder
 * unvollständigem Tag ist vorläufig.
 */
function groupDaysByWeek(byDay) {
  const weeks = new Map()
  for (const day of byDay || []) {
    const start = weekStart(day.businessDate)
    if (!weeks.has(start)) {
      weeks.set(start, {
        weekStart: start,
        dayCount: 0,
        deliveredQty: 0,
        soldQty: 0,
        returnedQty: 0,
        revenueCents: 0,
        isProvisional: false,
      })
    }
    const week = weeks.get(start)
    week.dayCount += 1
    week.deliveredQty += day.deliveredQty
    week.soldQty += day.soldQty
    week.returnedQty += day.returnedQty
    week.revenueCents += Math.round(day.revenue * 100)
    if (day.isOpen || !day.isComplete) week.isProvisional = true
  }
  return [...weeks.values()]
    .sort((a, b) => (a.weekStart < b.weekStart ? 1 : -1))
    .map((w) => ({
      weekStart: w.weekStart,
      dayCount: w.dayCount,
      deliveredQty: w.deliveredQty,
      soldQty: w.soldQty,
      returnedQty: w.returnedQty,
      revenue: w.revenueCents / 100,
      isProvisional: w.isProvisional,
    }))
}

module.exports = {
  KUNDE_ARTEN,
  ART_LABELS,
  INVITE_DAYS,
  MAX_OPEN_REQUESTS,
  MAX_DAILY_PIECES,
  PREORDER_STATUS,
  REQUEST_STATUS,
  normalizeLogin,
  validateKunde,
  validateInvite,
  validateOrder,
  weekStart,
  groupDaysByWeek,
}
