/**
 * TASK-102 auf der echten API (Graph API als Attrappe): Zustand der Kanäle
 * (nur Inhaber), Veröffentlichen auf Instagram/Facebook mit verständlichem
 * Fehler bei abgelaufenem Token, Tagesgrenze, Medien für Meta über die VM
 * (TASK-111 T5, VM als Attrappe).
 */
import * as fs from 'fs'
import * as path from 'path'

import request from 'supertest'
import sharp from 'sharp'

import { ExternMedien } from '../../src/services/extern-medien'
import { MetaKanaele } from '../../src/services/beitraege-kanaele'
import {
  GRAPH_VERSION,
  loadMetaConfig,
  type FetchLike,
} from '../../src/services/meta/graph'
import { bearer, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'
import { createFakeVm } from '../helpers/fakeVm'
import { makeProductsDir, removeTempDirs, tempDir } from '../helpers/hqProducts'

const TOKEN = 'test-agent-token-0123456789abcdef-xyz'
const META_TOKEN = 'EAAG-nur-fuer-tests-0123456789'
let NOW = new Date('2026-12-15T10:00:00.000Z')

let api: TestApp
let calls: string[] = []
let igBodies: URLSearchParams[] = []
/** Zeit der Adapter in Tests mit Zeitbudget (`null` = echte Uhr). */
let fakeClock: number | null = null
/** Störung der VM-Aufrufe (wirft = Netzfehler). */
let vmStoerung: ((methode: string) => void) | null = null
let containerStatus = 'FINISHED'
let fbBodies: URLSearchParams[] = []
/** Die VM als Attrappe; ihre Aufrufe landen in `calls`, damit die Reihenfolge zu Meta sichtbar ist. */
const vm = createFakeVm({
  basis: 'https://beispiel.test',
  now: () => NOW,
  log: { push: (x: string) => calls.push(x) } as string[],
  // Jeder Aufruf zur VM „dauert“ 200 s (Upload mit 3 Aufrufen = 10 min)
  nachAufruf: (req) => {
    if (fakeClock !== null && req.methode !== 'DELETE') fakeClock += 200_000
  },
})
let tokenExpired = false
let limits: { tageslimit: number }
const tokens: Record<string, Record<string, string>> = {}
const agent = () => ({ Authorization: `Bearer ${TOKEN}` })

const fetchFake: FetchLike = async (url, init) => {
  const u = new URL(url)
  const p = u.pathname.replace(`/${GRAPH_VERSION}/`, '')
  calls.push(`${init?.method ?? 'GET'} ${p}`)
  const ok = (body: unknown) => ({ status: 200, json: async () => body })
  if (tokenExpired) {
    return {
      status: 400,
      json: async () => ({ error: { code: 190, message: META_TOKEN } }),
    }
  }
  if (p === 'debug_token') {
    return ok({
      data: {
        is_valid: true,
        expires_at: Math.floor(NOW.getTime() / 1000) + 40 * 86400,
        scopes: [
          'instagram_basic',
          'instagram_content_publish',
          'pages_read_engagement',
          'pages_manage_posts',
          'pages_show_list',
        ],
        profile_id: '5555',
      },
    })
  }
  if (p === '5555_1') {
    return ok({ permalink_url: 'https://www.facebook.com/5555/posts/1' })
  }
  if (p === '1789/media') {
    igBodies.push(new URLSearchParams(String(init?.body ?? '')))
    return ok({ id: '1701' })
  }
  if (p === '5555/videos') {
    fbBodies.push(new URLSearchParams(String(init?.body ?? '')))
    return ok({ id: 'v1' })
  }
  if (p === 'v1') {
    return ok({ permalink_url: 'https://www.facebook.com/5555/videos/1' })
  }
  if (p === '1701') return ok({ status_code: containerStatus })
  if (p === '1789/media_publish') return ok({ id: 'm1' })
  if (p === 'm1') return ok({ permalink: 'https://www.instagram.com/p/test/' })
  if (p === '5555/feed') return ok({ id: '5555_1' })
  return ok({})
}

beforeAll(async () => {
  const productsDir = makeProductsDir()
  const dir = tempDir('beitraege-kanaele-')
  const tokenFile = path.join(dir, 'meta-token')
  fs.writeFileSync(tokenFile, META_TOKEN, { mode: 0o640 })
  const secretFile = path.join(dir, 'app-secret')
  fs.writeFileSync(secretFile, 'app-geheimnis-nur-fuer-tests', { mode: 0o640 })
  const meta = new MetaKanaele({
    config: loadMetaConfig({
      META_TOKEN_FILE: tokenFile,
      IG_USER_ID: '1789',
      FB_PAGE_ID: '5555',
      META_APP_ID: '42',
      META_APP_SECRET_FILE: secretFile,
      BEITRAEGE_TAGESLIMIT: '2',
    }),
    fetch: fetchFake,
    now: () => NOW,
    pollMs: 0,
    sleep: async () => undefined,
  })
  limits = meta.client.cfg
  // Link-Baustein mit https-Basis, damit Instagram einen Link bekommt
  const withBase = new MetaKanaele({
    config: meta.client.cfg,
    fetch: fetchFake,
    now: () => NOW,
    pollMs: 1000,
    clock: () => fakeClock ?? Date.now(),
    sleep: async (ms: number) => {
      if (fakeClock !== null) fakeClock += ms
    },
    extern: new ExternMedien({
      basisUrl: 'https://beispiel.test',
      transport: (r) => {
        vmStoerung?.(r.methode)
        return vm.transport(r)
      },
      now: () => NOW,
      sleep: async () => undefined,
    }),
  })
  api = await createTestApp({
    app: {
      extern: { enabled: true },
      hqProducts: { productsDir, writeDir: null },
      preorders: { productsDir, now: () => NOW },
      beitraege: {
        token: TOKEN,
        medienDir: path.join(dir, 'medien'),
        testLog: path.join(dir, 'test.log'),
        meta: withBase,
        now: () => NOW,
      },
    },
  })
  for (const role of ['inhaber', 'verkauf'] as const) {
    tokens[role] = bearer(await sessionFor(api.app, `test.${role}`, role))
  }
  await request(api.app)
    .put('/api/beitraege/einstellungen')
    .set(tokens['inhaber'])
    .send({ kanaele: { instagram: true, facebook: true } })
})

afterAll(async () => {
  await api.close()
  removeTempDirs()
})

const runJob = () => (api.app.locals['beitraegeJob'] as () => Promise<number>)()

async function upload(
  width = 800,
  height = 600
): Promise<{ id: number; url: string }> {
  const img = await sharp({
    create: { width, height, channels: 3, background: '#b58' },
  })
    .jpeg()
    .toBuffer()
  const res = await request(api.app)
    .post('/api/beitraege/medien')
    .set(tokens['verkauf'])
    .set('Content-Type', 'image/jpeg')
    .send(img)
  expect(res.status).toBe(201)
  return res.body.data.medium
}

async function publish(kanaele: string[], medien: number[] = []) {
  const texte = Object.fromEntries(kanaele.map((k) => [k, `Text für ${k}`]))
  const d = await request(api.app)
    .post('/api/beitraege/agent/entwuerfe')
    .set(agent())
    .send({ art: 'sonstiges', texte, kanaele, medien })
  expect(d.status).toBe(201)
  const id = d.body.data.id as number
  expect(
    (
      await request(api.app)
        .post(`/api/beitraege/${id}/freigeben`)
        .set(tokens['inhaber'])
    ).status
  ).toBe(200)
  await runJob()
  const res = await request(api.app)
    .get(`/api/beitraege/${id}`)
    .set(tokens['verkauf'])
  return res.body.data
}

describe('Kanal-Zustand', () => {
  it('nur der Inhaber sieht ihn', async () => {
    expect(
      (
        await request(api.app)
          .get('/api/beitraege/kanaele-status')
          .set(tokens['verkauf'])
      ).status
    ).toBe(403)
    expect(
      (await request(api.app).get('/api/beitraege/kanaele-status')).status
    ).toBe(401)
  })

  it('WhatsApp von Hand, Instagram und Facebook mit Ablaufdatum', async () => {
    const res = await request(api.app)
      .get('/api/beitraege/kanaele-status?neu=1')
      .set(tokens['inhaber'])
    expect(res.status).toBe(200)
    const by = Object.fromEntries(
      res.body.data.map((k: { kanal: string }) => [k.kanal, k])
    )
    expect(by.whatsapp.zustand).toBe('manuell')
    expect(by.instagram).toMatchObject({
      zustand: 'verbunden',
      eingeschaltet: true,
    })
    expect(by.instagram.text).toContain('24.01.2027')
    expect(JSON.stringify(res.body)).not.toContain(META_TOKEN)
  })

  it('C5: „neu prüfen“ höchstens einmal je Minute (429), ohne ?neu bleibt der Merker', async () => {
    const again = await request(api.app)
      .get('/api/beitraege/kanaele-status?neu=1')
      .set(tokens['inhaber'])
    expect(again.status).toBe(429)
    expect(again.body.error).toBe('zu_oft')
    const cached = await request(api.app)
      .get('/api/beitraege/kanaele-status')
      .set(tokens['inhaber'])
    expect(cached.status).toBe(200)
    NOW = new Date(NOW.getTime() + 61000)
    const later = await request(api.app)
      .get('/api/beitraege/kanaele-status?neu=1')
      .set(tokens['inhaber'])
    expect(later.status).toBe(200)
  })
})

describe('Veröffentlichen', () => {
  it('Instagram mit Foto, Facebook als Text', async () => {
    const m = await upload()
    calls = []
    const ig = await publish(['instagram'], [m.id])
    expect(ig.status).toBe('veroeffentlicht')
    expect(ig.ergebnisse.instagram).toMatchObject({
      ok: true,
      link: 'https://www.instagram.com/p/test/',
    })
    const fb = await publish(['facebook'])
    expect(fb.ergebnisse.facebook.link).toBe(
      'https://www.facebook.com/5555/posts/1'
    )
    expect(calls).toContain('POST 1789/media_publish')
    expect(calls).toContain('POST 5555/feed')
  })

  it('Tagesgrenze je Kanal (hier 2): der dritte Beitrag wartet mit Fehlertext', async () => {
    const m = await upload()
    const second = await publish(['instagram'], [m.id])
    expect(second.status).toBe('veroeffentlicht')
    const third = await publish(['instagram'], [m.id])
    expect(third.status).toBe('fehler')
    expect(third.ergebnisse.instagram.fehler).toMatch(/Tagesgrenze/)
    // nach 24 Stunden wieder frei
    const before = NOW
    NOW = new Date(NOW.getTime() + 25 * 3600 * 1000)
    const retry = await request(api.app)
      .post(`/api/beitraege/${third.id}/erneut`)
      .set(tokens['inhaber'])
    expect(retry.status).toBe(200)
    await runJob()
    const again = await request(api.app)
      .get(`/api/beitraege/${third.id}`)
      .set(tokens['verkauf'])
    expect(again.body.data.status).toBe('veroeffentlicht')
    NOW = before // Sitzungen gelten nur bis zur echten Uhr
    limits.tageslimit = 50 // die Tests danach sind keine Grenz-Tests
  })

  it('Token abgelaufen (190): Fehler mit Hinweis „Token erneuern“, nie das Token', async () => {
    tokenExpired = true
    NOW = new Date(NOW.getTime() + 61000)
    try {
      const res = await publish(['facebook'])
      expect(res.status).toBe('fehler')
      expect(res.ergebnisse.facebook.fehler).toMatch(/Token erneuern/)
      expect(res.ergebnisse.facebook.tokenErneuern).toBe(true)
      expect(JSON.stringify(res)).not.toContain(META_TOKEN)
      const st = await request(api.app)
        .get('/api/beitraege/kanaele-status?neu=1')
        .set(tokens['inhaber'])
      const fb = st.body.data.find(
        (k: { kanal: string }) => k.kanal === 'facebook'
      )
      expect(fb.zustand).toBe('abgelaufen')
    } finally {
      tokenExpired = false
    }
  })
})

function mp4(seconds = 12, brand = 'isom'): Buffer {
  const ftyp = Buffer.concat([
    Buffer.from([0, 0, 0, 16]),
    Buffer.from(`ftyp${brand}`, 'latin1'),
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

async function uploadVideo(mov = false): Promise<{ id: number }> {
  const res = await request(api.app)
    .post('/api/beitraege/medien')
    .set(tokens['verkauf'])
    .set('Content-Type', mov ? 'video/quicktime' : 'video/mp4')
    .send(mov ? mp4(12, 'qt  ') : mp4())
  expect(res.status).toBe(201)
  return res.body.data.medium
}

async function draft(
  medien: number[],
  art = 'sonstiges',
  kanaele = ['instagram']
) {
  const d = await request(api.app)
    .post('/api/beitraege/agent/entwuerfe')
    .set(agent())
    .send({
      art,
      texte: Object.fromEntries(kanaele.map((k) => [k, 'Text'])),
      kanaele,
      medien,
    })
  expect(d.status).toBe(201)
  return d.body.data.id as number
}

async function freigeben(id: number) {
  await request(api.app)
    .post(`/api/beitraege/${id}/freigeben`)
    .set(tokens['inhaber'])
  await runJob()
  return (
    await request(api.app).get(`/api/beitraege/${id}`).set(tokens['verkauf'])
  ).body.data
}

describe('Medien über die VM und Bilder für Instagram (TASK-111 T5)', () => {
  beforeEach(() => {
    limits.tageslimit = 50
    calls = []
    igBodies = []
    fbBodies = []
    vm.verlauf.length = 0
    vm.aufrufe.length = 0
  })

  it('Instagram-Bild: Upload der Feed-Variante vor dem Container, DELETE direkt nach FINISHED, vor media_publish', async () => {
    const m = await upload()
    const id = await draft([m.id])
    // Entwurf und Freigabe laden nichts hoch: erst das Veröffentlichen
    expect(vm.aufrufe).toHaveLength(0)
    const beitrag = await freigeben(id)
    expect(beitrag.ergebnisse.instagram.ok).toBe(true)
    const vmCalls = calls.filter((c) => c.startsWith('VM'))
    expect(vmCalls).toEqual([
      'VM anlegen',
      'VM teil 0',
      'VM fertig',
      'VM löschen',
    ])
    const reihenfolge = calls.filter((c) =>
      /^(VM |POST 1789\/media|GET 1701)/.test(c)
    )
    expect(reihenfolge).toEqual([
      'VM anlegen',
      'VM teil 0',
      'VM fertig',
      'POST 1789/media',
      'GET 1701',
      'VM löschen',
      'POST 1789/media_publish',
    ])
    expect(calls.indexOf('VM löschen')).toBeLessThan(
      calls.indexOf('POST 1789/media_publish')
    )
    // Meta bekommt die URL der VM, nie eine Adresse der Box
    expect(igBodies[0].get('image_url')).toBe(vm.verlauf[0].url)
    expect(vm.verlauf[0].url).toMatch(
      /^https:\/\/beispiel\.test\/api\/extern\/medien\/[A-Za-z0-9_-]{43}$/
    )
    expect(vm.dateien.size).toBe(0)
  })

  it('B1/B2: hochgeladen wird die fertige Variante (Feed: höchstens 1440 px, 4:5 bis 1,91:1, sRGB; Story 1080x1920), das Original bleibt', async () => {
    const wide = await upload(2400, 400) // 6:1
    const tall = await upload(600, 1800) // 1:3
    const id = await draft([wide.id, tall.id])
    await freigeben(id)
    expect(vm.verlauf).toHaveLength(2)
    const m1 = await sharp(vm.verlauf[0].bytes).metadata()
    expect(m1.format).toBe('jpeg')
    expect(m1.width).toBeLessThanOrEqual(1440)
    expect((m1.width as number) / (m1.height as number)).toBeLessThanOrEqual(
      1.915
    )
    expect(m1.space).toBe('srgb')
    const m2 = await sharp(vm.verlauf[1].bytes).metadata()
    expect((m2.width as number) / (m2.height as number)).toBeGreaterThanOrEqual(
      0.795
    )
    // Story: eigene Variante
    vm.verlauf.length = 0
    const s = await draft([tall.id], 'story')
    await freigeben(s)
    const m3 = await sharp(vm.verlauf[0].bytes).metadata()
    expect([m3.width, m3.height]).toEqual([1080, 1920])
  })

  it('Instagram-MOV (video/quicktime): wird zur VM hochgeladen und als Reel angelegt', async () => {
    const v = await uploadVideo(true)
    const id = await draft([v.id])
    const beitrag = await freigeben(id)
    expect(beitrag.ergebnisse.instagram.ok).toBe(true)
    expect(vm.verlauf[0].mime).toBe('video/quicktime')
    expect(igBodies[0].get('media_type')).toBe('REELS')
    expect(igBodies[0].get('video_url')).toBe(vm.verlauf[0].url)
    expect(calls.indexOf('VM löschen')).toBeLessThan(
      calls.indexOf('POST 1789/media_publish')
    )
  })

  it('Facebook-Video geht direkt als Datei an Meta - die VM wird nicht angefasst, auch ein MOV nicht', async () => {
    for (const mov of [false, true]) {
      calls.length = 0
      const v = await uploadVideo(mov)
      const id = await draft([v.id], 'sonstiges', ['facebook'])
      const beitrag = await freigeben(id)
      expect(beitrag.ergebnisse.facebook.ok).toBe(true)
      expect(calls).toContain('POST 5555/videos')
      expect(vm.aufrufe).toHaveLength(0)
    }
  })

  it('Facebook-Video veröffentlicht auch bei ausgefallener VM', async () => {
    vmStoerung = () => {
      throw new Error('VM aus')
    }
    try {
      const v = await uploadVideo()
      const id = await draft([v.id], 'sonstiges', ['facebook'])
      const beitrag = await freigeben(id)
      expect(beitrag.ergebnisse.facebook.ok).toBe(true)
    } finally {
      vmStoerung = null
    }
  })

  it('Facebook-Foto geht als Datei an Meta, die VM wird nicht angefasst', async () => {
    const m = await upload()
    const id = await draft([m.id], 'sonstiges', ['facebook'])
    await freigeben(id)
    expect(vm.aufrufe).toHaveLength(0)
  })

  it('Fehler vor Meta (VM antwortet nicht): Beitrag „fehler“ mit festem Text, nichts bei Meta, nichts auf der VM', async () => {
    const m = await upload()
    const id = await draft([m.id])
    vmStoerung = (methode) => {
      if (methode === 'PUT') throw new Error('Netz')
    }
    try {
      const beitrag = await freigeben(id)
      expect(beitrag.status).toBe('fehler')
      expect(beitrag.ergebnisse.instagram.fehler).toMatch(/öffentliche Server/)
      expect(calls).not.toContain('POST 1789/media')
      // höchstens ein angefangener Upload ohne Link (die VM räumt ihn nach einer Stunde auf)
      expect([...vm.dateien.values()].some((d) => d.url)).toBe(false)
    } finally {
      vmStoerung = null
    }
  })

  it('Upload-Zeit zählt nicht ins Zeitbudget des Adapters (90 s): 10 Minuten Upload, trotzdem veröffentlicht', async () => {
    const m = await upload()
    const id = await draft([m.id])
    fakeClock = 0
    try {
      const beitrag = await freigeben(id)
      expect(JSON.stringify(beitrag.ergebnisse.instagram)).toContain(
        '"ok":true'
      )
      // mindestens zwei Aufrufe zur VM zu je 200 s: weit über den 90 s des Adapters
      expect(fakeClock).toBeGreaterThanOrEqual(400_000)
      expect(calls).toContain('POST 1789/media_publish')
    } finally {
      fakeClock = null
    }
  })

  it('Container noch nicht FINISHED: die Datei bleibt (Meta holt sie vielleicht noch); die Wiederholung lädt nicht neu hoch und löscht nach FINISHED', async () => {
    const m = await upload()
    const id = await draft([m.id])
    containerStatus = 'IN_PROGRESS'
    fakeClock = 0
    try {
      const erster = await freigeben(id)
      expect(erster.status).toBe('fehler')
      expect(erster.ergebnisse.instagram.zustand.containerId).toBe('1701')
      expect(calls).not.toContain('VM löschen')
      expect(vm.dateien.size).toBe(1)
      // die VM-ID steht im Kanalzustand, damit die Wiederholung die Datei löschen kann
      expect(
        Object.values(erster.ergebnisse.instagram.zustand.vmMedien)
      ).toEqual([[...vm.dateien.keys()][0]])
      containerStatus = 'FINISHED'
      calls.length = 0
      const retry = await request(api.app)
        .post(`/api/beitraege/${id}/erneut`)
        .set(tokens['inhaber'])
      expect(retry.status).toBe(200)
      await runJob()
      const zweiter = (
        await request(api.app)
          .get(`/api/beitraege/${id}`)
          .set(tokens['verkauf'])
      ).body.data
      expect(JSON.stringify(zweiter.ergebnisse.instagram)).toContain(
        '"ok":true'
      )
      // der Container ist angelegt: keine neue Datei, kein neuer Container
      expect(calls).not.toContain('VM anlegen')
      expect(calls).not.toContain('POST 1789/media')
      expect(calls).toContain('POST 1789/media_publish')
      // nach FINISHED der Wiederholung: die Datei ist von der VM gelöscht (vor media_publish)
      expect(calls).toContain('VM löschen')
      expect(calls.indexOf('VM löschen')).toBeLessThan(
        calls.indexOf('POST 1789/media_publish')
      )
      expect(vm.dateien.size).toBe(0)
    } finally {
      containerStatus = 'FINISHED'
      fakeClock = null
    }
  })

  it('Container nicht verarbeitbar (ERROR): endgültiger Fehler, die Datei wird sofort gelöscht', async () => {
    const m = await upload()
    const id = await draft([m.id])
    containerStatus = 'ERROR'
    try {
      const beitrag = await freigeben(id)
      expect(beitrag.status).toBe('fehler')
      expect(calls).toContain('VM löschen')
      expect(vm.dateien.size).toBe(0)
    } finally {
      containerStatus = 'FINISHED'
    }
  })

  it('Der alte Medien-Link der Box gibt es nicht mehr: /api/extern/medien/<token> antwortet 404', async () => {
    const res = await request(api.app).get('/api/extern/medien/irgendwas.abc')
    expect(res.status).toBe(404)
  })
})
