/**
 * Finanz-Endpunkte (B4, TASK-038), eingehängt von `hq-data.routes.ts`:
 *
 *   GET /api/finance/summary            bereinigtes finance-summary.json
 *                                       + abgeleitete Reihen (`derived`)
 *   GET /api/finance/months?from=&to=   Monatsreihe Einnahmen/Ausgaben/Ergebnis
 *   GET /api/finance/year[/:year]       Jahresabschluss (vorläufig), ohne Jahr
 *                                       das jüngste mit Bankdaten
 *   GET /api/finance/month[/:month]     Monatsanalyse, ohne Monat der jüngste
 *                                       vollständige
 *   GET /api/finance/transactions?month=&category=&account=&kind=&direction=&q=
 *                                       Einzelbuchungen eines Monats (bereinigt,
 *                                       `finance-transactions.core.js`)
 *   GET /api/finance/transactions/:id   eine Buchung + weitere derselben Gegenseite
 *   GET /api/finance/accounts?year=    Kontostände und Buchungssummen je Konto
 *   GET /api/finance/kennzahlen         Personal- und Wareneinsatzquote der
 *                                       letzten zwölf Monate
 *                                       (`kennzahlen.core.js`, TASK-086)
 *
 * Jahr und Monat rechnet `src/services/finance-report.core.js`; dazu kommen
 * die Monatssummen der Kasse (`HQ_REPORTS_DIR`) für den Kassenabgleich und
 * die Backzettel-Stammdaten mit Kalender (`options.calendarConfig`, von
 * `hq-data.routes.ts`) für die Öffnungstage - ohne sie ist kein Kassenmonat
 * vollständig.
 *
 * Alle nur mit Rolle `inhaber` (401 ohne Sitzung, 403 mit anderer Rolle). Die
 * Rechen- und Bereinigungslogik steht ausschließlich in
 * `src/services/finance.core.js`; hier wird nur gelesen und geantwortet.
 *
 * Datenquelle: `HQ_FINANCE_DIR` oder `<website>/../hq/data/finance`, aufgelöst
 * relativ zu dieser Datei (fünf Ebenen hoch bis zum Workspace - siehe die Tabelle der
 * kaputten Pfade in der Workspace-CLAUDE.md, die genau daran scheitern).
 * Fehlt Verzeichnis oder Datei (etwa in CI), antwortet der Server mit
 * `status: 'no-data'` und loggt das einmal - es gibt bewusst **keinen**
 * Rückfall auf Beispieldaten.
 *
 * Fehlerantworten setzen `message` **und** `error`.
 */

'use strict'

const fs = require('fs')
const path = require('path')
const finance = require('../services/finance.core')
const transactions = require('../services/finance-transactions.core')
const accounts = require('../services/finance-accounts.core')
const report = require('../services/finance-report.core')
const kennzahlen = require('../services/kennzahlen.core')
const reportsCore = require('../services/reports.core')
const reportsFiles = require('../services/reports-files.core')
const { berlinToday } = require('../services/backzettel-reference.core')

/** Optionale Richtwerte/USt-Sätze der Kennzahlen; ohne Datei gelten die Vorgaben. */
const KENNZAHLEN_CONFIG = path.join('config', 'kennzahlen.json')
const {
  createFinanceTransactionSource,
  defaultFinanceDir,
  loadSummary,
} = require('../services/finance-transaction-source')

function sendNoData(res, reason) {
  // 200 mit `status`, nicht 404: der `ApiClient` würde ein 404 als Fehler
  // werfen und die Oberfläche könnte "keine Daten" nicht von "Server kaputt"
  // unterscheiden.
  res.json({
    success: true,
    status: 'no-data',
    data: null,
    message: reason,
  })
}

/**
 * Hängt die Routen an `app`. `auth.requireRole(...roles)` liefert die
 * Rollen-Wache (echte API: `createRoleGuards()` in `hq-data.routes.ts`);
 * `options.financeDir`, `options.reportsDir`, `options.today` (Text oder
 * Funktion) und `options.log` sind für Tests.
 *
 * `options.calendarConfig()` liefert die Backzettel-Stammdaten mit Kalender
 * (Wochenplan + `kalender.yaml`, wie `backzettel-source.ts` sie lädt) oder
 * `null`. Fehlt die Option oder liefert sie nichts, ist kein Kassenmonat
 * vollständig - es gibt dann keinen Kassenabgleich, und die Antwort sagt es.
 */
function install(app, auth, options = {}) {
  const log = options.log || console
  const financeDir =
    options.financeDir || process.env.HQ_FINANCE_DIR || defaultFinanceDir()
  const reportsDir =
    options.reportsDir ||
    reportsFiles.resolveReportsDir(path.join(__dirname, '..', '..', '..', '..'))
  const ownerOnly = auth.requireRole('inhaber')
  const today = () =>
    typeof options.today === 'function'
      ? options.today()
      : options.today || berlinToday()

  /** Stammdaten mit Kalender oder `null` - wirft nie. */
  function calendarConfig() {
    if (typeof options.calendarConfig !== 'function') return null
    try {
      return options.calendarConfig() || null
    } catch (err) {
      log.warn(`[finance] Kalender nicht ladbar: ${err && err.message}`)
      return null
    }
  }

  /** Erster und letzter Kassenbericht überhaupt (für den Hinweistext). */
  function reportsPeriod() {
    const dates = reportsFiles.listReportDates(reportsDir, log.warn)
    return dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null
  }

  /** Was der Core für die Abdeckung der Kasse braucht. */
  function kasseContext() {
    return {
      today: today(),
      calendarConfig: calendarConfig(),
      reportsPeriod: reportsPeriod(),
    }
  }

  /** Monatssummen der Kasse für `months` (`JJJJ-MM`), je Monat oder fehlend. */
  function kasseFor(months) {
    const wanted = months.filter(reportsCore.isValidMonth).sort()
    if (wanted.length === 0) return {}
    const from = reportsCore.monthBounds(wanted[0]).from
    const to = reportsCore.monthBounds(wanted[wanted.length - 1]).to
    const reports = reportsFiles.readDailyReportsInRange(
      reportsDir,
      from,
      to,
      log.error
    )
    const out = {}
    for (const month of wanted) {
      const agg = reportsCore.aggregateMonth(month, reports)
      if (agg.status === 'ok') out[month] = agg
    }
    return out
  }

  function sendReport(res, built) {
    if (built.status !== 'ok') return sendNoData(res, built.reason)
    res.json({ success: true, status: 'ok', data: built.data })
  }

  app.get('/api/finance/summary', ownerOnly, (req, res) => {
    const loaded = loadSummary(financeDir, log)
    if (loaded.status !== 'ok') return sendNoData(res, loaded.reason)
    res.json({
      success: true,
      status: 'ok',
      data: finance.buildSummaryResponse(loaded.summary),
    })
  })

  app.get('/api/finance/months', ownerOnly, (req, res) => {
    const { from, to } = req.query
    if (!finance.isValidMonthParam(from) || !finance.isValidMonthParam(to)) {
      return res.status(400).json({
        success: false,
        error: 'validation',
        message: 'Zeitraum bitte als Monat im Format JJJJ-MM angeben.',
      })
    }
    if (from && to && String(from) > String(to)) {
      return res.status(400).json({
        success: false,
        error: 'validation',
        message: 'Der Beginn des Zeitraums liegt nach seinem Ende.',
      })
    }
    const loaded = loadSummary(financeDir, log)
    if (loaded.status !== 'ok') return sendNoData(res, loaded.reason)
    const range = { from: from || null, to: to || null }
    res.json({
      success: true,
      status: 'ok',
      data: {
        from: range.from,
        to: range.to,
        generated_at: loaded.summary.generated_at,
        months: finance.monthSeries(loaded.summary, range),
        overview: finance.overview(loaded.summary, range),
        cost_structure: finance.costStructure(loaded.summary, range),
        income_structure: finance.incomeStructure(loaded.summary, range),
      },
    })
  })

  const yearHandler = (req, res) => {
    const loaded = loadSummary(financeDir, log)
    if (loaded.status !== 'ok') return sendNoData(res, loaded.reason)
    const years = report.availableYears(loaded.summary)
    const year = req.params.year || years[0]
    if (req.params.year && !report.isValidYear(req.params.year)) {
      return res.status(400).json({
        success: false,
        error: 'validation',
        message: 'Jahr bitte vierstellig angeben (JJJJ).',
      })
    }
    if (!year) return sendNoData(res, 'Keine Monate in den Finanzdaten.')
    const months = Array.from(
      { length: 12 },
      (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`
    )
    sendReport(
      res,
      report.buildYearReport(loaded.summary, year, {
        kasseByMonth: kasseFor(months),
        ...kasseContext(),
      })
    )
  }
  app.get('/api/finance/year', ownerOnly, yearHandler)
  app.get('/api/finance/year/:year', ownerOnly, yearHandler)

  const monthHandler = (req, res) => {
    if (req.params.month && !report.isValidMonth(req.params.month)) {
      return res.status(400).json({
        success: false,
        error: 'validation',
        message: 'Monat bitte im Format JJJJ-MM angeben.',
      })
    }
    const loaded = loadSummary(financeDir, log)
    if (loaded.status !== 'ok') return sendNoData(res, loaded.reason)
    const month = req.params.month || report.latestCompleteMonth(loaded.summary)
    if (!month) return sendNoData(res, 'Keine Monate in den Finanzdaten.')
    const lastYear = report.addMonths(month, -12)
    const kasse = kasseFor([lastYear, month])
    sendReport(
      res,
      report.buildMonthReport(loaded.summary, month, {
        kasse: kasse[month],
        kassePreviousYear: kasse[lastYear],
        ...kasseContext(),
      })
    )
  }
  app.get('/api/finance/month', ownerOnly, monthHandler)
  app.get('/api/finance/month/:month', ownerOnly, monthHandler)

  // -------------------------------------------------------------------------
  // Kennzahlen (Personal- und Wareneinsatzquote je Monat)
  // -------------------------------------------------------------------------

  /** `config/kennzahlen.json` über die Vorgaben gelegt - wirft nie. */
  function kennzahlenConfig() {
    const file = path.join(financeDir, KENNZAHLEN_CONFIG)
    let text = null
    try {
      if (fs.existsSync(file)) text = fs.readFileSync(file, 'utf-8')
    } catch (err) {
      log.warn(`[finance] ${file} nicht lesbar: ${err && err.message}`)
    }
    const parsed = kennzahlen.parseConfig(text)
    if (parsed.ignored.length) {
      log.warn(
        `[finance] ${file}: ignoriert, Vorgabe gilt: ${parsed.ignored.join(
          ', '
        )}`
      )
    }
    return parsed
  }

  app.get('/api/finance/kennzahlen', ownerOnly, (req, res) => {
    const loaded = loadSummary(financeDir, log)
    if (loaded.status !== 'ok') return sendNoData(res, loaded.reason)
    const ctx = kasseContext()
    const lastMonth = ctx.today.slice(0, 7)
    const firstMonth = report.addMonths(
      lastMonth,
      -(kennzahlen.MONTHS_SHOWN - 1)
    )
    const days = reportsFiles.readDailyReportsInRange(
      reportsDir,
      reportsCore.monthBounds(firstMonth).from,
      reportsCore.monthBounds(lastMonth).to,
      log.error,
      { includeVat: true }
    )
    sendReport(
      res,
      kennzahlen.buildKennzahlen(loaded.summary, {
        ...ctx,
        days,
        config: kennzahlenConfig(),
      })
    )
  })

  // -------------------------------------------------------------------------
  // Einzelbuchungen (Buchungsliste, Detailseite)
  // -------------------------------------------------------------------------

  const { transactionMonths, readMonth } = createFinanceTransactionSource({
    financeDir,
    log,
  })

  /** Bankdaten nie im Browser- oder Proxy-Cache ablegen. */
  function noStore(res) {
    res.set('Cache-Control', 'no-store')
  }

  app.get('/api/finance/accounts', ownerOnly, (req, res) => {
    noStore(res)
    const date = today()
    const year =
      req.query.year === undefined ? date.slice(0, 4) : req.query.year
    if (typeof year !== 'string' || !report.isValidYear(year)) {
      return res.status(400).json({
        success: false,
        error: 'validation',
        message: 'Jahr bitte vierstellig angeben (JJJJ).',
      })
    }

    let text
    try {
      text = fs.readFileSync(path.join(financeDir, 'balances.json'), 'utf-8')
    } catch (err) {
      if (err.code === 'ENOENT')
        return sendNoData(res, 'Keine Kontostanddaten gefunden.')
      log.warn('[finance] Kontostanddaten nicht lesbar.')
      return sendNoData(res, 'Die Kontostanddaten sind nicht lesbar.')
    }
    const balances = accounts.parseBalances(text)
    if (balances.status !== 'ok') {
      log.warn(`[finance] ${balances.reason}`)
      return sendNoData(res, balances.reason)
    }
    const rawTransactions = []
    for (const month of transactionMonths()) {
      const list = readMonth(month)
      // Eine fehlende Monatsdatei würde Summen und Umbuchungen still verfälschen.
      if (!Array.isArray(list)) {
        return sendNoData(
          res,
          `Die Buchungen für ${month} sind nicht lesbar - Summen je Konto wären unvollständig.`
        )
      }
      rawTransactions.push(...list)
    }
    sendReport(
      res,
      accounts.buildAccountsResponse({
        accounts: balances.accounts,
        rawTransactions,
        year,
        today: date,
      })
    )
  })

  app.get('/api/finance/transactions', ownerOnly, (req, res) => {
    noStore(res)
    const month = req.query.month
    if (
      month !== undefined &&
      month !== '' &&
      !transactions.isValidMonth(month)
    ) {
      return res.status(400).json({
        success: false,
        error: 'validation',
        message: 'Monat bitte im Format JJJJ-MM angeben.',
      })
    }
    const { filters, errors } = transactions.parseFilters(req.query)
    if (errors.length) {
      return res.status(400).json({
        success: false,
        error: 'validation',
        message: `Ungültiger Filter: ${errors.join(', ')}.`,
      })
    }
    const months = transactionMonths()
    if (months.length === 0) {
      return sendNoData(
        res,
        'Keine Einzelbuchungen gefunden (hq/data/finance/transactions fehlt).'
      )
    }
    const wanted = month || months[months.length - 1]
    const loaded = loadSummary(financeDir, log)
    const labels = transactions.labelsFrom(
      loaded.status === 'ok' ? loaded.summary : null
    )
    res.json({
      success: true,
      status: 'ok',
      data: transactions.buildListResponse({
        month: wanted,
        months,
        rawTransactions: months.includes(wanted) ? readMonth(wanted) : null,
        labels,
        filters,
      }),
    })
  })

  app.get('/api/finance/transactions/:id', ownerOnly, (req, res) => {
    noStore(res)
    const { id } = req.params
    if (!transactions.isValidId(id)) {
      return res.status(400).json({
        success: false,
        error: 'validation',
        message: 'Ungültige Buchungs-ID.',
      })
    }
    const months = transactionMonths()
    if (months.length === 0) {
      return sendNoData(
        res,
        'Keine Einzelbuchungen gefunden (hq/data/finance/transactions fehlt).'
      )
    }
    const allRaw = []
    for (const m of months) allRaw.push(...(readMonth(m) || []))
    const loaded = loadSummary(financeDir, log)
    const detail = transactions.buildDetailResponse({
      id,
      allRaw,
      labels: transactions.labelsFrom(
        loaded.status === 'ok' ? loaded.summary : null
      ),
    })
    if (!detail) {
      return res.status(404).json({
        success: false,
        error: 'not_found',
        message: 'Diese Buchung gibt es nicht (mehr).',
      })
    }
    res.json({ success: true, status: 'ok', data: detail })
  })

  log.log(`[finance] Endpunkte aktiv, Datenquelle: ${financeDir}`)
  return app
}

module.exports = { install, loadSummary, defaultFinanceDir }
