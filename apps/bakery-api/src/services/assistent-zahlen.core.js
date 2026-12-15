'use strict'

/**
 * Zahlen-Wächter des Assistenten (TASK-096): das Modell formuliert, die Zahlen
 * kommen aus den Werkzeugen. Dieser Wächter prüft **ohne Modell**, ob jede Zahl
 * der fertigen Antwort aus den Werkzeugergebnissen, der Frage des Nutzers oder
 * dem heutigen Datum stammt. Eine nicht belegte Zahl blockiert die Antwort
 * nicht; die Verwaltung zeigt nur einen Hinweis.
 *
 * Regeln:
 * - Deutsche und englische Schreibweise werden gleich behandelt
 *   (`1.234,56`, `1234.56`, `1.234`), Euro-Zeichen und Prozent zählen nicht.
 * - Eine Zahl gilt als belegt, wenn eine Zahl der Quellen auf **ihre** Stellenzahl
 *   gerundet dieselbe ist (`1.180 €` ist durch `1180.00` belegt, `6,6` durch
 *   `6.56`); ein Vorzeichen zählt nicht (`−12,1 %` ↔ `-12.1`).
 * - Ausgenommen sind ganze Zahlen von 0 bis 10 (Zählwörter wie „zwei Posten“,
 *   Aufzählungen „1.“, „2.“): sie würden fast jede Antwort markieren.
 * - Uhrzeiten (`05:00`) werden nicht geprüft (die API liefert Zeitstempel in UTC,
 *   die Antwort nennt Ortszeit).
 * - Daten (`17.12.`, `17.12.2026`, `2026-12-17`) werden getrennt geprüft: belegt
 *   sind alle Daten der Werkzeugergebnisse, alle Tage zwischen dem frühesten und
 *   dem spätesten Datum eines Ergebnisses (bis 62 Tage: „Montag, 14.12.“ in einer
 *   Wochenübersicht), heute und Daten der Frage.
 *
 * Abhängigkeitsfrei.
 */

const MAX_RANGE_DAYS = 62
const SMALL_WORD_LIMIT = 10

function toDay(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86400000
}

function fromDay(day) {
  return new Date(day * 86400000).toISOString().slice(0, 10)
}

function pad(n) {
  return String(n).padStart(2, '0')
}

function validDay(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

const ISO_DATE = /\b(\d{4})-(\d{2})-(\d{2})\b/g
const DE_DATE = /(?<![\d.,])(\d{1,2})\.(\d{1,2})\.(?:(\d{4})(?![\d]))?/g
const TIME = /\b\d{1,2}:\d{2}(?::\d{2})?\b/g
const NUMBER = /\d[\d.,]*\d|\d/g

/** Alle Daten eines Textes: `{ iso: Set, dayMonth: Set }`; `rest` ist der Text ohne Daten und Zeiten. */
function extractDates(text) {
  const iso = new Set()
  const dayMonth = new Set()
  let rest = String(text)
  rest = rest.replace(ISO_DATE, (all, y, m, d) => {
    if (!validDay(+y, +m, +d)) return all
    iso.add(`${y}-${m}-${d}`)
    dayMonth.add(`${m}-${d}`)
    return ' '
  })
  rest = rest.replace(DE_DATE, (all, d, m, y) => {
    if (y) {
      if (!validDay(+y, +m, +d)) return all
      iso.add(`${y}-${pad(m)}-${pad(d)}`)
    } else if (!(+m >= 1 && +m <= 12 && +d >= 1 && +d <= 31)) return all
    dayMonth.add(`${pad(m)}-${pad(d)}`)
    return ' '
  })
  rest = rest.replace(TIME, ' ')
  return { iso, dayMonth, rest }
}

/** Mögliche Werte eines Zahlentokens (Mehrdeutigkeit `1.234` = 1234 oder 1,234). */
function candidates(token) {
  const out = []
  const push = (value, decimals) => {
    if (Number.isFinite(value)) out.push({ value, decimals })
  }
  if (token.includes(',')) {
    const [intPart, decPart = ''] = token.split(/,(?=[^,]*$)/)
    push(
      Number(`${intPart.replace(/\./g, '')}.${decPart || '0'}`),
      decPart.length
    )
  } else if (token.includes('.')) {
    if (/^\d{1,3}(\.\d{3})+$/.test(token))
      push(Number(token.replace(/\./g, '')), 0)
    if ((token.match(/\./g) || []).length === 1) {
      const decimals = token.length - token.indexOf('.') - 1
      push(Number(token), decimals)
    }
  } else push(Number(token), 0)
  return out
}

function tokens(text) {
  return String(text).match(NUMBER) || []
}

function matches(source, candidate) {
  return (
    Math.abs(Number(source.toFixed(candidate.decimals)) - candidate.value) <
    1e-9
  )
}

/**
 * Baut die Belege: `sources` (Werkzeugergebnisse als Text), `questions` (Fragen
 * des Nutzers), `today` (JJJJ-MM-TT).
 */
function buildSupport({ sources = [], questions = [], today }) {
  const numbers = []
  const iso = new Set()
  const dayMonth = new Set()
  const addAll = (text, expandRange) => {
    const found = extractDates(text)
    found.iso.forEach((d) => iso.add(d))
    found.dayMonth.forEach((d) => dayMonth.add(d))
    if (expandRange && found.iso.size > 1) {
      const days = [...found.iso].map(toDay).sort((a, b) => a - b)
      if (days[days.length - 1] - days[0] <= MAX_RANGE_DAYS)
        for (let d = days[0]; d <= days[days.length - 1]; d += 1) {
          const day = fromDay(d)
          iso.add(day)
          dayMonth.add(day.slice(5))
        }
    }
    for (const token of tokens(text))
      for (const c of candidates(token)) numbers.push(c.value)
  }
  for (const text of sources) addAll(text, true)
  for (const text of questions) addAll(text, false)
  if (today) {
    iso.add(today)
    dayMonth.add(today.slice(5))
    for (const part of today.split('-')) numbers.push(Number(part))
  }
  return { numbers, iso, dayMonth }
}

/** Zahlen und Daten der Antwort, die nicht belegt sind (Text der Fundstelle). */
function unsupportedNumbers(answer, support) {
  const found = extractDates(answer)
  const bad = []
  for (const day of found.iso)
    if (!support.iso.has(day)) bad.push(day.split('-').reverse().join('.'))
  // Daten ohne Jahr: nur Tag und Monat vergleichen
  const withYear = new Set([...found.iso].map((d) => d.slice(5)))
  for (const dm of found.dayMonth)
    if (!withYear.has(dm) && !support.dayMonth.has(dm))
      bad.push(`${dm.slice(3)}.${dm.slice(0, 2)}.`)
  for (const token of tokens(found.rest)) {
    const options = candidates(token)
    if (options.length === 0) continue
    const small = options.some(
      (c) => c.decimals === 0 && c.value >= 0 && c.value <= SMALL_WORD_LIMIT
    )
    if (small) continue
    const ok = options.some((c) =>
      support.numbers.some((source) => matches(source, c))
    )
    if (!ok) bad.push(token)
  }
  return [...new Set(bad)]
}

module.exports = {
  SMALL_WORD_LIMIT,
  extractDates,
  candidates,
  buildSupport,
  unsupportedNumbers,
}
