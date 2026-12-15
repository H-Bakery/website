/**
 * Wochenplan (TASK-097): alles, was Anna am Montag für den Plan der Woche
 * braucht - Öffnungszeiten, Schichten, große Vorbestellungen, Partnerlieferungen,
 * „Hinweise der Woche“. Reine Logik; Lesen aus der Datenbank macht
 * `wochenplan.service.ts`.
 *
 * Zwei Teile, getrennt gehalten (das Skript auf dem Pi entscheidet, was in
 * die Mitarbeitergruppe darf): `tage[]` ohne Namen (Uhrzeiten + Anzahl), und
 * `inhaber.tage[]` mit Namen der Mitarbeitenden und der Kundschaft.
 *
 * Die Wochenzählung (`JJJJ-Www`) und die Öffnungszeiten kommen aus den
 * bestehenden Kernen (`kennzahlen-woche.core.js`, `vacation.core.js`) -
 * hier gibt es keine zweite Formel dafür.
 */

'use strict'

const { weekBounds } = require('./kennzahlen-woche.core')
const { AREA_LABELS } = require('./vacation.core')
const { hasTextControlChars } = require('./control-chars.core')

/** Ab so vielen Stück (Summe aller Positionen in Stück) gilt eine Vorbestellung als groß. */
const GROSSE_BESTELLUNG_AB_STUECK = 20

const HINWEISE_MAX = 1500

/**
 * Konten, die den Inhaber-Teil (Namen) lesen dürfen, obwohl sie nicht
 * `inhaber` sind: Annas Bot-Konto (Rolle verkauf), das den Telegram-Plan
 * an den Inhaber schickt. Andere `verkauf`-Konten sehen nur den Teil ohne Namen.
 */
const BOT_USERNAMES = Object.freeze(['anna-bot'])

const STUECK_UNITS = new Set(['Stück', 'stück', 'Stk', 'Stk.', 'stk'])

const HINWEISE_KEY_PREFIX = 'wochenhinweise:'

function hinweiseKey(week) {
  return `${HINWEISE_KEY_PREFIX}${week}`
}

/** `{ week, from, to }` oder `null` (kein gültiges `JJJJ-Www`). */
function parseWeek(value) {
  return weekBounds(value)
}

/**
 * Prüft den Text der Hinweise: `null`/leer = löschen. Rückgabe
 * `{ ok: true, text }` (`text` = `null` beim Löschen) oder `{ ok: false, message }`.
 */
function normalizeHinweise(value) {
  if (value === null || value === undefined) return { ok: true, text: null }
  if (typeof value !== 'string') {
    return { ok: false, message: 'Der Hinweis muss ein Text sein.' }
  }
  const text = value.replace(/\r\n?/g, '\n').trim()
  if (text === '') return { ok: true, text: null }
  if (hasTextControlChars(text)) {
    return { ok: false, message: 'Der Hinweis enthält unzulässige Zeichen.' }
  }
  if ([...text].length > HINWEISE_MAX) {
    return {
      ok: false,
      message: `Der Hinweis darf höchstens ${HINWEISE_MAX} Zeichen lang sein.`,
    }
  }
  return { ok: true, text }
}

/** Darf dieses Konto den Inhaber-Teil (Namen) lesen? */
function mayReadNames(user) {
  if (!user) return false
  if (user.sessionKind && user.sessionKind !== 'personal') return false
  return user.role === 'inhaber' || BOT_USERNAMES.includes(user.username)
}

function isStueck(unit) {
  return !unit || STUECK_UNITS.has(String(unit))
}

/** Eine Vorbestellung → Kurzform; `null`, wenn sie nicht groß ist oder storniert/abgeholt. */
function grosseBestellung(preorder, minStueck = GROSSE_BESTELLUNG_AB_STUECK) {
  if (preorder.status === 'storniert') return null
  const items = preorder.items || []
  let stueck = 0
  for (const item of items) {
    if (isStueck(item.unit)) stueck += Number(item.quantity) || 0
  }
  if (stueck < minStueck) return null
  return {
    code: preorder.code,
    abholzeit: preorder.pickupTime || null,
    ort: preorder.pickupPointId ? 'Sammelstelle' : 'Laden',
    kanal: preorder.channel,
    stueck,
    positionen: items.map((item) => ({
      name: item.productName,
      menge: Number(item.quantity) || 0,
      einheit: item.unit || 'Stück',
    })),
  }
}

/**
 * Kürzel für die Mitarbeitergruppe (Entscheidung des Inhabers, 2026-12-15):
 * Anfangsbuchstaben von Vor- und Nachname („Anna Muster“ → „AM“); teilen sich
 * zwei Personen ein Kürzel, nehmen diese die ersten zwei Buchstaben des
 * Vornamens plus die Initiale des Nachnamens („AnM“); ohne Nachname die
 * ersten zwei Buchstaben des Vornamens. Bleibt danach noch eine Kollision
 * (gleicher Name), hängt eine Zahl an („AM2“). Vorname = erstes, Nachname =
 * letztes Wort. `people` = [{ id, displayName }]; Rückgabe `Map(id → Kürzel)`.
 */
function kuerzelFor(people) {
  const parts = (person) => {
    const words = String(person.displayName || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
    const first = [...(words[0] || '?')]
    const last = words.length > 1 ? [...words[words.length - 1]] : null
    return { first, last }
  }
  const up = (c) => c.toLocaleUpperCase('de')
  const short = (p) => (p.last ? up(p.first[0]) + up(p.last[0]) : long2(p))
  const long2 = (p) =>
    up(p.first[0]) + (p.first[1] || '').toLocaleLowerCase('de')
  const long3 = (p) => (p.last ? long2(p) + up(p.last[0]) : long2(p))

  const info = people.map((person) => ({ id: person.id, p: parts(person) }))
  const result = new Map()
  const base = info.map((i) => ({ ...i, k: short(i.p) }))
  const count = new Map()
  for (const i of base) count.set(i.k, (count.get(i.k) || 0) + 1)
  const stage2 = base.map((i) =>
    count.get(i.k) > 1 ? { ...i, k: long3(i.p) } : i
  )
  const seen = new Map()
  for (const i of stage2) {
    const n = (seen.get(i.k) || 0) + 1
    seen.set(i.k, n)
    result.set(i.id, n > 1 ? `${i.k}${n}` : i.k)
  }
  return result
}

/** Schichten eines Tages ohne Namen: Gruppen (Bereich, von, bis) mit Anzahl. */
function schichtGruppen(shifts) {
  const groups = new Map()
  for (const s of shifts) {
    const bereich = AREA_LABELS[s.area] || s.area
    const key = `${bereich}|${s.startTime}|${s.endTime}`
    const g = groups.get(key) || {
      bereich,
      von: s.startTime,
      bis: s.endTime,
      bisFolgetag: Boolean(s.endsNextDay),
      anzahl: 0,
    }
    g.anzahl += 1
    groups.set(key, g)
  }
  return [...groups.values()].sort(
    (a, b) =>
      a.von.localeCompare(b.von) ||
      a.bis.localeCompare(b.bis) ||
      a.bereich.localeCompare(b.bereich)
  )
}

function partnerLieferungen(partners, templates, day) {
  if (day.closed) return []
  const out = []
  for (const partner of partners) {
    if (!(partner.deliveryDays || []).includes(day.weekday)) continue
    const template = templates.find(
      (t) => t.partnerId === partner.id && t.weekday === day.weekday && t.active
    )
    const items = template ? template.items || [] : []
    out.push({
      partner: partner.name,
      positionen: items.length,
      stueck: items.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0),
      vorlage: Boolean(template),
    })
  }
  return out.sort((a, b) => a.partner.localeCompare(b.partner, 'de'))
}

/**
 * Baut die Antwort.
 *
 *   input = {
 *     bounds: { week, from, to },
 *     days: calendarDays-Einträge (dayInfo + besetzung) von from…to,
 *     shifts: [{ employeeId, date, startTime, endTime, endsNextDay }],
 *     employees: [{ id, displayName, area }],
 *     preorders: [{ code, pickupDate, pickupTime, pickupPointId, channel,
 *                   status, customerName, items: [...] }],
 *     partners, templates, hinweise: { text, updatedAt } | null,
 *     offeneEingaenge: number | null, today
 *   }
 */
function buildWochenplan(input) {
  const { bounds, days, today } = input
  const byId = new Map(input.employees.map((e) => [e.id, e]))
  const kuerzel = kuerzelFor(input.employees)
  const tage = []
  const inhaberTage = []
  for (const day of days) {
    const shifts = input.shifts
      .filter((s) => s.date === day.date)
      .map((s) => ({ ...s, area: (byId.get(s.employeeId) || {}).area }))
    const gross = input.preorders
      .filter((p) => p.pickupDate === day.date)
      .map((p) => ({ preorder: p, short: grosseBestellung(p) }))
      .filter((x) => x.short)
      .sort((a, b) =>
        (a.short.abholzeit || '').localeCompare(b.short.abholzeit || '')
      )
    tage.push({
      datum: day.date,
      wochentag: day.weekday,
      geschlossen: Boolean(day.closed),
      tagesart: day.kind,
      bezeichnung: day.kindLabel || null,
      zusatz: day.kindDetail || null,
      feiertag: day.holidayName || null,
      oeffnungszeiten: day.openingHours || null,
      schichten: {
        anzahl: shifts.length,
        gruppen: schichtGruppen(shifts),
        // Kürzel statt Namen (Inhaber-Entscheidung); volle Namen nur in `inhaber`.
        personen: shifts
          .map((s) => ({
            kuerzel: kuerzel.get(s.employeeId) || '?',
            bereich: AREA_LABELS[s.area] || s.area || null,
            von: s.startTime,
            bis: s.endTime,
            bisFolgetag: Boolean(s.endsNextDay),
          }))
          .sort(
            (a, b) =>
              a.von.localeCompare(b.von) || a.kuerzel.localeCompare(b.kuerzel)
          ),
      },
      grosseBestellungen: gross.map((x) => x.short),
      partnerlieferungen: partnerLieferungen(
        input.partners,
        input.templates,
        day
      ),
    })
    inhaberTage.push({
      datum: day.date,
      schichten: shifts
        .map((s) => ({
          name: (byId.get(s.employeeId) || {}).displayName || 'unbekannt',
          kuerzel: kuerzel.get(s.employeeId) || '?',
          bereich: AREA_LABELS[s.area] || s.area || null,
          von: s.startTime,
          bis: s.endTime,
          bisFolgetag: Boolean(s.endsNextDay),
        }))
        .sort(
          (a, b) => a.von.localeCompare(b.von) || a.name.localeCompare(b.name)
        ),
      // Nur für offene Tage mit Öffnungszeit: gibt es Zeiten ohne Verkauf?
      verkaufLuecken:
        !day.closed && day.besetzung
          ? {
              abgedeckt: Boolean(day.besetzung.covered),
              luecken: day.besetzung.gaps || [],
              ohnePauseVertretung: (day.besetzung.breakCover || []).some(
                (b) => !b.covered
              ),
            }
          : null,
      bestellungen: gross.map((x) => ({
        code: x.short.code,
        kunde: x.preorder.customerName || null,
      })),
    })
  }
  return {
    status: 'ok',
    woche: bounds.week,
    von: bounds.from,
    bis: bounds.to,
    heute: today,
    grosseBestellungAbStueck: GROSSE_BESTELLUNG_AB_STUECK,
    hinweise: input.hinweise
      ? { text: input.hinweise.text, aktualisiert: input.hinweise.updatedAt }
      : null,
    tage,
    inhaber: {
      tage: inhaberTage,
      offeneEingaenge: input.offeneEingaenge,
    },
  }
}

module.exports = {
  GROSSE_BESTELLUNG_AB_STUECK,
  HINWEISE_MAX,
  BOT_USERNAMES,
  hinweiseKey,
  parseWeek,
  normalizeHinweise,
  mayReadNames,
  grosseBestellung,
  schichtGruppen,
  kuerzelFor,
  buildWochenplan,
}
