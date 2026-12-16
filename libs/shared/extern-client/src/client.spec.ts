import { ApiError, createExternClient } from './client'

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  }
}

function reply(status: number, body: unknown): Response {
  // jsdom kennt `Response` nicht: nur, was der Client liest
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response
}

function setup(
  handler: (url: string, init: RequestInit) => Response | Promise<Response>
) {
  let clock = 1_000_000
  const calls: Array<{ url: string; init: RequestInit }> = []
  const storage = memoryStorage()
  const client = createExternClient({
    baseUrl: 'https://api.example.test/',
    kind: 'partner',
    storage,
    registry: null,
    now: () => clock,
    fetchImpl: (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return handler(url, init)
    }) as typeof fetch,
  })
  return { client, calls, storage, tick: (ms: number) => (clock += ms) }
}

const auth = (init: RequestInit) =>
  (init.headers as Record<string, string>)['Authorization']

describe('createExternClient', () => {
  it('ruft die API unter /api/extern auf und liest Fehlertexte', async () => {
    const { client, calls } = setup(() =>
      reply(422, {
        success: false,
        error: 'validation',
        message: 'Bitte prüfen.',
      })
    )
    await expect(
      client.post('/partner/login', { a: 1 }, { auth: false })
    ).rejects.toMatchObject({
      status: 422,
      code: 'validation',
      message: 'Bitte prüfen.',
    })
    expect(calls[0].url).toBe(
      'https://api.example.test/api/extern/partner/login'
    )
    expect(auth(calls[0].init)).toBeUndefined()
  })

  it('meldet fehlende Verbindung deutsch', async () => {
    const client = createExternClient({
      baseUrl: 'https://api.example.test',
      kind: 'partner',
      storage: memoryStorage(),
      fetchImpl: (async () => {
        throw new TypeError('fail')
      }) as unknown as typeof fetch,
    })
    await expect(
      client.get('/oeffentlich/sortiment', { auth: false })
    ).rejects.toMatchObject({
      code: 'network',
      message: expect.stringContaining('Keine Verbindung'),
    })
  })

  it('verlangt ohne Sitzung eine Anmeldung', async () => {
    const { client, calls } = setup(() => reply(200, {}))
    await expect(client.get('/partner/ping')).rejects.toBeInstanceOf(ApiError)
    expect(calls).toHaveLength(0)
  })

  it('sendet das Token und speichert die Sitzung', async () => {
    const { client, calls, storage } = setup(() =>
      reply(200, { success: true })
    )
    client.adopt({ token: 'a1', refreshToken: 'r1', expiresIn: 900 })
    expect(storage.data.get('bakery-extern-partner')).toContain('"r1"')
    await client.get('/partner/ping')
    expect(auth(calls[0].init)).toBe('Bearer a1')
    expect(client.isLoggedIn()).toBe(true)
  })

  it('erneuert kurz vor Ablauf, nur einmal bei parallelen Anfragen', async () => {
    const { client, calls, tick } = setup((url) =>
      url.endsWith('/auth/refresh')
        ? reply(200, {
            data: { token: 'a2', refreshToken: 'r2', expiresIn: 900 },
          })
        : reply(200, { success: true })
    )
    client.adopt({ token: 'a1', refreshToken: 'r1', expiresIn: 900 })
    tick(880_000) // < 30 s Restlaufzeit
    await Promise.all([client.get('/partner/a'), client.get('/partner/b')])
    const refreshes = calls.filter((c) => c.url.endsWith('/auth/refresh'))
    expect(refreshes).toHaveLength(1)
    expect(JSON.parse(refreshes[0].init.body as string)).toEqual({
      refreshToken: 'r1',
    })
    expect(calls.filter((c) => auth(c.init) === 'Bearer a2')).toHaveLength(2)
  })

  it('erneuert nach einem 401 und wiederholt die Anfrage einmal', async () => {
    let first = true
    const { client, calls } = setup((url) => {
      if (url.endsWith('/auth/refresh')) {
        return reply(200, {
          data: { token: 'a2', refreshToken: 'r2', expiresIn: 900 },
        })
      }
      if (first) {
        first = false
        return reply(401, { error: 'unauthorized', message: 'x' })
      }
      return reply(200, { success: true, data: 7 })
    })
    client.adopt({ token: 'a1', refreshToken: 'r1', expiresIn: 900 })
    await expect(client.get('/partner/x')).resolves.toMatchObject({ data: 7 })
    expect(calls.map((c) => c.url.split('/api/extern')[1])).toEqual([
      '/partner/x',
      '/auth/refresh',
      '/partner/x',
    ])
  })

  it('beendet die Sitzung, wenn die Erneuerung abgelehnt wird', async () => {
    const { client, storage } = setup((url) =>
      url.endsWith('/auth/refresh')
        ? reply(401, { error: 'unauthorized', message: 'abgelaufen' })
        : reply(401, { error: 'unauthorized', message: 'x' })
    )
    const changed = jest.fn()
    client.subscribe(changed)
    client.adopt({ token: 'a1', refreshToken: 'r1', expiresIn: 900 })
    await expect(client.get('/partner/x')).rejects.toMatchObject({
      status: 401,
    })
    expect(client.isLoggedIn()).toBe(false)
    expect(storage.data.size).toBe(0)
    expect(changed).toHaveBeenCalled()
  })

  it('beendet die Sitzung bei 409 (Token verbraucht) ohne Wiederholung', async () => {
    let refreshes = 0
    const { client, storage } = setup((url) => {
      if (!url.endsWith('/auth/refresh')) return reply(200, { success: true })
      refreshes += 1
      return reply(409, {
        error: 'refresh_superseded',
        message: 'schon erneuert',
      })
    })
    client.adopt({ token: 'a1', refreshToken: 'r1', expiresIn: 1 })
    await expect(client.get('/partner/x')).rejects.toBeInstanceOf(ApiError)
    expect(refreshes).toBe(1)
    expect(storage.data.size).toBe(0)
    expect(client.isLoggedIn()).toBe(false)
  })

  describe('Tab duplizieren', () => {
    function twoTabs() {
      let clock = 1_000_000
      const registry = memoryStorage()
      const tab1 = memoryStorage()
      const make = (storage: ReturnType<typeof memoryStorage>) =>
        createExternClient({
          baseUrl: 'https://api.example.test',
          kind: 'partner',
          storage,
          registry,
          now: () => clock,
          fetchImpl: (async () => reply(200, {})) as typeof fetch,
        })
      return { registry, tab1, make, tick: (ms: number) => (clock += ms) }
    }

    it('das Duplikat übernimmt das kopierte Refresh-Token nicht, das Original behält es', () => {
      const { tab1, make } = twoTabs()
      const original = make(tab1)
      original.adopt({ token: 'a1', refreshToken: 'r1', expiresIn: 900 })
      // Tab duplizieren: sessionStorage wird kopiert
      const copy = memoryStorage()
      tab1.data.forEach((v, k) => copy.data.set(k, v))
      const duplicate = make(copy)
      expect(duplicate.isLoggedIn()).toBe(false)
      expect(copy.data.get('bakery-extern-partner')).toBeUndefined()
      expect(original.isLoggedIn()).toBe(true)
      expect(tab1.data.get('bakery-extern-partner')).toContain('r1')
      // das Duplikat hat jetzt eine eigene Kennung
      expect(copy.data.get('bakery-extern-partner-tab')).not.toBe(
        tab1.data.get('bakery-extern-partner-tab')
      )
    })

    it('Neuladen desselben Tabs behält die Sitzung (Kennung nicht mehr lebendig)', () => {
      const { tab1, make, tick } = twoTabs()
      make(tab1).adopt({ token: 'a1', refreshToken: 'r1', expiresIn: 900 })
      tick(7000) // Herzschlag des alten Seitenaufrufs ist abgelaufen
      expect(make(tab1).isLoggedIn()).toBe(true)
    })
  })

  it('speichert nur das Refresh-Token, nie das Zugriffs-Token', () => {
    const { client, storage } = setup(() => reply(200, {}))
    client.adopt({ token: 'a-geheim', refreshToken: 'r1', expiresIn: 900 })
    const stored = [...storage.data.values()].join(' ')
    expect(stored).toContain('r1')
    expect(stored).not.toContain('a-geheim')
  })

  it('stellt nach einem Neuladen die Sitzung über das Refresh-Token wieder her', async () => {
    const storage = memoryStorage()
    storage.setItem(
      'bakery-extern-partner',
      JSON.stringify({ refreshToken: 'r1' })
    )
    const calls: Array<{ url: string; init: RequestInit }> = []
    const client = createExternClient({
      baseUrl: 'https://api.example.test',
      kind: 'partner',
      storage,
      registry: null,
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), init: init ?? {} })
        return String(url).endsWith('/auth/refresh')
          ? reply(200, {
              data: { token: 'a2', refreshToken: 'r2', expiresIn: 900 },
            })
          : reply(200, { success: true })
      },
    })
    expect(client.isLoggedIn()).toBe(true)
    await client.get('/partner/x')
    expect(calls[0].url).toContain('/auth/refresh')
    expect(auth(calls[1].init)).toBe('Bearer a2')
  })

  it('meldet beim Abmelden den Server und leert den Speicher', async () => {
    const { client, calls, storage } = setup(() =>
      reply(200, { success: true })
    )
    client.adopt({ token: 'a1', refreshToken: 'r1', expiresIn: 900 })
    await client.logout()
    expect(storage.data.size).toBe(0)
    expect(calls[0].url).toContain('/auth/logout')
    expect(JSON.parse(calls[0].init.body as string)).toEqual({
      refreshToken: 'r1',
    })
  })

  it('lädt eine Datei mit Anmeldung und liest den Dateinamen', async () => {
    const { client, calls } = setup((url) => {
      if (url.endsWith('/auth/login')) return reply(200, {})
      return {
        ok: true,
        status: 200,
        headers: {
          get: (name: string) =>
            name === 'Content-Disposition'
              ? 'attachment; filename="RE-1.pdf"'
              : null,
        },
        blob: async () => ({ size: 3 }),
      } as unknown as Response
    })
    client.adopt({ token: 't1', refreshToken: 'r1', expiresIn: 900 })
    const file = await client.download('/rechnungen/1/pdf')
    expect(file.filename).toBe('RE-1.pdf')
    expect(calls[0].init.headers).toMatchObject({ Authorization: 'Bearer t1' })
  })

  it('Datei-Download ohne Sitzung: 401, bei Serverfehler ApiError', async () => {
    const { client } = setup(() =>
      reply(404, { error: 'not_found', message: 'Weg.' })
    )
    await expect(client.download('/x')).rejects.toMatchObject({ status: 401 })
    client.adopt({ token: 't1', refreshToken: 'r1', expiresIn: 900 })
    await expect(client.download('/x')).rejects.toMatchObject({
      status: 404,
      message: 'Weg.',
    })
  })
})
