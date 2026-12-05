/**
 * Kennzahlen (TASK-086): Personalkostenquote und Wareneinsatzquote je Monat
 * aus den Bankzahlungen (bereinigte `finance-summary.json`) und den
 * Kassenberichten (`reports.core.aggregateDay` mit `includeVat`).
 *
 * Dependency-freies CommonJS wie `finance-report.core.js`: dieselbe Datei
 * rechnet für die API (`src/routes/finance.routes.js`, `GET
 * /api/finance/kennzahlen`) und die Tests (`tests/unit/kennzahlenCore.test.js`).
 * Die Management-App rechnet nichts nach - sie zeigt an, auch die Hinweise.
 *
 * Rechenregeln:
 *   - Netto-Umsatz = Kasse netto + Rechnungsumsatz netto.
 *     Kasse netto = Bruttoumsatz − USt laut Kassenabschluss
 *     (`daily_summary.vat_totals`); fehlt die Aufteilung an einem Tag, wird
 *     dieser Tag mit `vat.kasse_fallback` herausgerechnet und gezählt
 *     (`estimated_days`). Rechnungsumsatz = Bank `umsatz/rechnung` ÷ (1 + USt).
 *   - Personalkosten = alle Unterkategorien von `personal` (Löhne,
 *     Sozialversicherung, Berufsgenossenschaft …) + `steuern/lohnsteuer`,
 *     saldiert: Erstattungen (positive Beträge, z. B. SV-Erstattungen)
 *     mindern die Kosten. Keine USt.
 *   - Wareneinsatz = alle Unterkategorien von `wareneinsatz`, Verpackung =
 *     `verpackung`, beide saldiert und netto (÷ 1 + USt-Satz, `DEFAULTS.vat`).
 *   - Quote = Kosten ÷ Netto-Umsatz in Prozent. Das 3-Monats-Mittel ist
 *     Σ Kosten ÷ Σ Netto-Umsatz der drei Monate (kein Mittel der Quoten) und
 *     nur dann da, wenn alle drei Monate vollständig sind.
 *   - Vollständig ist ein Monat, wenn die Bankdaten ihn ganz abdecken
 *     (`finance-report.monthCoverage`), die Kasse an jedem Öffnungstag einen
 *     Bericht hat (`finance-report.kasseCoverage`) und er nicht mehr läuft.
 *     Fehlen höchstens `KASSE_TOLERANCE_DAYS` Berichte, zählt der Monat mit
 *     Hinweis trotzdem (fast immer ein Schließtag ohne Kalendereintrag).
 *     Unvollständige Monate stehen mit Hinweis da, zählen aber weder in den
 *     Kacheln noch im 3-Monats-Mittel.
 *   - Ohne Bankdaten keine Kosten, ohne Kassenbericht keine Quote - nie 0.
 *
 * Es ist eine Zahlungssicht (nach Zahltag), keine Buchhaltung: die Lohnsteuer
 * fließt quartalsweise ab, Barlöhne und Barkäufe fehlen. Der Hinweis dazu
 * steht in `notes` jeder Antwort.
 */

'use strict'

const reportsCore = require('./reports.core')
const report = require('./finance-report.core')

/** So viele Monate zeigt die Tabelle (der laufende eingeschlossen). */
const MONTHS_SHOWN = 12

/** Fenster des gleitenden Mittels und der Kacheln, in Monaten. */
const ROLLING_WINDOW = 3

/**
 * So viele Öffnungstage ohne Kassenbericht verträgt ein Monat und zählt
 * trotzdem als vollständig (mit Hinweis). Fast jede Lücke ist ein Schließtag,
 * der nicht in `kalender.yaml` steht (Betriebsferien, ein freier Sonntag) -
 * streng gezählt fiele sonst fast jeder Monat aus den Mitteln. Ein Tag mehr
 * oder weniger verschiebt eine Quote um rund 4 % ihres Werts; ein Monat mit
 * 8 von 26 Tagen bleibt unvollständig.
 */
const KASSE_TOLERANCE_DAYS = 2

/**
 * Die eine Stelle für Annahmen und Richtwerte (alles in Prozent). Ein
 * optionales `hq/data/finance/config/kennzahlen.json` mit derselben Form
 * überschreibt einzelne Werte (`parseConfig`).
 *
 * USt-Sätze (Annahme, weil die Bank nur Bruttobeträge kennt):
 *   - Lebensmittel-Einkauf (`wareneinsatz/*`) 7 %,
 *   - Verpackung 19 %,
 *   - Rechnungsumsatz (Backwaren an Verkaufspartner) 7 %,
 *   - Kassentage ohne USt-Aufteilung im Bericht 7 % (Rückfall),
 *   - Personal ohne USt.
 */
const DEFAULTS = Object.freeze({
  vat: Object.freeze({
    wareneinsatz: 7,
    verpackung: 19,
    rechnung: 7,
    kasse_fallback: 7,
  }),
  benchmarks: Object.freeze({
    personal: Object.freeze({
      reference: 45,
      source: 'Innungs-Betriebsvergleich 2023: 45,3 %',
    }),
    wareneinsatz: Object.freeze({
      from: 24,
      to: 30,
      warn_above: 32,
      source: 'Richtsatz-Korridor BMF 24–30 %',
    }),
    ware_personal: Object.freeze({
      max: 65,
      source: 'Faustregel: höchstens 65 %',
    }),
  }),
})

/** Zuordnung der Bank-Kategorien (Slugs aus `hq/data/finance/config/categories.json`). */
const CATEGORIES = Object.freeze({
  personal: 'personal',
  lohnsteuer: ['steuern', 'lohnsteuer'],
  wareneinsatz: 'wareneinsatz',
  verpackung: 'verpackung',
  rechnung: ['umsatz', 'rechnung'],
})

const FOOTNOTE =
  'Aus Bankzahlungen und Kassenberichten, nach Zahltag, nicht nach ' +
  'Buchhaltung. Barlöhne (Minijobs/Aushilfen), Barkäufe und ' +
  'kalkulatorischer Unternehmerlohn fehlen. Genau wird es mit ' +
  'BWA/Lohnjournal vom Steuerberater.'

// ============================================================================
// Hilfen
// ============================================================================

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function num(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function cents(value) {
  return Math.round(num(value) * 100)
}

function euro(c) {
  return Math.round(c) / 100 || 0
}

/** Prozent mit zwei Nachkommastellen; `null` ohne positive Basis. */
function pct(part, whole) {
  if (!(whole > 0)) return null
  return Math.round((part / whole) * 10000) / 100 || 0
}

/** Bruttobetrag in Cent ohne USt (`rate` in Prozent). */
function netOf(grossCents, rate) {
  return Math.round(grossCents / (1 + rate / 100))
}

/** „7 %“, „1,07“ - für die Hinweistexte. */
function rateText(rate) {
  return `${String(rate).replace('.', ',')} %`
}

function factorText(rate) {
  return String(Math.round((1 + rate / 100) * 10000) / 10000).replace('.', ',')
}

function dayMonth(iso) {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`
}

function monthLabel(month) {
  return reportsCore.monthLabel(month)
}

/** Die `count` Monate bis einschließlich `lastMonth`, älteste zuerst. */
function monthsUntil(lastMonth, count = MONTHS_SHOWN) {
  const out = []
  for (let i = count - 1; i >= 0; i -= 1) {
    out.push(report.addMonths(lastMonth, -i))
  }
  return out
}

// ============================================================================
// Config
// ============================================================================

function validNumber(value, min, max) {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max
  )
}

/**
 * Optionales `config/kennzahlen.json` über die Vorgaben legen. Nur bekannte
 * Schlüssel mit plausiblen Zahlen (USt 0–25 %, Richtwerte 0–100 %) kommen
 * durch; alles andere bleibt bei der Vorgabe. Liefert
 * `{ config, source: 'default' | 'hq', ignored: [Schlüssel] }` - wirft nie.
 */
function parseConfig(text) {
  const config = {
    vat: { ...DEFAULTS.vat },
    benchmarks: {
      personal: { ...DEFAULTS.benchmarks.personal },
      wareneinsatz: { ...DEFAULTS.benchmarks.wareneinsatz },
      ware_personal: { ...DEFAULTS.benchmarks.ware_personal },
    },
  }
  if (text === undefined || text === null) {
    return { config, source: 'default', ignored: [] }
  }
  let raw
  try {
    raw = JSON.parse(String(text))
  } catch {
    return { config, source: 'default', ignored: ['(kein gültiges JSON)'] }
  }
  if (!isPlainObject(raw)) {
    return { config, source: 'default', ignored: ['(kein JSON-Objekt)'] }
  }
  const ignored = []
  let used = 0
  const take = (target, key, value, min, max, path) => {
    if (value === undefined) return
    if (typeof target[key] === 'string') {
      if (typeof value === 'string' && value.trim()) {
        target[key] = value.trim()
        used += 1
      } else ignored.push(path)
      return
    }
    if (validNumber(value, min, max)) {
      target[key] = value
      used += 1
    } else ignored.push(path)
  }
  if (isPlainObject(raw.vat)) {
    for (const key of Object.keys(DEFAULTS.vat)) {
      take(config.vat, key, raw.vat[key], 0, 25, `vat.${key}`)
    }
  }
  if (isPlainObject(raw.benchmarks)) {
    for (const [group, defaults] of Object.entries(DEFAULTS.benchmarks)) {
      const src = raw.benchmarks[group]
      if (!isPlainObject(src)) continue
      for (const key of Object.keys(defaults)) {
        take(
          config.benchmarks[group],
          key,
          src[key],
          0,
          100,
          `benchmarks.${group}.${key}`
        )
      }
    }
  }
  const w = config.benchmarks.wareneinsatz
  if (!(w.from <= w.to && w.to <= w.warn_above)) {
    config.benchmarks.wareneinsatz = { ...DEFAULTS.benchmarks.wareneinsatz }
    ignored.push('benchmarks.wareneinsatz (from ≤ to ≤ warn_above)')
  }
  return { config, source: used > 0 ? 'hq' : 'default', ignored }
}

// ============================================================================
// Kasse und Bank je Monat
// ============================================================================

/**
 * Netto-Umsatz der Kasse eines Monats aus den Tagesberichten (mit
 * `includeVat`). `null`, wenn es im Monat keinen Bericht gibt.
 */
function kasseNetOf(month, days, fallbackRate) {
  const list = (Array.isArray(days) ? days : []).filter(
    (d) =>
      isPlainObject(d) &&
      d.status === 'ok' &&
      typeof d.date === 'string' &&
      d.date.startsWith(`${month}-`)
  )
  if (list.length === 0) return null
  let gross = 0
  let net = 0
  let estimated = 0
  for (const day of list) {
    const g = cents(day.revenue)
    gross += g
    if (isPlainObject(day.vat) && day.vat.available) {
      net += g - cents(day.vat.amount)
    } else {
      net += netOf(g, fallbackRate)
      estimated += 1
    }
  }
  return { gross, net, days: list.length, estimated_days: estimated }
}

/** Saldo (Cent) einer Unterkategorie, `0`, wenn sie im Monat fehlt. */
function subAmount(entry, category, sub) {
  const cat = isPlainObject(entry.categories)
    ? entry.categories[category]
    : null
  if (!isPlainObject(cat) || !isPlainObject(cat.subcategories)) return 0
  return cents(cat.subcategories[sub])
}

/**
 * Saldo (Cent) einer ganzen Kategorie. Maßgeblich ist `amount`; die
 * Unterkategorien braucht es nur für die Aufschlüsselung.
 */
function categoryAmount(entry, category) {
  const cat = isPlainObject(entry.categories)
    ? entry.categories[category]
    : null
  return isPlainObject(cat) ? cents(cat.amount) : 0
}

/**
 * Kosten und Rechnungsumsatz eines Bank-Monats, als positive Kosten in Cent
 * (Abflüsse negativ im Export → Vorzeichen hier gedreht).
 */
function bankFiguresOf(entry, vat) {
  const personalCat = isPlainObject(entry.categories)
    ? entry.categories[CATEGORIES.personal]
    : null
  const detail = {}
  if (isPlainObject(personalCat) && isPlainObject(personalCat.subcategories)) {
    for (const [sub, amount] of Object.entries(personalCat.subcategories)) {
      detail[sub] = -cents(amount)
    }
  }
  const lohnsteuer = -subAmount(entry, ...CATEGORIES.lohnsteuer)
  if (lohnsteuer !== 0) detail.lohnsteuer = lohnsteuer
  const personal = -categoryAmount(entry, CATEGORIES.personal) + lohnsteuer

  const wareGross = -categoryAmount(entry, CATEGORIES.wareneinsatz)
  const packGross = -categoryAmount(entry, CATEGORIES.verpackung)
  const invoiceGross = subAmount(entry, ...CATEGORIES.rechnung)
  return {
    personal,
    personal_detail: detail,
    ware_gross: wareGross,
    ware_net: netOf(wareGross, vat.wareneinsatz),
    pack_gross: packGross,
    pack_net: netOf(packGross, vat.verpackung),
    invoice_gross: invoiceGross,
    invoice_net: netOf(invoiceGross, vat.rechnung),
  }
}

// ============================================================================
// Monatszeile
// ============================================================================

/** Fehlen in einem vergangenen Monat höchstens `KASSE_TOLERANCE_DAYS` Berichte? */
function kasseGapsTolerated(cov) {
  if (!cov || cov.complete || cov.reason !== 'missing_reports') return false
  if (typeof cov.open_days !== 'number') return false
  const missing = cov.open_days - cov.report_days
  return missing > 0 && missing <= KASSE_TOLERANCE_DAYS
}

function bankFlag(coverage) {
  if (coverage.status === 'missing') {
    return { key: 'bank_missing', text: 'keine Bankdaten' }
  }
  if (coverage.status !== 'partial') return null
  const first = coverage.from && coverage.from.endsWith('-01')
  return {
    key: 'bank_partial',
    text: first
      ? `Bankdaten nur bis ${dayMonth(coverage.to)}`
      : `Bankdaten erst ab ${dayMonth(coverage.from)}`,
  }
}

/**
 * Eine Monatszeile. `ctx`: `{ entry, days, today, calendarConfig,
 * reportsPeriod, config }` - `entry` ist der Bank-Monat (oder `null`),
 * `days` die Tagesberichte (mit `includeVat`).
 */
function monthRow(month, ctx) {
  const { config } = ctx
  const coverage = report.monthCoverage(month, ctx.period)
  const running = month === ctx.today.slice(0, 7)
  const flags = []

  // Kasse: Abdeckung wie im Jahresabschluss, Netto aus den USt-Summen.
  const aggregate = reportsCore.aggregateMonth(month, ctx.days)
  const kasseNet = kasseNetOf(month, ctx.days, config.vat.kasse_fallback)
  let kasseCov = null
  if (aggregate.status === 'ok') {
    kasseCov = report.kasseCoverage(month, aggregate, {
      today: ctx.today,
      calendarConfig: ctx.calendarConfig,
      reportsPeriod: ctx.reportsPeriod,
    })
  }

  if (running) {
    flags.push({
      key: 'running',
      text:
        kasseCov && kasseCov.reason === 'running'
          ? kasseCov.note
          : 'Monat läuft noch',
    })
  }
  const bf = coverage.status === 'complete' ? null : bankFlag(coverage)
  if (bf && !(running && bf.key === 'bank_partial')) flags.push(bf)
  if (!kasseNet) {
    flags.push({ key: 'kasse_missing', text: 'keine Kassenberichte' })
  } else if (kasseGapsTolerated(kasseCov)) {
    flags.push({
      key: 'kasse_gaps',
      text: `Kasse: ${kasseCov.report_days} von ${
        kasseCov.open_days
      } Öffnungstagen${
        kasseCov.detail ? ` (${kasseCov.detail})` : ''
      } – zählt mit, meist ein Schließtag`,
    })
  } else if (kasseCov && !kasseCov.complete && kasseCov.reason !== 'running') {
    flags.push({
      key:
        kasseCov.reason === 'missing_reports'
          ? 'kasse_incomplete'
          : 'kasse_unchecked',
      text: kasseCov.note,
    })
  }
  if (kasseNet && kasseNet.estimated_days > 0) {
    flags.push({
      key: 'vat_estimated',
      text: `USt an ${kasseNet.estimated_days} Kassentag${
        kasseNet.estimated_days === 1 ? '' : 'en'
      } geschätzt (÷ ${factorText(config.vat.kasse_fallback)})`,
    })
  }

  const complete =
    !running &&
    coverage.status === 'complete' &&
    Boolean(kasseCov && (kasseCov.complete || kasseGapsTolerated(kasseCov)))

  const hasBank = coverage.status !== 'missing' && isPlainObject(ctx.entry)
  const bank = hasBank ? bankFiguresOf(ctx.entry, config.vat) : null

  const row = {
    month,
    label: monthLabel(month),
    complete,
    flags,
    bank_coverage: coverage.status,
    kasse: kasseNet
      ? {
          gross: euro(kasseNet.gross),
          net: euro(kasseNet.net),
          report_days: kasseNet.days,
          open_days: kasseCov ? kasseCov.open_days : null,
          estimated_days: kasseNet.estimated_days,
        }
      : null,
    revenue: null,
    personal: null,
    wareneinsatz: null,
    verpackung: null,
    ware_personal: null,
    ratios: { personal: null, wareneinsatz: null, ware_personal: null },
    rolling: null,
    // Für das gleitende Mittel und die Kacheln (Cent), nicht für die Antwort.
    _sums: null,
  }
  if (bank) {
    const detail = {}
    for (const [k, v] of Object.entries(bank.personal_detail)) {
      detail[k] = euro(v)
    }
    row.personal = { total: euro(bank.personal), detail }
    row.wareneinsatz = {
      gross: euro(bank.ware_gross),
      net: euro(bank.ware_net),
    }
    row.verpackung = { gross: euro(bank.pack_gross), net: euro(bank.pack_net) }
    row.ware_personal = euro(bank.personal + bank.ware_net)
  }
  if (bank && kasseNet) {
    const revenue = kasseNet.net + bank.invoice_net
    row.revenue = {
      kasse_net: euro(kasseNet.net),
      rechnung_net: euro(bank.invoice_net),
      net: euro(revenue),
    }
    row.ratios = {
      personal: pct(bank.personal, revenue),
      wareneinsatz: pct(bank.ware_net, revenue),
      ware_personal: pct(bank.personal + bank.ware_net, revenue),
    }
    row._sums = {
      revenue,
      personal: bank.personal,
      ware: bank.ware_net,
    }
  }
  return row
}

/** Quoten aus Summen mehrerer Monate (Σ Kosten ÷ Σ Umsatz). */
function ratiosOfSums(rows) {
  let revenue = 0
  let personal = 0
  let ware = 0
  for (const row of rows) {
    revenue += row._sums.revenue
    personal += row._sums.personal
    ware += row._sums.ware
  }
  return {
    personal: pct(personal, revenue),
    wareneinsatz: pct(ware, revenue),
    ware_personal: pct(personal + ware, revenue),
  }
}

/** Status je Kennzahl gegen den Richtwert - die Oberfläche macht Text daraus. */
function judge(ratios, benchmarks) {
  const p = ratios.personal
  const w = ratios.wareneinsatz
  const wp = ratios.ware_personal
  const b = benchmarks
  return {
    personal:
      p === null ? null : p > b.personal.reference ? 'above' : 'at_or_below',
    wareneinsatz:
      w === null
        ? null
        : w > b.wareneinsatz.warn_above
        ? 'warning'
        : w > b.wareneinsatz.to
        ? 'above'
        : w < b.wareneinsatz.from
        ? 'below'
        : 'within',
    ware_personal:
      wp === null ? null : wp > b.ware_personal.max ? 'above' : 'within',
  }
}

// ============================================================================
// Antwort
// ============================================================================

function buildNotes(config) {
  const v = config.vat
  return [
    { key: 'basis', severity: 'info', text: FOOTNOTE },
    {
      key: 'vat',
      severity: 'info',
      text:
        `Netto gerechnet: Kasse mit der Umsatzsteuer aus dem Kassenabschluss, ` +
        `Rechnungsumsatz ÷ ${factorText(v.rechnung)}, Wareneinsatz ` +
        `÷ ${factorText(v.wareneinsatz)} (${rateText(v.wareneinsatz)}), ` +
        `Verpackung ÷ ${factorText(v.verpackung)} (${rateText(
          v.verpackung
        )}), ` +
        `Personal ohne Umsatzsteuer. Die Bank kennt nur Bruttobeträge - die ` +
        `Sätze sind eine Annahme.`,
    },
    {
      key: 'rolling',
      severity: 'info',
      text:
        `Die Lohnsteuer wird quartalsweise gezahlt und steht im Monat der ` +
        `Zahlung - einzelne Monate springen deshalb. Aussagekräftiger ist das ` +
        `Mittel über ${ROLLING_WINDOW} Monate (Summe Kosten ÷ Summe Umsatz), ` +
        `nur aus vollständigen Monaten.`,
    },
  ]
}

/**
 * Kennzahlen der letzten zwölf Monate bis `options.today`.
 *
 * `summary`: bereinigte Zusammenfassung (`finance.parseSummary`);
 * `options.days`: Tagesberichte der Kasse (`readDailyReportsInRange` mit
 * `{ includeVat: true }`) über mindestens diese zwölf Monate;
 * `options.today` (`JJJJ-MM-TT`), `options.calendarConfig`,
 * `options.reportsPeriod` wie beim Jahresabschluss; `options.config` ist das
 * Ergebnis von `parseConfig` (ohne: die Vorgaben).
 *
 * `{ status: 'ok', data }` oder `{ status: 'no-data', reason }`.
 */
function buildKennzahlen(summary, options = {}) {
  if (!isPlainObject(summary) || !Array.isArray(summary.months)) {
    return { status: 'no-data', reason: 'Keine Finanzdaten.' }
  }
  const today = report.isValidMonth(String(options.today || '').slice(0, 7))
    ? String(options.today)
    : null
  if (!today) return { status: 'no-data', reason: 'Kein Stichtag.' }
  const parsed =
    isPlainObject(options.config) && isPlainObject(options.config.config)
      ? options.config
      : parseConfig(null)
  const config = parsed.config
  const byMonth = new Map(
    summary.months
      .filter((m) => isPlainObject(m) && report.isValidMonth(m.month))
      .map((m) => [m.month, m])
  )
  const period = isPlainObject(summary.period) ? summary.period : {}

  const months = monthsUntil(today.slice(0, 7))
  const rows = months.map((month) =>
    monthRow(month, {
      entry: byMonth.get(month) || null,
      days: options.days,
      period,
      today,
      calendarConfig: options.calendarConfig || null,
      reportsPeriod: options.reportsPeriod || null,
      config,
    })
  )

  rows.forEach((row, i) => {
    if (i < ROLLING_WINDOW - 1) return
    const window = rows.slice(i - ROLLING_WINDOW + 1, i + 1)
    if (window.every((r) => r.complete && r._sums)) {
      row.rolling = ratiosOfSums(window)
    }
  })

  const recent = rows
    .filter((r) => r.complete && r._sums)
    .slice(-ROLLING_WINDOW)
  let tiles = null
  if (recent.length > 0) {
    const ratios = ratiosOfSums(recent)
    tiles = {
      months: recent.map((r) => r.month),
      from: recent[0].month,
      to: recent[recent.length - 1].month,
      complete_window: recent.length === ROLLING_WINDOW,
      ratios,
      status: judge(ratios, config.benchmarks),
    }
  }

  return {
    status: 'ok',
    data: {
      today,
      months: rows.map(({ _sums, ...row }) => row),
      tiles,
      rolling_window: ROLLING_WINDOW,
      benchmarks: config.benchmarks,
      vat: config.vat,
      config_source: parsed.source || 'default',
      bank_period: {
        from: report.isValidMonth(String(period.from || '').slice(0, 7))
          ? period.from
          : null,
        to: report.isValidMonth(String(period.to || '').slice(0, 7))
          ? period.to
          : null,
      },
      notes: buildNotes(config),
    },
  }
}

module.exports = {
  DEFAULTS,
  CATEGORIES,
  FOOTNOTE,
  MONTHS_SHOWN,
  ROLLING_WINDOW,
  KASSE_TOLERANCE_DAYS,
  parseConfig,
  kasseNetOf,
  bankFiguresOf,
  buildKennzahlen,
  judge,
}
