import { Request, RequestHandler, Router } from 'express'
import {
  DienstplanError,
  DienstplanService,
} from '../services/dienstplan.service'
import { createPayrollReconciliationService } from '../services/lohn-abgleich.service'
import { sendError } from '../utils/http-error'

function handle(fn: (req: Request) => Promise<unknown>): RequestHandler {
  return async (req, res, next) => {
    try {
      res.json({ success: true, data: await fn(req) })
    } catch (error) {
      if (error instanceof DienstplanError) {
        sendError(res, error.status, error.code, error.message)
      } else {
        next(new Error('Der Lohnabgleich konnte nicht verarbeitet werden.'))
      }
    }
  }
}

export function createPayrollReconciliationRouter(
  dienstplan: DienstplanService,
  financeDir?: string
): Router {
  const router = Router()
  const service = createPayrollReconciliationService(dienstplan, financeDir)
  router.get('/', handle(service.read))
  router.put('/payee-links', handle(service.linkPayee))
  router.put(
    '/payment-assignments/:transactionId',
    handle(service.assignPayment)
  )
  router.delete(
    '/payment-assignments/:transactionId',
    handle((req) => service.assignPayment(req, true))
  )
  router.put('/bar/:employeeId/:month', handle(service.cash))
  router.delete(
    '/bar/:employeeId/:month',
    handle((req) => service.cash(req, true))
  )
  router.put('/geklaert/:scope/:period/:employeeId?', handle(service.clear))
  router.delete(
    '/geklaert/:scope/:period/:employeeId?',
    handle((req) => service.clear(req, true))
  )
  router.put('/lohnsteuer-zeitraum/:year', handle(service.setTaxPeriod))
  return router
}
