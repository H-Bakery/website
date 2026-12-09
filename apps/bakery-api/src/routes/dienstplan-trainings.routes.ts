import type { Request, RequestHandler, Router } from 'express'
import type { Transaction } from 'sequelize'
import { audit } from '../auth/audit'
import { Employee, EmployeeTraining, getSequelize } from '../models'
import {
  bodyOf,
  byAreaAndName,
  dateField,
  DienstplanError,
  employeeNotFound,
  pathId,
  text,
  type ServiceResult,
} from '../services/dienstplan.service'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { TRAINING_KINDS, trainingStatus } = require('../services/trainings.core')

const employeeFields = ['id', 'displayName', 'area', 'entryDate']
const MAX_TITLE = 120

function trainingNotFound(): never {
  throw new DienstplanError(
    404,
    'training_not_found',
    'Schulung nicht gefunden.'
  )
}

function trainingData(row: EmployeeTraining) {
  return {
    id: row.id,
    employeeId: row.employeeId,
    kind: row.kind,
    title: row.title,
    date: row.date,
    createdAt: row.createdAt,
  }
}

function employeeTrainings(employee: Employee, today: string) {
  const trainings = (employee.trainings ?? [])
    .map(trainingData)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
  return { trainings, ...trainingStatus(employee, trainings, today) }
}

async function assertEmployee(id: number, transaction: Transaction) {
  if (!(await Employee.findByPk(id, { attributes: ['id'], transaction }))) {
    employeeNotFound()
  }
}

/** Wird hinter den Zugriffsschutz des Dienstplans eingehängt. */
export function registerDienstplanTrainings(
  router: Router,
  todayInBerlin: () => string,
  handle: (fn: (req: Request) => Promise<ServiceResult>) => RequestHandler
) {
  const path = '/employees/:id/trainings'

  router.get(
    '/trainings',
    handle(async () => {
      const today = todayInBerlin()
      const employees = await Employee.findAll({
        attributes: employeeFields,
        where: { active: true },
        include: ['trainings'],
      })
      return {
        data: {
          today,
          employees: employees.sort(byAreaAndName).map((employee) => ({
            id: employee.id,
            displayName: employee.displayName,
            area: employee.area,
            ...employeeTrainings(employee, today),
          })),
        },
      }
    })
  )

  router.get(
    path,
    handle(async (req) => {
      const today = todayInBerlin()
      const employee = await Employee.findByPk(
        pathId(req.params['id'], employeeNotFound),
        {
          attributes: employeeFields,
          include: ['trainings'],
        }
      )
      if (!employee) employeeNotFound()
      return { data: { today, ...employeeTrainings(employee, today) } }
    })
  )

  router.post(
    path,
    handle(async (req) => {
      const employeeId = pathId(req.params['id'], employeeNotFound)
      const today = todayInBerlin()
      return getSequelize().transaction(async (transaction) => {
        await assertEmployee(employeeId, transaction)
        const body = bodyOf(req)
        const kind = body['kind']
        if (typeof kind !== 'string' || !TRAINING_KINDS.includes(kind)) {
          throw new DienstplanError(
            400,
            'invalid_training_kind',
            'Unbekannte Schulungsart.'
          )
        }
        const date = dateField(body, 'date', 'Schulungsdatum', {
          required: true,
        }) as string
        if (date > today) {
          throw new DienstplanError(
            400,
            'training_date_in_future',
            'Das Schulungsdatum darf nicht in der Zukunft liegen.'
          )
        }
        if (kind !== 'sonstige' && Object.hasOwn(body, 'title')) {
          throw new DienstplanError(
            400,
            'training_title_not_allowed',
            'Ein Titel ist nur bei „Sonstige“ zulässig.'
          )
        }
        const title =
          kind === 'sonstige'
            ? (text(body, 'title', 'Titel', MAX_TITLE, {
                required: true,
              }) as string)
            : null
        const row = await EmployeeTraining.create(
          { employeeId, kind, title, date },
          { transaction }
        )
        await audit(
          req,
          'create',
          'employee_training',
          row.id,
          {
            kind,
            date,
            message: 'Schulung erfasst',
          },
          { transaction }
        )
        return { status: 201, data: trainingData(row) }
      })
    })
  )

  router.delete(
    `${path}/:trainingId`,
    handle(async (req) => {
      const employeeId = pathId(req.params['id'], employeeNotFound)
      return getSequelize().transaction(async (transaction) => {
        await assertEmployee(employeeId, transaction)
        const id = pathId(req.params['trainingId'], trainingNotFound)
        const row = await EmployeeTraining.findOne({
          where: { id, employeeId },
          transaction,
        })
        if (!row) trainingNotFound()
        await row.destroy({ transaction })
        await audit(
          req,
          'delete',
          'employee_training',
          id,
          {
            kind: row.kind,
            date: row.date,
            message: 'Schulung gelöscht',
          },
          { transaction }
        )
        return { data: { id, deleted: true } }
      })
    })
  )
}
