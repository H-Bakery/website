/**
 * Medien für Meta über die VM (TASK-111 T5, Design §6). Instagram und das
 * Facebook-Video holen ihre Datei von einer öffentlichen URL. Die Box hat
 * keine öffentliche Adresse mehr: unmittelbar vor dem Anlegen des Containers
 * lädt sie die fertige Datei in Teilen zu 4 MiB zur VM hoch
 * (`POST /api/sync/v1/medien`, `PUT …/teil/<n>`, `POST …/fertig`), bekommt
 * eine zufällige URL `<EXTERN_BASIS_URL>/api/extern/medien/<Token>` (höchstens
 * 1 h gültig) und löscht die Datei wieder (`DELETE`), sobald Meta sie hat.
 *
 * - Die Box schickt nur ausgehend und signiert jede Anfrage (Ed25519,
 *   `extern-sync.core.js`); eine Antwort ohne gültige Signatur der VM wird
 *   verworfen. Von der VM wird nichts vertraut: Antworten werden mit den
 *   Schemas des Vertrags geprüft, die URL mit `pruefeMedienUrl`, das Ablauf-
 *   datum gegen die Uhr der Box.
 * - Typ und Größe prüft die Box vorher selbst (`MEDIEN_TYPEN`, Magic Bytes);
 *   die VM prüft sie noch einmal.
 * - Der Upload läuft **vor** dem Adapter (der hat nur 90 s Budget) und mit
 *   eigener Gesamtfrist. Ein Abbruch mitten im Upload wird beim nächsten
 *   Versuch beim nächsten Teil fortgesetzt (Fortschritt im Speicher; nach einem
 *   Neustart beginnt der Upload von vorn, Teile dürfen wiederholt werden).
 * - Nie in Logs oder Fehlertexten: URL, Token, Dateinamen.
 */
import * as crypto from 'crypto'
import * as fs from 'fs'

import { Router } from 'express'

import { ChannelError } from './meta/graph'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const core = require('./extern-sync.core')

/** Zuschnitt der Datei: Original, Instagram-Feed oder -Story (nur Bilder unterscheiden sich). */
export type MedienVariante = 'original' | 'feed' | 'story'

/** Altlast der signierten Box-Links (TASK-102); nur noch für die Stubs, bis `app.ts` bereinigt ist (T3b). */
export interface MedienDatei {
  path: string
  mime: string
  size: number
}
export interface MedienLink {
  medienId: number
  beitragId: number
  variante: MedienVariante
}

/** Eine Anfrage an `/api/sync/v1/medien…`. */
export interface MedienAnfrage {
  methode: 'POST' | 'PUT' | 'DELETE'
  /** Voller Pfad, wie signiert (`/api/sync/v1/medien/…`). */
  pfad: string
  /** Roher Körper (Teil) oder `null`. */
  body: Buffer | null
  /** JSON-Körper statt `body`. */
  json?: unknown
  timeoutMs: number
  signal?: AbortSignal
}
export interface MedienAntwort {
  status: number
  /** Geparstes JSON der **geprüften** Antwort (oder `null`). */
  json: unknown
}
/** Schickt eine Anfrage zur VM: signiert, Antwortsignatur geprüft. Wirft bei Netz- und Signaturfehlern. */
export type MedienTransport = (req: MedienAnfrage) => Promise<MedienAntwort>

/** Zeitlimits (Design §4.3): Teil 60 s, übrige Aufrufe 20 s. */
export const TEIL_TIMEOUT_MS = 60_000
export const AUFRUF_TIMEOUT_MS = 20_000
/** Alle Uploads eines Versuchs zusammen (liegt weit unter der Lease von 10 Minuten). */
export const UPLOAD_GESAMT_MS = 5 * 60_000
const ANTWORT_MAX_BYTES = 1024 * 1024
const TEIL_VERSUCHE = 3
/** Ein wiederverwendeter Link muss noch so lange gelten, sonst wird neu hochgeladen. */
export const WIEDERVERWENDEN_MIN_MS = 15 * 60_000

export interface ExternMedienOptions {
  /** Öffentliche Basis-URL ohne Pfad; Standard `EXTERN_BASIS_URL` (leer = aus). */
  basisUrl?: string | null
  /** Zum Testen: eigener Transport. Ohne: signierter `fetch` zu `EXTERN_VM_URL` (nur bei `EXTERN_SYNC=an`). */
  transport?: MedienTransport
  now?: () => Date
  sleep?: (ms: number) => Promise<void>
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

function aufgegeben(): ChannelError {
  return new ChannelError(
    'Das Hochladen der Datei zum öffentlichen Server dauert zu lange - beim nächsten Versuch geht es weiter.',
    'netz'
  )
}

/** Fehlertext je Antwortstatus der VM (nie Text der VM). */
function statusFehler(status: number): ChannelError {
  if (status === 507) {
    return new ChannelError(
      'Auf dem öffentlichen Server ist kein Platz für weitere Medien.',
      'medium'
    )
  }
  if (status === 413 || status === 400 || status === 422) {
    return new ChannelError(
      'Der öffentliche Server hat die Datei abgelehnt (Typ, Größe oder Inhalt prüfen).',
      'medium'
    )
  }
  if (status === 401 || status === 403) {
    return new ChannelError(
      'Der öffentliche Server hat den Abgleich abgelehnt - Schlüssel prüfen (Runbook „VM neu aufbauen“).',
      'konfiguration'
    )
  }
  return new ChannelError(
    'Der öffentliche Server ist gerade nicht erreichbar - beim nächsten Versuch geht es weiter.',
    'netz'
  )
}

function ungueltigeAntwort(): ChannelError {
  return new ChannelError(
    'Der öffentliche Server hat unerwartet geantwortet - beim nächsten Versuch geht es weiter.',
    'netz'
  )
}

function zweiSignale(
  a?: AbortSignal,
  b?: AbortSignal
): AbortSignal | undefined {
  if (a && b) return AbortSignal.any([a, b])
  return a ?? b
}

// ---------------------------------------------------------------- Transport

export interface VmTransportOptions {
  /** `https://<host>` ohne Pfad. */
  vmUrl: string
  privateKey: crypto.KeyObject
  /** `extern-vm.pub` und ggf. `extern-vm-neu.pub`. */
  vmKeys: crypto.KeyObject[]
  fetch?: typeof fetch
  now?: () => Date
}

async function leseBegrenzt(res: Response): Promise<Buffer> {
  const laenge = Number(res.headers.get('content-length') ?? '0')
  if (laenge > ANTWORT_MAX_BYTES) throw ungueltigeAntwort()
  if (!res.body) return Buffer.alloc(0)
  const teile: Buffer[] = []
  let summe = 0
  const reader = res.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    summe += value.length
    if (summe > ANTWORT_MAX_BYTES) {
      await reader.cancel().catch(() => undefined)
      throw ungueltigeAntwort()
    }
    teile.push(Buffer.from(value))
  }
  return Buffer.concat(teile)
}

/** Signierter, ausgehender Client für die Medien-Aufrufe (kein Redirect, TLS-Prüfung an). */
export function erstelleVmTransport(opts: VmTransportOptions): MedienTransport {
  const doFetch = opts.fetch ?? fetch
  const now = opts.now ?? (() => new Date())
  return async (req) => {
    const bytes =
      req.json !== undefined
        ? Buffer.from(JSON.stringify(req.json), 'utf8')
        : req.body
    const nonce = crypto.randomBytes(16).toString('base64url')
    const zeit = String(Math.floor(now().getTime() / 1000))
    const inhalt = core.inhaltHash(bytes ?? Buffer.alloc(0))
    const text = core.signaturText('anfrage', {
      methode: req.methode,
      pfad: req.pfad,
      zeit,
      nonce,
      inhalt,
    })
    const headers: Record<string, string> = {
      'X-Bakery-Zeit': zeit,
      'X-Bakery-Nonce': nonce,
      'X-Bakery-Inhalt': inhalt,
      'X-Bakery-Signatur': core.signiere(opts.privateKey, text),
      Accept: 'application/json',
    }
    if (bytes) {
      headers['Content-Type'] =
        req.json !== undefined ? 'application/json' : 'application/octet-stream'
    }
    const res = await doFetch(`${opts.vmUrl}${req.pfad}`, {
      method: req.methode,
      headers,
      body: bytes ? new Uint8Array(bytes) : undefined,
      redirect: 'error',
      signal: zweiSignale(AbortSignal.timeout(req.timeoutMs), req.signal),
    })
    const antwort = await leseBegrenzt(res)
    const kopf = Object.fromEntries(res.headers.entries())
    const geprueft = core.pruefeAntwort({
      headers: kopf,
      status: res.status,
      nonce,
      bodyBytes: antwort,
      schluessel: opts.vmKeys,
    })
    if (!geprueft.ok) throw ungueltigeAntwort()
    let json: unknown = null
    if (antwort.length > 0) {
      if (!/^application\/json/i.test(kopf['content-type'] ?? '')) {
        throw ungueltigeAntwort()
      }
      try {
        json = JSON.parse(antwort.toString('utf8'))
      } catch {
        throw ungueltigeAntwort()
      }
    }
    return { status: res.status, json }
  }
}

/** Transport aus der Umgebung, nur bei `EXTERN_SYNC=an`; sonst `null` (keine einzige ausgehende Anfrage). */
function transportAusUmgebung(
  env: NodeJS.ProcessEnv,
  now: () => Date
): { transport: MedienTransport | null; problem: string | null } {
  if ((env['EXTERN_SYNC'] ?? '').trim().toLowerCase() !== 'an') {
    return { transport: null, problem: null }
  }
  try {
    const vmUrl = (env['EXTERN_VM_URL'] ?? '').trim().replace(/\/+$/, '')
    const lokalGewollt = env['EXTERN_VM_UNSICHER_LOKAL'] === '1'
    if (lokalGewollt && env['NODE_ENV'] === 'production') {
      return {
        transport: null,
        problem:
          'EXTERN_VM_UNSICHER_LOKAL ist im Produktivbetrieb nicht erlaubt.',
      }
    }
    const lokal = lokalGewollt && /^http:\/\/127\.0\.0\.1(:\d+)?$/.test(vmUrl)
    if (lokal) {
      console.warn(
        '[WARN] [beitraege] EXTERN_VM_UNSICHER_LOKAL ist an: Verbindung zur VM ohne TLS (nur Entwicklung).'
      )
    }
    if (!lokal && !/^https:\/\/[^\s/]+$/i.test(vmUrl)) {
      return {
        transport: null,
        problem:
          'EXTERN_VM_URL muss mit https:// beginnen und darf keinen Pfad enthalten.',
      }
    }
    const lies = (name: string, standard: string) =>
      fs.readFileSync((env[name] ?? '').trim() || standard)
    const privateKey = core.ladeSchluessel(
      lies('EXTERN_SYNC_KEY_FILE', '/etc/bakery/extern-sync.key'),
      'private'
    )
    const vmKeys = [
      core.ladeSchluessel(
        lies('EXTERN_VM_PUBKEY_FILE', '/etc/bakery/extern-vm.pub'),
        'public'
      ),
    ]
    const neu =
      (env['EXTERN_VM_PUBKEY_NEU_FILE'] ?? '').trim() ||
      '/etc/bakery/extern-vm-neu.pub'
    if (fs.existsSync(neu)) {
      vmKeys.push(core.ladeSchluessel(fs.readFileSync(neu), 'public'))
    }
    return {
      transport: erstelleVmTransport({ vmUrl, privateKey, vmKeys, now }),
      problem: null,
    }
  } catch {
    return {
      transport: null,
      problem:
        'Die Schlüssel für den Abgleich mit dem öffentlichen Server sind nicht lesbar (extern-sync.key, extern-vm.pub).',
    }
  }
}

// ------------------------------------------------------------ Upload zur VM

export interface HochgeladenesMedium {
  id: string
  url: string
}

interface Fortschritt {
  id: string
  naechster: number
}

/** Lädt Dateien für Meta zur VM und löscht sie wieder. */
export class ExternMedien {
  private readonly basis: string | null
  private readonly transport: MedienTransport | null
  private readonly now: () => Date
  private readonly sleep: (ms: number) => Promise<void>
  /** Warum es keine öffentlichen Medien gibt (für Start-Warnung und Status), sonst `null`. */
  readonly problem: string | null
  /** Fortschritt je SHA-256: nach einem Abbruch geht es beim nächsten Teil weiter. */
  private readonly fortschritt = new Map<string, Fortschritt>()

  constructor(options: ExternMedienOptions = {}) {
    this.now = options.now ?? (() => new Date())
    this.sleep = options.sleep ?? defaultSleep
    const raw =
      options.basisUrl !== undefined
        ? options.basisUrl
        : process.env['EXTERN_BASIS_URL']
    const basisRaw = (raw ?? '').trim().replace(/\/+$/, '')
    this.basis = /^https:\/\/[^\s/]+$/i.test(basisRaw) ? basisRaw : null
    let problem: string | null = null
    if (basisRaw !== '' && this.basis === null) {
      problem =
        'EXTERN_BASIS_URL muss mit https:// beginnen und darf keinen Pfad enthalten.'
    }
    if (options.transport) {
      this.transport = options.transport
    } else {
      const t = transportAusUmgebung(process.env, this.now)
      this.transport = t.transport
      problem = problem ?? t.problem
      if (t.transport && this.basis === null && problem === null) {
        problem =
          'EXTERN_BASIS_URL fehlt - ohne sie gibt es keine öffentlichen Medien-Links, Instagram kann nicht posten.'
      }
    }
    this.problem = problem
    if (problem) console.warn(`[WARN] [beitraege] ${problem}`)
  }

  /** Gibt es eine öffentliche Basis-URL (https, ohne Pfad) und den Weg zur VM? */
  get verfuegbar(): boolean {
    return this.basis !== null && this.transport !== null
  }

  /** Eine Sitzung bündelt die Dateien eines Veröffentlichungsversuchs (Zählung, Aufräumen). */
  sitzung(): MedienSitzung {
    return new MedienSitzung(this)
  }

  private async aufruf(
    req: MedienAnfrage,
    erwartet: string,
    signal?: AbortSignal
  ): Promise<MedienAntwort & { wert: any }> {
    if (!this.transport) {
      throw new ChannelError(
        'Öffentlicher Zugang fehlt (EXTERN_SYNC, EXTERN_VM_URL oder EXTERN_BASIS_URL ist nicht eingerichtet) - Instagram kann die Medien nicht abrufen.',
        'konfiguration'
      )
    }
    let antwort: MedienAntwort
    try {
      antwort = await this.transport({ ...req, signal })
    } catch (error) {
      if (error instanceof ChannelError) throw error
      if (signal?.aborted) throw aufgegeben()
      throw statusFehler(0)
    }
    if (antwort.status < 200 || antwort.status >= 300)
      return { ...antwort, wert: null }
    if (!erwartet) return { ...antwort, wert: antwort.json }
    const geprueft = core.pruefeNachricht(erwartet, antwort.json)
    if (!geprueft.ok) throw ungueltigeAntwort()
    return { ...antwort, wert: geprueft.value }
  }

  /**
   * Prüft die URL der VM (Präfix, Token) und die Frist **auf der Box**:
   * höchstens `MEDIEN_TTL_MIN` + 5 Minuten, nicht schon abgelaufen.
   */
  private pruefeUrl(url: string, gueltigBis: string, mindestMin = 0): string {
    const r = core.pruefeMedienUrl(url, this.basis ?? '')
    const bis = Date.parse(gueltigBis)
    const jetzt = this.now().getTime()
    let streng = false
    try {
      const u = new URL(url)
      const b = new URL(this.basis ?? '')
      streng =
        u.protocol === 'https:' &&
        u.origin === b.origin &&
        u.username === '' &&
        u.password === '' &&
        u.search === '' &&
        u.hash === '' &&
        /^\/api\/extern\/medien\/[A-Za-z0-9_-]{43}$/.test(u.pathname)
    } catch {
      streng = false
    }
    if (
      !r.ok ||
      !streng ||
      !Number.isFinite(bis) ||
      bis < jetzt + mindestMin * 60_000 ||
      bis <= jetzt ||
      bis > jetzt + (core.MEDIEN_TTL_MIN + 5) * 60_000
    ) {
      throw ungueltigeAntwort()
    }
    return r.value
  }

  /**
   * Lädt `datei` (fertige Variante: JPEG oder MP4) hoch und gibt die
   * öffentliche URL zurück. Gleicher SHA-256 liegt nur einmal auf der VM.
   */
  async hochladen(
    datei: { pfad: string; mime: string },
    signal?: AbortSignal
  ): Promise<HochgeladenesMedium> {
    if (!this.verfuegbar) {
      throw new ChannelError(
        'Öffentlicher Zugang fehlt (EXTERN_SYNC, EXTERN_VM_URL oder EXTERN_BASIS_URL ist nicht eingerichtet) - Instagram kann die Medien nicht abrufen.',
        'konfiguration'
      )
    }
    const grenze = core.MEDIEN_TYPEN[datei.mime] as number | undefined
    let groesse: number
    try {
      groesse = fs.statSync(datei.pfad).size
    } catch {
      throw new ChannelError('Die Mediendatei fehlt.', 'medium')
    }
    if (!grenze || groesse < 1 || groesse > grenze) {
      throw new ChannelError(
        'Die Datei ist für Instagram/Facebook nicht geeignet (Typ oder Größe).',
        'medium'
      )
    }
    const kopf = Buffer.alloc(12)
    const fd = await fs.promises.open(datei.pfad, 'r')
    try {
      await fd.read(kopf, 0, 12, 0)
      if (!core.passtZuTyp(datei.mime, kopf)) {
        throw new ChannelError(
          'Der Inhalt der Datei passt nicht zu ihrem Typ (JPEG oder MP4 erwartet).',
          'medium'
        )
      }
      const sha256 = await this.hashe(datei.pfad)
      const teile = Math.ceil(groesse / core.MEDIEN_TEIL_MAX_BYTES)
      const anlegen = core.pruefeNachricht('medienAnlegenAnfrage', {
        sha256,
        groesse,
        mime: datei.mime,
        teile,
        zweck: 'meta',
      })
      if (!anlegen.ok) {
        throw new ChannelError(
          'Die Datei ist für Instagram/Facebook nicht geeignet (Typ oder Größe).',
          'medium'
        )
      }
      return await this.uebertragen(fd, sha256, anlegen.value, signal)
    } finally {
      await fd.close().catch(() => undefined)
    }
  }

  private hashe(pfad: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const h = crypto.createHash('sha256')
      fs.createReadStream(pfad)
        .on('data', (c) => h.update(c))
        .on('error', () =>
          reject(new ChannelError('Die Mediendatei fehlt.', 'medium'))
        )
        .on('end', () => resolve(h.digest('hex')))
    })
  }

  private async uebertragen(
    fd: fs.promises.FileHandle,
    sha256: string,
    anlegen: { groesse: number; teile: number },
    signal: AbortSignal | undefined,
    neuVersuch = true
  ): Promise<HochgeladenesMedium> {
    let stand = this.fortschritt.get(sha256)
    if (!stand) {
      const a = await this.aufruf(
        {
          methode: 'POST',
          pfad: '/api/sync/v1/medien',
          body: null,
          json: anlegen,
          timeoutMs: AUFRUF_TIMEOUT_MS,
        },
        'medienAnlegenAntwort',
        signal
      )
      if (a.status !== 200 && a.status !== 201) throw statusFehler(a.status)
      if (a.wert.url !== undefined) {
        // Schon fertig auf der VM: kein zweiter Upload - wenn der Link noch lange genug gilt.
        if (a.wert.gueltigBis === undefined) throw ungueltigeAntwort()
        const rest = Date.parse(a.wert.gueltigBis) - this.now().getTime()
        if (rest >= WIEDERVERWENDEN_MIN_MS) {
          return {
            id: a.wert.id,
            url: this.pruefeUrl(a.wert.url, a.wert.gueltigBis),
          }
        }
        // Zu kurz: Datei löschen und frisch hochladen (Meta soll nicht mitten im Abruf verlieren).
        await this.loeschen(a.wert.id)
        if (!neuVersuch) throw ungueltigeAntwort()
        return this.uebertragen(fd, sha256, anlegen, signal, false)
      }
      stand = { id: a.wert.id, naechster: 0 }
      this.fortschritt.set(sha256, stand)
    }
    const id = stand.id
    try {
      for (let n = stand.naechster; n < anlegen.teile; n += 1) {
        if (signal?.aborted) throw aufgegeben()
        const teil = Buffer.alloc(
          Math.min(
            core.MEDIEN_TEIL_MAX_BYTES,
            anlegen.groesse - n * core.MEDIEN_TEIL_MAX_BYTES
          )
        )
        const { bytesRead } = await fd.read(
          teil,
          0,
          teil.length,
          n * core.MEDIEN_TEIL_MAX_BYTES
        )
        if (bytesRead !== teil.length) {
          throw new ChannelError(
            'Die Mediendatei hat sich beim Hochladen geändert.',
            'medium'
          )
        }
        await this.sendeTeil(id, n, teil, signal)
        stand.naechster = n + 1
      }
      const f = await this.aufruf(
        {
          methode: 'POST',
          pfad: `/api/sync/v1/medien/${id}/fertig`,
          body: null,
          timeoutMs: AUFRUF_TIMEOUT_MS,
        },
        'medienFertigAntwort',
        signal
      )
      if (f.status === 404 && neuVersuch) throw new VmVergessen()
      if (f.status !== 200) throw statusFehler(f.status)
      const url = this.pruefeUrl(f.wert.url, f.wert.gueltigBis)
      this.fortschritt.delete(sha256)
      return { id, url }
    } catch (error) {
      if (error instanceof VmVergessen) {
        // Die VM kennt den Upload nicht mehr (Neustart, Aufräumen): einmal von vorn.
        this.fortschritt.delete(sha256)
        if (neuVersuch)
          return this.uebertragen(fd, sha256, anlegen, signal, false)
        throw statusFehler(404)
      }
      // Ein endgültig abgelehnter Upload wird nicht fortgesetzt.
      if (error instanceof ChannelError && error.kind !== 'netz') {
        this.fortschritt.delete(sha256)
      }
      throw error
    }
  }

  private async sendeTeil(
    id: string,
    n: number,
    teil: Buffer,
    signal?: AbortSignal
  ): Promise<void> {
    const p = core.pruefeMedienTeilParameter(id, String(n))
    if (!p.ok) throw ungueltigeAntwort()
    let letzter: ChannelError | null = null
    for (let versuch = 0; versuch < TEIL_VERSUCHE; versuch += 1) {
      if (signal?.aborted) throw aufgegeben()
      try {
        const a = await this.aufruf(
          {
            methode: 'PUT',
            pfad: `/api/sync/v1/medien/${id}/teil/${n}`,
            body: teil,
            timeoutMs: TEIL_TIMEOUT_MS,
          },
          'medienTeilAntwort',
          signal
        )
        if (a.status === 200) return
        if (a.status === 404) throw new VmVergessen()
        const fehler = statusFehler(a.status)
        if (fehler.kind !== 'netz') throw fehler
        letzter = fehler
      } catch (error) {
        if (error instanceof ChannelError && error.kind === 'netz') {
          letzter = error
        } else {
          throw error
        }
      }
      await this.sleep(500 * 2 ** versuch)
    }
    throw letzter ?? statusFehler(0)
  }

  /** `DELETE /medien/:id` (404 = schon weg). Wirft nie. */
  async loeschen(id: string): Promise<boolean> {
    try {
      const a = await this.aufruf(
        {
          methode: 'DELETE',
          pfad: `/api/sync/v1/medien/${id}`,
          body: null,
          timeoutMs: AUFRUF_TIMEOUT_MS,
        },
        'medienLoeschenAntwort'
      )
      return a.status === 200 || a.status === 404
    } catch {
      // Der Link läuft spätestens nach einer Stunde von selbst ab.
      return false
    }
  }

  /** Veraltet: Die Box liefert keine Medien mehr selbst aus (bis `app.ts` bereinigt ist, T3b). */
  router(_find?: (link: MedienLink) => Promise<MedienDatei | null>): Router {
    return Router()
  }
}

class VmVergessen extends Error {}

/**
 * Die Dateien eines Veröffentlichungsversuchs. Dieselbe VM-Datei (gleicher
 * SHA-256, z. B. zweimal dasselbe Bild im Karussell) wird gezählt und erst
 * gelöscht, wenn Meta alle Verwendungen abgeholt hat.
 */
export class MedienSitzung {
  private readonly urls = new Map<number, string>()
  private readonly ids = new Map<number, string>()
  private readonly zaehler = new Map<string, number>()
  private readonly laufend: Promise<boolean>[] = []
  /** Nach Netzfehler/Zeitlimit: fertige Dateien stehen lassen, der nächste Versuch nimmt sie über den SHA-256 wieder. */
  private behalten = false

  constructor(private readonly vm: ExternMedien) {}

  /** `{ Medien-ID → VM-ID }` der Dateien, die noch auf der VM liegen (für den Kanalzustand, damit eine Wiederholung sie löschen kann). */
  vmIds(): Record<number, string> {
    return Object.fromEntries(this.ids)
  }

  /** Dateien eines früheren Versuchs (aus dem Kanalzustand) wieder übernehmen, damit sie gelöscht werden. */
  uebernehmen(gemerkt: unknown): void {
    if (!gemerkt || typeof gemerkt !== 'object') return
    for (const [k, v] of Object.entries(gemerkt as Record<string, unknown>)) {
      const mediumId = Number(k)
      if (
        !Number.isInteger(mediumId) ||
        typeof v !== 'string' ||
        !/^[A-Za-z0-9_-]{22}$/.test(v) ||
        this.ids.has(mediumId)
      ) {
        continue
      }
      this.ids.set(mediumId, v)
      this.zaehler.set(v, (this.zaehler.get(v) ?? 0) + 1)
    }
  }

  /** Lädt die Dateien hoch → `{ Medien-ID → URL }`. Bei einem Fehler räumt der Aufrufer mit `aufraeumen()` auf. */
  async bereitstellen(
    dateien: { id: number; pfad: string; mime: string }[],
    signal?: AbortSignal
  ): Promise<Record<number, string>> {
    const frist = AbortSignal.timeout(UPLOAD_GESAMT_MS)
    const sig = zweiSignale(frist, signal)
    for (const d of dateien) {
      let h: HochgeladenesMedium
      try {
        h = await this.vm.hochladen(d, sig)
      } catch (error) {
        if (error instanceof ChannelError && error.kind === 'netz') {
          this.behalten = true
        }
        throw error
      }
      // Eine übernommene Datei desselben Mediums (Wiederholung) ersetzen, ohne zu doppelt zu zählen oder zu vergessen.
      const alt = this.ids.get(d.id)
      if (alt !== undefined) {
        const rest = (this.zaehler.get(alt) ?? 1) - 1
        if (rest > 0) {
          this.zaehler.set(alt, rest)
        } else {
          this.zaehler.delete(alt)
          if (alt !== h.id) this.laufend.push(this.vm.loeschen(alt))
        }
      }
      this.urls.set(d.id, h.url)
      this.ids.set(d.id, h.id)
      this.zaehler.set(h.id, (this.zaehler.get(h.id) ?? 0) + 1)
    }
    return Object.fromEntries(this.urls)
  }

  /**
   * Meta hat die Datei (Container `FINISHED`): löschen, sobald keine
   * Verwendung mehr offen ist. Der Aufruf zur VM läuft **sofort**, aber im
   * Hintergrund - er kostet dem Adapter kein Zeitbudget; `aufraeumen()` wartet
   * darauf.
   */
  async abgeholt(mediumId: number): Promise<void> {
    const id = this.ids.get(mediumId)
    if (!id) return
    this.ids.delete(mediumId)
    this.urls.delete(mediumId)
    const rest = (this.zaehler.get(id) ?? 1) - 1
    if (rest > 0) {
      this.zaehler.set(id, rest)
      return
    }
    this.zaehler.delete(id)
    this.laufend.push(this.vm.loeschen(id))
  }

  /** Alles löschen, was noch liegt (Ende des Versuchs, endgültiger Fehler) - außer nach Netzfehler/Zeitlimit beim Hochladen. */
  async aufraeumen(): Promise<void> {
    const offen = new Set(this.ids.values())
    if (!this.behalten) {
      for (const id of offen) this.laufend.push(this.vm.loeschen(id))
    }
    this.ids.clear()
    this.urls.clear()
    this.zaehler.clear()
    await Promise.all(this.laufend.splice(0))
  }
}
