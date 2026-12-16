/**
 * Kunden-App (TASK-105): die Kontoart `kunde` unter `/api/extern/kunde` und
 * die Theke + Inhaber-Verwaltung unter `/api/kundenkarten` (Verwaltung).
 *
 * `/api/extern/kunde` (eigene Sitzungen, nie die der Verwaltung):
 *   POST /karte                neue Karte ohne Registrierung → 201
 *                              { kartennummer, geheimnis, qrSchluessel, sitzung }
 *                              (10 je Stunde und IP)
 *   POST /anmelden             { kartennummer, geheimnis } → neue Sitzung
 *   GET  /karte                Stand: Stempelkarten, Gutscheine, Verlauf, QR-Schlüssel
 *   GET  /bestellungen         eigene Bestellungen mit Status
 *   POST /bestellungen         Vorbestellung → Eingang der Verwaltung (`source = app`);
 *                              10 je Stunde und Karte, 20 je Stunde und IP, höchstens
 *                              3 offene je Karte (409) und 30 offene insgesamt (429)
 *   Buchen kann die App **nicht** - dafür gibt es hier keinen Endpunkt.
 *
 * `/api/kundenkarten` (hinter dem Guard der Verwaltung):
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
import rateLimit, { ipKeyGenerator } from 'express-rate-limit'

import { asyncHandler, requireRole } from '../auth/middleware'
import type { EingangService } from '../services/eingang.service'
import type { ExternAuthService } from '../services/extern-auth.service'
import {
  KundenkarteOptions,
  KundenkarteService,
} from '../services/kundenkarte.service'
import { isFailure } from '../services/preorders.service'
import type { Result } from '../services/preorders.service'
import { sendError } from '../utils/http-error'
import type { ExternKindModule } from './extern.routes'

/* eslint-disable @typescript-eslint/no-var-requires */
const core = require('../services/kundenkarte.core')
const publicCore = require('../services/extern-public.core')
const waCore = require('../services/whatsapp-antworten.core')
/* eslint-enable @typescript-eslint/no-var-requires */

export interface KundenAppOptions extends KundenkarteOptions {
  eingang: EingangService
  /** Produkte des freigegebenen hq-Standes (wie `/oeffentlich/sortiment`). */
  products: () => unknown[]
  /** Limits (Tests). */
  limits?: {
    registerPerHour?: number
    loginPer15Min?: number
    ordersPerHour?: number
    ordersPerHourIp?: number
    scansPerMinute?: number
  }
}

export interface KundenApp {
  kind: (auth: ExternAuthService) => ExternKindModule
  admin: Router
  /** Gesetzt, sobald der externe Router die Art angelegt hat. */
  service: () => KundenkarteService | null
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

const ipKey = (prefix: string) => (req: Request) =>
  `${prefix}:${ipKeyGenerator(req.ip ?? 'x')}`

export function createKundenApp(options: KundenAppOptions): KundenApp {
  let service: KundenkarteService | null = null
  const limits = options.limits ?? {}
  const needService = (res: Response): KundenkarteService | null => {
    if (!service) {
      sendError(res, 503, 'not_ready', 'Die Kundenkarte ist noch nicht bereit.')
      return null
    }
    return service
  }

  // ------------------------------------------------ Kontoart „kunde“
  const kind = (auth: ExternAuthService): ExternKindModule => {
    service = new KundenkarteService(auth, options)
    const svc = service
    const open = Router()
    open.post(
      '/karte',
      limiter(
        60 * 60 * 1000,
        limits.registerPerHour ?? 10,
        ipKey('kunde-karte'),
        'Zu viele neue Karten von diesem Anschluss. Bitte später noch einmal.'
      ),
      asyncHandler(async (req, res) => {
        send(res, await svc.register(req.get('user-agent') ?? null))
      })
    )
    open.post(
      '/anmelden',
      limiter(
        15 * 60 * 1000,
        limits.loginPer15Min ?? 20,
        ipKey('kunde-anmelden'),
        'Zu viele Versuche. Bitte in einer Viertelstunde noch einmal.'
      ),
      asyncHandler(async (req, res) => {
        send(res, await svc.login(req.body, req.get('user-agent') ?? null))
      })
    )

    const closed = Router()
    closed.get(
      '/karte',
      asyncHandler(async (req, res) => {
        send(res, await svc.stand(req.extern!.accountId))
      })
    )
    closed.get(
      '/bestellungen',
      asyncHandler(async (req, res) => {
        const data = await options.eingang.appOrdersOf(req.extern!.accountId)
        res.json({ success: true, data, count: data.length })
      })
    )
    closed.post(
      '/bestellungen',
      limiter(
        60 * 60 * 1000,
        limits.ordersPerHourIp ?? 20,
        ipKey('kunde-bestellung-ip'),
        'Zu viele Bestellungen von diesem Anschluss. Bitte rufen Sie uns an.'
      ),
      limiter(
        60 * 60 * 1000,
        limits.ordersPerHour ?? 10,
        (req) => `kunde-bestellung:${req.extern?.accountId ?? '?'}`,
        'Zu viele Bestellungen in kurzer Zeit. Bitte rufen Sie uns an.'
      ),
      asyncHandler(async (req, res) => {
        const now = svc.now()
        const parts = waCore.berlinParts(now) as { date: string; time: string }
        // Öffnungszeiten der nächsten Tage vorab (die Regel ist synchron)
        const hours = new Map<
          string,
          { opens: string; closes: string } | null
        >()
        for (let i = 0; i <= core.APP_ORDER_MAX_DAYS; i += 1) {
          const date = core.addDays(parts.date, i) as string
          hours.set(date, await options.eingang.hoursOnDate(date))
        }
        const checked = core.validateAppOrder(req.body, {
          products: publicCore.publicAssortment(options.products()),
          today: parts.date,
          nowTime: parts.time,
          hoursOn: (date: string) => hours.get(date) ?? null,
        })
        if (!checked.ok) {
          sendError(res, 400, 'invalid_body', checked.message, {
            field: checked.field,
          })
          return
        }
        const result = await options.eingang.ingestApp({
          kundeId: req.extern!.accountId,
          order: checked.order,
        })
        send(res, result)
      })
    )
    return {
      hooks: { isActive: (id) => svc.isActive(id) },
      public: open,
      private: closed,
    }
  }

  // ------------------------------------------- Verwaltung: Theke + Inhaber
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
      const svc = needService(res)
      if (svc) send(res, await svc.scan(req.body, req))
    })
  )
  for (const art of ['stempel', 'praemie', 'gutschein'] as const) {
    admin.post(
      `/${art}`,
      theke,
      asyncHandler(async (req, res) => {
        const svc = needService(res)
        if (svc) send(res, await svc[art](req.body, req))
      })
    )
  }
  admin.post(
    '/buchungen/:id/rueckgaengig',
    theke,
    asyncHandler(async (req, res) => {
      const svc = needService(res)
      if (svc) send(res, await svc.rueckgaengig(req.params['id'], req))
    })
  )
  admin.get(
    '/heute',
    theke,
    asyncHandler(async (_req, res) => {
      const svc = needService(res)
      if (svc) send(res, await svc.heute())
    })
  )

  admin.get(
    '/regeln',
    inhaber,
    asyncHandler(async (_req, res) => {
      const svc = needService(res)
      if (svc) send(res, await svc.regeln())
    })
  )
  admin.post(
    '/regeln',
    inhaber,
    asyncHandler(async (req, res) => {
      const svc = needService(res)
      if (svc) send(res, await svc.regelSpeichern(null, req.body, req))
    })
  )
  admin.put(
    '/regeln/:id',
    inhaber,
    asyncHandler(async (req, res) => {
      const svc = needService(res)
      if (svc)
        send(res, await svc.regelSpeichern(req.params['id'], req.body, req))
    })
  )
  admin.get(
    '/gutscheine',
    inhaber,
    asyncHandler(async (_req, res) => {
      const svc = needService(res)
      if (svc) send(res, await svc.gutscheineListe())
    })
  )
  admin.post(
    '/gutscheine',
    inhaber,
    asyncHandler(async (req, res) => {
      const svc = needService(res)
      if (svc) send(res, await svc.gutscheinSpeichern(null, req.body, req))
    })
  )
  admin.put(
    '/gutscheine/:id',
    inhaber,
    asyncHandler(async (req, res) => {
      const svc = needService(res)
      if (svc)
        send(res, await svc.gutscheinSpeichern(req.params['id'], req.body, req))
    })
  )
  admin.get(
    '/auswertung',
    inhaber,
    asyncHandler(async (req, res) => {
      const svc = needService(res)
      if (svc) send(res, await svc.auswertung(req.query))
    })
  )
  admin.get(
    '/hinweise',
    inhaber,
    asyncHandler(async (_req, res) => {
      const svc = needService(res)
      if (svc) send(res, await svc.hinweise())
    })
  )
  admin.post(
    '/sperren/:userId/aufheben',
    inhaber,
    asyncHandler(async (req, res) => {
      const svc = needService(res)
      if (svc) send(res, await svc.sperreAufheben(req.params['userId'], req))
    })
  )
  admin.put(
    '/karten/:nummer/status',
    inhaber,
    asyncHandler(async (req, res) => {
      const svc = needService(res)
      if (svc)
        send(res, await svc.karteStatus(req.params['nummer'], req.body, req))
    })
  )

  return { kind, admin, service: () => service }
}
