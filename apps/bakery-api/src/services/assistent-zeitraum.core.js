'use strict'

/**
 * Zeiträume für den Assistenten (TASK-096). Das Modell rechnet **nie** mit
 * Daten: es nennt einen Alias („gestern“, „letzte_woche“) oder ein Datum, und
 * dieser Kalender macht daraus von/bis. Im Probelauf lieferte das Modell ohne
 * Nachdenken in 2 von 11 Fällen das falsche Jahr - darum steht das Jahr nie in
 * seiner Hand: Datumsangaben ohne Jahr (`tag_monat: "24.12."`) löst der Kalender
 * auf, ein ausdrückliches Datum muss nahe an „heute“ liegen.
 *
 * Abhängigkeitsfrei. Wochen laufen Montag bis Sonntag (ISO).
 */

const WEEKDAYS = [
  'Sonntag',
  'Montag',
  'Dienstag',
  'Mittwoch',
  'Donnerstag',
  'Freitag',
  'Samstag',
]

const ALIASES = Object.freeze([
  'heute',
  'gestern',
  'vorgestern',
  'morgen',
  'uebermorgen',
  'diese_woche',
  'letzte_woche',
  'naechste_woche',
  'dieser_monat',
  'letzter_monat',
  'naechster_monat',
  'letzte_7_tage',
  'letzte_30_tage',
])

/** Wie weit ein ausdrücklich genanntes Datum von heute entfernt sein darf. */
const MAX_DISTANCE_DAYS = 200

function isRealDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  )
}

function toDate(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

function fromDate(date) {
  return date.toISOString().slice(0, 10)
}

function addDays(iso, days) {
  const date = toDate(iso)
  date.setUTCDate(date.getUTCDate() + days)
  return fromDate(date)
}

function diffDays(a, b) {
  return Math.round((toDate(a) - toDate(b)) / 86400000)
}

function weekdayName(iso) {
  return WEEKDAYS[toDate(iso).getUTCDay()]
}

/** Montag der Woche von `iso`. */
function weekStart(iso) {
  const day = toDate(iso).getUTCDay() // 0 = Sonntag
  return addDays(iso, -((day + 6) % 7))
}

function monthBounds(year, month) {
  const from = `${String(year).padStart(4, '0')}-${String(month).padStart(
    2,
    '0'
  )}-01`
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return {
    von: from,
    bis: `${from.slice(0, 8)}${String(last).padStart(2, '0')}`,
  }
}

function germanDate(iso) {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
}

function describe(von, bis) {
  if (von === bis) return `${weekdayName(von)}, ${germanDate(von)}`
  return `${germanDate(von)} bis ${germanDate(bis)}`
}

function result(art, von, bis, extra = {}) {
  return {
    ok: true,
    art,
    von,
    bis,
    tage: diffDays(bis, von) + 1,
    wochentag: von === bis ? weekdayName(von) : null,
    beschreibung: describe(von, bis),
    ...extra,
  }
}

/** Wie weit nach vorn ein Datum ohne Jahr bei vorausschauenden Fragen reichen darf. */
const MAX_FUTURE_DAYS = 60

/**
 * Das Datum zu „TT.MM.“ / „TT.MM“. `null` bei einem Datum, das es nie gibt
 * (31.04.). Die Richtung bestimmt das Jahr:
 *   `past` (Standard für alles, was schon passiert ist: Kasse, Backzettel, Rest,
 *     Abgleich): das jüngste Datum **nicht nach heute** - am 15.12. ist „10.01.“
 *     der 10.01. dieses Jahres, am 05.01. ist „28.12.“ der des Vorjahres.
 *   `future` (Vorbestellungen, Dienstplan): das nächste Datum **ab heute**, aber
 *     nur bis `MAX_FUTURE_DAYS` voraus; liegt es weiter weg, gilt das jüngste
 *     vergangene.
 *   `nearest`: das Jahr, in dem es heute am nächsten liegt.
 */
function resolveDayMonth(text, today, direction = 'nearest') {
  const match = /^\s*(\d{1,2})\.\s*(\d{1,2})\.?\s*$/.exec(String(text))
  if (!match) return null
  const day = Number(match[1])
  const month = Number(match[2])
  const year = Number(today.slice(0, 4))
  const candidates = []
  for (const y of [year - 4, year - 3, year - 2, year - 1, year, year + 1]) {
    const iso = `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(
      2,
      '0'
    )}`
    if (isRealDate(iso)) candidates.push({ iso, delta: diffDays(iso, today) })
  }
  if (candidates.length === 0) return null
  const lastPast = () =>
    candidates.filter((c) => c.delta <= 0).sort((x, y) => y.delta - x.delta)[0]
  if (direction === 'past') return (lastPast() || candidates[0]).iso
  if (direction === 'future') {
    const next = candidates
      .filter((c) => c.delta >= 0)
      .sort((x, y) => x.delta - y.delta)[0]
    if (next && next.delta <= MAX_FUTURE_DAYS) return next.iso
    return (lastPast() || next).iso
  }
  return candidates.sort((x, y) => Math.abs(x.delta) - Math.abs(y.delta))[0].iso
}

/** Der Monat von `iso`, um `months` Monate verschoben, mit vollen Monatsgrenzen. */
function shiftMonth(iso, months) {
  const total = Number(iso.slice(0, 4)) * 12 + (Number(iso.slice(5, 7)) - 1)
  const moved = total + months
  return monthBounds(Math.floor(moved / 12), (moved % 12) + 1)
}

/**
 * Der Vergleichszeitraum `b` zu `a` (`{ art, von, bis }`):
 *   `eine_woche_frueher` - 7 Tage früher (jeder Zeitraum);
 *   `vorperiode`         - Monat: der Kalendermonat davor; sonst gleich lang davor;
 *   `ein_jahr_frueher`   - Monat: derselbe Monat im Vorjahr (volle Grenzen, auch
 *                          Februar im Schaltjahr); sonst 364 Tage (gleicher Wochentag).
 * `null` bei unbekannter Verschiebung.
 */
function shiftRange(a, verschiebung) {
  if (verschiebung === 'eine_woche_frueher')
    return { von: addDays(a.von, -7), bis: addDays(a.bis, -7) }
  if (a.art === 'monat') {
    if (verschiebung === 'vorperiode') return shiftMonth(a.von, -1)
    if (verschiebung === 'ein_jahr_frueher') return shiftMonth(a.von, -12)
    return null
  }
  if (verschiebung === 'ein_jahr_frueher')
    return { von: addDays(a.von, -364), bis: addDays(a.bis, -364) }
  if (verschiebung === 'vorperiode') {
    const length = diffDays(a.bis, a.von) + 1
    return { von: addDays(a.von, -length), bis: addDays(a.von, -1) }
  }
  return null
}

/**
 * Löst eine Zeitangabe auf. `spec`: genau eines von
 *   `zeitraum` (Alias aus `ALIASES`), `datum` (JJJJ-MM-TT, höchstens
 *   `MAX_DISTANCE_DAYS` von heute), `tag_monat` („24.12.“; Jahr nach `direction`,
 * siehe `resolveDayMonth`).
 * `{ ok: true, art, von, bis, tage, wochentag, beschreibung, alias? }` oder
 * `{ ok: false, reason, message }` (deutsche Meldung für das Modell).
 */
function resolveZeitraum(spec, today, direction = 'nearest') {
  if (!isRealDate(today)) throw new Error('today muss JJJJ-MM-TT sein')
  const given = [spec?.zeitraum, spec?.datum, spec?.tag_monat].filter(
    (value) => value !== undefined && value !== null && value !== ''
  )
  if (given.length === 0)
    return {
      ok: false,
      reason: 'missing',
      message:
        'Es fehlt die Zeitangabe: bitte "zeitraum", "datum" oder "tag_monat" angeben.',
    }
  if (given.length > 1)
    return {
      ok: false,
      reason: 'ambiguous',
      message:
        'Bitte nur eine Zeitangabe machen: "zeitraum", "datum" oder "tag_monat".',
    }

  if (
    spec.zeitraum !== undefined &&
    spec.zeitraum !== null &&
    spec.zeitraum !== ''
  ) {
    const alias = String(spec.zeitraum)
    const year = Number(today.slice(0, 4))
    const month = Number(today.slice(5, 7))
    switch (alias) {
      case 'heute':
        return result('tag', today, today, { alias })
      case 'gestern':
        return result('tag', addDays(today, -1), addDays(today, -1), { alias })
      case 'vorgestern':
        return result('tag', addDays(today, -2), addDays(today, -2), { alias })
      case 'morgen':
        return result('tag', addDays(today, 1), addDays(today, 1), { alias })
      case 'uebermorgen':
        return result('tag', addDays(today, 2), addDays(today, 2), { alias })
      case 'diese_woche': {
        const von = weekStart(today)
        return result('woche', von, addDays(von, 6), { alias })
      }
      case 'letzte_woche': {
        const von = addDays(weekStart(today), -7)
        return result('woche', von, addDays(von, 6), { alias })
      }
      case 'naechste_woche': {
        const von = addDays(weekStart(today), 7)
        return result('woche', von, addDays(von, 6), { alias })
      }
      case 'dieser_monat': {
        const { von, bis } = monthBounds(year, month)
        return result('monat', von, bis, { alias })
      }
      case 'letzter_monat': {
        const { von, bis } =
          month === 1 ? monthBounds(year - 1, 12) : monthBounds(year, month - 1)
        return result('monat', von, bis, { alias })
      }
      case 'naechster_monat': {
        const { von, bis } =
          month === 12 ? monthBounds(year + 1, 1) : monthBounds(year, month + 1)
        return result('monat', von, bis, { alias })
      }
      case 'letzte_7_tage':
        return result('bereich', addDays(today, -6), today, { alias })
      case 'letzte_30_tage':
        return result('bereich', addDays(today, -29), today, { alias })
      default:
        return {
          ok: false,
          reason: 'unknown_alias',
          message: `Unbekannter Zeitraum. Erlaubt: ${ALIASES.join(', ')}.`,
        }
    }
  }

  if (spec.datum !== undefined && spec.datum !== null && spec.datum !== '') {
    if (!isRealDate(spec.datum))
      return {
        ok: false,
        reason: 'invalid_date',
        message: 'Das Datum ist ungültig. Format: JJJJ-MM-TT.',
      }
    if (Math.abs(diffDays(spec.datum, today)) > MAX_DISTANCE_DAYS)
      return {
        ok: false,
        reason: 'implausible_date',
        message:
          'Das Datum liegt weit von heute entfernt. Bitte das Jahr prüfen oder "tag_monat" (z. B. "24.12.") benutzen.',
      }
    return result('tag', spec.datum, spec.datum)
  }

  const iso = resolveDayMonth(spec.tag_monat, today, direction)
  if (!iso)
    return {
      ok: false,
      reason: 'invalid_day_month',
      message: 'Bitte "tag_monat" als "TT.MM." angeben, z. B. "24.12.".',
    }
  return result('tag', iso, iso)
}

module.exports = {
  ALIASES,
  WEEKDAYS,
  MAX_DISTANCE_DAYS,
  MAX_FUTURE_DAYS,
  isRealDate,
  addDays,
  diffDays,
  weekdayName,
  weekStart,
  germanDate,
  describe,
  monthBounds,
  shiftMonth,
  shiftRange,
  resolveDayMonth,
  resolveZeitraum,
}
