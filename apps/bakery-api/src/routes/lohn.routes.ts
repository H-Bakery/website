import { Request, RequestHandler, Router } from 'express'
import {
  DienstplanError,
  DienstplanService,
} from '../services/dienstplan.service'
import {
  estimatePayroll,
  putOvertimeChoice,
} from '../services/lohn-schaetzung.service'
import type { ZeiterfassungMonat } from '../services/zeiterfassung-monat.service'
import { calculatePayroll } from '../services/lohn-rechner.service'
import { calculateScenario } from '../services/lohn-szenario.service'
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
  dienstplan: DienstplanService,
  zeiterfassung: ZeiterfassungMonat
): Router {
  const router = Router()
  router.post('/rechner', handle(calculatePayroll))
  router.post(
    '/szenario',
    handle((req) => calculateScenario(req, dienstplan, zeiterfassung))
  )
  router.get(
    '/',
    handle((req) => estimatePayroll(req, dienstplan, zeiterfassung))
  )
  router.get(
    '/:employeeId(\\d+)',
    handle((req) => estimatePayroll(req, dienstplan, zeiterfassung, true))
  )
  router.put(
    '/:employeeId(\\d+)/:month/ueberstunden',
    handle(putOvertimeChoice)
  )
  return router
}
