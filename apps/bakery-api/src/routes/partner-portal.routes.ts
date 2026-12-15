/**
 * Partnerportal (TASK-106) - zwei Router:
 *
 *   kind      Kontoart `partner` unter `/api/extern/partner/*` (TASK-104):
 *             ohne Anmeldung `POST /auth/login`, `POST /auth/einladung`;
 *             mit Partner-Token `GET /me`, `/start`, `/sortiment`,
 *             `/bestellungen`, `/bestellungen/:ref`, `/bestellungen/:ref/vorlage`,
 *             `POST /bestellungen`, `/rechnungen`, `/rechnungen/:id/pdf`,
 *             `/backschrank`.
 *   admin     Verwaltung unter `/api/geschaeftskunden` (hinter dem globalen Guard):
 *             Geschäftskunden, Einladungen, Zuordnung, Eingang.
 *             Kunden/Einladungen/Zuordnung: nur `inhaber` mit persönlicher
 *             Anmeldung. Eingang: `inhaber` und `verkauf`.
 *
 * Jede Partner-Abfrage nimmt die Konto-Nummer aus dem Token (`req.extern`),
 * nie aus der Anfrage.
 */
import { NextFunction, Request, Response, Router } from 'express'

import {
  loginRateLimit,
  requirePersonalSession,
  requireRole,
} from '../auth/middleware'
import {
  PartnerPortalDeps,
  PartnerPortalService,
  PortalError,
} from '../services/partner-portal.service'
import type { ExternAuthService } from '../services/extern-auth.service'
import type { ExternKindModule } from './extern.routes'
import { sendError } from '../utils/http-error'

type Handler = (req: Request, res: Response) => Promise<unknown>

function handle(fn: Handler, status = 200) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req, res).then(
      (data) => {
        if (!res.headersSent) res.status(status).json({ success: true, data })
      },
      (error) => {
        if (error instanceof PortalError) {
          sendError(res, error.status, error.code, error.message, error.extra)
          return
        }
        next(error)
      }
    )
  }
}

const body = (req: Request): Record<string, unknown> =>
  req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? (req.body as Record<string, unknown>)
    : {}

const account = (req: Request): number => {
  const id = req.extern?.accountId
  if (typeof id !== 'number')
    throw new PortalError(401, 'unauthorized', 'Bitte neu anmelden.')
  return id
}

export function createPartnerPortal(deps: PartnerPortalDeps): {
  service: PartnerPortalService
  kind: (auth: ExternAuthService) => ExternKindModule
  admin: Router
} {
  const service = new PartnerPortalService(deps)

  const kind = (auth: ExternAuthService): ExternKindModule => {
    service.attachAuth(auth)

    const pub = Router()
    // Zehn falsche Versuche je Login und IP, dazu eine Bremse je IP allein.
    const perIp = loginRateLimit({ max: 30 })
    pub.post(
      '/auth/login',
      perIp,
      loginRateLimit({
        keyOf: (req) =>
          `pl:${String(body(req)['login'] ?? '')
            .toLowerCase()
            .slice(0, 254)}`,
        max: 10,
      }),
      handle(async (req) => {
        const b = body(req)
        if (
          typeof b['login'] !== 'string' ||
          typeof b['password'] !== 'string'
        ) {
          throw new PortalError(
            400,
            'invalid_request',
            'Bitte Login und Passwort angeben.'
          )
        }
        return service.login(
          b['login'],
          b['password'],
          req.get('user-agent') ?? null
        )
      })
    )
    pub.post(
      '/auth/einladung',
      perIp,
      loginRateLimit({ max: 10 }),
      handle(async (req) => {
        const b = body(req)
        return service.redeem(
          b['token'],
          b['password'],
          req.get('user-agent') ?? null
        )
      })
    )

    const priv = Router()
    priv.get(
      '/me',
      handle(async (req) => service.me(account(req)))
    )
    priv.get(
      '/start',
      handle(async (req) => service.summary(account(req)))
    )
    priv.get(
      '/sortiment',
      handle(async (req) => service.assortment(account(req)))
    )
    priv.get(
      '/bestellungen',
      handle(async (req) => service.listOrders(account(req)))
    )
    priv.post(
      '/bestellungen',
      handle(async (req) => service.createOrder(account(req), req.body), 201)
    )
    priv.get(
      '/bestellungen/:ref',
      handle(async (req) => service.getOrder(account(req), req.params['ref']))
    )
    priv.get(
      '/bestellungen/:ref/vorlage',
      handle(async (req) =>
        service.reorderTemplate(account(req), req.params['ref'])
      )
    )
    priv.get(
      '/rechnungen',
      handle(async (req) => service.listInvoices(account(req)))
    )
    priv.get(
      '/rechnungen/:id/pdf',
      handle(async (req, res) => {
        const { filename, pdf } = await service.invoicePdf(
          account(req),
          req.params['id']
        )
        res.setHeader('Content-Type', 'application/pdf')
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${filename}"`
        )
        res.setHeader('Cache-Control', 'private, no-store')
        res.send(pdf)
      })
    )
    priv.get(
      '/backschrank',
      handle(async (req) =>
        service.backschrank(account(req), req.query as Record<string, unknown>)
      )
    )

    return {
      hooks: { isActive: (accountId: number) => service.isActive(accountId) },
      public: pub,
      private: priv,
    }
  }

  const admin = Router()
  const inhaber = [requireRole('inhaber'), requirePersonalSession]

  // Eingang: auch `verkauf` darf Anfragen bearbeiten.
  admin.get(
    '/eingang',
    requireRole('inhaber', 'verkauf'),
    handle(async (req) =>
      service.listEingang(req.query as Record<string, unknown>)
    )
  )
  admin.get(
    '/eingang/anzahl',
    requireRole('inhaber', 'verkauf'),
    handle(async () => ({ open: await service.openCount() }))
  )
  admin.post(
    '/eingang/:id/uebernehmen',
    requireRole('inhaber', 'verkauf'),
    handle(async (req) => service.adopt(req.params['id'], req.body, req))
  )
  admin.post(
    '/eingang/:id/verwerfen',
    requireRole('inhaber', 'verkauf'),
    handle(async (req) => service.reject(req.params['id'], req.body, req))
  )

  admin.use(...inhaber)
  admin.get(
    '/',
    handle(async () => service.listKunden())
  )
  admin.post(
    '/',
    handle(async (req) => service.createKunde(req.body, req), 201)
  )
  admin.get(
    '/:id',
    handle(async (req) => service.getKunde(req.params['id']))
  )
  admin.put(
    '/:id',
    handle(async (req) => service.updateKunde(req.params['id'], req.body, req))
  )
  admin.post(
    '/:id/einladung',
    handle(async (req) => service.invite(req.params['id'], req.body, req), 201)
  )
  admin.post(
    '/zugaenge/:zid/sperren',
    handle(async (req) =>
      service.setZugangStatus(req.params['zid'], 'gesperrt', req)
    )
  )
  admin.post(
    '/zugaenge/:zid/entsperren',
    handle(async (req) =>
      service.setZugangStatus(req.params['zid'], 'aktiv', req)
    )
  )
  admin.delete(
    '/zugaenge/:zid',
    handle(async (req) => service.removeZugang(req.params['zid'], req))
  )
  admin.put(
    '/:id/rechnungen/:invoiceId',
    handle(async (req) =>
      service.assign(
        'invoice',
        req.params['invoiceId'],
        Number(req.params['id']),
        req
      )
    )
  )
  admin.delete(
    '/:id/rechnungen/:invoiceId',
    handle(async (req) =>
      service.assign('invoice', req.params['invoiceId'], null, req)
    )
  )
  admin.put(
    '/:id/vorbestellungen/:preorderId',
    handle(async (req) =>
      service.assign(
        'preorder',
        req.params['preorderId'],
        Number(req.params['id']),
        req
      )
    )
  )
  admin.delete(
    '/:id/vorbestellungen/:preorderId',
    handle(async (req) =>
      service.assign('preorder', req.params['preorderId'], null, req)
    )
  )

  return { service, kind, admin }
}
