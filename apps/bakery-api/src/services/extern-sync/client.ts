/**
 * HTTP-Client der Box für den Abgleich mit der VM (TASK-111 T3a, Design §4.3).
 *
 * Alles, was von der VM kommt, ist **unsichere Eingabe**:
 * - feste Adresse (`EXTERN_VM_URL`), Pfade nur aus dem Code; eine Adresse aus
 *   einer Antwort wird nie aufgerufen; `redirect: 'error'`; TLS-Prüfung an
 *   (Node-Standard, kein Proxy, kein `dispatcher`);
 * - jede Anfrage signiert (Ed25519, frische Nonce, `X-Bakery-Inhalt`);
 * - jede Antwort **nur** mit gültiger Signatur des gepinnten Schlüssels
 *   (`extern-vm.pub`, optional `extern-vm-neu.pub`), sonst wird nichts übernommen;
 * - Antwort höchstens 1 MiB (beim Lesen gezählt), `Content-Type: application/json`;
 * - Fehlermeldungen nennen nie Inhalte, Adressen oder Schlüsselpfade.
 */
import { randomBytes } from 'crypto'
import type { KeyObject } from 'crypto'
import { readFileSync } from 'fs'

/* eslint-disable @typescript-eslint/no-var-requires */
const core = require('../extern-sync.core')
/* eslint-enable @typescript-eslint/no-var-requires */

export const ANFRAGE_TIMEOUT_MS = 20_000
export const MEDIEN_TEIL_TIMEOUT_MS = 60_000

/** Deutscher Satz je Fehlercode (für Status, Kachel und `health.sh`). */
export const FEHLER_TEXTE: Record<string, string> = {
  schluessel:
    'Die Schlüssel für den öffentlichen Server sind nicht lesbar oder ungültig.',
  netz: 'Der öffentliche Server ist nicht erreichbar.',
  vm_nicht_erreichbar:
    'Der öffentliche Server ist gerade nicht erreichbar (Vorschalt-Server ohne Antwort der App).',
  zeitueberschreitung: 'Der öffentliche Server antwortet nicht rechtzeitig.',
  antwort_signatur:
    'Die Antwort des öffentlichen Servers ist nicht richtig signiert und wurde verworfen.',
  antwort_form: 'Die Antwort des öffentlichen Servers ist nicht lesbar.',
  antwort_zu_gross: 'Die Antwort des öffentlichen Servers ist zu groß.',
  abgewiesen:
    'Der öffentliche Server hat die Anfrage abgewiesen (Signatur oder Uhrzeit prüfen).',
  gebremst: 'Der öffentliche Server bremst die Anfragen gerade.',
  fehlerstatus: 'Der öffentliche Server meldet einen Fehler.',
  instanz:
    'Der öffentliche Server hat mitten im Abgleich die Datenbank gewechselt.',
  uhr: 'Die Uhren von Box und öffentlichem Server weichen zu stark ab.',
}

export class SyncError extends Error {
  constructor(readonly code: string, readonly status?: number) {
    super(FEHLER_TEXTE[code] ?? 'Der Abgleich ist fehlgeschlagen.')
    this.name = 'SyncError'
  }
}

export interface SyncKeys {
  /** Privater Schlüssel der Box. */
  privat: KeyObject
  /** `extern-vm.pub` und ggf. `extern-vm-neu.pub`. */
  vm: KeyObject[]
}

/**
 * Liest die Schlüssel (bei jedem Lauf neu: ein Schlüsselwechsel braucht keinen
 * Neustart). **Der** Weg dazu ist `ladeSchluessel` (nur Ed25519). Wirft nur
 * `SyncError('schluessel')`, ohne Pfad und ohne Inhalt.
 */
export function ladeSchluesselDateien(files: {
  keyFile: string
  vmPubFile: string
  vmPubNeuFile: string
}): SyncKeys {
  try {
    const privat = core.ladeSchluessel(readFileSync(files.keyFile), 'private')
    const vm = [core.ladeSchluessel(readFileSync(files.vmPubFile), 'public')]
    let neu: Buffer | null = null
    try {
      neu = readFileSync(files.vmPubNeuFile)
    } catch (error) {
      // Die Datei ist optional: nur „gibt es nicht“ ist in Ordnung.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    if (neu) vm.push(core.ladeSchluessel(neu, 'public'))
    return { privat, vm }
  } catch {
    throw new SyncError('schluessel')
  }
}

export interface SyncClientOptions {
  /** `https://<host>` (nur Entwicklung: `http://127.0.0.1:<port>`). */
  baseUrl: string
  keys: () => SyncKeys
  fetch?: typeof fetch
  now?: () => Date
}

export interface SyncAntwort {
  status: number
  body: unknown
  /** Instanz aus der signierten Antwort. */
  instanz: string
  /** Gültig signiert, aber andere Instanz als die zuletzt gesehene. */
  gewechselt: boolean
}

/** Pfad, wie er im Signatur-Text steht und gesendet wird. */
export function syncPfad(pfad: string, query?: Record<string, string>): string {
  if (!/^\/[a-z0-9/_-]*$/i.test(pfad)) {
    throw new TypeError('Ungültiger Pfad')
  }
  const q = query
    ? Object.entries(query)
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        .join('&')
    : ''
  return `${core.SYNC_PFAD}${pfad}${q ? `?${q}` : ''}`
}

async function leseBegrenzt(res: Response, max: number): Promise<Buffer> {
  const laenge = Number(res.headers.get('content-length') ?? '0')
  if (Number.isFinite(laenge) && laenge > max) {
    await res.body?.cancel().catch(() => undefined)
    throw new SyncError('antwort_zu_gross', res.status)
  }
  if (!res.body) return Buffer.alloc(0)
  const reader = res.body.getReader()
  const stuecke: Buffer[] = []
  let summe = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    summe += value.byteLength
    if (summe > max) {
      await reader.cancel().catch(() => undefined)
      throw new SyncError('antwort_zu_gross', res.status)
    }
    stuecke.push(Buffer.from(value))
  }
  return Buffer.concat(stuecke)
}

export class SyncClient {
  private readonly fetchImpl: typeof fetch
  private readonly now: () => Date
  /** Zuletzt gesehene (und akzeptierte) Instanz; steuert `gewechselt`. */
  erwarteteInstanz: string | undefined

  constructor(private readonly options: SyncClientOptions) {
    this.fetchImpl = options.fetch ?? fetch
    this.now = options.now ?? (() => new Date())
  }

  /**
   * Eine signierte Anfrage. `body` wird als JSON gesendet; `raw` (Medien-Teile)
   * als `application/octet-stream`. Wirft `SyncError`; nie mit Inhalt.
   */
  async anfrage(
    methode: 'GET' | 'POST' | 'PUT' | 'DELETE',
    pfad: string,
    opt: {
      query?: Record<string, string>
      body?: unknown
      raw?: Buffer
      timeoutMs?: number
      /** Abbruch von außen (Medien-Upload). */
      signal?: AbortSignal
      /** Erwartete Instanz nur für diese Anfrage (statt `erwarteteInstanz`). */
      instanz?: string
    } = {}
  ): Promise<SyncAntwort> {
    const keys = this.options.keys()
    const fullPath = syncPfad(pfad, opt.query)
    const koerper: Buffer | undefined =
      opt.raw !== undefined
        ? opt.raw
        : opt.body !== undefined
        ? Buffer.from(JSON.stringify(opt.body), 'utf8')
        : undefined
    if (
      koerper &&
      koerper.length > core.JSON_MAX_BYTES &&
      opt.raw === undefined
    )
      throw new SyncError('antwort_zu_gross')
    const nonce = randomBytes(16).toString('base64url')
    const zeit = String(Math.floor(this.now().getTime() / 1000))
    const inhalt = core.inhaltHash(koerper)
    const signatur = core.signiere(
      keys.privat,
      core.signaturText('anfrage', {
        methode,
        pfad: fullPath,
        zeit,
        nonce,
        inhalt,
      })
    )
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-Bakery-Zeit': zeit,
      'X-Bakery-Nonce': nonce,
      'X-Bakery-Inhalt': inhalt,
      'X-Bakery-Signatur': signatur,
    }
    if (koerper) {
      headers['Content-Type'] =
        opt.raw !== undefined ? 'application/octet-stream' : 'application/json'
    }
    let res: Response
    try {
      res = await this.fetchImpl(new URL(fullPath, this.options.baseUrl), {
        method: methode,
        headers,
        body: koerper ? new Uint8Array(koerper) : undefined,
        redirect: 'error',
        signal: opt.signal
          ? AbortSignal.any([
              AbortSignal.timeout(opt.timeoutMs ?? ANFRAGE_TIMEOUT_MS),
              opt.signal,
            ])
          : AbortSignal.timeout(opt.timeoutMs ?? ANFRAGE_TIMEOUT_MS),
      })
    } catch (error) {
      const name = (error as { name?: string } | null)?.name
      throw new SyncError(
        name === 'TimeoutError' || name === 'AbortError'
          ? 'zeitueberschreitung'
          : 'netz'
      )
    }
    const bytes = await leseBegrenzt(res, core.JSON_MAX_BYTES).catch(
      (error) => {
        if (error instanceof SyncError) throw error
        throw new SyncError('netz', res.status)
      }
    )
    // Ein nacktes 502/503/504 ohne jeden X-Bakery-Header kommt vom Vorschalt-Server
    // (Caddy), nicht von der App: „nicht erreichbar“, nächster Lauf versucht es
    // wieder. Vom Körper wird nichts gelesen. Alles andere ohne Signatur bleibt
    // `antwort_signatur`.
    if (
      [502, 503, 504].includes(res.status) &&
      res.headers.get('x-bakery-instanz') === null &&
      res.headers.get('x-bakery-signatur') === null
    ) {
      throw new SyncError('vm_nicht_erreichbar', res.status)
    }
    // Jede Antwort muss signiert sein - auch Fehler (401, 429, 5xx): sonst könnte
    // jemand zwischen Box und VM der Box einen Fehler vorspielen. Erst danach
    // wird der Status gedeutet.
    const geprueft = core.pruefeAntwort({
      headers: {
        'x-bakery-instanz': res.headers.get('x-bakery-instanz') ?? undefined,
        'x-bakery-signatur': res.headers.get('x-bakery-signatur') ?? undefined,
      },
      status: res.status,
      nonce,
      bodyBytes: bytes,
      schluessel: keys.vm,
      instanz: opt.instanz ?? this.erwarteteInstanz,
    }) as
      | { ok: true; value: { instanz: string; gewechselt: boolean } }
      | { ok: false }
    if (!geprueft.ok) throw new SyncError('antwort_signatur', res.status)
    // Mitten im Lauf wechselt die Instanz nicht: sonst gilt nichts mehr
    if (geprueft.value.gewechselt) throw new SyncError('instanz', res.status)
    if (res.status === 401) throw new SyncError('abgewiesen', 401)
    if (res.status === 429) throw new SyncError('gebremst', 429)
    if (res.status < 200 || res.status >= 300) {
      throw new SyncError('fehlerstatus', res.status)
    }
    const typ = (res.headers.get('content-type') ?? '').toLowerCase()
    if (!/^application\/json(\s*;|$)/.test(typ))
      throw new SyncError('antwort_form', res.status)
    let body: unknown
    try {
      body = bytes.length ? JSON.parse(bytes.toString('utf8')) : null
    } catch {
      throw new SyncError('antwort_form', res.status)
    }
    return {
      status: res.status,
      body,
      instanz: geprueft.value.instanz,
      gewechselt: geprueft.value.gewechselt,
    }
  }
}
