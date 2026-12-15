/**
 * TASK-102: Instagram-/Facebook-Adapter, Graph-Fehler, Token-Prüfung und die
 * signierten Medien-Links - gegen eine Attrappe der Graph API (`fetch`
 * eingespritzt, nie Netz, nie ein echtes Token).
 */
import * as fs from 'fs'
import * as path from 'path'

import {
  createFacebookAdapter,
  createInstagramAdapter,
} from '../../src/services/beitraege-meta.adapter'
import { MetaKanaele } from '../../src/services/beitraege-kanaele'
import { ExternMedien } from '../../src/services/extern-medien'
import {
  ChannelError,
  GRAPH_VERSION,
  GraphClient,
  loadMetaConfig,
  mapGraphError,
  type FetchLike,
} from '../../src/services/meta/graph'
import { removeTempDirs, tempDir } from '../helpers/hqProducts'

afterAll(() => removeTempDirs())

const SECRET_TOKEN = 'EAAG-geheimes-test-token-0123456789'
const NOW = new Date('2026-12-16T10:00:00Z')

interface Call {
  method: string
  url: string
  headers: Record<string, string>
  body: string | FormData | undefined
}

/** Attrappe: Antworten je „METHODE pfad“ (Version und Host abgeschnitten). */
function fake(
  routes: Record<string, unknown | unknown[]>,
  status = 200
): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = []
  const queues: Record<string, unknown[]> = {}
  for (const [k, v] of Object.entries(routes)) {
    queues[k] = Array.isArray(v) ? [...v] : [v]
  }
  const impl: FetchLike = async (url, init) => {
    calls.push({
      method: init?.method ?? 'GET',
      url,
      headers: init?.headers ?? {},
      body: init?.body,
    })
    const u = new URL(url)
    const key = `${init?.method ?? 'GET'} ${u.pathname.replace(
      `/${GRAPH_VERSION}/`,
      ''
    )}`
    const q = queues[key]
    if (!q) return { status: 404, json: async () => ({ error: { code: 100 } }) }
    const next = q.length > 1 ? q.shift() : q[0]
    const isErr =
      next && typeof next === 'object' && 'error' in (next as object)
    return { status: isErr ? 400 : status, json: async () => next }
  }
  return { fetch: impl, calls }
}

function setup(extra: Record<string, string | undefined> = {}) {
  const dir = tempDir('meta-')
  const tokenFile = path.join(dir, 'token')
  fs.writeFileSync(tokenFile, `${SECRET_TOKEN}\n`)
  const config = loadMetaConfig({
    META_TOKEN_FILE: tokenFile,
    IG_USER_ID: '1789',
    FB_PAGE_ID: '5555',
    ...extra,
  })
  return { dir, config }
}

const bild = (id: number, dir = '/nix') => ({
  id,
  typ: 'bild',
  mime: 'image/jpeg',
  pfad: path.join(dir, `${id}.jpg`),
})
const video = (id: number) => ({
  id,
  typ: 'video',
  mime: 'video/mp4',
  pfad: `/nix/${id}.mp4`,
})
const input = (
  medien: ReturnType<typeof bild>[],
  extra: Record<string, unknown> = {}
) => ({
  beitragId: 7,
  art: 'angebot',
  kanal: 'instagram',
  text: 'Frisch: Brot des Tages',
  medien,
  ...extra,
})
const extern = new ExternMedien({
  secret: 'x'.repeat(40),
  basisUrl: 'https://beispiel.test',
  now: () => NOW,
})
const noSleep = { pollMs: 0, sleep: async () => undefined }

describe('Konfiguration', () => {
  it('Standardgrenze 6, Unsinn fällt zurück', () => {
    expect(loadMetaConfig({}).tageslimit).toBe(6)
    expect(loadMetaConfig({ BEITRAEGE_TAGESLIMIT: '3' }).tageslimit).toBe(3)
    expect(loadMetaConfig({ BEITRAEGE_TAGESLIMIT: 'x' }).tageslimit).toBe(6)
    expect(GRAPH_VERSION).toMatch(/^v\d+\.\d+$/)
  })
})

describe('Fehlerübersetzung', () => {
  it('Code 190 → Token erneuern; Meta-Text wird nie weitergegeben', () => {
    const e = mapGraphError(400, {
      error: { code: 190, message: `Token ${SECRET_TOKEN} expired` },
    })
    expect(e.kind).toBe('token')
    expect(e.userMessage).toMatch(/Token erneuern/)
    expect(e.userMessage).not.toContain(SECRET_TOKEN)
  })
  it('Rechte, Limit, unbekannt', () => {
    expect(mapGraphError(400, { error: { code: 10 } }).kind).toBe('rechte')
    expect(mapGraphError(400, { error: { code: 200 } }).kind).toBe('rechte')
    expect(mapGraphError(400, { error: { code: 4 } }).kind).toBe('limit')
    const o = mapGraphError(500, { error: { code: 2, message: 'geheim' } })
    expect(o.userMessage).toContain('Code 2')
    expect(o.userMessage).not.toContain('geheim')
  })
})

describe('GraphClient', () => {
  it('Token nur im Authorization-Header, nie in der URL; Version in der URL', async () => {
    const { config } = setup()
    const f = fake({ 'POST 1789/media': { id: '101' } })
    const client = new GraphClient(config, f.fetch)
    await client.call('POST', '1789/media', { caption: 'Hallo' })
    expect(f.calls[0].url).toBe(
      `https://graph.facebook.com/${GRAPH_VERSION}/1789/media`
    )
    expect(f.calls[0].url).not.toContain(SECRET_TOKEN)
    expect(f.calls[0].headers['Authorization']).toBe(`Bearer ${SECRET_TOKEN}`)
  })
  it('ohne Token-Datei: „Nicht eingerichtet“', async () => {
    const client = new GraphClient(loadMetaConfig({}), fake({}).fetch)
    await expect(client.call('GET', 'x')).rejects.toMatchObject({
      kind: 'konfiguration',
    })
  })
  it('Netzfehler → verständlicher Text ohne Token', async () => {
    const { config } = setup()
    const client = new GraphClient(config, async () => {
      throw new Error(`boom ${SECRET_TOKEN}`)
    })
    const err = await client.call('GET', 'x').catch((e) => e)
    expect(err).toBeInstanceOf(ChannelError)
    expect(err.userMessage).not.toContain(SECRET_TOKEN)
  })
})

describe('Instagram', () => {
  it('Feed-Bild: Container → Status → veröffentlichen, Link zurück', async () => {
    const { config } = setup()
    const f = fake({
      'POST 1789/media': { id: '101' },
      'GET 101': [{ status_code: 'IN_PROGRESS' }, { status_code: 'FINISHED' }],
      'POST 1789/media_publish': { id: '99' },
      'GET 99': { permalink: 'https://www.instagram.com/p/abc/' },
    })
    const a = createInstagramAdapter(
      new GraphClient(config, f.fetch),
      extern,
      noSleep
    )
    const out = await a.publish(input([bild(3)]))
    expect(out.link).toBe('https://www.instagram.com/p/abc/')
    const create = f.calls[0]
    const form = new URLSearchParams(create.body as string)
    expect(form.get('image_url')).toMatch(
      /^https:\/\/beispiel\.test\/api\/extern\/medien\/.+\..+$/
    )
    expect(form.get('caption')).toBe('Frisch: Brot des Tages')
    expect(f.calls.filter((c) => c.url.includes('/101'))).toHaveLength(2)
    expect(JSON.stringify(f.calls.map((c) => c.url))).not.toContain(
      SECRET_TOKEN
    )
  })

  it('Video → Reel, Story-Art → STORIES ohne Beschriftung', async () => {
    const { config } = setup()
    const f = fake({
      'POST 1789/media': { id: '101' },
      'GET 101': { status_code: 'FINISHED' },
      'POST 1789/media_publish': { id: '99' },
      'GET 99': {},
    })
    const a = createInstagramAdapter(
      new GraphClient(config, f.fetch),
      extern,
      noSleep
    )
    await a.publish(input([video(4)]))
    expect(
      new URLSearchParams(f.calls[0].body as string).get('media_type')
    ).toBe('REELS')
    f.calls.length = 0
    await a.publish(input([bild(5)], { beitragId: 8, art: 'story' }))
    const s = new URLSearchParams(f.calls[0].body as string)
    expect(s.get('media_type')).toBe('STORIES')
    expect(s.get('caption')).toBeNull()
  })

  it('mehrere Bilder → Karussell', async () => {
    const { config } = setup()
    const f = fake({
      'POST 1789/media': [{ id: '11' }, { id: '12' }, { id: '13' }],
      'GET 11': { status_code: 'FINISHED' },
      'GET 12': { status_code: 'FINISHED' },
      'GET 13': { status_code: 'FINISHED' },
      'POST 1789/media_publish': { id: '99' },
      'GET 99': {},
    })
    const a = createInstagramAdapter(
      new GraphClient(config, f.fetch),
      extern,
      noSleep
    )
    await a.publish(input([bild(1), bild(2)]))
    const car = new URLSearchParams(
      f.calls.filter((c) => c.method === 'POST')[2].body as string
    )
    expect(car.get('media_type')).toBe('CAROUSEL')
    expect(car.get('children')).toBe('11,12')
  })

  it('ohne öffentlichen Zugang: „öffentlicher Zugang fehlt“, nichts wird gepostet', async () => {
    const { config } = setup()
    const f = fake({})
    const a = createInstagramAdapter(
      new GraphClient(config, f.fetch),
      new ExternMedien({ basisUrl: '' }),
      noSleep
    )
    const err = await a.publish(input([bild(1)])).catch((e) => e)
    expect(err.userMessage).toMatch(/Öffentlicher Zugang fehlt/)
    expect(f.calls).toHaveLength(0)
  })

  it('ohne Medium, nicht eingerichtet, Verarbeitungsfehler, Token abgelaufen', async () => {
    const { config } = setup()
    const f = fake({})
    const c = new GraphClient(config, f.fetch)
    const a = createInstagramAdapter(c, extern, noSleep)
    await expect(a.publish(input([]))).rejects.toMatchObject({ kind: 'medium' })
    await expect(
      createInstagramAdapter(
        new GraphClient(loadMetaConfig({}), f.fetch),
        extern
      ).publish(input([bild(1)]))
    ).rejects.toMatchObject({ kind: 'konfiguration' })

    const bad = fake({
      'POST 1789/media': { id: '101' },
      'GET 101': { status_code: 'ERROR' },
    })
    await expect(
      createInstagramAdapter(
        new GraphClient(config, bad.fetch),
        extern,
        noSleep
      ).publish(input([bild(1)]))
    ).rejects.toMatchObject({ kind: 'medium' })

    const expired = fake({
      'POST 1789/media': { error: { code: 190, message: 'expired' } },
    })
    const err = await createInstagramAdapter(
      new GraphClient(config, expired.fetch),
      extern,
      noSleep
    )
      .publish(input([bild(1)]))
      .catch((e) => e)
    expect(err.kind).toBe('token')
    expect(err.userMessage).toMatch(/Token erneuern/)
  })

  it('Wiederholung macht mit dem gespeicherten Container weiter (auch nach Neustart)', async () => {
    const { config } = setup()
    const f = fake({
      'POST 1789/media': { id: '111' },
      'GET 111': { status_code: 'FINISHED' },
      'POST 1789/media_publish': [{ error: { code: 2 } }, { id: '222' }],
      'GET 222': { permalink: 'https://www.instagram.com/p/x/' },
    })
    const mk = () =>
      createInstagramAdapter(new GraphClient(config, f.fetch), extern, noSleep)
    const err = await mk()
      .publish(input([bild(1)]))
      .catch((e) => e)
    expect(err).toBeInstanceOf(ChannelError)
    expect(err.zustand).toEqual({ containerId: '111' })
    // neuer Adapter (= neuer Prozess), Zustand aus dem Kanalergebnis
    const out = await mk().publish(
      input([bild(1)], { fortsetzen: err.zustand })
    )
    expect(out.link).toBe('https://www.instagram.com/p/x/')
    expect(f.calls.filter((c) => c.url.endsWith('1789/media'))).toHaveLength(1)
  })

  it('Video noch in Verarbeitung: nach dem Zeitbudget Fehler mit Container, „erneut“ geht weiter', async () => {
    const { config } = setup()
    let t = 0
    const f = fake({
      'POST 1789/media': { id: '333' },
      'GET 333': [
        { status_code: 'IN_PROGRESS' },
        { status_code: 'IN_PROGRESS' },
        { status_code: 'IN_PROGRESS' },
        { status_code: 'FINISHED' },
      ],
      'POST 1789/media_publish': { id: '444' },
      'GET 444': {},
    })
    const opts = {
      pollMs: 30000,
      budgetMs: 90000,
      clock: () => t,
      sleep: async (ms: number) => {
        t += ms
      },
    }
    const a = createInstagramAdapter(
      new GraphClient(config, f.fetch),
      extern,
      opts
    )
    const err = await a.publish(input([video(4)])).catch((e) => e)
    expect(err.userMessage).toMatch(/verarbeitet das Medium noch/)
    expect(err.zustand).toEqual({ containerId: '333' })
    expect(t).toBeLessThan(120000)
    t = 0
    await a.publish(input([video(4)], { fortsetzen: err.zustand }))
    expect(f.calls.filter((c) => c.url.endsWith('1789/media'))).toHaveLength(1)
    expect(f.calls.some((c) => c.url.includes('media_publish'))).toBe(true)
  })

  it('toter Container (ERROR) wird nicht weiterverwendet', async () => {
    const { config } = setup()
    const f = fake({
      'POST 1789/media': { id: '555' },
      'GET 555': { status_code: 'ERROR' },
    })
    const err = await createInstagramAdapter(
      new GraphClient(config, f.fetch),
      extern,
      noSleep
    )
      .publish(input([bild(1)]))
      .catch((e) => e)
    expect(err.kind).toBe('medium')
    expect(err.zustand).toEqual({})
  })

  it('Container schon PUBLISHED → kein zweites media_publish', async () => {
    const { config } = setup()
    const f = fake({
      'POST 1789/media': { id: '101' },
      'GET 101': { status_code: 'PUBLISHED' },
    })
    const a = createInstagramAdapter(
      new GraphClient(config, f.fetch),
      extern,
      noSleep
    )
    await a.publish(input([bild(1)]))
    expect(f.calls.some((c) => c.url.includes('media_publish'))).toBe(false)
  })
})

describe('Facebook', () => {
  it('Text → /feed', async () => {
    const { config } = setup()
    const f = fake({ 'POST 5555/feed': { id: '5555_9' } })
    const out = await createFacebookAdapter(
      new GraphClient(config, f.fetch)
    ).publish(input([], { kanal: 'facebook' }))
    expect(out.link).toBe('https://www.facebook.com/5555_9')
    expect(new URLSearchParams(f.calls[0].body as string).get('message')).toBe(
      'Frisch: Brot des Tages'
    )
  })

  it('Foto und Video als Datei-Upload (keine öffentliche URL nötig)', async () => {
    const { config, dir } = setup()
    const jpg = path.join(dir, '3.jpg')
    fs.writeFileSync(jpg, Buffer.from([0xff, 0xd8, 0xff]))
    const mp4 = path.join(dir, '4.mp4')
    fs.writeFileSync(mp4, Buffer.from('mp4'))
    const f = fake({
      'POST 5555/photos': { id: 'p1', post_id: '5555_1' },
      'POST 5555/videos': { id: 'v1' },
    })
    const a = createFacebookAdapter(new GraphClient(config, f.fetch))
    const photo = await a.publish(input([{ ...bild(3), pfad: jpg }]))
    expect(photo.link).toBe('https://www.facebook.com/5555_1')
    expect((f.calls[0].body as FormData).get('caption')).toBe(
      'Frisch: Brot des Tages'
    )
    expect((f.calls[0].body as FormData).get('source')).toBeTruthy()
    const vid = await a.publish(input([{ ...video(4), pfad: mp4 }]))
    expect(vid.link).toBe('https://www.facebook.com/v1')
    expect((f.calls[1].body as FormData).get('description')).toBe(
      'Frisch: Brot des Tages'
    )
  })

  it('mehrere Bilder: unveröffentlicht hochladen, ein Beitrag mit attached_media', async () => {
    const { config, dir } = setup()
    const a1 = path.join(dir, '1.jpg')
    const a2 = path.join(dir, '2.jpg')
    fs.writeFileSync(a1, 'a')
    fs.writeFileSync(a2, 'b')
    const f = fake({
      'POST 5555/photos': [{ id: 'u1' }, { id: 'u2' }],
      'POST 5555/feed': { id: '5555_2' },
    })
    await createFacebookAdapter(new GraphClient(config, f.fetch)).publish(
      input([bild(1, dir), bild(2, dir)])
    )
    const feed = new URLSearchParams(f.calls[2].body as string)
    expect(feed.get('attached_media[0]')).toBe('{"media_fbid":"u1"}')
    expect(feed.get('attached_media[1]')).toBe('{"media_fbid":"u2"}')
  })

  it('Token abgelaufen → ChannelError „Token erneuern“', async () => {
    const { config } = setup()
    const f = fake({ 'POST 5555/feed': { error: { code: 190 } } })
    await expect(
      createFacebookAdapter(new GraphClient(config, f.fetch)).publish(input([]))
    ).rejects.toMatchObject({ kind: 'token' })
  })
})

describe('Zustand der Kanäle / Token-Prüfung', () => {
  const dbg = (extra: Record<string, unknown>) => ({
    data: { is_valid: true, ...extra },
  })

  it('läuft nicht ab → verbunden; Ablauf in 30 Tagen → verbunden mit Datum', async () => {
    const { config } = setup()
    const f = fake({
      'GET debug_token': [
        dbg({ expires_at: 0 }),
        dbg({ expires_at: Math.floor(NOW.getTime() / 1000) + 30 * 86400 }),
      ],
      'GET 1789': { username: 'beispiel' },
    })
    const k = new MetaKanaele({ config, fetch: f.fetch, now: () => NOW })
    const a = await k.status('instagram', true)
    expect(a).toMatchObject({ zustand: 'verbunden', ablauf: null })
    const b = await k.status('instagram', true)
    expect(b.zustand).toBe('verbunden')
    expect(b.text).toContain('15.01.2027')
  })

  it('läuft in 5 Tagen ab → laeuft_ab; abgelaufen; ungültig; Code 190', async () => {
    const { config } = setup()
    const soon = Math.floor(NOW.getTime() / 1000) + 5 * 86400
    const f = fake({
      'GET debug_token': [
        dbg({ expires_at: soon }),
        dbg({ expires_at: Math.floor(NOW.getTime() / 1000) - 86400 }),
        { data: { is_valid: false } },
        { error: { code: 190 } },
      ],
      'GET 5555': { name: 'Seite' },
    })
    const k = new MetaKanaele({ config, fetch: f.fetch, now: () => NOW })
    expect((await k.status('facebook', true)).zustand).toBe('laeuft_ab')
    expect((await k.status('facebook', true)).zustand).toBe('abgelaufen')
    expect((await k.status('facebook', true)).zustand).toBe('abgelaufen')
    expect((await k.status('facebook', true)).zustand).toBe('abgelaufen')
  })

  it('nicht eingerichtet, Ergebnis wird 5 Minuten gemerkt', async () => {
    const k = new MetaKanaele({
      config: loadMetaConfig({}),
      fetch: fake({}).fetch,
    })
    expect((await k.status('instagram')).zustand).toBe('nicht_eingerichtet')
    const { config } = setup()
    const f = fake({
      'GET debug_token': dbg({ expires_at: 0 }),
      'GET 1789': {},
    })
    const k2 = new MetaKanaele({ config, fetch: f.fetch, now: () => NOW })
    await k2.status('instagram')
    await k2.status('instagram')
    expect(f.calls.filter((c) => c.url.includes('debug_token'))).toHaveLength(1)
  })

  it('mit App-ID und Secret-Datei wird mit dem App-Token geprüft', async () => {
    const { config, dir } = setup()
    const sec = path.join(dir, 'secret')
    fs.writeFileSync(sec, 'appsecret\n')
    const cfg = { ...config, appId: '42', appSecretFile: sec }
    const f = fake({
      'GET debug_token': dbg({ expires_at: 0 }),
      'GET 1789': {},
    })
    await new MetaKanaele({ config: cfg, fetch: f.fetch }).status(
      'instagram',
      true
    )
    expect(f.calls[0].headers['Authorization']).toBe('Bearer 42|appsecret')
  })
})

describe('Signierte Medien-Links', () => {
  const make = (now = NOW) =>
    new ExternMedien({
      secret: 's'.repeat(40),
      basisUrl: 'https://beispiel.test/',
      now: () => now,
    })

  it('URL mit Token; Token gilt für genau diese ID und eine Stunde', () => {
    const e = make()
    const url = e.oeffentlicheMedienUrl(12)!
    expect(url).toMatch(
      /^https:\/\/beispiel\.test\/api\/extern\/medien\/[\w-]+\.[\w-]+$/
    )
    const token = url.split('/').pop()!
    expect(e.verify(token)).toBe(12)
    expect(make(new Date(NOW.getTime() + 3599_000)).verify(token)).toBe(12)
    expect(make(new Date(NOW.getTime() + 3601_000)).verify(token)).toBeNull()
  })

  it('manipulierte oder fremd signierte Token werden abgelehnt', () => {
    const e = make()
    const token = e.token(12)
    const [payload, sig] = token.split('.')
    const forged = Buffer.from(
      JSON.stringify({ m: 13, e: 9999999999 })
    ).toString('base64url')
    expect(e.verify(`${forged}.${sig}`)).toBeNull()
    expect(e.verify(`${payload}.${sig.slice(1)}x`)).toBeNull()
    expect(e.verify('murks')).toBeNull()
    expect(e.verify(`${payload}.${sig}.x`)).toBeNull()
    const other = new ExternMedien({
      secret: 'z'.repeat(40),
      basisUrl: 'https://beispiel.test',
      now: () => NOW,
    })
    expect(other.verify(token)).toBeNull()
  })

  it('ohne (oder mit unsicherer) Basis-URL kein Link', () => {
    expect(
      new ExternMedien({ basisUrl: '' }).oeffentlicheMedienUrl(1)
    ).toBeNull()
    expect(
      new ExternMedien({ basisUrl: 'http://x.test' }).oeffentlicheMedienUrl(1)
    ).toBeNull()
    expect(
      new ExternMedien({ basisUrl: 'https://x.test/pfad' }).verfuegbar
    ).toBe(false)
  })
})
