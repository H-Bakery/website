/**
 * Dienstplan und Urlaubskonto (TASK-042): Feiertage Saarland, Öffnungstage
 * und -zeiten, Gewicht eines Tages, Urlaubstage einer Abwesenheit,
 * anteiliger Anspruch, Jahreskonto mit Übertrag, Schicht-Regeln, die
 * Tagesliste des Kalenders mit der Besetzung des Verkaufs, die geplanten
 * Stunden neben dem Soll, die geschätzte Überstundenbezahlung (Monat bis
 * heute), die geschätzten Lohnkosten und die Minijob-Grenze.
 *
 * Bewusst abhängigkeitsfreies CommonJS (Konvention wie `targets.core.js`):
 * dieselbe Datei benutzen die API (`src/services/dienstplan.service.ts`), die
 * Verwaltung (über die API - der Browser rechnet keine Feiertage oder Salden
 * selbst) und die Tests (`tests/unit/vacationCore.test.js`). Wer eine Regel
 * ändert, ändert sie hier und nur hier.
 *
 * Entscheidungen des Inhabers (2026-11-08, TASK-042):
 *   - Urlaub zählt in **Arbeitstagen = Öffnungstagen**, für alle gleich
 *     (6-Tage-Woche, Samstag zählt immer), unabhängig vom Profil.
 *   - Öffnungstag = kein Ruhetag und kein Feiertag (Saarland). Feiertage sind
 *     geschlossen und zählen nie als Urlaubstag.
 *   - 24.12. und 31.12. zählen als halbe Tage (0,5), sofern Öffnungstag.
 *   - Halber Tag (`halfDay`) = 0,5; an einem Tag mit Gewicht 0,5 bleibt es 0,5.
 *   - Nur `urlaub` verbraucht Urlaubstage; `frei` und `abwesend` nicht.
 *   - Übertrag aus dem Vorjahr: genehmigter Urlaub bis 31.03. verbraucht ihn
 *     zuerst; was am 31.03. übrig ist, verfällt und wird so ausgewiesen.
 *   - Fehlt der Jahresanspruch, gibt es kein Konto (`status: 'no-config'`,
 *     Rest „offen“) - nie 0.
 *
 * Datumsangaben sind `YYYY-MM-DD` (Ortszeit der Bäckerei, zeitzonenfrei
 * gerechnet), Uhrzeiten `HH:MM`, Wochentage ISO (1 = Montag … 7 = Sonntag).
 */

'use strict'

const { lohnParameter, MINIJOB_LIMIT_CENTS } = require('./lohn-parameter.core')
const {
  isValidDate,
  addDays,
  addMonths,
  listDates,
  withinEmployment,
} = require('./dienstplan-datum.core')
const {
  contractAt,
  taxProfileAt,
  termsAt,
  isUnpaidEmploymentType,
  unpaidAt,
  paidWindow,
  paidRanges,
  paidPeriodView,
  MAX_HOURLY_WAGE_CENTS,
  isWageCents,
  knownWage,
  hourlyRateAt,
  employmentExitOpen,
  monthlyAllowanceCents,
  monthWindowMinutes,
  monthBenefits,
  minimumWageWarnings,
  minimumWageCheck,
  roundRatio,
} = require('./lohn.core')
const { normalizeClosedWeekdays } = require('./targets.core')
const { openingHoursForWeekday } = require('./opening-hours.core')
const {
  easterSunday,
  holidaysSaarland,
  holidayName,
  dayKind: kalenderDayKind,
  dayKindText,
} = require('./kalender.core')

const AREAS = ['verkauf', 'backstube', 'fahrer', 'buero']

const AREA_LABELS = {
  verkauf: 'Verkauf',
  backstube: 'Backstube',
  fahrer: 'Fahrer',
  buero: 'Büro',
}

/**
 * Beschäftigungsarten eines Vertragsstands. `mitinhaber` = „Inhaber
 * (unbezahlt)“ (TASK-091): Gesellschafter, die mitarbeiten, aber keinen Lohn
 * bekommen - nicht die Benutzerrolle `inhaber` (`lohn.core.js`
 * `UNPAID_EMPLOYMENT_TYPES`).
 */
const EMPLOYMENT_TYPES = [
  'vollzeit',
  'teilzeit',
  'midijob',
  'minijob',
  'aushilfe',
  'mitinhaber',
]

/**
 * Vertragswerte eines Stands „Inhaber (unbezahlt)“: kein Lohn, keine Zulage,
 * keine Zuschläge, kein Sachbezug und keine Bestätigung durch den
 * Steuerberater. Die Wochenstunden bleiben (optionales Soll).
 */
const UNPAID_CONTRACT_VALUES = Object.freeze({
  hourlyWageCents: null,
  wageMode: 'individuell',
  responsibilityLevelId: null,
  surchargeProfileId: null,
  employmentConfirmed: false,
  mealBreakfast: false,
  mealLunch: false,
  mealDinner: false,
  benefitCents: null,
  benefitKind: null,
  benefitConfirmed: false,
})

const ABSENCE_TYPES = ['urlaub', 'frei', 'abwesend']

const ABSENCE_TYPE_LABELS = {
  urlaub: 'Urlaub',
  frei: 'Frei',
  abwesend: 'Abwesend',
}

const ABSENCE_STATUSES = ['geplant', 'genehmigt']

/**
 * Bereich, dessen Besetzung der Kalender prüft („Verkauf besetzt“,
 * Besetzung über die Öffnungszeit). Schichten gibt es seit 2026-11-08 in
 * allen Bereichen (Entscheidung des Inhabers); gezählt wird nur dieser.
 */
const STAFFING_AREA = 'verkauf'

/**
 * Abwesenheitsarten, die das Soll mindern: Urlaub und abwesend. „frei“
 * mindert es nicht - ein freier Tag ist Ausgleich, die Stunden fehlen dann
 * wirklich in der Woche.
 */
const CREDITED_ABSENCE_TYPES = ['urlaub', 'abwesend']

/**
 * Ruhetag, wenn die Finanz-Config (`targets.json`) keine gültigen
 * `closed_weekdays` hat: Montag (`hq/notes/procedures/backliste.md`). Steht
 * dort eine gültige Liste - auch eine leere -, gilt sie.
 */
const DEFAULT_CLOSED_WEEKDAYS = [1]

/** Halbe Tage, sofern Öffnungstag (Entscheidung 8): Heiligabend, Silvester. */
const HALF_DAYS = { '12-24': 'Heiligabend', '12-31': 'Silvester' }

/** Bis zu diesem Tag (MM-DD) des Folgejahres gilt der Übertrag. */
const CARRYOVER_DEADLINE = '03-31'

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

// ============================================================================
// DATUM
// ============================================================================

function isoWeekday(date) {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay()
  return day === 0 ? 7 : day
}

/** Anzahl Kalendertage von `from` bis `to` einschließlich (0, wenn leer). */
function daysInclusive(from, to) {
  if (!isValidDate(from) || !isValidDate(to) || from > to) return 0
  const a = Date.parse(`${from}T12:00:00Z`)
  const b = Date.parse(`${to}T12:00:00Z`)
  return Math.round((b - a) / 86400000) + 1
}

function maxDate(a, b) {
  return a > b ? a : b
}

function minDate(a, b) {
  return a < b ? a : b
}

function round2(value) {
  return Math.round(value * 100) / 100
}

// ============================================================================
// FEIERTAGE SAARLAND UND SCHLIESSTAGE - einzige Fassung in
// `kalender.core.js` (U9, Z14)
// ============================================================================

// ============================================================================
// ÖFFNUNGSTAGE UND GEWICHT
// ============================================================================

/**
 * Ruhetage aus der Finanz-Config (`hq/data/finance/config/targets.json`,
 * Feld `closed_weekdays`, Regel wie in `targets.core.js`). `config` ist das
 * geparste JSON oder `null`. Fehlt die Config oder ist das Feld ungültig,
 * gilt Montag (`DEFAULT_CLOSED_WEEKDAYS`) - `source` sagt, woher der Wert
 * kommt (`'config'` | `'default'`).
 */
function closedWeekdaysFrom(config) {
  const fromConfig =
    config && typeof config === 'object' && !Array.isArray(config)
      ? normalizeClosedWeekdays(config.closed_weekdays)
      : null
  if (fromConfig) return { weekdays: fromConfig, source: 'config' }
  return { weekdays: [...DEFAULT_CLOSED_WEEKDAYS], source: 'default' }
}

function closedSet(closedWeekdays) {
  return new Set(
    Array.isArray(closedWeekdays) ? closedWeekdays : DEFAULT_CLOSED_WEEKDAYS
  )
}

/**
 * Was der Kalender der Bäckerei (`kalender.core.js` `dayKind`, hq
 * `config/kalender.yaml`) zu `date` sagt - dieselbe Frage wie Backzettel und
 * Rest am Abend, hier mit den Öffnungstagen des Dienstplans als Wochenplan
 * (alle Wochentage außer den Ruhetagen). `null` ohne Kalender.
 */
function calendarKind(date, closedWeekdays, calendar) {
  if (!calendar || typeof calendar !== 'object') return null
  const closed = closedSet(closedWeekdays)
  const days = [1, 2, 3, 4, 5, 6, 7].filter((wd) => !closed.has(wd))
  return kalenderDayKind({ days, dough_days: [], calendar }, date)
}

/**
 * Ein Kalendertag: `{ date, weekday, holidayName, restDay, closed, weight,
 * halfDayName, openingHours, kind, kindLabel, kindDetail, calendar }`.
 *
 * `closed` (Laden zu) kommt mit Kalender (`calendar` = `config.calendar` der
 * Backzettel-Stammdaten, Z14) aus `kalender.core.js`: ein Schließtag
 * (`geschlossen`, Betriebsferien, „nur Teig“) ist geschlossen, eine
 * Sonderöffnung oder „wie Sonntag“ offen - auch am Feiertag oder Ruhetag -
 * mit den Zeiten des Wochentags, nach dem geöffnet wird (`offen_bis` kürzt
 * das Ende, verlängert es aber nie über das reguläre Ende hinaus). Ohne Kalender gilt genau die alte Regel: Ruhetag oder
 * gesetzlicher Feiertag = geschlossen. Für ein Jahr, das der Kalender nicht
 * führt, bleibt ein gesetzlicher Feiertag ohne eigenen Eintrag geschlossen
 * (wie ohne Kalender).
 *
 * `kind` ist der Tagestyp des Kalenders (`normal` | `ruhetag` |
 * `geschlossen` | `wie-sonntag` | `sonderoeffnung` | `teigtag`), `kindLabel`
 * / `kindDetail` sein Text (`dayKindText`), `calendar` = `ok` | `missing` |
 * `year-missing`.
 *
 * `weight` ist, was ein Urlaubstag an diesem Datum kostet, und hängt
 * **nicht** am Kalender (vorläufig, docs/domains/dienstplan.md): 0 am
 * Ruhetag und am gesetzlichen Feiertag (auch wenn der Laden dann offen
 * hat), 0,5 an 24.12./31.12., sonst 1 - auch an einem Schließtag des
 * Kalenders (Betriebsferien kosten Urlaub).
 *
 * `openingHours` = `{ opens, closes }` aus `opening-hours.core.js` an
 * offenen Tagen; `null` an geschlossenen - und an einem offenen Tag, für
 * dessen Wochentag die Tabelle keine Zeiten hat (die Finanz-Config öffnet
 * z. B. den Montag): dann ist die Öffnungszeit nicht hinterlegt.
 */
function dayInfo(date, closedWeekdays, calendar) {
  const weekday = isoWeekday(date)
  const holiday = holidayName(date)
  const restDay = closedSet(closedWeekdays).has(weekday)
  const noVacationDay = restDay || holiday !== null
  const halfDayName = HALF_DAYS[date.slice(5)] || null
  let weight = 1
  if (noVacationDay) weight = 0
  else if (halfDayName) weight = 0.5

  // Tagestyp: der Kalender, sonst (kein Kalender; Feiertag in einem Jahr,
  // das der Kalender nicht führt) die Regel von vor Z14.
  const k = calendarKind(date, closedWeekdays, calendar)
  const byCalendar =
    k !== null &&
    !(
      k.calendar === 'year-missing' &&
      holiday !== null &&
      (k.kind === 'normal' || k.kind === 'ruhetag')
    )
  let kind
  let closed
  let openingHours = null
  let text
  if (byCalendar) {
    kind = k.kind
    closed = !k.open
    text = { label: k.label, detail: k.detail }
    if (!closed) {
      const hours = openingHoursForWeekday(k.baseWeekday)
      // `offen_bis` kürzt nur: nach dem regulären Ende des Wochentags
      // verlängert es die Öffnungszeit nicht (vorläufig, dienstplan.md).
      openingHours =
        hours &&
        k.openUntil &&
        k.openUntil > hours.opens &&
        k.openUntil < hours.closes
          ? { ...hours, closes: k.openUntil }
          : hours
    }
  } else {
    closed = noVacationDay
    kind = holiday !== null ? 'geschlossen' : restDay ? 'ruhetag' : 'normal'
    text = dayKindText({ kind, note: holiday, holidayName: holiday })
    if (!closed) openingHours = openingHoursForWeekday(weekday)
  }
  return {
    date,
    weekday,
    holidayName: holiday,
    restDay,
    closed,
    weight,
    halfDayName: noVacationDay ? null : halfDayName,
    openingHours,
    kind,
    kindLabel: text.label,
    kindDetail: text.detail,
    calendar: k ? k.calendar : 'missing',
  }
}

/**
 * Gewicht eines Tages (siehe `dayInfo`) - ohne Kalender, das Gewicht hängt
 * nicht an ihm.
 */
function dayWeight(date, closedWeekdays) {
  return dayInfo(date, closedWeekdays).weight
}

// ============================================================================
// ABWESENHEITEN
// ============================================================================

/**
 * Urlaubstage, die eine Abwesenheit kostet - optional nur der Teil im
 * Fenster `window = { from, to }` (z. B. ein Kalenderjahr). Summe der
 * Tagesgewichte; mit `halfDay` zählt jeder Tag höchstens 0,5 (0 bleibt 0).
 * Die Stundenmeldung nimmt Arbeitstage über `excludedDates` aus der Summe.
 * Die Art spielt hier keine Rolle - welche Arten Urlaub kosten, entscheidet
 * `vacationBalance` (nur `urlaub`).
 */
function absenceDays(absence, closedWeekdays, window, excludedDates) {
  if (!absence || !isValidDate(absence.startDate)) return 0
  const end = isValidDate(absence.endDate) ? absence.endDate : absence.startDate
  let from = absence.startDate
  let to = end
  if (window) {
    if (isValidDate(window.from)) from = maxDate(from, window.from)
    if (isValidDate(window.to)) to = minDate(to, window.to)
  }
  let sum = 0
  for (const date of listDates(from, to)) {
    if (excludedDates?.has(date)) continue
    const w = dayWeight(date, closedWeekdays)
    sum += absence.halfDay ? Math.min(w, 0.5) : w
  }
  return round2(sum)
}

/** Deckt die Abwesenheit den Tag `date`? */
function absenceCovers(absence, date) {
  if (!absence || !isValidDate(absence.startDate)) return false
  const end = isValidDate(absence.endDate) ? absence.endDate : absence.startDate
  return absence.startDate <= date && date <= end
}

/** Überschneiden sich zwei Zeiträume `[startDate, endDate]`? */
function rangesOverlap(a, b) {
  return a.startDate <= b.endDate && b.startDate <= a.endDate
}

/** Überschneidet sich die Beschäftigungszeit mit dem Lohnmonat? */
function employedInMonth(employee, month) {
  const { from, to } = monthOf(`${month}-01`)
  return rangesOverlap(
    { startDate: from, endDate: to },
    { startDate: employee.entryDate ?? from, endDate: employee.exitDate ?? to }
  )
}

/**
 * Gehört die Person in die Lohnrechnung des Monats (`JJJJ-MM`)? Beschäftigt
 * und an mindestens einem Tag nicht „Inhaber (unbezahlt)“ (TASK-091).
 */
function paidInMonth(employee, month) {
  if (!employedInMonth(employee, month)) return false
  return paidWindow(employee, monthOf(`${month}-01`)).status !== 'unpaid'
}

// ============================================================================
// ANSPRUCH UND JAHRESKONTO
// ============================================================================

/**
 * Letzter Tag des `k`-ten Beschäftigungsmonats ab `from` (§ 187 Abs. 2,
 * § 188 Abs. 2 und 3 BGB): der Tag vor dem Tag mit derselben Zahl wie
 * `from`, k Monate später (15.03. → 14.04.). Fehlt dieser Tag im Monat
 * (31.01. + 1 Monat), endet der Monat mit dem letzten Tag des Monats
 * (28.02. bzw. 29.02.).
 */
function employmentMonthEnd(from, k) {
  const shifted = addMonths(from, k)
  const clamped = Number(shifted.slice(8, 10)) < Number(from.slice(8, 10))
  return clamped ? shifted : addDays(shifted, -1)
}

/**
 * Volle Beschäftigungsmonate im Kalenderjahr `year`, gezählt ab dem ersten
 * Beschäftigungstag im Jahr (15.03. → 15.03.-14.04. ist ein Monat,
 * 31.01. → 31.01.-28.02.), und ob die Person das ganze Jahr beschäftigt ist.
 * `null`, wenn die Beschäftigung das Jahr nicht berührt.
 */
function employmentMonthsInYear(year, entryDate, exitDate) {
  const yearFrom = `${year}-01-01`
  const yearTo = `${year}-12-31`
  const from = isValidDate(entryDate) ? maxDate(entryDate, yearFrom) : yearFrom
  const to = isValidDate(exitDate) ? minDate(exitDate, yearTo) : yearTo
  if (from > to) return null
  if (from === yearFrom && to === yearTo) return { months: 12, fullYear: true }
  let months = 0
  while (months < 12 && employmentMonthEnd(from, months + 1) <= to) months += 1
  return { months, fullYear: false }
}

/**
 * Anteiliger Jahresanspruch bei Eintritt oder Austritt im Jahr: 1/12 je
 * vollem Beschäftigungsmonat (§ 5 Abs. 1 BUrlG, so vom Inhaber für Ein- und
 * Austritt festgelegt). Rundung nach § 5 Abs. 2 BUrlG: Bruchteile von
 * mindestens einem halben Tag werden auf einen vollen Tag aufgerundet;
 * kleinere Bruchteile bleiben stehen (nicht abgerundet, auf 2 Stellen).
 *
 * `{ entitlement, months, fullYear }` oder `null` (keine Beschäftigung im
 * Jahr). `entitlementDays` muss eine Zahl ≥ 0 sein.
 */
function proRataEntitlement(entitlementDays, year, entryDate, exitDate) {
  const span = employmentMonthsInYear(year, entryDate, exitDate)
  if (!span) return null
  if (span.fullYear) {
    return { entitlement: entitlementDays, months: 12, fullYear: true }
  }
  return proRataByMonths(entitlementDays, span.months)
}

/** 1/12 je vollem Monat mit der Rundung von `proRataEntitlement`. */
function proRataByMonths(entitlementDays, months) {
  const raw = (entitlementDays * months) / 12
  const whole = Math.floor(raw + 1e-9)
  const fraction = raw - whole
  const entitlement =
    fraction >= 0.5 - 1e-9 ? whole + 1 : round2(Math.max(raw, 0))
  return { entitlement, months, fullYear: false }
}

function isDays(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

/**
 * Urlaubskonto eines Jahres.
 *
 *   input = {
 *     year, today,
 *     entitlement: { entitlementDays, carryoverDays } | null,  // Zeile des Jahres
 *     entryDate, exitDate,                                     // Profil
 *     contracts?,                                              // Vertragsstände
 *     absences: [{ type, status, startDate, endDate, halfDay }],
 *     closedWeekdays,
 *   }
 *
 * Inhaber (unbezahlt, TASK-091) haben keinen gesetzlichen Urlaubsanspruch:
 * Gilt im ganzen Jahr nur dieser Stand, ist der Status 'unpaid' (genommen und
 * geplant stehen trotzdem da). Bei einem Wechsel im Jahr zählen Anspruch und
 * Urlaub nur für die bezahlten Abschnitte, wie bei Ein- oder Austritt; bei
 * mehreren Abschnitten zählen die vollen Monate je Abschnitt zusammen.
 *
 * Ergebnis (Tage, auf 2 Stellen):
 *   status            'ok' | 'no-config' (kein Anspruch erfasst) |
 *                     'not-employed' (Beschäftigung berührt das Jahr nicht) |
 *                     'unpaid' (das ganze Jahr Inhaber, unbezahlt)
 *   entitlementDays   Jahresanspruch laut Eintrag (null = fehlt)
 *   entitlement       wirksamer Anspruch nach Anteil (null bei no-config)
 *   months, fullYear  Beschäftigungsmonate im Jahr
 *   carryoverDays     Übertrag laut Eintrag (null = keiner erfasst, zählt 0)
 *   carryoverUsed     davon durch genehmigten Urlaub bis 31.03. verbraucht
 *   carryoverExpired  am 31.03. verfallen (erst nach dem Stichtag > 0)
 *   carryoverOpen     noch nutzbar bis `carryoverDeadline` (vor dem Stichtag)
 *                     - alle drei null, wenn kein Übertrag erfasst ist
 *   approvedDays      genehmigter Urlaub im Jahr
 *   plannedDays       geplanter (noch nicht genehmigter) Urlaub im Jahr
 *   remainingDays     Anspruch + Übertrag − verfallen − genehmigt (null bei no-config)
 *   remainingAfterPlannedDays  remainingDays − plannedDays
 *
 * Genommen und geplant sind Tatsachen und stehen auch ohne Anspruch da.
 */
function vacationBalance(input) {
  const year = input.year
  const closedWeekdays = input.closedWeekdays
  const calendarYear = { from: `${year}-01-01`, to: `${year}-12-31` }
  const paid = input.contracts
    ? paidWindow(
        {
          entryDate: input.entryDate,
          exitDate: input.exitDate,
          contracts: input.contracts,
        },
        calendarYear
      )
    : null
  const partial = paid?.status === 'partial'
  const entryDate = partial ? paid.from : input.entryDate
  const exitDate = partial ? paid.to : input.exitDate
  // Bezahlte Abschnitte des Jahres (ohne Wechsel: das ganze Kalenderjahr).
  const windows = partial
    ? paidRanges(
        {
          entryDate: input.entryDate,
          exitDate: input.exitDate,
          contracts: input.contracts,
        },
        calendarYear
      )
    : [calendarYear]
  const deadline = `${year}-${CARRYOVER_DEADLINE}`
  const deadlineWindows = windows
    .filter((w) => w.from <= deadline)
    .map((w) => ({ from: w.from, to: minDate(w.to, deadline) }))
  const daysIn = (a, list) =>
    list.reduce((sum, w) => sum + absenceDays(a, closedWeekdays, w), 0)

  let approvedDays = 0
  let plannedDays = 0
  let approvedUntilDeadline = 0
  for (const a of Array.isArray(input.absences) ? input.absences : []) {
    if (!a || a.type !== 'urlaub') continue
    const days = daysIn(a, windows)
    if (a.status === 'genehmigt') {
      approvedDays += days
      approvedUntilDeadline += daysIn(a, deadlineWindows)
    } else if (a.status === 'geplant') {
      plannedDays += days
    }
  }
  approvedDays = round2(approvedDays)
  plannedDays = round2(plannedDays)
  approvedUntilDeadline = round2(approvedUntilDeadline)

  const row = input.entitlement || null
  const entitlementDays =
    row && isDays(row.entitlementDays) ? row.entitlementDays : null
  const carryoverDays =
    row && isDays(row.carryoverDays) ? row.carryoverDays : null

  const base = {
    year,
    entitlementDays,
    carryoverDays,
    carryoverDeadline: deadline,
    approvedDays,
    plannedDays,
  }
  const empty = {
    entitlement: null,
    months: null,
    fullYear: null,
    carryoverUsed: null,
    carryoverExpired: null,
    carryoverOpen: null,
    remainingDays: null,
    remainingAfterPlannedDays: null,
  }

  const span = employmentMonthsInYear(year, entryDate, exitDate)
  if (!span) return { status: 'not-employed', ...base, ...empty }
  if (paid?.status === 'unpaid') return { status: 'unpaid', ...base, ...empty }
  if (entitlementDays === null) {
    return {
      status: 'no-config',
      ...base,
      ...empty,
      months: span.months,
      fullYear: span.fullYear,
    }
  }

  const pro =
    windows.length > 1
      ? proRataByMonths(
          entitlementDays,
          windows.reduce(
            (sum, w) => sum + employmentMonthsInYear(year, w.from, w.to).months,
            0
          )
        )
      : proRataEntitlement(entitlementDays, year, entryDate, exitDate)
  // Ohne erfassten Übertrag rechnet der Rest mit 0, die Übertragsfelder
  // bleiben aber null ("nicht erfasst", nicht "0 verfallen").
  const carry = carryoverDays ?? 0
  const used = round2(Math.min(carry, approvedUntilDeadline))
  const pastDeadline = isValidDate(input.today) && input.today > deadline
  const expired = pastDeadline ? round2(carry - used) : 0
  const open = pastDeadline ? 0 : round2(carry - used)
  const hasCarry = carryoverDays !== null
  const carryoverUsed = hasCarry ? used : null
  const carryoverExpired = hasCarry ? expired : null
  const carryoverOpen = hasCarry ? open : null
  const remainingDays = round2(pro.entitlement + carry - expired - approvedDays)
  return {
    status: 'ok',
    ...base,
    entitlement: pro.entitlement,
    months: pro.months,
    fullYear: pro.fullYear,
    carryoverUsed,
    carryoverExpired,
    carryoverOpen,
    remainingDays,
    remainingAfterPlannedDays: round2(remainingDays - plannedDays),
  }
}

// ============================================================================
// SCHICHTEN
// ============================================================================

function isValidTime(value) {
  return typeof value === 'string' && TIME_RE.test(value)
}

function timeToMinutes(value) {
  const m = TIME_RE.exec(value)
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN
}

/** Minuten eines Kalendertags (Wanduhr). */
const DAY_MINUTES = 24 * 60

/**
 * Schichten über Mitternacht (TASK-075): **Ende vor Beginn = Ende am
 * Folgetag** (22:00-06:00 endet am nächsten Morgen um 6). Ende 00:00 ist
 * Mitternacht am Ende des Starttags (18:00-00:00 = 6 h, alle am Starttag).
 * Ende gleich Beginn ist keine Schicht (abgelehnt, keine 24-h-Schicht).
 *
 * Gerechnet wird nach der **Wanduhr**, zeitzonenfrei wie der ganze Kern:
 * 23:00-05:00 sind immer 6 h, auch in der Nacht der Zeitumstellung (Ende März
 * real 5 h, Ende Oktober real 7 h). So rechnet der Dienstplan schon heute
 * jede Schicht am selben Tag (Sonntag 01:00-05:00 = 4 h). Die echte Zeit
 * kommt erst mit Ist-Zeiten aus der Stechuhr (Personalsteuerung, Abschnitt 9).
 *
 * Angezeigt wird die Schicht am Datum ihres Beginns („22:00-06:00 (+1)“);
 * gezählt wird jede Minute an ihrem Kalendertag (`shiftWorkIntervals`).
 */
function shiftEndsNextDay(shift) {
  return timeToMinutes(shift.endTime) < timeToMinutes(shift.startTime)
}

/** Minuten von Beginn bis Ende (mit Pause), über Mitternacht + 24 h. */
function shiftSpanMinutes(shift) {
  const start = timeToMinutes(shift.startTime)
  const end = timeToMinutes(shift.endTime)
  return end < start ? end + DAY_MINUTES - start : end - start
}

/**
 * Prüft Beginn, Ende und Pause einer Schicht. Ende vor Beginn heißt Ende am
 * Folgetag (`shiftEndsNextDay`); Ende gleich Beginn wird abgelehnt; die Pause
 * ist kürzer als die Schicht.
 * `{ ok: true }` oder `{ ok: false, code, message }` (Deutsch).
 */
function checkShiftTimes(startTime, endTime, breakMinutes) {
  if (!isValidTime(startTime) || !isValidTime(endTime)) {
    return {
      ok: false,
      code: 'invalid_time',
      message: 'Beginn und Ende bitte als Uhrzeit HH:MM angeben.',
    }
  }
  if (startTime === endTime) {
    return {
      ok: false,
      code: 'same_start_end',
      message:
        'Beginn und Ende dürfen nicht gleich sein. Ein Ende vor dem Beginn endet am Folgetag (z. B. 22:00-06:00).',
    }
  }
  const span = shiftSpanMinutes({ startTime, endTime })
  const pause = breakMinutes ?? 0
  if (!Number.isInteger(pause) || pause < 0 || pause >= span) {
    return {
      ok: false,
      code: 'invalid_break',
      message:
        'Die Pause muss eine ganze Zahl an Minuten und kürzer als die Schicht sein.',
    }
  }
  return { ok: true }
}

/** Arbeitsminuten einer Schicht (Ende − Beginn − Pause, über Mitternacht). */
function shiftMinutes(shift) {
  return shiftSpanMinutes(shift) - (shift.breakMinutes || 0)
}

/** Mindestpause nach § 4 ArbZG für die Arbeitszeit ohne Pause. */
function requiredBreakMinutes(workMinutes) {
  if (workMinutes > 9 * 60) return 45
  if (workMinutes > 6 * 60) return 30
  return 0
}

/** Pausendauer einer gültigen Schicht prüfen, auch über Mitternacht. */
function breakCheck(shift) {
  const workMinutes = shiftMinutes(shift)
  const breakMinutes = shift.breakMinutes ?? 0
  const requiredMinutes = requiredBreakMinutes(workMinutes)
  return {
    ok: breakMinutes >= requiredMinutes,
    workMinutes,
    breakMinutes,
    requiredMinutes,
  }
}

/** Gemeinsamer Hinweis für API und Live-Vorschau. */
function breakWarning(shift) {
  const { ok, workMinutes, breakMinutes, requiredMinutes } = breakCheck(shift)
  if (ok) return null
  return {
    code: 'break_too_short',
    message: `Mehr als ${
      requiredMinutes > 30 ? 9 : 6
    } h Arbeit: mindestens ${requiredMinutes} min Pause (§ 4 ArbZG). Geplant: ${breakMinutes} min.`,
    workMinutes,
    breakMinutes,
    requiredMinutes,
  }
}

/** Datum, an dem die Schicht endet (Folgetag bei Ende vor Beginn). */
function shiftEndDate(shift) {
  return shiftEndsNextDay(shift) ? addDays(shift.date, 1) : shift.date
}

/** „22:00-06:00 (+1)“ - Zeiten einer Schicht für Meldungen. */
function shiftTimeText(shift) {
  return `${shift.startTime}-${shift.endTime}${
    shiftEndsNextDay(shift) ? ' (+1)' : ''
  }`
}

/** Tagesnummer eines Datums (zeitzonenfrei, für Abstände in Minuten). */
function dayNumber(date) {
  const [y, m, d] = date.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86400000
}

/** `[Beginn, Ende)` einer Schicht als absolute Minuten (Wanduhr). */
function shiftAbsoluteRange(shift) {
  const start =
    dayNumber(shift.date) * DAY_MINUTES + timeToMinutes(shift.startTime)
  return { start, end: start + shiftSpanMinutes(shift) }
}

/**
 * Überschneiden sich zwei Schichten? Auch über die Tagesgrenze: 22:00-06:00
 * (+1) und am Folgetag 05:00-11:00 überschneiden sich. Aneinander stoßen
 * (06-12 und 12-18, 22:00-06:00 und Folgetag 06:00) ist keine Überschneidung.
 */
function shiftsOverlap(a, b) {
  const x = shiftAbsoluteRange(a)
  const y = shiftAbsoluteRange(b)
  return x.start < y.end && y.start < x.end
}

function localDateTime(date, minuteOfDay) {
  return minuteOfDay >= DAY_MINUTES
    ? `${addDays(date, 1)}T00:00`
    : `${date}T${minutesToTime(minuteOfDay)}`
}

/** Abschnitte `[from, to)` ab Mitternacht des Starttags an Mitternacht teilen. */
function splitAtMidnight(date, ranges) {
  const out = []
  for (const [from, to] of ranges) {
    if (to <= from) continue
    if (from < DAY_MINUTES) {
      out.push({ date, from, to: Math.min(to, DAY_MINUTES) })
    }
    if (to > DAY_MINUTES) {
      out.push({
        date: addDays(date, 1),
        from: Math.max(from, DAY_MINUTES) - DAY_MINUTES,
        to: to - DAY_MINUTES,
      })
    }
  }
  return out.map((part) => ({
    date: part.date,
    from: part.from,
    to: part.to,
    minutes: part.to - part.from,
    start: localDateTime(part.date, part.from),
    end: localDateTime(part.date, part.to),
    startedPreviousDay: part.date > date,
  }))
}

/**
 * Wo die Pause liegt: Sie hat keine Uhrzeit und liegt in der **Mitte der
 * Schicht** (Personalsteuerung 5.2: 02:00-10:00 mit 30 min → 05:45-06:15;
 * eine halbe Minute fällt in den ersten Teil). `{ from, to }` in Minuten ab
 * Mitternacht des Starttags, `null` ohne Pause.
 */
function shiftBreakRange(shift) {
  const pause = shift.breakMinutes || 0
  if (pause <= 0) return null
  const start = timeToMinutes(shift.startTime)
  const from = start + Math.floor((shiftSpanMinutes(shift) - pause) / 2)
  return { from, to: from + pause }
}

/**
 * Gearbeitete Abschnitte einer Schicht je Kalendertag, die Pause in der
 * Mitte herausgeschnitten (`shiftBreakRange`), an Mitternacht geteilt:
 *
 *   [{ date, from, to, minutes, start, end, startedPreviousDay }]
 *   from, to             Minuten des Tages, `to` bis 1440 (= Mitternacht)
 *   start, end           Ortszeit `YYYY-MM-DDTHH:MM` (Ende um Mitternacht =
 *                        Folgetag T00:00)
 *   startedPreviousDay   der Abschnitt liegt am Folgetag - die Arbeit hat
 *                        vor 0 Uhr begonnen (§ 3b Abs. 3 Nr. 1 EStG, 40 %
 *                        für 0-4 Uhr; die Zuschläge rechnet TASK-059)
 *
 * Grundlage für Stunden, Lohnkosten, Vertragsstand und Minijob-Grenze: jede
 * Minute zählt an ihrem Kalendertag, auch über Monats- und Jahreswechsel
 * (31.12. 22:00-06:00 → 2 h Dezember, 6 h Januar). Wanduhr, siehe
 * `shiftEndsNextDay`.
 */
function shiftWorkIntervals(shift) {
  const start = timeToMinutes(shift.startTime)
  const end = start + shiftSpanMinutes(shift)
  const pause = shiftBreakRange(shift)
  const ranges = pause
    ? [
        [start, pause.from],
        [pause.to, end],
      ]
    : [[start, end]]
  return splitAtMidnight(shift.date, ranges)
}

/**
 * Anwesenheit von Beginn bis Ende je Kalendertag, ohne die Pause
 * herauszuschneiden (wie die Besetzung des Verkaufs zählt): Abschnitte wie
 * `shiftWorkIntervals`.
 */
function shiftPresenceIntervals(shift) {
  const start = timeToMinutes(shift.startTime)
  return splitAtMidnight(shift.date, [[start, start + shiftSpanMinutes(shift)]])
}

/** Arbeitsminuten einer Schicht je Kalendertag: `[{ date, minutes }]`. */
function shiftMinutesByDate(shift) {
  const byDate = new Map()
  for (const part of shiftWorkIntervals(shift)) {
    byDate.set(part.date, (byDate.get(part.date) || 0) + part.minutes)
  }
  return [...byDate].map(([date, minutes]) => ({ date, minutes }))
}

/**
 * Tag, dem eine Schicht für Hinweise (geschlossener Tag) gehört: der mit den
 * meisten Arbeitsminuten, bei Gleichstand der Starttag. Die Nachtschicht
 * So 23:00-05:00 gehört so zum Montag, Mo 23:00-05:00 zum Dienstag.
 */
function shiftMainDate(shift) {
  let main = { date: shift.date, minutes: -1 }
  for (const part of shiftMinutesByDate(shift)) {
    if (part.minutes > main.minutes) main = part
  }
  return main.date
}

const MAX_REPEAT_DAYS = 26 * 7
const REPEAT_SPECIAL_DAYS = ['sonderoeffnung', 'wie-sonntag', 'teigtag']
const WEEKDAY_NAMES = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']

/** Zeiten der Quellwoche, je Person und Wochentag des Beginns. */
function repeatPatternFromShifts(shifts) {
  return shifts.map(
    ({ employeeId, date, startTime, endTime, breakMinutes }) => ({
      employeeId,
      weekdays: [isoWeekday(date)],
      startTime,
      endTime,
      breakMinutes,
    })
  )
}

/** Validiert Uhrzeiten und Überschneidungen im zyklischen Wochenmuster. */
function checkRepeatPattern(pattern) {
  const byEmployee = new Map()
  // Ein beliebiger Montag genügt. Die letzte Schicht wird auch gegen den
  // Anfang der nächsten Woche geprüft (So auf Mo).
  const monday = '2027-01-04'
  for (const [index, row] of pattern.entries()) {
    const check = checkShiftTimes(row.startTime, row.endTime, row.breakMinutes)
    if (!check.ok) {
      return { ...check, message: `Musterzeile ${index + 1}: ${check.message}` }
    }
    if (!byEmployee.has(row.employeeId)) byEmployee.set(row.employeeId, [])
    for (const weekday of row.weekdays) {
      byEmployee.get(row.employeeId).push({
        ...row,
        date: addDays(monday, weekday - 1),
        weekday,
        line: index + 1,
      })
    }
  }
  for (const shifts of byEmployee.values()) {
    shifts.sort(
      (a, b) =>
        a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)
    )
    const nextWeek = { ...shifts[0], date: addDays(shifts[0].date, 7) }
    for (const [index, shift] of shifts.entries()) {
      const next = shifts[index + 1] ?? nextWeek
      if (shiftsOverlap(shift, next)) {
        const describe = (s) =>
          `Zeile ${s.line} (${WEEKDAY_NAMES[s.weekday - 1]} ${shiftTimeText(
            s
          )})`
        return {
          ok: false,
          code: 'repeat_pattern_overlap',
          message: `Im Wochenmuster überschneiden sich ${describe(
            shift
          )} und ${describe(next)} für dieselbe Person.`,
        }
      }
    }
  }
  return { ok: true }
}

/**
 * Löst ein geprüftes Wochenmuster in Startdaten auf. `days` enthält `dayInfo`
 * bis einschließlich des Folgetags, `existingShifts` auch den Vortag.
 */
function repeatShifts({
  pattern,
  from,
  to,
  days,
  employees,
  absences,
  existingShifts,
}) {
  const byDate = new Map(days.map((day) => [day.date, day]))
  const byEmployee = new Map(
    employees.map((employee) => [employee.id, employee])
  )
  const shiftKey = (employeeId, date) => `${employeeId}/${date}`
  const existingByDate = new Map()
  for (const shift of existingShifts) {
    const key = shiftKey(shift.employeeId, shift.date)
    if (!existingByDate.has(key)) existingByDate.set(key, [])
    existingByDate.get(key).push(shift)
  }
  const absencesByEmployee = new Map()
  for (const absence of absences) {
    if (!absencesByEmployee.has(absence.employeeId)) {
      absencesByEmployee.set(absence.employeeId, [])
    }
    absencesByEmployee.get(absence.employeeId).push(absence)
  }

  const result = { create: [], skipped: [], conflicts: [] }
  for (const date of listDates(from, to)) {
    const weekday = isoWeekday(date)
    for (const {
      employeeId,
      weekdays,
      startTime,
      endTime,
      breakMinutes = 0,
    } of pattern) {
      if (!weekdays.includes(weekday)) continue
      const shift = { date, employeeId, startTime, endTime, breakMinutes }
      const employee = byEmployee.get(employeeId)
      const workDates = shiftMinutesByDate(shift).map((part) => part.date)
      const outside = workDates.find(
        (day) =>
          employee &&
          !withinEmployment(day, employee.entryDate, employee.exitDate)
      )
      if (!employee?.active || outside) {
        result.skipped.push({
          ...shift,
          reason: 'nicht_beschaeftigt',
          reasonDate: outside ?? date,
        })
        continue
      }
      const mainDate = shiftMainDate(shift)
      const day = byDate.get(mainDate)
      const special = REPEAT_SPECIAL_DAYS.includes(day.kind)
      if (special || day.closed) {
        result.skipped.push({
          ...shift,
          reason: special ? 'sondertag' : 'geschlossen',
          reasonDate: mainDate,
          detail: [day.kindLabel, day.kindDetail].filter(Boolean).join(' · '),
        })
        continue
      }
      const personAbsences = absencesByEmployee.get(employeeId) ?? []
      const absent = workDates
        .map((reasonDate) => ({
          reasonDate,
          absence: personAbsences.find((entry) =>
            absenceCovers(entry, reasonDate)
          ),
        }))
        .find(({ absence }) => absence)
      if (absent) {
        result.skipped.push({
          ...shift,
          reason: 'abwesend',
          reasonDate: absent.reasonDate,
          halfDay: Boolean(absent.absence.halfDay),
        })
        continue
      }
      const clash = [addDays(date, -1), date, addDays(date, 1)]
        .flatMap((day) => existingByDate.get(shiftKey(employeeId, day)) ?? [])
        .find((existing) => shiftsOverlap(existing, shift))
      if (clash) {
        result.conflicts.push({
          ...shift,
          existingShiftId: clash.id,
          existingShiftDate: clash.date,
          existingShiftTimes: shiftTimeText(clash),
        })
        continue
      }
      result.create.push(shift)
    }
  }
  return result
}

/**
 * Arbeitsminuten der Schichten einer Person je Kalendertag im Zeitraum
 * `from`…`to`: `[{ shift, date, minutes }]`. Eine Schicht vom Vortag des
 * Zeitraums zählt mit ihrem Teil nach Mitternacht.
 */
function shiftDaysInPeriod(employeeId, shifts, from, to) {
  const previous = addDays(from, -1)
  const out = []
  for (const shift of shifts || []) {
    if (shift.employeeId !== employeeId) continue
    if (shift.date > to || shift.date < previous) continue
    for (const part of shiftMinutesByDate(shift)) {
      if (part.date >= from && part.date <= to && part.minutes > 0) {
        out.push({ shift, date: part.date, minutes: part.minutes })
      }
    }
  }
  return out
}

// ============================================================================
// KALENDER
// ============================================================================

/**
 * Anwesenheit im Verkauf an `date`: `[{ shift, employeeId, from, to }]` (Minuten des
 * Tages) je Schicht einer Person im Verkauf, ohne ganztägige Abwesenheit an
 * dem Tag (eine halbtägige Abwesenheit lässt die Schicht stehen - wann der
 * halbe Tag liegt, ist nicht erfasst). Eine Schicht über Mitternacht zählt am
 * Starttag bis Mitternacht und am Folgetag ab 0 Uhr.
 */
function presentVerkaufShifts(date, employees, shifts, absences) {
  const verkauf = new Set(
    (employees || []).filter((e) => e.area === STAFFING_AREA).map((e) => e.id)
  )
  const away = new Set(
    (absences || [])
      .filter((a) => !a.halfDay && absenceCovers(a, date))
      .map((a) => a.employeeId)
  )
  const previous = addDays(date, -1)
  const out = []
  for (const s of shifts || []) {
    if (s.date !== date && s.date !== previous) continue
    if (!verkauf.has(s.employeeId) || away.has(s.employeeId)) continue
    for (const part of shiftPresenceIntervals(s)) {
      if (part.date === date && part.minutes > 0) {
        out.push({
          shift: s,
          employeeId: s.employeeId,
          from: part.from,
          to: part.to,
        })
      }
    }
  }
  return out
}

/**
 * „Verkauf besetzt“ eines Tages: Personen aus dem Verkauf mit mindestens
 * einer Schicht an `date` (auch dem Teil einer Schicht vom Vortag nach
 * Mitternacht), ohne ganztägige Abwesenheit an dem Tag (eine halbtägige
 * Abwesenheit lässt die Schicht stehen). Nur eine Zahl - wann über den Tag
 * niemand da ist, sagt `verkaufCoverage`.
 */
function verkaufBesetzt(date, employees, shifts, absences) {
  const present = new Set(
    presentVerkaufShifts(date, employees, shifts, absences).map(
      (s) => s.employeeId
    )
  )
  return present.size
}

function minutesToTime(minutes) {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function openingRange(openingHours) {
  if (
    !openingHours ||
    !isValidTime(openingHours.opens) ||
    !isValidTime(openingHours.closes)
  ) {
    return null
  }
  const from = timeToMinutes(openingHours.opens)
  const to = timeToMinutes(openingHours.closes)
  return to > from ? { from, to } : null
}

/** Aneinanderstoßende oder überlappende Abschnitte zusammenführen. */
function connectedRanges(parts) {
  const ranges = []
  for (const part of parts.sort((a, b) => a.from - b.from)) {
    const last = ranges[ranges.length - 1]
    if (last && last.to >= part.from) {
      last.to = Math.max(last.to, part.to)
    } else {
      ranges.push({ from: part.from, to: part.to })
    }
  }
  return ranges
}

/** Möglicher Pausenbeginn in absoluten Minuten, bei leerem Fenster null. */
function breakWindow(shift) {
  const { breakMinutes: planned, requiredMinutes } = breakCheck(shift)
  const breakMinutes = planned || requiredMinutes
  if (!breakMinutes) return null

  const { start, end } = shiftAbsoluteRange(shift)
  const latest = end - breakMinutes
  const sixHours = 6 * 60
  const from = Math.max(start, latest - sixHours)
  const to = Math.min(latest, start + sixHours)
  return { breakMinutes, window: from <= to ? { from, to } : null }
}

function breakCoverForShift(date, shift, infoOn, presentOn) {
  const pause = breakWindow(shift)
  if (!pause) return null
  const { breakMinutes, window } = pause

  const parts = shiftPresenceIntervals(shift)
    .filter((part) =>
      presentOn(part.date).some((entry) => entry.shift === shift)
    )
    .map((part) => {
      const { openingHours, closed } = infoOn(part.date)
      const opening = openingRange(openingHours)
      const midnight = dayNumber(part.date) * DAY_MINUTES
      return {
        date: part.date,
        midnight,
        from: midnight + part.from,
        to: midnight + part.to,
        opening: opening && {
          from: midnight + opening.from,
          to: midnight + opening.to,
        },
        closed,
      }
    })
  const openParts = parts.filter((part) => part.opening)
  // Bei einer Nachtschicht das Fenster nur an einem Öffnungstag anzeigen.
  const displayPart =
    (window &&
      openParts.find(
        (p) => window.to >= p.opening.from && window.from < p.opening.to
      )) ??
    openParts.find((p) => p.to > p.opening.from && p.from < p.opening.to) ??
    openParts[0]
  if (displayPart?.date !== date) return null
  if (!window) {
    return {
      employeeId: shift.employeeId,
      breakMinutes,
      window: null,
      covered: false,
      coveredBy: [],
      outsideOpeningHours: false,
    }
  }

  const { from, to } = window
  const closedParts = []
  const substitutes = new Map()
  for (const part of parts) {
    if (part.closed) {
      closedParts.push({ from: part.from, to: part.to })
    } else if (part.opening) {
      closedParts.push(
        { from: part.from, to: Math.min(part.to, part.opening.from) },
        { from: Math.max(part.from, part.opening.to), to: part.to }
      )
    }
    for (const other of presentOn(part.date)) {
      if (other.employeeId === shift.employeeId) continue
      const overlapFrom = Math.max(from, part.from, part.midnight + other.from)
      const overlapTo = Math.min(
        to + breakMinutes,
        part.to,
        part.midnight + other.to
      )
      if (overlapTo <= overlapFrom) continue
      const available = substitutes.get(other.employeeId) ?? []
      const otherPause = breakWindow(other.shift)
      const fixed = otherPause?.window
      if (fixed && fixed.from === fixed.to) {
        const before = Math.min(overlapTo, fixed.from)
        const after = Math.max(
          overlapFrom,
          fixed.from + otherPause.breakMinutes
        )
        if (before > overlapFrom)
          available.push({ from: overlapFrom, to: before })
        if (overlapTo > after) available.push({ from: after, to: overlapTo })
      } else {
        available.push({ from: overlapFrom, to: overlapTo })
      }
      substitutes.set(other.employeeId, available)
    }
  }
  const fits = (range) =>
    Math.max(from, range.from) <= Math.min(to, range.to - breakMinutes)
  const outsideOpeningHours = connectedRanges(
    closedParts.filter((p) => p.to > p.from)
  ).some(fits)
  const origin = dayNumber(shift.date) * DAY_MINUTES
  const time = (minute) => {
    const offset = minute - origin
    return (
      minutesToTime(offset % DAY_MINUTES) +
      (offset >= DAY_MINUTES ? ' (+1)' : '')
    )
  }
  const coveredBy = outsideOpeningHours
    ? []
    : [...substitutes]
        .flatMap(([employeeId, available]) =>
          connectedRanges(available)
            .filter(fits)
            .map((range) => ({ employeeId, ...range }))
        )
        .sort((a, b) => a.from - b.from || a.employeeId - b.employeeId)
        .map((p) => ({
          employeeId: p.employeeId,
          from: time(p.from),
          to: time(p.to),
        }))

  return {
    employeeId: shift.employeeId,
    breakMinutes,
    window: { from: time(from), to: time(to) },
    covered: outsideOpeningHours || coveredBy.length > 0,
    coveredBy,
    outsideOpeningHours,
  }
}

/**
 * Besetzung des Verkaufs über die Öffnungszeit eines Tages: wer welchen Teil
 * abdeckt und wo niemand da ist. Gezählt werden dieselben Schichten wie bei
 * `verkaufBesetzt`, von Beginn bis Ende. Pausen werden als mögliche
 * Vertretung im Pausenfenster geprüft.
 *
 *   openingHours = { opens, closes } | null
 *
 * `null` ohne Öffnungszeit (geschlossen oder nicht hinterlegt), sonst
 * `{ opens, closes, segments, gaps, breakCover, covered }`:
 *   segments  lückenlos von `opens` bis `closes`, je Abschnitt dieselben
 *             Personen: `[{ from, to, employeeIds }]` (`employeeIds` nach
 *             Beginn ihrer Schicht, leer = unbesetzt)
 *   gaps      die unbesetzten Abschnitte `[{ from, to }]`
 *   covered   true, wenn es keine Lücke und keine unvertretene Pause gibt
 */
function verkaufCoverage(
  date,
  openingHours,
  employees,
  shifts,
  absences,
  dayInfoFor = dayInfo
) {
  const opening = openingRange(openingHours)
  if (!opening) return null
  const { from: opens, to: closes } = opening
  const presentByDate = new Map()
  const presentOn = (day) => {
    if (!presentByDate.has(day)) {
      presentByDate.set(
        day,
        presentVerkaufShifts(day, employees, shifts, absences)
      )
    }
    return presentByDate.get(day)
  }
  const infoOn = (day) =>
    day === date ? { openingHours, closed: false } : dayInfoFor(day)
  const breakCover = presentOn(date)
    .map(({ shift }) => breakCoverForShift(date, shift, infoOn, presentOn))
    .filter(Boolean)
  const present = presentOn(date)
    .map((s) => ({
      employeeId: s.employeeId,
      from: Math.max(s.from, opens),
      to: Math.min(s.to, closes),
    }))
    .filter((s) => s.to > s.from)
    .sort((a, b) => a.from - b.from || a.employeeId - b.employeeId)

  const points = new Set([opens, closes])
  for (const s of present) {
    points.add(s.from)
    points.add(s.to)
  }
  const sorted = [...points].sort((a, b) => a - b)
  const segments = []
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const from = sorted[i]
    const to = sorted[i + 1]
    const ids = []
    for (const s of present) {
      if (s.from <= from && s.to >= to && !ids.includes(s.employeeId)) {
        ids.push(s.employeeId)
      }
    }
    const last = segments[segments.length - 1]
    if (last && last.employeeIds.join(',') === ids.join(',')) {
      last.to = to
    } else {
      segments.push({ from, to, employeeIds: ids })
    }
  }
  const out = segments.map((seg) => ({
    from: minutesToTime(seg.from),
    to: minutesToTime(seg.to),
    employeeIds: seg.employeeIds,
  }))
  const gaps = out
    .filter((seg) => seg.employeeIds.length === 0)
    .map((seg) => ({ from: seg.from, to: seg.to }))
  return {
    opens: openingHours.opens,
    closes: openingHours.closes,
    segments: out,
    gaps,
    breakCover,
    covered: gaps.length === 0 && breakCover.every((pause) => pause.covered),
  }
}

/**
 * Tagesliste des Kalenders `from`…`to`:
 * `[{ date, weekday, holidayName, restDay, closed, weight, halfDayName,
 * openingHours, kind, kindLabel, kindDetail, calendar, verkaufBesetzt,
 * besetzung }]` (`besetzung` aus `verkaufCoverage`, `null` ohne
 * Öffnungszeit). `calendar` (optional) = Kalender der Bäckerei, siehe
 * `dayInfo`.
 */
function calendarDays(
  from,
  to,
  closedWeekdays,
  employees,
  shifts,
  absences,
  calendar
) {
  const infoOn = (date) => dayInfo(date, closedWeekdays, calendar)
  return listDates(from, to).map((date) => {
    const info = infoOn(date)
    return {
      ...info,
      verkaufBesetzt: verkaufBesetzt(date, employees, shifts, absences),
      besetzung: verkaufCoverage(
        date,
        info.openingHours,
        employees,
        shifts,
        absences,
        infoOn
      ),
    }
  })
}

// ============================================================================
// STUNDEN (Plan und Soll)
// ============================================================================

/** Änderungen gegenüber dem Vortag, einschließlich eines Wechsels am Monatsersten. */
function contractChangeInMonth(contracts, { from, to }) {
  const change = { hours: false, wage: false, type: false, dates: [] }
  for (const contract of contracts || []) {
    const date = contract.validFrom
    if (date < from || date > to) continue
    const previous = contractAt(contracts, addDays(date, -1))
    if (!previous) continue
    const hours = contract.weeklyHours !== previous.weeklyHours
    const wage =
      contract.hourlyWageCents !== previous.hourlyWageCents ||
      contract.wageMode !== previous.wageMode ||
      contract.responsibilityLevelId !== previous.responsibilityLevelId
    const type = contract.employmentType !== previous.employmentType
    if (hours || wage || type) {
      change.hours ||= hours
      change.wage ||= wage
      change.type ||= type
      change.dates.push(date)
    }
  }
  return change.dates.length ? { ...change, dates: change.dates.sort() } : null
}

function contractNumber(value) {
  if (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value))
    return Number(value)
  return typeof value === 'number' ? value : NaN
}

/** Prüft und normalisiert die angegebenen Vertragsfelder eines Schreibzugriffs. */
function checkContractFields(input) {
  const fields = {}
  const { employmentType, weeklyHours, hourlyWageCents, employmentConfirmed } =
    input
  if (employmentType !== undefined) {
    if (employmentType !== null && !EMPLOYMENT_TYPES.includes(employmentType)) {
      return {
        message: `Beschäftigungsart muss eines von ${EMPLOYMENT_TYPES.join(
          ', '
        )} sein.`,
      }
    }
    fields.employmentType = employmentType
  }
  if (weeklyHours !== undefined) {
    if (weeklyHours === null || weeklyHours === '') fields.weeklyHours = null
    else {
      const hours = contractNumber(weeklyHours)
      if (!Number.isFinite(hours) || hours < 0 || hours > 60) {
        return { message: 'Wochenstunden muss eine Zahl von 0 bis 60 sein.' }
      }
      fields.weeklyHours = round2(hours)
    }
  }
  if (hourlyWageCents !== undefined) {
    if (hourlyWageCents === null || hourlyWageCents === '')
      fields.hourlyWageCents = null
    else {
      const wage = contractNumber(hourlyWageCents)
      if (!isWageCents(wage)) {
        return {
          message:
            'Stundenlohn bitte in Cent als ganze Zahl von 1 bis 99999 angeben (0,01 € bis 999,99 €).',
        }
      }
      fields.hourlyWageCents = wage
    }
  }
  if (employmentConfirmed !== undefined) {
    if (typeof employmentConfirmed !== 'boolean') {
      return {
        message:
          'Die Bestätigung der Beschäftigungsart muss true oder false sein.',
      }
    }
    fields.employmentConfirmed = employmentConfirmed
  }
  return { fields }
}

/**
 * Schreibt bei einem Stand „Inhaber (unbezahlt)“ die Lohnfelder fest auf
 * leer (`UNPAID_CONTRACT_VALUES`). `fields` sind die geprüften Felder eines
 * Schreibzugriffs, `base` der bisherige Stand (ohne Art in `fields` gilt
 * dessen Art).
 */
function withUnpaidContractValues(fields, base) {
  const type =
    fields.employmentType !== undefined
      ? fields.employmentType
      : base?.employmentType ?? null
  return isUnpaidEmploymentType(type)
    ? { ...fields, ...UNPAID_CONTRACT_VALUES }
    : fields
}

/** Vergleicht angegebene Felder mit einem Stand, auch bei DECIMAL als Text. */
function changedContractFields(current, fields) {
  return Object.fromEntries(
    Object.entries(fields).filter(([key, value]) => {
      const previous = current?.[key] ?? null
      if (
        (key === 'weeklyHours' || key === 'hourlyWageCents') &&
        previous !== null &&
        value !== null
      ) {
        return contractNumber(previous) !== contractNumber(value)
      }
      return previous !== value
    })
  )
}

function contractsEqual(a, b) {
  return Object.keys(changedContractFields(a, b)).length === 0
}

function validFromWithinEmployment(validFrom, entryDate, exitDate) {
  return (
    isValidDate(validFrom) && withinEmployment(validFrom, entryDate, exitDate)
  )
}

/**
 * Soll-Minuten je Öffnungstag: Wochenstunden ÷ Zahl der offenen Wochentage
 * (6 beim Ruhetag Montag - dieselbe 6-Tage-Woche wie beim Urlaub). `null`
 * ohne Wochenstunden oder ohne offenen Wochentag. Für bezahlte Abwesenheit
 * mit Tagesgewicht liefert die Funktion einen exakten Minutenbruch.
 */
function dailyTargetMinutes(weeklyHours, closedWeekdays, paidWeight) {
  if (
    typeof weeklyHours !== 'number' ||
    !Number.isFinite(weeklyHours) ||
    weeklyHours < 0
  ) {
    return null
  }
  const openWeekdays = 7 - closedSet(closedWeekdays).size
  if (openWeekdays <= 0) return null
  if (paidWeight !== undefined) {
    // Vertragsstunden sind Hundertstelstunden, Tagesgewichte ganze oder halbe Tage.
    return {
      numerator: Math.round(weeklyHours * 100) * 60 * (paidWeight * 2),
      denominator: 200 * openWeekdays,
    }
  }
  return (weeklyHours * 60) / openWeekdays
}

/**
 * Geplante Stunden einer Person im Zeitraum `from`…`to` neben dem Soll.
 *
 *   input = {
 *     from, to,
 *     employee: { id, weeklyHours, entryDate, exitDate, contracts? },
 *     shifts:   Schichten (nur die der Person im Zeitraum zählen),
 *     absences: Abwesenheiten (nur die der Person zählen),
 *     closedWeekdays,
 *     payrollDays: true für Tagesabschnitte und bezahlte Abwesenheit,
 *     targetWithPaidAbsences: true für das Ist-Soll mit Feiertagen als Bruchsumme,
 *     modelWork: true für modellierte Arbeitsminuten aus dem Arbeitssoll,
 *   }
 *
 * Plan = Σ (Ende − Beginn − Pause) der Schichten im Zeitraum, egal in
 * welchem Bereich und auch an einem Abwesenheits- oder geschlossenen Tag
 * (das ist beim Anlegen ein Hinweis, kein Fehler). Eine Schicht über
 * Mitternacht zählt jede Minute an ihrem Kalendertag (`shiftWorkIntervals`):
 * eine Schicht vom Vortag des Zeitraums mit ihrem Teil nach 0 Uhr, eine am
 * letzten Tag nur bis Mitternacht. `input.shifts` muss darum den Vortag von
 * `from` mit abdecken. `shiftCount` = Schichten mit Minuten im Zeitraum.
 *
 * Mit `employee.contracts` (auch []) gilt der jeweilige Stand pro Tag.
 * Bei einer Schicht ohne gültigen Stand an einem ihrer Tage bleibt das Soll
 * offen.
 * Soll = Σ Tagessoll (`dailyTargetMinutes`) × Gewicht je Öffnungstag im
 * Zeitraum, an denen die Person beschäftigt ist. Ein Tag mit Urlaub oder
 * „abwesend“ (geplant oder genehmigt) zählt nicht, ein halber Tag zur
 * Hälfte (`CREDITED_ABSENCE_TYPES`; „frei“ mindert das Soll nicht).
 * Ruhetag und Feiertage zählen nicht, 24.12./31.12. halb. Eine volle Woche
 * ohne Feiertag ergibt genau die Wochenstunden, ein Monat im Mittel
 * Wochenstunden × 13/3.
 * Im Lohnmodus hat eine Schicht Vorrang vor Urlaub/Abwesenheit. In diesem
 * Fall bleibt das Tagessoll stehen. `paidAbsenceDays` enthält die übrigen
 * Gutschriften und Feiertage an sonst offenen Wochentagen.
 *
 * Ergebnis (Minuten, ganzzahlig gerundet):
 *   `{ employeeId, from, to, weeklyHours, plannedMinutes, shiftCount,
 *      targetMinutes, diffMinutes, targetDays, creditedDays, status }`
 *   status        'ok' | 'no-target' (keine Wochenstunden: Soll und
 *                 Differenz `null` = „offen“, nie 0)
 *   targetDays    Öffnungstage, die ins Soll eingehen (Summe der Gewichte)
 *   creditedDays  Öffnungstage, die Urlaub/abwesend vom Soll abziehen
 */
function plannedHours(input) {
  const { from, to, employee } = input
  const shiftDays = input.modelWork
    ? []
    : shiftDaysInPeriod(employee.id, input.shifts, from, to)
  const workedDates = input.payrollDays && new Set(shiftDays.map((d) => d.date))
  const paidAbsenceDays = []
  const credited = (input.absences || []).filter(
    (a) =>
      a.employeeId === employee.id && CREDITED_ABSENCE_TYPES.includes(a.type)
  )

  let openDays = 0
  let creditedDays = 0
  let employedDays = 0
  let unpaidDays = 0
  const daysByTarget = new Map()
  let exactTarget = { numerator: 0, denominator: 1 }
  let modeledMinutes = 0
  let modeledNumerator = 0
  for (const date of listDates(from, to)) {
    if (!withinEmployment(date, employee.entryDate, employee.exitDate)) continue
    const day = dayInfo(date, input.closedWeekdays)
    const w = day.weight
    const weeklyHours = contractNumber(termsAt(employee, date)?.weeklyHours)
    const perDay = dailyTargetMinutes(weeklyHours, input.closedWeekdays)
    const worked = workedDates && workedDates.has(date)
    const absence = credited.find((a) => absenceCovers(a, date))
    const credit =
      absence && !worked ? (absence.halfDay ? Math.min(w, 0.5) : w) : 0
    const paidWeight = worked ? 0 : day.holidayName && !day.restDay ? 1 : credit
    if (input.payrollDays && paidWeight > 0) {
      const minuteRatio = dailyTargetMinutes(
        weeklyHours,
        input.closedWeekdays,
        paidWeight
      )
      paidAbsenceDays.push({
        date,
        minuteRatio,
        minutes: minuteRatio
          ? minuteRatio.numerator / minuteRatio.denominator
          : null,
      })
    }
    if (input.targetWithPaidAbsences && exactTarget) {
      const weight = w - credit + paidWeight
      if (weight > 0) {
        const ratio = dailyTargetMinutes(
          weeklyHours,
          input.closedWeekdays,
          weight
        )
        // Die Öffnungswoche ist für den ganzen Zeitraum gleich. Damit
        // haben auch die Tagesbrüche denselben Nenner.
        exactTarget = ratio && {
          numerator: exactTarget.numerator + ratio.numerator,
          denominator: ratio.denominator,
        }
      }
    }
    // Inhaber (unbezahlt, TASK-091): Wochenstunden sind freiwillig. Fehlen
    // sie an einem unbezahlten Tag, hat der Tag kein Soll - nicht „offen“.
    const unpaidDay = Boolean(employee.contracts) && unpaidAt(employee, date)
    employedDays += 1
    if (unpaidDay) unpaidDays += 1
    if (w === 0) continue
    openDays += w
    creditedDays += credit
    if (employee.contracts && w > credit && !(unpaidDay && perDay === null)) {
      daysByTarget.set(perDay, (daysByTarget.get(perDay) || 0) + w - credit)
    }
    if (input.modelWork && perDay !== null && w > credit) {
      // Ganze Minuten über die Öffnungstage verteilen und erst die
      // laufende Summe runden, damit keine Tagesrundungen auflaufen.
      const { numerator, denominator } = dailyTargetMinutes(
        weeklyHours,
        input.closedWeekdays,
        w - credit
      )
      modeledNumerator += numerator
      const before = modeledMinutes
      modeledMinutes = Math.round(modeledNumerator / denominator)
      const minutes = modeledMinutes - before
      if (minutes > 0) shiftDays.push({ date, minutes })
    }
  }
  creditedDays = round2(creditedDays)
  const targetDays = round2(openDays - creditedDays)

  const weeklyHours =
    typeof employee.weeklyHours === 'number' &&
    Number.isFinite(employee.weeklyHours)
      ? employee.weeklyHours
      : null
  const perDay = dailyTargetMinutes(weeklyHours, input.closedWeekdays)
  let unroundedTargetMinutes = perDay === null ? null : perDay * targetDays
  if (employee.contracts) {
    // Gleiche Tagessolle gemeinsam rechnen, damit die Rundung bei einem
    // unveränderten Stand exakt der bisherigen Rechnung entspricht.
    unroundedTargetMinutes =
      daysByTarget.has(null) ||
      (daysByTarget.size === 0 &&
        employedDays > 0 &&
        unpaidDays === employedDays) ||
      shiftDays.some((day) => !termsAt(employee, day.date))
        ? null
        : [...daysByTarget].reduce(
            (sum, [minutes, days]) => sum + minutes * days,
            0
          )
  }
  const plannedMinutes = shiftDays.reduce((sum, d) => sum + d.minutes, 0)
  const targetMinutes =
    unroundedTargetMinutes === null
      ? null
      : input.modelWork
      ? modeledMinutes
      : Math.round(unroundedTargetMinutes)
  return {
    ...(input.payrollDays ? { shiftDays, paidAbsenceDays } : {}),
    ...(input.targetWithPaidAbsences && {
      targetMinutesWithPaidAbsences: exactTarget
        ? roundRatio(
            BigInt(exactTarget.numerator),
            BigInt(exactTarget.denominator)
          )
        : null,
    }),
    employeeId: employee.id,
    from,
    to,
    weeklyHours,
    plannedMinutes,
    shiftCount: input.modelWork
      ? null
      : new Set(shiftDays.map((d) => d.shift)).size,
    targetMinutes,
    diffMinutes: targetMinutes === null ? null : plannedMinutes - targetMinutes,
    targetDays,
    creditedDays,
    status: targetMinutes === null ? 'no-target' : 'ok',
    // Ganz als Inhaber (unbezahlt): kein Lohn, ein fehlendes Soll ist nicht offen.
    ...(employedDays > 0 && unpaidDays === employedDays && { unpaid: true }),
  }
}

/** `plannedHours` für jede Person aus `employees`, in deren Reihenfolge. */
function hoursByEmployee(
  from,
  to,
  employees,
  shifts,
  absences,
  closedWeekdays
) {
  return (employees || []).map((employee) =>
    plannedHours({ from, to, employee, shifts, absences, closedWeekdays })
  )
}

// ============================================================================
// ÜBERSTUNDEN (geschätzt) - Stunden der Woche und des Monats mit Stundenlohn
// ============================================================================

/** Woche (Mo-So) um `date`. */
function weekOf(date) {
  const startOffset = 1 - isoWeekday(date)
  return {
    from: addDays(date, startOffset),
    to: addDays(date, startOffset + 6),
  }
}

/** Kalendermonat um `date` (Erster bis Letzter). */
function monthOf(date) {
  const from = `${date.slice(0, 7)}-01`
  return { from, to: addDays(addMonths(from, 1), -1) }
}

/**
 * Monat, zu dem eine Woche gehört: der ihres Donnerstags - wie die
 * Kalenderwoche (ISO 8601) und der Ansichtswechsel Woche → Monat. Die Woche
 * 30.11.-06.12.2026 gehört so zum Dezember; ihre Stunden zählen trotzdem
 * tageweise in den Monat, in dem sie liegen.
 */
function weekMonth(date) {
  return monthOf(addDays(weekOf(date).from, 3))
}

function hourlyWageAt(employee, date, wages) {
  return hourlyRateAt(employee, date, wages)
}

function wageChangedInPeriod(employee, from, to, wages) {
  const rates = new Set(
    listDates(from, to)
      .filter((date) => termsAt(employee, date))
      .map((date) => hourlyWageAt(employee, date, wages))
  )
  return rates.size > 1
}

/**
 * Geschätzte Bezahlung der Überstunden einer Person im Zeitraum:
 * Überstunden × Stundenlohn. Überstunden = Plan − Soll, nur wenn positiv
 * (`plannedHours`); keine Zuschläge. Verrechnet wird nur innerhalb des
 * übergebenen Zeitraums - für den Monat (`monthHours`) heißt das: Minus- und
 * Plusstunden seiner Wochen gleichen sich aus; kein Übertrag zwischen
 * Monaten. Eine Schätzung nach Plan, keine Lohnabrechnung.
 *
 *   hours           Ergebnis von `plannedHours`
 *   hourlyWageCents Stundenlohn in Cent oder `null` (nicht erfasst)
 *   employee        optional, für den Stand am Ende der Woche bzw. des Monats
 *   month           optional, der ganze Monat auch bei einer Rechnung bis heute
 *
 * Ergebnis `{ status, overtimeMinutes, hourlyWageCents, amountCents }`:
 *   'no-target'   kein Soll (keine Wochenstunden) - Überstunden und Betrag
 *                 `null` („offen“), nie 0
 *   'no-overtime' Plan ≤ Soll - 0 Überstunden, Betrag 0 (mit oder ohne Lohn)
 *   'no-wage'     Überstunden, aber kein Stundenlohn - Betrag `null`
 *                 („Stundenlohn offen“), nie 0
 *   'ok'          Betrag = round(Überstunden-Minuten × Cent ÷ 60)
 */
function overtimePay(hours, hourlyWageCents, employee, month, wages) {
  const wage = employee?.contracts
    ? hourlyWageAt(employee, month?.to ?? hours?.to, wages)
    : knownWage(hourlyWageCents)
  const base = { hourlyWageCents: wage }
  if (
    month &&
    employee?.contracts &&
    wageChangedInPeriod(employee, month.from, month.to, wages)
  ) {
    base.wageChangedInMonth = true
  }
  if (!hours || hours.diffMinutes === null || hours.diffMinutes === undefined) {
    return {
      ...base,
      status: 'no-target',
      overtimeMinutes: null,
      amountCents: null,
    }
  }
  const overtimeMinutes = Math.max(0, hours.diffMinutes)
  if (overtimeMinutes === 0) {
    return {
      ...base,
      status: 'no-overtime',
      overtimeMinutes: 0,
      amountCents: 0,
    }
  }
  if (wage === null) {
    return {
      ...base,
      status: 'no-wage',
      overtimeMinutes,
      amountCents: null,
    }
  }
  return {
    ...base,
    status: 'ok',
    overtimeMinutes,
    amountCents: Math.round((overtimeMinutes * wage) / 60),
  }
}

// ============================================================================
// MONAT BIS HEUTE, LOHNKOSTEN, MINIJOB-GRENZE (vorläufig, 11/2026)
// ============================================================================

/** Minijob-Grenze des Jahres in Cent oder `null` (nicht hinterlegt). */
function minijobLimitCents(year) {
  return lohnParameter(Number(year))?.minijob.limitCents ?? null
}

/**
 * Wo `month` (`{ from, to }`) zu `today` liegt: 'past' (ganz vorbei),
 * 'current' (heute liegt darin) oder 'future' (beginnt nach heute).
 * `today` kommt von der API (Datum der Box), nie aus dem Core.
 */
function monthPhase(month, today) {
  if (!isValidDate(today)) {
    throw new TypeError(`monthPhase: today fehlt oder ist ungültig (${today})`)
  }
  if (today < month.from) return 'future'
  if (today > month.to) return 'past'
  return 'current'
}

function withMonthlyAllowance(amountCents, allowance) {
  return amountCents === null || allowance === null
    ? null
    : amountCents + (allowance ?? 0)
}

/**
 * Geschätzte Lohnkosten = Plan-Stunden × Stundenlohn (brutto, ohne
 * Arbeitgeberanteile und Zuschläge). Ohne Stundenlohn bei geplanten Stunden
 * `amountCents: null` („Stundenlohn offen“), nie 0; ohne geplante Stunden
 * 0 € - mit oder ohne Lohn.
 * Mit `input: { employee, shifts, from, to }` und `employee.contracts` zählt
 * der Lohn je Kalendertag der Schichtminuten (eine Schicht über Mitternacht
 * nach Mitternacht mit dem Lohn des Folgetags); `input.shiftDays` (aus
 * `shiftDaysInPeriod`) ersetzt `shifts`. Bei mehreren Sätzen gibt es keinen einzelnen
 * `hourlyWageCents` für die Lohnkosten. Gerundet wird nach dem Summieren.
 * `minuteRatio` hält die Minuten bezahlter Abwesenheit für die Lohnschätzung
 * als exakten Bruch fest.
 *   `{ status: 'ok' | 'no-wage', plannedMinutes, hourlyWageCents, amountCents }`
 */
function wageCost(plannedMinutes, hourlyWageCents, input) {
  let wage = knownWage(hourlyWageCents)
  let centMinutes = wage === null ? 0 : plannedMinutes * wage
  let fractionalCentMinutes = 0n
  let minuteDenominator = 1n
  let missingWage = plannedMinutes > 0 && wage === null
  if (input?.employee.contracts) {
    const { employee, shifts, from, to, wages } = input
    const rates = new Set()
    centMinutes = 0
    missingWage = false
    const days =
      input.shiftDays ?? shiftDaysInPeriod(employee.id, shifts, from, to)
    for (const day of days) {
      // Arbeit als Inhaber (unbezahlt) kostet keinen Lohn (TASK-091).
      if (unpaidAt(employee, day.date)) continue
      const dayWage = hourlyWageAt(employee, day.date, wages)
      if (dayWage === null) {
        missingWage = true
        break
      }
      rates.add(dayWage)
      if (day.minuteRatio) {
        const numerator = BigInt(day.minuteRatio.numerator) * BigInt(dayWage)
        const denominator = BigInt(day.minuteRatio.denominator)
        if (minuteDenominator === denominator) {
          fractionalCentMinutes += numerator
        } else {
          fractionalCentMinutes =
            fractionalCentMinutes * denominator + numerator * minuteDenominator
          minuteDenominator *= denominator
        }
      } else {
        centMinutes += day.minutes * dayWage
      }
    }
    wage =
      rates.size === 0
        ? hourlyWageAt(employee, to, wages)
        : rates.size === 1
        ? [...rates][0]
        : null
  }
  const allowance = input?.monthlyAllowanceCents
  const missingExit = allowance === null
  const amountCents =
    minuteDenominator === 1n
      ? Math.round(centMinutes / 60)
      : roundRatio(
          BigInt(centMinutes) * minuteDenominator + fractionalCentMinutes,
          minuteDenominator * 60n
        )
  return {
    ...(missingExit || allowance ? { monthlyAllowanceCents: allowance } : {}),
    status: missingWage || missingExit ? 'no-wage' : 'ok',
    plannedMinutes,
    hourlyWageCents: missingWage ? null : wage,
    amountCents: withMonthlyAllowance(
      missingWage ? null : amountCents,
      allowance
    ),
  }
}

/** Erwarteter Nebenverdienst am letzten Beschäftigungstag des Monats. */
function otherMinijobForMonth(employee, month) {
  const { entryDate, exitDate, taxProfiles } = employee
  const to = exitDate && exitDate < month.to ? exitDate : month.to
  if (to < month.from || !withinEmployment(to, entryDate, exitDate)) return null
  return taxProfileAt(taxProfiles, to)?.otherMinijobCents ?? null
}

/** Monatsstunden aus der Woche, je Kalendertag mit seinem Vertragsstand. */
function contractForecastAmount(employee, dates, daysInMonth, wages) {
  // Wochenstunden sind in Hundertsteln gespeichert. Erst den Monatswert runden.
  let centHundredths = 0
  for (const date of dates) {
    const hours = contractNumber(termsAt(employee, date).weeklyHours)
    const rate = hourlyRateAt(employee, date, wages)
    if (!Number.isFinite(hours) || rate === null) return null
    centHundredths += Math.round(hours * 100) * rate
  }
  return Math.round((centHundredths * 13) / (3 * daysInMonth * 100))
}

function employedMinijobDates(employee, month) {
  return listDates(month.from, month.to).filter(
    (date) =>
      withinEmployment(date, employee.entryDate, employee.exitDate) &&
      termsAt(employee, date)?.employmentType === 'minijob'
  )
}

/**
 * Minijob-Prüfung des ganzen Monats einschließlich beitragspflichtiger
 * Zuschläge und Sachbezüge. Genau die Grenze ist noch in Ordnung.
 * Ein beschäftigter Tag mit Minijob-Vertrag genügt, damit die Prüfung läuft.
 * Der Schichtlohn und die Zuschläge zählen für diese Tage, die Sachbezüge
 * nach ihrer Zuordnung in `monthBenefits`. Ohne Minijob liefert der Aufruf null.
 */
function minijobCheck(cost, year, input) {
  if (input) {
    const { employee, month, shifts, wages, payrollCost } = input
    if (employee.contracts) {
      const minijobDates = employedMinijobDates(employee, month)
      if (minijobDates.length === 0) return null
      if (payrollCost) cost = payrollCost
      else {
        const workDays = shiftDaysInPeriod(
          employee.id,
          shifts,
          month.from,
          month.to
        ).filter((day) => minijobDates.includes(day.date))
        cost = wageCost(
          workDays.reduce((sum, day) => sum + day.minutes, 0),
          null,
          {
            employee,
            shiftDays: workDays,
            wages,
            monthlyAllowanceCents: monthlyAllowanceCents(
              employee,
              month,
              wages,
              month.to,
              'minijob'
            ),
            ...month,
          }
        )
      }
    } else if (employee.employmentType !== 'minijob') return null
  }
  const surchargeCents = input ? input.minijobSvLiableCents : 0
  const limitCents = minijobLimitCents(year)
  const otherMinijobCents = input
    ? otherMinijobForMonth(input.employee, input.taxProfileMonth ?? input.month)
    : null
  const { meal, benefit } = input?.benefits ?? {}
  const mealCents = meal ? meal.minijobCents : 0
  const voucherCents = benefit ? benefit.minijobCents : 0
  const voucherVariants = voucherCents === null ? benefit?.variants : undefined
  const baseCents =
    cost.amountCents === null || surchargeCents == null || mealCents === null
      ? null
      : cost.amountCents + surchargeCents + mealCents
  const outcome = (additionalCents) => {
    const plannedCostCents =
      baseCents === null || additionalCents === null
        ? null
        : baseCents + additionalCents
    const totalCents =
      plannedCostCents === null
        ? null
        : plannedCostCents + (otherMinijobCents ?? 0)
    const remaining =
      limitCents === null || totalCents === null
        ? null
        : limitCents - totalCents
    return {
      limitCents,
      plannedCostCents,
      otherMinijobCents,
      totalCents,
      overCents: remaining !== null && remaining < 0 ? -remaining : null,
      remainingCents: remaining === null ? null : Math.max(0, remaining),
    }
  }
  const base = outcome(voucherCents)
  if (limitCents === null) return { ...base, status: 'no-limit' }
  if (cost.monthlyAllowanceCents === null) return { ...base, status: 'no-exit' }
  if (cost.amountCents === null)
    return { ...base, status: cost.status ?? 'no-wage' }
  if (surchargeCents == null) return { ...base, status: 'no-surcharges' }
  if (base.plannedCostCents === null) {
    return {
      ...base,
      status: 'open-benefit',
      ...(baseCents === null || !voucherVariants
        ? {}
        : {
            variants: {
              ifFree: outcome(voucherVariants.ifFree.minijobCents),
              ifTaxable: outcome(voucherVariants.ifTaxable.minijobCents),
            },
          }),
    }
  }
  return { ...base, status: base.overCents === null ? 'ok' : 'over' }
}

/**
 * Jahresprognose für die Tage mit Minijob-Stand. Unbekannter Nebenverdienst
 * bleibt getrennt offen, wie bei der Monatsprüfung.
 */
function minijobYearForecast({
  year,
  employee,
  shifts = [],
  absences = [],
  closedWeekdays,
  wages,
  surchargeProfiles,
  benefitOverrides,
  overtimeChoices,
  today,
}) {
  if (!employee.contracts?.length) return null
  // Die Monatslohnschätzung verwendet ihrerseits die Grenzprüfung aus diesem Kern.
  const { fullMonthMinijobCheck } = require('./lohn-monat.core')
  const months = []
  let hasMinijobMonth = false
  for (let index = 1; index <= 12; index += 1) {
    const month = `${year}-${String(index).padStart(2, '0')}`
    const period = monthOf(`${month}-01`)
    const minijobDates = employedMinijobDates(employee, period)
    hasMinijobMonth ||= minijobDates.length > 0
    // Ein Stand gilt bis zum nächsten. Ist der erste Beschäftigungstag
    // eines Monats abgedeckt, sind es auch alle folgenden.
    const firstDay =
      employee.entryDate && employee.entryDate > period.from
        ? employee.entryDate
        : period.from
    const missingContract =
      firstDay <= period.to &&
      withinEmployment(firstDay, employee.entryDate, employee.exitDate) &&
      !termsAt(employee, firstDay)
    if (!minijobDates.length && !missingContract) continue

    const past = monthPhase(period, today) === 'past'
    const hasShifts = shiftDaysInPeriod(
      employee.id,
      shifts,
      period.from,
      period.to
    ).some((day) => minijobDates.includes(day.date))
    const source =
      hasShifts && past
        ? 'ist-plan'
        : hasShifts || past || !minijobDates.length
        ? 'plan'
        : 'vertrag'
    const openReason = missingContract
      ? 'no-contract'
      : past && !hasShifts
      ? 'no-shifts'
      : null
    const benefitOverride = benefitOverrides?.get(month)
    let check
    if (!openReason && hasShifts) {
      check = fullMonthMinijobCheck({
        month: period,
        employee: { ...employee, benefitOverride },
        shifts,
        absences,
        closedWeekdays,
        wages,
        surchargeProfiles,
        overtimeMode: overtimeChoices?.get(month),
      })
    } else if (!openReason) {
      const allowance = monthlyAllowanceCents(
        employee,
        period,
        wages,
        period.to,
        'minijob'
      )
      const amount = employmentExitOpen(period.from, employee)
        ? null
        : contractForecastAmount(
            employee,
            minijobDates,
            daysInclusive(period.from, period.to),
            wages
          )
      check = minijobCheck(null, year, {
        employee,
        month: period,
        payrollCost: {
          amountCents: withMonthlyAllowance(amount, allowance),
          monthlyAllowanceCents: allowance,
        },
        minijobSvLiableCents: 0,
        benefits: monthBenefits(period, employee, wages, benefitOverride),
      })
    }
    const earningsCents = check?.totalCents ?? null
    months.push({
      month,
      source,
      earningsCents,
      otherMinijobCents: check
        ? check.otherMinijobCents
        : otherMinijobForMonth(employee, period),
      ...(openReason ? { openReason } : {}),
      status:
        earningsCents === null
          ? 'offen'
          : check.status === 'no-limit'
          ? 'no-config'
          : check.status,
    })
  }
  if (!hasMinijobMonth) return null

  const monthlyLimit = minijobLimitCents(year)
  const limitCents = monthlyLimit === null ? null : monthlyLimit * 12
  const totalCents = months.some((month) => month.earningsCents === null)
    ? null
    : months.reduce((sum, month) => sum + month.earningsCents, 0)
  const otherMinijobTotalCents = months.reduce(
    (sum, { otherMinijobCents }) =>
      otherMinijobCents === null ? sum : (sum ?? 0) + otherMinijobCents,
    null
  )
  return {
    year,
    months,
    totalCents,
    limitCents,
    overLimit:
      limitCents === null || totalCents === null
        ? null
        : totalCents > limitCents,
    monthsOver: months.filter((month) => month.status === 'over').length,
    otherMinijobTotalCents,
  }
}

/** Überstunden eines Zeitraums ganz als Inhaber (unbezahlt): kein Betrag. */
const UNPAID_PAY = Object.freeze({
  status: 'unpaid',
  overtimeMinutes: null,
  hourlyWageCents: null,
  amountCents: 0,
})

/** Lohnkosten eines Zeitraums ganz als Inhaber (unbezahlt): 0 €, kein „offen“. */
function unpaidWageCost(plannedMinutes) {
  return {
    status: 'unpaid',
    plannedMinutes,
    hourlyWageCents: null,
    amountCents: 0,
  }
}

/**
 * Bei einem Wechsel im Zeitraum (TASK-091): Plan bleibt alle Stunden, Soll
 * und Differenz gelten nur für den bezahlten Teil - die Differenz ist die
 * Zahl, aus der Überstunden bezahlt werden. `paidPeriod` nennt den Teil.
 */
function withPaidDiff(hours, paid, input) {
  if (paid.status !== 'partial') return hours
  const p = paidHours(hours, paid, input)
  return {
    ...hours,
    targetMinutes: p.targetMinutes,
    diffMinutes: p.diffMinutes,
    status: p.status,
    paidPeriod: {
      from: paid.from,
      to: paid.to,
      plannedMinutes: p.plannedMinutes,
    },
  }
}

/**
 * Plan und Soll des bezahlten Teils (`paidPeriodView`) für Überstunden und
 * Lohnkosten; ohne Wechsel zu „Inhaber (unbezahlt)“ die Stunden selbst.
 */
function paidHours(hours, paid, input) {
  if (paid.status !== 'partial') return hours
  return plannedHours({
    from: hours.from,
    to: hours.to,
    employee: paid.employee,
    shifts: paid.shifts,
    absences: input.absences,
    closedWeekdays: input.closedWeekdays,
  })
}

/**
 * Stunden einer Person in einem Kalendermonat, so wie sie bezahlt werden
 * (vorläufige Entscheidung 11/2026):
 *   - **laufender Monat** ('current'): Plan bis heute gegen Soll bis heute
 *     (Erster bis `today`, einschließlich) - daraus Überstunden und
 *     Bezahlung; der ganze Monat steht daneben (`full`).
 *   - **vergangener Monat** ('past'): der ganze Monat.
 *   - **künftiger Monat** ('future'): nur Plan gegen Soll des ganzen Monats,
 *     noch keine Überstunden (`pay.status: 'future'`, Betrag `null`).
 * Im Monat verrechnen sich Minus- und Plusstunden der Wochen (netto:
 * Überstunden = max(0, Plan − Soll des Monats bis heute)); kein Übertrag
 * zwischen Monaten. Zuschläge stehen separat als Prognose für den ganzen Monat.
 *
 *   input = { month: { from, to }, today, employee: { id, weeklyHours,
 *             hourlyWageCents, employmentType, entryDate, exitDate, contracts? },
 *             shifts, absences, closedWeekdays }
 *
 * Ergebnis: die Felder von `plannedHours` für den gewerteten Zeitraum
 * (bis heute bzw. ganzer Monat) und dazu
 *   phase     'past' | 'current' | 'future'
 *   asOf      `today` im laufenden Monat, sonst `null`
 *   full      `plannedHours` des ganzen Monats
 *   pay       `overtimePay` des gewerteten Zeitraums; künftig
 *             `{ status: 'future', overtimeMinutes: null, amountCents: null }`
 *   wageCost  `{ toDate: wageCost | null (künftig), full: wageCost }`
 *   minijob   `minijobCheck` der Minijob-Schichten des ganzen Monats,
 *             ohne Minijob `null`
 *   contractChange Vertragsänderungen des ganzen Monats oder `null`
 */
function monthHours(input) {
  const { month, today, employee, wages } = input
  const phase = monthPhase(month, today)
  const common = {
    employee,
    shifts: input.shifts,
    absences: input.absences,
    closedWeekdays: input.closedWeekdays,
  }
  const full = plannedHours({ from: month.from, to: month.to, ...common })
  const counted =
    phase === 'current'
      ? plannedHours({ from: month.from, to: today, ...common })
      : full
  // Inhaber (unbezahlt, TASK-091): Stunden zählen, Lohn und Überstunden nur
  // für den bezahlten Teil des Monats.
  const paid = paidPeriodView({
    employee,
    shifts: input.shifts ?? [],
    period: month,
  })
  const unpaid = paid.status === 'unpaid'
  const payMonth = paid.status === 'partial' ? { ...month, to: paid.to } : month
  const payHours = (hours) => paidHours(hours, paid, input)
  const wage = unpaid ? null : hourlyWageAt(employee, payMonth.to, wages)
  const pay = unpaid
    ? UNPAID_PAY
    : phase === 'future'
    ? {
        status: 'future',
        overtimeMinutes: null,
        hourlyWageCents: wage,
        amountCents: null,
      }
    : overtimePay(payHours(counted), wage, paid.employee, payMonth, wages)
  const cost = (hours) =>
    unpaid
      ? unpaidWageCost(hours.plannedMinutes)
      : wageCost(payHours(hours).plannedMinutes, wage, {
          employee: paid.employee,
          shifts: paid.shifts,
          from: hours.from,
          to: hours.to,
          wages,
          monthlyAllowanceCents: monthlyAllowanceCents(
            paid.employee,
            month,
            wages,
            hours.to
          ),
        })
  const fullCost = cost(full)
  const { minijobSvLiableCents, ...surcharges } = monthWindowMinutes({
    employee,
    shifts: input.shifts ?? [],
    month,
    profiles: input.surchargeProfiles,
    wages,
  })
  // Sachbezug wie in der Lohnschätzung: nur der bezahlte Teil des Monats.
  const benefits = monthBenefits(
    month,
    paid.employee,
    wages,
    unpaid ? undefined : employee.benefitOverride
  )
  return {
    ...withPaidDiff(counted, paid, input),
    ...(unpaid && { unpaid: true }),
    phase,
    asOf: phase === 'current' ? today : null,
    full: unpaid ? { ...full, unpaid: true } : withPaidDiff(full, paid, input),
    pay,
    contractChange: contractChangeInMonth(employee.contracts, month),
    minimumWageWarnings: minimumWageWarnings(employee, month, wages),
    minimumWageConfigured:
      minimumWageCheck(null, month.from).status !== 'no-config',
    wageCost: {
      toDate: phase === 'future' ? null : cost(counted),
      full: fullCost,
    },
    surcharges,
    benefits,
    benefitOverride: employee.benefitOverride ?? null,
    minijob: minijobCheck(fullCost, month.from.slice(0, 4), {
      employee,
      wages,
      month,
      shifts: input.shifts,
      minijobSvLiableCents,
      benefits,
    }),
  }
}

/** Summe geschätzter Lohnkosten: nur bekannte Beträge, `null` wenn keiner. */
function sumWageCosts(costs) {
  let amountCents = null
  let missingWageCount = 0
  for (const c of costs) {
    // Inhaber (unbezahlt) zählen mit 0 € - bekannt, nicht offen.
    if (c.status === 'no-wage') missingWageCount += 1
    else amountCents = (amountCents || 0) + c.amountCents
  }
  return { amountCents, missingWageCount }
}

/** Summen der Stunden eines Zeitraums (siehe `hoursOverview`). */
function periodTotals(hours, withOvertime) {
  const t = {
    plannedMinutes: 0,
    targetMinutes: null,
    overtimeMinutes: null,
    amountCents: null,
    estimatedCount: 0,
    missingWageCount: 0,
    noTargetCount: 0,
  }
  for (const h of hours) {
    t.plannedMinutes += h.plannedMinutes
    if (h.unpaid) {
      // Inhaber (unbezahlt): Stunden und ein freiwilliges Soll zählen mit,
      // fehlendes Soll, Überstunden und Lohn nicht (TASK-091).
      if (h.targetMinutes !== null) {
        t.targetMinutes = (t.targetMinutes || 0) + h.targetMinutes
      }
      continue
    }
    if (h.targetMinutes === null) {
      t.noTargetCount += 1
      continue
    }
    t.targetMinutes = (t.targetMinutes || 0) + h.targetMinutes
    if (!withOvertime) continue
    t.overtimeMinutes = (t.overtimeMinutes || 0) + h.pay.overtimeMinutes
    if (h.pay.status === 'ok') {
      t.amountCents = (t.amountCents || 0) + h.pay.amountCents
      t.estimatedCount += 1
    } else if (h.pay.status === 'no-wage') {
      t.missingWageCount += 1
    }
  }
  // Niemand mit Überstunden fehlt der Lohn und keiner hat welche: 0 €.
  if (
    withOvertime &&
    t.amountCents === null &&
    t.missingWageCount === 0 &&
    t.targetMinutes !== null
  ) {
    t.amountCents = 0
  }
  return t
}

/**
 * Stundenübersicht: je Person Plan, Soll, Differenz und die geschätzte
 * Überstundenbezahlung für die Woche und/oder den Monat, dazu die Summen.
 *
 *   input = {
 *     periods:  { week?: { from, to }, month?: { from, to } },
 *     today,    Datum der Box (`YYYY-MM-DD`) - Pflicht mit `month`
 *     employees: [{ id, weeklyHours, hourlyWageCents, employmentType,
 *                   entryDate, exitDate, contracts? }],
 *     shifts, absences, closedWeekdays   (wie `plannedHours`; Schichten und
 *                                         Abwesenheiten müssen alle Zeiträume
 *                                         abdecken, Schichten auch den
 *                                         Vortag - über Mitternacht)
 *   }
 *
 * `week` ist eine Woche (Mo-So) als **Richtwert**: Plan − Soll der ganzen
 * Woche, `{ ...plannedHours, pay }`. `month` ist ein Kalendermonat nach
 * `monthHours` (bis heute, netto im Monat) - die Zahl, die bezahlt wird.
 *
 * Ergebnis `{ rows, totals }`:
 *   rows[]   `{ employeeId, hourlyWageCents, week?, month? }` in der
 *            Reihenfolge von `employees`
 *   totals   je Zeitraum `{ plannedMinutes, targetMinutes, overtimeMinutes,
 *            amountCents, estimatedCount, missingWageCount, noTargetCount }`
 *            (beim Monat über den gewerteten Zeitraum): Soll und Überstunden
 *            nur über Personen mit Soll (`null`, wenn niemand eins hat); der
 *            Betrag summiert nur Personen mit Lohn (`null`, wenn es keine
 *            Überstunden mit Lohn gibt und welche ohne Lohn - dann ist die
 *            Summe offen, nicht 0); `missingWageCount` = Personen mit
 *            Überstunden ohne Stundenlohn. Der Monat zusätzlich `phase`,
 *            `asOf`, `full: { plannedMinutes, targetMinutes, noTargetCount }`,
 *            `wageCost: { toDate | null, full }` je `{ amountCents,
 *            missingWageCount }` und `minijob: { count, overCount, openCount,
 *            limitCents }`. Künftiger Monat: Überstunden und Betrag `null`.
 */
function hoursOverview(input) {
  const periods = input.periods || {}
  if (periods.month && !isValidDate(input.today)) {
    throw new TypeError('hoursOverview: today fehlt (Pflicht mit month)')
  }
  const common = {
    shifts: input.shifts,
    absences: input.absences,
    closedWeekdays: input.closedWeekdays,
  }
  const rows = (input.employees || []).map((employee) => {
    const wage = hourlyWageAt(
      employee,
      input.today || periods.week?.to,
      input.wages
    )
    const row = { employeeId: employee.id, hourlyWageCents: wage }
    if (periods.week) {
      const hours = plannedHours({
        from: periods.week.from,
        to: periods.week.to,
        employee,
        ...common,
      })
      const paid = paidPeriodView({
        employee,
        shifts: input.shifts ?? [],
        period: periods.week,
      })
      const unpaid = paid.status === 'unpaid'
      row.week = {
        ...withPaidDiff(hours, paid, input),
        ...(unpaid && { unpaid: true }),
        pay: unpaid
          ? UNPAID_PAY
          : overtimePay(
              paidHours(hours, paid, input),
              paid.status === 'partial'
                ? hourlyWageAt(employee, paid.to, input.wages)
                : wage,
              paid.employee,
              paid.status === 'partial'
                ? { ...periods.week, to: paid.to }
                : undefined,
              input.wages
            ),
        minimumWageWarnings: minimumWageWarnings(
          employee,
          periods.week,
          input.wages
        ),
      }
    }
    if (periods.month) {
      row.month = monthHours({
        month: periods.month,
        today: input.today,
        wages: input.wages,
        surchargeProfiles: input.surchargeProfiles,
        employee,
        ...common,
      })
    }
    // Inhaber (unbezahlt) im angezeigten Zeitraum - für die Beschriftung
    // (TASK-091); der Monat geht vor, sonst die Woche.
    if ((row.month ?? row.week)?.unpaid) row.unpaid = true
    return row
  })
  const totals = {}
  if (periods.week) {
    totals.week = periodTotals(
      rows.map((r) => r.week),
      true
    )
  }
  if (periods.month) {
    const phase = monthPhase(periods.month, input.today)
    const months = rows.map((r) => r.month)
    const fullTotals = periodTotals(
      months.map((m) => m.full),
      false
    )
    const minijobs = months.filter((m) => m.minijob)
    totals.month = {
      ...periodTotals(months, phase !== 'future'),
      phase,
      asOf: phase === 'current' ? input.today : null,
      full: {
        plannedMinutes: fullTotals.plannedMinutes,
        targetMinutes: fullTotals.targetMinutes,
        noTargetCount: fullTotals.noTargetCount,
      },
      wageCost: {
        toDate:
          phase === 'future'
            ? null
            : sumWageCosts(months.map((m) => m.wageCost.toDate)),
        full: sumWageCosts(months.map((m) => m.wageCost.full)),
      },
      minijob: {
        count: minijobs.length,
        overCount: minijobs.filter((m) => m.minijob.status === 'over').length,
        openCount: minijobs.filter((m) =>
          [
            'no-wage',
            'no-exit',
            'no-limit',
            'no-surcharges',
            'open-benefit',
          ].includes(m.minijob.status)
        ).length,
        limitCents: minijobLimitCents(periods.month.from.slice(0, 4)),
      },
    }
  }
  return { rows, totals }
}

module.exports = {
  AREAS,
  AREA_LABELS,
  EMPLOYMENT_TYPES,
  UNPAID_CONTRACT_VALUES,
  withUnpaidContractValues,
  isUnpaidEmploymentType,
  unpaidAt,
  paidInMonth,
  ABSENCE_TYPES,
  ABSENCE_TYPE_LABELS,
  ABSENCE_STATUSES,
  STAFFING_AREA,
  CREDITED_ABSENCE_TYPES,
  DEFAULT_CLOSED_WEEKDAYS,
  CARRYOVER_DEADLINE,
  isValidDate,
  isValidTime,
  isoWeekday,
  addDays,
  addMonths,
  daysInclusive,
  listDates,
  easterSunday,
  holidaysSaarland,
  holidayName,
  closedWeekdaysFrom,
  dayInfo,
  dayWeight,
  absenceDays,
  absenceCovers,
  rangesOverlap,
  employedInMonth,
  employmentMonthsInYear,
  proRataEntitlement,
  vacationBalance,
  timeToMinutes,
  minutesToTime,
  DAY_MINUTES,
  checkShiftTimes,
  shiftEndsNextDay,
  shiftSpanMinutes,
  shiftMinutes,
  requiredBreakMinutes,
  breakCheck,
  breakWarning,
  shiftEndDate,
  shiftTimeText,
  shiftsOverlap,
  shiftBreakRange,
  shiftWorkIntervals,
  shiftPresenceIntervals,
  shiftMinutesByDate,
  shiftMainDate,
  MAX_REPEAT_DAYS,
  repeatPatternFromShifts,
  checkRepeatPattern,
  repeatShifts,
  shiftDaysInPeriod,
  verkaufBesetzt,
  verkaufCoverage,
  calendarDays,
  dailyTargetMinutes,
  contractAt,
  taxProfileAt,
  checkContractFields,
  changedContractFields,
  contractsEqual,
  validFromWithinEmployment,
  plannedHours,
  hoursByEmployee,
  MAX_HOURLY_WAGE_CENTS,
  weekOf,
  monthOf,
  round2,
  weekMonth,
  overtimePay,
  MINIJOB_LIMIT_CENTS,
  minijobLimitCents,
  monthPhase,
  wageCost,
  minijobCheck,
  minijobYearForecast,
  otherMinijobForMonth,
  monthHours,
  hoursOverview,
  withinEmployment,
}
