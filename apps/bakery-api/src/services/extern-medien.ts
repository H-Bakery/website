/**
 * Öffentliche Medien-Links (TASK-102). Instagram lädt Fotos und Videos von
 * einer öffentlichen URL. Statt die Mediathek zu öffnen, gibt es je Datei
 * einen kurzlebigen, signierten Link:
 *
 *   <EXTERN_BASIS_URL>/api/extern/medien/<token>
 *   token = base64url({ z, m: medienId, b: beitragId, v: Variante, e: Ablauf }) + '.' + HMAC-SHA256
 *
 * Der Link gilt eine Stunde und nur für diese eine Datei dieses Beitrags; wer
 * ihn hat, kann nichts anderes abrufen (kein Verzeichnis, keine zweite ID).
 * Das Signier-Geheimnis kommt aus `EXTERN_MEDIEN_SECRET` oder der Datei
 * `EXTERN_MEDIEN_SECRET_FILE` (mind. 32 Zeichen). Es gibt **keinen**
 * Zufalls-Ersatz: ohne gültiges Geheimnis (und bei gesetzter `EXTERN_BASIS_URL`
 * mit lauter Warnung beim Start) erzeugt der Baustein keine Links.
 *
 * `router()` ist ein eigenständiger Baustein: TASK-104 hängt ihn unter
 * `/api/extern/medien` ein (siehe `docs/api/beitraege-kanaele.md`).
 */
import * as fs from 'fs'
import { createHmac, timingSafeEqual } from 'crypto'

import { Router } from 'express'

export const MEDIEN_LINK_SEKUNDEN = 3600
export const MEDIEN_PFAD = '/api/extern/medien'
export const MIN_SECRET_LENGTH = 32

/** Zuschnitt der ausgelieferten Datei: Original, Instagram-Feed oder -Story. */
export type MedienVariante = 'original' | 'feed' | 'story'
const VARIANTEN: readonly string[] = ['original', 'feed', 'story']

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

export interface ExternMedienOptions {
  /** Signier-Geheimnis; Standard `EXTERN_MEDIEN_SECRET`, sonst die Datei `EXTERN_MEDIEN_SECRET_FILE`. */
  secret?: string
  /** Öffentliche Basis-URL ohne Pfad; Standard `EXTERN_BASIS_URL` (leer = aus). */
  basisUrl?: string | null
  now?: () => Date
}

function b64(data: string): string {
  return Buffer.from(data).toString('base64url')
}

function readSecret(env: NodeJS.ProcessEnv): string {
  const direct = (env['EXTERN_MEDIEN_SECRET'] ?? '').trim()
  if (direct) return direct
  const file = (env['EXTERN_MEDIEN_SECRET_FILE'] ?? '').trim()
  if (!file) return ''
  try {
    return fs.readFileSync(file, 'utf8').trim()
  } catch {
    return ''
  }
}

export class ExternMedien {
  private readonly secret: Buffer | null
  private readonly now: () => Date
  private readonly basis: string | null
  /** Warum es keine Links gibt (für Start-Warnung und Status), sonst `null`. */
  readonly problem: string | null

  constructor(options: ExternMedienOptions = {}) {
    const given = (options.secret ?? readSecret(process.env)).trim()
    this.now = options.now ?? (() => new Date())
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
    if (given.length < MIN_SECRET_LENGTH) {
      this.secret = null
      if (basisRaw !== '') {
        problem =
          given === ''
            ? 'EXTERN_MEDIEN_SECRET (oder EXTERN_MEDIEN_SECRET_FILE) fehlt - ohne Geheimnis gibt es keine öffentlichen Medien-Links, Instagram kann nicht posten.'
            : `EXTERN_MEDIEN_SECRET ist kürzer als ${MIN_SECRET_LENGTH} Zeichen - es gibt keine öffentlichen Medien-Links.`
      }
    } else {
      this.secret = Buffer.from(given)
    }
    this.problem = problem
    if (problem) console.warn(`[WARN] [beitraege] ${problem}`)
  }

  /** Gibt es eine öffentliche Basis-URL (https, ohne Pfad) und ein gültiges Geheimnis? */
  get verfuegbar(): boolean {
    return this.basis !== null && this.secret !== null
  }

  private sign(payload: string): string {
    return createHmac('sha256', this.secret ?? Buffer.alloc(0))
      .update(payload)
      .digest('base64url')
  }

  token(link: MedienLink): string {
    const exp = Math.floor(this.now().getTime() / 1000) + MEDIEN_LINK_SEKUNDEN
    const payload = b64(
      JSON.stringify({
        z: 'medium',
        m: link.medienId,
        b: link.beitragId,
        v: link.variante,
        e: exp,
      })
    )
    return `${payload}.${this.sign(payload)}`
  }

  /** Medium, Beitrag und Variante, wenn Signatur, Zweck und Frist stimmen, sonst `null`. */
  verify(token: string): MedienLink | null {
    if (!this.secret) return null
    const [payload, sig, extra] = String(token).split('.')
    if (!payload || !sig || extra !== undefined) return null
    const expected = Buffer.from(this.sign(payload))
    const actual = Buffer.from(sig)
    if (
      expected.length !== actual.length ||
      !timingSafeEqual(expected, actual)
    ) {
      return null
    }
    try {
      const data = JSON.parse(
        Buffer.from(payload, 'base64url').toString('utf8')
      )
      if (data.z !== 'medium') return null
      for (const k of ['m', 'b', 'e']) {
        if (!Number.isInteger(data[k])) return null
      }
      if (data.m <= 0 || data.b <= 0) return null
      if (!VARIANTEN.includes(data.v)) return null
      if (data.e * 1000 < this.now().getTime()) return null
      return { medienId: data.m, beitragId: data.b, variante: data.v }
    } catch {
      return null
    }
  }

  /**
   * `oeffentlicheMedienUrl(medienId, { beitragId, variante })`: der Link, den
   * Instagram abruft, oder `null`, wenn kein öffentlicher Zugang eingestellt
   * ist. Der Link gehört zu genau einem Beitrag (C1).
   */
  oeffentlicheMedienUrl(
    medienId: number,
    opts: { beitragId: number; variante?: MedienVariante }
  ): string | null {
    if (!this.basis || !this.secret) return null
    const token = this.token({
      medienId,
      beitragId: opts.beitragId,
      variante: opts.variante ?? 'original',
    })
    return `${this.basis}${MEDIEN_PFAD}/${token}`
  }

  /**
   * Router für `GET /:token` (unter `/api/extern/medien` einhängen, ohne
   * Sitzungs-Guard). Jeder Fehler (Signatur, Frist, Beitrag, Datei) antwortet
   * gleich mit 404 - der Link verrät nichts.
   */
  router(find: (link: MedienLink) => Promise<MedienDatei | null>): Router {
    const router = Router()
    router.get('/:token', async (req, res) => {
      const link = this.verify(String(req.params['token']))
      const file = link === null ? null : await find(link).catch(() => null)
      if (!file) {
        res.status(404).type('text/plain').send('Nicht gefunden.')
        return
      }
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Cache-Control', 'private, max-age=300')
      res.sendFile(
        file.path,
        { headers: { 'Content-Type': file.mime } },
        (err) => {
          if (err && !res.headersSent) {
            res.status(404).type('text/plain').send('Nicht gefunden.')
          }
        }
      )
    })
    return router
  }
}
