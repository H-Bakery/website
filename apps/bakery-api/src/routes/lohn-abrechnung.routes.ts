import { Request, RequestHandler, Router } from 'express'
import {
  deletePayrollStatement,
  listPayrollStatements,
  PayrollStatementError,
  putPayrollStatement,
} from '../services/lohn-abrechnung.service'
import { sendError } from '../utils/http-error'

function handle(fn: (req: Request) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    fn(req).then(
      (data) => res.json({ success: true, data }),
      (error) => {
        if (error instanceof PayrollStatementError) {
          sendError(res, error.status, error.code, error.message, {
            fieldErrors: error.fieldErrors,
          })
          return
        }
        // Datenbankfehler können SQL und damit Abrechnungswerte enthalten.
        next(new Error('Abrechnungsdaten konnten nicht verarbeitet werden.'))
      }
    )
  }
}

/** Zugriffsschutz kommt vom übergeordneten Dienstplan-Router. */
export function createPayrollStatementRouter(): Router {
  const router = Router()
  router.get(
    '/',
    handle((req) => listPayrollStatements(req.query.monat))
  )
  router.put('/:employeeId/:month', handle(putPayrollStatement))
  router.delete('/:employeeId/:month', handle(deletePayrollStatement))
  return router
}
