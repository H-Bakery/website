const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const express = require('express')
const request = require('supertest')
const { install } = require('../../src/routes/finance.routes')
const { testRoleGuards } = require('../helpers/roleGuards')
const {
  syntheticBalances,
  syntheticBookings,
} = require('../fixtures/finance-accounts.synthetic')

const URL = '/api/finance/accounts'
const OWNER = 'Bearer inhaber'

describe('GET /api/finance/accounts', () => {
  let dir
  let app

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'finance-accounts-test-'))
    fs.mkdirSync(path.join(dir, 'transactions'))
    const bookings = syntheticBookings()
    for (const month of ['2025-12', '2026-01', '2026-02']) {
      fs.writeFileSync(
        path.join(dir, 'transactions', `${month}.json`),
        JSON.stringify({
          schema_version: 1,
          month,
          transactions: bookings.filter((tx) =>
            tx.booking_date.startsWith(month)
          ),
        })
      )
    }
    app = express()
    install(app, testRoleGuards(), {
      financeDir: dir,
      today: () => '2026-02-13',
      log: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
    })
  })

  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('nimmt das laufende Jahr und versendet nur bereinigte Daten ohne Cache', async () => {
    fs.writeFileSync(
      path.join(dir, 'balances.json'),
      JSON.stringify(syntheticBalances())
    )
    const response = await request(app).get(URL).set('Authorization', OWNER)
    expect(response.status).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.body).toMatchObject({
      status: 'ok',
      data: {
        year: '2026',
        total: { balance: 222.22, year_flow: { net: 79.87 } },
      },
    })
    expect(response.text).not.toMatch(
      /\.csv|source|counterparty|own_iban|VERTRAULICHES|reported|computed/
    )
    expect(
      response.body.data.accounts.find(({ key }) => key === 'ksk').checks
    ).toEqual({
      ok: 2,
      mismatch_count: 1,
    })

    const previous = await request(app)
      .get(URL)
      .query({ year: '2025' })
      .set('Authorization', OWNER)
    expect(previous.body.data).toMatchObject({
      year: '2025',
      current_month: null,
      total: { year_flow: { income: 1234.56 }, month_flow: null },
    })
  })

  it.each(['year=', 'year=26', 'year=2026-02', 'year=2025&year=2026'])(
    'weist ungültige Jahre mit 400 zurück (%s)',
    async (query) => {
      const response = await request(app)
        .get(`${URL}?${query}`)
        .set('Authorization', OWNER)
      expect(response.status).toBe(400)
      expect(response.body).toMatchObject({
        error: 'validation',
        message: expect.stringContaining('JJJJ'),
      })
    }
  )

  it('meldet fehlende und ungültige Exporte mit unterschiedlichen Gründen', async () => {
    const missing = await request(app).get(URL).set('Authorization', OWNER)
    expect(missing.headers['cache-control']).toBe('no-store')
    expect(missing.body).toMatchObject({
      status: 'no-data',
      data: null,
      message: 'Keine Kontostanddaten gefunden.',
    })
    fs.writeFileSync(path.join(dir, 'balances.json'), '{')
    const invalid = await request(app).get(URL).set('Authorization', OWNER)
    expect(invalid.body).toMatchObject({
      status: 'no-data',
      data: null,
      message: 'Die Kontostanddaten sind ungültig.',
    })
  })

  it('liefert no-data, wenn eine Monatsdatei nicht lesbar ist', async () => {
    fs.writeFileSync(
      path.join(dir, 'balances.json'),
      JSON.stringify(syntheticBalances())
    )
    fs.writeFileSync(path.join(dir, 'transactions', '2026-01.json'), '{')
    const res = await request(app).get(URL).set('Authorization', OWNER)
    expect(res.body).toMatchObject({ status: 'no-data', data: null })
    expect(res.body.message).toMatch(/2026-01/)
  })
})
