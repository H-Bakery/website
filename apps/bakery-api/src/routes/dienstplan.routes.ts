/**
 * `/api/dienstplan` - Dienstplan und Urlaubsplanung (TASK-042; in the pilot
 * for the owner since 2026-11-08). Mounted below the global session guard; **`inhaber` only, from a
 * personal session** (not at a PIN station - staff data). Answers
 * `{ success, data }`, writes that hit an absence/shift overlap or leave shifts
 * before the first contract can add
 * `warnings: [{ code, message }]` (a warning, never an error). Errors
 * `{ success: false, error, message }` (German). Rules and formulas:
 * `services/vacation.core.js`; reads and writes: `dienstplan.service.ts`.
 *
 *   GET    /?from&to                       calendar: employees, shifts, absences, days[]
 *   GET    /employees                      all employees (incl. deactivated)
 *   POST   /employees                      create including the first contract
 *   GET    /employees/:id?year             profile: entitlements, balance, absences, upcoming shifts
 *   PATCH  /employees/:id                  change, `active: false` deactivates (no DELETE)
 *                                          contract changes take `validFrom` or `correction: true`
 *   GET/POST /employees/:id/contracts      Vertragsstände listed by date or created
 *   PATCH/DELETE /employees/:id/contracts/:contractId  change or delete a contract
 *   GET/POST /wage-rates, PATCH/DELETE /wage-rates/:id
 *   GET/POST /responsibility-levels, PATCH/DELETE /responsibility-levels/:id
 *   POST /responsibility-levels/:id/rates, PATCH/DELETE …/rates/:rateId
 *   GET    /employees/:id/entitlements     entitlement rows, newest year first
 *   PUT    /employees/:id/entitlements/:year  { entitlementDays, carryoverDays } (null = offen)
 *   GET    /shift-templates                POST /shift-templates, PATCH/DELETE /shift-templates/:id
 *   GET    /shifts?from&to[&employeeId]    POST /shifts, PATCH/DELETE /shifts/:id
 *   GET    /absences?from&to[&employeeId]  POST /absences, PATCH/DELETE /absences/:id
 *   GET    /balance?year[&employeeId]      vacation balance per employee
 *   GET    /hours?week=|month=[&area=]     hours (plan, target, diff) of week and
 *                                          month, estimated overtime pay
 *   GET    /zeiterfassung/status           TASK-073: state of the read copy of the
 *                                          Zeiterfassung (ok | no-config | pending | error)
 *   GET    /zeiterfassung/anwesend         TASK-090: „Wer ist da“ - open sessions right
 *                                          now (anwesend | in_pause, since, worked
 *                                          minutes, „Gehen vergessen?“), `stand`, `stale`
 *   GET    /ist?monat=JJJJ-MM              TASK-073: actual work sessions per employee
 *                                          and day from the Zeiterfassung (`no-data`
 *                                          without config/data - never 0 h)
 */
import { NextFunction, Request, Response, Router } from 'express'

import { requirePersonalSession, requireRole } from '../auth/middleware'
import {
  DienstplanError,
  DienstplanOptions,
  DienstplanService,
  ServiceResult,
} from '../services/dienstplan.service'
import {
  deleteTaxProfile,
  listTaxProfiles,
  putTaxProfile,
} from '../services/lohn-steuermerkmale.service'
import { ZeiterfassungSync } from '../services/zeiterfassung-sync.service'
import {
  confirmHoursReport,
  hoursReportCsv,
  readHoursReport,
} from '../services/stundenmeldung.service'
import { sendError } from '../utils/http-error'
import { createPayrollEstimateRouter } from './lohn.routes'
import { createPayrollReconciliationRouter } from './lohn-abgleich.routes'
import { ZeiterfassungMonat } from '../services/zeiterfassung-monat.service'
import { createPayrollStatementRouter } from './lohn-abrechnung.routes'
import { registerDienstplanTrainings } from './dienstplan-trainings.routes'

export type DienstplanRouterOptions = DienstplanOptions & {
  /** TASK-073: read copy of the Zeiterfassung (default: not configured). */
  zeiterfassung?: ZeiterfassungSync
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

function handle(
  fn: (req: Request) => Promise<ServiceResult>,
  sensitiveMessage?: string
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    fn(req).then(
      (result) => {
        const body: Record<string, unknown> = {
          success: true,
          data: result.data,
        }
        if (result.warnings) body['warnings'] = result.warnings
        res.status(result.status ?? 200).json(body)
      },
      (error) => {
        if (error instanceof DienstplanError) {
          sendError(res, error.status, error.code, error.message)
          return
        }
        // Datenbankfehler können SQL und damit Merkmale enthalten.
        next(sensitiveMessage ? new Error(sensitiveMessage) : error)
      }
    )
  }
}

export function createDienstplanRouter(
  options: DienstplanRouterOptions = {}
): Router {
  const service = new DienstplanService(options)
  const zeiterfassung = options.zeiterfassung ?? new ZeiterfassungSync()
  const router = Router()
  router.use(['/lohn', '/zeiterfassung/anwesend'], (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  })
  router.use(requireRole('inhaber'), requirePersonalSession)
  router.use(
    '/lohn/abgleich',
    createPayrollReconciliationRouter(service, options.financeDir)
  )
  router.use(
    '/lohn',
    createPayrollEstimateRouter(service, new ZeiterfassungMonat(zeiterfassung))
  )
  router.use('/abrechnung', createPayrollStatementRouter())
  registerDienstplanTrainings(router, () => service.today(), handle)

  router.get(
    '/',
    handle((req) => service.calendar(req))
  )

  router.get(
    '/employees',
    handle(() => service.listEmployees())
  )
  router.post(
    '/employees',
    handle((req) => service.createEmployee(req))
  )
  router.get(
    '/employees/:id',
    handle((req) => service.employeeProfile(req))
  )
  router.patch(
    '/employees/:id',
    handle((req) => service.updateEmployee(req))
  )
  const taxError = 'Steuermerkmale konnten nicht verarbeitet werden.'
  router.get('/employees/:id/tax-profiles', handle(listTaxProfiles, taxError))
  router.put(
    '/employees/:id/tax-profiles/:validFrom',
    handle(putTaxProfile, taxError)
  )
  router.delete(
    '/employees/:id/tax-profiles/:validFrom',
    handle(deleteTaxProfile, taxError)
  )
  router.get(
    '/employees/:id/contracts',
    handle((req) => service.listContracts(req))
  )
  router.post(
    '/employees/:id/contracts',
    handle((req) => service.createContract(req))
  )
  router.patch(
    '/employees/:id/contracts/:contractId',
    handle((req) => service.updateContract(req))
  )
  router.delete(
    '/employees/:id/contracts/:contractId',
    handle((req) => service.deleteContract(req))
  )
  router.put(
    '/employees/:id/benefit-overrides/:month',
    handle((req) => service.writeBenefitOverride(req))
  )
  router.delete(
    '/employees/:id/benefit-overrides/:month',
    handle((req) => service.writeBenefitOverride(req))
  )
  router.get(
    '/employees/:id/entitlements',
    handle((req) => service.listEntitlements(req))
  )
  router.put(
    '/employees/:id/entitlements/:year',
    handle((req) => service.putEntitlement(req))
  )

  router.get(
    '/surcharge-profiles/proposal',
    handle((req) => service.surchargeProposal(req))
  )
  router.get(
    ['/surcharge-profiles', '/surcharge-profiles/:id'],
    handle((req) => service.listSurchargeProfiles(req))
  )
  router.post(
    '/surcharge-profiles',
    handle((req) => service.writeSurchargeProfile(req, 'create'))
  )
  router.patch(
    '/surcharge-profiles/:id',
    handle((req) => service.writeSurchargeProfile(req, 'update'))
  )
  router.delete(
    '/surcharge-profiles/:id',
    handle((req) => service.writeSurchargeProfile(req, 'delete'))
  )

  router.get(
    '/wage-rates',
    handle(() => service.listWageRates())
  )
  router.post(
    '/wage-rates',
    handle((req) => service.writeWageRate(req, 'create'))
  )
  router.patch(
    '/wage-rates/:id',
    handle((req) => service.writeWageRate(req, 'update'))
  )
  router.delete(
    '/wage-rates/:id',
    handle((req) => service.writeWageRate(req, 'delete'))
  )

  router.get(
    '/responsibility-levels',
    handle(() => service.listResponsibilityLevels())
  )
  router.post(
    '/responsibility-levels',
    handle((req) => service.writeResponsibilityLevel(req, 'create'))
  )
  router.patch(
    '/responsibility-levels/:id',
    handle((req) => service.writeResponsibilityLevel(req, 'update'))
  )
  router.delete(
    '/responsibility-levels/:id',
    handle((req) => service.writeResponsibilityLevel(req, 'delete'))
  )
  router.post(
    '/responsibility-levels/:id/rates',
    handle((req) => service.writeResponsibilityLevelRate(req, 'create'))
  )
  router.patch(
    '/responsibility-levels/:id/rates/:rateId',
    handle((req) => service.writeResponsibilityLevelRate(req, 'update'))
  )
  router.delete(
    '/responsibility-levels/:id/rates/:rateId',
    handle((req) => service.writeResponsibilityLevelRate(req, 'delete'))
  )

  router.get(
    '/shift-templates',
    handle(() => service.listTemplates())
  )
  router.post(
    '/shift-templates',
    handle((req) => service.createTemplate(req))
  )
  router.patch(
    '/shift-templates/:id',
    handle((req) => service.updateTemplate(req))
  )
  router.delete(
    '/shift-templates/:id',
    handle((req) => service.deleteTemplate(req))
  )

  router.get(
    '/shifts',
    handle((req) => service.listShifts(req))
  )
  router.post(
    '/shifts',
    handle((req) => service.createShift(req))
  )
  router.post(
    '/shifts/repeat',
    handle((req) => service.repeatShifts(req))
  )
  router.patch(
    '/shifts/:id',
    handle((req) => service.updateShift(req))
  )
  router.delete(
    '/shifts/:id',
    handle((req) => service.deleteShift(req))
  )
  router.get(
    '/shift-batches',
    handle(() => service.listShiftBatches())
  )
  router.delete(
    '/shift-batches/:id',
    handle((req) => service.undoShiftBatch(req))
  )

  router.get(
    '/absences',
    handle((req) => service.listAbsences(req))
  )
  router.post(
    '/absences',
    handle((req) => service.createAbsence(req))
  )
  router.patch(
    '/absences/:id',
    handle((req) => service.updateAbsence(req))
  )
  router.delete(
    '/absences/:id',
    handle((req) => service.deleteAbsence(req))
  )

  router.get(
    '/balance',
    handle((req) => service.balance(req))
  )

  router.get(
    '/hours',
    handle((req) => service.hours(req))
  )

  const reportError = 'Die Stundenmeldung konnte nicht verarbeitet werden.'
  const readReport = (req: Request) =>
    readHoursReport(req.query.monat, service.closedWeekdays().weekdays)
  router.get(
    '/stundenmeldung',
    handle(async (req) => ({ data: await readReport(req) }), reportError)
  )
  router.get('/stundenmeldung.csv', (req, res, next) => {
    readHoursReport(
      req.query.monat,
      service.closedWeekdays().weekdays,
      req.query.pruefsumme
    )
      .then((report) => {
        res.attachment(`stundenmeldung-${report.month}.csv`)
        res.type('text/csv; charset=utf-8').send(hoursReportCsv(report))
      })
      .catch((error) => {
        if (error instanceof DienstplanError) {
          sendError(res, error.status, error.code, error.message)
          return
        }
        next(new Error(reportError))
      })
  })
  router.put(
    '/stundenmeldung/:month/bestaetigung',
    handle(
      async (req) => ({
        data: await confirmHoursReport(req, service.closedWeekdays().weekdays),
      }),
      reportError
    )
  )

  // TASK-073: read only - nothing is ever written to the Zeiterfassung.
  router.get(
    '/zeiterfassung/status',
    handle(async () => ({ data: await zeiterfassung.status() }))
  )
  router.get(
    '/zeiterfassung/anwesend',
    handle(async () => ({ data: await zeiterfassung.presence() }))
  )
  router.get(
    '/ist',
    handle(async (req) => {
      const month = req.query['monat']
      if (typeof month !== 'string' || !MONTH_RE.test(month)) {
        throw new DienstplanError(
          400,
          'validation_failed',
          'Monat im Format JJJJ-MM angeben.'
        )
      }
      return { data: await zeiterfassung.istMonth(month) }
    })
  )

  return router
}
