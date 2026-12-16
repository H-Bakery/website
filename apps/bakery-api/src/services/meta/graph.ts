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
/** Video-Uploads gehen an diesen Host (Meta-Vorgabe für `/<page>/videos`). */
export const GRAPH_VIDEO_HOST = 'https://graph-video.facebook.com'
/** Zeitlimit eines Video-Uploads (Datei-Upload an die Seite). */
export const UPLOAD_TIMEOUT_MS = 8 * 60 * 1000
/**
 * Zeitlimit je HTTP-Anfrage. Der Veröffentlichungsjob bricht einen Adapter nach
 * 2 Minuten ab; der Instagram-Adapter hält sich an `ADAPTER_BUDGET_MS` und
 * lässt danach höchstens noch eine Anfrage laufen (90 + 25 < 120 s).
 */
export const REQUEST_TIMEOUT_MS = 25000
export const ADAPTER_BUDGET_MS = 90000
/** Vor `media_publish` muss mindestens so viel Budget übrig sein (Anfrage + Reserve). */
export const PUBLISH_RESERVE_MS = REQUEST_TIMEOUT_MS + 5000
/** Höchstens so viele Beiträge je Kanal in 24 Stunden (Meta erlaubt mehr). */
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

  /**
   * Der Ausgang ist unklar (HTTP 5xx, unlesbare Antwort): die Anfrage kann bei
   * Meta trotzdem angekommen sein. Schreibende Adapter merken sich das.
   */
  unklar = false
}

export const TOKEN_HINWEIS =
  'Zugangs-Token abgelaufen oder ungültig - Token erneuern (Runbook „Token erneuern“).'

/** Meta-Fehler (Code, Unter-Code) → deutscher Text und Art. Nie Meta-Text. */
function describeGraphError(
  code: number | null,
  sub: number | null
): { text: string; kind: ChannelError['kind'] } | null {
  const is = (...ns: number[]) =>
    ns.some((n) => code === n || (sub !== null && sub === n))
  if (code === 190) return { text: TOKEN_HINWEIS, kind: 'token' }
  if (is(9004, 2207052)) {
    return {
      text: 'Instagram kann das Medium nicht abrufen - öffentlichen Zugang prüfen (EXTERN_BASIS_URL, Caddy-Freigabe für /api/extern/medien).',
      kind: 'konfiguration',
    }
  }
  if (is(36000)) {
    return {
      text: 'Instagram: das Bild ist zu groß oder zu klein (Maße prüfen).',
      kind: 'medium',
    }
  }
  if (is(36001)) {
    return {
      text: 'Instagram: das Bildformat wird nicht unterstützt (nur JPEG).',
      kind: 'medium',
    }
  }
  if (is(36003)) {
    return {
      text: 'Instagram: das Seitenverhältnis des Bildes passt nicht (4:5 bis 1,91:1, Story 9:16).',
      kind: 'medium',
    }
  }
  if (is(36004)) {
    return {
      text: 'Instagram: die Bildbeschreibung ist zu lang.',
      kind: 'medium',
    }
  }
  if (is(9, 2207042)) {
    return {
      text: 'Instagram: das Tagesmaximum an Beiträgen ist erreicht - morgen erneut versuchen.',
      kind: 'limit',
    }
  }
  if (is(25, 2207050)) {
    return {
      text: 'Das Instagram-Konto ist eingeschränkt oder nicht erreichbar - in der Instagram-App prüfen.',
      kind: 'rechte',
    }
  }
  if (is(352, 2207026)) {
    return {
      text: 'Instagram: das Videoformat wird nicht unterstützt (MP4, H.264/AAC, Reel höchstens 15 Minuten).',
      kind: 'medium',
    }
  }
  if (is(9007, 2207027)) {
    return {
      text: 'Instagram hat das Medium noch nicht fertig verarbeitet - in einigen Minuten „erneut“ drücken.',
      kind: 'medium',
    }
  }
  if (code === 4 || sub === 2207051) {
    return {
      text: 'Instagram hat den Beitrag als mögliche Spam-Aktion abgelehnt oder gesperrt - in der Instagram-App prüfen, später erneut versuchen.',
      kind: 'limit',
    }
  }
  if (code === 10 || (code !== null && code >= 200 && code < 300)) {
    return {
      text: 'Berechtigung fehlt (z. B. instagram_content_publish oder pages_manage_posts) - Token mit allen Rechten neu erzeugen (Runbook).',
      kind: 'rechte',
    }
  }
  if (code === 17 || code === 32 || code === 613 || code === 368) {
    return {
      text: 'Meta bremst oder sperrt gerade (Limit erreicht) - später erneut versuchen.',
      kind: 'limit',
    }
  }
  if (code === 100 && sub === 33) {
    return {
      text: 'Konto oder Seite nicht gefunden - IG_USER_ID / FB_PAGE_ID prüfen.',
      kind: 'konfiguration',
    }
  }
  if (
    code === -1 ||
    code === -2 ||
    code === 1 ||
    code === 2 ||
    code === 24 ||
    sub === 2207008
  ) {
    return {
      text: 'Meta ist vorübergehend gestört - später erneut versuchen.',
      kind: 'netz',
    }
  }
  return null
}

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
  if (status === 401) return new ChannelError(TOKEN_HINWEIS, 'token')
  const known = describeGraphError(code, sub)
  if (known) return new ChannelError(known.text, known.kind)
  const parts = [code !== null ? `Code ${code}` : `HTTP ${status}`]
  if (sub !== null) parts.push(`Unter-Code ${sub}`)
  return new ChannelError(`${fallback} (${parts.join(', ')}).`, 'meta')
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
    options: {
      form?: FormData
      token?: string
      /** Anderer Host (Video-Upload). */
      host?: string
      /** Zeitlimit dieser einen Anfrage (Standard `REQUEST_TIMEOUT_MS`). */
      timeoutMs?: number
      /** Abbruch von außen (Zeitlimit des Jobs). */
      signal?: AbortSignal
    } = {}
  ): Promise<T> {
    const token = options.token ?? this.requireToken()
    const clean: Record<string, string> = {}
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) clean[k] = String(v)
    }
    let url = `${options.host ?? GRAPH_HOST}/${GRAPH_VERSION}/${path.replace(
      /^\//,
      ''
    )}`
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
    if (options.signal?.aborted) {
      throw new ChannelError('Abgebrochen (Zeitlimit des Auftrags).', 'netz')
    }
    const timeout = AbortSignal.timeout(options.timeoutMs ?? this.timeoutMs)
    const signal = options.signal
      ? AbortSignal.any([timeout, options.signal])
      : timeout
    let res: Awaited<ReturnType<FetchLike>>
    try {
      res = await this.fetchImpl(url, { method, headers, body, signal })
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
    if (res.status < 200 || res.status >= 300) {
      const err = mapGraphError(res.status, json)
      if (res.status >= 500 || json === null) err.unklar = true
      throw err
    }
    if (json && typeof json === 'object' && 'error' in json) {
      throw mapGraphError(res.status, json)
    }
    if (json === null) {
      const err = new ChannelError(
        'Die Antwort von Meta war nicht lesbar.',
        'netz'
      )
      err.unklar = true
      throw err
    }
    return json as T
  }
}

/** Rechte, die der Kanal braucht (Meta-Doku, abgerufen 2026-12-16). */
export const SCOPES_INSTAGRAM = [
  'instagram_basic',
  'instagram_content_publish',
  'pages_read_engagement',
  'pages_show_list',
]
export const SCOPES_FACEBOOK = [
  'pages_manage_posts',
  'pages_read_engagement',
  'pages_show_list',
]

export interface TokenInfo {
  gueltig: boolean
  /** Ablauf; `null` = Meta meldet keinen Ablauf (`expires_at` 0 oder fehlt). */
  ablauf: Date | null
  /** Ende des Datenzugriffs (`data_access_expires_at`), sonst `null`. */
  datenzugriffBis: Date | null
  scopes: string[]
  /** `profile_id` des Tokens (bei Seiten-Token die Seite). */
  profileId: string | null
  /** `false`: nur `/me` geprüft, kein Ablaufdatum bekannt. */
  ablaufBekannt: boolean
}

const dateOf = (sec: unknown): Date | null =>
  typeof sec === 'number' && sec > 0 ? new Date(sec * 1000) : null

/**
 * `debug_token` mit dem App-Token (`META_APP_ID` + `META_APP_SECRET_FILE`,
 * Pflicht für ein Ablaufdatum). Ohne App-Daten bleibt nur `GET /me?fields=id`:
 * das Token funktioniert, der Ablauf ist unbekannt. Hinweis: `input_token`
 * steht bei `debug_token` in der Query (Meta kennt nur GET) - nur zu Meta, nie
 * geloggt.
 */
export async function inspectToken(client: GraphClient): Promise<TokenInfo> {
  const token = client.requireToken()
  const secret = client.readAppSecret()
  const appId = client.cfg.appId
  if (!appId || !secret) {
    const me = await client.call<{ id?: string }>('GET', 'me', { fields: 'id' })
    return {
      gueltig: typeof me.id === 'string',
      ablauf: null,
      datenzugriffBis: null,
      scopes: [],
      profileId: typeof me.id === 'string' ? me.id : null,
      ablaufBekannt: false,
    }
  }
  const out = await client.call<{
    data?: {
      is_valid?: boolean
      expires_at?: number
      data_access_expires_at?: number
      scopes?: string[]
      profile_id?: string
    }
  }>(
    'GET',
    'debug_token',
    { input_token: token },
    { token: `${appId}|${secret}` }
  )
  const data = out.data ?? {}
  return {
    gueltig: data.is_valid === true,
    ablauf: dateOf(data.expires_at),
    datenzugriffBis: dateOf(data.data_access_expires_at),
    scopes: Array.isArray(data.scopes) ? data.scopes : [],
    profileId: typeof data.profile_id === 'string' ? data.profile_id : null,
    ablaufBekannt: true,
  }
}
