/**
 * WhatsApp-Antworten an Kunden (TASK-094) - die reinen Regeln, **einmal**:
 * Schutzregeln für Texte, Prüfung der Kennungen vom Empfänger und die
 * Öffnungszeiten für die Reaktionen 💤 / 👀.
 *
 * Abhängigkeitsfreies CommonJS (Konvention der `*.core.js`). Kein I/O, kein
 * Zugriff auf die Uhr: `now` kommt von außen.
 */

'use strict'

/** Reaktionen: 💤 außerhalb der Öffnungszeit, 👀 gesehen, ✅ übernommen. */
const REACTION_CLOSED = '💤'
const REACTION_OPEN = '👀'
const REACTION_DONE = '✅'
const REACTIONS = Object.freeze([REACTION_CLOSED, REACTION_OPEN, REACTION_DONE])

/** Längster Text, den die Verwaltung sendet (Zeichen). */
const MAX_TEXT_LENGTH = 1000

/** Schutzregeln (Vertrag, Abschnitt 2). Zeiträume in Millisekunden. */
const LIMITS = Object.freeze({
  textsPerChatPerDay: 5,
  textsPerHour: 20,
  textsPerDay: 60,
  reactionsPerDay: 100,
  /** Der Chat muss in diesem Zeitraum selbst geschrieben haben. */
  chatActiveMs: 7 * 24 * 60 * 60 * 1000,
  hourMs: 60 * 60 * 1000,
  dayMs: 24 * 60 * 60 * 1000,
  /** Wie lange ein ausgegebener Auftrag „in Arbeit“ bleibt. */
  leaseMs: 2 * 60 * 1000,
  /** Nach so vielen Ausgaben ohne „gesendet“ bleibt der Auftrag `fehler`. */
  maxAttempts: 5,
  /** Zurückgestellte Aufträge (limit_*) geben nach so langer Zeit auf. */
  postponeMaxMs: 48 * 60 * 60 * 1000,
  /** Aufträge je Abruf. */
  batch: 10,
})

// ---------------------------------------------------------------- Links

/**
 * Links (mit dem Empfänger abgestimmt, fail-safe): `http(s)://`, `www.`,
 * `wa.me`, oder ein Buchstabe/eine Ziffer/ein Bindestrich direkt vor einem
 * Punkt und danach mindestens zwei Buchstaben (`shop.dev`, `bit.do/x`).
 * „Danke.Es“ wird dabei bewusst mit abgelehnt; „z.B. morgen“, „2.50 €“ und
 * „Nr. W-AB23“ gehen durch.
 */
const LINK_PATTERNS = [
  /(https?:\/\/|www\.|wa\.me)/i,
  /[\p{L}\p{N}-]\.\p{L}{2,}/u,
]

/** Enthält der Text einen Link (auch ohne `http`)? */
function containsLink(text) {
  if (typeof text !== 'string') return false
  // Zero-Width- und weiche Trennzeichen entfernen, die einen Link tarnen.
  const plain = text.replace(/[\u200b-\u200d\u2060\u00ad\ufeff]/g, '')
  return LINK_PATTERNS.some((re) => re.test(plain))
}

/**
 * Prüft einen Text, den die Verwaltung senden will. Rückgabe `{ ok, text }`
 * (getrimmt) oder `{ ok: false, error, message }` (deutsch).
 */
function validateReplyText(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    return {
      ok: false,
      error: 'invalid_text',
      message: 'Bitte einen Text eingeben.',
    }
  }
  const text = value.replace(/\r\n?/g, '\n').trim()
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
    return {
      ok: false,
      error: 'invalid_text',
      message: 'Der Text enthält unzulässige Steuerzeichen.',
    }
  }
  if ([...text].length > MAX_TEXT_LENGTH) {
    return {
      ok: false,
      error: 'text_too_long',
      message: `Der Text ist zu lang (höchstens ${MAX_TEXT_LENGTH} Zeichen).`,
    }
  }
  if (containsLink(text)) {
    return {
      ok: false,
      error: 'link_not_allowed',
      message:
        'Bitte keine Links oder Web-Adressen; nach einem Punkt bitte ein Leerzeichen.',
    }
  }
  return { ok: true, text }
}

// -------------------------------------------------------- Kennungen (JID)

/** Einzelchat: `…@s.whatsapp.net` oder `…@lid` (keine Gruppe, kein Status). */
const CHAT_JID = /^[0-9A-Za-z._:-]{1,100}@(?:s\.whatsapp\.net|lid)$/

/** Die Kennung eines Einzelchats oder `null` (Gruppe, Status, Unbekanntes). */
function normalizeChatJid(value) {
  if (typeof value !== 'string') return null
  const jid = value.trim()
  return CHAT_JID.test(jid) ? jid : null
}

/** `{ id, remoteJid, participant? }` oder `null`, wenn etwas nicht stimmt. */
function normalizeMessageKey(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const id = typeof value.id === 'string' ? value.id.trim() : ''
  const remoteJid =
    typeof value.remoteJid === 'string' ? value.remoteJid.trim() : ''
  if (!id || id.length > 255 || !remoteJid || remoteJid.length > 128) {
    return null
  }
  const key = { id, remoteJid }
  if (value.participant !== undefined && value.participant !== null) {
    if (
      typeof value.participant !== 'string' ||
      value.participant.length > 128
    ) {
      return null
    }
    key.participant = value.participant
  }
  return key
}

// ------------------------------------------------------- Öffnungszeiten

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

/**
 * Prüft die Einstellung: `{ "1": null | { opens, closes }, …, "7": … }`
 * (ISO-Wochentag, 1 = Montag). Fehlende Tage zählen als geschlossen. Rückgabe
 * `{ ok, hours }` mit allen sieben Tagen oder `{ ok: false, message }`.
 */
function normalizeOpeningHours(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, message: 'Die Öffnungszeiten müssen ein Objekt sein.' }
  }
  const hours = {}
  for (const key of Object.keys(input)) {
    if (!/^[1-7]$/.test(key)) {
      return { ok: false, message: `Unbekannter Wochentag „${key}“.` }
    }
  }
  for (let weekday = 1; weekday <= 7; weekday += 1) {
    const day = input[weekday]
    if (day === undefined || day === null) {
      hours[weekday] = null
      continue
    }
    if (
      typeof day !== 'object' ||
      typeof day.opens !== 'string' ||
      typeof day.closes !== 'string' ||
      !TIME.test(day.opens) ||
      !TIME.test(day.closes)
    ) {
      return {
        ok: false,
        message: 'Zeiten bitte als HH:MM angeben (z. B. 05:30).',
      }
    }
    if (day.opens >= day.closes) {
      return {
        ok: false,
        message: 'Die Öffnung muss vor dem Schließen liegen.',
      }
    }
    hours[weekday] = { opens: day.opens, closes: day.closes }
  }
  return { ok: true, hours }
}

/** Datum, Uhrzeit und ISO-Wochentag in Europa/Berlin (der Server läuft in UTC). */
function berlinParts(now) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const get = (type) => parts.find((p) => p.type === type).value
  const date = `${get('year')}-${get('month')}-${get('day')}`
  const day = new Date(`${date}T12:00:00Z`).getUTCDay()
  return {
    date,
    time: `${get('hour')}:${get('minute')}`,
    weekday: day === 0 ? 7 : day,
  }
}

/**
 * Ist jetzt geöffnet? `hours` = geprüfte Einstellung oder `null` (nicht
 * eingerichtet → immer „offen“, also 👀). `dayClosed` kommt aus dem
 * Bäckereikalender (Ruhetag, Feiertag, geschlossener Tag): ein geschlossener
 * Tag ist nie offen, auch wenn die Tabelle Zeiten hat.
 */
function isOpenAt(hours, now, dayClosed) {
  if (!hours) return true
  const { time, weekday } = berlinParts(now)
  if (dayClosed) return false
  const window = hours[weekday]
  return Boolean(window) && time >= window.opens && time < window.closes
}

/**
 * Der nächste Zeitpunkt (nach `now`), zu dem es in Berlin `hour`:00 Uhr ist.
 * Sommerzeit-fest: Viertelstunden-Schritte, höchstens 2 Tage.
 */
function nextBerlinHour(now, hour) {
  const wanted = `${String(hour).padStart(2, '0')}:00`
  const step = 15 * 60 * 1000
  let t = Math.floor(now.getTime() / step) * step + step
  for (let i = 0; i < 200; i += 1, t += step) {
    if (berlinParts(new Date(t)).time === wanted) return new Date(t)
  }
  return new Date(now.getTime() + 24 * 3600 * 1000)
}

module.exports = {
  REACTION_CLOSED,
  REACTION_OPEN,
  REACTION_DONE,
  REACTIONS,
  MAX_TEXT_LENGTH,
  LIMITS,
  containsLink,
  validateReplyText,
  normalizeChatJid,
  normalizeMessageKey,
  normalizeOpeningHours,
  berlinParts,
  nextBerlinHour,
  isOpenAt,
}
