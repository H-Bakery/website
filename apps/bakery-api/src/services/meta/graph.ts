/**
 * Graph-API-Zugang (TASK-102): Konstanten, Zugangsdaten aus Dateien, ein
 * kleiner Client mit einspritzbarem `fetch` (Tests: Attrappe, nie Netz) und
 * die Übersetzung von Meta-Fehlern in verständliche deutsche Texte.
 *
 * Das Token steht nur in der Datei `META_TOKEN_FILE` (root:bakery 640) und
 * wird bei jedem Aufruf frisch gelesen (Erneuern ohne Neustart). Es geht nur
 * im `Authorization`-Header hinaus - nie in einer URL, nie ins Log, nie in
 * eine Fehlermeldung.
 */
import * as fs from 'fs'

/** Graph-API-Version aller Aufrufe. Beim Anheben `docs/api/beitraege-kanaele.md` prüfen. */
export const GRAPH_VERSION = 'v27.0'
export const GRAPH_HOST = 'https://graph.facebook.com'
/** Höchstens so viele Beiträge je Kanal in 24 Stunden (Meta erlaubt mehr). */
/**
 * Zeitlimit je HTTP-Anfrage. Der Veröffentlichungsjob bricht einen Adapter nach
 * 2 Minuten ab; der Instagram-Adapter hält sich an `ADAPTER_BUDGET_MS` und
 * lässt danach höchstens noch eine Anfrage laufen (90 + 25 < 120 s).
 */
export const REQUEST_TIMEOUT_MS = 25000
export const ADAPTER_BUDGET_MS = 90000
export const DEFAULT_TAGESLIMIT = 6
/** Warnung, wenn das Token in weniger als so vielen Tagen abläuft. */
export const TOKEN_WARN_TAGE = 14

export type FetchLike = (
  url: string,
  init?: {
    method?: string
    headers?: Record<string, string>
    body?: string | FormData
    signal?: AbortSignal
  }
) => Promise<{ status: number; json(): Promise<unknown> }>

export interface MetaConfig {
  tokenFile: string | null
  igUserId: string | null
  fbPageId: string | null
  appId: string | null
  appSecretFile: string | null
  tageslimit: number
}

export function loadMetaConfig(
  env: NodeJS.ProcessEnv = process.env
): MetaConfig {
  const text = (k: string) => (env[k] ?? '').trim() || null
  const limit = Number(env['BEITRAEGE_TAGESLIMIT'])
  return {
    tokenFile: text('META_TOKEN_FILE'),
    igUserId: text('IG_USER_ID'),
    fbPageId: text('FB_PAGE_ID'),
    appId: text('META_APP_ID'),
    appSecretFile: text('META_APP_SECRET_FILE'),
    tageslimit:
      Number.isInteger(limit) && limit > 0 && limit <= 50
        ? limit
        : DEFAULT_TAGESLIMIT,
  }
}

/**
 * Fehler mit einem Text, den man dem Inhaber zeigen darf (nie Token, nie der
 * Rohtext von Meta). Nur `userMessage` wird am Beitrag gespeichert.
 */
export class ChannelError extends Error {
  constructor(
    readonly userMessage: string,
    readonly kind:
      | 'token'
      | 'rechte'
      | 'limit'
      | 'konfiguration'
      | 'medium'
      | 'netz'
      | 'meta' = 'meta',
    /** Wird im Kanalergebnis gespeichert und dem nächsten Versuch als `fortsetzen` übergeben. */
    readonly zustand?: Record<string, unknown>
  ) {
    super(userMessage)
    this.name = 'ChannelError'
  }
}

export const TOKEN_HINWEIS =
  'Zugangs-Token abgelaufen oder ungültig - Token erneuern (Runbook „Token erneuern“).'

/** Meta-Fehlerobjekt → deutscher Text. Gibt höchstens Codes weiter, nie Meta-Text. */
export function mapGraphError(
  status: number,
  body: unknown,
  fallback = 'Meta hat die Anfrage abgelehnt'
): ChannelError {
  const err = (body as { error?: Record<string, unknown> } | null)?.error
  const code = typeof err?.['code'] === 'number' ? err['code'] : null
  const sub =
    typeof err?.['error_subcode'] === 'number' ? err['error_subcode'] : null
  if (code === 190 || status === 401)
    return new ChannelError(TOKEN_HINWEIS, 'token')
  if (
    code === 10 ||
    code === 200 ||
    (code !== null && code >= 200 && code < 300)
  ) {
    return new ChannelError(
      'Berechtigung fehlt (z. B. instagram_content_publish oder pages_manage_posts) - Token mit allen Rechten neu erzeugen (Runbook).',
      'rechte'
    )
  }
  if (
    code === 4 ||
    code === 17 ||
    code === 32 ||
    code === 613 ||
    code === 368
  ) {
    return new ChannelError(
      'Meta bremst oder sperrt gerade (Limit erreicht) - später erneut versuchen.',
      'limit'
    )
  }
  if (code === 100 && sub === 33) {
    return new ChannelError(
      'Konto oder Seite nicht gefunden - IG_USER_ID / FB_PAGE_ID prüfen.',
      'konfiguration'
    )
  }
  const parts = [fallback, code !== null ? `Code ${code}` : `HTTP ${status}`]
  if (sub !== null) parts.push(`Unter-Code ${sub}`)
  return new ChannelError(`${parts[0]} (${parts.slice(1).join(', ')}).`, 'meta')
}

export class GraphClient {
  constructor(
    private readonly config: MetaConfig,
    private readonly fetchImpl: FetchLike = (url, init) =>
      fetch(url, init as RequestInit) as ReturnType<FetchLike>,
    private readonly timeoutMs = REQUEST_TIMEOUT_MS
  ) {}

  get cfg(): MetaConfig {
    return this.config
  }

  /** Das Token aus der Datei; `null`, wenn nicht eingerichtet. */
  readToken(): string | null {
    if (!this.config.tokenFile) return null
    try {
      const token = fs.readFileSync(this.config.tokenFile, 'utf8').trim()
      return token === '' ? null : token
    } catch {
      return null
    }
  }

  requireToken(): string {
    const token = this.readToken()
    if (!token) {
      throw new ChannelError(
        'Nicht eingerichtet: Token-Datei (META_TOKEN_FILE) fehlt oder ist leer.',
        'konfiguration'
      )
    }
    return token
  }

  readAppSecret(): string | null {
    if (!this.config.appSecretFile) return null
    try {
      return fs.readFileSync(this.config.appSecretFile, 'utf8').trim() || null
    } catch {
      return null
    }
  }

  /**
   * Ein Aufruf. `GET`: Parameter in der Query; `POST`: Formular (oder
   * `FormData`, wenn `form` gegeben). Wirft `ChannelError`.
   */
  async call<T = Record<string, unknown>>(
    method: 'GET' | 'POST',
    path: string,
    params: Record<string, string | number | undefined> = {},
    options: { form?: FormData; token?: string } = {}
  ): Promise<T> {
    const token = options.token ?? this.requireToken()
    const clean: Record<string, string> = {}
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) clean[k] = String(v)
    }
    let url = `${GRAPH_HOST}/${GRAPH_VERSION}/${path.replace(/^\//, '')}`
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    }
    let body: string | FormData | undefined
    if (method === 'GET') {
      const q = new URLSearchParams(clean).toString()
      if (q) url += `?${q}`
    } else if (options.form) {
      for (const [k, v] of Object.entries(clean)) options.form.append(k, v)
      body = options.form
    } else {
      headers['Content-Type'] = 'application/x-www-form-urlencoded'
      body = new URLSearchParams(clean).toString()
    }
    let res: Awaited<ReturnType<FetchLike>>
    try {
      res = await this.fetchImpl(url, {
        method,
        headers,
        body,
        signal: AbortSignal.timeout(this.timeoutMs),
      })
    } catch {
      throw new ChannelError(
        'Meta ist nicht erreichbar (Netz oder Zeitüberschreitung).',
        'netz'
      )
    }
    let json: unknown = null
    try {
      json = await res.json()
    } catch {
      json = null
    }
    if (res.status < 200 || res.status >= 300)
      throw mapGraphError(res.status, json)
    if (json && typeof json === 'object' && 'error' in json) {
      throw mapGraphError(res.status, json)
    }
    return (json ?? {}) as T
  }
}

export interface TokenInfo {
  gueltig: boolean
  /** Ablauf; `null` = läuft nicht ab (Seiten-Token aus langlebigem Nutzer-Token). */
  ablauf: Date | null
  scopes: string[]
}

/**
 * `debug_token`: mit App-Token (`META_APP_ID` + Secret-Datei), sonst mit dem
 * Token selbst. Fehlt `expires_at` oder ist es 0, läuft das Token nicht ab.
 */
export async function inspectToken(client: GraphClient): Promise<TokenInfo> {
  const token = client.requireToken()
  const secret = client.readAppSecret()
  const appId = client.cfg.appId
  const accessToken = appId && secret ? `${appId}|${secret}` : token
  const out = await client.call<{
    data?: { is_valid?: boolean; expires_at?: number; scopes?: string[] }
  }>('GET', 'debug_token', { input_token: token }, { token: accessToken })
  const data = out.data ?? {}
  const exp = typeof data.expires_at === 'number' ? data.expires_at : 0
  return {
    gueltig: data.is_valid === true,
    ablauf: exp > 0 ? new Date(exp * 1000) : null,
    scopes: Array.isArray(data.scopes) ? data.scopes : [],
  }
}
