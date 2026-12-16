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
const HASH = 'hash-1'
const input = (
  medien: ReturnType<typeof bild>[],
  extra: Record<string, unknown> = {}
) => ({
  beitragId: 7,
  art: 'angebot',
  kanal: 'instagram',
  text: 'Frisch: Brot des Tages',
  medien,
  inhaltsHash: HASH,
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

  it.each([
    [{ code: 9004 }, 'konfiguration', /öffentlichen Zugang/],
    [
      { code: 1, error_subcode: 2207052 },
      'konfiguration',
      /öffentlichen Zugang/,
    ],
    [{ code: 100, error_subcode: 36003 }, 'medium', /Seitenverhältnis/],
    [{ code: 100, error_subcode: 36001 }, 'medium', /Bildformat/],
    [{ code: 100, error_subcode: 36000 }, 'medium', /zu groß oder zu klein/],
    [{ code: 100, error_subcode: 36004 }, 'medium', /Bildbeschreibung/],
    [{ code: 9 }, 'limit', /Tagesmaximum/],
    [{ code: 1, error_subcode: 2207042 }, 'limit', /Tagesmaximum/],
    [{ code: 25 }, 'rechte', /eingeschränkt/],
    [{ code: 1, error_subcode: 2207050 }, 'rechte', /eingeschränkt/],
    [{ code: 352 }, 'medium', /Videoformat/],
    [{ code: 9007 }, 'medium', /noch nicht fertig/],
    [{ code: 1, error_subcode: 2207027 }, 'medium', /noch nicht fertig/],
    [{ code: 4 }, 'limit', /Spam/],
    [{ code: 1, error_subcode: 2207051 }, 'limit', /Spam/],
    [{ code: -1 }, 'netz', /vorübergehend/],
    [{ code: -2 }, 'netz', /vorübergehend/],
    [{ code: 24 }, 'netz', /vorübergehend/],
    [{ code: 1, error_subcode: 2207008 }, 'netz', /vorübergehend/],
    [{ code: 10 }, 'rechte', /Berechtigung/],
    [{ code: 200 }, 'rechte', /Berechtigung/],
    [{ code: 613 }, 'limit', /bremst/],
  ])('Meta %j → %s', (error, kind, text) => {
    const e = mapGraphError(400, { error: { ...error, message: 'geheim' } })
    expect(e.kind).toBe(kind)
    expect(e.userMessage).toMatch(text as RegExp)
    expect(e.userMessage).not.toContain('geheim')
  })

  it('Unbekanntes: nur der Code, nie Meta-Text', () => {
    const o = mapGraphError(500, { error: { code: 2999, message: 'geheim' } })
    expect(o.userMessage).toContain('Code 2999')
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

function mkIg(
  f: ReturnType<typeof fake>,
  config: ReturnType<typeof setup>['config'],
  opts: Record<string, unknown> = {},
  ex: Pick<ExternMedien, 'oeffentlicheMedienUrl'> = extern
) {
  return createInstagramAdapter(new GraphClient(config, f.fetch), ex, {
    ...noSleep,
    ...opts,
  })
}
const bildFuer = jest.fn(async (m: { id: number }) => ({
  path: `/abgeleitet/${m.id}.jpg`,
  mime: 'image/jpeg',
  size: 10,
}))

describe('Instagram', () => {
  it('Feed-Bild: Bild umwandeln, Container sofort merken, Status, veröffentlichen, Link', async () => {
    const { config } = setup()
    const order: string[] = []
    const f = fake({
      'POST 1789/media': { id: '101' },
      'GET 101': [{ status_code: 'IN_PROGRESS' }, { status_code: 'FINISHED' }],
      'POST 1789/media_publish': { id: '99' },
      'GET 99': { permalink: 'https://www.instagram.com/p/abc/' },
    })
    const merke = jest.fn(async () => {
      order.push(`merke@${f.calls.length}`)
    })
    bildFuer.mockClear()
    const out = await mkIg(f, config).publish(
      input([bild(3)], { merke, bildFuer })
    )
    expect(out.link).toBe('https://www.instagram.com/p/abc/')
    expect(bildFuer).toHaveBeenCalledWith(
      expect.objectContaining({ id: 3 }),
      'instagram-feed'
    )
    // A2: gemerkt direkt nach der Container-Anlage (1 Anfrage), vor der ersten Statusabfrage
    expect(merke).toHaveBeenCalledWith({ containerId: '101' })
    // danach noch einmal direkt vor media_publish (unklarer Ausgang möglich)
    expect(order[0]).toBe('merke@1')
    expect(merke).toHaveBeenLastCalledWith({
      containerId: '101',
      unsicher: true,
    })
    const form = new URLSearchParams(f.calls[0].body as string)
    expect(form.get('caption')).toBe('Frisch: Brot des Tages')
    const token = form.get('image_url')!.split('/').pop()!
    // C1: Link gehört zu genau diesem Beitrag und der Feed-Variante
    expect(extern.verify(token)).toEqual({
      medienId: 3,
      beitragId: 7,
      variante: 'feed',
    })
    expect(JSON.stringify(f.calls.map((c) => c.url))).not.toContain(
      SECRET_TOKEN
    )
  })

  it('Video → Reel, Story-Art → STORIES ohne Beschriftung (Story-Variante des Bildes)', async () => {
    const { config } = setup()
    const f = fake({
      'POST 1789/media': { id: '101' },
      'GET 101': { status_code: 'FINISHED' },
      'POST 1789/media_publish': { id: '99' },
      'GET 99': {},
    })
    const a = mkIg(f, config)
    await a.publish(input([video(4)]))
    expect(
      new URLSearchParams(f.calls[0].body as string).get('media_type')
    ).toBe('REELS')
    f.calls.length = 0
    await a.publish(input([bild(5)], { beitragId: 8, art: 'story' }))
    const s = new URLSearchParams(f.calls[0].body as string)
    expect(s.get('media_type')).toBe('STORIES')
    expect(s.get('caption')).toBeNull()
    expect(extern.verify(s.get('image_url')!.split('/').pop()!)).toMatchObject({
      variante: 'story',
    })
  })

  it('C3: Story mit mehr als einem Medium wird abgelehnt', async () => {
    const { config } = setup()
    const f = fake({})
    await expect(
      mkIg(f, config).publish(input([bild(1), bild(2)], { art: 'story' }))
    ).rejects.toMatchObject({
      kind: 'medium',
      userMessage: expect.stringMatching(/genau ein/),
    })
    expect(f.calls).toHaveLength(0)
  })

  it('mehrere Bilder → Karussell, jede Kind-ID wird gemerkt', async () => {
    const { config } = setup()
    const f = fake({
      'POST 1789/media': [{ id: '11' }, { id: '12' }, { id: '13' }],
      'GET 11': { status_code: 'FINISHED' },
      'GET 12': { status_code: 'FINISHED' },
      'GET 13': { status_code: 'FINISHED' },
      'POST 1789/media_publish': { id: '99' },
      'GET 99': {},
    })
    const merke = jest.fn(async (_z: unknown) => undefined)
    await mkIg(f, config).publish(input([bild(1), bild(2)], { merke }))
    const car = new URLSearchParams(
      f.calls.filter((c) => c.method === 'POST')[2].body as string
    )
    expect(car.get('media_type')).toBe('CAROUSEL')
    expect(car.get('children')).toBe('11,12')
    expect(merke.mock.calls.map((c) => c[0])).toEqual([
      { kinder: ['11'] },
      { kinder: ['11', '12'] },
      { kinder: ['11', '12'], containerId: '13' },
      { kinder: ['11', '12'], containerId: '13', unsicher: true },
    ])
  })

  it('Karussell: reicht das Zeitbudget nicht für das nächste Kind, bleibt der Stand gemerkt', async () => {
    const { config } = setup()
    let t = 0
    const f = fake({ 'POST 1789/media': [{ id: '11' }, { id: '12' }] })
    const a = mkIg(f, config, { budgetMs: 40000, clock: () => t })
    const err = await a
      .publish(
        input([bild(1), bild(2)], {
          merke: async () => {
            t += 20000
          },
        })
      )
      .catch((e) => e)
    expect(err.zustand).toEqual({ kinder: ['11'] })
    expect(f.calls.filter((c) => c.method === 'POST')).toHaveLength(1)
  })

  it('ohne öffentlichen Zugang: „öffentlicher Zugang fehlt“, nichts wird gepostet', async () => {
    const { config } = setup()
    const f = fake({})
    const a = mkIg(f, config, {}, new ExternMedien({ basisUrl: '' }))
    const err = await a.publish(input([bild(1)])).catch((e) => e)
    expect(err.userMessage).toMatch(/Öffentlicher Zugang fehlt/)
    expect(f.calls).toHaveLength(0)
  })

  it('ohne Medium, nicht eingerichtet, Bild unmöglich, Verarbeitungsfehler, Token abgelaufen', async () => {
    const { config } = setup()
    const f = fake({})
    await expect(mkIg(f, config).publish(input([]))).rejects.toMatchObject({
      kind: 'medium',
    })
    await expect(
      createInstagramAdapter(
        new GraphClient(loadMetaConfig({}), f.fetch),
        extern
      ).publish(input([bild(1)]))
    ).rejects.toMatchObject({ kind: 'konfiguration' })
    // B1/B2: Umwandlung scheitert -> Fehler vor jeder Anfrage
    const broken = jest.fn(async () => {
      throw new ChannelError('Das Bild ist zu klein.', 'medium')
    })
    await expect(
      mkIg(f, config).publish(input([bild(1)], { bildFuer: broken }))
    ).rejects.toMatchObject({ userMessage: 'Das Bild ist zu klein.' })
    expect(f.calls).toHaveLength(0)

    const bad = fake({
      'POST 1789/media': { id: '101' },
      'GET 101': { status_code: 'ERROR' },
    })
    const err = await mkIg(bad, config)
      .publish(input([bild(1)]))
      .catch((e) => e)
    expect(err.kind).toBe('medium')
    expect(err.zustand).toEqual({}) // toter Container: nicht weiterverwenden

    const expired = fake({
      'POST 1789/media': { error: { code: 190, message: 'expired' } },
    })
    const tok = await mkIg(expired, config)
      .publish(input([bild(1)]))
      .catch((e) => e)
    expect(tok.kind).toBe('token')
    expect(tok.userMessage).toMatch(/Token erneuern/)
  })

  it('Wiederholung macht mit dem gespeicherten Container weiter (auch nach Neustart)', async () => {
    const { config } = setup()
    const f = fake({
      'POST 1789/media': { id: '111' },
      'GET 111': { status_code: 'FINISHED' },
      'POST 1789/media_publish': [{ error: { code: 2 } }, { id: '222' }],
      'GET 222': { permalink: 'https://www.instagram.com/p/x/' },
    })
    const err = await mkIg(f, config)
      .publish(input([bild(1)]))
      .catch((e) => e)
    expect(err).toBeInstanceOf(ChannelError)
    // Antwort unklar (Code 2): Container gemerkt und als „unsicher“ markiert
    expect(err.zustand).toEqual({ containerId: '111', unsicher: true })
    // neuer Adapter (= neuer Prozess); der Dienst gibt den Zustand samt Hash zurück
    const out = await mkIg(f, config).publish(
      input([bild(1)], { fortsetzen: { ...err.zustand, hash: HASH } })
    )
    expect(out.link).toBe('https://www.instagram.com/p/x/')
    expect(f.calls.filter((c) => c.url.endsWith('1789/media'))).toHaveLength(1)
  })

  it('IG: nach unklarem media_publish prüft der nächste Versuch zuerst den Container (PUBLISHED = nicht noch einmal)', async () => {
    const { config } = setup()
    const f = fake({
      'POST 1789/media': { id: '111' },
      'GET 111': [{ status_code: 'FINISHED' }, { status_code: 'PUBLISHED' }],
      'POST 1789/media_publish': { error: { code: 2 } },
    })
    const err = await mkIg(f, config)
      .publish(input([bild(1)]))
      .catch((e) => e)
    expect(err.zustand).toEqual({ containerId: '111', unsicher: true })
    f.calls.length = 0
    const out = await mkIg(f, config).publish(
      input([bild(1)], { fortsetzen: { ...err.zustand, hash: HASH } })
    )
    expect(out).toEqual({})
    expect(f.calls.some((c) => c.url.includes('media_publish'))).toBe(false)
    expect(f.calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('A1: Zustand eines anderen Inhalts (Hash) wird verworfen - neuer Container', async () => {
    const { config } = setup()
    const f = fake({
      'POST 1789/media': { id: '333' },
      'GET 333': { status_code: 'FINISHED' },
      'POST 1789/media_publish': { id: '99' },
      'GET 99': {},
    })
    await mkIg(f, config).publish(
      input([video(9)], {
        fortsetzen: { containerId: '111', hash: 'anderer-inhalt' },
      })
    )
    expect(f.calls.filter((c) => c.url.endsWith('1789/media'))).toHaveLength(1)
    expect(f.calls.some((c) => c.url.includes('/111'))).toBe(false)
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
    const a = mkIg(f, config, {
      pollMs: 30000,
      budgetMs: 90000,
      clock: () => t,
      sleep: async (ms: number) => {
        t += ms
      },
    })
    const err = await a.publish(input([video(4)])).catch((e) => e)
    expect(err.userMessage).toMatch(/verarbeitet das Medium noch/)
    expect(err.zustand).toEqual({ containerId: '333' })
    t = 0
    await a.publish(
      input([video(4)], { fortsetzen: { ...err.zustand, hash: HASH } })
    )
    expect(f.calls.filter((c) => c.url.endsWith('1789/media'))).toHaveLength(1)
    expect(f.calls.some((c) => c.url.includes('media_publish'))).toBe(true)
  })

  it('A2: vor media_publish muss das Restbudget reichen, sonst Fehler mit Container (kein Veröffentlichen)', async () => {
    const { config } = setup()
    let t = 0
    const f = fake({
      'POST 1789/media': { id: '555' },
      'GET 555': { status_code: 'FINISHED' },
      'POST 1789/media_publish': { id: '99' },
    })
    const a = mkIg(f, config, { budgetMs: 40000, clock: () => t })
    const err = await a
      .publish(
        input([video(4)], {
          merke: async () => {
            t += 30000
          },
        })
      )
      .catch((e) => e)
    expect(err.zustand).toEqual({ containerId: '555' })
    expect(err.userMessage).toMatch(/Zeitbudget/)
    expect(f.calls.some((c) => c.url.includes('media_publish'))).toBe(false)
  })

  it('A2: nach dem Zeitlimit des Jobs (AbortSignal) macht der Adapter nicht weiter', async () => {
    const { config } = setup()
    const ctrl = new AbortController()
    const f = fake({
      'POST 1789/media': { id: '666' },
      'GET 666': { status_code: 'FINISHED' },
      'POST 1789/media_publish': { id: '99' },
    })
    const err = await mkIg(f, config)
      .publish(
        input([video(4)], {
          signal: ctrl.signal,
          merke: async () => ctrl.abort(),
        })
      )
      .catch((e) => e)
    expect(err.zustand).toEqual({ containerId: '666' })
    expect(f.calls.some((c) => c.url.includes('media_publish'))).toBe(false)
    expect(f.calls.filter((c) => c.method === 'GET')).toHaveLength(0)
  })

  it('Container schon PUBLISHED → kein zweites media_publish', async () => {
    const { config } = setup()
    const f = fake({
      'POST 1789/media': { id: '101' },
      'GET 101': { status_code: 'PUBLISHED' },
    })
    await mkIg(f, config).publish(input([bild(1)]))
    expect(f.calls.some((c) => c.url.includes('media_publish'))).toBe(false)
  })
})

describe('Facebook', () => {
  const mkFb = (
    f: ReturnType<typeof fake>,
    config: ReturnType<typeof setup>['config'],
    ex: Pick<ExternMedien, 'oeffentlicheMedienUrl'> = new ExternMedien({
      basisUrl: '',
    })
  ) =>
    createFacebookAdapter(new GraphClient(config, f.fetch), ex, {
      clock: () => 1_000_000,
    })

  it('Text → /feed, Link per permalink_url abgefragt (nicht geraten)', async () => {
    const { config } = setup()
    const f = fake({
      'POST 5555/feed': { id: '5555_9' },
      'GET 5555_9': { permalink_url: 'https://www.facebook.com/5555/posts/9' },
    })
    const out = await mkFb(f, config).publish(input([], { kanal: 'facebook' }))
    expect(out.link).toBe('https://www.facebook.com/5555/posts/9')
    expect(new URLSearchParams(f.calls[0].body as string).get('message')).toBe(
      'Frisch: Brot des Tages'
    )
    // Link nicht abrufbar: veröffentlicht, aber ohne Link
    const g = fake({ 'POST 5555/feed': { id: '5555_9' } })
    expect(await mkFb(g, config).publish(input([]))).toEqual({})
  })

  it('Foto als Datei-Upload (abgeleitetes Bild), Link von post_id', async () => {
    const { config, dir } = setup()
    const jpg = path.join(dir, '3.jpg')
    fs.writeFileSync(jpg, Buffer.from([0xff, 0xd8, 0xff]))
    const f = fake({
      'POST 5555/photos': { id: 'p1', post_id: '5555_1' },
      'GET 5555_1': { permalink_url: '/5555/posts/1' },
    })
    const used = jest.fn(async () => ({
      path: jpg,
      mime: 'image/jpeg',
      size: 3,
    }))
    const out = await mkFb(f, config).publish(
      input([{ ...bild(3), pfad: jpg }], { bildFuer: used })
    )
    expect(used).toHaveBeenCalledWith(
      expect.objectContaining({ id: 3 }),
      'facebook'
    )
    expect(out.link).toBe('https://www.facebook.com/5555/posts/1')
    expect((f.calls[0].body as FormData).get('caption')).toBe(
      'Frisch: Brot des Tages'
    )
    expect((f.calls[0].body as FormData).get('source')).toBeTruthy()
  })

  it('B3: Video bevorzugt per file_url (signierter Link) an graph-video, sonst Upload mit langem Zeitlimit', async () => {
    const { config, dir } = setup()
    const mp4 = path.join(dir, '4.mp4')
    fs.writeFileSync(mp4, Buffer.from('mp4'))
    const f = fake({
      'POST 5555/videos': { id: 'v1' },
      'GET v1': { permalink_url: '/5555/videos/1' },
    })
    const a = mkFb(f, config, extern)
    await a.publish(input([{ ...video(4), pfad: mp4 }]))
    expect(f.calls[0].url).toMatch(/^https:\/\/graph-video\.facebook\.com\//)
    const form = new URLSearchParams(f.calls[0].body as string)
    expect(
      extern.verify(form.get('file_url')!.split('/').pop()!)
    ).toMatchObject({ medienId: 4, beitragId: 7, variante: 'original' })
    expect(form.get('description')).toBe('Frisch: Brot des Tages')
    // Fallback ohne öffentlichen Zugang: Upload
    const g = fake({ 'POST 5555/videos': { id: 'v2' } })
    const b = mkFb(g, config)
    const job = input([{ ...video(4), pfad: mp4 }])
    await b.publish(job)
    expect(g.calls[0].url).toMatch(/graph-video/)
    expect((g.calls[0].body as FormData).get('source')).toBeTruthy()
    expect(b.timeoutMs!(job)).toBeGreaterThan(5 * 60 * 1000)
    expect(b.timeoutMs!(input([], {}))).toBeUndefined()
  })

  it('B3: Netzfehler nach dem Senden → „unsicher“; beim nächsten Versuch erst published_posts prüfen', async () => {
    const { config } = setup()
    const failing: FetchLike = async () => {
      throw new Error('Netz weg')
    }
    const err = await createFacebookAdapter(
      new GraphClient(config, failing),
      new ExternMedien({ basisUrl: '' }),
      { clock: () => 1_000_000 }
    )
      .publish(input([]))
      .catch((e) => e)
    expect(err.kind).toBe('netz')
    expect(err.zustand).toEqual({ unsicher: true, seit: 1_000_000 })

    // Treffer: Beitrag erschien doch -> ok übernehmen, nicht noch einmal posten
    const hit = fake({
      'GET 5555/published_posts': {
        data: [
          { id: '5555_5', message: 'Etwas anderes' },
          {
            id: '5555_6',
            message: 'Frisch: Brot des Tages',
            permalink_url: 'https://www.facebook.com/5555/posts/6',
          },
        ],
      },
    })
    const out = await mkFb(hit, config).publish(
      input([], { fortsetzen: { ...err.zustand, hash: HASH } })
    )
    expect(out.link).toBe('https://www.facebook.com/5555/posts/6')
    expect(hit.calls.some((c) => c.method === 'POST')).toBe(false)
    const q = new URL(hit.calls[0].url).searchParams
    expect(q.get('fields')).toBe('id,message,created_time,permalink_url')
    expect(Number(q.get('since'))).toBe(1_000_000 / 1000 - 60)

    // Kein Treffer: wirklich posten
    const miss = fake({
      'GET 5555/published_posts': { data: [] },
      'POST 5555/feed': { id: '5555_7' },
    })
    await mkFb(miss, config).publish(
      input([], { fortsetzen: { ...err.zustand, hash: HASH } })
    )
    expect(miss.calls.some((c) => c.method === 'POST')).toBe(true)
  })

  it('HIGH: vor dem Schreiben wird „unsicher“ sofort gemerkt (überlebt Zeitlimit und Absturz)', async () => {
    const { config } = setup()
    const f = fake({ 'POST 5555/feed': { id: '5555_9' } })
    const order: string[] = []
    const merke = jest.fn(async (z: unknown) => {
      order.push(`merke:${f.calls.length}:${JSON.stringify(z)}`)
    })
    await mkFb(f, config).publish(input([], { merke }))
    expect(merke).toHaveBeenCalledWith({ unsicher: true, seit: 1_000_000 })
    expect(order).toEqual(['merke:0:{"unsicher":true,"seit":1000000}'])
  })

  it.each([
    ['HTTP 502', 502, { error: { code: 1 } }],
    ['unlesbare Antwort', 200, null],
    ['500 ohne Inhalt', 500, null],
  ])('HIGH: %s nach dem Senden gilt als unsicher', async (_n, status, body) => {
    const { config } = setup()
    const fetchImpl: FetchLike = async () => ({
      status: status as number,
      json: async () => {
        if (body === null) throw new Error('kein JSON')
        return body
      },
    })
    const err = await createFacebookAdapter(
      new GraphClient(config, fetchImpl),
      new ExternMedien({ basisUrl: '' }),
      { clock: () => 1_000_000 }
    )
      .publish(input([]))
      .catch((e) => e)
    expect(err.kind).toBe('netz')
    expect(err.zustand).toEqual({ unsicher: true, seit: 1_000_000 })
  })

  it('klare Ablehnung (4xx) löscht den gemerkten Zustand wieder', async () => {
    const { config } = setup()
    const f = fake({ 'POST 5555/feed': { error: { code: 100 } } })
    const err = await mkFb(f, config)
      .publish(input([], { merke: async () => undefined }))
      .catch((e) => e)
    expect(err.zustand).toEqual({})
  })

  it('HIGH: ohne ausreichendes Zeitbudget beginnt kein Schreibaufruf (Zustand bleibt)', async () => {
    const { config } = setup()
    const f = fake({
      'GET 5555/published_posts': { data: [] },
      'POST 5555/feed': { id: 'x' },
    })
    let t = 0
    // Die Prüfung vor dem Senden kostet 20 s: von 40 s bleiben 20 s < 30 s Reserve.
    const slow: FetchLike = async (url, init) => {
      t += 20000
      return f.fetch(url, init)
    }
    const err = await createFacebookAdapter(
      new GraphClient(config, slow),
      new ExternMedien({ basisUrl: '' }),
      { clock: () => t, budgetMs: 40000 }
    )
      .publish(
        input([], { fortsetzen: { unsicher: true, seit: 1, hash: HASH } })
      )
      .catch((e) => e)
    expect(err.userMessage).toMatch(/Zeitbudget/)
    expect(f.calls.some((c) => c.method === 'POST')).toBe(false)
    expect(err.zustand).toMatchObject({ unsicher: true })
  })

  it('LOW: mehrere gleiche Beiträge in published_posts → weder übernehmen noch posten, Fehler mit Zustand', async () => {
    const { config } = setup()
    const f = fake({
      'GET 5555/published_posts': {
        data: [
          { id: '5555_5', message: 'Frisch: Brot des Tages' },
          { id: '5555_6', message: 'Frisch: Brot des Tages' },
        ],
      },
      'POST 5555/feed': { id: 'x' },
    })
    const err = await mkFb(f, config)
      .publish(
        input([], {
          fortsetzen: { unsicher: true, seit: 1_000_000, hash: HASH },
        })
      )
      .catch((e) => e)
    expect(err.userMessage).toMatch(/mehrere gleiche Beiträge/)
    expect(err.zustand).toMatchObject({ unsicher: true })
    expect(f.calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('mehrere Bilder: unveröffentlicht hochladen, ein Beitrag mit attached_media', async () => {
    const { config, dir } = setup()
    fs.writeFileSync(path.join(dir, '1.jpg'), 'a')
    fs.writeFileSync(path.join(dir, '2.jpg'), 'b')
    const f = fake({
      'POST 5555/photos': [{ id: 'u1' }, { id: 'u2' }],
      'POST 5555/feed': { id: '5555_2' },
    })
    await mkFb(f, config).publish(input([bild(1, dir), bild(2, dir)]))
    const feed = new URLSearchParams(f.calls[2].body as string)
    expect(feed.get('attached_media[0]')).toBe('{"media_fbid":"u1"}')
    expect(feed.get('attached_media[1]')).toBe('{"media_fbid":"u2"}')
  })

  it('Token abgelaufen → ChannelError „Token erneuern“', async () => {
    const { config } = setup()
    const f = fake({ 'POST 5555/feed': { error: { code: 190 } } })
    await expect(mkFb(f, config).publish(input([]))).rejects.toMatchObject({
      kind: 'token',
    })
  })
})

describe('Zustand der Kanäle / Token-Prüfung', () => {
  const SCOPES = [
    'instagram_basic',
    'instagram_content_publish',
    'pages_read_engagement',
    'pages_manage_posts',
    'pages_show_list',
  ]
  const dbg = (extra: Record<string, unknown> = {}) => ({
    data: { is_valid: true, scopes: SCOPES, profile_id: '5555', ...extra },
  })
  const withApp = (extra: Record<string, string | undefined> = {}) => {
    const { config, dir } = setup({ META_APP_ID: '42', ...extra })
    const sec = path.join(dir, 'secret')
    fs.writeFileSync(sec, 'appsecret\n', { mode: 0o640 })
    return { ...config, appSecretFile: sec }
  }
  const day = 86400
  const nowSec = Math.floor(NOW.getTime() / 1000)

  it('B4: mit App-Token geprüft; kein gemeldeter Ablauf, Ablauf in 30 Tagen, Datenzugriff', async () => {
    const config = withApp()
    const f = fake({
      'GET debug_token': [
        dbg({ expires_at: 0 }),
        dbg({
          expires_at: nowSec + 30 * day,
          data_access_expires_at: nowSec + 60 * day,
        }),
      ],
      'GET 1789': { username: 'beispiel' },
    })
    const k = new MetaKanaele({ config, fetch: f.fetch, now: () => NOW })
    const a = await k.status('instagram', true)
    expect(a).toMatchObject({ zustand: 'verbunden', ablauf: null })
    expect(a.text).toMatch(/keinen Ablauf/)
    expect(f.calls[0].headers['Authorization']).toBe('Bearer 42|appsecret')
    const b = await k.status('instagram', true)
    expect(b.zustand).toBe('verbunden')
    expect(b.text).toContain('15.01.2027')
    expect(b.text).toMatch(/Datenzugriff bis 14\.02\.2027/)
  })

  it('läuft in 5 Tagen ab / Datenzugriff endet bald → laeuft_ab; abgelaufen; ungültig; Code 190', async () => {
    const config = withApp()
    const f = fake({
      'GET debug_token': [
        dbg({ expires_at: nowSec + 5 * day }),
        dbg({ expires_at: 0, data_access_expires_at: nowSec + 3 * day }),
        dbg({ expires_at: nowSec - day }),
        { data: { is_valid: false } },
        { error: { code: 190 } },
      ],
      'GET 5555': { name: 'Seite' },
    })
    const k = new MetaKanaele({ config, fetch: f.fetch, now: () => NOW })
    const z = async () => (await k.status('facebook', true)).zustand
    expect(await z()).toBe('laeuft_ab')
    expect(await z()).toBe('laeuft_ab')
    expect(await z()).toBe('abgelaufen')
    expect(await z()).toBe('abgelaufen')
    expect(await z()).toBe('abgelaufen')
  })

  it('B4: fehlende Rechte und fremde Seite werden gemeldet', async () => {
    const config = withApp()
    const f = fake({
      'GET debug_token': [
        dbg({ scopes: ['pages_show_list'] }),
        dbg({ profile_id: '9999' }),
      ],
      'GET 5555': {},
    })
    const k = new MetaKanaele({ config, fetch: f.fetch, now: () => NOW })
    const a = await k.status('facebook', true)
    expect(a.zustand).toBe('fehler')
    expect(a.text).toMatch(
      /fehlen Rechte: pages_manage_posts, pages_read_engagement/
    )
    const b = await k.status('facebook', true)
    expect(b.zustand).toBe('fehler')
    expect(b.text).toMatch(/anderen Seite/)
  })

  it('B4: ohne App-Daten nur GET /me - „Ablauf unbekannt“', async () => {
    const { config } = setup()
    const f = fake({ 'GET me': { id: '5555' }, 'GET 1789': {} })
    const k = new MetaKanaele({ config, fetch: f.fetch, now: () => NOW })
    const a = await k.status('instagram', true)
    expect(a).toMatchObject({ zustand: 'verbunden', ablauf: null })
    expect(a.text).toMatch(/Ablauf unbekannt/)
    expect(f.calls.some((c) => c.url.includes('debug_token'))).toBe(false)
  })

  it('nicht eingerichtet; Ergebnis wird 5 Minuten gemerkt; frisch höchstens 1x je Minute', async () => {
    const k = new MetaKanaele({
      config: loadMetaConfig({}),
      fetch: fake({}).fetch,
    })
    expect((await k.status('instagram')).zustand).toBe('nicht_eingerichtet')
    const { config } = setup()
    const f = fake({ 'GET me': { id: '1' }, 'GET 1789': {} })
    let t = NOW.getTime()
    const k2 = new MetaKanaele({
      config,
      fetch: f.fetch,
      now: () => new Date(t),
    })
    await k2.status('instagram')
    await k2.status('instagram')
    expect(f.calls.filter((c) => c.url.endsWith('/me?fields=id'))).toHaveLength(
      1
    )
    expect(k2.allowFresh()).toBe(true)
    expect(k2.allowFresh()).toBe(false)
    t += 61000
    expect(k2.allowFresh()).toBe(true)
  })

  it('C9: Token-Datei für andere lesbar → Warnung (ohne Pfadinhalt)', () => {
    const { config, dir } = setup()
    fs.chmodSync(config.tokenFile!, 0o644)
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    new MetaKanaele({ config, fetch: fake({}).fetch })
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('für andere Benutzer lesbar')
    )
    warn.mockClear()
    fs.chmodSync(config.tokenFile!, 0o640)
    new MetaKanaele({ config, fetch: fake({}).fetch })
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('lesbar'))
    warn.mockRestore()
    void dir
  })
})

describe('Signierte Medien-Links', () => {
  const make = (now = NOW, secret = 's'.repeat(40)) =>
    new ExternMedien({
      secret,
      basisUrl: 'https://beispiel.test/',
      now: () => now,
    })
  const link = { beitragId: 7, variante: 'feed' as const }

  it('URL mit Token; Token gilt für genau diese Datei, diesen Beitrag und eine Stunde', () => {
    const e = make()
    const url = e.oeffentlicheMedienUrl(12, link)!
    expect(url).toMatch(
      /^https:\/\/beispiel\.test\/api\/extern\/medien\/[\w-]+\.[\w-]+$/
    )
    const token = url.split('/').pop()!
    expect(e.verify(token)).toEqual({
      medienId: 12,
      beitragId: 7,
      variante: 'feed',
    })
    expect(
      make(new Date(NOW.getTime() + 3599_000)).verify(token)
    ).not.toBeNull()
    expect(make(new Date(NOW.getTime() + 3601_000)).verify(token)).toBeNull()
  })

  it('manipulierte, fremd signierte und zweckfremde Token werden abgelehnt', () => {
    const e = make()
    const token = e.token({ medienId: 12, beitragId: 7, variante: 'feed' })
    const [payload, sig] = token.split('.')
    const forge = (o: object) =>
      Buffer.from(JSON.stringify(o)).toString('base64url')
    expect(
      e.verify(
        `${forge({
          z: 'medium',
          m: 13,
          b: 7,
          v: 'feed',
          e: 9999999999,
        })}.${sig}`
      )
    ).toBeNull()
    expect(e.verify(`${payload}.${sig.slice(1)}x`)).toBeNull()
    expect(e.verify('murks')).toBeNull()
    expect(e.verify(`${payload}.${sig}.x`)).toBeNull()
    expect(make(NOW, 'z'.repeat(40)).verify(token)).toBeNull()
  })

  it('ohne (oder mit unsicherer) Basis-URL kein Link', () => {
    expect(
      new ExternMedien({
        secret: 's'.repeat(40),
        basisUrl: '',
      }).oeffentlicheMedienUrl(1, link)
    ).toBeNull()
    expect(
      new ExternMedien({
        secret: 's'.repeat(40),
        basisUrl: 'http://x.test',
      }).oeffentlicheMedienUrl(1, link)
    ).toBeNull()
    expect(
      new ExternMedien({
        secret: 's'.repeat(40),
        basisUrl: 'https://x.test/pfad',
      }).verfuegbar
    ).toBe(false)
  })

  it('B8: ohne oder mit zu kurzem Geheimnis keine Links und laute Warnung', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const none = new ExternMedien({ secret: '', basisUrl: 'https://x.test' })
    expect(none.oeffentlicheMedienUrl(1, link)).toBeNull()
    expect(none.problem).toMatch(/EXTERN_MEDIEN_SECRET/)
    const short = new ExternMedien({
      secret: 'kurz',
      basisUrl: 'https://x.test',
    })
    expect(short.problem).toMatch(/kürzer als 32/)
    expect(warn).toHaveBeenCalledTimes(2)
    // ohne Basis-URL: nichts zu warnen (Funktion aus)
    warn.mockClear()
    new ExternMedien({ secret: '', basisUrl: '' })
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('B8: das Geheimnis kann aus einer Datei kommen (EXTERN_MEDIEN_SECRET_FILE)', () => {
    const { dir } = setup()
    const file = path.join(dir, 'extern-secret')
    fs.writeFileSync(file, `${'q'.repeat(40)}\n`, { mode: 0o640 })
    const old = process.env['EXTERN_MEDIEN_SECRET_FILE']
    process.env['EXTERN_MEDIEN_SECRET_FILE'] = file
    try {
      const e = new ExternMedien({ basisUrl: 'https://x.test' })
      expect(e.verfuegbar).toBe(true)
      expect(e.oeffentlicheMedienUrl(1, link)).toMatch(/^https:\/\/x\.test\//)
    } finally {
      if (old === undefined) delete process.env['EXTERN_MEDIEN_SECRET_FILE']
      else process.env['EXTERN_MEDIEN_SECRET_FILE'] = old
    }
  })
})
