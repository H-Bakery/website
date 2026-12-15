import request from 'supertest'
import { AuditLog } from '../../src/models'
import { bearer, sessionFor } from '../helpers/auth'
import { createTestApp, type TestApp } from '../helpers/createTestApp'

jest.setTimeout(30000)

const BASE = '/api/kassenpflege'

function ausgabe(punkte: Record<string, unknown>[]) {
  return JSON.stringify({
    stand: '2099-01-05',
    kassendaten: ['2098-12-23', '2099-01-05'],
    anzahl: punkte.length,
    punkte,
  })
}

const preis = (hq: number) => ({
  art: 'preis',
  key: 'preis:201',
  titel: `Taste 201 „Testweck“: Kasse 1,00 € → hq ${hq} €`,
  wert: `kasse=1;hq=${hq}`,
})
const kenntnis = {
  art: 'kasse_ohne_hq',
  key: 'kasse_ohne_hq:205',
  titel: 'Taste 205 „Testsaft“ hat kein Produkt in hq',
  wert: 'kasse=1.5',
}
const fehlt = {
  art: 'hq_fehlt',
  key: 'hq_fehlt:testbrot',
  titel: 'Testbrot (3,00 €) hat keine Kassentaste',
  wert: 'hq=3',
}

let api: TestApp
let owner: Record<string, string>
let seller: Record<string, string>
let skript: () => Promise<string>

beforeAll(async () => {
  api = await createTestApp({
    app: {
      kassenpflege: {
        hqDir: '/nicht/vorhanden',
        cacheMs: 0,
        run: () => skript(),
      },
    },
  })
  owner = bearer(await sessionFor(api.app, 'test.kasse', 'inhaber'))
  seller = bearer(await sessionFor(api.app, 'test.verkauf', 'verkauf'))
})

afterAll(() => api?.close())

beforeEach(async () => {
  skript = async () => ausgabe([preis(2), fehlt, kenntnis])
  for (const key of ['preis:201', 'hq_fehlt:testbrot']) {
    await request(api.app)
      .delete(`${BASE}/erledigt/${encodeURIComponent(key)}`)
      .set(owner)
  }
})

it.each([
  ['get', ''],
  ['put', '/erledigt/preis:201'],
  ['delete', '/erledigt/preis:201'],
] as const)('schützt %s %s für alle außer Inhaber', async (method, path) => {
  await request(api.app)
    [method](BASE + path)
    .expect(401)
  const res = await request(api.app)
    [method](BASE + path)
    .set(seller)
    .expect(403)
  expect(res.body).toMatchObject({ error: 'forbidden' })
})

it('zeigt die offenen Punkte aus dem hq-Skript', async () => {
  const res = await request(api.app).get(BASE).set(owner).expect(200)
  expect(res.body.data).toMatchObject({
    status: 'ok',
    stand: '2099-01-05',
    kassendaten: { von: '2098-12-23', bis: '2099-01-05' },
    anzahlOffen: 2,
    erledigt: [],
  })
  expect(res.body.data.offen.map((p: { key: string }) => p.key)).toEqual([
    'preis:201',
    'hq_fehlt:testbrot',
  ])
})

it('zählt nur Aufgaben als offen; „zur Kenntnis“ steht extra und lässt sich nicht abhaken', async () => {
  const res = await request(api.app).get(BASE).set(owner).expect(200)
  expect(res.body.data.anzahlOffen).toBe(2)
  expect(res.body.data.zurKenntnis.map((p: { key: string }) => p.key)).toEqual([
    'kasse_ohne_hq:205',
  ])
  await request(api.app)
    .put(`${BASE}/erledigt/${encodeURIComponent('kasse_ohne_hq:205')}`)
    .set(owner)
    .expect(400)
})

it('teilt sich bei kaltem Zwischenspeicher einen Skriptlauf', async () => {
  let runs = 0
  const { createKassenpflegeService } = await import(
    '../../src/services/kassenpflege.service'
  )
  const service = createKassenpflegeService({
    hqDir: '/nicht/vorhanden',
    run: async () => {
      runs += 1
      await new Promise((r) => setTimeout(r, 30))
      return ausgabe([preis(2)])
    },
  })
  await Promise.all([service.read(), service.read(), service.read()])
  expect(runs).toBe(1)
})

it('hakt ab, versteckt den Punkt und hält Datum, Person und Audit fest', async () => {
  const res = await request(api.app)
    .put(`${BASE}/erledigt/${encodeURIComponent('preis:201')}`)
    .set(owner)
    .expect(200)
  expect(res.body.data.offen.map((p: { key: string }) => p.key)).toEqual([
    'hq_fehlt:testbrot',
  ])
  expect(res.body.data.erledigt).toHaveLength(1)
  expect(res.body.data.erledigt[0]).toMatchObject({
    key: 'preis:201',
    erledigtVon: expect.any(String),
  })
  expect(Date.parse(res.body.data.erledigt[0].erledigtAm)).not.toBeNaN()
  const rows = await AuditLog.findAll({
    where: { entity: 'kassenpflege_erledigt', entityId: 'preis:201' },
  })
  expect(rows.length).toBeGreaterThan(0)
})

it('zeigt einen abgehakten Punkt wieder, wenn sich der Wert ändert', async () => {
  await request(api.app)
    .put(`${BASE}/erledigt/${encodeURIComponent('preis:201')}`)
    .set(owner)
    .expect(200)
  skript = async () => ausgabe([preis(2.5), fehlt])
  const res = await request(api.app).get(BASE).set(owner).expect(200)
  expect(res.body.data.offen.map((p: { key: string }) => p.key)).toContain(
    'preis:201'
  )
  expect(res.body.data.erledigt).toEqual([])
})

it('nimmt den Haken zurück', async () => {
  const url = `${BASE}/erledigt/${encodeURIComponent('preis:201')}`
  await request(api.app).put(url).set(owner).expect(200)
  const res = await request(api.app).delete(url).set(owner).expect(200)
  expect(res.body.data.anzahlOffen).toBe(2)
  const again = await request(api.app).delete(url).set(owner).expect(404)
  expect(again.body.error).toBe('not_found')
})

it('lehnt unbekannte oder ungültige Punkte ab', async () => {
  await request(api.app)
    .put(`${BASE}/erledigt/${encodeURIComponent('preis:999')}`)
    .set(owner)
    .expect(404)
  await request(api.app)
    .put(`${BASE}/erledigt/${encodeURIComponent('kaputt')}`)
    .set(owner)
    .expect(400)
})

it('meldet no-data auf Deutsch, wenn das Skript fehlschlägt', async () => {
  skript = async () => {
    throw new Error('boom')
  }
  const res = await request(api.app).get(BASE).set(owner).expect(200)
  expect(res.body.data).toMatchObject({
    status: 'no-data',
    message: expect.stringContaining('Kassenpflege'),
  })
  skript = async () => 'kein json'
  expect((await request(api.app).get(BASE).set(owner)).body.data.status).toBe(
    'no-data'
  )
})
