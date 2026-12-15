'use strict'

/**
 * Warenkorb-Nachricht der Landing-Page lesen (TASK-093) - die Umkehrung von
 * `buildOrderMessage()` (`apps/bakery-landing/src/lib/order/order-message.ts`).
 *
 * Abhängigkeitsfreies CommonJS, damit API (Eingang), Verwaltung („Aus WhatsApp
 * einfügen“) und die Tests dieselbe Regel benutzen. Kein I/O, keine Uhr.
 *
 *   parseOrderMessage(text)
 *     → { ok: true, order } | { ok: false, reason }
 *   matchOrderItems(items, products, variantsByProduct)
 *     → Positionen mit `match` (Abgleich mit dem hq-Katalog)
 *
 * Nur das feste Format zählt (Kopfzeile „Hallo, ich möchte vorbestellen:“ und
 * `Bestell-Nr. W-XXXX`). Freitext wird nicht gedeutet: `{ ok: false }`.
 *
 * Tolerant gegenüber dem, was WhatsApp-Clients mit dem Text machen: CRLF,
 * Leerzeichen am Zeilenende, fehlende Leerzeilen, geschützte Leerzeichen,
 * `x` statt `×`, `-` statt `–`, Komma oder Punkt im Betrag. Was nicht
 * lesbar ist, wird nie geraten: eine Zeile, die zu nichts passt, steht in
 * `order.unparsed`, ein fehlendes Feld ist `null` und steht in `problems`.
 */

/** Längste Nachricht, die gelesen wird (Bytes, UTF-8). */
const MAX_TEXT_BYTES = 8 * 1024

const INVISIBLE = new RegExp('[\\p{Default_Ignorable_Code_Point}\\p{Cs}]', 'gu')
/** WhatsApp-Auszeichnung (*fett*, _kursiv_, ~durch~, `code`); Zitate: `> `. */
const MARKUP = /[*_~`]/g
const SPACES = /[   -   　]/g

const HEADER = /^hallo\b[^\n]{0,12}\bich\s+m(?:ö|oe|o)chte\s+vorbestellen\b/i
/** Bestell-Nr.: `W-` und genau vier Zeichen aus dem Alphabet der Landing-Page. */
const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const REFERENCE = new RegExp(
  `\\bbestell-?\\s*nr\\.?\\s*:?\\s*(W-[${REFERENCE_ALPHABET}]{4})(?![A-Za-z0-9])`,
  'i'
)
const LABEL = /^(abholung|abholort|name|anmerkung)\s*:\s*(.*)$/i
const ITEM = /^(?:[-•*]\s*)?(\d{1,3})\s*(?:×|x|X|\*)\s*(\S.*)$/
const DASH_SPLIT = /\s[–—-]\s/

/** Länge in UTF-8-Bytes (ohne `Buffer`/`TextEncoder`: läuft auch im Browser). */
function utf8Length(text) {
  let bytes = 0
  for (const char of String(text)) {
    const code = char.codePointAt(0)
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
  }
  return bytes
}

/** Die Zeilen der Nachricht, normalisiert. */
function toLines(text) {
  return String(text)
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .replace(SPACES, ' ')
    .split(/\r\n|\r|\n|[\u2028\u2029]/u)
    .map((line) =>
      line
        .replace(MARKUP, '')
        .replace(/[ \t]+/g, ' ')
        .replace(/^(>\s*)+/, '')
        .trim()
    )
}

function isRealDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

const pad = (n) => String(n).padStart(2, '0')

/** „Samstag, 28.11.2026, 09:30 Uhr“ → `{ date: '2026-11-28', time: '09:30' }`. */
function parsePickup(value) {
  const result = { date: null, time: null }
  const day = /(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})\b/.exec(value)
  if (day) {
    const year = day[3].length === 2 ? 2000 + Number(day[3]) : Number(day[3])
    const month = Number(day[2])
    const dom = Number(day[1])
    if (isRealDate(year, month, dom)) {
      result.date = `${year}-${pad(month)}-${pad(dom)}`
    }
  }
  // Nach dem Datum suchen, damit „28.11.“ nicht als Uhrzeit gilt.
  const rest = day ? value.slice(day.index + day[0].length) : value
  const time =
    /(\d{1,2})[:.](\d{2})\s*(?:uhr|h)\b/i.exec(rest) ??
    /(\d{1,2}):(\d{2})/.exec(rest)
  if (time && Number(time[1]) <= 23 && Number(time[2]) <= 59) {
    result.time = `${pad(Number(time[1]))}:${time[2]}`
  }
  return result
}

/** „24,80“, „24.80“, „1.234,50“, „24“ → Zahl; sonst `null`. */
function parseAmount(token) {
  let text = token.replace(/\s/g, '')
  const lastComma = text.lastIndexOf(',')
  const lastDot = text.lastIndexOf('.')
  let decimal = null
  if (lastComma >= 0 && lastDot >= 0) {
    decimal = lastComma > lastDot ? ',' : '.'
  } else if (lastComma >= 0 || lastDot >= 0) {
    const sep = lastComma >= 0 ? ',' : '.'
    const parts = text.split(sep)
    const tail = parts[parts.length - 1]
    // „1.234“ ist ein Tausenderpunkt, „24.8“ und „24,80“ Dezimalstellen.
    if (parts.length === 2 && tail.length <= 2) decimal = sep
    else if (parts.length > 2 || tail.length !== 3) return null
  }
  if (decimal) {
    const thousands = decimal === ',' ? /\./g : /,/g
    text = text.replace(thousands, '').replace(decimal, '.')
  } else {
    text = text.replace(/[.,]/g, '')
  }
  const value = Number(text)
  return /^\d+(\.\d+)?$/.test(text) && Number.isFinite(value)
    ? Math.round(value * 100) / 100
    : null
}

/** Die Summenzeile: `{ estimate, ok }` (`null` heißt „offen“). */
function parseSum(line) {
  if (/\boffen\b/i.test(line)) return { estimate: null, ok: true }
  const token = /\d[\d.,\s]*\d|\d/.exec(line.replace(/^summe\s*(ca\.?)?/i, ''))
  const estimate = token ? parseAmount(token[0]) : null
  return { estimate, ok: estimate !== null }
}

/**
 * Liest die Nachricht des Warenkorbs.
 *
 * `reason` bei `ok: false`: `empty` (nichts / zu lang), `no_header`,
 * `no_reference`. Bei `ok: true` hat `order`:
 * `{ reference, items: [{ name, quantity, note, text }], pickupDate,
 * pickupTime, place, name, note, estimate, unparsed, problems }`.
 * `text` ist der ganze Rest der Zeile hinter „2× “ (für den Katalogabgleich,
 * falls ein Produktname selbst einen Gedankenstrich enthält).
 */
function parseOrderMessage(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    return { ok: false, reason: 'empty' }
  }
  if (utf8Length(text) > MAX_TEXT_BYTES) {
    return { ok: false, reason: 'empty' }
  }
  const lines = toLines(text)
  // Die Kopfzeile steht nicht zwingend vorn: Ein Gruß oder ein Zitat davor
  // (und was WhatsApp sonst anhängt) verliert die Bestellung nicht.
  const header = lines.findIndex((line) => HEADER.test(line))
  let reference = null
  for (const line of lines) {
    const match = REFERENCE.exec(line)
    if (match) reference = match[1].toUpperCase()
  }
  // Ohne Bestell-Nr. gibt es nichts, was den Eintrag benennt; Kopfzeile ohne
  // Bestell-Nr. und umgekehrt „ohne Kopfzeile“ unterscheidet der Grund.
  if (!reference) {
    return { ok: false, reason: header < 0 ? 'no_header' : 'no_reference' }
  }
  const first = header < 0 ? -1 : header

  const order = {
    reference,
    items: [],
    pickupDate: null,
    pickupTime: null,
    place: null,
    name: null,
    note: null,
    estimate: null,
    unparsed: [],
    problems: [],
  }
  // Text vor der Kopfzeile: nichts davon wird gedeutet, aber der Mensch sieht es.
  for (const line of lines.slice(0, Math.max(first, 0))) {
    if (line !== '' && !REFERENCE.test(line)) order.unparsed.push(line)
  }
  if (header < 0) order.problems.push('header')
  const seen = new Set()
  let sumSeen = false
  let sumReadable = true
  let pickupValue = null

  for (const line of lines.slice(first + 1)) {
    if (line === '' || REFERENCE.test(line)) continue
    const label = LABEL.exec(line)
    if (label) {
      const key = label[1].toLowerCase()
      if (seen.has(key)) {
        order.unparsed.push(line)
        continue
      }
      seen.add(key)
      const value = label[2].trim()
      if (key === 'abholung') pickupValue = value
      else if (key === 'abholort') order.place = value || null
      else if (key === 'name') order.name = value || null
      else order.note = value || null
      continue
    }
    if (/^summe\b/i.test(line)) {
      if (!sumSeen) {
        const sum = parseSum(line)
        order.estimate = sum.estimate
        sumReadable = sum.ok
        sumSeen = true
      } else {
        order.unparsed.push(line)
      }
      continue
    }
    const item = seen.size === 0 ? ITEM.exec(line) : null
    if (item) {
      const rest = item[2].trim()
      const split = DASH_SPLIT.exec(rest)
      const name = split ? rest.slice(0, split.index).trim() : rest
      const note = split ? rest.slice(split.index + split[0].length).trim() : ''
      order.items.push({
        name,
        quantity: Number(item[1]),
        note: note || null,
        text: rest,
      })
      continue
    }
    order.unparsed.push(line)
  }

  if (pickupValue !== null) {
    const pickup = parsePickup(pickupValue)
    order.pickupDate = pickup.date
    order.pickupTime = pickup.time
  }
  if (order.items.length === 0) order.problems.push('no_items')
  if (!order.pickupDate) order.problems.push('pickup_date')
  if (!order.pickupTime) order.problems.push('pickup_time')
  if (!order.name) order.problems.push('name')
  if (!sumReadable) order.problems.push('estimate')
  if (order.items.some((item) => item.quantity < 1)) {
    order.problems.push('quantity')
  }
  return { ok: true, order }
}

// ------------------------------------------------------- Katalogabgleich

/** Vergleichsform: Groß-/Kleinschreibung, Striche und Leerzeichen egal. */
function norm(value) {
  return String(value ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[‐‑‒–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Wörter, die eine genannte Sorte verneinen oder ersetzen. */
const NEGATION =
  /(^|[^a-zäöüß0-9])(ohne|kein|keine|keinen|keinem|keiner|keines|nicht|lieber|statt|anstatt)($|[^a-zäöüß0-9])/

/**
 * Welche Sorte nennt die Notiz? Genau eine, sonst `null` (nie raten).
 * @param {string[]} variants Slugs, z. B. `['nuss', 'schoko']`
 */
function variantInNote(note, variants) {
  const text = norm(note)
  if (!text) return null
  // „ohne Nuss“, „nicht Schoko“, „lieber Mohn“: die Notiz nennt die Sorte,
  // meint aber etwas anderes oder etwas Mehrdeutiges - nie raten.
  if (NEGATION.test(text)) return null
  const hits = variants.filter((slug) => {
    const forms = new Set([norm(slug), norm(slug).replace(/[-_]/g, ' ')])
    return [...forms].some((form) =>
      new RegExp(
        `(^|[^a-zäöüß0-9])${escapeRegExp(form)}($|[^a-zäöüß0-9])`
      ).test(text)
    )
  })
  return hits.length === 1 ? hits[0] : null
}

/**
 * Gleicht Positionen mit dem Katalog ab. Zugeordnet wird nur ein Produkt,
 * dessen Name (ohne Groß-/Kleinschreibung) die Position **eindeutig** trifft.
 *
 * @param {Array<{name: string, text?: string, note?: string|null, quantity: number, productId?: string}>} items
 * @param {Array<{id: string, name: string}>} products
 * @param {Record<string, string[]>} [variantsByProduct] Produkt → Sorten
 * @returns Positionen mit `match`:
 *   `{ status: 'matched' | 'variant_open' | 'unmatched', productId?,
 *   productName?, variant?, reason? }` - `variant_open`: Produkt klar, die
 *   Sorte nennt die Nachricht nicht eindeutig (die Maske fragt sie ab).
 */
function matchOrderItems(items, products, variantsByProduct = {}) {
  const byName = new Map()
  for (const product of products) {
    const key = norm(product.name)
    if (!key) continue
    const list = byName.get(key) ?? []
    list.push(product)
    byName.set(key, list)
  }
  const find = (value) => {
    const list = byName.get(norm(value))
    if (!list) return { hit: null, ambiguous: false }
    return list.length === 1
      ? { hit: list[0], ambiguous: false }
      : { hit: null, ambiguous: true }
  }
  const byId = new Map(products.map((product) => [product.id, product]))
  return items.map((item) => {
    // TASK-095: ein KI-Vorschlag nennt die Produkt-ID selbst (aus dem Katalog
    // gewählt); sie gilt vor dem Namen. Eine ID, die es nicht (mehr) gibt,
    // fällt auf den Namen zurück.
    const byProductId =
      typeof item.productId === 'string' ? byId.get(item.productId) : undefined
    let found = byProductId
      ? { hit: byProductId, ambiguous: false }
      : find(item.name)
    let keepNote = true
    if (!byProductId && !found.hit && !found.ambiguous && item.text) {
      // Ein Produktname mit „ – “ darin: die ganze Zeile versuchen.
      found = find(item.text)
      keepNote = false
    }
    if (!found.hit) {
      return {
        ...item,
        match: {
          status: 'unmatched',
          reason: found.ambiguous ? 'ambiguous' : 'unknown',
        },
      }
    }
    const product = found.hit
    const variants = variantsByProduct[product.id] ?? []
    if (variants.length === 0) {
      return {
        ...item,
        ...(keepNote ? {} : { note: null }),
        match: {
          status: 'matched',
          productId: product.id,
          productName: product.name,
          variant: '',
        },
      }
    }
    const variant = keepNote ? variantInNote(item.note, variants) : null
    return {
      ...item,
      ...(keepNote ? {} : { note: null }),
      match: variant
        ? {
            status: 'matched',
            productId: product.id,
            productName: product.name,
            variant,
          }
        : {
            status: 'variant_open',
            productId: product.id,
            productName: product.name,
            variant: '',
            reason: 'variant',
          },
    }
  })
}

/** Ob etwas an der Nachricht Handarbeit braucht (Markierung in der Liste). */
function needsAttention(order, matchedItems) {
  return (
    order.problems.length > 0 ||
    order.unparsed.length > 0 ||
    matchedItems.some((item) => item.match.status !== 'matched')
  )
}

module.exports = {
  MAX_TEXT_BYTES,
  utf8Length,
  parseOrderMessage,
  matchOrderItems,
  needsAttention,
}
