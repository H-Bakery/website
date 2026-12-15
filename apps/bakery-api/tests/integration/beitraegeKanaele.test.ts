/**
 * TASK-102 auf der echten API (Graph API als Attrappe): Zustand der Kanäle
 * (nur Inhaber), Veröffentlichen auf Instagram/Facebook mit verständlichem
 * Fehler bei abgelaufenem Token, Tagesgrenze, öffentlicher Medien-Link.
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
import { makeProductsDir, removeTempDirs, tempDir } from '../helpers/hqProducts'

const TOKEN = 'test-agent-token-0123456789abcdef-xyz'
const META_TOKEN = 'EAAG-nur-fuer-tests-0123456789'
let NOW = new Date('2026-12-15T10:00:00.000Z')

let api: TestApp
let calls: string[] = []
let tokenExpired = false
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
      },
    })
  }
  if (p === '1789/media') return ok({ id: 'c1' })
  if (p === 'c1') return ok({ status_code: 'FINISHED' })
  if (p === '1789/media_publish') return ok({ id: 'm1' })
  if (p === 'm1') return ok({ permalink: 'https://www.instagram.com/p/test/' })
  if (p === '5555/feed') return ok({ id: '5555_1' })
  return ok({})
}

beforeAll(async () => {
  const productsDir = makeProductsDir()
  const dir = tempDir('beitraege-kanaele-')
  const tokenFile = path.join(dir, 'meta-token')
  fs.writeFileSync(tokenFile, META_TOKEN)
  const meta = new MetaKanaele({
    config: loadMetaConfig({
      META_TOKEN_FILE: tokenFile,
      IG_USER_ID: '1789',
      FB_PAGE_ID: '5555',
      BEITRAEGE_TAGESLIMIT: '2',
    }),
    fetch: fetchFake,
    now: () => NOW,
    pollMs: 0,
    sleep: async () => undefined,
  })
  // Link-Baustein mit https-Basis, damit Instagram einen Link bekommt
  const withBase = new MetaKanaele({
    config: meta.client.cfg,
    fetch: fetchFake,
    now: () => NOW,
    pollMs: 0,
    sleep: async () => undefined,
    extern: new ExternMedien({
      secret: 'k'.repeat(40),
      basisUrl: 'https://beispiel.test',
      now: () => NOW,
    }),
  })
  api = await createTestApp({
    app: {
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

async function upload(): Promise<{ id: number; url: string }> {
  const img = await sharp({
    create: { width: 40, height: 30, channels: 3, background: '#b58' },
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
        .set(tokens['verkauf'])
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
    expect(fb.ergebnisse.facebook.link).toBe('https://www.facebook.com/5555_1')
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
    NOW = new Date(NOW.getTime() + 25 * 3600 * 1000)
    const retry = await request(api.app)
      .post(`/api/beitraege/${third.id}/erneut`)
      .set(tokens['verkauf'])
    expect(retry.status).toBe(200)
    await runJob()
    const again = await request(api.app)
      .get(`/api/beitraege/${third.id}`)
      .set(tokens['verkauf'])
    expect(again.body.data.status).toBe('veroeffentlicht')
  })

  it('Token abgelaufen (190): Fehler mit Hinweis „Token erneuern“, nie das Token', async () => {
    tokenExpired = true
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

describe('Öffentlicher Medien-Link', () => {
  it('liefert genau diese Datei ohne Sitzung; falscher/abgelaufener Token → 404', async () => {
    const m = await upload()
    const e = new ExternMedien({
      secret: 'k'.repeat(40),
      basisUrl: 'https://beispiel.test',
      now: () => NOW,
    })
    const token = e.oeffentlicheMedienUrl(m.id)!.split('/').pop()!
    const ok = await request(api.app).get(`/api/extern/medien/${token}`)
    expect(ok.status).toBe(200)
    expect(ok.headers['content-type']).toMatch(/image\/jpeg/)
    expect(ok.headers['x-content-type-options']).toBe('nosniff')
    const other = e.token(m.id + 999)
    expect(
      (await request(api.app).get(`/api/extern/medien/${other}`)).status
    ).toBe(404)
    expect(
      (await request(api.app).get('/api/extern/medien/murks')).status
    ).toBe(404)
    const late = new ExternMedien({
      secret: 'k'.repeat(40),
      basisUrl: 'https://beispiel.test',
      now: () => new Date(NOW.getTime() - 2 * 3600 * 1000),
    }).token(m.id)
    expect(
      (await request(api.app).get(`/api/extern/medien/${late}`)).status
    ).toBe(404)
  })
})
