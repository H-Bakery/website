/**
 * API-Client der externen Apps (TASK-104): Bearer-Token, Erneuerung mit
 * Rotation, Abmelden. Nur `fetch` und `Storage` - kein React, kein Framework.
 *
 * - Access-Token (15 min) wird kurz vor Ablauf und nach einem 401 erneuert,
 *   genau einmal gleichzeitig (ein Flug).
 * - Tab-Kennung: `sessionStorage` wird beim Duplizieren eines Tabs kopiert;
 *   zwei Tabs würden dasselbe Refresh-Token rotieren, die Wiederverwendungs-
 *   Erkennung der API beendete die ganze Sitzung. Jeder Tab hat deshalb eine
 *   Kennung, die er mit einem Herzschlag in einem kleinen Verzeichnis
 *   (`localStorage`, nur Kennungen, keine Token) meldet. Findet ein Tab seine
 *   (kopierte) Kennung dort lebendig, ist er ein Duplikat: er verwirft das
 *   geerbte Token und zeigt die Anmeldung; der Original-Tab bleibt angemeldet.
 * - 409 `refresh_superseded` bzw. 401: die Sitzung ist weg, Speicher leeren.
 * - Ist die Erneuerung endgültig abgelehnt (401), ist die Sitzung weg: der
 *   Speicher wird geleert und `onSessionChange` meldet es.
 * - Fehler tragen `message` (deutsch, von der API) und `code`.
 */

export type ExternKind = 'partner' | 'kunde'

export interface StoredSession {
  token: string
  refreshToken: string
  /** Ablauf des Access-Tokens, ms seit 1970. */
  expiresAt: number
}

export interface IssuedTokens {
  token: string
  refreshToken: string
  expiresIn: number
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: unknown
  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export interface ExternClientOptions {
  /** Basis-URL der API ohne `/api/extern`, z. B. `https://api.example.test`. */
  baseUrl: string
  kind: ExternKind
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
  fetchImpl?: typeof fetch
  now?: () => number
  /** Wie viele ms vor Ablauf schon erneuert wird (Standard 30 s). */
  refreshSkewMs?: number
  /**
   * Verzeichnis der lebenden Tabs (nur Kennungen), tabübergreifend: Standard
   * `localStorage`; `null` schaltet die Duplikat-Erkennung ab.
   */
  registry?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
}

const TAB_ALIVE_MS = 6000
const TAB_BEAT_MS = 2000

type Listener = () => void

const NETWORK_MESSAGE =
  'Keine Verbindung zum Server. Bitte Internetverbindung prüfen und erneut versuchen.'

export function createExternClient(options: ExternClientOptions) {
  const root = `${options.baseUrl.replace(/\/+$/, '')}/api/extern`
  const storageKey = `bakery-extern-${options.kind}`
  const now = options.now ?? Date.now
  const skew = options.refreshSkewMs ?? 30_000
  const doFetch: typeof fetch =
    options.fetchImpl ?? ((...args) => globalThis.fetch(...args))
  const listeners = new Set<Listener>()
  let memory: StoredSession | null | undefined
  let tabChecked = false
  let inflight: Promise<StoredSession | null> | null = null

  function store() {
    if (options.storage !== undefined) return options.storage
    try {
      // sessionStorage, nicht localStorage: /app und /partner teilen eine Origin,
      // und localStorage bliebe über Tabs und Neustarts für jedes Skript dieser
      // Origin lesbar. Hier lebt nur das Refresh-Token, nur bis der Tab zugeht.
      return typeof window === 'undefined' ? null : window.sessionStorage
    } catch {
      return null
    }
  }

  function registry() {
    if (options.registry !== undefined) return options.registry
    try {
      return typeof window === 'undefined' ? null : window.localStorage
    } catch {
      return null
    }
  }

  function newTabId() {
    try {
      const c = globalThis.crypto
      if (c && typeof c.randomUUID === 'function') return c.randomUUID()
    } catch {
      // weiter mit Zufallszahl
    }
    return `${now().toString(36)}-${Math.random().toString(36).slice(2)}`
  }

  /**
   * Beim ersten Zugriff: Ist die Tab-Kennung dieses Tabs bei einem anderen,
   * lebenden Tab eingetragen, wurde sessionStorage kopiert (Tab duplizieren).
   */
  function checkTab() {
    if (tabChecked) return
    tabChecked = true
    const reg = registry()
    const st = store()
    if (!reg || !st) return
    const tabKey = `${storageKey}-tab`
    const regKey = `bakery-extern-tabs-${options.kind}`
    const readReg = (): Record<string, number> => {
      try {
        const parsed = JSON.parse(reg.getItem(regKey) ?? '{}')
        return parsed && typeof parsed === 'object' ? parsed : {}
      } catch {
        return {}
      }
    }
    const writeReg = (mutate: (r: Record<string, number>) => void) => {
      try {
        const r = readReg()
        const t = now()
        for (const k of Object.keys(r))
          if (typeof r[k] !== 'number' || t - r[k] > TAB_ALIVE_MS) delete r[k]
        mutate(r)
        reg.setItem(regKey, JSON.stringify(r))
      } catch {
        // kein Speicher: keine Erkennung
      }
    }
    try {
      let id = st.getItem(tabKey)
      const seen = id ? readReg()[id] : undefined
      if (!id || (typeof seen === 'number' && now() - seen < TAB_ALIVE_MS)) {
        if (id) {
          // Duplikat: geerbte Sitzung nicht benutzen (Original bleibt gültig)
          st.removeItem(storageKey)
          memory = null
        }
        id = newTabId()
        st.setItem(tabKey, id)
      }
      const mine = id
      writeReg((r) => {
        r[mine] = now()
      })
      if (typeof window !== 'undefined') {
        const beat = setInterval(
          () =>
            writeReg((r) => {
              r[mine] = now()
            }),
          TAB_BEAT_MS
        )
        window.addEventListener('pagehide', () => {
          clearInterval(beat)
          writeReg((r) => {
            delete r[mine]
          })
        })
      }
    } catch {
      // ohne Speicher keine Erkennung
    }
  }

  function read(): StoredSession | null {
    try {
      const raw = store()?.getItem(storageKey)
      if (!raw) return null
      const parsed = JSON.parse(raw) as Partial<StoredSession>
      if (typeof parsed.refreshToken === 'string' && parsed.refreshToken) {
        // Das Zugriffs-Token wird nie gespeichert: abgelaufen = beim ersten
        // Aufruf kommt über das Refresh-Token ein neues.
        return { token: '', refreshToken: parsed.refreshToken, expiresAt: 0 }
      }
    } catch {
      // kaputter Eintrag = keine Sitzung
    }
    return null
  }

  function session(): StoredSession | null {
    checkTab()
    if (memory === undefined) memory = read()
    return memory
  }

  function emit() {
    listeners.forEach((l) => l())
  }

  function save(next: StoredSession | null) {
    checkTab()
    memory = next
    try {
      if (next) {
        store()?.setItem(
          storageKey,
          JSON.stringify({ refreshToken: next.refreshToken })
        )
      } else store()?.removeItem(storageKey)
    } catch {
      // Kein Speicher: die Sitzung gilt nur bis zum Neuladen.
    }
    emit()
  }

  function adopt(issued: IssuedTokens): StoredSession {
    const next = {
      token: issued.token,
      refreshToken: issued.refreshToken,
      expiresAt: now() + issued.expiresIn * 1000,
    }
    save(next)
    return next
  }

  async function raw(
    method: string,
    path: string,
    body: unknown,
    token: string | null
  ): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (token) headers['Authorization'] = `Bearer ${token}`
    try {
      return await doFetch(`${root}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch {
      throw new ApiError(0, 'network', NETWORK_MESSAGE)
    }
  }

  async function parse<T>(res: Response): Promise<T> {
    let json: unknown = null
    try {
      json = await res.json()
    } catch {
      // keine JSON-Antwort
    }
    const data = (json ?? {}) as Record<string, unknown>
    if (!res.ok) {
      throw new ApiError(
        res.status,
        typeof data['error'] === 'string' ? data['error'] : 'error',
        typeof data['message'] === 'string'
          ? data['message']
          : 'Die Anfrage ist fehlgeschlagen.',
        data
      )
    }
    return data as T
  }

  async function refreshNow(): Promise<StoredSession | null> {
    const current = session()
    if (!current) return null
    const res = await raw(
      'POST',
      '/auth/refresh',
      { refreshToken: current.refreshToken },
      null
    )
    if (res.ok) {
      const json = (await res.json()) as { data: IssuedTokens }
      return adopt(json.data)
    }
    if (res.status === 401 || res.status === 409) {
      // 409 `refresh_superseded`: dieses Token ist verbraucht - die Sitzung ist weg
      save(null)
      return null
    }
    throw new ApiError(
      res.status,
      'refresh_failed',
      'Anmeldung konnte nicht erneuert werden.'
    )
  }

  function refresh(): Promise<StoredSession | null> {
    if (!inflight) {
      inflight = refreshNow().finally(() => {
        inflight = null
      })
    }
    return inflight
  }

  async function validToken(): Promise<string | null> {
    let current = session()
    if (!current) return null
    if (current.expiresAt - now() < skew) current = await refresh()
    return current?.token ?? null
  }

  /** Eine Anfrage; `auth: false` für Anmeldung und öffentliche Daten. */
  async function request<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
    requestOptions: { auth?: boolean } = {}
  ): Promise<T> {
    const authed = requestOptions.auth !== false
    let token = authed ? await validToken() : null
    if (authed && !token) {
      throw new ApiError(401, 'unauthorized', 'Bitte melden Sie sich an.')
    }
    let res = await raw(method, path, body, token)
    if (res.status === 401 && authed) {
      const renewed = await refresh()
      if (!renewed) {
        throw new ApiError(
          401,
          'unauthorized',
          'Sitzung abgelaufen. Bitte melden Sie sich erneut an.'
        )
      }
      token = renewed.token
      res = await raw(method, path, body, token)
    }
    return parse<T>(res)
  }

  /**
   * Lädt eine Datei (z. B. ein PDF) mit der Anmeldung; bei 401 wird einmal
   * erneuert. Fehler kommen wie bei `request` als `ApiError`.
   */
  async function download(
    path: string
  ): Promise<{ blob: Blob; filename: string | null }> {
    let token = await validToken()
    if (!token) {
      throw new ApiError(401, 'unauthorized', 'Bitte melden Sie sich an.')
    }
    let res = await raw('GET', path, undefined, token)
    if (res.status === 401) {
      const renewed = await refresh()
      if (!renewed) {
        throw new ApiError(
          401,
          'unauthorized',
          'Sitzung abgelaufen. Bitte melden Sie sich erneut an.'
        )
      }
      token = renewed.token
      res = await raw('GET', path, undefined, token)
    }
    if (!res.ok) return parse<never>(res)
    const disposition = res.headers.get('Content-Disposition') ?? ''
    const match = /filename="?([^";]+)"?/.exec(disposition)
    return { blob: await res.blob(), filename: match?.[1] ?? null }
  }

  return {
    request,
    download,
    get: <T = unknown>(path: string, o?: { auth?: boolean }) =>
      request<T>('GET', path, undefined, o),
    post: <T = unknown>(path: string, body?: unknown, o?: { auth?: boolean }) =>
      request<T>('POST', path, body ?? {}, o),
    put: <T = unknown>(path: string, body?: unknown) =>
      request<T>('PUT', path, body ?? {}),
    delete: <T = unknown>(path: string) => request<T>('DELETE', path),
    /** Nach Anmeldung/Einladung: die ausgestellten Tokens übernehmen. */
    adopt,
    session,
    isLoggedIn: () => session() !== null,
    /** Beendet die Sitzung auf dem Server (best effort) und lokal. */
    async logout(): Promise<void> {
      const current = session()
      save(null)
      if (current) {
        try {
          await raw(
            'POST',
            '/auth/logout',
            { refreshToken: current.refreshToken },
            null
          )
        } catch {
          // offline: lokal ist sie schon weg
        }
      }
    },
    subscribe(listener: Listener): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export type ExternClient = ReturnType<typeof createExternClient>
