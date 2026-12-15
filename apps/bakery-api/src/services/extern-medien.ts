/**
 * Öffentliche Medien-Links (TASK-102). Instagram lädt Fotos und Videos von
 * einer öffentlichen URL. Statt die Mediathek zu öffnen, gibt es je Datei
 * einen kurzlebigen, signierten Link:
 *
 *   <EXTERN_BASIS_URL>/api/extern/medien/<token>
 *   token = base64url({ m: medienId, e: Ablauf in Sekunden }) + '.' + HMAC-SHA256
 *
 * Der Link gilt eine Stunde und nur für diese eine Datei; wer ihn hat, kann
 * nichts anderes abrufen (kein Verzeichnis, keine zweite ID). Das Signier-
 * Geheimnis ist `EXTERN_MEDIEN_SECRET` (mind. 32 Zeichen); ohne wird bei jedem
 * Start ein zufälliges erzeugt (die Links überleben dann keinen Neustart -
 * für den Veröffentlichungslauf reicht das).
 *
 * `router()` ist ein eigenständiger Baustein: TASK-104 hängt ihn unter
 * `/api/extern/medien` ein (siehe `docs/api/beitraege-kanaele.md`).
 */
import { createHmac, randomBytes, timingSafeEqual } from 'crypto'

import { Router } from 'express'

export const MEDIEN_LINK_SEKUNDEN = 3600
export const MEDIEN_PFAD = '/api/extern/medien'

export interface MedienDatei {
  path: string
  mime: string
  size: number
}

export interface ExternMedienOptions {
  /** Signier-Geheimnis; Standard `EXTERN_MEDIEN_SECRET`, sonst zufällig. */
  secret?: string
  /** Öffentliche Basis-URL ohne Pfad; Standard `EXTERN_BASIS_URL` (leer = aus). */
  basisUrl?: string | null
  now?: () => Date
}

function b64(data: string): string {
  return Buffer.from(data).toString('base64url')
}

export class ExternMedien {
  private readonly secret: Buffer
  private readonly now: () => Date
  private readonly basis: string | null

  constructor(options: ExternMedienOptions = {}) {
    const given = (
      options.secret ??
      process.env['EXTERN_MEDIEN_SECRET'] ??
      ''
    ).trim()
    this.secret = given.length >= 32 ? Buffer.from(given) : randomBytes(32)
    this.now = options.now ?? (() => new Date())
    const raw =
      options.basisUrl !== undefined
        ? options.basisUrl
        : process.env['EXTERN_BASIS_URL']
    const basis = (raw ?? '').trim().replace(/\/+$/, '')
    this.basis = /^https:\/\/[^\s/]+$/i.test(basis) ? basis : null
  }

  /** Ist eine öffentliche Basis-URL (https, ohne Pfad) eingestellt? */
  get verfuegbar(): boolean {
    return this.basis !== null
  }

  private sign(payload: string): string {
    return createHmac('sha256', this.secret).update(payload).digest('base64url')
  }

  token(medienId: number): string {
    const exp = Math.floor(this.now().getTime() / 1000) + MEDIEN_LINK_SEKUNDEN
    const payload = b64(JSON.stringify({ m: medienId, e: exp }))
    return `${payload}.${this.sign(payload)}`
  }

  /** Die ID, wenn Signatur und Frist stimmen, sonst `null`. */
  verify(token: string): number | null {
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
      if (
        !Number.isInteger(data.m) ||
        data.m <= 0 ||
        !Number.isInteger(data.e)
      ) {
        return null
      }
      if (data.e * 1000 < this.now().getTime()) return null
      return data.m
    } catch {
      return null
    }
  }

  /**
   * `oeffentlicheMedienUrl(medienId)`: der Link, den Instagram abruft, oder
   * `null`, wenn kein öffentlicher Zugang eingestellt ist.
   */
  oeffentlicheMedienUrl(medienId: number): string | null {
    if (!this.basis) return null
    return `${this.basis}${MEDIEN_PFAD}/${this.token(medienId)}`
  }

  /**
   * Router für `GET /:token` (unter `/api/extern/medien` einhängen, ohne
   * Sitzungs-Guard). Jeder Fehler (Signatur, Frist, Datei) antwortet gleich
   * mit 404 - der Link verrät nichts.
   */
  router(find: (id: number) => Promise<MedienDatei | null>): Router {
    const router = Router()
    router.get('/:token', async (req, res) => {
      const id = this.verify(String(req.params['token']))
      const file = id === null ? null : await find(id).catch(() => null)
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
