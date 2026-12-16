/**
 * TASK-106 Partnerportal auf der echten API: Einladung und Login, Eingang der
 * Bestellungen (zählt erst nach „Übernehmen“), Rechnungen, Backschrank - und die
 * Sicherheit: jede Partner-Abfrage filtert auf den eigenen Geschäftskunden
 * (zwei Partner), Verwaltung und Portal sind getrennt (beide Richtungen),
 * Logins sind gebremst und kein Passwort oder Link landet im Audit-Log.
 * Nur synthetische Daten.
 */
import request from 'supertest'

import {
  AuditLog,
  ExternPartnerZugang,
  Geschaeftskunde,
  Invoice,
  PartnerBestellung,
  Preorder,
  PreorderItem,
} from '../../src/models'
import { bearer, createUser, login } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'
import { makeProductsDir, removeTempDirs } from '../helpers/hqProducts'

jest.setTimeout(60000)

const PASSWORD = 'Partner-Passwort-2026'
let api: TestApp
let inhaber: string
let verkauf: string
let backstube: string

const admin = (token: string) => ({
  get: (u: string) => request(api.app).get(u).set(bearer(token)),
  post: (u: string) => request(api.app).post(u).set(bearer(token)),
  put: (u: string) => request(api.app).put(u).set(bearer(token)),
  delete: (u: string) => request(api.app).delete(u).set(bearer(token)),
})
const owner = () => admin(inhaber)

interface Partner {
  kundeId: number
  zugangId: number
  token: string
  refreshToken: string
}

const portal = (token: string) => ({
  get: (u: string) =>
    request(api.app).get(`/api/extern/partner${u}`).set(bearer(token)),
  post: (u: string) =>
    request(api.app).post(`/api/extern/partner${u}`).set(bearer(token)),
})

/** Legt Geschäftskunde + Zugang an, löst die Einladung ein, meldet an. */
async function makePartner(
  name: string,
  loginName: string,
  extra: Record<string, unknown> = {}
): Promise<Partner> {
  const kunde = await owner()
    .post('/api/geschaeftskunden')
    .send({ name, art: 'verein', ...extra })
  expect(kunde.status).toBe(201)
  const invite = await owner()
    .post(`/api/geschaeftskunden/${kunde.body.data.id}/einladung`)
    .send({ login: loginName, displayName: 'Ansprechperson' })
  expect(invite.status).toBe(201)
  const redeemed = await request(api.app)
    .post('/api/extern/partner/auth/einladung')
    .send({ token: invite.body.data.token, password: PASSWORD })
  expect(redeemed.status).toBe(200)
  return {
    kundeId: kunde.body.data.id,
    zugangId: invite.body.data.zugang.id,
    token: redeemed.body.data.token,
    refreshToken: redeemed.body.data.refreshToken,
  }
}

/** Ein Wochentag in der Zukunft, der kein Montag (Ruhetag) ist. */
function futureDate(daysAhead: number, weekday?: number): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + daysAhead)
  while (
    weekday !== undefined ? d.getUTCDay() !== weekday : d.getUTCDay() === 1
  ) {
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return d.toISOString().slice(0, 10)
}

let nord: Partner
let sv: Partner

beforeAll(async () => {
  api = await createTestApp({
    seedPartners: true,
    app: {
      hqProducts: { productsDir: makeProductsDir(), writeDir: null },
      extern: {
        enabled: true,
        corsOrigins: [],
        rateLimit: { ipMax: 5000, accountMax: 5000 },
        accessLog: false,
      },
    },
  })
  await createUser({ username: 'inhaber.x', role: 'inhaber' })
  await createUser({ username: 'verkauf.x', role: 'verkauf' })
  await createUser({ username: 'backstube.x', role: 'backstube' })
  inhaber = (await login(api.app, 'inhaber.x')).token
  verkauf = (await login(api.app, 'verkauf.x')).token
  backstube = (await login(api.app, 'backstube.x')).token
  nord = await makePartner('Testmarkt Nord', 'nord@example.test', {
    art: 'backschrank',
    partnerId: 1,
    phone: '0681 000000',
  })
  sv = await makePartner('SV Beispielstadt', 'sv@example.test')
})
afterAll(async () => {
  await api.close()
  removeTempDirs()
})

describe('Verwaltung: Geschäftskunden', () => {
  it('nur inhaber mit persönlicher Anmeldung legt an; verkauf und backstube nicht', async () => {
    for (const token of [verkauf, backstube]) {
      const res = await admin(token)
        .post('/api/geschaeftskunden')
        .send({ name: 'X' })
      expect(res.status).toBe(403)
    }
    expect(
      (await request(api.app).post('/api/geschaeftskunden').send({})).status
    ).toBe(401)
  })

  it('prüft Eingaben mit deutscher Meldung', async () => {
    const empty = await owner().post('/api/geschaeftskunden').send({})
    expect(empty.status).toBe(400)
    expect(empty.body.error).toBe('name_required')
    const art = await owner()
      .post('/api/geschaeftskunden')
      .send({ name: 'A', art: 'zirkus' })
    expect(art.body.error).toBe('invalid_art')
    const link = await owner()
      .post('/api/geschaeftskunden')
      .send({ name: 'B', art: 'verein', partnerId: 1 })
    expect(link.body.error).toBe('partner_needs_backschrank')
    const taken = await owner()
      .post('/api/geschaeftskunden')
      .send({ name: 'C', art: 'backschrank', partnerId: 1 })
    expect(taken.status).toBe(409)
    expect(taken.body.error).toBe('partner_taken')
  })

  it('listet Kunden mit Zugängen und offenen Anfragen', async () => {
    const res = await owner().get('/api/geschaeftskunden')
    expect(res.status).toBe(200)
    const names = res.body.data.map((k: { name: string }) => k.name)
    expect(names).toEqual(
      expect.arrayContaining(['Testmarkt Nord', 'SV Beispielstadt'])
    )
    expect(JSON.stringify(res.body)).not.toMatch(/hash/i)
  })
})

describe('Einladung und Login', () => {
  it('der Link gilt einmal, das Passwort wird geprüft, es gibt keine Hashes im Klartext', async () => {
    const kunde = await owner()
      .post('/api/geschaeftskunden')
      .send({ name: 'Gastro Beispiel', art: 'gastro' })
    const invite = await owner()
      .post(`/api/geschaeftskunden/${kunde.body.data.id}/einladung`)
      .send({ login: 'Gastro@Example.test' })
    expect(invite.body.data.zugang.login).toBe('gastro@example.test')
    expect(invite.body.data.token).toMatch(/^pi_/)
    const stored = await ExternPartnerZugang.scope('withSecrets').findByPk(
      invite.body.data.zugang.id
    )
    expect(stored?.inviteHash).toHaveLength(64)
    expect(stored?.inviteHash).not.toContain(invite.body.data.token)

    const weak = await request(api.app)
      .post('/api/extern/partner/auth/einladung')
      .send({ token: invite.body.data.token, password: 'kurz' })
    expect(weak.status).toBe(400)
    expect(weak.body.error).toBe('invalid_password')

    const ok = await request(api.app)
      .post('/api/extern/partner/auth/einladung')
      .send({ token: invite.body.data.token, password: PASSWORD })
    expect(ok.status).toBe(200)
    expect(ok.body.data.token).toBeTruthy()

    const again = await request(api.app)
      .post('/api/extern/partner/auth/einladung')
      .send({ token: invite.body.data.token, password: PASSWORD })
    expect(again.status).toBe(410)
    expect(again.body.error).toBe('invite_invalid')

    const bogus = await request(api.app)
      .post('/api/extern/partner/auth/einladung')
      .send({ token: 'pi_gibtsnicht', password: PASSWORD })
    expect(bogus.status).toBe(410)
  })

  it('ein abgelaufener Link ist ungültig', async () => {
    const kunde = await owner()
      .post('/api/geschaeftskunden')
      .send({ name: 'Kantine Beispiel', art: 'gastro' })
    const invite = await owner()
      .post(`/api/geschaeftskunden/${kunde.body.data.id}/einladung`)
      .send({ login: 'kantine@example.test' })
    await ExternPartnerZugang.update(
      { inviteExpiresAt: new Date(Date.now() - 1000) },
      { where: { id: invite.body.data.zugang.id } }
    )
    const res = await request(api.app)
      .post('/api/extern/partner/auth/einladung')
      .send({ token: invite.body.data.token, password: PASSWORD })
    expect(res.status).toBe(410)
  })

  it('Login: richtig, falsch und unbekannt antworten gleich (401)', async () => {
    const ok = await request(api.app)
      .post('/api/extern/partner/auth/login')
      .send({ login: 'NORD@example.test', password: PASSWORD })
    expect(ok.status).toBe(200)
    const wrong = await request(api.app)
      .post('/api/extern/partner/auth/login')
      .send({ login: 'nord@example.test', password: 'falsches-Passwort' })
    const unknown = await request(api.app)
      .post('/api/extern/partner/auth/login')
      .send({ login: 'niemand@example.test', password: PASSWORD })
    expect(wrong.status).toBe(401)
    expect(unknown.status).toBe(401)
    expect(wrong.body).toEqual(unknown.body)
    expect(wrong.body.error).toBe('invalid_credentials')
  })

  it('bremst falsche Anmeldungen (429) und lässt sich danach nicht erraten', async () => {
    let last = 0
    for (let i = 0; i < 14; i++) {
      const res = await request(api.app)
        .post('/api/extern/partner/auth/login')
        .send({
          login: 'bremse@example.test',
          password: `falsch-${i}-xxxxxxxx`,
        })
      last = res.status
      if (last === 429) break
    }
    expect(last).toBe(429)
  })

  it('me zeigt Name und Art, nichts anderes', async () => {
    const res = await portal(nord.token).get('/me')
    expect(res.status).toBe(200)
    expect(res.body.data).toEqual({
      displayName: 'Ansprechperson',
      geschaeftskunde: {
        name: 'Testmarkt Nord',
        art: 'backschrank',
        artLabel: 'Backschrank',
      },
      hasBackschrank: true,
    })
  })
})

describe('Trennung von der Verwaltung (beide Richtungen)', () => {
  it('ein Partner-Token öffnet keine Verwaltungsroute', async () => {
    for (const url of [
      '/api/auth/me',
      '/api/geschaeftskunden',
      '/api/geschaeftskunden/eingang',
      '/api/invoices',
      '/api/preorders',
    ]) {
      const res = await request(api.app).get(url).set(bearer(nord.token))
      expect(res.status).toBe(401)
    }
  })

  it('ein Verwaltungs-Token öffnet kein Partner-Konto', async () => {
    for (const url of ['/me', '/start', '/bestellungen', '/rechnungen']) {
      const res = await portal(inhaber).get(url)
      expect(res.status).toBe(401)
    }
  })

  it('kein Zugriff ohne Token', async () => {
    expect(
      (await request(api.app).get('/api/extern/partner/bestellungen')).status
    ).toBe(401)
  })
})

describe('Bestellungen: Eingang statt Backzettel', () => {
  const date = futureDate(10)
  let ref: string
  let requestId: number

  it('prüft Eingaben (leer, unbekannt, Ruhetag, zu früh, Menge)', async () => {
    const base = {
      pickupDate: date,
      items: [{ productId: 'musterweck', quantity: 10 }],
    }
    const post = (body: unknown) =>
      portal(nord.token)
        .post('/bestellungen')
        .send(body as object)
    expect((await post({ ...base, items: [] })).body.error).toBe(
      'items_required'
    )
    expect(
      (
        await post({
          ...base,
          items: [{ productId: 'gibt-es-nicht', quantity: 1 }],
        })
      ).body.error
    ).toBe('product_unavailable')
    expect(
      (
        await post({
          ...base,
          items: [{ productId: 'musterweck', quantity: 0 }],
        })
      ).body.error
    ).toBe('invalid_quantity')
    expect(
      (await post({ ...base, pickupDate: futureDate(10, 1) })).body.error
    ).toBe('closed_day')
    expect(
      (
        await post({
          ...base,
          pickupDate: new Date().toISOString().slice(0, 10),
        })
      ).body.error
    ).toBe('lead_time')
    expect((await post({ ...base, pickupDate: '31.12.2030' })).body.error).toBe(
      'invalid_pickup_date'
    )
    expect(await PartnerBestellung.count()).toBe(0)
  })

  it('eine Bestellung ist „angefragt“ und zählt noch nirgends', async () => {
    const before = await Preorder.count()
    const res = await portal(nord.token)
      .post('/bestellungen')
      .send({
        pickupDate: date,
        pickupTime: '07:30',
        note: 'Bitte in zwei Kisten',
        requestId: 'req-nord-0001',
        items: [
          { productId: 'musterweck', quantity: 40 },
          { productId: 'kornbrot-500g', quantity: 4 },
          { productId: 'musterweck', quantity: 10 },
        ],
      })
    expect(res.status).toBe(201)
    expect(res.body.data.status).toBe('angefragt')
    expect(res.body.data.reference).toMatch(/^P-\d{4}$/)
    expect(res.body.data.items).toEqual([
      {
        productId: 'musterweck',
        name: 'Musterweck',
        unitPrice: 0.45,
        quantity: 50,
      },
      {
        productId: 'kornbrot-500g',
        name: 'Kornbrot 500g',
        unitPrice: 2.5,
        quantity: 4,
      },
    ])
    expect(res.body.data.total).toBe(32.5)
    ref = res.body.data.ref
    requestId = Number(ref.slice(1))
    expect(await Preorder.count()).toBe(before)

    // derselbe Versuch noch einmal = dieselbe Bestellung
    const retry = await portal(nord.token)
      .post('/bestellungen')
      .send({
        pickupDate: date,
        requestId: 'req-nord-0001',
        items: [{ productId: 'musterweck', quantity: 1 }],
      })
    expect(retry.body.data.ref).toBe(ref)
    expect(
      await PartnerBestellung.count({
        where: { geschaeftskundeId: nord.kundeId },
      })
    ).toBe(1)
  })

  it('der Preis kommt aus dem Katalog, nicht aus der Anfrage', async () => {
    const res = await portal(sv.token)
      .post('/bestellungen')
      .send({
        pickupDate: date,
        items: [
          { productId: 'musterweck', quantity: 2, unitPrice: 0.01, price: 0 },
        ],
      })
    expect(res.status).toBe(201)
    expect(res.body.data.items[0].unitPrice).toBe(0.45)
    expect(res.body.data.total).toBe(0.9)
  })

  it('der Eingang zeigt die Anfrage; verkauf und backstube sehen ihn nicht', async () => {
    const res = await owner().get('/api/geschaeftskunden/eingang?status=neu')
    expect(res.status).toBe(200)
    expect(res.body.data.map((r: { id: number }) => r.id)).toContain(requestId)
    expect(
      res.body.data.find((r: { id: number }) => r.id === requestId)
        .geschaeftskunde
    ).toBe('Testmarkt Nord')
    expect(
      (await admin(backstube).get('/api/geschaeftskunden/eingang')).status
    ).toBe(403)
    expect(
      (await admin(verkauf).get('/api/geschaeftskunden/eingang')).status
    ).toBe(403)
  })

  it('„Übernehmen“ legt die Vorbestellung an - einmal; der Partner sieht „bestätigt“', async () => {
    const res = await owner()
      .post(`/api/geschaeftskunden/eingang/${requestId}/uebernehmen`)
      .send({})
    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('uebernommen')
    expect(res.body.data.preorderCode).toBeTruthy()
    const preorder = await Preorder.findByPk(res.body.data.preorderId)
    expect(preorder?.businessCustomerId).toBe(nord.kundeId)
    expect(preorder?.pickupDate).toBe(date)

    const twice = await owner()
      .post(`/api/geschaeftskunden/eingang/${requestId}/uebernehmen`)
      .send({})
    expect(twice.status).toBe(409)
    expect(
      await Preorder.count({ where: { businessCustomerId: nord.kundeId } })
    ).toBe(1)

    const mine = await portal(nord.token).get(`/bestellungen/${ref}`)
    expect(mine.body.data.status).toBe('bestaetigt')
    expect(mine.body.data.items).toHaveLength(2)
  })

  it('„Verwerfen“ mit Grund: der Partner liest „abgelehnt“ und den Grund', async () => {
    const created = await portal(sv.token)
      .post('/bestellungen')
      .send({
        pickupDate: date,
        items: [{ productId: 'kornbrot-500g', quantity: 3 }],
      })
    const id = Number(created.body.data.ref.slice(1))
    const res = await owner()
      .post(`/api/geschaeftskunden/eingang/${id}/verwerfen`)
      .send({ reason: 'An dem Tag backen wir nicht.' })
    expect(res.status).toBe(200)
    const mine = await portal(sv.token).get(
      `/bestellungen/${created.body.data.ref}`
    )
    expect(mine.body.data.status).toBe('abgelehnt')
    expect(mine.body.data.rejectReason).toBe('An dem Tag backen wir nicht.')
    expect(
      (
        await owner()
          .post(`/api/geschaeftskunden/eingang/${id}/verwerfen`)
          .send({})
      ).status
    ).toBe(409)
  })

  it('„Nochmal bestellen“: Vorlage gegen das heutige Sortiment', async () => {
    const res = await portal(nord.token).get(`/bestellungen/${ref}/vorlage`)
    expect(res.status).toBe(200)
    expect(
      res.body.data.items.map((i: { productId: string }) => i.productId)
    ).toEqual(['musterweck', 'kornbrot-500g'])
    expect(res.body.data.unavailable).toEqual([])
    expect(res.body.data.earliest).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    // … und daraus eine neue Bestellung: landet wieder im Eingang
    const again = await portal(nord.token)
      .post('/bestellungen')
      .send({
        pickupDate:
          res.body.data.earliest > date ? res.body.data.earliest : date,
        items: res.body.data.items.map(
          (i: { productId: string; quantity: number }) => ({
            productId: i.productId,
            quantity: i.quantity,
          })
        ),
      })
    expect(again.status).toBe(201)
    expect(again.body.data.status).toBe('angefragt')
    expect(again.body.data.items).toHaveLength(2)
  })

  it('Sortiment: Preise, Vorlauf und gesperrte Tage', async () => {
    const res = await portal(nord.token).get('/sortiment')
    expect(res.status).toBe(200)
    expect(
      res.body.data.products.find((p: { id: string }) => p.id === 'musterweck')
    ).toMatchObject({
      price: 0.45,
      leadHours: 0,
    })
    expect(res.body.data.closedDays.length).toBeGreaterThan(0)
  })
})

describe('Zwei Partner: jeder sieht nur das Eigene', () => {
  let nordInvoice: number
  let svInvoice: number
  let svPreorder: number

  beforeAll(async () => {
    const make = (kundeId: number, number: string, extra: object = {}) =>
      Invoice.create({
        number,
        status: 'ausgestellt',
        buyerName: 'Synthetisch',
        buyerCareOf: '',
        buyerStreet: 'Musterstraße 1',
        buyerPostcode: '66000',
        buyerCity: 'Beispielstadt',
        invoiceDate: '2026-03-01',
        dueDate: '2026-03-15',
        xml: '<x/>',
        pdf: Buffer.from(`%PDF-1.4 ${number}`),
        pdfSha256: 'a'.repeat(64),
        totals: {
          vat: [],
          totals: { grandTotalCents: 12345, dueCents: 12345 },
        },
        businessCustomerId: kundeId,
        ...extra,
      } as never)
    nordInvoice = (await make(nord.kundeId, 'RE-NORD-1')).id
    await make(nord.kundeId, 'RE-NORD-2', { paid: true, paidOn: '2026-03-05' })
    await make(nord.kundeId, 'RE-NORD-ENTWURF', {
      status: 'entwurf',
      xml: null,
    })
    svInvoice = (await make(sv.kundeId, 'RE-SV-1')).id
    const preorder = await Preorder.create({
      code: 'LA-2099-01-01-001',
      channel: 'telefon',
      customerName: 'SV Beispielstadt',
      pickupDate: futureDate(20),
      status: 'offen',
      businessCustomerId: sv.kundeId,
    } as never)
    svPreorder = preorder.id
  })

  it('Rechnungen: nur die eigenen, ohne Entwürfe, mit Zahlstatus', async () => {
    const res = await portal(nord.token).get('/rechnungen')
    expect(res.status).toBe(200)
    const numbers = res.body.data.map((r: { number: string }) => r.number)
    expect(numbers.sort()).toEqual(['RE-NORD-1', 'RE-NORD-2'])
    const open = res.body.data.find(
      (r: { number: string }) => r.number === 'RE-NORD-1'
    )
    expect(open).toMatchObject({
      status: 'ueberfaellig',
      amount: 123.45,
      open: 123.45,
    })
    const paid = res.body.data.find(
      (r: { number: string }) => r.number === 'RE-NORD-2'
    )
    expect(paid).toMatchObject({
      status: 'bezahlt',
      open: 0,
      paidOn: '2026-03-05',
    })
    expect(JSON.stringify(res.body)).not.toContain('RE-SV')
    const other = await portal(sv.token).get('/rechnungen')
    expect(other.body.data.map((r: { number: string }) => r.number)).toEqual([
      'RE-SV-1',
    ])
  })

  it('PDF: die eigene lädt, die fremde ist 404 (wie eine unbekannte)', async () => {
    const mine = await portal(nord.token).get(`/rechnungen/${nordInvoice}/pdf`)
    expect(mine.status).toBe(200)
    expect(mine.headers['content-type']).toBe('application/pdf')
    expect(Buffer.from(mine.body).toString()).toContain('RE-NORD-1')
    const foreign = await portal(nord.token).get(`/rechnungen/${svInvoice}/pdf`)
    const unknown = await portal(nord.token).get('/rechnungen/99999/pdf')
    expect(foreign.status).toBe(404)
    expect(foreign.body).toEqual(unknown.body)
  })

  it('Bestellungen: die Vorbestellung eines anderen Partners ist unsichtbar', async () => {
    const nordList = await portal(nord.token).get('/bestellungen')
    expect(JSON.stringify(nordList.body)).not.toContain('LA-2099-01-01-001')
    const svList = await portal(sv.token).get('/bestellungen')
    expect(JSON.stringify(svList.body)).toContain('LA-2099-01-01-001')
    for (const path of [
      `/bestellungen/v${svPreorder}`,
      `/bestellungen/v${svPreorder}/vorlage`,
    ]) {
      expect((await portal(nord.token).get(path)).status).toBe(404)
    }
    const svRequest = (await PartnerBestellung.findOne({
      where: { geschaeftskundeId: sv.kundeId },
    }))!
    expect(
      (await portal(nord.token).get(`/bestellungen/b${svRequest.id}`)).status
    ).toBe(404)
    expect((await portal(nord.token).get('/bestellungen/b1x')).status).toBe(404)
  })

  it('Start: zählt nur Eigenes', async () => {
    const res = await portal(nord.token).get('/start')
    expect(res.status).toBe(200)
    expect(res.body.data.geschaeftskunde).toBe('Testmarkt Nord')
    expect(res.body.data.unpaidInvoices.count).toBe(1)
    expect(res.body.data.unpaidInvoices.overdue).toBe(1)
    expect(res.body.data.unpaidInvoices.amount).toBe(123.45)
  })

  it('Zuordnung durch den Inhaber: Rechnung und Vorbestellung', async () => {
    const extra = await Invoice.create({
      number: 'RE-ZUORD',
      status: 'ausgestellt',
      buyerName: 'x',
      buyerCareOf: '',
      buyerStreet: 'x',
      buyerPostcode: '1',
      buyerCity: 'x',
      xml: '<x/>',
      pdf: Buffer.from('%PDF'),
      totals: { vat: [], totals: { grandTotalCents: 100 } },
    } as never)
    const before = await portal(sv.token).get('/rechnungen')
    expect(before.body.data).toHaveLength(1)
    expect(
      (
        await owner().put(
          `/api/geschaeftskunden/${sv.kundeId}/rechnungen/${extra.id}`
        )
      ).status
    ).toBe(200)
    expect((await portal(sv.token).get('/rechnungen')).body.data).toHaveLength(
      2
    )
    expect(
      (
        await owner().delete(
          `/api/geschaeftskunden/${sv.kundeId}/rechnungen/${extra.id}`
        )
      ).status
    ).toBe(200)
    expect((await portal(sv.token).get('/rechnungen')).body.data).toHaveLength(
      1
    )
    expect(
      (
        await admin(verkauf).put(
          `/api/geschaeftskunden/${sv.kundeId}/rechnungen/${extra.id}`
        )
      ).status
    ).toBe(403)
  })
})

describe('Backschrank', () => {
  it('nur für Kunden mit Backschrank; Zahlen aus den Besuchen', async () => {
    const day = new Date()
    day.setUTCDate(day.getUTCDate() - 3)
    const businessDate = day.toISOString().slice(0, 10)
    const visit = await owner()
      .post('/api/partners/1/visits')
      .send({
        businessDate,
        visitType: 'initial',
        items: [{ productSlug: 'kornbrot-500g', deliveredQty: 6 }],
      })
    expect(visit.status).toBe(201)
    const pickup = await owner()
      .post('/api/partners/1/visits')
      .send({
        businessDate,
        visitType: 'pickup',
        items: [{ productSlug: 'kornbrot-500g', countedQty: 2 }],
      })
    expect(pickup.status).toBe(201)

    const res = await portal(nord.token).get('/backschrank')
    expect(res.status).toBe(200)
    expect(res.body.data.totals).toMatchObject({
      deliveredQty: 6,
      soldQty: 4,
      returnedQty: 2,
    })
    expect(res.body.data.totals.revenue).toBe(10)
    expect(res.body.data.weeks).toHaveLength(1)
    expect(res.body.data.weeks[0]).toMatchObject({
      deliveredQty: 6,
      soldQty: 4,
    })
    expect(res.body.data.products[0]).toMatchObject({
      name: 'Kornbrot 500g',
      soldQty: 4,
    })
    // keine internen Notizen, Mitarbeiternamen oder Besuchs-IDs
    expect(JSON.stringify(res.body)).not.toMatch(/staff|note|visitId/i)

    expect((await portal(sv.token).get('/backschrank')).status).toBe(404)
  })
})

describe('Sperren, Einladung erneuern, Deaktivieren', () => {
  it('sperren beendet die Sitzung sofort, entsperren erlaubt den Login wieder', async () => {
    const p = await makePartner('Verein Sperrtest', 'sperr@example.test')
    expect((await portal(p.token).get('/me')).status).toBe(200)
    expect(
      (
        await owner().post(
          `/api/geschaeftskunden/zugaenge/${p.zugangId}/sperren`
        )
      ).status
    ).toBe(200)
    expect((await portal(p.token).get('/me')).status).toBe(401)
    const blocked = await request(api.app)
      .post('/api/extern/partner/auth/login')
      .send({ login: 'sperr@example.test', password: PASSWORD })
    expect(blocked.status).toBe(401)
    expect(
      (
        await owner().post(
          `/api/geschaeftskunden/zugaenge/${p.zugangId}/entsperren`
        )
      ).status
    ).toBe(200)
    const again = await request(api.app)
      .post('/api/extern/partner/auth/login')
      .send({ login: 'sperr@example.test', password: PASSWORD })
    expect(again.status).toBe(200)
  })

  it('eine neue Einladung setzt das Passwort zurück und beendet alle Sitzungen', async () => {
    const p = await makePartner('Verein Neu', 'neu@example.test')
    const invite = await owner()
      .post(`/api/geschaeftskunden/${p.kundeId}/einladung`)
      .send({ login: 'neu@example.test' })
    expect(invite.status).toBe(201)
    expect((await portal(p.token).get('/me')).status).toBe(401)
    const old = await request(api.app)
      .post('/api/extern/partner/auth/login')
      .send({ login: 'neu@example.test', password: PASSWORD })
    expect(old.status).toBe(401)
  })

  it('ein Login gehört genau einem Geschäftskunden', async () => {
    const res = await owner()
      .post(`/api/geschaeftskunden/${sv.kundeId}/einladung`)
      .send({ login: 'nord@example.test' })
    expect(res.status).toBe(409)
    expect(res.body.error).toBe('login_taken')
  })

  it('deaktivierter Geschäftskunde: Zugang sofort zu', async () => {
    const p = await makePartner('Verein Inaktiv', 'inaktiv@example.test')
    const res = await owner()
      .put(`/api/geschaeftskunden/${p.kundeId}`)
      .send({ active: false })
    expect(res.status).toBe(200)
    expect((await portal(p.token).get('/me')).status).toBe(401)
    expect((await Geschaeftskunde.findByPk(p.kundeId))?.active).toBe(false)
  })

  it('entfernen löscht den Zugang samt Sitzungen', async () => {
    const p = await makePartner('Verein Weg', 'weg@example.test')
    expect(
      (await owner().delete(`/api/geschaeftskunden/zugaenge/${p.zugangId}`))
        .status
    ).toBe(200)
    expect((await portal(p.token).get('/me')).status).toBe(401)
    expect(await ExternPartnerZugang.findByPk(p.zugangId)).toBeNull()
  })
})

describe('Keine Geheimnisse im Audit-Log', () => {
  it('weder Passwörter noch Einladungslinks, aber die Vorgänge', async () => {
    const rows = await AuditLog.findAll()
    const text = JSON.stringify(rows.map((r) => r.toJSON()))
    expect(text).not.toContain(PASSWORD)
    expect(text).not.toContain('pi_')
    expect(text).not.toContain('example.test')
    const actions = rows.map((r) => r.action)
    expect(actions).toEqual(
      expect.arrayContaining([
        'invite',
        'extern_invite_redeemed',
        'extern_login',
        'extern_login_failed',
        'extern_order',
        'uebernehmen',
      ])
    )
  })
})

describe('Review-Nachbesserungen (TASK-106)', () => {
  async function invite(kundeId: number, loginName: string) {
    const res = await owner()
      .post(`/api/geschaeftskunden/${kundeId}/einladung`)
      .send({ login: loginName })
    expect(res.status).toBe(201)
    return res.body.data as { token: string; zugang: { id: number } }
  }
  const redeem = (token: string) =>
    request(api.app)
      .post('/api/extern/partner/auth/einladung')
      .send({ token, password: PASSWORD })

  it('eine gesperrte, noch nicht eingelöste Einladung lässt sich nicht mehr einlösen', async () => {
    const kunde = await owner()
      .post('/api/geschaeftskunden')
      .send({ name: 'Testmarkt Gesperrt', art: 'gastro' })
    const inv = await invite(kunde.body.data.id, 'gesperrt@example.test')
    expect(
      (
        await owner().post(
          `/api/geschaeftskunden/zugaenge/${inv.zugang.id}/sperren`
        )
      ).status
    ).toBe(200)
    const res = await redeem(inv.token)
    expect(res.status).toBe(410)
    const row = await ExternPartnerZugang.scope('withSecrets').findByPk(
      inv.zugang.id
    )
    expect(row?.status).toBe('gesperrt')
    expect(row?.passwordHash).toBeFalsy()
    // Erneut einladen entsperrt: der neue Link funktioniert
    const again = await invite(kunde.body.data.id, 'gesperrt@example.test')
    expect((await redeem(again.token)).status).toBe(200)
  })

  it('zwei gleichzeitige Einladungen mit demselben Login: 409 login_taken, nie 500', async () => {
    const a = await owner()
      .post('/api/geschaeftskunden')
      .send({ name: 'Testmarkt Eins', art: 'gastro' })
    const b = await owner()
      .post('/api/geschaeftskunden')
      .send({ name: 'Testmarkt Zwei', art: 'gastro' })
    const results = await Promise.all([
      owner()
        .post(`/api/geschaeftskunden/${a.body.data.id}/einladung`)
        .send({ login: 'gleich@example.test' }),
      owner()
        .post(`/api/geschaeftskunden/${b.body.data.id}/einladung`)
        .send({ login: 'gleich@example.test' }),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([201, 409])
    expect(results.find((r) => r.status === 409)?.body.error).toBe(
      'login_taken'
    )
  })

  it('Login-Bremse: viele IPs gegen ein Konto verzögern nur, sperren nie; das echte Konto kommt von einer anderen IP hinein', async () => {
    const ziel = await makePartner('Testmarkt Ziel', 'ziel@example.test')
    expect(ziel.token).toBeTruthy()
    const attempt = (login: string, ip: string, password = 'falsch-falsch-1') =>
      request(api.app)
        .post('/api/extern/partner/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ login, password })
    const variants = [
      'ziel@example.test',
      ' Ziel@Example.TEST ',
      'ZIEL@example.test',
    ]
    const codes: number[] = []
    for (let i = 0; i < 6; i += 1) {
      codes.push((await attempt(variants[i % 3], `10.9.${i}.1`)).status)
    }
    expect(codes.every((c) => c === 401)).toBe(true)
    // Konto-unabhängige Antwort: ein erfundener Login bekommt dieselbe Form
    const fresh = await attempt('gibtsnicht@example.test', '10.10.0.1')
    expect(fresh.status).toBe(401)
    // der echte Nutzer, andere IP, richtiges Passwort: kommt durch
    const ok = await attempt('ziel@example.test', '10.10.0.2', PASSWORD)
    expect(ok.status).toBe(200)
    expect(JSON.stringify(fresh.body)).not.toMatch(/ziel|Konto|existiert/i)
  }, 60_000)

  it('Fehlversuche stehen aggregiert im Protokoll, ohne Namen', async () => {
    const rows = await AuditLog.findAll({
      where: { action: 'extern_login_failed' },
    })
    expect(rows.length).toBeLessThan(10)
    expect(JSON.stringify(rows.map((r) => r.toJSON()))).not.toMatch(/ziel@/)
  })

  it('stornierte Rechnung: PDF in der Storno-Fassung, Liste zeigt „Storniert“', async () => {
    const inv = await Invoice.create({
      number: 'RE-NORD-STORNO',
      status: 'storniert',
      buyerName: 'Synthetisch',
      buyerCareOf: '',
      buyerStreet: 'Musterstraße 1',
      buyerPostcode: '66000',
      buyerCity: 'Beispielstadt',
      invoiceDate: '2026-03-02',
      dueDate: '2026-03-16',
      xml: '<x/>',
      pdf: Buffer.from('%PDF-1.4 ORIGINAL RE-NORD-STORNO'),
      pdfSha256: 'a'.repeat(64),
      cancelPdf: Buffer.from('%PDF-1.4 STORNO RE-NORD-STORNO'),
      cancelPdfSha256: 'b'.repeat(64),
      cancelledAt: new Date(),
      cancelReason: 'Test',
      totals: { vat: [], totals: { grandTotalCents: 500, dueCents: 400 } },
      businessCustomerId: nord.kundeId,
    } as never)
    const list = await portal(nord.token).get('/rechnungen')
    const row = list.body.data.find(
      (r: { number: string }) => r.number === 'RE-NORD-STORNO'
    )
    expect(row).toMatchObject({
      status: 'storniert',
      statusLabel: 'Storniert',
      open: 0,
      amount: 4,
    })
    const pdf = await portal(nord.token).get(`/rechnungen/${inv.id}/pdf`)
    expect(pdf.status).toBe(200)
    expect(Buffer.from(pdf.body).toString()).toContain('STORNO')
    expect(Buffer.from(pdf.body).toString()).not.toContain('ORIGINAL')
  })

  it('PDF-Abrufe: höchstens eine Protokollzeile je Konto und Rechnung und Stunde', async () => {
    const inv = (await Invoice.findOne({ where: { number: 'RE-NORD-1' } }))!
    const count = () =>
      AuditLog.count({
        where: { action: 'extern_invoice_pdf', entityId: String(inv.id) },
      })
    await portal(nord.token).get(`/rechnungen/${inv.id}/pdf`)
    const first = await count()
    for (let i = 0; i < 5; i += 1) {
      await portal(nord.token).get(`/rechnungen/${inv.id}/pdf`)
    }
    expect(await count()).toBe(first)
    expect(first).toBe(1)
  })

  it('Zuordnung: Umhängen braucht Bestätigung, Lösen nur beim richtigen Kunden', async () => {
    const inv = await Invoice.create({
      number: 'RE-UMHAENGEN',
      status: 'ausgestellt',
      buyerName: 'x',
      buyerCareOf: '',
      buyerStreet: 'x',
      buyerPostcode: '1',
      buyerCity: 'x',
      xml: '<x/>',
      pdf: Buffer.from('%PDF'),
      totals: { vat: [], totals: { dueCents: 100 } },
      businessCustomerId: sv.kundeId,
    } as never)
    const refused = await owner()
      .put(`/api/geschaeftskunden/${nord.kundeId}/rechnungen/${inv.id}`)
      .send({})
    expect(refused.status).toBe(409)
    expect(refused.body.error).toBe('already_assigned')
    expect((await Invoice.findByPk(inv.id))?.businessCustomerId).toBe(
      sv.kundeId
    )
    // Lösen über den falschen Kunden: nichts passiert
    const wrong = await owner().delete(
      `/api/geschaeftskunden/${nord.kundeId}/rechnungen/${inv.id}`
    )
    expect(wrong.status).toBe(409)
    expect((await Invoice.findByPk(inv.id))?.businessCustomerId).toBe(
      sv.kundeId
    )
    const confirmed = await owner()
      .put(`/api/geschaeftskunden/${nord.kundeId}/rechnungen/${inv.id}`)
      .send({ confirm: true })
    expect(confirmed.status).toBe(200)
    expect((await Invoice.findByPk(inv.id))?.businessCustomerId).toBe(
      nord.kundeId
    )
  })

  describe('Bestellungen parallel', () => {
    let partner: Partner
    const date = futureDate(15)
    beforeAll(async () => {
      partner = await makePartner('Testmarkt Parallel', 'parallel@example.test')
    })
    const order = (requestId: string, quantity = 1) =>
      portal(partner.token)
        .post('/bestellungen')
        .send({
          pickupDate: date,
          requestId,
          items: [{ productId: 'musterweck', quantity }],
        })

    it('dieselbe requestId gleichzeitig: eine Zeile, die zweite Antwort ist ein Treffer (kein 500)', async () => {
      const res = await Promise.all(
        [1, 2, 3, 4].map(() => order('gleiche-anfrage-01'))
      )
      expect(res.every((r) => r.status === 201 || r.status === 200)).toBe(true)
      expect(res.filter((r) => r.body.data?.duplicate === true).length).toBe(3)
      expect(
        await PartnerBestellung.count({
          where: {
            geschaeftskundeId: partner.kundeId,
            requestId: 'gleiche-anfrage-01',
          },
        })
      ).toBe(1)
    })

    it('das Limit offener Anfragen lässt sich nicht überrennen', async () => {
      const res = await Promise.all(
        Array.from({ length: 30 }, (_, i) => order(`parallel-${i}-xxxxxx`))
      )
      expect(res.filter((r) => r.status >= 500)).toHaveLength(0)
      const open = await PartnerBestellung.count({
        where: { geschaeftskundeId: partner.kundeId, status: 'neu' },
      })
      expect(open).toBeLessThanOrEqual(20)
      expect(res.some((r) => r.status === 429)).toBe(true)
    })

    it('Tageslimit je Partner (Stück gesamt)', async () => {
      const big = await makePartner('Testmarkt Gross', 'gross@example.test')
      const bulk = (n: number, id: string) =>
        portal(big.token)
          .post('/bestellungen')
          .send({
            pickupDate: date,
            requestId: id,
            items: [{ productId: 'musterweck', quantity: n }],
          })
      for (let i = 0; i < 2; i += 1) {
        expect((await bulk(999, `gross-${i}-xxxxxxxx`)).status).toBe(201)
      }
      const over = await bulk(999, 'gross-2-xxxxxxxx')
      expect(over.status).toBe(429)
      expect(over.body.error).toBe('daily_limit')
    })
  })

  it('„Übernehmen“ ist atomar: schlägt es fehl, bleibt die Anfrage „neu“, sonst gehört die Vorbestellung gleich dem Kunden', async () => {
    const p = await makePartner('Testmarkt Atomar', 'atomar@example.test')
    const created = await portal(p.token)
      .post('/bestellungen')
      .send({
        pickupDate: futureDate(16),
        items: [{ productId: 'musterweck', quantity: 2 }],
      })
    const id = Number(created.body.data.ref.slice(1))
    // ungültiger Abholtag im Übernehmen -> Fehler, Anfrage unverändert
    const bad = await owner()
      .post(`/api/geschaeftskunden/eingang/${id}/uebernehmen`)
      .send({ pickupDate: '2001-01-01' })
    expect(bad.status).toBeGreaterThanOrEqual(400)
    const stillOpen = await PartnerBestellung.findByPk(id)
    expect(stillOpen?.status).toBe('neu')
    expect(stillOpen?.preorderId).toBeNull()
    const [a, b] = await Promise.all([
      owner().post(`/api/geschaeftskunden/eingang/${id}/uebernehmen`).send({}),
      owner().post(`/api/geschaeftskunden/eingang/${id}/uebernehmen`).send({}),
    ])
    expect([a.status, b.status].sort()).toEqual([200, 409])
    expect(
      await Preorder.count({ where: { businessCustomerId: p.kundeId } })
    ).toBe(1)
  })

  it('Bestellung an der Grenze (999 Stück, 500 Zeichen Anmerkung) lässt sich übernehmen', async () => {
    const p = await makePartner('SV Beispielstadt', 'grenze@example.test')
    const note = 'x'.repeat(500)
    const created = await portal(p.token)
      .post('/bestellungen')
      .send({
        pickupDate: futureDate(17),
        note,
        items: [{ productId: 'musterweck', quantity: 999 }],
      })
    expect(created.status).toBe(201)
    const id = Number(created.body.data.ref.slice(1))
    const adopted = await owner()
      .post(`/api/geschaeftskunden/eingang/${id}/uebernehmen`)
      .send({})
    expect(adopted.status).toBe(200)
    const preorder = await Preorder.findByPk(adopted.body.data.preorderId)
    expect(preorder?.businessCustomerId).toBe(p.kundeId)
    expect(preorder?.note).toContain(note)
    expect(preorder?.note).toMatch(/^Partnerportal P-/)
    const items = await PreorderItem.findAll({
      where: { preorderId: preorder!.id },
    })
    expect(items.map((i) => i.quantity)).toEqual([999])
  })

  it('für andere Kundschaft bleibt die Grenze bei 99 je Artikel', async () => {
    const res = await owner()
      .post('/api/preorders')
      .send({
        channel: 'telefon',
        customerName: 'Laufkundschaft Beispiel',
        pickupDate: futureDate(17),
        items: [{ productId: 'musterweck', quantity: 150 }],
      })
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('invalid_quantity')
  })

  it('entsperren: nur aus „gesperrt“ und nur mit gesetztem Passwort', async () => {
    const p = await makePartner('Testmarkt Sperre', 'sperre@example.test')
    // aktiv + aktiv: nichts zu tun, kein Fehler
    const same = await owner().post(
      `/api/geschaeftskunden/zugaenge/${p.zugangId}/entsperren`
    )
    expect(same.status).toBe(200)
    expect(same.body.data.status).toBe('aktiv')
    await owner().post(`/api/geschaeftskunden/zugaenge/${p.zugangId}/sperren`)
    const again = await owner().post(
      `/api/geschaeftskunden/zugaenge/${p.zugangId}/entsperren`
    )
    expect(again.status).toBe(200)
    expect(again.body.data.status).toBe('aktiv')
  })

  it('Eingang nur für den Inhaber (wie die Seite)', async () => {
    expect(
      (await admin(verkauf).get('/api/geschaeftskunden/eingang/anzahl')).status
    ).toBe(403)
    expect(
      (await owner().get('/api/geschaeftskunden/eingang/anzahl')).status
    ).toBe(200)
  })
})
