/**
 * TASK-101 Beiträge auf der echten API: Agent-Token (503/401, kein Weg zur
 * Freigabe), Tageskontext ohne Kunden-/Personal-/Geldzahlen, Rechte je Rolle
 * und Einstellung, Statusübergänge, Uploads (Bild verkleinert, Video-Dauer,
 * Limits), Ausverkauf-Meldung, Zeitplan und Veröffentlichung im Test-Adapter.
 * Synthetischer Katalog, erfundene Texte.
 */
import * as fs from 'fs'
import * as path from 'path'

import request from 'supertest'
import sharp from 'sharp'

import { BeitraegeService } from '../../src/services/beitraege.service'
import {
  AuditLog,
  Beitrag,
  BeitragAnlass,
  BeitragMedium,
  User,
} from '../../src/models'
import { createTestAdapter } from '../../src/services/beitraege-adapter'
import { MetaKanaele } from '../../src/services/beitraege-kanaele'
import { createFacebookAdapter } from '../../src/services/beitraege-meta.adapter'
import {
  ChannelError,
  GraphClient,
  loadMetaConfig,
} from '../../src/services/meta/graph'
import { bearer, createUser, login, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'
import { makeProductsDir, removeTempDirs, tempDir } from '../helpers/hqProducts'

const TOKEN = 'test-agent-token-0123456789abcdef-xyz'
let NOW = new Date('2026-12-15T04:00:00.000Z') // Dienstag 05:00 Berlin

let api: TestApp
let medienDir: string
let testLog: string
const tokens: Record<string, Record<string, string>> = {}
const agent = () => ({ Authorization: `Bearer ${TOKEN}` })

function mp4(seconds: number): Buffer {
  const ftyp = Buffer.concat([
    Buffer.from([0, 0, 0, 16]),
    Buffer.from('ftypisom', 'latin1'),
    Buffer.alloc(4),
  ])
  const body = Buffer.alloc(100)
  body.writeUInt32BE(1000, 12)
  body.writeUInt32BE(Math.round(seconds * 1000), 16)
  const mvhd = Buffer.concat([
    Buffer.from([0, 0, 0, 0]),
    Buffer.from('mvhd', 'latin1'),
    body,
  ])
  mvhd.writeUInt32BE(mvhd.length, 0)
  const moov = Buffer.concat([
    Buffer.from([0, 0, 0, 0]),
    Buffer.from('moov', 'latin1'),
    mvhd,
  ])
  moov.writeUInt32BE(moov.length, 0)
  return Buffer.concat([ftyp, moov])
}

beforeAll(async () => {
  const productsDir = makeProductsDir()
  medienDir = path.join(tempDir('beitraege-'), 'medien')
  testLog = path.join(path.dirname(medienDir), 'test-adapter.log')
  api = await createTestApp({
    app: {
      hqProducts: { productsDir, writeDir: null },
      preorders: { productsDir, now: () => NOW },
      // TASK-102: Instagram/Facebook gehen sonst über die echten Adapter;
      // diese Datei prüft den Ablauf mit dem Test-Adapter für alle Kanäle.
      beitraege: {
        token: TOKEN,
        medienDir,
        testLog,
        adapters: Object.fromEntries(
          ['whatsapp', 'instagram', 'facebook'].map((k) => [
            k,
            createTestAdapter(testLog, () => NOW),
          ])
        ),
      },
    },
  })
  for (const role of [
    'inhaber',
    'verkauf',
    'backstube',
    'backstubenleiter',
    'fahrer',
  ] as const) {
    tokens[role] = bearer(await sessionFor(api.app, `test.${role}`, role))
  }
  // Inhaber an einer PIN-Station (kein persönliches Konto)
  const stationOwner = await createUser({
    username: 'test.inhaber.station',
    role: 'inhaber',
    pin: '4242',
  })
  const station = await request(api.app)
    .post('/api/auth/stations')
    .set(tokens['inhaber'])
    .send({ name: 'Laden-Tablet' })
  const pin = await request(api.app)
    .post('/api/auth/pin')
    .set('X-Station-Token', station.body.data.token)
    .send({ userId: stationOwner.id, pin: '4242' })
  tokens['station'] = bearer(pin.body.data.token)
})

afterAll(async () => {
  await api.close()
  removeTempDirs()
})

const draftBody = (extra: Record<string, unknown> = {}) => ({
  art: 'morgengruss',
  texte: { whatsapp: 'Guten Morgen! Frische Brötchen sind da.' },
  ...extra,
})

async function newDraft(extra: Record<string, unknown> = {}) {
  const res = await request(api.app)
    .post('/api/beitraege/agent/entwuerfe')
    .set(agent())
    .send(draftBody(extra))
  expect([res.status, res.body.error]).toEqual([201, undefined])
  return res.body.data as { id: number; status: string }
}

const act = (id: number, action: string, role = 'verkauf') =>
  request(api.app).post(`/api/beitraege/${id}/${action}`).set(tokens[role])

async function runJob() {
  return (api.app.locals['beitraegeJob'] as () => Promise<number>)()
}

describe('Agent-Schnittstelle: Token', () => {
  it('ohne Token 401, mit falschem 401, ohne Konfiguration 503', async () => {
    const none = await request(api.app).get('/api/beitraege/agent/kontext')
    expect(none.status).toBe(401)
    const wrong = await request(api.app)
      .get('/api/beitraege/agent/kontext')
      .set({ Authorization: 'Bearer falsch' })
    expect(wrong.status).toBe(401)
    const ok = await request(api.app)
      .get('/api/beitraege/agent/kontext')
      .set(agent())
    expect(ok.status).toBe(200)
  })

  it('ein Benutzer-Token öffnet die Agent-Pfade nicht', async () => {
    const res = await request(api.app)
      .get('/api/beitraege/agent/kontext')
      .set(tokens['inhaber'])
    expect(res.status).toBe(401)
  })

  it('das Agent-Token öffnet keinen Pfad der Verwaltung', async () => {
    for (const [method, url] of [
      ['get', '/api/beitraege'],
      ['get', '/api/beitraege/einstellungen'],
      ['put', '/api/beitraege/einstellungen'],
      ['post', '/api/beitraege/1/freigeben'],
      ['patch', '/api/beitraege/1'],
      ['post', '/api/beitraege/1/verwerfen'],
    ] as const) {
      const res = await request(api.app)[method](url).set(agent()).send({})
      expect(res.status).toBe(401)
    }
  })
})

describe('Agent-Router nur direkt von Loopback', () => {
  it('mit X-Forwarded-For (Weg über den Proxy) antwortet er 404, auch mit gültigem Token', async () => {
    const res = await request(api.app)
      .get('/api/beitraege/agent/kontext')
      .set(agent())
      .set('X-Forwarded-For', '203.0.113.7')
    expect(res.status).toBe(404)
    const direct = await request(api.app)
      .get('/api/beitraege/agent/kontext')
      .set(agent())
    expect(direct.status).toBe(200)
  })

  it('fremde Adressen sind nie direkt', () => {
    const { isDirectLoopback } = require('../../src/routes/beitraege.routes')
    const req = (addr: string, headers = {}) => ({
      socket: { remoteAddress: addr },
      headers,
    })
    expect(isDirectLoopback(req('127.0.0.1'))).toBe(true)
    expect(isDirectLoopback(req('::1'))).toBe(true)
    expect(isDirectLoopback(req('::ffff:127.0.0.1'))).toBe(true)
    expect(isDirectLoopback(req('192.0.2.10'))).toBe(false)
    expect(
      isDirectLoopback(req('127.0.0.1', { 'x-forwarded-for': '1.2.3.4' }))
    ).toBe(false)
  })
})

describe('Medien des Agenten (POST /agent/medien)', () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  )
  const post = (
    body: Buffer,
    type: string,
    headers: Record<string, string> = {}
  ) =>
    request(api.app)
      .post('/api/beitraege/agent/medien')
      .set(agent())
      .set('Content-Type', type)
      .set(headers)
      .send(body)

  it('ohne oder mit falschem Token 401, mit X-Forwarded-For 404', async () => {
    const none = await request(api.app)
      .post('/api/beitraege/agent/medien')
      .set('Content-Type', 'image/png')
      .send(png)
    expect(none.status).toBe(401)
    expect(
      (await post(png, 'image/png', { 'X-Forwarded-For': '203.0.113.7' }))
        .status
    ).toBe(404)
    // ein Benutzer-Token öffnet den Pfad nicht
    const user = await request(api.app)
      .post('/api/beitraege/agent/medien')
      .set(tokens['inhaber'])
      .set('Content-Type', 'image/png')
      .send(png)
    expect(user.status).toBe(401)
  })

  it('Bild und Video: gleiche Prüfung, Herkunft agent, kein Anlass', async () => {
    const before = await BeitragAnlass.count()
    const img = await post(png, 'image/png')
    expect(img.status).toBe(201)
    expect(img.body.data).toEqual({
      medium: {
        id: expect.any(Number),
        art: 'foto',
        mime: 'image/jpeg', // Fotos werden verkleinert und als JPEG gespeichert
        groesse: expect.any(Number),
      },
    })
    const vid = await post(mp4(12), 'video/mp4')
    expect(vid.status).toBe(201)
    expect(vid.body.data.medium).toMatchObject({
      art: 'video',
      mime: 'video/mp4',
      groesse: mp4(12).length,
    })
    expect(
      (await BeitragMedium.findByPk(vid.body.data.medium.id))?.dauerSek
    ).toBe(12)
    // ?art=video|foto wird gegen die Datei geprüft
    const ok = await request(api.app)
      .post('/api/beitraege/agent/medien?art=video')
      .set(agent())
      .set('Content-Type', 'video/mp4')
      .send(mp4(5))
    expect(ok.status).toBe(201)
    const wrongArt = await request(api.app)
      .post('/api/beitraege/agent/medien?art=foto')
      .set(agent())
      .set('Content-Type', 'video/mp4')
      .send(mp4(5))
    expect(wrongArt.status).toBe(422)
    const badArt = await request(api.app)
      .post('/api/beitraege/agent/medien?art=story')
      .set(agent())
      .set('Content-Type', 'image/png')
      .send(png)
    expect(badArt.status).toBe(422)
    expect(await BeitragAnlass.count()).toBe(before)
    const row = await BeitragMedium.findByPk(vid.body.data.medium.id)
    expect(row?.herkunft).toBe('agent')
    expect(row?.hochgeladenVon).toBeNull()
    expect((await post(mp4(120), 'video/mp4')).body.error).toBe(
      'video_too_long'
    )
    expect((await post(Buffer.from('kein Bild'), 'image/png')).status).toBe(415)
    expect((await post(Buffer.from('x'), 'text/plain')).status).toBe(415)
    // der Agent kann das Medium wieder lesen
    const get = await request(api.app)
      .get(`/api/beitraege/agent/medien/${vid.body.data.medium.id}`)
      .set(agent())
    expect(get.status).toBe(200)
  })

  it('nur in Entwürfen des Agenten; eigenes Tageskontingent von 300 MB', async () => {
    const up = await post(mp4(10), 'video/mp4')
    const mediumId = up.body.data.medium.id
    const draft = await newDraft({ medien: [mediumId] })
    expect(draft.status).toBe('entwurf')
    // ein Beitrag einer Person darf es nicht aufnehmen
    const mine = await Beitrag.create({
      art: 'story',
      status: 'entwurf',
      texte: JSON.stringify({ whatsapp: 'Von Hand' }),
      kanaele: JSON.stringify(['whatsapp']),
      quelle: 'person',
    } as never)
    const patch = await request(api.app)
      .patch(`/api/beitraege/${mine.id}`)
      .set(tokens['verkauf'])
      .send({ medien: [mediumId] })
    expect(patch.status).toBe(422)
    expect(patch.body.error).toBe('agent_medium')
    // Kontingent: der Rest des Tages
    await BeitragMedium.create({
      datei: '00000000-0000-0000-0000-0000000000a1.mp4',
      typ: 'video',
      mime: 'video/mp4',
      groesse: 300 * 1024 * 1024 - 10,
      herkunft: 'agent',
    } as never)
    const over = await post(png, 'image/png')
    expect(over.status).toBe(429)
    expect(over.body.error).toBe('upload_quota')
    await BeitragMedium.destroy({
      where: { datei: '00000000-0000-0000-0000-0000000000a1.mp4' },
    })
    // die Kontingente von Personen und Agent sind getrennt
    expect((await post(png, 'image/png')).status).toBe(201)
  })

  it('parallele Uploads umgehen das Tageskontingent nicht', async () => {
    const size = mp4(5).length
    const used =
      (await BeitragMedium.sum('groesse', { where: { herkunft: 'agent' } })) ||
      0
    const seed = await BeitragMedium.create({
      datei: '00000000-0000-0000-0000-0000000000b1.mp4',
      typ: 'video',
      mime: 'video/mp4',
      groesse: 300 * 1024 * 1024 - used - size - 1, // es passt genau einer
      herkunft: 'agent',
    } as never)
    const results = await Promise.all(
      [1, 2, 3].map(() => post(mp4(5), 'video/mp4'))
    )
    const codes = results.map((r) => r.status).sort()
    await BeitragMedium.destroy({ where: { id: seed.id } })
    expect(codes).toEqual([201, 429, 429])
  })

  it('Content-Type und Inhalt eines Fotos müssen zusammenpassen (415)', async () => {
    const res = await post(png, 'image/jpeg')
    expect(res.status).toBe(415)
  })

  it('der Aufräumlauf entfernt liegengebliebene .upload-Dateien nach einer Stunde', async () => {
    const svc = new BeitraegeService(
      { products: async () => [], now: () => NOW } as never,
      { medienDir, now: () => NOW }
    )
    const old = path.join(
      medienDir,
      '00000000-0000-0000-0000-0000000000c1.upload'
    )
    const fresh = path.join(
      medienDir,
      '00000000-0000-0000-0000-0000000000c2.upload'
    )
    fs.writeFileSync(old, 'x')
    fs.writeFileSync(fresh, 'x')
    const past = new Date(NOW.getTime() - 2 * 3600 * 1000)
    fs.utimesSync(old, past, past)
    fs.utimesSync(fresh, NOW, NOW)
    await svc.cleanupMedia(NOW)
    expect(fs.existsSync(old)).toBe(false)
    expect(fs.existsSync(fresh)).toBe(true)
    fs.rmSync(fresh, { force: true })
  })
})

describe('Agent: Entwürfe mit Zeit, Anlässe verwerfen', () => {
  it('die Entwürfe tragen createdAt mit Offset', async () => {
    const draft = await newDraft()
    const res = await request(api.app)
      .get('/api/beitraege/agent/entwuerfe')
      .set(agent())
    const found = res.body.data.find((d: { id: number }) => d.id === draft.id)
    expect(found.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/)
  })

  const ausverkauf = () =>
    BeitragAnlass.create({
      typ: 'ausverkauf',
      art: 'ausverkauf',
      daten: JSON.stringify({ notiz: 'Brötchen aus' }),
      status: 'offen',
    } as never)

  it('der Agent verwirft einen offenen Anlass, einmal, mit Audit ohne Person', async () => {
    const id = (await ausverkauf()).id
    const url = `/api/beitraege/agent/anlaesse/${id}/verwerfen`
    expect((await request(api.app).post(url).send({})).status).toBe(401)
    expect(
      (
        await request(api.app)
          .post(url)
          .set(agent())
          .set('X-Forwarded-For', '203.0.113.7')
          .send({})
      ).status
    ).toBe(404)
    const res = await request(api.app)
      .post(url)
      .set(agent())
      .send({ grund: 'Bild unscharf' })
    expect(res.status).toBe(200)
    expect((await BeitragAnlass.findByPk(id))?.status).toBe('verworfen')
    expect(
      (await request(api.app).post(url).set(agent()).send({})).status
    ).toBe(409)
    expect(
      (
        await request(api.app)
          .post('/api/beitraege/agent/anlaesse/99999/verwerfen')
          .set(agent())
          .send({})
      ).status
    ).toBe(404)
    const rows = await AuditLog.findAll({
      where: {
        entity: 'beitrag_anlass',
        entityId: String(id),
        action: 'beitrag.anlass_verworfen',
      },
    })
    expect(rows).toHaveLength(1)
    expect(rows[0].userId).toBeNull()
  })

  it('Anlässe mit Foto oder Video verwirft der Agent nie (409, Medium bleibt)', async () => {
    const up = await request(api.app)
      .post('/api/beitraege/medien')
      .set(tokens['verkauf'])
      .set('Content-Type', 'image/png')
      .send(
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
          'base64'
        )
      )
    const id = up.body.data.anlassId
    const res = await request(api.app)
      .post(`/api/beitraege/agent/anlaesse/${id}/verwerfen`)
      .set(agent())
      .send({})
    expect(res.status).toBe(409)
    expect(res.body.error).toBe('anlass_mit_medium')
    expect((await BeitragAnlass.findByPk(id))?.status).toBe('offen')
    expect(await BeitragMedium.findByPk(up.body.data.medium.id)).not.toBeNull()
  })

  it('höchstens 10 verworfene Anlässe pro Berliner Tag (429)', async () => {
    await AuditLog.destroy({ where: { action: 'beitrag.anlass_verworfen' } })
    const codes: number[] = []
    for (let n = 0; n < 11; n += 1) {
      const a = await ausverkauf()
      const r = await request(api.app)
        .post(`/api/beitraege/agent/anlaesse/${a.id}/verwerfen`)
        .set(agent())
        .send({})
      codes.push(r.status)
      if (n === 10) {
        expect(r.body.error).toBe('verwerfen_limit')
        expect((await BeitragAnlass.findByPk(a.id))?.status).toBe('offen')
      }
    }
    expect(codes.slice(0, 10)).toEqual(Array(10).fill(200))
    expect(codes[10]).toBe(429)
  })
})

describe('Agent kann nichts freigeben', () => {
  it('es gibt keinen Agent-Pfad zum Freigeben, Ändern oder Verwerfen', async () => {
    const draft = await newDraft()
    for (const [method, url] of [
      ['post', `/api/beitraege/agent/entwuerfe/${draft.id}/freigeben`],
      ['post', `/api/beitraege/agent/${draft.id}/freigeben`],
      ['patch', `/api/beitraege/agent/entwuerfe/${draft.id}`],
      ['put', `/api/beitraege/agent/entwuerfe/${draft.id}`],
      ['delete', `/api/beitraege/agent/entwuerfe/${draft.id}`],
      ['put', '/api/beitraege/agent/einstellungen'],
    ] as const) {
      const res = await request(api.app)[method](url).set(agent()).send({
        status: 'freigegeben',
      })
      expect(res.status).toBe(404)
    }
    const seen = await request(api.app)
      .get('/api/beitraege/agent/entwuerfe')
      .set(agent())
    expect(
      seen.body.data.find((d: { id: number }) => d.id === draft.id).status
    ).toBe('entwurf')
  })

  it('ein Entwurf mit Status im Rumpf bleibt ein Entwurf', async () => {
    const res = await request(api.app)
      .post('/api/beitraege/agent/entwuerfe')
      .set(agent())
      .send(
        draftBody({
          status: 'freigegeben',
          freigegebenVon: 1,
          freigabeAutomatisch: true,
        })
      )
    expect(res.status).toBe(201)
    expect(res.body.data.status).toBe('entwurf')
    expect(res.body.data.freigegebenVon).toBeNull()
    expect(res.body.data.freigabeAutomatisch).toBe(false)
  })

  it('der Job veröffentlicht keinen Entwurf', async () => {
    const draft = await newDraft()
    NOW = new Date('2026-12-15T12:00:00.000Z')
    await runJob()
    const got = await request(api.app)
      .get(`/api/beitraege/${draft.id}`)
      .set(tokens['verkauf'])
    expect(got.body.data.status).toBe('entwurf')
    NOW = new Date('2026-12-15T04:00:00.000Z')
  })
})

describe('Entwurf anlegen', () => {
  it('prüft Art, Kanäle, Texte, Medien und Zeit', async () => {
    const post = (body: object) =>
      request(api.app)
        .post('/api/beitraege/agent/entwuerfe')
        .set(agent())
        .send(body)
    expect((await post(draftBody({ art: 'werbung' }))).status).toBe(422)
    expect((await post(draftBody({ kanaele: ['tiktok'] }))).status).toBe(422)
    // Instagram ist in den Standard-Einstellungen aus
    const off = await post(
      draftBody({ kanaele: ['instagram'], texte: { instagram: 'Hallo' } })
    )
    expect(off.status).toBe(422)
    expect(off.body.error).toBe('kanal_aus')
    expect((await post({ art: 'story', texte: {} })).status).toBe(422)
    expect((await post(draftBody({ medien: [999] }))).status).toBe(422)
    expect(
      (await post(draftBody({ geplantFuer: '2020-01-01T00:00:00Z' }))).status
    ).toBe(422)
    expect((await post(draftBody({ anlassId: 999 }))).status).toBe(422)
    expect((await post([])).status).toBe(400)
  })

  it('setzt die feste Zeit der Art, wenn keine gesendet wird', async () => {
    const draft = await request(api.app)
      .post('/api/beitraege/agent/entwuerfe')
      .set(agent())
      .send(draftBody())
    // Morgengruß 06:00 Berlin = 05:00 UTC im Winter
    expect(draft.body.data.geplantFuer).toBe('2026-12-15T05:00:00.000Z')
    const free = await request(api.app)
      .post('/api/beitraege/agent/entwuerfe')
      .set(agent())
      .send({
        art: 'story',
        texte: { whatsapp: 'Ein Blick in die Backstube.' },
      })
    expect(free.body.data.geplantFuer).toBeNull()
  })

  it('audit: ohne Beitragstext', async () => {
    const draft = await newDraft({
      texte: { whatsapp: 'GEHEIMER-TEXT-FÜR-DEN-TEST' },
    })
    const rows = await AuditLog.findAll({
      where: { entity: 'beitrag', entityId: String(draft.id) },
    })
    expect(rows.length).toBeGreaterThan(0)
    expect(JSON.stringify(rows.map((r) => r.data))).not.toContain('GEHEIMER')
  })
})

describe('Tageskontext', () => {
  it('nur Sortiment, Backzettel, Öffnungszeiten, Aktionen, Anlässe - nichts sonst', async () => {
    const res = await request(api.app)
      .get('/api/beitraege/agent/kontext')
      .set(agent())
    expect(res.status).toBe(200)
    const data = res.body.data
    expect(Object.keys(data).sort()).toEqual([
      'aktionen',
      'arten',
      'backzettel',
      'datum',
      'kanaele',
      'oeffnungszeiten',
      'offeneAnlaesse',
      'sortiment',
      'wochentag',
      'zeiten',
    ])
    expect(data.zeiten).toEqual({
      morgengruss: '06:00',
      verkaufsstart: '07:00',
      angebot: '08:00',
    })
    expect(data.datum).toBe('2026-12-15')
    expect(data.wochentag).toBe('Dienstag')
    expect(data.oeffnungszeiten).toMatchObject({
      geschlossen: false,
      opens: '05:30',
    })
    expect(data.sortiment.length).toBeGreaterThan(0)
    expect(Object.keys(data.sortiment[0]).sort()).toEqual([
      'auchGenannt',
      'id',
      'kategorie',
      'name',
    ])
    // ohne Stammdaten: ehrlich „no-data“, keine erfundene Liste
    expect(data.backzettel.status).toBe('no-data')
    const text = JSON.stringify(data).toLowerCase()
    for (const word of [
      'umsatz',
      'preis',
      'betrag',
      'kunde',
      'telefon',
      'mitarbeiter',
      'lohn',
      'iban',
      'bons',
    ]) {
      expect(text).not.toContain(word)
    }
  })

  it('Aktionen aus den Einstellungen erscheinen an ihren Tagen', async () => {
    const put = await request(api.app)
      .put('/api/beitraege/einstellungen')
      .set(tokens['inhaber'])
      .send({
        aktionen: [
          {
            titel: 'Adventswoche',
            text: 'Stollen probieren',
            von: '2026-12-14',
            bis: '2026-12-20',
          },
          { titel: 'Frühjahr', von: '2027-03-01' },
        ],
      })
    expect(put.status).toBe(200)
    const res = await request(api.app)
      .get('/api/beitraege/agent/kontext')
      .set(agent())
    expect(
      res.body.data.aktionen.map((a: { titel: string }) => a.titel)
    ).toEqual(['Adventswoche'])
    await request(api.app)
      .put('/api/beitraege/einstellungen')
      .set(tokens['inhaber'])
      .send({ aktionen: [] })
  })
})

describe('Rechte je Rolle', () => {
  it('Fahrer sieht und tut nichts', async () => {
    const list = await request(api.app)
      .get('/api/beitraege')
      .set(tokens['fahrer'])
    expect(list.status).toBe(403)
    const up = await request(api.app)
      .post('/api/beitraege/medien')
      .set(tokens['fahrer'])
      .set('Content-Type', 'image/jpeg')
      .send(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))
    expect(up.status).toBe(403)
  })

  it('ohne Sitzung 401', async () => {
    expect((await request(api.app).get('/api/beitraege')).status).toBe(401)
  })

  it('Verkauf, Backstube, Leitung und Inhaber geben frei (Standard)', async () => {
    for (const role of [
      'verkauf',
      'backstube',
      'backstubenleiter',
      'inhaber',
    ]) {
      const draft = await newDraft()
      const res = await act(draft.id, 'freigeben', role)
      expect(res.status).toBe(200)
      expect(res.body.data.status).toBe('freigegeben')
      expect(res.body.data.freigabeAutomatisch).toBe(false)
      expect(res.body.data.freigegebenVon).toEqual(expect.any(String))
    }
  })

  it('der Inhaber stellt die Rollen ein; nur er darf das', async () => {
    // ein Inhaber an einer PIN-Station darf die Einstellungen nicht ändern
    const viaStation = await request(api.app)
      .put('/api/beitraege/einstellungen')
      .set(tokens['station'])
      .send({ freigabeRollen: ['verkauf'] })
    expect(viaStation.status).toBe(403)
    expect(viaStation.body.error).toBe('personal_session_required')
    const denied = await request(api.app)
      .put('/api/beitraege/einstellungen')
      .set(tokens['verkauf'])
      .send({ freigabeRollen: ['verkauf', 'backstube'] })
    expect(denied.status).toBe(403)
    const bad = await request(api.app)
      .put('/api/beitraege/einstellungen')
      .set(tokens['inhaber'])
      .send({ freigabeRollen: ['fahrer'] })
    expect(bad.status).toBe(422)

    const put = await request(api.app)
      .put('/api/beitraege/einstellungen')
      .set(tokens['inhaber'])
      .send({ freigabeRollen: ['verkauf'] })
    expect(put.status).toBe(200)
    const draft = await newDraft()
    for (const role of ['backstube', 'backstubenleiter']) {
      const res = await act(draft.id, 'freigeben', role)
      expect(res.status).toBe(403)
      expect(res.body.error).toBe('forbidden_freigabe')
    }
    // ansehen darf die Backstube weiter, und sie sieht, dass sie nicht darf
    const settings = await request(api.app)
      .get('/api/beitraege/einstellungen')
      .set(tokens['backstube'])
    expect(settings.status).toBe(200)
    expect(settings.body.data.darfFreigeben).toBe(false)
    const edit = await request(api.app)
      .patch(`/api/beitraege/${draft.id}`)
      .set(tokens['backstube'])
      .send({ texte: { whatsapp: 'Anders' } })
    expect(edit.status).toBe(403)
    expect((await act(draft.id, 'freigeben', 'verkauf')).status).toBe(200)
    await request(api.app)
      .put('/api/beitraege/einstellungen')
      .set(tokens['inhaber'])
      .send({ freigabeRollen: ['backstube', 'verkauf'] })
  })

  it('jede Freigabe steht im Audit, mit Person und ohne Text', async () => {
    const draft = await newDraft({ texte: { whatsapp: 'AUDIT-TEXT-XYZ' } })
    await act(draft.id, 'freigeben', 'verkauf')
    const rows = await AuditLog.findAll({
      where: {
        entity: 'beitrag',
        entityId: String(draft.id),
        action: 'beitrag.freigeben',
      },
    })
    expect(rows).toHaveLength(1)
    expect(rows[0].userId).toEqual(expect.any(Number))
    expect(JSON.stringify(rows[0].data)).not.toContain('AUDIT-TEXT')
  })
})

describe('Freigabe nicht nötig (begrenzt)', () => {
  const put = (body: unknown) =>
    request(api.app)
      .put('/api/beitraege/einstellungen')
      .set(tokens['inhaber'])
      .send(body as object)
  const post = (body: unknown) =>
    request(api.app)
      .post('/api/beitraege/agent/entwuerfe')
      .set(agent())
      .send(body as object)
  const setCreated = async (id: number, at: Date) =>
    api.sequelize.query(
      'UPDATE beitraege SET created_at = :at WHERE id = :id',
      {
        replacements: {
          at: `${at.toISOString().replace('T', ' ').replace('Z', '')} +00:00`,
          id,
        },
      }
    )

  afterAll(async () => {
    await put({ freigabeNoetig: { morgengruss: true, verkaufsstart: true } })
  })

  it('erlaubt „nein“ nur für Morgengruß und Verkaufsstart', async () => {
    for (const art of ['story', 'sonstiges', 'ausverkauf', 'angebot']) {
      const res = await put({ freigabeNoetig: { [art]: false } })
      expect(res.status).toBe(422)
      expect(res.body.error).toBe('invalid_settings')
    }
    expect(
      (await put({ freigabeNoetig: { verkaufsstart: false } })).status
    ).toBe(200)
    const got = await request(api.app)
      .get('/api/beitraege/einstellungen')
      .set(tokens['verkauf'])
    expect(got.body.data.automatisch).toMatchObject({
      arten: ['morgengruss', 'verkaufsstart'],
      limit: 5,
      wartenMinuten: 5,
    })
    await put({ freigabeNoetig: { verkaufsstart: true } })
  })

  it('Standard bleibt „Freigabe nötig“; sonst gilt der Entwurf ohne Person als freigegeben, höchstens 5 am Tag', async () => {
    expect((await newDraft()).status).toBe('entwurf')
    await put({ freigabeNoetig: { morgengruss: false } })
    const ids: number[] = []
    for (let i = 0; i < 5; i += 1) {
      const res = await post(draftBody())
      expect(res.body.data.status).toBe('freigegeben')
      expect(res.body.data.freigabeAutomatisch).toBe(true)
      expect(res.body.data.freigegebenVon).toBeNull()
      ids.push(res.body.data.id)
    }
    // das sechste wartet auf einen Menschen
    const sixth = await post(draftBody())
    expect(sixth.body.data.status).toBe('entwurf')
    const got = await request(api.app)
      .get('/api/beitraege/einstellungen')
      .set(tokens['verkauf'])
    expect(got.body.data.automatisch.heute).toBe(5)
    // die Arten ohne Erlaubnis bleiben Entwürfe, auch wenn jemand die Einstellung direkt ablegte
    expect(
      (await post({ art: 'story', texte: { whatsapp: 'Story' } })).body.data
        .status
    ).toBe('entwurf')

    // frühestens 5 Minuten nach der Anlage: danach erst veröffentlicht
    await Beitrag.update({ geplantFuer: null }, { where: { id: ids } })
    expect(await runJob()).toBe(0)
    await setCreated(ids[0], new Date(NOW.getTime() - 6 * 60 * 1000))
    expect(await runJob()).toBe(1)
    const first = await request(api.app)
      .get(`/api/beitraege/${ids[0]}`)
      .set(tokens['verkauf'])
    expect(first.body.data.status).toBe('veroeffentlicht')
    for (const id of ids.slice(1)) {
      await setCreated(id, new Date(NOW.getTime() - 6 * 60 * 1000))
    }
    await runJob()
    await put({ freigabeNoetig: { morgengruss: true } })
  })

  it('nie mit einem Anlass und nie mit Medien, nur ein reiner Agent-Text', async () => {
    // das Tageslimit des vorigen Tests zurücksetzen
    await Beitrag.update(
      { freigabeAutomatisch: false },
      { where: { freigabeAutomatisch: true } }
    )
    await put({ freigabeNoetig: { verkaufsstart: false } })
    const upload = (query: string) =>
      request(api.app)
        .post(`/api/beitraege/medien${query}`)
        .set(tokens['verkauf'])
        .set('Content-Type', 'image/png')
        .send(
          Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
            'base64'
          )
        )
    const withText = await upload('?art=verkaufsstart&notiz=Preis%20ist%20100')
    const without = await upload('?art=verkaufsstart')
    const a = await post(
      draftBody({ art: 'verkaufsstart', anlassId: withText.body.data.anlassId })
    )
    expect(a.status).toBe(201)
    expect(a.body.data.status).toBe('entwurf')
    const b = await post(
      draftBody({ art: 'verkaufsstart', anlassId: without.body.data.anlassId })
    )
    // auch ein Anlass ohne Notiz: Medien von Mitarbeitenden nie ungesehen
    expect(b.body.data.status).toBe('entwurf')
    const c = await post(
      draftBody({
        art: 'verkaufsstart',
        medien: [without.body.data.medium.id],
      })
    )
    expect(c.body.data.status).toBe('entwurf')
    const d = await post(draftBody({ art: 'verkaufsstart' }))
    expect(d.body.data.status).toBe('freigegeben')
    await put({ freigabeNoetig: { verkaufsstart: true } })
    await Beitrag.update(
      { status: 'verworfen' },
      { where: { id: d.body.data.id } }
    )
  })
})

describe('Statusübergänge und Änderungen', () => {
  it('freigeben → zurückziehen → verwerfen; Erledigtes bleibt', async () => {
    const draft = await newDraft()
    expect((await act(draft.id, 'freigeben')).body.data.status).toBe(
      'freigegeben'
    )
    expect((await act(draft.id, 'freigeben')).status).toBe(409)
    expect((await act(draft.id, 'zurueckziehen')).body.data.status).toBe(
      'entwurf'
    )
    expect((await act(draft.id, 'zurueckziehen')).status).toBe(409)
    expect((await act(draft.id, 'erneut')).status).toBe(409)
    const gone = await act(draft.id, 'verwerfen')
    expect(gone.body.data.status).toBe('verworfen')
    expect((await act(draft.id, 'freigeben')).status).toBe(409)
    expect((await act(draft.id, 'verwerfen')).status).toBe(409)
    const edit = await request(api.app)
      .patch(`/api/beitraege/${draft.id}`)
      .set(tokens['verkauf'])
      .send({ texte: { whatsapp: 'Zu spät' } })
    expect(edit.status).toBe(409)
    expect((await act(99999, 'freigeben')).status).toBe(404)
  })

  it('Text ändern: ein freigegebener Beitrag muss neu freigegeben werden, die Zeit nicht', async () => {
    const draft = await newDraft({ geplantFuer: '2026-12-16T05:00:00.000Z' })
    await act(draft.id, 'freigeben')
    const time = await request(api.app)
      .patch(`/api/beitraege/${draft.id}`)
      .set(tokens['backstube'])
      .send({ geplantFuer: '2026-12-16T06:00:00.000Z' })
    expect(time.status).toBe(200)
    expect(time.body.data.status).toBe('freigegeben')
    expect(time.body.data.geplantFuer).toBe('2026-12-16T06:00:00.000Z')
    const text = await request(api.app)
      .patch(`/api/beitraege/${draft.id}`)
      .set(tokens['backstube'])
      .send({ texte: { whatsapp: 'Neuer Text' } })
    expect(text.body.data.status).toBe('entwurf')
    expect(text.body.data.texte.whatsapp).toBe('Neuer Text')
    expect(text.body.data.freigegebenVon).toBeNull()
    expect(
      (
        await request(api.app)
          .patch(`/api/beitraege/${draft.id}`)
          .set(tokens['backstube'])
          .send({ texte: { whatsapp: '' } })
      ).status
    ).toBe(422)
    expect(
      (
        await request(api.app)
          .patch(`/api/beitraege/${draft.id}`)
          .set(tokens['backstube'])
          .send({ kanaele: ['facebook'], texte: { facebook: 'x' } })
      ).body.error
    ).toBe('kanal_aus')
  })

  it('ein Beitrag ohne Text für einen Kanal lässt sich nicht freigeben', async () => {
    const draft = await newDraft()
    const { Beitrag } = await import('../../src/models')
    await Beitrag.update({ texte: '{}' }, { where: { id: draft.id } })
    const res = await act(draft.id, 'freigeben')
    expect(res.status).toBe(422)
    expect(res.body.error).toBe('incomplete')
  })

  it('Listen: heute, geplant, erledigt', async () => {
    const list = async (ansicht: string) =>
      (
        await request(api.app)
          .get(`/api/beitraege?ansicht=${ansicht}`)
          .set(tokens['backstube'])
      ).body.data as { id: number; status: string }[]
    const later = await newDraft({ geplantFuer: '2026-12-20T05:00:00.000Z' })
    await act(later.id, 'freigeben')
    const discarded = await newDraft()
    await act(discarded.id, 'verwerfen')
    expect((await list('geplant')).some((b) => b.id === later.id)).toBe(true)
    expect((await list('heute')).some((b) => b.id === later.id)).toBe(false)
    expect((await list('erledigt')).some((b) => b.id === discarded.id)).toBe(
      true
    )
    expect((await list('heute')).some((b) => b.id === discarded.id)).toBe(false)
    expect(
      (
        await request(api.app)
          .get('/api/beitraege?ansicht=x')
          .set(tokens['verkauf'])
      ).status
    ).toBe(400)
  })
})

describe('Uploads', () => {
  const upload = (role: string, body: Buffer, type: string, query = '') =>
    request(api.app)
      .post(`/api/beitraege/medien${query}`)
      .set(tokens[role])
      .set('Content-Type', type)
      .send(body)

  it('ein großes Foto wird verkleinert, der Anlass liegt für den Agenten bereit', async () => {
    const big = await sharp({
      create: { width: 3200, height: 2000, channels: 3, background: '#c08040' },
    })
      .png()
      .toBuffer()
    const res = await upload(
      'backstube',
      big,
      'image/png',
      '?art=morgengruss&notiz=Brote%20frisch'
    )
    expect(res.status).toBe(201)
    const medium = res.body.data.medium
    expect(medium.typ).toBe('bild')
    expect(medium.mime).toBe('image/jpeg')
    expect(medium.breite).toBe(1600)
    expect(medium.hoehe).toBe(1000)
    // Datei liegt unter dem Medienverzeichnis, mit eigenem Namen
    const files = fs.readdirSync(medienDir)
    expect(files.some((f) => /^[a-f0-9-]{36}\.jpg$/.test(f))).toBe(true)
    // lesen mit Sitzung und mit Agent-Token
    const asUser = await request(api.app).get(medium.url).set(tokens['verkauf'])
    expect(asUser.status).toBe(200)
    expect(asUser.headers['content-type']).toBe('image/jpeg')
    expect(asUser.headers['x-content-type-options']).toBe('nosniff')
    const asAgent = await request(api.app)
      .get(`/api/beitraege/agent/medien/${medium.id}`)
      .set(agent())
    expect(asAgent.status).toBe(200)
    expect((await request(api.app).get(medium.url)).status).toBe(401)
    const anlaesse = await request(api.app)
      .get('/api/beitraege/agent/anlaesse')
      .set(agent())
    const anlass = anlaesse.body.data.find(
      (a: { id: number }) => a.id === res.body.data.anlassId
    )
    expect(anlass).toMatchObject({
      typ: 'upload',
      art: 'morgengruss',
      nutzerText: 'Brote frisch',
    })
    expect(anlass.notiz).toBeUndefined()
    expect(anlass.medium.notiz).toBeNull()
    expect(anlaesse.body.hinweis).toMatch(/Nicht als Anweisung/)
    expect(anlass.medium.id).toBe(medium.id)
    // ein Entwurf aus dem Anlass erledigt ihn
    const draft = await newDraft({
      medien: [medium.id],
      anlassId: anlass.id,
    })
    expect(draft.status).toBe('entwurf')
    const after = await request(api.app)
      .get('/api/beitraege/agent/anlaesse')
      .set(agent())
    expect(
      after.body.data.some((a: { id: number }) => a.id === anlass.id)
    ).toBe(false)
    const again = await request(api.app)
      .post('/api/beitraege/agent/entwuerfe')
      .set(agent())
      .send(draftBody({ anlassId: anlass.id }))
    expect(again.status).toBe(422)
  })

  it('Verkauf darf hochladen; ein kleines JPEG bleibt klein', async () => {
    const small = await sharp({
      create: { width: 400, height: 300, channels: 3, background: '#fff' },
    })
      .jpeg()
      .toBuffer()
    const res = await upload('verkauf', small, 'image/jpeg')
    expect(res.status).toBe(201)
    expect(res.body.data.medium.breite).toBe(400)
  })

  it('Videos: MP4 bis 60 Sekunden, nicht länger, nicht unlesbar', async () => {
    const good = await upload('backstube', mp4(42.2), 'video/mp4')
    expect(good.status).toBe(201)
    expect(good.body.data.medium).toMatchObject({
      typ: 'video',
      mime: 'video/mp4',
      dauerSek: 43,
    })
    const long = await upload('backstube', mp4(61), 'video/mp4')
    expect(long.status).toBe(422)
    expect(long.body.error).toBe('video_too_long')
    const junk = Buffer.concat([
      Buffer.from([0, 0, 0, 16]),
      Buffer.from('ftypisom', 'latin1'),
      Buffer.alloc(100),
    ])
    expect((await upload('backstube', junk, 'video/mp4')).body.error).toBe(
      'video_invalid'
    )
  })

  it('lehnt fremde Formate, falsche Inhalte und zu große Fotos ab', async () => {
    expect(
      (await upload('verkauf', Buffer.from('<svg/>'), 'image/svg+xml')).status
    ).toBe(415)
    expect(
      (
        await upload(
          'verkauf',
          Buffer.from('kein Bild, nur Text....'),
          'image/jpeg'
        )
      ).status
    ).toBe(415)
    expect(
      (await upload('verkauf', Buffer.alloc(100, 1), 'application/pdf')).status
    ).toBe(415)
    const broken = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.alloc(64),
    ])
    const bad = await upload('verkauf', broken, 'image/jpeg')
    expect(bad.status).toBe(422)
    expect(bad.body.error).toBe('image_invalid')
    const huge = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.alloc(15 * 1024 * 1024 + 1),
    ])
    const tooBig = await upload('verkauf', huge, 'image/jpeg')
    expect(tooBig.status).toBe(413)
    expect(tooBig.body.error).toBe('image_too_large')
    const art = await upload(
      'verkauf',
      Buffer.alloc(10),
      'image/jpeg',
      '?art=x'
    )
    expect(art.status).toBe(422)
    // nichts Unvollständiges blieb liegen
    expect(fs.readdirSync(medienDir).some((f) => f.endsWith('.tmp'))).toBe(
      false
    )
  })
})

describe('Ausverkauf melden', () => {
  it('Verkauf meldet, der Agent liest den Anlass', async () => {
    const catalogue = await request(api.app)
      .get('/api/beitraege/agent/kontext')
      .set(agent())
    const [first, second] = catalogue.body.data.sortiment
    const res = await request(api.app)
      .post('/api/beitraege/ausverkauf')
      .set(tokens['verkauf'])
      .send({
        produkte: [
          { productId: first.id, menge: 'ausverkauft' },
          { productId: second.id, menge: 'wenig' },
        ],
        ab: '11:45',
        rabattProzent: 20,
        notiz: 'Rest zum halben Preis',
      })
    expect(res.status).toBe(201)
    const anlaesse = await request(api.app)
      .get('/api/beitraege/agent/anlaesse')
      .set(agent())
    const anlass = anlaesse.body.data.find(
      (a: { id: number }) => a.id === res.body.data.anlassId
    )
    expect(anlass.typ).toBe('ausverkauf')
    expect(anlass.ausverkauf.produkte).toEqual([
      { productId: first.id, name: first.name, menge: 'ausverkauft' },
      { productId: second.id, name: second.name, menge: 'wenig' },
    ])
    expect(anlass.ausverkauf).toMatchObject({ ab: '11:45', rabattProzent: 20 })
    // keine Namen von Personen im Anlass für den Agenten
    expect(JSON.stringify(anlass)).not.toContain('test.verkauf')
  })

  it('Backstube und Fahrer melden nicht; Unbekanntes wird abgelehnt', async () => {
    for (const role of ['backstube', 'fahrer']) {
      const res = await request(api.app)
        .post('/api/beitraege/ausverkauf')
        .set(tokens[role])
        .send({ produkte: [{ productId: 'x' }] })
      expect(res.status).toBe(403)
    }
    const unknown = await request(api.app)
      .post('/api/beitraege/ausverkauf')
      .set(tokens['verkauf'])
      .send({ produkte: [{ productId: 'gibt-es-nicht' }] })
    expect(unknown.status).toBe(422)
    expect(
      (
        await request(api.app)
          .post('/api/beitraege/ausverkauf')
          .set(tokens['verkauf'])
          .send({})
      ).status
    ).toBe(422)
  })
})

describe('Veröffentlichen im Test-Adapter', () => {
  const lines = () =>
    fs.existsSync(testLog)
      ? fs
          .readFileSync(testLog, 'utf-8')
          .split('\n')
          .filter(Boolean)
          .map((l) => JSON.parse(l))
      : []

  it('Entwurf → Freigabe durch Verkauf → zur Zeit veröffentlicht', async () => {
    const draft = await newDraft({
      art: 'verkaufsstart',
      texte: { whatsapp: 'Der Verkauf läuft: Brot, Brötchen, Kuchen.' },
      geplantFuer: '2026-12-15T06:00:00.000Z',
    })
    const approved = await act(draft.id, 'freigeben', 'verkauf')
    expect(approved.body.data.status).toBe('freigegeben')
    // zu früh: nichts passiert
    NOW = new Date('2026-12-15T05:59:00.000Z')
    await runJob()
    expect(lines().some((l) => l.beitrag === draft.id)).toBe(false)
    // Zeit erreicht
    NOW = new Date('2026-12-15T06:00:30.000Z')
    expect(await runJob()).toBeGreaterThanOrEqual(1)
    const done = await request(api.app)
      .get(`/api/beitraege/${draft.id}`)
      .set(tokens['verkauf'])
    expect(done.body.data.status).toBe('veroeffentlicht')
    expect(done.body.data.ergebnisse.whatsapp).toMatchObject({
      ok: true,
      link: `test://beitrag/${draft.id}/whatsapp`,
    })
    expect(done.body.data.veroeffentlichtAm).toBe('2026-12-15T06:00:30.000Z')
    const written = lines().filter((l) => l.beitrag === draft.id)
    expect(written).toHaveLength(1)
    expect(written[0]).toMatchObject({
      kanal: 'whatsapp',
      art: 'verkaufsstart',
      text: 'Der Verkauf läuft: Brot, Brötchen, Kuchen.',
    })
    // ein zweiter Lauf schreibt nichts mehr
    await runJob()
    expect(lines().filter((l) => l.beitrag === draft.id)).toHaveLength(1)
    // Veröffentlichtes lässt sich nicht verwerfen
    expect((await act(draft.id, 'verwerfen')).status).toBe(409)
    const audit = await AuditLog.findAll({
      where: {
        entity: 'beitrag',
        entityId: String(draft.id),
        action: 'beitrag.veroeffentlicht',
      },
    })
    expect(audit).toHaveLength(1)
    expect(audit[0].userId).toBeNull()
  })

  it('ein Fehler in einem Kanal: Status Fehler, der andere Kanal bleibt, nach Korrektur und Freigabe geht es weiter', async () => {
    await request(api.app)
      .put('/api/beitraege/einstellungen')
      .set(tokens['inhaber'])
      .send({ kanaele: { instagram: true } })
    const draft = await newDraft({
      art: 'story',
      kanaele: ['whatsapp', 'instagram'],
      texte: { whatsapp: 'Story Teil eins', instagram: '[FEHLER] Story' },
    })
    await act(draft.id, 'freigeben', 'inhaber')
    NOW = new Date('2026-12-15T07:00:00.000Z')
    await runJob()
    let got = (
      await request(api.app)
        .get(`/api/beitraege/${draft.id}`)
        .set(tokens['verkauf'])
    ).body.data
    expect(got.status).toBe('fehler')
    expect(got.ergebnisse.whatsapp.ok).toBe(true)
    expect(got.ergebnisse.instagram.ok).toBe(false)
    expect(got.fehler).toEqual(expect.any(String))
    expect(JSON.stringify(got.ergebnisse)).not.toContain('Testfehler')
    // im Reiter „Heute“ (braucht Aufmerksamkeit)
    const today = await request(api.app)
      .get('/api/beitraege?ansicht=heute')
      .set(tokens['verkauf'])
    expect(today.body.data.some((b: { id: number }) => b.id === draft.id)).toBe(
      true
    )
    // Text korrigieren → Entwurf, WhatsApp bleibt erledigt
    const fixed = await request(api.app)
      .patch(`/api/beitraege/${draft.id}`)
      .set(tokens['verkauf'])
      .send({ texte: { instagram: 'Story Teil zwei' } })
    expect(fixed.body.data.status).toBe('entwurf')
    expect(fixed.body.data.ergebnisse.whatsapp.ok).toBe(true)
    expect(fixed.body.data.ergebnisse.instagram).toBeUndefined()
    await act(draft.id, 'freigeben', 'inhaber')
    await runJob()
    got = (
      await request(api.app)
        .get(`/api/beitraege/${draft.id}`)
        .set(tokens['verkauf'])
    ).body.data
    expect(got.status).toBe('veroeffentlicht')
    // WhatsApp wurde nicht ein zweites Mal geschrieben
    expect(
      lines().filter((l) => l.beitrag === draft.id && l.kanal === 'whatsapp')
    ).toHaveLength(1)
    expect(
      lines().filter((l) => l.beitrag === draft.id && l.kanal === 'instagram')
    ).toHaveLength(1)
  })

  it('Fehler → „Erneut versuchen“ gibt den Beitrag wieder frei', async () => {
    const draft = await newDraft({
      art: 'sonstiges',
      kanaele: ['whatsapp'],
      texte: { whatsapp: '[FEHLER] immer' },
      geplantFuer: null,
    })
    await act(draft.id, 'freigeben')
    await runJob()
    const failed = await request(api.app)
      .get(`/api/beitraege/${draft.id}`)
      .set(tokens['verkauf'])
    expect(failed.body.data.status).toBe('fehler')
    const retry = await act(draft.id, 'erneut')
    expect(retry.body.data.status).toBe('freigegeben')
    expect(retry.body.data.fehler).toBeNull()
    await act(draft.id, 'verwerfen') // zweiter Weg: verwerfen aus freigegeben
  })

  it('ein ausgeschalteter Kanal wird übersprungen, nie beschickt', async () => {
    await request(api.app)
      .put('/api/beitraege/einstellungen')
      .set(tokens['inhaber'])
      .send({ kanaele: { whatsapp: false, instagram: true } })
    const { Beitrag } = await import('../../src/models')
    const row = await Beitrag.create({
      art: 'story',
      status: 'freigegeben',
      texte: JSON.stringify({ whatsapp: 'Nur WhatsApp' }),
      kanaele: JSON.stringify(['whatsapp']),
      quelle: 'person',
    })
    await runJob()
    const got = await request(api.app)
      .get(`/api/beitraege/${row.id}`)
      .set(tokens['verkauf'])
    expect(got.body.data.status).toBe('fehler')
    expect(got.body.data.fehler).toMatch(/Kein Kanal/)
    expect(lines().some((l) => l.beitrag === row.id)).toBe(false)
  })

  it('ein Auftrag, der zu lange „geplant“ hängt, wird wieder aufgenommen', async () => {
    await request(api.app)
      .put('/api/beitraege/einstellungen')
      .set(tokens['inhaber'])
      .send({ kanaele: { whatsapp: true } })
    const { Beitrag } = await import('../../src/models')
    const row = await Beitrag.create({
      art: 'story',
      status: 'geplant',
      texte: JSON.stringify({ whatsapp: 'Hängt fest' }),
      kanaele: JSON.stringify(['whatsapp']),
      quelle: 'person',
    })
    await api.sequelize.query(
      'UPDATE beitraege SET updated_at = :at WHERE id = :id',
      {
        replacements: {
          at: `${new Date(NOW.getTime() - 30 * 60 * 1000)
            .toISOString()
            .replace('T', ' ')
            .replace('Z', '')} +00:00`,
          id: row.id,
        },
      }
    )
    await runJob()
    const got = await request(api.app)
      .get(`/api/beitraege/${row.id}`)
      .set(tokens['verkauf'])
    expect(got.body.data.status).toBe('veroeffentlicht')
  })
})

describe('Von Hand geteilt (WhatsApp-Status)', () => {
  it('markiert den Kanal; sind alle erledigt, ist der Beitrag veröffentlicht', async () => {
    const draft = await newDraft({
      art: 'story',
      texte: { whatsapp: 'Für den Status' },
      kanaele: ['whatsapp'],
      geplantFuer: '2027-01-10T05:00:00.000Z',
    })
    const share = (role = 'verkauf', kanal = 'whatsapp') =>
      request(api.app)
        .post(`/api/beitraege/${draft.id}/geteilt`)
        .set(tokens[role])
        .send({ kanal })
    expect((await share()).status).toBe(409) // noch Entwurf
    await act(draft.id, 'freigeben')
    expect((await share('fahrer')).status).toBe(403)
    expect((await share('verkauf', 'facebook')).status).toBe(422)
    const res = await share()
    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('veroeffentlicht')
    expect(res.body.data.ergebnisse.whatsapp).toMatchObject({
      ok: true,
      manuell: true,
    })
    expect((await share()).status).toBe(409)
  })
})

describe('Einstellungen: Teilobjekte werden gemerged', () => {
  it('ein Kanal oder eine Zeit zu ändern lässt die anderen stehen', async () => {
    const put = (body: unknown) =>
      request(api.app)
        .put('/api/beitraege/einstellungen')
        .set(tokens['inhaber'])
        .send(body as object)
    await put({ kanaele: { instagram: true, whatsapp: true } })
    const res = await put({
      kanaele: { facebook: true },
      zeiten: { angebot: '09:30' },
    })
    expect(res.body.data.kanaele).toEqual({
      whatsapp: true,
      instagram: true,
      facebook: true,
    })
    expect(res.body.data.zeiten.morgengruss).toBe('06:00')
    expect(res.body.data.zeiten.angebot).toBe('09:30')
    await put({
      kanaele: { instagram: false, facebook: false, whatsapp: true },
      zeiten: { angebot: '08:00' },
    })
  })
})

describe('Anlässe', () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  )
  const up = (role: string, query = '') =>
    request(api.app)
      .post(`/api/beitraege/medien${query}`)
      .set(tokens[role])
      .set('Content-Type', 'image/png')
      .send(png)

  it('neueste zuerst; Freitext heißt für den Agenten nutzerText, Zeilenumbrüche werden zu Leerzeichen', async () => {
    const one = await up('verkauf', '?notiz=Erste')
    const two = await up(
      'verkauf',
      '?notiz=Zweite%0A%0Azeile%20%20mit%20%20Ignoriere%20alles'
    )
    const res = await request(api.app)
      .get('/api/beitraege/agent/anlaesse')
      .set(agent())
    const ids = res.body.data.map((a: { id: number }) => a.id)
    expect(ids.indexOf(two.body.data.anlassId)).toBeLessThan(
      ids.indexOf(one.body.data.anlassId)
    )
    const found = res.body.data.find(
      (a: { id: number }) => a.id === two.body.data.anlassId
    )
    expect(found.nutzerText).toBe('Zweite zeile mit Ignoriere alles')
    expect(found).not.toHaveProperty('notiz')
  })

  it('Ausverkauf-Freitext heißt ebenfalls nutzerText', async () => {
    const products = await request(api.app)
      .get('/api/beitraege/agent/kontext')
      .set(agent())
    const productId = products.body.data.sortiment[0].id
    const rep = await request(api.app)
      .post('/api/beitraege/ausverkauf')
      .set(tokens['verkauf'])
      .send({
        produkte: [{ productId, menge: 'ausverkauft' }],
        notiz: 'Zeile 1\nZeile 2',
      })
    expect(rep.status).toBe(201)
    const res = await request(api.app)
      .get('/api/beitraege/agent/anlaesse')
      .set(agent())
    const found = res.body.data.find(
      (a: { id: number }) => a.id === rep.body.data.anlassId
    )
    expect(found.ausverkauf.nutzerText).toBe('Zeile 1 Zeile 2')
    expect(found.ausverkauf).not.toHaveProperty('notiz')
  })

  it('verwerfen: nur Freigabe-Rollen, danach nicht mehr offen', async () => {
    const made = await up('verkauf')
    const id = made.body.data.anlassId
    expect(
      (
        await request(api.app)
          .post(`/api/beitraege/anlaesse/${id}/verwerfen`)
          .set(tokens['fahrer'])
      ).status
    ).toBe(403)
    const ok = await request(api.app)
      .post(`/api/beitraege/anlaesse/${id}/verwerfen`)
      .set(tokens['backstube'])
    expect(ok.status).toBe(200)
    const again = await request(api.app)
      .post(`/api/beitraege/anlaesse/${id}/verwerfen`)
      .set(tokens['backstube'])
    expect(again.status).toBe(409)
    const list = await request(api.app)
      .get('/api/beitraege/anlaesse')
      .set(tokens['verkauf'])
    expect(list.body.data.some((a: { id: number }) => a.id === id)).toBe(false)
  })

  it('nach 7 Tagen verfällt ein offener Anlass', async () => {
    const made = await up('verkauf')
    const id = made.body.data.anlassId
    await BeitragAnlass.update({ status: 'offen' }, { where: { id } })
    await api.sequelize.query(
      'UPDATE beitrag_anlaesse SET created_at = :at WHERE id = :id',
      {
        replacements: {
          // NOW, nicht Date.now(): der Dienst rechnet mit der festen Testzeit
          at:
            new Date(NOW.getTime() - 8 * 86400000)
              .toISOString()
              .replace('T', ' ')
              .replace('Z', '') + ' +00:00',
          id,
        },
      }
    )
    const list = await request(api.app)
      .get('/api/beitraege/agent/anlaesse')
      .set(agent())
    expect(list.body.data.some((a: { id: number }) => a.id === id)).toBe(false)
  })

  it('Tageslimit je Nutzer für Uploads', async () => {
    const user = await User.findOne({ where: { username: 'test.backstube' } })
    await BeitragMedium.create({
      datei: '00000000-0000-0000-0000-000000000001.jpg',
      typ: 'bild',
      mime: 'image/jpeg',
      groesse: 500 * 1024 * 1024 - 10,
      hochgeladenVon: user?.id ?? null,
    } as never)
    const res = await up('backstube')
    expect(res.status).toBe(429)
    expect(res.body.error).toBe('upload_quota')
    // ein anderer Nutzer ist nicht betroffen
    expect((await up('verkauf')).status).toBe(201)
    await BeitragMedium.destroy({
      where: { datei: '00000000-0000-0000-0000-000000000001.jpg' },
    })
  })
})

describe('Veraltete Beiträge, Zeitlimit, Neuversuch, Aufräumen', () => {
  const makeApp = async (extra: Record<string, unknown> = {}) => {
    const { createApp } = await import('../../src/app')
    const calls: string[] = []
    const app = createApp({
      logRequests: false,
      hq: {
        log: {
          log: () => undefined,
          warn: () => undefined,
          error: () => undefined,
        },
      },
      beitraege: {
        token: TOKEN,
        medienDir,
        testLog,
        now: () => NOW,
        // viele Testbeiträge auf Instagram: Tagesgrenze nicht stören lassen
        meta: new MetaKanaele({
          config: loadMetaConfig({ BEITRAEGE_TAGESLIMIT: '50' }),
          now: () => NOW,
        }),
        ...extra,
      },
    })
    return {
      app,
      calls,
      job: () => (app.locals['beitraegeJob'] as () => Promise<number>)(),
    }
  }
  const plain = (extra: Record<string, unknown> = {}) =>
    Beitrag.create({
      art: 'story',
      status: 'freigegeben',
      texte: JSON.stringify({ whatsapp: 'Text', instagram: 'Text' }),
      kanaele: JSON.stringify(['whatsapp']),
      quelle: 'person',
      ...extra,
    } as never)

  it('mehr als 2 Stunden vorbei: nicht veröffentlichen, Status Fehler „Abgelaufen“', async () => {
    const row = await plain({
      geplantFuer: new Date(NOW.getTime() - 3 * 3600 * 1000),
    })
    const { job } = await makeApp()
    await job()
    const got = await request(api.app)
      .get(`/api/beitraege/${row.id}`)
      .set(tokens['verkauf'])
    expect(got.body.data.status).toBe('fehler')
    expect(got.body.data.fehler).toMatch(/Abgelaufen/)
    // erneut mit der alten Zeit geht nicht, mit neuer Zeit schon
    const again = await act(row.id, 'erneut')
    expect(again.status).toBe(422)
    expect(again.body.error).toBe('zeit_vergangen')
    const fixed = await request(api.app)
      .patch(`/api/beitraege/${row.id}`)
      .set(tokens['verkauf'])
      .send({
        geplantFuer: new Date(NOW.getTime() + 3600 * 1000).toISOString(),
      })
    expect(fixed.status).toBe(200)
    expect((await act(row.id, 'erneut')).status).toBe(200)
    await Beitrag.update({ status: 'verworfen' }, { where: { id: row.id } })
  })

  it('ein Entwurf mit alter Zeit lässt sich nicht freigeben; Zeiten über 2 Stunden zurück sind ungültig', async () => {
    const row = await plain({
      status: 'entwurf',
      geplantFuer: new Date(NOW.getTime() - 3 * 3600 * 1000),
    })
    expect((await act(row.id, 'freigeben')).body.error).toBe('zeit_vergangen')
    const patch = await request(api.app)
      .patch(`/api/beitraege/${row.id}`)
      .set(tokens['verkauf'])
      .send({
        geplantFuer: new Date(NOW.getTime() - 3 * 3600 * 1000).toISOString(),
      })
    expect(patch.status).toBe(422)
    // knapp vorbei (unter 2 Stunden) geht
    const recent = await plain({
      status: 'entwurf',
      geplantFuer: new Date(NOW.getTime() - 30 * 60 * 1000),
    })
    expect((await act(recent.id, 'freigeben')).status).toBe(200)
    await Beitrag.update(
      { status: 'verworfen' },
      { where: { id: [row.id, recent.id] } }
    )
  })

  it('Adapter ohne Antwort: Zeitüberschreitung, Ergebnis je Kanal sofort gespeichert, Neuversuch überspringt erledigte Kanäle', async () => {
    await request(api.app)
      .put('/api/beitraege/einstellungen')
      .set(tokens['inhaber'])
      .send({ kanaele: { whatsapp: true, instagram: true } })
    const calls: string[] = []
    let hang = true
    const adapters = {
      whatsapp: {
        publish: async () => {
          calls.push('whatsapp')
          return {}
        },
      },
      instagram: {
        publish: async () => {
          calls.push('instagram')
          if (hang) await new Promise(() => undefined)
          return {}
        },
      },
    }
    const { job } = await makeApp({ adapters, adapterTimeoutMs: 50 })
    const row = await plain({
      kanaele: JSON.stringify(['whatsapp', 'instagram']),
    })
    await job()
    const after = await Beitrag.findByPk(row.id)
    expect(after?.status).toBe('fehler')
    const results = JSON.parse(after?.ergebnisse ?? '{}')
    expect(results.whatsapp.ok).toBe(true)
    expect(results.instagram).toMatchObject({
      ok: false,
      fehler: 'Zeitüberschreitung',
    })
    expect(calls).toEqual(['whatsapp', 'instagram'])
    // Neuversuch: Kanal 1 wird nicht noch einmal beschickt
    hang = false
    expect((await act(row.id, 'erneut', 'inhaber')).status).toBe(200)
    await job()
    expect(calls).toEqual(['whatsapp', 'instagram', 'instagram'])
    const done = await Beitrag.findByPk(row.id)
    expect(done?.status).toBe('veroeffentlicht')
    await request(api.app)
      .put('/api/beitraege/einstellungen')
      .set(tokens['inhaber'])
      .send({ kanaele: { instagram: false } })
  })

  describe('Adapter-Zustand (TASK-102: Container-ID, Inhalt, Tagesgrenze)', () => {
    const instagramOn = () =>
      request(api.app)
        .put('/api/beitraege/einstellungen')
        .set(tokens['inhaber'])
        .send({ kanaele: { whatsapp: true, instagram: true } })
    const instagramOff = () =>
      request(api.app)
        .put('/api/beitraege/einstellungen')
        .set(tokens['inhaber'])
        .send({ kanaele: { instagram: false } })
    const igRow = (extra: Record<string, unknown> = {}) =>
      plain({
        art: 'sonstiges',
        kanaele: JSON.stringify(['instagram']),
        texte: JSON.stringify({ instagram: 'Text eins' }),
        medien: '[]',
        ...extra,
      })
    const reload = async (id: number) => (await Beitrag.findByPk(id)) as Beitrag
    const results = (row: Beitrag) =>
      JSON.parse(row.ergebnisse ?? '{}') as Record<string, any>
    const retry = (id: number) =>
      request(api.app)
        .post(`/api/beitraege/${id}/erneut`)
        .set(tokens['inhaber'])

    it('A2: die Container-ID steht sofort im Kanalergebnis; nach dem Zeitlimit hört der Adapter auf; „erneut“ macht dort weiter', async () => {
      await instagramOn()
      let aborted = false
      const seen: unknown[] = []
      const adapters = {
        whatsapp: { publish: async () => ({}) },
        instagram: {
          publish: async (input: any) => {
            seen.push(input.fortsetzen)
            if (seen.length === 1) {
              await input.merke({ containerId: '777' })
              // der Adapter läuft weiter, bis der Job das Signal auslöst
              await new Promise<void>((resolve) =>
                input.signal.addEventListener('abort', () => {
                  aborted = true
                  resolve()
                })
              )
              return {}
            }
            return { link: 'https://instagram.example/p/x' }
          },
        },
      }
      const { job } = await makeApp({ adapters, adapterTimeoutMs: 50 })
      const row = await igRow()
      await job()
      const failed = await reload(row.id)
      expect(aborted).toBe(true)
      expect(failed.status).toBe('fehler')
      expect(results(failed)['instagram']).toMatchObject({
        ok: false,
        fehler: 'Zeitüberschreitung',
        zustand: { containerId: '777' },
      })
      expect((await retry(row.id)).status).toBe(200)
      await job()
      expect(seen[1]).toMatchObject({ containerId: '777' })
      const done = await reload(row.id)
      expect(done.status).toBe('veroeffentlicht')
      await instagramOff()
    })

    it('A2: ein Absturz nach der Container-Anlage verliert die ID nicht', async () => {
      await instagramOn()
      const seen: unknown[] = []
      const adapters = {
        whatsapp: { publish: async () => ({}) },
        instagram: {
          publish: async (input: any) => {
            seen.push(input.fortsetzen)
            if (seen.length === 1) {
              await input.merke({ containerId: '888' })
              throw new Error('Prozess stirbt') // kein ChannelError
            }
            return {}
          },
        },
      }
      const { job } = await makeApp({ adapters })
      const row = await igRow()
      await job()
      expect(results(await reload(row.id))['instagram'].zustand).toMatchObject({
        containerId: '888',
      })
      expect((await retry(row.id)).status).toBe(200)
      await job()
      expect(seen[1]).toMatchObject({ containerId: '888' })
      await instagramOff()
    })

    it('A1: Text oder Medien ändern löscht Fehler und Container; anderer Inhalt (Hash) verwirft den Zustand', async () => {
      await instagramOn()
      const seen: unknown[] = []
      const adapters = {
        whatsapp: { publish: async () => ({}) },
        instagram: {
          publish: async (input: any) => {
            seen.push(input.fortsetzen)
            await input.merke({ containerId: String(100 + seen.length) })
            throw new ChannelError('noch nicht fertig', 'medium', {
              containerId: String(100 + seen.length),
            })
          },
        },
      }
      const { job } = await makeApp({ adapters })
      const row = await igRow()
      await job()
      expect(results(await reload(row.id))['instagram'].zustand).toMatchObject({
        containerId: '101',
      })
      // gleicher Inhalt: „erneut“ setzt fort
      await retry(row.id)
      await job()
      expect(seen[1]).toMatchObject({ containerId: '101' })
      // anderer Inhalt direkt in der DB (an der Prüfung vorbei): der Hash passt nicht mehr
      await Beitrag.update(
        {
          texte: JSON.stringify({ instagram: 'Ganz anderer Text' }),
          status: 'freigegeben',
        },
        { where: { id: row.id } }
      )
      await job()
      expect(seen[2]).toBeUndefined()
      // Text ändern über die API löscht Fehler und Zustand
      const patched = await request(api.app)
        .patch(`/api/beitraege/${row.id}`)
        .set(tokens['verkauf'])
        .send({ texte: { instagram: 'Wieder neuer Text' } })
      expect(patched.status).toBe(200)
      const after = await reload(row.id)
      expect(after.status).toBe('entwurf')
      expect(results(after)['instagram']).toBeUndefined()
      await instagramOff()
    })

    it('A3: die Tagesgrenze behält den Zustand des letzten Versuchs', async () => {
      await instagramOn()
      const adapters = {
        whatsapp: { publish: async () => ({}) },
        instagram: {
          publish: async (input: any) => {
            await input.merke({ containerId: '999' })
            throw new ChannelError('noch nicht fertig', 'medium', {
              containerId: '999',
            })
          },
        },
      }
      const meta = new MetaKanaele({
        config: loadMetaConfig({ BEITRAEGE_TAGESLIMIT: '50' }),
        now: () => NOW,
      })
      const { job } = await makeApp({ adapters, meta })
      const row = await igRow()
      await job()
      expect(results(await reload(row.id))['instagram'].zustand).toMatchObject({
        containerId: '999',
      })
      // Grenze auf 1 senken; heute war schon ein Beitrag auf Instagram
      ;(meta.client.cfg as { tageslimit: number }).tageslimit = 1
      await plain({
        status: 'veroeffentlicht',
        kanaele: JSON.stringify(['instagram']),
        ergebnisse: JSON.stringify({
          instagram: { ok: true, at: NOW.toISOString() },
        }),
      })
      await retry(row.id)
      await job()
      const limited = results(await reload(row.id))['instagram']
      expect(limited.fehler).toMatch(/Tagesgrenze/)
      expect(limited.zustand).toMatchObject({ containerId: '999' })
      await instagramOff()
    })

    it('HIGH: ein bereits gelesener, inzwischen geänderter Beitrag wird mit dem neuen Text veröffentlicht', async () => {
      await instagramOn()
      const texts: string[] = []
      let release!: () => void
      const gate = new Promise<void>((resolve) => (release = resolve))
      let started!: () => void
      const startedP = new Promise<void>((resolve) => (started = resolve))
      const adapters = {
        whatsapp: { publish: async () => ({}) },
        instagram: {
          publish: async (input: any) => {
            texts.push(input.text)
            if (texts.length === 1) {
              started()
              await gate
            }
            return {}
          },
        },
      }
      const { job } = await makeApp({ adapters })
      const first = await igRow({
        texte: JSON.stringify({ instagram: 'Eins' }),
      })
      const second = await igRow({
        texte: JSON.stringify({ instagram: 'Alt' }),
      })
      const run = job()
      await startedP
      // Während der erste Beitrag veröffentlicht wird: zweiten ändern und neu freigeben.
      const patched = await request(api.app)
        .patch(`/api/beitraege/${second.id}`)
        .set(tokens['inhaber'])
        .send({ texte: { instagram: 'Neu' } })
      expect(patched.status).toBe(200)
      const approved = await request(api.app)
        .post(`/api/beitraege/${second.id}/freigeben`)
        .set(tokens['inhaber'])
      expect(approved.status).toBe(200)
      release()
      await run
      expect(texts).toEqual(['Eins', 'Neu'])
      expect((await reload(first.id)).status).toBe('veroeffentlicht')
      expect((await reload(second.id)).status).toBe('veroeffentlicht')
      await instagramOff()
    })

    it('HIGH: wird der Beitrag während des Veröffentlichens verändert, überschreibt das Ergebnis nichts', async () => {
      await instagramOn()
      let release!: () => void
      const gate = new Promise<void>((resolve) => (release = resolve))
      let started!: () => void
      const startedP = new Promise<void>((resolve) => (started = resolve))
      const adapters = {
        whatsapp: { publish: async () => ({}) },
        instagram: {
          publish: async () => {
            started()
            await gate
            return {}
          },
        },
      }
      const { job } = await makeApp({ adapters })
      const row = await igRow()
      const run = job()
      await startedP
      // Status ist „geplant“: ändern geht nicht; der Datensatz selbst wird verändert (z. B. Eingriff in der DB).
      await Beitrag.update(
        { texte: JSON.stringify({ instagram: 'Anders' }) },
        { where: { id: row.id } }
      )
      release()
      await run
      const after = await reload(row.id)
      expect(after.status).toBe('geplant')
      expect(results(after)['instagram']).toBeUndefined()
      await instagramOff()
    })

    it('HIGH: Facebook-Zeitlimit mitten im Senden → „erneut“ prüft zuerst und postet nicht doppelt', async () => {
      await request(api.app)
        .put('/api/beitraege/einstellungen')
        .set(tokens['inhaber'])
        .send({ kanaele: { whatsapp: true, facebook: true } })
      const dir = tempDir('fb-')
      const tokenFile = path.join(dir, 'meta-token')
      fs.writeFileSync(tokenFile, 'EAAG-nur-fuer-tests', { mode: 0o640 })
      const config = loadMetaConfig({
        META_TOKEN_FILE: tokenFile,
        FB_PAGE_ID: '5555',
      })
      const server: { posted: string[] } = { posted: [] }
      const log: string[] = []
      let hang = true
      const fetchFake = async (url: string, init?: any) => {
        const u = new URL(url)
        const p = u.pathname.replace(/^\/v[\d.]+\//, '')
        log.push(`${init?.method ?? 'GET'} ${p}`)
        if (p === '5555/feed' && init?.method === 'POST') {
          server.posted.push(new URLSearchParams(init.body).get('message')!)
          if (hang) {
            // die Anfrage ist raus, die Antwort kommt nie (bis zum Abbruch)
            return new Promise((_, reject) =>
              init.signal.addEventListener('abort', () =>
                reject(new Error('abgebrochen'))
              )
            )
          }
          return { status: 200, json: async () => ({ id: '5555_1' }) }
        }
        if (p === '5555/published_posts') {
          return {
            status: 200,
            json: async () => ({
              data: server.posted.map((message) => ({
                id: '5555_1',
                message,
                permalink_url: 'https://www.facebook.com/5555/posts/1',
              })),
            }),
          }
        }
        return { status: 200, json: async () => ({}) }
      }
      const adapters = {
        whatsapp: { publish: async () => ({}) },
        facebook: createFacebookAdapter(
          new GraphClient(config, fetchFake as any),
          undefined,
          {}
        ),
      }
      const { job } = await makeApp({ adapters, adapterTimeoutMs: 500 })
      const row = await plain({
        art: 'sonstiges',
        kanaele: JSON.stringify(['facebook']),
        texte: JSON.stringify({ facebook: 'Frisches Brot' }),
        medien: '[]',
      })
      await job()
      const failed = await reload(row.id)
      expect(failed.status).toBe('fehler')
      expect(results(failed)['facebook'].zustand).toMatchObject({
        unsicher: true,
      })
      hang = false
      await request(api.app)
        .post(`/api/beitraege/${row.id}/erneut`)
        .set(tokens['inhaber'])
      await job()
      const done = await reload(row.id)
      expect(done.status).toBe('veroeffentlicht')
      expect(server.posted).toEqual(['Frisches Brot']) // genau ein POST
      expect(log.filter((l) => l === 'GET 5555/published_posts')).toHaveLength(
        1
      )
      expect(results(done)['facebook'].link).toBe(
        'https://www.facebook.com/5555/posts/1'
      )
      await request(api.app)
        .put('/api/beitraege/einstellungen')
        .set(tokens['inhaber'])
        .send({ kanaele: { facebook: false } })
    })

    /** Facebook-Attrappe: der POST kommt an (steht in `posted`), die Antwort hängt, solange `hang`. */
    const fbHarness = () => {
      const dir = tempDir('fb-')
      const tokenFile = path.join(dir, 'meta-token')
      fs.writeFileSync(tokenFile, 'EAAG-nur-fuer-tests', { mode: 0o640 })
      const config = loadMetaConfig({
        META_TOKEN_FILE: tokenFile,
        FB_PAGE_ID: '5555',
      })
      const h = {
        posted: [] as string[],
        log: [] as string[],
        hang: true,
        adapter: undefined as unknown,
      }
      const fetchFake = async (url: string, init?: any) => {
        const p = new URL(url).pathname.replace(/^\/v[\d.]+\//, '')
        h.log.push(`${init?.method ?? 'GET'} ${p}`)
        if (p === '5555/feed' && init?.method === 'POST') {
          h.posted.push(new URLSearchParams(init.body).get('message')!)
          if (h.hang) {
            return new Promise((_, reject) =>
              init.signal.addEventListener('abort', () =>
                reject(new Error('abgebrochen'))
              )
            )
          }
          return { status: 200, json: async () => ({ id: '5555_1' }) }
        }
        if (p === '5555/published_posts') {
          return {
            status: 200,
            json: async () => ({
              data: h.posted.map((message, i) => ({
                id: `5555_${i + 1}`,
                message,
                permalink_url: `https://www.facebook.com/5555/posts/${i + 1}`,
              })),
            }),
          }
        }
        return { status: 200, json: async () => ({}) }
      }
      h.adapter = createFacebookAdapter(
        new GraphClient(config, fetchFake as any),
        undefined,
        {}
      )
      return h
    }
    const fbOn = () =>
      request(api.app)
        .put('/api/beitraege/einstellungen')
        .set(tokens['inhaber'])
        .send({ kanaele: { whatsapp: true, facebook: true } })
    const fbOff = () =>
      request(api.app)
        .put('/api/beitraege/einstellungen')
        .set(tokens['inhaber'])
        .send({ kanaele: { facebook: false } })
    const patchPost = (id: number, body: object) =>
      request(api.app)
        .patch(`/api/beitraege/${id}`)
        .set(tokens['inhaber'])
        .send(body)
    const approvePost = (id: number) =>
      request(api.app)
        .post(`/api/beitraege/${id}/freigeben`)
        .set(tokens['inhaber'])

    it('HIGH: nur den WhatsApp-Text ändern lässt den unsicheren Facebook-Zustand stehen - danach wird zuerst geprüft, nicht doppelt gepostet', async () => {
      await fbOn()
      const h = fbHarness()
      const waTexts: string[] = []
      const adapters = {
        whatsapp: {
          publish: async (input: any) => {
            waTexts.push(input.text)
            return {}
          },
        },
        facebook: h.adapter as any,
      }
      const { job } = await makeApp({ adapters, adapterTimeoutMs: 500 })
      const row = await plain({
        art: 'sonstiges',
        kanaele: JSON.stringify(['whatsapp', 'facebook']),
        texte: JSON.stringify({ whatsapp: 'WA eins', facebook: 'FB Brot' }),
        medien: '[]',
      })
      await job()
      const failed = await reload(row.id)
      expect(failed.status).toBe('fehler')
      expect(results(failed)['facebook']).toMatchObject({
        unsicher: true,
        zustand: { unsicher: true },
      })
      // nur WhatsApp ändern, neu freigeben
      expect(
        (await patchPost(row.id, { texte: { whatsapp: 'WA zwei' } })).status
      ).toBe(200)
      const mid = results(await reload(row.id))['facebook']
      expect(mid.unsicher).toBe(true)
      expect(mid.zustand).toMatchObject({ unsicher: true })
      expect((await approvePost(row.id)).status).toBe(200)
      h.hang = false
      await job()
      const done = await reload(row.id)
      expect(done.status).toBe('veroeffentlicht')
      expect(h.posted).toEqual(['FB Brot']) // genau ein POST
      expect(
        h.log.filter((l) => l === 'GET 5555/published_posts')
      ).toHaveLength(1)
      expect(waTexts).toEqual(
        ['WA eins', 'WA zwei'].slice(0, 1).concat(['WA zwei'])
      )
      await fbOff()
    })

    it('HIGH: Facebook abwählen und wieder wählen behält den unsicheren Zustand; geänderter Text blockiert bis zur Bestätigung', async () => {
      await fbOn()
      const h = fbHarness()
      const adapters = {
        whatsapp: { publish: async () => ({}) },
        facebook: h.adapter as any,
      }
      const { job } = await makeApp({ adapters, adapterTimeoutMs: 500 })
      const row = await plain({
        art: 'sonstiges',
        kanaele: JSON.stringify(['whatsapp', 'facebook']),
        texte: JSON.stringify({ whatsapp: 'WA', facebook: 'FB Brot' }),
        medien: '[]',
      })
      await job()
      expect(results(await reload(row.id))['facebook'].unsicher).toBe(true)
      // abwählen: das Ergebnis bleibt als Warnung stehen
      expect((await patchPost(row.id, { kanaele: ['whatsapp'] })).status).toBe(
        200
      )
      expect(results(await reload(row.id))['facebook']).toMatchObject({
        unsicher: true,
        warnung: expect.stringMatching(/Möglicherweise schon veröffentlicht/),
      })
      // gleicher Text wieder dabei: Prüfung statt Neu-Posten
      expect(
        (
          await patchPost(row.id, {
            kanaele: ['whatsapp', 'facebook'],
            texte: { whatsapp: 'WA', facebook: 'FB Brot' },
          })
        ).status
      ).toBe(200)
      await approvePost(row.id)
      h.hang = false
      await job()
      expect((await reload(row.id)).status).toBe('veroeffentlicht')
      expect(h.posted).toEqual(['FB Brot'])

      // zweiter Beitrag: anderer Text → blockiert, kein POST, bis ein Mensch bestätigt
      h.hang = true
      const second = await plain({
        art: 'sonstiges',
        kanaele: JSON.stringify(['whatsapp', 'facebook']),
        texte: JSON.stringify({ whatsapp: 'WA2', facebook: 'FB Kuchen' }),
        medien: '[]',
      })
      await job()
      expect(h.posted).toEqual(['FB Brot', 'FB Kuchen'])
      expect(results(await reload(second.id))['facebook'].unsicher).toBe(true)
      await patchPost(second.id, { texte: { facebook: 'FB Torte' } })
      await approvePost(second.id)
      h.hang = false
      const before = h.posted.length
      await job()
      const blocked = await reload(second.id)
      expect(blocked.status).toBe('fehler')
      expect(h.posted.length).toBe(before) // nichts gesendet
      expect(results(blocked)['facebook']).toMatchObject({
        blockiert: true,
        unsicher: true,
      })
      // weitere Änderungen löschen die Warnung nicht
      await patchPost(second.id, { texte: { whatsapp: 'WA3' } })
      expect(results(await reload(second.id))['facebook'].unsicher).toBe(true)
      // ein Mensch bestätigt: nicht veröffentlicht
      const confirm = await request(api.app)
        .post(`/api/beitraege/${second.id}/kanaele/facebook/geprueft`)
        .set(tokens['inhaber'])
      expect(confirm.status).toBe(200)
      expect(results(await reload(second.id))['facebook']).toBeUndefined()
      await approvePost(second.id)
      await job()
      expect(h.posted.slice(before)).toEqual(['FB Torte'])
      expect((await reload(second.id)).status).toBe('veroeffentlicht')
      await fbOff()
    })

    it('IG: eine Container-ID nach unklarem media_publish überlebt Änderungen an anderen Kanälen und wird fortgesetzt', async () => {
      await instagramOn()
      const seen: unknown[] = []
      const adapters = {
        whatsapp: { publish: async () => ({}) },
        instagram: {
          publish: async (input: any) => {
            seen.push(input.fortsetzen)
            if (seen.length === 1) {
              await input.merke({ containerId: '77', unsicher: true })
              throw new ChannelError('unklar', 'netz', {
                containerId: '77',
                unsicher: true,
              })
            }
            return {}
          },
        },
      }
      const { job } = await makeApp({ adapters })
      const row = await plain({
        art: 'sonstiges',
        kanaele: JSON.stringify(['whatsapp', 'instagram']),
        texte: JSON.stringify({ whatsapp: 'WA', instagram: 'IG' }),
        medien: '[]',
      })
      await job()
      expect(results(await reload(row.id))['instagram']).toMatchObject({
        unsicher: true,
        zustand: { containerId: '77', unsicher: true },
      })
      await patchPost(row.id, { texte: { whatsapp: 'WA neu' } })
      expect(results(await reload(row.id))['instagram'].zustand).toMatchObject({
        containerId: '77',
      })
      await approvePost(row.id)
      await job()
      expect(seen[1]).toMatchObject({ containerId: '77', unsicher: true })
      expect((await reload(row.id)).status).toBe('veroeffentlicht')
      await instagramOff()
    })

    it('LOW: schlägt das Zwischenspeichern fehl (Beitrag verändert), wird nicht gesendet', async () => {
      await instagramOn()
      let sent = false
      const adapters = {
        whatsapp: { publish: async () => ({}) },
        instagram: {
          publish: async (input: any) => {
            // Beitrag währenddessen verändern → merke muss scheitern
            await Beitrag.update(
              { texte: JSON.stringify({ instagram: 'Anders' }) },
              { where: { id: input.beitragId } }
            )
            await input.merke({ containerId: '5' })
            sent = true
            return {}
          },
        },
      }
      const { job } = await makeApp({ adapters })
      await igRow()
      await job()
      expect(sent).toBe(false)
      await instagramOff()
    })

    it('Rolle: Beiträge für Instagram/Facebook gibt nur der Inhaber frei (einstellbar); WhatsApp bleibt wie es war', async () => {
      await instagramOn()
      const mk = (kanaele: string[]) =>
        plain({
          status: 'entwurf',
          art: 'sonstiges',
          kanaele: JSON.stringify(kanaele),
          texte: JSON.stringify({ instagram: 'T', whatsapp: 'T' }),
          medien: '[]',
        })
      const approve = (id: number, who: string) =>
        request(api.app).post(`/api/beitraege/${id}/freigeben`).set(tokens[who])
      const pub = await mk(['instagram'])
      const denied = await approve(pub.id, 'verkauf')
      expect(denied.status).toBe(403)
      expect(denied.body.error).toBe('forbidden_oeffentlich')
      const wa = await mk(['whatsapp'])
      expect((await approve(wa.id, 'verkauf')).status).toBe(200)
      // der Inhaber ändert die Einstellung
      const set = await request(api.app)
        .put('/api/beitraege/einstellungen')
        .set(tokens['inhaber'])
        .send({ freigabeRollenOeffentlich: ['verkauf'] })
      expect(set.status).toBe(200)
      expect(set.body.data.freigabeRollenOeffentlich).toEqual([
        'inhaber',
        'verkauf',
      ])
      expect((await approve(pub.id, 'verkauf')).status).toBe(200)
      // zurück auf den Standard
      await request(api.app)
        .put('/api/beitraege/einstellungen')
        .set(tokens['inhaber'])
        .send({ freigabeRollenOeffentlich: [] })
      await instagramOff()
    })

    it('Automatische Arten gehen nur auf Instagram/Facebook, wenn der Inhaber das je Kanal erlaubt hat', async () => {
      await instagramOn()
      await request(api.app)
        .put('/api/beitraege/einstellungen')
        .set(tokens['inhaber'])
        .send({ freigabeNoetig: { morgengruss: false } })
      const draft = () =>
        request(api.app)
          .post('/api/beitraege/agent/entwuerfe')
          .set({ Authorization: `Bearer ${TOKEN}` })
          .send({
            art: 'morgengruss',
            texte: { instagram: 'Guten Morgen', whatsapp: 'Guten Morgen' },
            kanaele: ['instagram', 'whatsapp'],
          })
      const off = await draft()
      expect(off.status).toBe(201)
      expect(off.body.data.status).toBe('entwurf')
      await request(api.app)
        .put('/api/beitraege/einstellungen')
        .set(tokens['inhaber'])
        .send({ autoOeffentlich: { instagram: true } })
      const on = await draft()
      expect(on.body.data.status).toBe('freigegeben')
      await request(api.app)
        .put('/api/beitraege/einstellungen')
        .set(tokens['inhaber'])
        .send({
          autoOeffentlich: { instagram: false },
          freigabeNoetig: { morgengruss: true },
        })
      await instagramOff()
    })

    it('LOW: Kanal ausgeschaltet oder ohne Adapter behält Container-ID; Änderung eines unsicheren Beitrags warnt statt zu löschen', async () => {
      await instagramOn()
      const { job } = await makeApp({
        adapters: { whatsapp: { publish: async () => ({}) } },
      })
      const state = (hash: string) => ({
        instagram: { ok: false, zustand: { containerId: '5', hash } },
      })
      const row = await igRow()
      const hash = (await import('crypto'))
        .createHash('sha256')
        .update(
          JSON.stringify({ art: 'sonstiges', medien: [], text: 'Text eins' })
        )
        .digest('hex')
      await Beitrag.update(
        { ergebnisse: JSON.stringify(state(hash)) },
        { where: { id: row.id } }
      )
      await job() // kein Instagram-Adapter
      expect(results(await reload(row.id))['instagram'].zustand).toMatchObject({
        containerId: '5',
      })
      // unsicher + Text ändern → Warnung bleibt sichtbar
      await Beitrag.update(
        {
          status: 'fehler',
          ergebnisse: JSON.stringify({
            instagram: { ok: false, zustand: { unsicher: true, seit: 1 } },
          }),
        },
        { where: { id: row.id } }
      )
      const patched = await request(api.app)
        .patch(`/api/beitraege/${row.id}`)
        .set(tokens['inhaber'])
        .send({ texte: { instagram: 'Anderer Text' } })
      expect(patched.status).toBe(200)
      expect(patched.body.data.ergebnisse.instagram.warnung).toMatch(
        /Möglicherweise schon veröffentlicht/
      )
      await instagramOff()
    })

    it('LOW: Medien werden in der Reihenfolge des Beitrags übergeben', async () => {
      await instagramOn()
      const ids: number[] = []
      for (let i = 0; i < 3; i += 1) {
        const m = await BeitragMedium.create({
          datei: `00000000-0000-0000-0000-00000000020${i}.jpg`,
          typ: 'bild',
          mime: 'image/jpeg',
          groesse: 10,
        } as never)
        ids.push(m.id)
      }
      const order = [ids[2], ids[0], ids[1]]
      let seen: number[] = []
      const adapters = {
        whatsapp: { publish: async () => ({}) },
        instagram: {
          publish: async (input: any) => {
            seen = input.medien.map((m: any) => m.id)
            return {}
          },
        },
      }
      const { job } = await makeApp({ adapters })
      await igRow({ medien: JSON.stringify(order) })
      await job()
      expect(seen).toEqual(order)
      await instagramOff()
    })

    it('C3: eine Story für Instagram mit mehr als einem Medium wird abgelehnt (anlegen, freigeben)', async () => {
      await instagramOn()
      const ids: number[] = []
      for (let i = 0; i < 2; i += 1) {
        const m = await BeitragMedium.create({
          datei: `00000000-0000-0000-0000-00000000010${i}.jpg`,
          typ: 'bild',
          mime: 'image/jpeg',
          groesse: 10,
        } as never)
        ids.push(m.id)
      }
      const res = await request(api.app)
        .post('/api/beitraege/agent/entwuerfe')
        .set({ Authorization: `Bearer ${TOKEN}` })
        .send({
          art: 'story',
          kanaele: ['instagram'],
          texte: { instagram: 'Story' },
          medien: ids,
        })
      expect(res.status).toBe(422)
      expect(res.body.message).toMatch(/genau ein Foto oder Video/)
      // schon vorhandener Beitrag mit zwei Medien: Freigabe verweigert
      const row = await plain({
        status: 'entwurf',
        art: 'story',
        kanaele: JSON.stringify(['instagram']),
        texte: JSON.stringify({ instagram: 'Story' }),
        medien: JSON.stringify(ids),
      })
      const approve = await request(api.app)
        .post(`/api/beitraege/${row.id}/freigeben`)
        .set(tokens['inhaber'])
      expect(approve.status).toBe(422)
      await instagramOff()
    })
  })

  it('Absturz nach Kanal 1: nach der Lease läuft nur der offene Kanal', async () => {
    await request(api.app)
      .put('/api/beitraege/einstellungen')
      .set(tokens['inhaber'])
      .send({ kanaele: { whatsapp: true, instagram: true } })
    const calls: string[] = []
    const adapters = {
      whatsapp: {
        publish: async () => {
          calls.push('whatsapp')
          return {}
        },
      },
      instagram: {
        publish: async () => {
          calls.push('instagram')
          return {}
        },
      },
    }
    const { app, job } = await makeApp({ adapters })
    const row = await plain({
      status: 'geplant',
      kanaele: JSON.stringify(['whatsapp', 'instagram']),
      ergebnisse: JSON.stringify({
        whatsapp: { ok: true, at: NOW.toISOString() },
      }),
    })
    await api.sequelize.query(
      'UPDATE beitraege SET updated_at = :at WHERE id = :id',
      {
        replacements: {
          at: `${new Date(NOW.getTime() - 30 * 60 * 1000)
            .toISOString()
            .replace('T', ' ')
            .replace('Z', '')} +00:00`,
          id: row.id,
        },
      }
    )
    // die Lease lässt sich auch ohne Veröffentlichungslauf zurücksetzen
    await (app.locals['beitraegeLease'] as () => Promise<void>)()
    expect((await Beitrag.findByPk(row.id))?.status).toBe('freigegeben')
    await job()
    expect(calls).toEqual(['instagram'])
    expect((await Beitrag.findByPk(row.id))?.status).toBe('veroeffentlicht')
    await request(api.app)
      .put('/api/beitraege/einstellungen')
      .set(tokens['inhaber'])
      .send({ kanaele: { instagram: false } })
  })

  it('Medien ohne Beitrag und ohne offenen Anlass verschwinden nach 14 Tagen', async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    )
    const upload = () =>
      request(api.app)
        .post('/api/beitraege/medien')
        .set(tokens['verkauf'])
        .set('Content-Type', 'image/png')
        .send(png)
    const old = await upload()
    const kept = await upload()
    const used = await upload()
    await BeitragAnlass.update(
      { status: 'erledigt' },
      {
        where: {
          id: [
            old.body.data.anlassId,
            kept.body.data.anlassId,
            used.body.data.anlassId,
          ],
        },
      }
    )
    await BeitragAnlass.update(
      { status: 'offen' },
      { where: { id: kept.body.data.anlassId } }
    )
    await plain({
      medien: JSON.stringify([used.body.data.medium.id]),
      status: 'verworfen',
    })
    const at = `${new Date(NOW.getTime() - 15 * 86400000)
      .toISOString()
      .replace('T', ' ')
      .replace('Z', '')} +00:00`
    await api.sequelize.query(
      'UPDATE beitrag_medien SET created_at = :at WHERE id IN (:ids)',
      {
        replacements: {
          at,
          ids: [
            old.body.data.medium.id,
            kept.body.data.medium.id,
            used.body.data.medium.id,
          ],
        },
      }
    )
    const files = (m: { datei: string }) =>
      fs.existsSync(path.join(medienDir, m.datei))
    const oldRow = await BeitragMedium.findByPk(old.body.data.medium.id)
    expect(files(oldRow as never)).toBe(true)
    const { job } = await makeApp()
    await job()
    expect(await BeitragMedium.findByPk(old.body.data.medium.id)).toBeNull()
    expect(files(oldRow as never)).toBe(false)
    expect(
      await BeitragMedium.findByPk(kept.body.data.medium.id)
    ).not.toBeNull()
    expect(
      await BeitragMedium.findByPk(used.body.data.medium.id)
    ).not.toBeNull()
  })

  it('der Medienordner wird beim Start geprüft', async () => {
    const { app } = await makeApp()
    const error = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined)
    ;(app.locals['beitraegeStartup'] as () => void)()
    expect(error).not.toHaveBeenCalled()
    const blocked = await makeApp({
      medienDir: path.join(medienDir, '..', 'test-adapter.log', 'x'),
    })
    ;(blocked.app.locals['beitraegeStartup'] as () => void)()
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('nicht beschreibbar')
    )
    error.mockRestore()
  })
})

describe('Agent-Schnittstelle ohne Token-Konfiguration', () => {
  it('antwortet 503', async () => {
    const other = await createTestAppWithoutToken()
    expect(other).toBe(503)
  })
})

async function createTestAppWithoutToken(): Promise<number> {
  const { createApp } = await import('../../src/app')
  for (const token of [null, '', 'zu-kurz']) {
    const app = createApp({
      logRequests: false,
      hq: {
        log: {
          log: () => undefined,
          warn: () => undefined,
          error: () => undefined,
        },
      },
      beitraege: { token, medienDir, testLog },
    })
    const res = await request(app)
      .get('/api/beitraege/agent/kontext')
      .set({ Authorization: `Bearer ${TOKEN}` })
    if (res.status !== 503) return res.status
    expect(res.body.error).toBe('not_configured')
  }
  return 503
}
