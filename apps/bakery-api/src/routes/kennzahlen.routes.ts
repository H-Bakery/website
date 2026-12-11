import { Request, RequestHandler, Router } from 'express'
import { requireRole } from '../auth/middleware'
import { BackzettelError } from '../services/backzettel.service'
import {
  experimentId,
  listExperiments,
  readTarget,
  targetKey,
  writeExperiment,
  writeTarget,
} from '../services/kennzahlen-log.service'
import type { KennzahlenWocheService } from '../services/kennzahlen-woche.service'
import { sendError } from '../utils/http-error'

function handle(
  fn: (req: Request) => Promise<unknown>,
  status = 200
): RequestHandler {
  return async (req, res, next) => {
    try {
      res.status(status).json({ success: true, data: await fn(req) })
    } catch (error) {
      if (error instanceof BackzettelError) {
        sendError(res, error.status, error.code, error.message)
      } else {
        // DB errors may contain experiment texts in the expanded SQL.
        next(
          new Error('Die Wochenkennzahlen konnten nicht verarbeitet werden.')
        )
      }
    }
  }
}

export function createKennzahlenRouter(
  service: KennzahlenWocheService
): Router {
  const router = Router()
  router.use(requireRole('inhaber'))

  router.get(
    '/woche',
    handle(async (req) => {
      const selection = service.windows(req.query['week'])
      if (!selection.windows) {
        throw new BackzettelError(
          400,
          'invalid_week',
          'Bitte eine gültige ISO-Woche im Format JJJJ-Www angeben.'
        )
      }
      return service.readWeek(selection)
    })
  )
  router.get(
    '/ziele/:key',
    handle((req) => readTarget(targetKey(req.params['key'])))
  )
  router.put(
    '/ziele/:key',
    handle((req) => writeTarget(req, targetKey(req.params['key']), false))
  )
  router.delete(
    '/ziele/:key',
    handle((req) => writeTarget(req, targetKey(req.params['key']), true))
  )
  router.get('/experimente', handle(listExperiments))
  router.post(
    '/experimente',
    handle((req) => writeExperiment(req), 201)
  )
  router.put(
    '/experimente/:id',
    handle((req) => writeExperiment(req, experimentId(req.params['id'])))
  )

  return router
}
