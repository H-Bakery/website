import type { Request } from 'express'
import { Op, Transaction } from 'sequelize'
import { audit } from '../auth/audit'
import {
  AuditLog,
  Employee,
  getSequelize,
  PayrollStatement,
  User,
} from '../models'
import type { PayrollAmountField } from '../models/PayrollStatement'

type Field = PayrollAmountField | 'hours'
type Values = Record<Field, number | null>
type FieldErrors = Partial<Record<Field | 'body', string>>

// eslint-disable-next-line @typescript-eslint/no-var-requires
const core = require('./lohn-abrechnung.core') as {
  STATEMENT_FIELDS: readonly { name: Field }[]
  normalizeStatement(
    input: unknown
  ): { ok: true; value: Values } | { ok: false; errors: FieldErrors }
  statementChecks(statement: Values | null): {
    checks: {
      code: 'netto' | 'auszahlung' | 'arbeitgeber'
      message: string
      differenceCents: number
      missing: Field[]
    }[]
    checkStatuses: Record<
      'netto' | 'auszahlung' | 'arbeitgeber',
      'ok' | 'abweichung' | 'nicht-pruefbar'
    >
    checkMissing: Record<'netto' | 'auszahlung' | 'arbeitgeber', Field[]>
  }
  statementTotals(statement: Values): {
    employerCostCents: { cents: number | null; missing: Field[] }
  }
}
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { contractAt, employedInMonth, paidInMonth } = require('./vacation.core')

const ENTITY = 'payroll_statement'
const ACTION_TEXT = {
  create: 'erfasst',
  update: 'geändert',
  delete: 'gelöscht',
} as const

export class PayrollStatementError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fieldErrors?: FieldErrors
  ) {
    super(message)
  }
}

function monthParam(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length !== 7 ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)
  ) {
    throw new PayrollStatementError(
      400,
      'invalid_month',
      'Bitte gib den Monat als JJJJ-MM an.'
    )
  }
  return value
}

function employeeParam(value: string): number {
  const id = Number(value)
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(id) || id < 1) {
    throw new PayrollStatementError(
      404,
      'employee_not_found',
      'Person nicht gefunden.'
    )
  }
  return id
}

function statementView(row: PayrollStatement) {
  const values = {} as Values
  for (const { name } of core.STATEMENT_FIELDS) {
    values[name] =
      name === 'hours'
        ? row.hoursHundredths == null
          ? null
          : row.hoursHundredths / 100
        : row[name]
  }
  return {
    ...values,
    id: row.id,
    employeeId: row.employeeId,
    month: row.month,
    source: row.source,
    enteredAt: row.enteredAt,
    updatedAt: row.updatedAt,
  }
}

/** Die vier Vergleichswerte einer Person für das Lohn-Detail. */
export async function payrollStatementComparison(
  employeeId: number,
  month: string
) {
  const row = await PayrollStatement.findOne({
    where: { employeeId, month },
    logging: false,
  })
  if (!row) return null
  const statement = statementView(row)
  const { employerCostCents } = core.statementTotals(statement)
  return {
    grossCents: statement.grossCents,
    netCents: statement.netCents,
    payoutCents: statement.payoutCents,
    employerTotalCents: employerCostCents.missing.length
      ? null
      : employerCostCents.cents,
  }
}

/** Abrechnungen für den Abgleich, einschließlich unvollständiger Importe. */
export async function statementsForMonths(months: readonly string[]) {
  if (!months.length) return []
  const rows = await PayrollStatement.findAll({
    where: { month: { [Op.in]: months.map(monthParam) } },
    order: [
      ['month', 'ASC'],
      ['employeeId', 'ASC'],
    ],
    logging: false,
  })
  return rows.map(statementView)
}

function auditView(event: AuditLog, month: string, actorName?: string) {
  const [year, monthNumber] = month.split('-')
  return {
    id: event.id,
    employeeId: Number(event.data?.['employeeId']),
    userId: event.userId,
    actorName: actorName ?? null,
    createdAt: event.createdAt,
    message: `Abrechnung ${monthNumber}/${year} ${
      ACTION_TEXT[event.action as keyof typeof ACTION_TEXT]
    }`,
  }
}

export async function listPayrollStatements(rawMonth: unknown) {
  const month = monthParam(rawMonth)
  const year = month.slice(0, 4)
  return getSequelize().transaction(
    { type: Transaction.TYPES.DEFERRED, logging: false },
    async (transaction) => {
      const options = { transaction, logging: false }
      const [people, rows, counts, auditRows] = await Promise.all([
        Employee.findAll({
          ...options,
          attributes: ['id', 'displayName', 'entryDate', 'exitDate'],
          include: [
            {
              association: 'contracts',
              attributes: ['id', 'validFrom', 'employmentType'],
              where: { validFrom: { [Op.lte]: `${month}-31` } },
              required: false,
            },
          ],
        }),
        PayrollStatement.findAll({ ...options, where: { month } }),
        PayrollStatement.count({
          ...options,
          where: { month: { [Op.between]: [`${year}-01`, `${year}-12`] } },
          group: ['month'],
        }),
        AuditLog.findAll({
          ...options,
          where: {
            entity: ENTITY,
            action: { [Op.in]: Object.keys(ACTION_TEXT) },
            data: { month },
          },
          include: [{ association: 'user', attributes: ['displayName'] }],
          order: [['id', 'DESC']],
        }),
      ])
      const statements = new Map(
        rows.map((row) => [row.employeeId, statementView(row)])
      )
      const names = new Map(
        people.map(({ id, displayName }) => [id, displayName])
      )
      return {
        month,
        employees: people
          .filter(
            // Inhaber (unbezahlt) haben keine Abrechnung (TASK-091).
            (employee) =>
              paidInMonth(employee, month) || statements.has(employee.id)
          )
          .sort(
            (a, b) =>
              a.displayName.localeCompare(b.displayName, 'de') || a.id - b.id
          )
          .map(({ id, displayName, contracts, exitDate }) => {
            const statement = statements.get(id) ?? null
            const lastDay = `${month}-31`
            const asOf = exitDate && exitDate < lastDay ? exitDate : lastDay
            return {
              id,
              displayName,
              employmentType:
                contractAt(contracts, asOf)?.employmentType ?? null,
              statement,
              ...core.statementChecks(statement),
            }
          }),
        months: counts
          .map(({ month, count }) => ({ month: String(month), count }))
          .sort((a, b) => a.month.localeCompare(b.month)),
        audit: auditRows.map((event) => {
          const user = event.get('user') as User | null
          const view = auditView(event, month, user?.displayName)
          return { ...view, employeeName: names.get(view.employeeId) ?? null }
        }),
      }
    }
  )
}

export async function putPayrollStatement(req: Request) {
  const month = monthParam(req.params.month)
  const employeeId = employeeParam(req.params.employeeId)
  const result = core.normalizeStatement(req.body)
  if (result.ok === false) {
    throw new PayrollStatementError(
      400,
      'validation_failed',
      'Bitte prüfe die Eingaben zur Abrechnung.',
      result.errors
    )
  }
  const { hours, ...amounts } = result.value
  const values = {
    ...amounts,
    hoursHundredths: hours == null ? null : Math.round(hours * 100),
    source: 'manuell' as const,
  }
  return getSequelize().transaction({ logging: false }, async (transaction) => {
    const options = { transaction, logging: false }
    const employee = await Employee.findByPk(employeeId, {
      ...options,
      attributes: ['id', 'displayName', 'entryDate', 'exitDate'],
      include: [
        {
          association: 'contracts',
          attributes: ['validFrom', 'employmentType'],
        },
      ],
    })
    if (!employee) {
      throw new PayrollStatementError(
        404,
        'employee_not_found',
        'Person nicht gefunden.'
      )
    }
    const existing = await PayrollStatement.findOne({
      ...options,
      where: { employeeId, month },
    })
    // Neu erfassen nur für bezahlte Monate; eine schon erfasste Abrechnung
    // bleibt korrigierbar, auch wenn der Monat später unbezahlt wurde.
    if (
      !existing &&
      employedInMonth(employee, month) &&
      !paidInMonth(employee, month)
    ) {
      throw new PayrollStatementError(
        409,
        'unpaid_employee',
        'Für Inhaber (unbezahlt) gibt es keine Lohnabrechnung.'
      )
    }
    if (existing) {
      existing.set(values)
      if (!existing.changed()) {
        const statement = statementView(existing)
        return { statement, ...core.statementChecks(statement), audit: null }
      }
    }
    const saved = existing
      ? await existing.save(options)
      : await PayrollStatement.create({ employeeId, month, ...values }, options)

    const event = await audit(
      req,
      existing ? 'update' : 'create',
      ENTITY,
      saved.id,
      { employeeId, month },
      options
    )
    const statement = statementView(saved)
    return {
      statement,
      ...core.statementChecks(statement),
      audit: {
        ...auditView(event, month, req.user?.displayName),
        employeeName: employee.displayName,
      },
    }
  })
}

export async function deletePayrollStatement(req: Request) {
  const month = monthParam(req.params.month)
  const employeeId = employeeParam(req.params.employeeId)
  return getSequelize().transaction({ logging: false }, async (transaction) => {
    const options = { transaction, logging: false }
    const row = await PayrollStatement.findOne({
      ...options,
      where: { employeeId, month },
    })
    if (!row) {
      throw new PayrollStatementError(
        404,
        'payroll_statement_not_found',
        'Abrechnung nicht gefunden.'
      )
    }
    const employee = await Employee.findByPk(employeeId, {
      ...options,
      attributes: ['id', 'displayName', 'entryDate', 'exitDate'],
      include: [
        {
          association: 'contracts',
          attributes: ['validFrom', 'employmentType'],
        },
      ],
    })
    await row.destroy(options)
    const event = await audit(
      req,
      'delete',
      ENTITY,
      row.id,
      { employeeId, month },
      options
    )
    return {
      stillEmployedInMonth: employee != null && paidInMonth(employee, month),
      ...core.statementChecks(null),
      audit: {
        ...auditView(event, month, req.user?.displayName),
        employeeName: employee?.displayName ?? null,
      },
    }
  })
}
