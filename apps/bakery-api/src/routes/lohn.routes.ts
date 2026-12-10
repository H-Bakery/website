import { Request, RequestHandler, Router } from 'express'
import {
  DienstplanError,
  DienstplanService,
} from '../services/dienstplan.service'
import {
  estimatePayroll,
  putOvertimeChoice,
} from '../services/lohn-schaetzung.service'
import { calculatePayroll } from '../services/lohn-rechner.service'
import { sendError } from '../utils/http-error'

function handle(fn: (req: Request) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    fn(req).then(
      (data) => res.json({ success: true, data }),
      (error) => {
        if (error instanceof DienstplanError) {
          sendError(res, error.status, error.code, error.message)
          return
        }
        // Datenbankfehler können SQL mit vertraulichen Merkmalen enthalten.
        next(new Error('Lohndaten konnten nicht verarbeitet werden.'))
      }
    )
  }
}

/** Zugriffsschutz kommt vom Dienstplan-Router. */
export function createPayrollEstimateRouter(
  dienstplan: DienstplanService
): Router {
  const router = Router()
  router.post('/rechner', handle(calculatePayroll))
  router.get(
    '/',
    handle((req) => estimatePayroll(req, dienstplan))
  )
  router.get(
    '/:employeeId(\\d+)',
    handle((req) => estimatePayroll(req, dienstplan, true))
  )
  router.put(
    '/:employeeId(\\d+)/:month/ueberstunden',
    handle(putOvertimeChoice)
  )
  return router
}
