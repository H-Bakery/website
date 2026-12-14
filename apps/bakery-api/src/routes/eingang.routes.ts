/**
 * WhatsApp-Eingang (TASK-093).
 *
 * `POST /api/eingang/whatsapp`   nur für den Empfänger auf demselben Rechner:
 *                                `Authorization: Bearer <WHATSAPP_EINGANG_TOKEN>`
 *                                (kein Benutzer, keine Sitzung). Das Token steht in
 *                                der Umgebung; ohne Token antwortet der Endpunkt
 *                                503 `not_configured` - der Eingang bleibt aus.
 *   Body  { messageId, from: '+49…'|null, pushName?, text, receivedAt }
 *   201 { success, data: { id, status } }   neuer Eintrag
 *   200 { success, data: { id, status } }   gleiche `messageId` (oder dieselbe
 *                                           Bestell-Nr. von derselben Nummer)
 *   422 `not_an_order`                      kein Warenkorb-Format; nichts gespeichert
 *   400 `invalid_body`, 413 `payload_too_large` (Text über 8 KB), 401, 503
 *
 * Hinter der Anmeldung (verkauf, inhaber passes):
 *   GET  /api/eingang?status=neu[,uebernommen,verworfen]   { success, data, count }
 *   GET  /api/eingang/:id                                  { success, data }
 *   POST /api/eingang/:id/verwerfen                        { success, data }
 *   POST /api/eingang/:id/uebernommen  { preorderId }      { success, data }
 *   (Übernehmen im Alltag: `POST /api/preorders` mit `inboxId`, eine Transaktion.)
 *
 * Fehler immer über `sendError` (`error` + deutsche `message`).
 */
import { createHash, timingSafeEqual } from 'crypto'
import { Request, Response, Router } from 'express'

import { asyncHandler, bearerToken, requireRole } from '../auth/middleware'
import { EingangService } from '../services/eingang.service'
import { isFailure } from '../services/preorders.service'
import type { Result } from '../services/preorders.service'
import { sendError } from '../utils/http-error'

const READ_ROLES = ['verkauf'] as const

export interface EingangRouterOptions {
  /**
   * Token des Empfängers. Ohne diese Angabe: `WHATSAPP_EINGANG_TOKEN`, bei
   * jeder Anfrage neu gelesen. Leer / `null` = nicht eingerichtet (503).
   */
  token?: string | null
}

export interface EingangRouters {
  /** `POST /api/eingang/whatsapp` - vor dem Sitzungs-Guard einhängen. */
  ingest: Router
  /** Rest unter `/api/eingang` - hinter dem Guard einhängen. */
  inbox: Router
  service: EingangService
}

function fail(res: Response, result: Result<unknown>): boolean {
  if (!isFailure(result)) return false
  sendError(res, result.status, result.error, result.message, result.extra)
  return true
}

const sha256 = (value: string) => createHash('sha256').update(value).digest()

/** Vergleich in konstanter Zeit (über gleich lange Hashes). */
export function tokenMatches(given: string, expected: string): boolean {
  return timingSafeEqual(sha256(given), sha256(expected))
}

/** Kürzere Token gelten als nicht eingerichtet (zu leicht zu erraten). */
export const MIN_TOKEN_LENGTH = 32
let warnedShortToken = false

function configuredToken(options: EingangRouterOptions): string | null {
  const raw =
    'token' in options ? options.token : process.env['WHATSAPP_EINGANG_TOKEN']
  const token = typeof raw === 'string' ? raw.trim() : ''
  if (token === '') return null
  if (token.length < MIN_TOKEN_LENGTH) {
    if (!warnedShortToken) {
      warnedShortToken = true
      // Nie das Token (auch nicht Teile davon) ins Journal.
      console.warn(
        `[WARN] [eingang] WHATSAPP_EINGANG_TOKEN ist kürzer als ${MIN_TOKEN_LENGTH} Zeichen und wird nicht verwendet - der WhatsApp-Eingang bleibt aus.`
      )
    }
    return null
  }
  return token
}

export function createEingangRouters(
  service: EingangService,
  options: EingangRouterOptions = {}
): EingangRouters {
  const ingest = Router()
  ingest.post(
    '/',
    asyncHandler(async (req: Request, res: Response) => {
      const expected = configuredToken(options)
      if (!expected) {
        sendError(
          res,
          503,
          'not_configured',
          'Der WhatsApp-Eingang ist nicht eingerichtet (WHATSAPP_EINGANG_TOKEN fehlt oder ist zu kurz).'
        )
        return
      }
      const given = bearerToken(req)
      if (!given || !tokenMatches(given, expected)) {
        sendError(res, 401, 'unauthorized', 'Das Token ist ungültig.')
        return
      }
      const result = await service.ingest(req.body)
      if (fail(res, result) || !result.ok) return
      res
        .status(result.status === 201 ? 201 : 200)
        .json({ success: true, data: result.data })
    })
  )

  const inbox = Router()
  inbox.get(
    '/',
    requireRole(...READ_ROLES),
    asyncHandler(async (req, res) => {
      const result = await service.list(req.query)
      if (fail(res, result) || !result.ok) return
      res.json({ success: true, data: result.data, count: result.data.length })
    })
  )
  inbox.get(
    '/:id',
    requireRole(...READ_ROLES),
    asyncHandler(async (req, res) => {
      const result = await service.get(req.params['id'])
      if (fail(res, result) || !result.ok) return
      res.json({ success: true, data: result.data })
    })
  )
  inbox.post(
    '/:id/verwerfen',
    requireRole(...READ_ROLES),
    asyncHandler(async (req, res) => {
      const result = await service.discard(req.params['id'], req)
      if (fail(res, result) || !result.ok) return
      res.json({ success: true, data: result.data })
    })
  )
  inbox.post(
    '/:id/uebernommen',
    requireRole(...READ_ROLES),
    asyncHandler(async (req, res) => {
      const result = await service.markAdopted(req.params['id'], req.body, req)
      if (fail(res, result) || !result.ok) return
      res.json({ success: true, data: result.data })
    })
  )
  return { ingest, inbox, service }
}
