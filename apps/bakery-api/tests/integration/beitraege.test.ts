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

import { AuditLog } from '../../src/models'
import { bearer, sessionFor } from '../helpers/auth'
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
      beitraege: { token: TOKEN, medienDir, testLog },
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
  expect(res.status).toBe(201)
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
    ])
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

describe('Freigabe nicht nötig', () => {
  it('laut Einstellung des Inhabers gilt der Entwurf sofort als freigegeben - ohne Person', async () => {
    await request(api.app)
      .put('/api/beitraege/einstellungen')
      .set(tokens['inhaber'])
      .send({ freigabeNoetig: { story: false } })
    const story = await request(api.app)
      .post('/api/beitraege/agent/entwuerfe')
      .set(agent())
      .send({ art: 'story', texte: { whatsapp: 'Story ohne Freigabe.' } })
    expect(story.body.data.status).toBe('freigegeben')
    expect(story.body.data.freigabeAutomatisch).toBe(true)
    expect(story.body.data.freigegebenVon).toBeNull()
    // andere Arten bleiben Entwürfe
    expect((await newDraft()).status).toBe('entwurf')
    await request(api.app)
      .put('/api/beitraege/einstellungen')
      .set(tokens['inhaber'])
      .send({ freigabeNoetig: { story: true } })
    await runJob()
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
      notiz: 'Brote frisch',
    })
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
    await act(draft.id, 'freigeben')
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
    await act(draft.id, 'freigeben')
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
