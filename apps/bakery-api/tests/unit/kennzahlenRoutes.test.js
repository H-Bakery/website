/**
 * `GET /api/finance/kennzahlen` (finance.routes.js, TASK-086) gegen eine
 * eigene Express-Instanz: synthetische Zusammenfassung, Kassenberichte und
 * Config in Temp-Verzeichnissen, nichts aus `hq`.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const express = require('express')
const request = require('supertest')

const financeRoutes = require('../../src/routes/finance.routes')
const { testRoleGuards } = require('../helpers/roleGuards')
const {
  TODAY,
  CONFIG,
  buildSummary,
  reportFile,
  reportDays,
} = require('../fixtures/kennzahlen.synthetic')
const {
  FAKE_IBANS,
  FAKE_NAMES,
} = require('../fixtures/finance-summary.synthetic')

const URL = '/api/finance/kennzahlen'

function buildApp({ summary = true, config, log } = {}) {
  const financeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-fin-'))
  const reportsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kz-rep-'))
  if (summary) {
    const raw = buildSummary()
    // Rohdaten tragen Namen und IBANs - die dürfen nie in einer Antwort landen.
    raw.accounts = FAKE_IBANS
    raw.top_counterparties = [{ name: FAKE_NAMES[0], amount: -1, count: 1 }]
    fs.writeFileSync(
      path.join(financeDir, 'finance-summary.json'),
      JSON.stringify(raw)
    )
  }
  if (config !== undefined) {
    fs.mkdirSync(path.join(financeDir, 'config'))
    fs.writeFileSync(path.join(financeDir, 'config', 'kennzahlen.json'), config)
  }
  const converted = path.join(reportsDir, 'converted')
  fs.mkdirSync(converted)
  for (const [date, opts] of reportDays()) {
    fs.writeFileSync(
      path.join(converted, `${date}_4711.json`),
      JSON.stringify(reportFile(date, opts))
    )
  }
  const app = express()
  financeRoutes.install(app, testRoleGuards(), {
    financeDir,
    reportsDir,
    today: TODAY,
    calendarConfig: () => CONFIG,
    log: log || { log() {}, warn() {}, error() {} },
  })
  return app
}

const asOwner = (req) => req.set('Authorization', 'Bearer inhaber')

describe('finance.routes - Kennzahlen', () => {
  const app = buildApp()

  it('nur für inhaber', async () => {
    expect((await request(app).get(URL)).status).toBe(401)
    const res = await request(app)
      .get(URL)
      .set('Authorization', 'Bearer verkauf')
    expect(res.status).toBe(403)
    expect(res.body).toMatchObject({ success: false, error: 'forbidden' })
  })

  it('liefert zwölf Monate mit Quoten, Kacheln und Hinweisen - ohne Namen oder IBANs', async () => {
    const res = await asOwner(request(app).get(URL))
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ success: true, status: 'ok' })
    const { data } = res.body
    expect(data.months).toHaveLength(12)
    expect(data.months[11].month).toBe('2026-05')
    const oct = data.months.find((m) => m.month === '2025-10')
    expect(oct.complete).toBe(true)
    expect(oct.kasse.estimated_days).toBe(1)
    expect(oct.ratios.personal).toBeGreaterThan(0)
    expect(data.tiles.months).toEqual(['2026-01', '2026-03', '2026-04'])
    expect(data.config_source).toBe('default')
    expect(data.notes.map((n) => n.key)).toEqual(['basis', 'vat', 'rolling'])
    const text = JSON.stringify(res.body)
    for (const secret of [...FAKE_IBANS, ...FAKE_NAMES]) {
      expect(text).not.toContain(secret)
    }
    expect(text).not.toContain('_sums')
  })

  it('ohne Finanzdaten: no-data mit Grund, nie Beispielwerte', async () => {
    const res = await asOwner(request(buildApp({ summary: false })).get(URL))
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      success: true,
      status: 'no-data',
      data: null,
    })
    expect(res.body.message).toMatch(/Finanzdaten nicht gefunden/)
  })

  it('liest Richtwerte aus config/kennzahlen.json und meldet Ungültiges', async () => {
    const warnings = []
    const res = await asOwner(
      request(
        buildApp({
          config: JSON.stringify({
            benchmarks: {
              personal: { reference: 42 },
              ware_personal: { max: 500 },
            },
          }),
          log: { log() {}, warn: (m) => warnings.push(m), error() {} },
        })
      ).get(URL)
    )
    expect(res.body.data.config_source).toBe('hq')
    expect(res.body.data.benchmarks.personal.reference).toBe(42)
    expect(res.body.data.benchmarks.ware_personal.max).toBe(65)
    expect(warnings.join('\n')).toContain('benchmarks.ware_personal.max')
  })
})
