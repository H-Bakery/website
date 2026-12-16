/**
 * `/api/kassenpflege` - Kassenpflege-Liste (TASK-098), nur `inhaber`.
 *
 *   GET    /                  offene Aufgaben, Punkte zur Kenntnis und abgehakte Punkte
 *                      (der Montagsplan liest sie über `WochenplanService`, `data.kassenpflege`)
 *   PUT    /erledigt/:key     Punkt abhaken (Datum und Person werden festgehalten; persönliche Sitzung)
 *   DELETE /erledigt/:key     Haken zurücknehmen
 */
import { NextFunction, Request, Response, Router } from 'express'

import { requirePersonalSession, requireRole } from '../auth/middleware'
import { BackzettelError } from '../services/backzettel.service'
import type { KassenpflegeService } from '../services/kassenpflege.service'
import { sendError } from '../utils/http-error'

function handle(fn: (req: Request) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req).then(
      (data) => res.json({ success: true, data }),
      (error) => {
        if (error instanceof BackzettelError) {
          sendError(res, error.status, error.code, error.message)
          return
        }
        next(error)
      }
    )
  }
}

function key(req: Request): string {
  const value = req.params['key'] ?? ''
  if (!/^[a-z_]+:[A-Za-z0-9._-]{1,100}$/.test(value)) {
    throw new BackzettelError(
      400,
      'validation_failed',
      'Der Punkt der Kassenpflege ist ungültig.'
    )
  }
  return value
}

export function createKassenpflegeRouter(service: KassenpflegeService): Router {
  const router = Router()
  router.use(requireRole('inhaber'))
  router.get(
    '/',
    handle(() => service.read())
  )
  router.put(
    '/erledigt/:key',
    requirePersonalSession,
    handle(async (req) => {
      await service.erledigen(req, key(req))
      return service.read()
    })
  )
  router.delete(
    '/erledigt/:key',
    requirePersonalSession,
    handle(async (req) => {
      await service.wiederOeffnen(req, key(req))
      return service.read()
    })
  )
  return router
}
