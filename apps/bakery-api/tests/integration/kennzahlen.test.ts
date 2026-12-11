import fs from 'fs'
import os from 'os'
import path from 'path'
import request from 'supertest'
import { AuditLog, Employee, Shift } from '../../src/models'
import { bearer, sessionFor } from '../helpers/auth'
import { createTestApp, type TestApp } from '../helpers/createTestApp'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const backzettelFixture = require('../fixtures/backzettel.synthetic')

const BASE = '/api/kennzahlen'
const DATE = '2027-01-12'
let root: string
let reportsDir: string
let api: TestApp
let owner: Record<string, string>
let seller: Record<string, string>

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'kennzahlen-woche-'))
  reportsDir = path.join(root, 'reports')
  fs.mkdirSync(path.join(reportsDir, 'converted'), { recursive: true })
  fs.mkdirSync(path.join(root, 'config'), { recursive: true })
  api = await createTestApp({
    app: {
      backzettel: { hqDir: root, now: () => new Date('2027-01-18T10:00:00Z') },
      hq: {
        reportsDir,
        financeDir: path.join(root, 'finance'),
        today: '2027-01-18',
      },
    },
  })
  owner = bearer(await sessionFor(api.app, 'test.kennzahlen', 'inhaber'))
  seller = bearer(await sessionFor(api.app, 'test.verkauf', 'verkauf'))
})

afterAll(async () => {
  await api?.close()
  fs.rmSync(root, { force: true, recursive: true })
})

it.each([
  ['get', '/woche'],
  ['get', '/ziele/umsatz'],
  ['put', '/ziele/umsatz'],
  ['delete', '/ziele/umsatz'],
  ['get', '/experimente'],
  ['post', '/experimente'],
  ['put', '/experimente/1'],
] as const)(
  'schützt %s %s für alle Sitzungen außer Inhaber',
  async (method, endpoint) => {
    await request(api.app)
      [method](BASE + endpoint)
      .expect('Cache-Control', 'no-store')
      .expect(401)
    const denied = await request(api.app)
      [method](BASE + endpoint)
      .set(seller)
      .expect('Cache-Control', 'no-store')
      .expect(403)
    expect(denied.body).toMatchObject({
      error: 'forbidden',
      message: expect.any(String),
    })
  }
)

it.each([
  '2027-W53',
  '2027-W1',
  '2027-01-04',
  '2027-W01&week=2027-W02',
  '0099-W20',
  '0100-W04',
])('meldet eine ungültige Woche %s deutsch', async (week) => {
  const res = await request(api.app)
    .get(`${BASE}/woche?week=${week}`)
    .set(owner)
    .expect(400)
  expect(res.body).toMatchObject({
    error: 'invalid_week',
    message: expect.stringContaining('gültige ISO-Woche'),
  })
})

it('liefert für die letzte abgeschlossene Woche ohne Daten sechs Lücken', async () => {
  const res = await request(api.app)
    .get(`${BASE}/woche`)
    .set(owner)
    .expect('Cache-Control', 'no-store')
    .expect(200)
  expect(res.body.data.week).toBe('2027-W02')
  expect(res.body.data.kacheln).toHaveLength(6)
  expect(res.body.data.kacheln).toEqual(
    Array(6).fill(
      expect.objectContaining({
        wert: null,
        status: 'no-data',
        fehlt: expect.stringMatching(/^Daten fehlen:/),
      })
    )
  )
  expect(res.body.data.empfehlungen).toEqual([])
})

it('wertet Nettofelder, Korrekturpaare und die hq-PLU-Liste zusammen aus', async () => {
  const converted = path.join(reportsDir, 'converted')
  const pluFile = path.join(root, 'config', 'plu-produkte.yaml')
  const files = ['2027-01-12_90000001.json', '2027-01-13_90000001.json'].map(
    (file) => path.join(converted, file)
  )
  const readWeek = async () => {
    const res = await request(api.app)
      .get(`${BASE}/woche`)
      .set(owner)
      .expect(200)
    return res.body.data
  }
  const single = {
    product_id: '501',
    product: 'Musterbrot',
    group_name: 'Altgruppe',
    quantity: 1,
    total: 12,
  }
  const collective = {
    product_id: '502',
    product: 'Probeposition',
    quantity: 1,
    total: 4,
  }
  const wrong = {
    product_id: '503',
    product: 'Fehleingabe',
    quantity: 1,
    total: 6,
  }
  const unknown = {
    product_id: '504',
    product: 'Diverse',
    quantity: 1,
    total: 5,
  }
  try {
    fs.writeFileSync(
      pluFile,
      `stand: 2027-01-13
zeitraum: [2027-01-01, 2027-01-13]
plus:
  - {plu: "501", kassenname: Musterbrot, warengruppe: Brot, sammeltaste: false, produkte: []}
  - {plu: "502", kassenname: Probeposition, warengruppe: Brot, sammeltaste: true, umsatzanteil: 92, produkte: [], unsicher: true}
  - {plu: "505", kassenname: Testartikel, warengruppe: null, sammeltaste: false, produkte: [], unsicher: true}
`
    )
    fs.writeFileSync(
      files[0],
      JSON.stringify({
        daily_summary: { net_revenue: 25 },
        transactions: [
          {
            id: 'fehler',
            corrected_by: 'korrektur',
            total: 27,
            items: [
              single,
              collective,
              unknown,
              { ...wrong, netted: 'korrektur' },
            ],
          },
        ],
      })
    )
    const transactions = [
      {
        id: 'korrektur',
        correction_of: 'fehler',
        type: 'storno',
        total: -6,
        items: [{ ...wrong, quantity: -1, total: -6, netted: 'fehler' }],
      },
      { type: 'sale', total: 5, items: [unknown] },
      {
        type: 'storno',
        total: -1,
        items: [
          { ...single, quantity: -1, total: -1, unpaired_correction: true },
        ],
      },
    ]
    fs.writeFileSync(
      files[1],
      JSON.stringify({
        transactions,
        daily_summary: {
          vat_breakdown: { '7%': { gross: -2, net: -1.87, vat: -0.13 } },
        },
      })
    )
    const data = await readWeek()
    expect(data.kacheln).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'umsatz',
          wert: 25,
          netto: 23.13,
          netto_hinweis: null,
        }),
        expect.objectContaining({ key: 'bons', wert: 2 }),
      ])
    )
    expect(data.treiber.positionen.top).toEqual([
      { name: 'Brot', typ: 'gruppe', umsatz: 15 },
      { name: 'Diverse', typ: 'position', umsatz: 10 },
    ])
    const share = data.datenstand.find(
      ({ key }: { key: string }) => key === 'sammeltasten'
    )
    expect(share).toMatchObject({
      wert: 16,
      gruppenanteile: [
        { gruppe: 'Brot', wert: expect.closeTo(26.67), teilwert: true },
      ],
    })
    expect(share.hinweis).toContain('1 PLU der Woche ohne Eintrag.')
    expect(share.hinweis).toContain(
      '1 Einzel-PLU der Woche ohne Produktzuordnung.'
    )
    expect(share.hinweis).toContain('2 Zuordnungen unsicher.')

    fs.writeFileSync(
      files[1],
      JSON.stringify({
        transactions,
        daily_summary: { vat_totals: { '7%': -0.13 } },
      })
    )
    expect((await readWeek()).kacheln).toContainEqual(
      expect.objectContaining({
        key: 'umsatz',
        wert: 25,
        netto: null,
        netto_hinweis: 'Netto fehlt für 13.01.2027.',
      })
    )
  } finally {
    for (const file of [...files, pluFile]) fs.rmSync(file, { force: true })
  }
})

it('zählt nur Tage mit gültigen Bonlisten und unterscheidet leere von fehlenden Listen', async () => {
  const closings = [
    ['2027-01-12_90000001.json', {}],
    ['2027-01-13_90000001.json', { transactions: [] }],
    [
      '2027-01-14_90000001.json',
      { transactions: [{ type: 'sale', total: 8 }] },
    ],
    ['2027-01-14_90000001_2.json', { transactions: {} }],
    ['2027-01-18_90000001.json', {}],
  ] as const
  for (const [file, contents] of closings) {
    fs.writeFileSync(
      path.join(reportsDir, 'converted', file),
      JSON.stringify(contents)
    )
  }
  try {
    const res = await request(api.app)
      .get(`${BASE}/woche`)
      .set(owner)
      .expect(200)
    expect(res.body.data.datenstand).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'letzte_kasse', bis: '2027-01-13' }),
        expect.objectContaining({
          key: 'kasse',
          anzahl: 1,
          status: 'unvollstaendig',
        }),
      ])
    )
    expect(res.body.data.kacheln).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'umsatz',
          wert: 0,
          status: 'unvollstaendig',
        }),
        expect.objectContaining({
          key: 'bons',
          wert: 0,
          status: 'unvollstaendig',
        }),
      ])
    )
    expect(res.body.data.treiber.wochentage).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          datum: '2027-01-12',
          umsatz: null,
          bons: null,
        }),
        expect.objectContaining({ datum: '2027-01-13', umsatz: 0, bons: 0 }),
        expect.objectContaining({
          datum: '2027-01-14',
          umsatz: null,
          bons: null,
        }),
      ])
    )
  } finally {
    for (const [file] of closings)
      fs.rmSync(path.join(reportsDir, 'converted', file))
  }
})

it('liest Kasse, PLU und die Mitarbeiterstunden nur als Wochensumme', async () => {
  const report = path.join(reportsDir, 'converted', `${DATE}_90000001.json`)
  const plu = path.join(root, 'config', 'plu-produkte.yaml')
  fs.writeFileSync(
    report,
    JSON.stringify({
      transactions: [
        {
          type: 'sale',
          total: 14,
          timestamp: `${DATE}T08:30:00`,
          operator: 'Vera Beispiel',
          items: [
            { product_id: 501, product: 'Musterware', quantity: 1, total: 14 },
          ],
        },
        {
          type: 'storno',
          total: -2,
          timestamp: `${DATE}T08:45:00`,
          items: [
            { product_id: 501, product: 'Musterware', quantity: -1, total: -2 },
          ],
        },
      ],
    })
  )
  const employee = await Employee.create({
    displayName: 'Max Muster',
    area: 'backstube',
  })
  await Shift.create({
    employeeId: employee.id,
    date: '2027-01-10',
    startTime: '23:00',
    endTime: '03:00',
    breakMinutes: 0,
  })
  try {
    fs.writeFileSync(plu, '501: {gruppe: Mustergebäck, sammel: true}\n')
    const res = await request(api.app)
      .get(`${BASE}/woche?week=2027-W02`)
      .set(owner)
      .expect(200)
    expect(res.body.data.kacheln).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'umsatz',
          wert: 12,
          status: 'unvollstaendig',
        }),
        expect.objectContaining({ key: 'bons', wert: 1 }),
        expect.objectContaining({
          key: 'umsatz_personalstunde',
          wert: 4,
          status: 'unvollstaendig',
        }),
      ])
    )
    expect(res.body.data.datenstand).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'letzte_kasse', bis: DATE }),
        expect.objectContaining({
          key: 'sammeltasten',
          wert: 100,
          status: 'unvollstaendig',
        }),
      ])
    )
    expect(JSON.stringify(res.body.data)).not.toMatch(
      /Vera Beispiel|Max Muster|operator|employeeId|created_by|updated_by/
    )
    fs.writeFileSync(plu, 'unbekannt: [Format]')
    const fallback = await request(api.app)
      .get(`${BASE}/woche?week=2027-W02`)
      .set(owner)
      .expect(200)
    expect(fallback.body.data.datenstand).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'sammeltasten',
          wert: null,
          text: expect.stringContaining('nicht lesbar'),
        }),
      ])
    )
  } finally {
    fs.rmSync(report)
    fs.rmSync(plu)
  }
})

it('liest die Backzettel-Freigabe und eine unvollständige Stück-Zählung aus den bestehenden Diensten', async () => {
  const config = path.join(root, 'config', 'backzettel.yaml')
  const productsDir = path.join(root, 'products')
  fs.mkdirSync(productsDir)
  for (const product of backzettelFixture.PRODUCTS) {
    fs.writeFileSync(
      path.join(productsDir, `${product.numeric_id}-${product.id}.md`),
      `---
id: ${product.id}
numeric_id: ${product.numeric_id}
name: Mustergebäck
price: 2
available: true
---

Testprodukt
`
    )
  }
  fs.writeFileSync(config, JSON.stringify(backzettelFixture.config()))
  try {
    await request(api.app)
      .post(`/api/backzettel/${DATE}/confirm`)
      .set(owner)
      .expect(200)
    await request(api.app)
      .put(`/api/rest/${DATE}`)
      .set(seller)
      .send({
        items: [{ itemId: 'plunder', productId: 'test-plunder', qty: 1 }],
      })
      .expect(200)
    const week = await request(api.app)
      .get(`${BASE}/woche`)
      .set(owner)
      .expect(200)
    expect(week.body.data.datenstand).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'backzettel',
          anzahl: 1,
          bis: DATE,
          freigaben: [
            { datum: DATE, status: 'freigegeben' },
            { datum: '2027-01-13', status: 'geplant' },
            { datum: '2027-01-14', status: 'geplant' },
            { datum: '2027-01-15', status: 'geplant' },
            { datum: '2027-01-16', status: 'geplant' },
            { datum: '2027-01-17', status: 'geplant' },
          ],
        }),
        expect.objectContaining({ key: 'rest', anzahl: 0 }),
      ])
    )
    expect(week.body.data.kacheln).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'restquote',
          status: 'unvollstaendig',
          wert: expect.any(Number),
        }),
      ])
    )
  } finally {
    fs.rmSync(config)
    fs.rmSync(productsDir, { recursive: true })
  }
})

it('validiert, speichert und löscht Zielbänder und protokolliert Änderungen ohne Zielwerte', async () => {
  const url = `${BASE}/ziele/umsatz`
  expect(
    (await request(api.app).get(url).set(owner).expect(200)).body.data
  ).toBeNull()
  for (const invalid of [
    {},
    { min: '8' },
    { min: 8, max: 7 },
    { min: null, max: null },
  ]) {
    const res = await request(api.app)
      .put(url)
      .set(owner)
      .send(invalid)
      .expect(400)
    expect(res.body).toMatchObject({
      error: 'validation_failed',
      message: expect.any(String),
    })
  }
  await request(api.app)
    .put(`${BASE}/ziele/unbekannt`)
    .set(owner)
    .send({ min: 8 })
    .expect(404)
  const min = { min: 8, max: null }
  await request(api.app).put(url).set(owner).send(min).expect(200)
  await request(api.app).put(url).set(owner).send(min).expect(200)
  expect(
    (await request(api.app).get(url).set(owner).expect(200)).body.data
  ).toEqual(min)
  const week = await request(api.app)
    .get(`${BASE}/woche`)
    .set(owner)
    .expect(200)
  expect(week.body.data.kacheln).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ key: 'umsatz', zielband: min }),
    ])
  )
  await request(api.app).put(url).set(owner).send({ max: 20 }).expect(200)
  await request(api.app).delete(url).set(owner).expect(200)
  expect(
    (await request(api.app).get(url).set(owner).expect(200)).body.data
  ).toBeNull()
  const entries = await AuditLog.findAll({
    where: { entity: 'kennzahlen_ziel' },
    order: [['id', 'ASC']],
  })
  expect(
    entries.map((entry) => [entry.action, entry.entityId, entry.data])
  ).toEqual([
    ['create', 'umsatz', null],
    ['update', 'umsatz', null],
    ['delete', 'umsatz', null],
  ])
})

it('legt Experimente an, bearbeitet sie und lässt Personenfelder aus Antworten und Texte aus dem Audit weg', async () => {
  const url = `${BASE}/experimente`
  const input = {
    hypothese: 'Eine sichtbare Musterbrezel erhöht die Bonzahl.',
    messgroesse: 'Bons am Testtag',
    start: '2027-01-19',
    ende: '2027-03-16',
    status: 'geplant',
  }
  for (const invalid of [
    { ...input, start: '2027-02-30' },
    { ...input, ende: '2027-01-18' },
    { ...input, hypothese: ' ' },
    { ...input, messgroesse: '' },
    { ...input, status: 'fertig' },
    { ...input, bewertung: 'unbekannt' },
  ]) {
    await request(api.app).post(url).set(owner).send(invalid).expect(400)
  }
  const created = await request(api.app)
    .post(url)
    .set(owner)
    .send(input)
    .expect(201)
  const { id } = created.body.data
  expect(created.body.data).toEqual({
    id,
    ...input,
    ergebnis: null,
    bewertung: null,
  })
  await request(api.app).put(`${url}/falsch`).set(owner).send(input).expect(400)
  await request(api.app).put(`${url}/99999`).set(owner).send(input).expect(404)
  const evaluated = {
    ...input,
    status: 'ausgewertet',
    ergebnis: 'Wirkung offen.',
    bewertung: 'nicht_nachweisbar',
  }
  const updated = await request(api.app)
    .put(`${url}/${id}`)
    .set(owner)
    .send(evaluated)
    .expect(200)
  expect(updated.body.data).toEqual({ id, ...evaluated })
  const list = await request(api.app)
    .get(url)
    .set(owner)
    .expect('Cache-Control', 'no-store')
    .expect(200)
  expect(list.body.data).toEqual([{ id, ...evaluated }])
  const entries = await AuditLog.findAll({
    where: { entity: 'kennzahlen_experiment' },
    order: [['id', 'ASC']],
  })
  expect(
    entries.map((entry) => [entry.action, entry.entityId, entry.data])
  ).toEqual([
    ['create', String(id), null],
    ['update', String(id), null],
  ])
})
