'use strict'

/**
 * Kundenkarte der Kunden-App (TASK-105) - die reinen Regeln, **einmal** für
 * API, Kunden-App (Browser, auch offline) und Tests. Abhängigkeitsfreies
 * CommonJS: kein `crypto`-Modul, keine Uhr, kein I/O.
 *
 *   Kartennummer   6 Zeichen aus `ALPHABET` (ohne 0/O, 1/I), angezeigt `K7Q4-M2`
 *   Prüfcode       6 Ziffern, HOTP (RFC 4226) mit HMAC-SHA-256 über den
 *                  Minutenschritt (`codeStep`); das Handy rechnet ihn **ohne
 *                  Netz** aus seinem QR-Schlüssel, die API prüft ihn
 *   QR-Inhalt      `HK1:<KARTENNR>:<PRÜFCODE>[:G<gutscheinId>]`
 *
 * Die Kartennummer allein reicht für nichts: Stempel und Einlösen verlangen
 * an der Theke eine Verwaltungssitzung **und** einen gültigen Prüfcode.
 *
 * Dazu die Regeln der Buchungen: Stand einer Stempelkarte, Tageslimit,
 * Gültigkeit eines Gutscheins - dieselben Zahlen in Theke, App und Auswertung.
 */

/** Zeichen der Kartennummer: ohne leicht verwechselbare (0/O, 1/I). */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CARD_LENGTH = 6
const CARD_PATTERN = new RegExp(`^[${ALPHABET}]{${CARD_LENGTH}}$`)

/** Ein Prüfcode gilt eine Minute … */
const CODE_STEP_SECONDS = 60
/**
 * … und wird einen Schritt davor/danach angenommen (Uhr des Handys, Weg zur
 * Theke). Review #274: ±1 statt ±2 - drei gültige Codes je Karte statt fünf.
 */
const CODE_WINDOW = 1
/**
 * 6 Ziffern, nicht 8: der Code wird an der Theke auch abgetippt (Kamera ohne
 * HTTPS). Raten bremsen die Sperren je Karte (5/10 Min.) und je Konto (10/Std.,
 * `kundenkarte.service.ts`): ein Konto trifft mit 10 Versuchen je Stunde mit
 * Wahrscheinlichkeit ≈ 10 · 3 / 10^6 = 0,003 % eine Karte.
 */
const CODE_DIGITS = 6

const QR_PREFIX = 'HK1'

// ----------------------------------------------------------------- SHA-256

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]

/** SHA-256 über Bytes (`Uint8Array` oder Array von 0…255) → `Uint8Array(32)`. */
function sha256(bytes) {
  const data = Uint8Array.from(bytes)
  const bitLength = data.length * 8
  const padded = new Uint8Array(((data.length + 9 + 63) >> 6) << 6)
  padded.set(data)
  padded[data.length] = 0x80
  // Länge in Bits, big-endian, in den letzten 8 Bytes (bis 2^53 reicht hier)
  const view = new DataView(padded.buffer)
  view.setUint32(padded.length - 8, Math.floor(bitLength / 0x100000000))
  view.setUint32(padded.length - 4, bitLength >>> 0)

  const h = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
  ]
  const w = new Uint32Array(64)
  const rotr = (x, n) => (x >>> n) | (x << (32 - n))
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4)
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let [a, b, c, d, e, f, g, hh] = h
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const t1 = (hh + S1 + ch + K[i] + w[i]) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const t2 = (S0 + maj) >>> 0
      hh = g
      g = f
      f = e
      e = (d + t1) >>> 0
      d = c
      c = b
      b = a
      a = (t1 + t2) >>> 0
    }
    h[0] = (h[0] + a) >>> 0
    h[1] = (h[1] + b) >>> 0
    h[2] = (h[2] + c) >>> 0
    h[3] = (h[3] + d) >>> 0
    h[4] = (h[4] + e) >>> 0
    h[5] = (h[5] + f) >>> 0
    h[6] = (h[6] + g) >>> 0
    h[7] = (h[7] + hh) >>> 0
  }
  const out = new Uint8Array(32)
  const outView = new DataView(out.buffer)
  h.forEach((value, i) => outView.setUint32(i * 4, value))
  return out
}

/** HMAC-SHA-256 (RFC 2104). */
function hmacSha256(key, message) {
  let k = Uint8Array.from(key)
  if (k.length > 64) k = sha256(k)
  const block = new Uint8Array(64)
  block.set(k)
  const inner = new Uint8Array(64 + message.length)
  const outer = new Uint8Array(64 + 32)
  for (let i = 0; i < 64; i += 1) {
    inner[i] = block[i] ^ 0x36
    outer[i] = block[i] ^ 0x5c
  }
  inner.set(Uint8Array.from(message), 64)
  outer.set(sha256(inner), 64)
  return sha256(outer)
}

// ---------------------------------------------------------- Base64url

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

function bytesToBase64url(bytes) {
  let out = ''
  let i = 0
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]
    out += B64[n >> 18] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63]
  }
  if (i < bytes.length) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8)
    out += B64[n >> 18] + B64[(n >> 12) & 63]
    if (i + 1 < bytes.length) out += B64[(n >> 6) & 63]
  }
  return out
}

/** `null` bei ungültiger Eingabe. */
function base64urlToBytes(text) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text)) return null
  if (text.length % 4 === 1) return null
  const out = []
  let buffer = 0
  let bits = 0
  for (const char of text) {
    buffer = (buffer << 6) | B64.indexOf(char)
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((buffer >> bits) & 0xff)
    }
  }
  return Uint8Array.from(out)
}

// ------------------------------------------------------------ Kartennummer

/** Großbuchstaben, ohne Trennzeichen und Leerraum; `null` wenn ungültig. */
function normalizeCardNumber(value) {
  if (typeof value !== 'string') return null
  const plain = value.toUpperCase().replace(/[\s-]/g, '')
  return CARD_PATTERN.test(plain) ? plain : null
}

/** `K7Q4M2` → `K7Q4-M2` (so steht sie unter dem QR). */
function formatCardNumber(value) {
  const plain = normalizeCardNumber(value)
  return plain ? `${plain.slice(0, 4)}-${plain.slice(4)}` : ''
}

/** Neue Kartennummer aus Zufallsbytes (mindestens 6, je Zeichen eines). */
function cardNumberFromBytes(bytes) {
  let out = ''
  for (let i = 0; i < CARD_LENGTH; i += 1) {
    out += ALPHABET[bytes[i] & (ALPHABET.length - 1)]
  }
  return out
}

// --------------------------------------------------------------- Prüfcode

/** Minutenschritt zu einem Zeitpunkt in ms. */
function codeStep(nowMs) {
  return Math.floor(nowMs / 1000 / CODE_STEP_SECONDS)
}

/** HOTP (RFC 4226) mit SHA-256, 6 Ziffern, als Text mit führenden Nullen. */
function hotp(keyBytes, counter) {
  const message = new Uint8Array(8)
  let rest = counter
  for (let i = 7; i >= 0; i -= 1) {
    message[i] = rest % 256
    rest = Math.floor(rest / 256)
  }
  const digest = hmacSha256(keyBytes, message)
  const offset = digest[digest.length - 1] & 0x0f
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3]
  return String(binary % 10 ** CODE_DIGITS).padStart(CODE_DIGITS, '0')
}

/** Der Prüfcode jetzt (`keyBase64url` = QR-Schlüssel der Karte). */
function currentCode(keyBase64url, nowMs) {
  const key = base64urlToBytes(keyBase64url)
  if (!key || key.length < 16) return null
  return hotp(key, codeStep(nowMs))
}

/** Sekunden, bis der Code wechselt (für die Anzeige „wechselt in …“). */
function secondsUntilNextCode(nowMs) {
  const stepMs = CODE_STEP_SECONDS * 1000
  return Math.ceil((stepMs - (nowMs % stepMs)) / 1000)
}

/** Nur Ziffern, genau sechs; sonst `null`. */
function normalizeCode(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const plain = String(value).replace(/\s/g, '')
  return new RegExp(`^\\d{${CODE_DIGITS}}$`).test(plain) ? plain : null
}

/**
 * Passt `code` zum Schlüssel, im Fenster ±`CODE_WINDOW` Schritte um `nowMs`?
 * Vergleicht alle Schritte (gleich viel Arbeit, egal wo der Treffer liegt).
 */
function verifyCode(keyBytes, code, nowMs) {
  const wanted = normalizeCode(code)
  if (!wanted || !keyBytes || keyBytes.length < 16) return false
  const step = codeStep(nowMs)
  let hit = false
  for (let delta = -CODE_WINDOW; delta <= CODE_WINDOW; delta += 1) {
    const candidate = hotp(keyBytes, step + delta)
    let diff = 0
    for (let i = 0; i < CODE_DIGITS; i += 1) {
      diff |= candidate.charCodeAt(i) ^ wanted.charCodeAt(i)
    }
    if (diff === 0) hit = true
  }
  return hit
}

// -------------------------------------------------------------- QR-Inhalt

/** Der Text im QR-Code. `gutscheinId` nur beim Vollbild eines Gutscheins. */
function buildQrPayload(cardNumber, code, gutscheinId) {
  const card = normalizeCardNumber(cardNumber)
  const checked = normalizeCode(code)
  if (!card || !checked) return null
  const tail =
    Number.isInteger(gutscheinId) && gutscheinId > 0 ? `:G${gutscheinId}` : ''
  return `${QR_PREFIX}:${card}:${checked}${tail}`
}

/**
 * Liest einen gescannten oder eingetippten QR-Inhalt. Ein Hand-Scanner
 * (Tastatur) schickt manchmal Leerraum oder Kleinbuchstaben mit.
 * → `{ ok: true, cardNumber, code, gutscheinId | null }` | `{ ok: false }`
 */
function parseQrPayload(text) {
  if (typeof text !== 'string' || text.length > 64) return { ok: false }
  const parts = text.trim().split(':')
  if (parts.length < 3 || parts.length > 4) return { ok: false }
  if (parts[0].toUpperCase() !== QR_PREFIX) return { ok: false }
  const cardNumber = normalizeCardNumber(parts[1])
  const code = normalizeCode(parts[2])
  if (!cardNumber || !code) return { ok: false }
  let gutscheinId = null
  if (parts.length === 4) {
    const match = /^G([1-9]\d{0,8})$/i.exec(parts[3].trim())
    if (!match) return { ok: false }
    gutscheinId = Number(match[1])
  }
  return { ok: true, cardNumber, code, gutscheinId }
}

// --------------------------------------------------------------- Buchungen

/**
 * Stand einer Stempelkarte aus ihren Buchungen (stornierte zählen nicht):
 * Stempel +n, eingelöste Prämie −ziel.
 */
function cardBalance(bookings) {
  let stand = 0
  for (const b of bookings || []) {
    if (b && !b.storniertAt && Number.isInteger(b.anzahl)) stand += b.anzahl
  }
  // Nicht bei 0 abschneiden (Review #274): ein negativer Stand hieße, dass eine
  // Prämie ohne volle Karte stünde - das verhindert `rueckgaengig`, statt es hier
  // zu verstecken.
  return stand
}

/** Stempel dieser Karte an einem Tag (`date` = `YYYY-MM-DD` in Berlin). */
function stampsOnDay(bookings, date, dayOf) {
  let count = 0
  for (const b of bookings || []) {
    if (
      b &&
      !b.storniertAt &&
      b.art === 'stempel' &&
      dayOf(b.createdAt) === date
    ) {
      count += b.anzahl
    }
  }
  return count
}

/**
 * Wie viele Stempel die Theke jetzt noch geben darf (Tageslimit, und nicht
 * über das volle Feld hinaus - erst die Prämie einlösen).
 */
function stampsAllowedNow(rule, balance, todayStamps) {
  const byDay = Math.max(0, rule.tageslimit - todayStamps)
  const byCard = Math.max(0, rule.stempelZiel - balance)
  return Math.min(byDay, byCard)
}

/** Ist der Gutschein an `date` gültig? `{ ok }` | `{ ok: false, grund }` */
function voucherValidOn(voucher, date) {
  if (!voucher.aktiv) return { ok: false, grund: 'inaktiv' }
  if (voucher.gueltigVon && date < voucher.gueltigVon) {
    return { ok: false, grund: 'noch_nicht' }
  }
  if (voucher.gueltigBis && date > voucher.gueltigBis) {
    return { ok: false, grund: 'abgelaufen' }
  }
  return { ok: true }
}

// ------------------------------------------------------- Eingaben prüfen

const DATE = /^\d{4}-\d{2}-\d{2}$/

function isRealDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false
  const d = new Date(`${value}T12:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

/**
 * C1-Steuerzeichen, Formatzeichen (Bidi, Null-Breite, weiches Trennzeichen,
 * Tag-Zeichen …, aber nicht U+200D) und Zeilen-/Absatztrenner: sie drehen in der
 * Verwaltung Texte um oder verstecken sie (nur Betriebsart `eingang`).
 */
const INVISIBLE_CHARS =
  // alle Formatzeichen (außer U+200D, dem Verbinder in Emoji-Folgen), Zeilen-
  // und Absatztrenner, C1-Steuerzeichen
  /(?!\u200d)[\p{Cf}\p{Zl}\p{Zp}\u0080-\u009f]/gu

function cleanText(value, max, stripInvisible = false) {
  if (typeof value !== 'string') return null
  // Steuerzeichen raus, Leerraum zusammen
  // eslint-disable-next-line no-control-regex
  let text = value.replace(/[\u0000-\u001f\u007f]+/g, ' ')
  if (stripInvisible) text = text.replace(INVISIBLE_CHARS, '')
  text = text.trim()
  if (text.length === 0 || text.length > max) return null
  return text
}

function optionalText(value, max, stripInvisible = false) {
  if (value === undefined || value === null || value === '')
    return { ok: true, value: null }
  const text = cleanText(value, max, stripInvisible)
  return text === null ? { ok: false } : { ok: true, value: text }
}

/**
 * Eine Stempelregel aus dem Formular des Inhabers.
 * → `{ ok: true, value }` | `{ ok: false, message }`
 */
function validateRule(input) {
  const body = input && typeof input === 'object' ? input : {}
  const name = cleanText(body.name, 60)
  if (!name)
    return {
      ok: false,
      message: 'Bitte einen Namen angeben (höchstens 60 Zeichen).',
    }
  const stempelZiel = Number(body.stempelZiel)
  if (!Number.isInteger(stempelZiel) || stempelZiel < 2 || stempelZiel > 20) {
    return { ok: false, message: 'Die Karte braucht 2 bis 20 Stempel.' }
  }
  const tageslimit = Number(body.tageslimit)
  if (!Number.isInteger(tageslimit) || tageslimit < 1 || tageslimit > 10) {
    return {
      ok: false,
      message: 'Das Tageslimit muss zwischen 1 und 10 liegen.',
    }
  }
  const praemie = cleanText(body.praemie, 80)
  if (!praemie)
    return {
      ok: false,
      message: 'Bitte die Prämie angeben (höchstens 80 Zeichen).',
    }
  const beschreibung = optionalText(body.beschreibung, 200)
  const kassenHinweis = optionalText(body.kassenHinweis, 200)
  const stempelHinweis = optionalText(body.stempelHinweis, 200)
  if (!beschreibung.ok || !kassenHinweis.ok || !stempelHinweis.ok) {
    return { ok: false, message: 'Texte bitte höchstens 200 Zeichen.' }
  }
  return {
    ok: true,
    value: {
      name,
      stempelZiel,
      tageslimit,
      praemie,
      beschreibung: beschreibung.value,
      kassenHinweis: kassenHinweis.value,
      stempelHinweis: stempelHinweis.value,
      aktiv: body.aktiv !== false,
    },
  }
}

/** Ein Rabatt-Gutschein (keine Wertgutscheine) aus dem Formular des Inhabers. */
function validateVoucher(input) {
  const body = input && typeof input === 'object' ? input : {}
  const titel = cleanText(body.titel, 80)
  if (!titel)
    return {
      ok: false,
      message: 'Bitte einen Titel angeben (höchstens 80 Zeichen).',
    }
  const wert = cleanText(body.wert, 12)
  if (!wert)
    return {
      ok: false,
      message:
        'Bitte den Rabatt kurz angeben, z. B. „−10 %“ (höchstens 12 Zeichen).',
    }
  if (/€|eur\b/i.test(wert)) {
    return {
      ok: false,
      message: 'Nur Rabatt-Gutscheine: bitte keinen Geldbetrag als Wert.',
    }
  }
  const bedingung = optionalText(body.bedingung, 200)
  const kassenHinweis = optionalText(body.kassenHinweis, 200)
  if (!bedingung.ok || !kassenHinweis.ok) {
    return { ok: false, message: 'Texte bitte höchstens 200 Zeichen.' }
  }
  const gueltigVon = body.gueltigVon ? String(body.gueltigVon) : null
  const gueltigBis = body.gueltigBis ? String(body.gueltigBis) : null
  if (
    (gueltigVon && !isRealDate(gueltigVon)) ||
    (gueltigBis && !isRealDate(gueltigBis))
  ) {
    return { ok: false, message: 'Bitte gültige Daten angeben (JJJJ-MM-TT).' }
  }
  if (!gueltigBis)
    return { ok: false, message: 'Bitte angeben, bis wann der Gutschein gilt.' }
  if (gueltigVon && gueltigVon > gueltigBis) {
    return { ok: false, message: '„Gültig ab“ liegt nach „gültig bis“.' }
  }
  return {
    ok: true,
    value: {
      titel,
      wert,
      bedingung: bedingung.value,
      kassenHinweis: kassenHinweis.value,
      gueltigVon,
      gueltigBis,
      aktiv: body.aktiv !== false,
    },
  }
}

// ------------------------------------------------- Bestellung aus der App

const APP_ORDER_MAX_ITEMS = 30
/**
 * Gegen Eingang-Spam (Review #274): höchstens 3 offene (`neu`) App-Bestellungen
 * je Karte und 30 offene insgesamt - darüber nimmt die API nichts an, bis die
 * Theke den Eingang abgearbeitet hat (Hinweis auf „Heute“).
 */
const APP_ORDER_MAX_OPEN_PER_CARD = 3
const APP_ORDER_MAX_OPEN_TOTAL = 30
const APP_ORDER_MAX_QTY = 20
const APP_ORDER_MAX_DAYS = 14
/** Vorlauf am selben Tag (wie der Warenkorb der Webseite). */
const APP_ORDER_LEAD_MINUTES = 60
const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function minutesOf(time) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
}

/** `produktId` auf der Box, wenn der Artikel nicht (mehr) im Katalog steht. */
const PRODUCT_ID = /^[A-Za-z0-9_-]{1,64}$/

/**
 * Fehlercodes von `validateAppOrder` (`code` in jedem Fehler und Problem).
 * **hart** = Form falsch, die Bestellung ist nicht lesbar; **weich** = die Lage
 * hat sich geändert, ein Mensch entscheidet (nur in der Betriebsart `eingang`).
 */
const APP_ORDER_CODES = Object.freeze({
  hart: Object.freeze([
    'bestell_id',
    'positionen_leer',
    'positionen_zu_viele',
    'positionen_typ',
    'produkt_id',
    'menge',
    'menge_summe',
    'abholtag_ungueltig',
    'abholzeit_ungueltig',
    'name',
    'telefon',
    'anmerkung',
    // nur außerhalb der Betriebsart `eingang` hart:
    'produkt_unbekannt',
    'abholtag_vergangenheit',
    'abholtag_zu_weit',
    'tag_geschlossen',
    'abholzeit_ausserhalb',
    'vorlauf',
  ]),
  weich: Object.freeze([
    'produkt_unbekannt',
    'abholtag_vergangenheit',
    'abholtag_zu_weit',
    'tag_geschlossen',
    'abholzeit_ausserhalb',
    'vorlauf',
  ]),
})

/**
 * Bestellung aus der Kunden-App prüfen (TASK-105). Sie landet danach im
 * Eingang der Verwaltung und zählt erst nach „Übernehmen“.
 *
 * `ctx`: `products` (`[{ id, name, price }]` aus dem freigegebenen hq-Stand),
 * `today` / `nowTime` in Berlin, `hoursOn(date)` → `{ opens, closes }` | `null`.
 * → `{ ok: true, order }` | `{ ok: false, field, code, message }`
 *
 * **Betriebsart `eingang`** (`ctx.betriebsart === 'eingang'`, die Box beim
 * Abholen von der VM, TASK-111 §4.6):
 * - **Weiche** Probleme (Artikel nicht im Katalog, Vergangenheit, zu weit
 *   voraus, Tag geschlossen, Zeit außerhalb der Öffnungszeit, Vorlauf) brechen
 *   nicht ab: sie stehen in `probleme: [{ code, field, message }]`, der Artikel
 *   heißt dann „Artikel <produktId> (nicht im Sortiment)“ (Preis `null`).
 * - **Harte** Fehler (Form) brechen wie sonst ab.
 * - `cleanText` entfernt zusätzlich C1-, Bidi- und Null-Breite-Zeichen aus
 *   Name und Anmerkung.
 * → `{ ok: true, order, probleme }` | `{ ok: false, field, code, message }`
 */
function validateAppOrder(input, ctx) {
  const eingang = ctx.betriebsart === 'eingang'
  const body =
    input && typeof input === 'object' && !Array.isArray(input) ? input : {}
  const bad = (field, message, code) => ({ ok: false, field, code, message })
  const probleme = []
  const soft = (field, message, code) => {
    probleme.push({ code, field, message })
  }
  const clientId = typeof body.bestellId === 'string' ? body.bestellId : ''
  if (!CLIENT_ID.test(clientId))
    return bad(
      'bestellId',
      'Die Bestellung hat keine gültige Kennung.',
      'bestell_id'
    )

  if (!Array.isArray(body.positionen) || body.positionen.length === 0) {
    return bad('positionen', 'Der Warenkorb ist leer.', 'positionen_leer')
  }
  if (body.positionen.length > APP_ORDER_MAX_ITEMS) {
    return bad(
      'positionen',
      `Höchstens ${APP_ORDER_MAX_ITEMS} Positionen je Bestellung.`,
      'positionen_zu_viele'
    )
  }
  const byId = new Map((ctx.products || []).map((p) => [String(p.id), p]))
  const merged = new Map()
  for (const raw of body.positionen) {
    const item = raw && typeof raw === 'object' ? raw : {}
    if (eingang && (!raw || typeof raw !== 'object' || Array.isArray(raw))) {
      return bad(
        'positionen',
        'Eine Position ist nicht lesbar.',
        'positionen_typ'
      )
    }
    let product = byId.get(String(item.produktId))
    if (!product) {
      if (!eingang) {
        return bad(
          'positionen',
          'Ein Artikel ist nicht (mehr) bestellbar. Bitte den Warenkorb prüfen.',
          'produkt_unbekannt'
        )
      }
      if (
        typeof item.produktId !== 'string' ||
        !PRODUCT_ID.test(item.produktId)
      ) {
        return bad(
          'positionen',
          'Eine Position hat keine gültige Artikelkennung.',
          'produkt_id'
        )
      }
      product = {
        id: item.produktId,
        name: `Artikel ${item.produktId} (nicht im Sortiment)`,
        price: null,
      }
      if (!probleme.some((p) => p.code === 'produkt_unbekannt')) {
        soft(
          'positionen',
          'Mindestens ein Artikel steht nicht (mehr) im Sortiment.',
          'produkt_unbekannt'
        )
      }
    }
    const quantity = Number(item.menge)
    if (
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > APP_ORDER_MAX_QTY
    ) {
      return bad(
        'positionen',
        `Bitte je Artikel 1 bis ${APP_ORDER_MAX_QTY} Stück.`,
        'menge'
      )
    }
    const total = (merged.get(product.id)?.quantity ?? 0) + quantity
    if (total > APP_ORDER_MAX_QTY) {
      return bad(
        'positionen',
        `Bitte je Artikel höchstens ${APP_ORDER_MAX_QTY} Stück.`,
        'menge_summe'
      )
    }
    merged.set(product.id, { product, quantity: total })
  }

  const date = typeof body.abholtag === 'string' ? body.abholtag : ''
  if (!isRealDate(date))
    return bad('abholtag', 'Bitte einen Abholtag wählen.', 'abholtag_ungueltig')
  const time = typeof body.abholzeit === 'string' ? body.abholzeit : ''
  if (eingang && !TIME.test(time)) {
    return bad(
      'abholzeit',
      'Bitte eine Abholzeit wählen.',
      'abholzeit_ungueltig'
    )
  }
  if (date < ctx.today) {
    const message = 'Der Abholtag liegt in der Vergangenheit.'
    if (!eingang) return bad('abholtag', message, 'abholtag_vergangenheit')
    soft('abholtag', message, 'abholtag_vergangenheit')
  } else {
    if (date > addDays(ctx.today, APP_ORDER_MAX_DAYS)) {
      const message = `Vorbestellen geht höchstens ${APP_ORDER_MAX_DAYS} Tage im Voraus.`
      if (!eingang) return bad('abholtag', message, 'abholtag_zu_weit')
      soft('abholtag', message, 'abholtag_zu_weit')
    }
    const hours = ctx.hoursOn(date)
    if (!hours) {
      const message = 'An diesem Tag ist die Bäckerei geschlossen.'
      if (!eingang) return bad('abholtag', message, 'tag_geschlossen')
      soft('abholtag', message, 'tag_geschlossen')
    } else {
      if (!TIME.test(time))
        return bad(
          'abholzeit',
          'Bitte eine Abholzeit wählen.',
          'abholzeit_ungueltig'
        )
      if (time < hours.opens || time >= hours.closes) {
        const message = `Abholung an diesem Tag von ${hours.opens} bis ${hours.closes} Uhr.`
        if (!eingang) return bad('abholzeit', message, 'abholzeit_ausserhalb')
        soft('abholzeit', message, 'abholzeit_ausserhalb')
      } else if (
        date === ctx.today &&
        minutesOf(time) < minutesOf(ctx.nowTime) + APP_ORDER_LEAD_MINUTES
      ) {
        const message = `Für heute brauchen wir ${APP_ORDER_LEAD_MINUTES} Minuten Vorlauf.`
        if (!eingang) return bad('abholzeit', message, 'vorlauf')
        soft('abholzeit', message, 'vorlauf')
      }
    }
  }

  const name = cleanText(body.name, 80, eingang)
  if (!name || name.length < 2)
    return bad('name', 'Bitte Ihren Namen angeben.', 'name')
  const phoneRaw = typeof body.telefon === 'string' ? body.telefon.trim() : ''
  const digits = phoneRaw.replace(/\D/g, '')
  if (!/^\+?[0-9 ()/-]{6,24}$/.test(phoneRaw) || digits.length < 6) {
    return bad(
      'telefon',
      'Bitte eine Telefonnummer angeben, unter der wir Sie erreichen.',
      'telefon'
    )
  }
  const note = optionalText(body.anmerkung, 300, eingang)
  if (!note.ok)
    return bad(
      'anmerkung',
      'Die Anmerkung ist zu lang (höchstens 300 Zeichen).',
      'anmerkung'
    )

  const items = [...merged.values()].map(({ product, quantity }) => ({
    productId: String(product.id),
    name: String(product.name),
    quantity,
    price: typeof product.price === 'number' ? product.price : null,
  }))
  const priced = items.every((i) => i.price !== null)
  const estimate = priced
    ? Math.round(
        items.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100
      ) / 100
    : null
  const result = {
    ok: true,
    order: {
      clientId,
      items,
      pickupDate: date,
      pickupTime: time,
      name,
      phone: (phoneRaw.startsWith('+') ? '+' : '') + digits,
      note: note.value,
      estimate,
    },
  }
  if (eingang) result.probleme = probleme
  return result
}

// ------------------------------------------- Stand ohne Datenbank (TASK-111)

/** Karten, die mit diesem Buchstaben beginnen, gibt die Box aus (Stufe 2). */
const BOX_CARD_PREFIX = 'Z'

/**
 * Wer hat die Karte ausgegeben? `Z…` = die Box (Theke), alles andere die VM.
 * Die VM zieht nie `Z…`, so gibt es keine Doppelvergabe. Ungültige Nummern → `null`.
 */
function kartenHerkunft(cardNumber) {
  const plain = normalizeCardNumber(cardNumber)
  if (!plain) return null
  return plain.startsWith(BOX_CARD_PREFIX) ? 'box' : 'vm'
}

const BERLIN_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** `YYYY-MM-DD` in Berlin zu einem Zeitpunkt (`Date` oder ISO-Text). */
function berlinDay(at) {
  return BERLIN_DAY.format(at instanceof Date ? at : new Date(at))
}

function isoOf(at) {
  return (at instanceof Date ? at : new Date(at)).toISOString()
}

/**
 * Der Zustand einer Karte für die VM, aus den Daten der Box (dieselbe
 * Rechnung wie früher `KundenkarteService.stand()`).
 *
 * - `regeln`: die **aktiven** Stempelregeln (`{ id, name, … }`), aufsteigend nach `id`
 * - `gutscheine`: die aktiven, noch nicht abgelaufenen (`{ id, titel }`)
 * - `buchungen`: alle Buchungen der Karte, **neueste zuerst**
 *   (`{ art, anzahl, regelId, gutscheinId, createdAt, storniertAt }`)
 * → `{ stempel: [{ regelId, stand }], eingeloest: [{ gutscheinId, am }],
 *      verlauf: [{ art, anzahl, am, text }] }` (Verlauf: die letzten 10)
 */
function zustandAusBuchungen(regeln, gutscheine, buchungen) {
  const rules = regeln || []
  const vouchers = Array.isArray(gutscheine) ? gutscheine : []
  const list = buchungen || []
  const stempel = rules.map((r) => ({
    regelId: r.id,
    stand: cardBalance(list.filter((b) => b && b.regelId === r.id)),
  }))
  const redeemed = new Map()
  for (const b of list) {
    if (b && b.art === 'gutschein' && !b.storniertAt && b.gutscheinId) {
      redeemed.set(b.gutscheinId, berlinDay(b.createdAt))
    }
  }
  const eingeloest = [...redeemed].map(([gutscheinId, am]) => ({
    gutscheinId,
    am,
  }))
  const regelName = new Map(rules.map((r) => [r.id, r.name]))
  const gutscheinName = new Map(vouchers.map((g) => [g.id, g.titel]))
  const verlauf = list
    .filter((b) => b && !b.storniertAt)
    .slice(0, 10)
    .map((b) => ({
      art: b.art,
      anzahl: b.anzahl,
      am: isoOf(b.createdAt),
      text:
        b.art === 'stempel'
          ? `${b.anzahl} Stempel`
          : b.art === 'praemie'
          ? `Prämie eingelöst${
              b.regelId && regelName.has(b.regelId)
                ? ` (${regelName.get(b.regelId)})`
                : ''
            }`
          : `Gutschein eingelöst${
              b.gutscheinId && gutscheinName.has(b.gutscheinId)
                ? `: ${gutscheinName.get(b.gutscheinId)}`
                : ''
            }`,
    }))
  return { stempel, eingeloest, verlauf }
}

/**
 * Die Ansicht der App aus dem Snapshot `kundenkarte` der Box und dem Zustand
 * der Karte - genau das heutige `KundenStandDto` von `GET /kunde/karte`
 * **ohne** `kartennummer` und `qrSchluessel` (die kennt nur die VM); `stand` ist
 * dabei.
 *
 * - `snapshot`: `{ regeln: [{ id, name, beschreibung, stempelZiel, tageslimit,
 *   praemie }], gutscheine: [{ id, titel, wert, bedingung, gueltigVon, gueltigBis }] }`
 * - `zustand`: Ergebnis von `zustandAusBuchungen` (Regeln ohne Eintrag: Stand 0)
 * - `heute`: `YYYY-MM-DD` in Berlin; abgelaufene Gutscheine fallen weg
 * - `optionen.erstelltAt` (**Pflicht**) / `optionen.bestaetigtAt`: `stand` ist der
 *   Zeitpunkt der letzten Bestätigung der Box, sonst `erstelltAt` der Karte -
 *   **nie `null`, nie `undefined`** (die App rechnet `new Date(stand)`); fehlt
 *   `erstelltAt` (und `bestaetigtAt`), wirft die Funktion.
 */
function composeStand(snapshot, zustand, heute, optionen) {
  const created = optionen && optionen.erstelltAt
  if (!created || Number.isNaN(new Date(created).getTime()))
    throw new TypeError('optionen.erstelltAt ist Pflicht (stand ist nie leer)')
  const confirmed = optionen.bestaetigtAt
  const time = new Date(
    confirmed && !Number.isNaN(new Date(confirmed).getTime())
      ? confirmed
      : created
  )
  const standAt = time.toISOString()
  const snap = snapshot || {}
  const state = zustand || {}
  const balance = new Map(
    (state.stempel || []).map((s) => [s.regelId, s.stand])
  )
  const redeemed = new Map(
    (state.eingeloest || []).map((e) => [e.gutscheinId, e.am])
  )
  const karten = [...(snap.regeln || [])]
    .sort((a, b) => a.id - b.id)
    .map((r) => {
      const stand = balance.get(r.id) ?? 0
      return {
        regelId: r.id,
        name: r.name,
        beschreibung: r.beschreibung ?? null,
        stempelZiel: r.stempelZiel,
        tageslimit: r.tageslimit,
        praemie: r.praemie,
        stand,
        praemieBereit: stand >= r.stempelZiel,
      }
    })
  const gutscheine = (snap.gutscheine || [])
    .filter((g) => g.gueltigBis >= heute)
    .sort((a, b) =>
      a.gueltigBis < b.gueltigBis
        ? -1
        : a.gueltigBis > b.gueltigBis
        ? 1
        : a.id - b.id
    )
    .map((g) => ({
      id: g.id,
      titel: g.titel,
      wert: g.wert,
      bedingung: g.bedingung ?? null,
      gueltigVon: g.gueltigVon ?? null,
      gueltigBis: g.gueltigBis,
      eingeloestAm: redeemed.get(g.id) ?? null,
    }))
  const out = {
    karten,
    gutscheine,
    verlauf: [...(state.verlauf || [])],
    stand: standAt,
  }
  return out
}

/** Was die App zu einer Bestellung anzeigt (aus dem Stand im Eingang). */
function appOrderStatus(entry) {
  if (entry.status === 'uebernommen') return 'bestaetigt'
  if (entry.status === 'verworfen') return 'abgelehnt'
  return entry.appRueckfrage ? 'rueckfrage' : 'eingegangen'
}

module.exports = {
  APP_ORDER_MAX_ITEMS,
  APP_ORDER_MAX_QTY,
  APP_ORDER_MAX_DAYS,
  APP_ORDER_LEAD_MINUTES,
  APP_ORDER_MAX_OPEN_PER_CARD,
  APP_ORDER_MAX_OPEN_TOTAL,
  addDays,
  validateAppOrder,
  appOrderStatus,
  APP_ORDER_CODES,
  BOX_CARD_PREFIX,
  kartenHerkunft,
  berlinDay,
  zustandAusBuchungen,
  composeStand,
  ALPHABET,
  CARD_LENGTH,
  CODE_STEP_SECONDS,
  CODE_WINDOW,
  CODE_DIGITS,
  QR_PREFIX,
  sha256,
  hmacSha256,
  bytesToBase64url,
  base64urlToBytes,
  normalizeCardNumber,
  formatCardNumber,
  cardNumberFromBytes,
  codeStep,
  hotp,
  currentCode,
  secondsUntilNextCode,
  normalizeCode,
  verifyCode,
  buildQrPayload,
  parseQrPayload,
  cardBalance,
  stampsOnDay,
  stampsAllowedNow,
  voucherValidOn,
  isRealDate,
  validateRule,
  validateVoucher,
}
