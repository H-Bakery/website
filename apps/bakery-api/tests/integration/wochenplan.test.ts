/**
 * TASK-097 Wochenplan auf der echten API: Rollen (inhaber, Bot-Konto
 * `anna-bot` in der Rolle verkauf, andere Konten), Teil mit/ohne Namen,
 * Hinweise der Woche (Inhaber, Audit ohne Text). Erfundene Personen.
 */
import request from 'supertest'

import {
  AuditLog,
  Employee,
  Partner,
  PartnerDeliveryTemplate,
  Preorder,
  PreorderItem,
  Shift,
} from '../../src/models'
import { bearer, createUser, login, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'

jest.setTimeout(30000)

const WEEK = '2026-W52' // Mo 21.12. – So 27.12.
let api: TestApp
let kassenpflegeSkript: () => Promise<string>
const warnings: string[] = []
const tokens: Record<string, Record<string, string>> = {}

beforeEach(() => {
  warnings.length = 0
  kassenpflegeSkript = async () =>
    JSON.stringify({
      stand: '2026-12-21',
      kassendaten: ['2026-12-07', '2026-12-20'],
      punkte: [
        {
          art: 'preis',
          key: 'preis:201',
          titel: 'Testweck: Kasse 1 → hq 2',
          wert: 'a',
        },
        {
          art: 'hq_fehlt',
          key: 'hq_fehlt:testbrot',
          titel: 'Testbrot anlegen',
          wert: 'b',
        },
        {
          art: 'unklar',
          key: 'unklar:204',
          titel: 'Nur zur Kenntnis',
          wert: 'c',
        },
      ],
    })
})

beforeAll(async () => {
  api = await createTestApp({
    app: {
      dienstplan: { today: () => '2026-12-21', log: () => undefined },
      kassenpflege: {
        hqDir: '/nicht/vorhanden',
        cacheMs: 0,
        run: () => kassenpflegeSkript(),
      },
      hq: {
        log: {
          log: () => undefined,
          warn: (m: string) => warnings.push(m),
          error: () => undefined,
        },
      },
    },
  })
  tokens.inhaber = bearer(await sessionFor(api.app, 'test.inhaber', 'inhaber'))
  tokens.verkauf = bearer(await sessionFor(api.app, 'test.verkauf', 'verkauf'))
  tokens.bot = bearer(await sessionFor(api.app, 'anna-bot', 'verkauf'))
  tokens.fahrer = bearer(await sessionFor(api.app, 'test.fahrer', 'fahrer'))

  const vera = await Employee.create({
    displayName: 'Vera Beispiel',
    area: 'verkauf',
    entryDate: '2025-01-10',
  })
  await Shift.create({
    employeeId: vera.id,
    date: '2026-12-22',
    startTime: '05:00',
    endTime: '12:00',
  })
  const order = await Preorder.create({
    code: 'TEST-WP-01',
    channel: 'telefon',
    customerName: 'Erika Beispielfrau',
    pickupDate: '2026-12-23',
    pickupTime: '09:30',
    status: 'offen',
  })
  await PreorderItem.create({
    preorderId: order.id,
    productId: 'testweck',
    productName: 'Testweck',
    unitPrice: 1,
    quantity: 30,
    variant: '',
  })
  const partner = await Partner.create({
    name: 'Testmarkt Nord',
    slug: 'testmarkt-nord',
    deliveryDays: [3],
  })
  await PartnerDeliveryTemplate.create({
    partnerId: partner.id,
    weekday: 3,
    items: [{ productId: 1, productSlug: 'testweck', quantity: 12 }],
  })
})

afterAll(async () => {
  await api.close()
})

const get = (path: string, who: string) =>
  request(api.app).get(path).set(tokens[who])

describe('GET /api/wochenplan/:kw', () => {
  it('needs a session and the role verkauf or inhaber', async () => {
    expect((await request(api.app).get(`/api/wochenplan/${WEEK}`)).status).toBe(
      401
    )
    expect((await get(`/api/wochenplan/${WEEK}`, 'fahrer')).status).toBe(403)
  })

  it('rejects an invalid week', async () => {
    const res = await get('/api/wochenplan/2026-W99', 'inhaber')
    expect(res.status).toBe(400)
    expect(res.body).toMatchObject({ error: 'invalid_week' })
  })

  it('owner and bot get both parts', async () => {
    for (const who of ['inhaber', 'bot']) {
      const res = await get(`/api/wochenplan/${WEEK}`, who)
      expect(res.status).toBe(200)
      const d = res.body.data
      expect(d).toMatchObject({
        woche: WEEK,
        von: '2026-12-21',
        bis: '2026-12-27',
      })
      expect(d.tage).toHaveLength(7)
      const di = d.tage[1]
      expect(di.oeffnungszeiten).toEqual({ opens: '05:30', closes: '13:30' })
      expect(di.schichten.anzahl).toBe(1)
      expect(d.tage[0].geschlossen).toBe(true)
      const mi = d.tage[2]
      expect(mi.grosseBestellungen[0]).toMatchObject({
        code: 'TEST-WP-01',
        stueck: 30,
      })
      expect(
        mi.partnerlieferungen.find(
          (p: { partner: string }) => p.partner === 'Testmarkt Nord'
        )
      ).toMatchObject({
        stueck: 12,
      })
      expect(JSON.stringify(d.tage)).not.toMatch(/Vera|Erika/)
      expect(d.inhaber.tage[1].schichten[0]).toMatchObject({
        name: 'Vera Beispiel',
        von: '05:00',
      })
      expect(d.inhaber.tage[2].bestellungen[0]).toEqual({
        code: 'TEST-WP-01',
        kunde: 'Erika Beispielfrau',
      })
    }
  })

  it('another verkauf account gets no names', async () => {
    const res = await get(`/api/wochenplan/${WEEK}`, 'verkauf')
    expect(res.status).toBe(200)
    expect(res.body.data.inhaber).toBeUndefined()
    expect(JSON.stringify(res.body)).not.toMatch(/Vera|Erika/)
  })
})

describe('Kassenpflege im Plan (TASK-098)', () => {
  it('Inhaber und Bot sehen die offenen Aufgaben auf oberster Ebene, andere Konten nicht', async () => {
    for (const who of ['inhaber', 'bot']) {
      const res = await get(`/api/wochenplan/${WEEK}`, who)
      expect(res.body.data.kassenpflege).toEqual([
        { titel: 'Testweck: Kasse 1 → hq 2', art: 'preis', key: 'preis:201' },
        {
          titel: 'Testbrot anlegen',
          art: 'hq_fehlt',
          key: 'hq_fehlt:testbrot',
        },
      ])
      expect(res.body.data.inhaber.kassenpflege).toBeUndefined()
    }
    const other = await get(`/api/wochenplan/${WEEK}`, 'verkauf')
    expect(other.body.data.kassenpflege).toBeUndefined()
  })

  it('ein Skriptfehler kippt den Plan nicht: Feld fehlt, Warnung im Log', async () => {
    kassenpflegeSkript = async () => {
      throw new Error('boom')
    }
    const res = await get(`/api/wochenplan/${WEEK}`, 'bot')
    expect(res.status).toBe(200)
    expect(res.body.data.tage).toHaveLength(7)
    expect('kassenpflege' in res.body.data).toBe(false)
    expect(warnings.some((w) => w.includes('Kassenpflege'))).toBe(true)
  })

  it('ohne Aufgaben ist es eine leere Liste, nicht fehlend', async () => {
    kassenpflegeSkript = async () => JSON.stringify({ punkte: [] })
    const res = await get(`/api/wochenplan/${WEEK}`, 'inhaber')
    expect(res.body.data.kassenpflege).toEqual([])
  })
})

describe('GET /api/wochenplan/:kw/kennzahlen', () => {
  it('owner and bot get the tiles, other accounts do not', async () => {
    for (const who of ['inhaber', 'bot']) {
      const res = await get(`/api/wochenplan/${WEEK}/kennzahlen`, who)
      expect(res.status).toBe(200)
      expect(res.body.data).toMatchObject({ woche: WEEK })
      const keys = res.body.data.kacheln.map((k: { key: string }) => k.key)
      expect(keys).toEqual(
        expect.arrayContaining([
          'umsatz',
          'bons',
          'restquote',
          'umsatz_personalstunde',
        ])
      )
    }
    expect(
      (await get(`/api/wochenplan/${WEEK}/kennzahlen`, 'verkauf')).status
    ).toBe(403)
    expect(
      (await get(`/api/wochenplan/2026-W99/kennzahlen`, 'bot')).status
    ).toBe(400)
  })
})

describe('Hinweise der Woche', () => {
  it('owner saves, reads, deletes; text stays out of the audit', async () => {
    const put = await request(api.app)
      .put(`/api/wochenplan/${WEEK}/hinweise`)
      .set(tokens.inhaber)
      .send({ text: ' Lieferung kommt früher. ' })
    expect(put.status).toBe(200)
    expect(put.body.data).toMatchObject({
      woche: WEEK,
      text: 'Lieferung kommt früher.',
    })

    const plan = await get(`/api/wochenplan/${WEEK}`, 'bot')
    expect(plan.body.data.hinweise.text).toBe('Lieferung kommt früher.')

    const rows = await AuditLog.findAll({ where: { entity: 'wochenhinweise' } })
    expect(rows).toHaveLength(1)
    expect(JSON.stringify(rows[0].data)).not.toContain('Lieferung')

    const del = await request(api.app)
      .put(`/api/wochenplan/${WEEK}/hinweise`)
      .set(tokens.inhaber)
      .send({ text: null })
    expect(del.body.data.text).toBeNull()
    expect(
      (await get(`/api/wochenplan/${WEEK}`, 'bot')).body.data.hinweise
    ).toBeNull()
  })

  it('is owner-only and validates', async () => {
    for (const who of ['verkauf', 'bot']) {
      const res = await request(api.app)
        .put(`/api/wochenplan/${WEEK}/hinweise`)
        .set(tokens[who])
        .send({ text: 'x' })
      expect(res.status).toBe(403)
      expect((await get(`/api/wochenplan/${WEEK}/hinweise`, who)).status).toBe(
        403
      )
    }
    const bad = await request(api.app)
      .put(`/api/wochenplan/${WEEK}/hinweise`)
      .set(tokens.inhaber)
      .send({ text: 'x'.repeat(2000) })
    expect(bad.status).toBe(400)
    expect(bad.body.error).toBe('invalid_hinweise')
    const missing = await request(api.app)
      .put(`/api/wochenplan/${WEEK}/hinweise`)
      .set(tokens.inhaber)
      .send({})
    expect(missing.status).toBe(400)
  })
})
