/**
 * Kundenkarte an der Theke und in der Verwaltung (TASK-105, seit TASK-111 T3b
 * eigene Datei): `/api/kundenkarten`, hinter dem Guard der Verwaltung.
 *
 * Karten, Anmeldung und Bestellungen der Kundschaft liegen auf der **VM**
 * (`src/vm`); die Box bekommt die Karten über den Abgleich
 * (`services/extern-sync`). Hier bleiben Theke und Inhaber:
 *
 *   verkauf (inhaber passes):  POST /scan, /stempel, /praemie, /gutschein,
 *                              POST /buchungen/:id/rueckgaengig, GET /heute
 *   inhaber:                   GET/POST /regeln, PUT /regeln/:id,
 *                              GET/POST /gutscheine, PUT /gutscheine/:id,
 *                              GET /auswertung, PUT /karten/:nummer/status,
 *                              GET /hinweise (Scan-Sperren, Eingang voll),
 *                              POST /sperren/:userId/aufheben
 *   Rückgängig: 60 s, wer gebucht hat; danach nur der Inhaber (Korrektur).
 */
import { Request, Response, Router } from 'express'
import rateLimit from 'express-rate-limit'

import { asyncHandler, requireRole } from '../auth/middleware'
import {
  KundenkarteOptions,
  KundenkarteService,
} from '../services/kundenkarte.service'
import { isFailure } from '../utils/result'
import type { Result } from '../utils/result'
import { sendError } from '../utils/http-error'

export interface KundenkartenOptions extends KundenkarteOptions {
  /** Limits (Tests). */
  limits?: { scansPerMinute?: number }
}

export interface Kundenkarten {
  router: Router
  service: KundenkarteService
}

function send<T>(res: Response, result: Result<T>, status?: number): void {
  if (isFailure(result)) {
    sendError(res, result.status, result.error, result.message, result.extra)
    return
  }
  res.status(status ?? result.status).json({ success: true, data: result.data })
}

function limiter(
  windowMs: number,
  limit: number,
  keyOf: (req: Request) => string,
  message: string
) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: keyOf,
    handler: (_req, res) => {
      sendError(res, 429, 'too_many_requests', message)
    },
  })
}

export function createKundenkarten(
  options: KundenkartenOptions = {}
): Kundenkarten {
  const service = new KundenkarteService(options)
  const limits = options.limits ?? {}
  const admin = Router()
  const theke = requireRole('verkauf')
  const inhaber = requireRole('inhaber')
  const scanLimit = limiter(
    60 * 1000,
    limits.scansPerMinute ?? 60,
    (req) => `kunde-scan:${req.user?.id ?? '?'}`,
    'Zu viele Scans in kurzer Zeit. Bitte kurz warten.'
  )

  admin.post(
    '/scan',
    theke,
    scanLimit,
    asyncHandler(async (req, res) => {
      send(res, await service.scan(req.body, req))
    })
  )
  for (const art of ['stempel', 'praemie', 'gutschein'] as const) {
    admin.post(
      `/${art}`,
      theke,
      asyncHandler(async (req, res) => {
        send(res, await service[art](req.body, req))
      })
    )
  }
  admin.post(
    '/buchungen/:id/rueckgaengig',
    theke,
    asyncHandler(async (req, res) => {
      send(res, await service.rueckgaengig(req.params['id'], req))
    })
  )
  admin.get(
    '/heute',
    theke,
    asyncHandler(async (_req, res) => {
      send(res, await service.heute())
    })
  )

  admin.get(
    '/regeln',
    inhaber,
    asyncHandler(async (_req, res) => {
      send(res, await service.regeln())
    })
  )
  admin.post(
    '/regeln',
    inhaber,
    asyncHandler(async (req, res) => {
      send(res, await service.regelSpeichern(null, req.body, req))
    })
  )
  admin.put(
    '/regeln/:id',
    inhaber,
    asyncHandler(async (req, res) => {
      send(res, await service.regelSpeichern(req.params['id'], req.body, req))
    })
  )
  admin.get(
    '/gutscheine',
    inhaber,
    asyncHandler(async (_req, res) => {
      send(res, await service.gutscheineListe())
    })
  )
  admin.post(
    '/gutscheine',
    inhaber,
    asyncHandler(async (req, res) => {
      send(res, await service.gutscheinSpeichern(null, req.body, req))
    })
  )
  admin.put(
    '/gutscheine/:id',
    inhaber,
    asyncHandler(async (req, res) => {
      send(
        res,
        await service.gutscheinSpeichern(req.params['id'], req.body, req)
      )
    })
  )
  admin.get(
    '/auswertung',
    inhaber,
    asyncHandler(async (req, res) => {
      send(res, await service.auswertung(req.query))
    })
  )
  admin.get(
    '/hinweise',
    inhaber,
    asyncHandler(async (_req, res) => {
      send(res, await service.hinweise())
    })
  )
  admin.post(
    '/sperren/:userId/aufheben',
    inhaber,
    asyncHandler(async (req, res) => {
      send(res, await service.sperreAufheben(req.params['userId'], req))
    })
  )
  admin.put(
    '/karten/:nummer/status',
    inhaber,
    asyncHandler(async (req, res) => {
      send(res, await service.karteStatus(req.params['nummer'], req.body, req))
    })
  )

  return { router: admin, service }
}
