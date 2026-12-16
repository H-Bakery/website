/**
 * `/api/wochenplan` - Wochenplan für Anna (TASK-097). Mounted below the
 * global session guard; every answer is `{ success, data }`, every error
 * `{ success: false, error, message }` (German). Week = ISO week `JJJJ-Www`.
 *
 *   GET /:kw            inhaber and the verkauf role (Annas Bot-Konto `anna-bot`):
 *                       opening hours, shifts without names (times + count),
 *                       large preorders and partner deliveries per day, the
 *                       week's notes. `inhaber` (names of staff and customers,
 *                       gaps in the sales cover, open Eingang entries) is
 *                       included only for the owner and the bot account from
 *                       a personal session - other verkauf accounts get none.
 *                       For the same readers `kassenpflege` (top level of data):
 *                       open register tasks `[{ titel, art, key }]` from
 *                       TASK-098; absent when the source is missing or failed.
 *   GET /:kw/kennzahlen inhaber and the bot account (names rule as above), personal
 *                       session: the Kennzahlen tiles of the week (Umsatz, Bons,
 *                       Restquote, Umsatz je Personalstunde …, with Vorwoche and
 *                       Vorjahreswoche) for the Wochenbericht
 *   GET /:kw/hinweise   inhaber: „Hinweise der Woche“
 *   PUT /:kw/hinweise   inhaber: { text } (null/empty deletes), personal session
 *
 * Read-only for the bot; nothing else is written.
 */
import { NextFunction, Request, Response, Router } from 'express'

import { requirePersonalSession, requireRole } from '../auth/middleware'
import {
  WochenplanError,
  WochenplanService,
} from '../services/wochenplan.service'
import { sendError } from '../utils/http-error'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const core = require('../services/wochenplan.core')

function handle(fn: (req: Request) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req).then(
      (data) => {
        res.setHeader('Cache-Control', 'no-store')
        res.json({ success: true, data })
      },
      (error) => {
        if (error instanceof WochenplanError) {
          sendError(res, error.status, error.code, error.message)
          return
        }
        // Datenbankfehler können Namen aus dem Dienstplan enthalten.
        next(new Error('Der Wochenplan konnte nicht gelesen werden.'))
      }
    )
  }
}

export function createWochenplanRouter(service: WochenplanService): Router {
  const router = Router()
  router.get(
    '/:kw',
    requireRole('verkauf'),
    handle((req) =>
      service.read(req.params['kw'], core.mayReadNames(req.user) as boolean)
    )
  )
  router.get(
    '/:kw/kennzahlen',
    requireRole('verkauf'),
    (req, res, next) => {
      if (!core.mayReadNames(req.user)) {
        sendError(
          res,
          403,
          'forbidden',
          'Für diese Aktion fehlt die Berechtigung.'
        )
        return
      }
      next()
    },
    handle((req) => service.kennzahlen(req.params['kw']))
  )
  router.get(
    '/:kw/hinweise',
    requireRole('inhaber'),
    requirePersonalSession,
    handle((req) => service.readHinweise(req.params['kw']))
  )
  router.put(
    '/:kw/hinweise',
    requireRole('inhaber'),
    requirePersonalSession,
    handle((req) => service.saveHinweise(req.params['kw'], req.body, req))
  )
  return router
}
