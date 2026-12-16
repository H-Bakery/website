/**
 * TASK-105 Kunden-App auf der echten API: Karte ohne Registrierung, Anmeldung,
 * Stand mit QR-Schlüssel, Theke (Scan → Stempel/Prämie/Gutschein, 60 s
 * rückgängig), Inhaber-Verwaltung, Bestellung → Eingang → Übernehmen → Status
 * in der App - und vor allem die **Missbrauchsfälle**. Synthetische Daten.
 */
import request from 'supertest'

import {
  AuditLog,
  ExternKunde,
  getSequelize,
  InboxEntry,
  KundenBuchung,
  KundenScanFehler,
  User,
} from '../../src/models'
import {
  anonymizeInboxEntries,
  uniqueAppReference,
} from '../../src/services/eingang.service'
import { bearer, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'
import { makeProductsDir, removeTempDirs } from '../helpers/hqProducts'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const core = require('../../src/services/kundenkarte.core')
// eslint-disable-next-line @typescript-eslint/no-var-requires
const waCore = require('../../src/services/whatsapp-antworten.core')

// Viele Anfragen je Fall (Scan, Buchen, Eingang) - unter Last mehr Zeit
jest.setTimeout(30_000)

let api: TestApp
/** Verschiebt die Uhr des Dienstes (Prüfcode, 60 s, Tageslimit). */
let offsetMs = 0
const clock = () => new Date(Date.now() + offsetMs)
const tokens: Record<string, Record<string, string>> = {}

beforeAll(async () => {
  const productsDir = makeProductsDir()
  api = await createTestApp({
    app: {
      hqProducts: { productsDir, writeDir: null },
      preorders: { productsDir },
      extern: {
        enabled: true,
        corsOrigins: [],
        rateLimit: { windowMs: 60_000, ipMax: 10_000, accountMax: 10_000 },
        accessLog: false,
      },
      kundenApp: {
        now: clock,
        limits: {
          registerPerHour: 1000,
          ordersPerHour: 1000,
          ordersPerHourIp: 1000,
        },
      },
    },
  })
  for (const role of ['inhaber', 'verkauf', 'backstube'] as const) {
    tokens[role] = bearer(await sessionFor(api.app, `test.${role}`, role))
  }
  tokens['verkauf2'] = bearer(
    await sessionFor(api.app, 'test.verkauf2', 'verkauf')
  )
  for (const name of ['verkauf3', 'verkauf4', 'verkauf5']) {
    tokens[name] = bearer(await sessionFor(api.app, `test.${name}`, 'verkauf'))
  }
})

afterAll(async () => {
  await api.close()
  removeTempDirs()
})

beforeEach(async () => {
  offsetMs = 0
  // Fehlversuche je Konto/Karte stehen in der Datenbank - je Fall frisch
  await KundenScanFehler.destroy({ where: {} })
})

interface NeueKarte {
  kartennummer: string
  geheimnis: string
  qrSchluessel: string
  sitzung: { token: string; refreshToken: string }
}

async function neueKarte(): Promise<NeueKarte> {
  const res = await request(api.app).post('/api/extern/kunde/karte').send({})
  expect(res.status).toBe(201)
  return res.body.data
}

const code = (karte: { qrSchluessel: string }, atMs = Date.now() + offsetMs) =>
  core.currentCode(karte.qrSchluessel, atMs) as string
const qr = (karte: NeueKarte, gutschein?: number) =>
  core.buildQrPayload(karte.kartennummer, code(karte), gutschein) as string

async function scan(karte: NeueKarte, who = 'verkauf') {
  const res = await request(api.app)
    .post('/api/kundenkarten/scan')
    .set(tokens[who])
    .send({ qr: qr(karte) })
  expect(res.status).toBe(200)
  return res.body.data.scanToken as string
}

let regelId = 0
async function regel(extra: Record<string, unknown> = {}) {
  const res = await request(api.app)
    .post('/api/kundenkarten/regeln')
    .set(tokens['inhaber'])
    .send({
      name: 'Tagesbrot-Karte',
      stempelZiel: 3,
      tageslimit: 2,
      praemie: '1 Tagesbrot gratis',
      kassenHinweis: 'Tagesbrot mit Rabatt 100 % buchen',
      aktiv: true,
      ...extra,
    })
  expect(res.status).toBe(201)
  return res.body.data.id as number
}

const today = () => waCore.berlinParts(new Date()).date as string

async function gutschein(extra: Record<string, unknown> = {}) {
  const res = await request(api.app)
    .post('/api/kundenkarten/gutscheine')
    .set(tokens['inhaber'])
    .send({
      titel: 'auf alle Brötchen',
      wert: '10 %',
      kassenHinweis: 'Taste Rabatt 10 %',
      gueltigVon: today(),
      gueltigBis: core.addDays(today(), 7),
      aktiv: true,
      ...extra,
    })
  expect(res.status).toBe(201)
  return res.body.data.id as number
}

beforeAll(async () => {
  regelId = await regel()
})

describe('Karte ohne Registrierung', () => {
  it('legt Karte + Sitzung an; Stand mit QR-Schlüssel, Geheimnis nur als Hash', async () => {
    const karte = await neueKarte()
    expect(karte.kartennummer).toMatch(/^[A-Z2-9]{6}$/)
    expect(karte.geheimnis.length).toBeGreaterThanOrEqual(40)
    const row = await ExternKunde.findOne({
      where: { kartenNummer: karte.kartennummer },
    })
    expect(row?.geheimnisHash).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(row)).not.toContain(karte.geheimnis)
    const stand = await request(api.app)
      .get('/api/extern/kunde/karte')
      .set(bearer(karte.sitzung.token))
    expect(stand.status).toBe(200)
    expect(stand.body.data).toMatchObject({
      qrSchluessel: karte.qrSchluessel,
      karten: [expect.objectContaining({ regelId, stand: 0, stempelZiel: 3 })],
    })
    // Kassenhinweis und Stempelhinweis gehen nicht an die Kundschaft
    expect(JSON.stringify(stand.body)).not.toContain('Rabatt 100')
  })

  it('anmelden mit Nummer + Geheimnis; falsches Geheimnis oder Nummer allein: 401', async () => {
    const karte = await neueKarte()
    const ok = await request(api.app)
      .post('/api/extern/kunde/anmelden')
      .send({ kartennummer: karte.kartennummer, geheimnis: karte.geheimnis })
    expect(ok.status).toBe(200)
    expect(ok.body.data.qrSchluessel).toBe(karte.qrSchluessel)
    for (const body of [
      { kartennummer: karte.kartennummer, geheimnis: 'x'.repeat(43) },
      { kartennummer: karte.kartennummer },
      { kartennummer: karte.kartennummer, geheimnis: code(karte) },
    ]) {
      const res = await request(api.app)
        .post('/api/extern/kunde/anmelden')
        .send(body)
      expect(res.status).toBe(401)
    }
  })

  it('die Kundensitzung öffnet keine Verwaltung, die Verwaltungssitzung keine Karte', async () => {
    const karte = await neueKarte()
    for (const path of ['/api/kundenkarten/heute', '/api/eingang']) {
      const res = await request(api.app)
        .get(path)
        .set(bearer(karte.sitzung.token))
      expect(res.status).toBe(401)
    }
    const res = await request(api.app)
      .post('/api/kundenkarten/scan')
      .set(bearer(karte.sitzung.token))
      .send({ qr: qr(karte) })
    expect(res.status).toBe(401)
    await request(api.app)
      .get('/api/extern/kunde/karte')
      .set(tokens['inhaber'])
      .expect(401)
  })

  it('die App kann nicht selbst buchen (kein Endpunkt)', async () => {
    const karte = await neueKarte()
    for (const path of ['stempel', 'praemie', 'gutschein', 'scan']) {
      const res = await request(api.app)
        .post(`/api/extern/kunde/${path}`)
        .set(bearer(karte.sitzung.token))
        .send({ regelId, anzahl: 1 })
      expect(res.status).toBe(404)
    }
    expect(await KundenBuchung.count()).toBe(0)
  })
})

describe('Theke: Scan', () => {
  it('Kartennummer allein reicht nicht; falscher und alter Prüfcode: 422', async () => {
    const karte = await neueKarte()
    const send = (body: Record<string, unknown>) =>
      request(api.app)
        .post('/api/kundenkarten/scan')
        .set(tokens['verkauf'])
        .send(body)
    expect((await send({ kartennummer: karte.kartennummer })).status).toBe(400)
    expect(
      (await send({ qr: `HK1:${karte.kartennummer}:000000` })).status
    ).toBe(422)
    const old = code(karte, Date.now() - 10 * 60_000)
    expect(
      (await send({ kartennummer: karte.kartennummer, code: old })).status
    ).toBe(422)
    const ok = await send({
      kartennummer: karte.kartennummer,
      code: code(karte),
    })
    expect(ok.status).toBe(200)
    expect(ok.body.data.karte.kartennummer).toBe(
      core.formatCardNumber(karte.kartennummer)
    )
  })

  it('der Prüfcode einer anderen Karte passt nicht', async () => {
    const a = await neueKarte()
    const b = await neueKarte()
    const res = await request(api.app)
      .post('/api/kundenkarten/scan')
      .set(tokens['verkauf'])
      .send({ kartennummer: a.kartennummer, code: code(b) })
    expect(res.status).toBe(422)
  })

  it('nach 5 falschen Codes ist die Karte 10 Minuten gesperrt - auch für den richtigen', async () => {
    const karte = await neueKarte()
    for (let i = 0; i < 5; i += 1) {
      await request(api.app)
        .post('/api/kundenkarten/scan')
        .set(tokens['verkauf'])
        .send({ kartennummer: karte.kartennummer, code: `00000${i}` })
        .expect(422)
    }
    const locked = await request(api.app)
      .post('/api/kundenkarten/scan')
      .set(tokens['verkauf'])
      .send({ qr: qr(karte) })
    expect(locked.status).toBe(429)
    offsetMs = 11 * 60_000
    const later = await request(api.app)
      .post('/api/kundenkarten/scan')
      .set(tokens['verkauf'])
      .send({ qr: qr(karte) })
    expect(later.status).toBe(200)
  })

  it('je Konto: 10 falsche Prüfcodes über viele Karten → Scannen 1 Stunde gesperrt, Hinweis für den Inhaber (Review #274)', async () => {
    const karten = []
    for (let i = 0; i < 4; i += 1) karten.push(await neueKarte())
    const send = (body: Record<string, unknown>, who = 'verkauf3') =>
      request(api.app)
        .post('/api/kundenkarten/scan')
        .set(tokens[who])
        .send(body)
    // je Karte unter der Kartensperre (5), zusammen 10 - auch unbekannte Karten zählen
    for (let i = 0; i < 9; i += 1) {
      const karte = karten[i % 4]
      await send({
        kartennummer: karte.kartennummer,
        code: `1${String(i).padStart(5, '0')}`,
      }).expect(422)
    }
    await send({ kartennummer: 'ZZZZ22', code: '123456' }).expect(404)
    // jetzt gesperrt - auch mit dem richtigen Code
    const locked = await send({ qr: qr(karten[0]) })
    expect(locked.status).toBe(429)
    expect(locked.body.error).toBe('theke_gesperrt')
    // ein anderes Konto scannt weiter
    await send({ qr: qr(karten[0]) }, 'verkauf2').expect(200)
    // Hinweis für den Inhaber, nur für ihn
    await request(api.app)
      .get('/api/kundenkarten/hinweise')
      .set(tokens['verkauf'])
      .expect(403)
    const hinweise = await request(api.app)
      .get('/api/kundenkarten/hinweise')
      .set(tokens['inhaber'])
      .expect(200)
    expect(hinweise.body.data[0]).toMatchObject({ art: 'scan_gesperrt' })
    expect(hinweise.body.data[0].text).toContain('falsche Prüfcodes')
    // die Sperre steht in der Datenbank (überlebt einen Neustart) …
    expect(await KundenScanFehler.count()).toBe(10)
    // … und endet nach einer Stunde
    offsetMs = 61 * 60_000
    await send({ qr: qr(karten[0]) }).expect(200)
  })

  const userId = async (name: string) =>
    (await User.findOne({ where: { username: `test.${name}` } }))!.id
  const sperrAudits = async (name: string) =>
    AuditLog.count({
      where: {
        action: 'scan_gesperrt',
        entity: 'user',
        entityId: String(await userId(name)),
      },
    })
  const statusZaehlen = (res: Array<{ status: number }>) =>
    res.reduce<Record<number, number>>((acc, r) => {
      acc[r.status] = (acc[r.status] ?? 0) + 1
      return acc
    }, {})

  it('je Konto: 40 gleichzeitige Fehlversuche auf 40 Karten → genau 10 geprüft, Rest 429, ein Hinweis (Review #274)', async () => {
    const karten = []
    for (let i = 0; i < 40; i += 1) karten.push(await neueKarte())
    const vorher = await sperrAudits('verkauf4')
    const res = await Promise.all(
      karten.map((karte, i) =>
        request(api.app)
          .post('/api/kundenkarten/scan')
          .set(tokens['verkauf4'])
          .send({
            kartennummer: karte.kartennummer,
            code: `2${String(i).padStart(5, '0')}`,
          })
      )
    )
    expect(statusZaehlen(res)).toEqual({ 422: 10, 429: 30 })
    expect(
      res.filter((r) => r.status === 429).map((r) => r.body.error)
    ).toEqual(Array(30).fill('theke_gesperrt'))
    expect(
      await KundenScanFehler.count({
        where: { userId: await userId('verkauf4') },
      })
    ).toBe(10)
    expect((await sperrAudits('verkauf4')) - vorher).toBe(1)
  })

  it('je Karte: 20 gleichzeitige Fehlversuche → genau 5 geprüft, Rest 429 (Review #274)', async () => {
    const karte = await neueKarte()
    const res = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        request(api.app)
          .post('/api/kundenkarten/scan')
          .set(tokens['verkauf'])
          .send({
            kartennummer: karte.kartennummer,
            code: `3${String(i).padStart(5, '0')}`,
          })
      )
    )
    expect(statusZaehlen(res)).toEqual({ 422: 5, 429: 15 })
    expect(
      res.filter((r) => r.status === 429).map((r) => r.body.error)
    ).toEqual(Array(15).fill('zu_viele_versuche'))
  })

  it('Inhaber hebt eine Scan-Sperre auf: Fehlversuche weg, Audit, Konto scannt wieder (Review #274)', async () => {
    const karten = []
    for (let i = 0; i < 2; i += 1) karten.push(await neueKarte())
    const sperren = async () => {
      for (let i = 0; i < 10; i += 1) {
        await request(api.app)
          .post('/api/kundenkarten/scan')
          .set(tokens['verkauf5'])
          .send({
            kartennummer: karten[i % 2].kartennummer,
            code: `4${String(i).padStart(5, '0')}`,
          })
          .expect(422)
      }
      await request(api.app)
        .post('/api/kundenkarten/scan')
        .set(tokens['verkauf5'])
        .send({ qr: qr(karten[0]) })
        .expect(429)
    }
    await sperren()
    const id = await userId('verkauf5')
    const hinweise = await request(api.app)
      .get('/api/kundenkarten/hinweise')
      .set(tokens['inhaber'])
      .expect(200)
    expect(hinweise.body.data[0]).toMatchObject({
      art: 'scan_gesperrt',
      userId: id,
      gesperrt: true,
    })
    // nur der Inhaber
    await request(api.app)
      .post(`/api/kundenkarten/sperren/${id}/aufheben`)
      .set(tokens['verkauf'])
      .expect(403)
    await request(api.app)
      .post('/api/kundenkarten/sperren/abc/aufheben')
      .set(tokens['inhaber'])
      .expect(404)
    const auf = await request(api.app)
      .post(`/api/kundenkarten/sperren/${id}/aufheben`)
      .set(tokens['inhaber'])
      .expect(200)
    expect(auf.body.data).toEqual({ userId: id, geloescht: 10 })
    expect(
      await AuditLog.count({
        where: { action: 'scan_entsperrt', entityId: String(id) },
      })
    ).toBe(1)
    // das Konto scannt sofort wieder (seine Fehlversuche zählten auch für die Karten)
    await request(api.app)
      .post('/api/kundenkarten/scan')
      .set(tokens['verkauf5'])
      .send({ qr: qr(karten[0]) })
      .expect(200)
    const danach = await request(api.app)
      .get('/api/kundenkarten/hinweise')
      .set(tokens['inhaber'])
      .expect(200)
    expect(danach.body.data[0]).toMatchObject({ userId: id, gesperrt: false })
    // eine neue Sperre in derselben Stunde meldet sich wieder
    const vorher = await sperrAudits('verkauf5')
    await sperren()
    expect((await sperrAudits('verkauf5')) - vorher).toBe(1)
  })

  it('fremder QR-Code: 422; unbekannte Karte: 404; Backstube: 403; ohne Sitzung: 401', async () => {
    const karte = await neueKarte()
    await request(api.app)
      .post('/api/kundenkarten/scan')
      .set(tokens['verkauf'])
      .send({ qr: 'https://example.test/irgendwas' })
      .expect(422)
    await request(api.app)
      .post('/api/kundenkarten/scan')
      .set(tokens['verkauf'])
      .send({ kartennummer: 'ZZZZ22', code: '123456' })
      .expect(404)
    await request(api.app)
      .post('/api/kundenkarten/scan')
      .set(tokens['backstube'])
      .send({ qr: qr(karte) })
      .expect(403)
    await request(api.app)
      .post('/api/kundenkarten/scan')
      .send({ qr: qr(karte) })
      .expect(401)
  })
})

describe('Theke: Stempel, Prämie, rückgängig', () => {
  it('Stempel bis zum Tageslimit, dann 409; Prämie erst bei voller Karte', async () => {
    const karte = await neueKarte()
    const scanToken = await scan(karte)
    const stempel = (anzahl: number) =>
      request(api.app)
        .post('/api/kundenkarten/stempel')
        .set(tokens['verkauf'])
        .send({ scanToken, regelId, anzahl })
    const first = await stempel(2)
    expect(first.status).toBe(201)
    expect(first.body.data.kasse).toMatchObject({ nichtsExtra: true })
    expect(first.body.data.karte.karten[0]).toMatchObject({
      stand: 2,
      heute: 2,
      erlaubtJetzt: 0,
    })
    const limit = await stempel(1)
    expect(limit.status).toBe(409)
    expect(limit.body.error).toBe('tageslimit')

    const praemie = await request(api.app)
      .post('/api/kundenkarten/praemie')
      .set(tokens['verkauf'])
      .send({ scanToken, regelId })
    expect(praemie.status).toBe(409)
    expect(praemie.body.error).toBe('karte_nicht_voll')
  })

  it('Prämie bei voller Karte: Kassen-Text des Inhabers, Stand wieder 0', async () => {
    const karte = await neueKarte()
    const kunde = await ExternKunde.findOne({
      where: { kartenNummer: karte.kartennummer },
    })
    // Stempel von gestern (Tageslimit gilt je Tag)
    await KundenBuchung.create({
      kundeId: kunde!.id,
      art: 'stempel',
      regelId,
      anzahl: 2,
      userId: null,
      createdAt: new Date(Date.now() - 2 * 86_400_000),
    } as never)
    const scanToken = await scan(karte)
    await request(api.app)
      .post('/api/kundenkarten/stempel')
      .set(tokens['verkauf'])
      .send({ scanToken, regelId, anzahl: 2 })
      .expect(409) // 2 + 2 > Ziel 3
    await request(api.app)
      .post('/api/kundenkarten/stempel')
      .set(tokens['verkauf'])
      .send({ scanToken, regelId, anzahl: 1 })
      .expect(201)
    const praemie = await request(api.app)
      .post('/api/kundenkarten/praemie')
      .set(tokens['verkauf'])
      .send({ scanToken, regelId })
    expect(praemie.status).toBe(201)
    expect(praemie.body.data.kasse).toEqual({
      titel: '1 Tagesbrot gratis',
      hinweis: 'Tagesbrot mit Rabatt 100 % buchen',
      nichtsExtra: false,
    })
    expect(praemie.body.data.karte.karten[0].stand).toBe(0)
    // zweimal dieselbe Prämie geht nicht
    await request(api.app)
      .post('/api/kundenkarten/praemie')
      .set(tokens['verkauf'])
      .send({ scanToken, regelId })
      .expect(409)
  })

  it('Scan-Token: nur für den Benutzer, der gescannt hat; manipuliert, abgelaufen: 401', async () => {
    const a = await neueKarte()
    const b = await neueKarte()
    const tokenA = await scan(a)
    const send = (scanToken: string, who = 'verkauf') =>
      request(api.app)
        .post('/api/kundenkarten/stempel')
        .set(tokens[who])
        .send({ scanToken, regelId, anzahl: 1 })
    expect((await send(tokenA, 'verkauf2')).status).toBe(401)
    // Karte im Token austauschen (Signatur passt nicht mehr)
    const [payload, sig] = tokenA.split('.')
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString())
    const bId = (await ExternKunde.findOne({
      where: { kartenNummer: b.kartennummer },
    }))!.id
    const forged = `${Buffer.from(
      JSON.stringify({ ...claims, k: bId })
    ).toString('base64url')}.${sig}`
    expect((await send(forged)).status).toBe(401)
    expect((await send('kein.token')).status).toBe(401)
    offsetMs = 6 * 60_000
    expect((await send(tokenA)).status).toBe(401)
    expect(await KundenBuchung.count({ where: { kundeId: [bId] } })).toBe(0)
  })

  it('rückgängig: 60 Sekunden, nur wer gebucht hat oder der Inhaber', async () => {
    const karte = await neueKarte()
    const scanToken = await scan(karte)
    const booked = async () =>
      (
        await request(api.app)
          .post('/api/kundenkarten/stempel')
          .set(tokens['verkauf'])
          .send({ scanToken, regelId, anzahl: 1 })
          .expect(201)
      ).body.data.buchung.id as number
    const id = await booked()
    await request(api.app)
      .post(`/api/kundenkarten/buchungen/${id}/rueckgaengig`)
      .set(tokens['verkauf2'])
      .expect(403)
    const undo = await request(api.app)
      .post(`/api/kundenkarten/buchungen/${id}/rueckgaengig`)
      .set(tokens['verkauf'])
    expect(undo.status).toBe(200)
    expect(undo.body.data.karte.karten[0].stand).toBe(0)
    await request(api.app)
      .post(`/api/kundenkarten/buchungen/${id}/rueckgaengig`)
      .set(tokens['verkauf'])
      .expect(409)

    const id2 = await booked()
    offsetMs = 61_000
    const late = await request(api.app)
      .post(`/api/kundenkarten/buchungen/${id2}/rueckgaengig`)
      .set(tokens['verkauf'])
    expect(late.status).toBe(409)
    expect(late.body.error).toBe('zu_spaet')
    expect(late.body.message).toContain('nur der Inhaber')
    const audit = await AuditLog.findAll({
      where: { entity: 'extern_kunde', action: 'rueckgaengig' },
    })
    expect(audit.length).toBeGreaterThanOrEqual(1)
    // Danach korrigiert der Inhaber - mit eigenem Audit
    const korrektur = await request(api.app)
      .post(`/api/kundenkarten/buchungen/${id2}/rueckgaengig`)
      .set(tokens['inhaber'])
    expect(korrektur.status).toBe(200)
    expect(korrektur.body.data.karte.karten[0].stand).toBe(0)
    const kundeId = (await KundenBuchung.findByPk(id2))!.kundeId
    expect(
      await AuditLog.count({
        where: {
          entity: 'extern_kunde',
          entityId: String(kundeId),
          action: 'korrektur',
        },
      })
    ).toBe(1)
  })

  it('Stempel vor einer eingelösten Prämie geht erst nach der Prämie zurück (Review #274)', async () => {
    const karte = await neueKarte()
    const kunde = await ExternKunde.findOne({
      where: { kartenNummer: karte.kartennummer },
    })
    await KundenBuchung.create({
      kundeId: kunde!.id,
      art: 'stempel',
      regelId,
      anzahl: 2,
      userId: null,
      createdAt: new Date(Date.now() - 2 * 86_400_000),
    } as never)
    const scanToken = await scan(karte)
    const stempel = await request(api.app)
      .post('/api/kundenkarten/stempel')
      .set(tokens['verkauf'])
      .send({ scanToken, regelId, anzahl: 1 })
      .expect(201)
    const praemie = await request(api.app)
      .post('/api/kundenkarten/praemie')
      .set(tokens['verkauf'])
      .send({ scanToken, regelId })
      .expect(201)
    // Stempel zurück, obwohl die Prämie schon eingelöst ist: abgelehnt
    const undo = await request(api.app)
      .post(
        `/api/kundenkarten/buchungen/${stempel.body.data.buchung.id}/rueckgaengig`
      )
      .set(tokens['verkauf'])
    expect(undo.status).toBe(409)
    expect(undo.body.error).toBe('praemie_danach')
    expect(undo.body.message).toContain('Erst die Prämie zurücknehmen')
    // auch der Inhaber nicht
    await request(api.app)
      .post(
        `/api/kundenkarten/buchungen/${stempel.body.data.buchung.id}/rueckgaengig`
      )
      .set(tokens['inhaber'])
      .expect(409)
    // Reihenfolge: erst Prämie, dann Stempel
    const p = await request(api.app)
      .post(
        `/api/kundenkarten/buchungen/${praemie.body.data.buchung.id}/rueckgaengig`
      )
      .set(tokens['verkauf'])
      .expect(200)
    expect(p.body.data.karte.karten[0].stand).toBe(3)
    const s = await request(api.app)
      .post(
        `/api/kundenkarten/buchungen/${stempel.body.data.buchung.id}/rueckgaengig`
      )
      .set(tokens['verkauf'])
      .expect(200)
    expect(s.body.data.karte.karten[0].stand).toBe(2)
    // nie eine Prämie ohne volle Karte
    const buchungen = await KundenBuchung.findAll({
      where: { kundeId: kunde!.id },
    })
    expect(core.cardBalance(buchungen)).toBe(2)
  })

  it('gesperrte Karte: Scan 403, Sitzungen beendet', async () => {
    const karte = await neueKarte()
    await request(api.app)
      .put(`/api/kundenkarten/karten/${karte.kartennummer}/status`)
      .set(tokens['verkauf'])
      .send({ status: 'gesperrt' })
      .expect(403)
    await request(api.app)
      .put(`/api/kundenkarten/karten/${karte.kartennummer}/status`)
      .set(tokens['inhaber'])
      .send({ status: 'gesperrt' })
      .expect(200)
    await request(api.app)
      .post('/api/kundenkarten/scan')
      .set(tokens['verkauf'])
      .send({ qr: qr(karte) })
      .expect(403)
    await request(api.app)
      .get('/api/extern/kunde/karte')
      .set(bearer(karte.sitzung.token))
      .expect(401)
  })
})

describe('Theke: Gutscheine', () => {
  it('einmal je Karte; das zweite Mal 409 mit Datum', async () => {
    const id = await gutschein()
    const karte = await neueKarte()
    const res = await request(api.app)
      .post('/api/kundenkarten/scan')
      .set(tokens['verkauf'])
      .send({ qr: qr(karte, id) })
    expect(res.body.data.karte.gewaehlterGutschein).toBe(id)
    const scanToken = res.body.data.scanToken
    const first = await request(api.app)
      .post('/api/kundenkarten/gutschein')
      .set(tokens['verkauf'])
      .send({ scanToken, gutscheinId: id })
    expect(first.status).toBe(201)
    expect(first.body.data.kasse).toMatchObject({
      titel: '10 % auf alle Brötchen',
      hinweis: 'Taste Rabatt 10 %',
    })
    const again = await request(api.app)
      .post('/api/kundenkarten/gutschein')
      .set(tokens['verkauf'])
      .send({ scanToken: await scan(karte), gutscheinId: id })
    expect(again.status).toBe(409)
    expect(again.body.error).toBe('schon_eingeloest')
    // die App zeigt ihn als eingelöst
    const stand = await request(api.app)
      .get('/api/extern/kunde/karte')
      .set(bearer(karte.sitzung.token))
    expect(
      stand.body.data.gutscheine.find((g: { id: number }) => g.id === id)
        .eingeloestAm
    ).toBe(today())
  })

  it('abgelaufen 410, noch nicht gültig 409, inaktiv 409', async () => {
    const karte = await neueKarte()
    const scanToken = await scan(karte)
    const expired = await gutschein({
      gueltigVon: core.addDays(today(), -10),
      gueltigBis: core.addDays(today(), -1),
    })
    const future = await gutschein({
      gueltigVon: core.addDays(today(), 2),
      gueltigBis: core.addDays(today(), 9),
    })
    const off = await gutschein({ aktiv: false })
    const redeem = (gutscheinId: number) =>
      request(api.app)
        .post('/api/kundenkarten/gutschein')
        .set(tokens['verkauf'])
        .send({ scanToken, gutscheinId })
    expect((await redeem(expired)).status).toBe(410)
    expect((await redeem(future)).status).toBe(409)
    expect((await redeem(off)).status).toBe(409)
    expect((await redeem(999999)).status).toBe(404)
  })
})

describe('Inhaber-Verwaltung', () => {
  it('Regeln und Gutscheine nur für den Inhaber; ungültige Werte 400', async () => {
    for (const path of ['/regeln', '/gutscheine', '/auswertung']) {
      await request(api.app)
        .get(`/api/kundenkarten${path}`)
        .set(tokens['verkauf'])
        .expect(403)
    }
    await request(api.app)
      .post('/api/kundenkarten/regeln')
      .set(tokens['inhaber'])
      .send({ name: 'X', stempelZiel: 1, tageslimit: 1, praemie: 'y' })
      .expect(400)
    await request(api.app)
      .post('/api/kundenkarten/gutscheine')
      .set(tokens['inhaber'])
      .send({ titel: 'Test', wert: '5 €', gueltigBis: today() })
      .expect(400)
    const update = await request(api.app)
      .put(`/api/kundenkarten/regeln/${regelId}`)
      .set(tokens['inhaber'])
      .send({
        name: 'Tagesbrot-Karte',
        stempelZiel: 3,
        tageslimit: 2,
        praemie: '1 Tagesbrot gratis',
        kassenHinweis: 'Tagesbrot mit Rabatt 100 % buchen',
        aktiv: true,
      })
    expect(update.status).toBe(200)
  })

  it('Auswertung zählt ohne Personendaten', async () => {
    const res = await request(api.app)
      .get('/api/kundenkarten/auswertung')
      .set(tokens['inhaber'])
    expect(res.status).toBe(200)
    expect(res.body.data.karten.gesamt).toBeGreaterThan(0)
    expect(res.body.data.stempel).toBeGreaterThan(0)
    expect(JSON.stringify(res.body)).not.toMatch(/geheimnis|telefon|phone/i)
  })
})

describe('Bestellung aus der App', () => {
  /** Nächster Dienstag bis Freitag ab übermorgen (Standard-Öffnungszeiten). */
  function pickupDay(): string {
    for (let i = 2; i < 10; i += 1) {
      const day = core.addDays(today(), i) as string
      const wd = new Date(`${day}T12:00:00Z`).getUTCDay()
      if (wd >= 2 && wd <= 5) return day
    }
    throw new Error('kein Tag')
  }
  const order = (extra: Record<string, unknown> = {}) => ({
    bestellId: `test-${Math.random().toString(36).slice(2, 12)}`,
    positionen: [
      { produktId: 'kornbrot-500g', menge: 2 },
      { produktId: 'musterweck', menge: 3 },
    ],
    abholtag: pickupDay(),
    abholzeit: '09:00',
    name: 'Erika Beispielfrau',
    telefon: '+49 151 00000000',
    anmerkung: 'bitte geschnitten',
    ...extra,
  })

  async function bestellen(karte: NeueKarte, extra = {}) {
    return request(api.app)
      .post('/api/extern/kunde/bestellungen')
      .set(bearer(karte.sitzung.token))
      .send(order(extra))
  }

  it('höchstens 3 offene Bestellungen je Karte (409), danach wieder nach dem Erledigen (Review #274)', async () => {
    const karte = await neueKarte()
    const ids: number[] = []
    for (let i = 0; i < 3; i += 1) {
      const res = await bestellen(karte)
      expect(res.status).toBe(201)
      ids.push(res.body.data.id)
    }
    const vierte = await bestellen(karte)
    expect(vierte.status).toBe(409)
    expect(vierte.body.error).toBe('zu_viele_offen')
    expect(vierte.body.message).toContain('3 offene Bestellungen')
    // eine andere Karte bestellt weiter
    expect((await bestellen(await neueKarte())).status).toBe(201)
    await InboxEntry.update({ status: 'verworfen' }, { where: { id: ids[0] } })
    expect((await bestellen(karte)).status).toBe(201)
    await InboxEntry.update(
      { status: 'verworfen' },
      { where: { source: 'app', status: 'neu' } }
    )
  })

  it('Eingang voll: ab 30 offenen App-Bestellungen 429 und ein Hinweis für den Inhaber (Review #274)', async () => {
    const now = new Date()
    const offen = await InboxEntry.count({
      where: { source: 'app', status: 'neu' },
    })
    const fueller = []
    for (let i = offen; i < core.APP_ORDER_MAX_OPEN_TOTAL; i += 1) {
      fueller.push({
        source: 'app',
        messageId: `app:0:fuell${i}xxxx`,
        reference: `A-F${String(i).padStart(3, '0')}`,
        phone: '+4915100000000',
        rawText: 'Testbestellung',
        status: 'neu',
        receivedAt: now,
      })
    }
    await InboxEntry.bulkCreate(fueller as never)
    const karte = await neueKarte()
    const res = await bestellen(karte)
    expect(res.status).toBe(429)
    expect(res.body.error).toBe('eingang_voll')
    expect(res.body.message).toContain('rufen Sie uns an')
    // zweimal voll: ein Hinweis (je Stunde höchstens einer)
    expect((await bestellen(karte)).status).toBe(429)
    expect(
      await AuditLog.count({ where: { action: 'app_eingang_voll' } })
    ).toBe(1)
    const hinweise = await request(api.app)
      .get('/api/kundenkarten/hinweise')
      .set(tokens['inhaber'])
      .expect(200)
    expect(
      hinweise.body.data.some(
        (h: { art: string }) => h.art === 'app_eingang_voll'
      )
    ).toBe(true)
    await InboxEntry.update(
      { status: 'verworfen' },
      { where: { source: 'app', status: 'neu' } }
    )
    expect((await bestellen(karte)).status).toBe(201)
  })

  it('Bestell-Nr. A-XXXX ist eindeutig: bei einer Kollision neu gewürfelt (Review #274)', async () => {
    const vergeben = new Set(['A-AAAA', 'A-BBBB'])
    const folge = ['A-AAAA', 'A-BBBB', 'A-CCCC']
    const ref = await uniqueAppReference(
      async (r) => vergeben.has(r),
      () => folge.shift() as string
    )
    expect(ref).toBe('A-CCCC')
    await expect(
      uniqueAppReference(
        async () => true,
        () => 'A-AAAA'
      )
    ).rejects.toThrow()
  })

  it('→ Eingang (source app), idempotent; Übernehmen → in der App „bestätigt“', async () => {
    const karte = await neueKarte()
    const auth = bearer(karte.sitzung.token)
    const body = order()
    const created = await request(api.app)
      .post('/api/extern/kunde/bestellungen')
      .set(auth)
      .send(body)
    expect(created.status).toBe(201)
    expect(created.body.data.reference).toMatch(/^A-[A-Z2-9]{4}$/)
    const again = await request(api.app)
      .post('/api/extern/kunde/bestellungen')
      .set(auth)
      .send(body)
    expect(again.status).toBe(200)
    expect(again.body.data.id).toBe(created.body.data.id)
    const id = created.body.data.id

    const entry = await request(api.app)
      .get(`/api/eingang/${id}`)
      .set(tokens['verkauf'])
    expect(entry.body.data).toMatchObject({
      source: 'app',
      status: 'neu',
      app: { rueckfrage: null },
      phone: '+4915100000000',
    })
    // Kein WhatsApp-Senden für App-Bestellungen
    const send = await request(api.app)
      .post(`/api/eingang/${id}/senden`)
      .set(tokens['verkauf'])
      .send({ art: 'bestaetigung' })
    expect(send.status).toBeGreaterThanOrEqual(400)

    // Rückfrage → App zeigt sie
    await request(api.app)
      .post(`/api/eingang/${id}/app-rueckfrage`)
      .set(tokens['verkauf'])
      .send({ text: 'Statt Musterweck lieber Mustersemmel?' })
      .expect(200)
    let mine = await request(api.app)
      .get('/api/extern/kunde/bestellungen')
      .set(auth)
    expect(mine.body.data[0]).toMatchObject({
      status: 'rueckfrage',
      rueckfrage: 'Statt Musterweck lieber Mustersemmel?',
    })

    const saved = await request(api.app)
      .post('/api/preorders')
      .set(tokens['verkauf'])
      .send({
        channel: 'shop',
        customerName: 'Erika Beispielfrau',
        customerPhone: '+4915100000000',
        pickupDate: body.abholtag,
        pickupTime: '09:30',
        items: [{ productId: 'kornbrot-500g', quantity: 2 }],
        inboxId: id,
      })
    expect(saved.status).toBe(201)
    mine = await request(api.app)
      .get('/api/extern/kunde/bestellungen')
      .set(auth)
    expect(mine.body.data[0]).toMatchObject({
      status: 'bestaetigt',
      rueckfrage: null,
      bestaetigt: { abholtag: body.abholtag, abholzeit: '09:30' },
    })

    // Audit ohne Personendaten
    const rows = await AuditLog.findAll({
      where: { entity: 'eingang', entityId: String(id) },
    })
    expect(JSON.stringify(rows)).not.toMatch(/Beispielfrau|0000000/)
  })

  it('eine andere Karte sieht die Bestellung nicht', async () => {
    const a = await neueKarte()
    const b = await neueKarte()
    await request(api.app)
      .post('/api/extern/kunde/bestellungen')
      .set(bearer(a.sitzung.token))
      .send(order())
      .expect(201)
    const res = await request(api.app)
      .get('/api/extern/kunde/bestellungen')
      .set(bearer(b.sitzung.token))
    expect(res.body.data).toEqual([])
  })

  it('ungültig: unbekannter Artikel, Ruhetag, Vergangenheit, zu weit, ohne Telefon', async () => {
    const karte = await neueKarte()
    let monday = today()
    for (let i = 1; i < 8; i += 1) {
      const day = core.addDays(today(), i)
      if (new Date(`${day}T12:00:00Z`).getUTCDay() === 1) monday = day
    }
    for (const [extra, field] of [
      [
        { positionen: [{ produktId: 'gibt-es-nicht', menge: 1 }] },
        'positionen',
      ],
      [
        { positionen: [{ produktId: 'kornbrot-500g', menge: 99 }] },
        'positionen',
      ],
      [{ abholtag: monday }, 'abholtag'],
      [{ abholtag: core.addDays(today(), -1) }, 'abholtag'],
      [{ abholtag: core.addDays(today(), 30) }, 'abholtag'],
      [{ abholzeit: '03:00' }, 'abholzeit'],
      [{ telefon: '' }, 'telefon'],
      [{ bestellId: 'x' }, 'bestellId'],
    ] as const) {
      const res = await request(api.app)
        .post('/api/extern/kunde/bestellungen')
        .set(bearer(karte.sitzung.token))
        .send(order(extra))
      expect([res.status, res.body.field]).toEqual([400, field])
    }
    expect(await InboxEntry.count({ where: { externKundeId: [0] } })).toBe(0)
  })

  it('Anonymisierung löscht Rückfrage und Verbindung zur Karte', async () => {
    const karte = await neueKarte()
    const created = await request(api.app)
      .post('/api/extern/kunde/bestellungen')
      .set(bearer(karte.sitzung.token))
      .send(order())
    const id = created.body.data.id
    await request(api.app)
      .post(`/api/eingang/${id}/app-rueckfrage`)
      .set(tokens['verkauf'])
      .send({ text: 'Rückfrage' })
      .expect(200)
    await getSequelize().transaction((transaction) =>
      anonymizeInboxEntries(transaction, {
        now: new Date(Date.now() + 40 * 86_400_000),
      })
    )
    const row = await InboxEntry.findByPk(id)
    expect(row).toMatchObject({
      appRueckfrage: null,
      externKundeId: null,
      phone: null,
    })
  })
})
