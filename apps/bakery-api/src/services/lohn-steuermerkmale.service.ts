import type { Request } from 'express'
import type { Attributes, Transaction } from 'sequelize'
import { audit } from '../auth/audit'
import { Employee, EmployeeTaxProfile, getSequelize } from '../models'
import {
  assertValidFromWithinEmployment,
  bodyOf,
  dateField,
  de,
  DienstplanError,
  employeeNotFound,
  pathId,
  type ServiceResult,
} from './dienstplan.service'

type ProfileFields = Omit<
  Attributes<EmployeeTaxProfile>,
  'employeeId' | 'validFrom'
>

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { TAX_PROFILE_FIELDS, checkTaxProfile } =
  require('./lohn-steuermerkmale.core') as {
    TAX_PROFILE_FIELDS: ReadonlyArray<keyof ProfileFields>
    checkTaxProfile: (
      body: Record<string, unknown>
    ) => { message: string } | null
  }

async function requireEmployee(id: number, transaction?: Transaction) {
  const employee = await Employee.findByPk(id, {
    attributes: ['id', 'entryDate', 'exitDate'],
    transaction,
  })
  return employee ?? employeeNotFound()
}

function validFromParam(req: Request): string {
  return dateField(req.params, 'validFrom', '„Gültig ab“', {
    required: true,
  }) as string
}

export async function listTaxProfiles(req: Request): Promise<ServiceResult> {
  const employeeId = pathId(req.params['id'], employeeNotFound)
  await requireEmployee(employeeId)
  const rows = await EmployeeTaxProfile.findAll({
    where: { employeeId },
    order: [['validFrom', 'ASC']],
    logging: false,
  })
  return { data: rows.map((row) => row.get({ plain: true })) }
}

const actionTexts = {
  create: 'angelegt',
  update: 'geändert',
  delete: 'gelöscht',
}

function auditTaxProfile(
  req: Request,
  action: keyof typeof actionTexts,
  employeeId: number,
  validFrom: string,
  transaction: Transaction
) {
  return audit(
    req,
    action,
    'employee_tax_profile',
    employeeId,
    {
      validFrom,
      message: `Steuermerkmale ab ${de(validFrom)} ${actionTexts[action]}`,
    },
    { transaction }
  )
}

export async function putTaxProfile(req: Request): Promise<ServiceResult> {
  const employeeId = pathId(req.params['id'], employeeNotFound)
  const validFrom = validFromParam(req)
  const createOnly = req.query['neu']
  if (createOnly !== undefined && createOnly !== '1') {
    throw new DienstplanError(
      400,
      'validation_failed',
      'Zum Anlegen eines neuen Stands muss der Parameter „neu“ den Wert 1 haben.'
    )
  }
  const body = bodyOf(req)
  const error = checkTaxProfile(body)
  if (error) throw new DienstplanError(400, 'validation_failed', error.message)

  const fields = Object.fromEntries(
    TAX_PROFILE_FIELDS.map((field) => [field, body[field] ?? null])
  ) as ProfileFields
  return getSequelize().transaction(async (transaction) => {
    const employee = await requireEmployee(employeeId, transaction)
    assertValidFromWithinEmployment(
      validFrom,
      employee.entryDate,
      employee.exitDate
    )
    const where = { employeeId, validFrom }
    const options = { transaction, logging: false }
    const existing = await EmployeeTaxProfile.findOne({ where, ...options })
    if (!existing) {
      const row = await EmployeeTaxProfile.create(
        { ...where, ...fields },
        options
      )
      await auditTaxProfile(req, 'create', employeeId, validFrom, transaction)
      return { data: row.get({ plain: true }), status: 201 }
    }
    if (createOnly) {
      throw new DienstplanError(
        409,
        'tax_profile_exists',
        'Für dieses Datum gibt es bereits einen Stand. Öffne ihn über „Bearbeiten“.'
      )
    }
    existing.set(fields)
    if (existing.changed()) {
      await existing.save(options)
      await auditTaxProfile(req, 'update', employeeId, validFrom, transaction)
    }
    return { data: existing.get({ plain: true }) }
  })
}

export async function deleteTaxProfile(req: Request): Promise<ServiceResult> {
  const employeeId = pathId(req.params['id'], employeeNotFound)
  const validFrom = validFromParam(req)
  return getSequelize().transaction(async (transaction) => {
    await requireEmployee(employeeId, transaction)
    const count = await EmployeeTaxProfile.destroy({
      where: { employeeId, validFrom },
      transaction,
      logging: false,
    })
    if (count === 0) {
      throw new DienstplanError(
        404,
        'tax_profile_not_found',
        'Steuermerkmale zu diesem Datum wurden nicht gefunden.'
      )
    }
    await auditTaxProfile(req, 'delete', employeeId, validFrom, transaction)
    return { data: { validFrom, deleted: true } }
  })
}
