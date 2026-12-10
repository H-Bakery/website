import type { Request } from 'express'
import { Op, QueryTypes, Transaction } from 'sequelize'
import { audit } from '../auth/audit'
import { Employee, EmployeeTaxProfile, getSequelize } from '../models'
import {
  bodyOf,
  DienstplanError,
  DienstplanService,
  employeeNotFound,
  pathId,
} from './dienstplan.service'
import { statementsForMonths } from './lohn-abrechnung.service'
import {
  estimatePayrollForMonth,
  profileFields,
  requireMonth,
} from './lohn-schaetzung.service'

/* eslint-disable @typescript-eslint/no-var-requires */
const core = require('./lohn-abgleich.core')
const {
  createFinanceTransactionSource,
  loadSummary,
} = require('./finance-transaction-source')
const { counterpartyKey } = require('./finance-transactions.core')
const { isValidDate } = require('./vacation.core')
/* eslint-enable @typescript-eslint/no-var-requires */

type Values = Record<string, string | number | null>
type Entity =
  | 'cash_payout'
  | 'payee_link'
  | 'payment_assignment'
  | 'payroll_reconciliation'
  | 'payroll_tax_period'

type Assignment = { transactionId: string; employeeId: number; month: string }

const monthParam = (raw: unknown) => requireMonth(raw).from.slice(0, 7)

function invalid(code: string, message: string): never {
  throw new DienstplanError(400, code, message)
}

function yearParam(value: unknown): number {
  if (
    typeof value !== 'string' ||
    !/^\d{4}$/.test(value) ||
    Number(value) < 2000 ||
    Number(value) > 2100
  )
    invalid(
      'invalid_period',
      'Jahr bitte als JJJJ zwischen 2000 und 2100 angeben.'
    )
  return Number(value)
}

function noteParam(value: unknown): string | null {
  if (value == null) return null
  if (
    typeof value !== 'string' ||
    value.length > core.NOTE_MAX_LENGTH ||
    value.includes('\0')
  ) {
    invalid(
      'invalid_note',
      `Vermerk bitte mit höchstens ${core.NOTE_MAX_LENGTH} Zeichen angeben.`
    )
  }
  return value.trim() || null
}

async function select<T extends object>(
  sql: string,
  replacements: Values = {},
  transaction?: Transaction
) {
  return getSequelize().query<T>(sql, {
    replacements,
    transaction,
    type: QueryTypes.SELECT,
    logging: false,
  })
}

async function frequencyFor(
  year: number,
  transaction?: Transaction
): Promise<string> {
  const [record] = await select<{ frequency: string }>(
    'SELECT frequency FROM payroll_tax_periods WHERE year = :year',
    { year },
    transaction
  )
  return record?.frequency ?? core.DEFAULT_TAX_FREQUENCY
}

/**
 * Speichern und Audit bilden eine Einheit. Unveränderte PUTs und wiederholte
 * DELETEs schreiben keinen zusätzlichen Audit-Eintrag.
 */
async function save(
  req: Request,
  transaction: Transaction,
  table: string,
  key: Values,
  values: Values | null,
  entity: Entity,
  entityId: string | number | null,
  auditData: Values
) {
  const where = Object.keys(key)
    .map((field) => `${field} IS :${field}`)
    .join(' AND ')
  const [previous] = await select<Values>(
    `SELECT * FROM ${table} WHERE ${where}`,
    key,
    transaction
  )
  const write = async (sql: string, replacements: Values) =>
    getSequelize().query(sql, { replacements, transaction, logging: false })
  if (values === null) {
    if (!previous) return { changed: false }
    await write(`DELETE FROM ${table} WHERE ${where}`, key)
  } else if (previous) {
    if (
      Object.entries(values).every(
        ([field, value]) => previous[field] === value
      )
    ) {
      return { changed: false }
    }
    const set = Object.keys(values)
      .map((field) => `${field} = :${field}`)
      .join(', ')
    await write(`UPDATE ${table} SET ${set} WHERE ${where}`, {
      ...key,
      ...values,
    })
  } else {
    const row = { ...key, ...values }
    const keys = Object.keys(row)
    await write(
      `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys
        .map((field) => `:${field}`)
        .join(', ')})`,
      row
    )
  }
  await audit(
    req,
    values === null ? 'delete' : previous ? 'update' : 'create',
    entity,
    entityId,
    auditData,
    { transaction }
  )
  return { changed: true }
}

async function checkEmployee(employeeId: number, transaction: Transaction) {
  if (
    !(await Employee.findByPk(employeeId, {
      attributes: ['id'],
      transaction,
      logging: false,
    }))
  ) {
    employeeNotFound()
  }
}

function employeeFromBody(body: Record<string, unknown>) {
  const id = body.employeeId
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) {
    invalid('invalid_employee', 'Bitte wähle eine Person aus.')
  }
  return id
}

export function createPayrollReconciliationService(
  dienstplan: DienstplanService,
  financeDir?: string
) {
  const source = createFinanceTransactionSource({ financeDir })
  const write = <T>(fn: (transaction: Transaction) => Promise<T>) =>
    getSequelize().transaction(
      { type: Transaction.TYPES.IMMEDIATE, logging: false },
      fn
    )

  function lookupPayment(transactionId: string) {
    const today = dienstplan.today()
    for (const month of source.transactionMonths().reverse()) {
      const match = source
        .readMonth(month)
        ?.find((raw: { id?: unknown }) => raw.id === transactionId)
      if (!match) continue
      const [payment] = core.assignWagePayments({
        transactions: [match],
        today,
      })
      if (payment) return payment
    }
    throw new DienstplanError(
      404,
      'wage_payment_not_found',
      'Lohnbuchung nicht gefunden.'
    )
  }

  return {
    async read(req: Request) {
      if ((req.query.monat === undefined) === (req.query.jahr === undefined)) {
        invalid(
          'invalid_period',
          'Bitte gib entweder einen Monat oder ein Jahr an.'
        )
      }
      const month =
        req.query.monat === undefined ? undefined : monthParam(req.query.monat)
      const year = month ? Number(month.slice(0, 4)) : yearParam(req.query.jahr)
      const today = dienstplan.today()
      const settings = await getSequelize().transaction(
        { type: Transaction.TYPES.DEFERRED, logging: false },
        async (transaction) => {
          const frequency = await frequencyFor(year, transaction)
          const months: string[] = core.monthsForReconciliation({
            month,
            year,
            frequency,
          })
          const dateRange = {
            from: `${months[0]}-01`,
            to: `${months.at(-1)}-31`,
          }
          const byMonth = { from: months[0], to: months.at(-1) }
          const [
            payeeLinks,
            assignments,
            cashPayouts,
            clearings,
            people,
            profiles,
          ] = await Promise.all([
            select(
              'SELECT counterparty_key AS counterpartyKey, employee_id AS employeeId FROM payee_links',
              {},
              transaction
            ),
            select<Assignment>(
              'SELECT transaction_id AS transactionId, employee_id AS employeeId, month FROM payment_assignments',
              {},
              transaction
            ),
            select(
              'SELECT employee_id AS employeeId, month, amount_cents AS amountCents, paid_on AS paidOn, note FROM cash_payouts WHERE month BETWEEN :from AND :to AND paid_on <= :today',
              { ...byMonth, today },
              transaction
            ),
            select(
              'SELECT scope, period, employee_id AS employeeId, frequency, note FROM payroll_reconciliations WHERE period BETWEEN :from AND :to',
              byMonth,
              transaction
            ),
            Employee.findAll({
              attributes: ['id', 'displayName', 'entryDate', 'exitDate'],
              include: [
                {
                  association: 'contracts',
                  attributes: ['validFrom', 'employmentType'],
                },
              ],
              transaction,
              logging: false,
            }),
            EmployeeTaxProfile.findAll({
              where: { validFrom: { [Op.lte]: dateRange.to } },
              transaction,
              logging: false,
            }),
          ])
          const employees = people
            .sort(
              (a, b) =>
                a.displayName.localeCompare(b.displayName, 'de') || a.id - b.id
            )
            .map(({ id, displayName, entryDate, exitDate, contracts }) => ({
              id,
              displayName,
              entryDate,
              exitDate,
              contracts,
              taxProfiles: profiles
                .filter((profile) => profile.employeeId === id)
                .map(profileFields),
            }))
          return {
            frequency,
            months,
            payeeLinks,
            assignments,
            cashPayouts,
            clearings,
            employees,
          }
        }
      )
      const { frequency, months, assignments } = settings
      const loadedSummary = loadSummary(source.financeDir, source.log)
      const bankPeriod =
        loadedSummary.status === 'ok' ? loadedSummary.summary.period : null
      const bankMonths = new Set<string>()
      const covered = new Set<string>(
        core.bankMonthsForReconciliation(months, frequency)
      )
      const transactions: { id?: string }[] = []
      const missingAssignments = new Set(
        assignments
          .filter((row) => months.includes(row.month))
          .map((row) => row.transactionId)
      )
      for (const key of covered) {
        const rows = source.readMonth(key)
        if (!rows) continue
        bankMonths.add(key)
        transactions.push(...rows)
        for (const row of rows) missingAssignments.delete(row.id)
      }
      // Einzelne Korrekturen können aus einem weit entfernten Buchungsmonat stammen.
      for (const key of source.transactionMonths().reverse()) {
        if (!missingAssignments.size) break
        if (covered.has(key)) continue
        for (const row of source.readMonth(key) ?? []) {
          if (missingAssignments.delete(row.id)) transactions.push(row)
        }
      }

      const statements = await statementsForMonths(months)
      const estimates = []
      for (const key of months) {
        if (key >= '2000-01' && key <= '2100-12') {
          estimates.push(
            await estimatePayrollForMonth(dienstplan, requireMonth(key))
          )
        }
      }
      return core.reconcileMonth({
        ...settings,
        month,
        year,
        today,
        statements,
        estimates,
        transactions,
        bankMonths,
        bankPeriod,
      })
    },

    async linkPayee(req: Request) {
      const body = bodyOf(req)
      const employeeId = employeeFromBody(body)
      if (!core.isTransactionId(body.transactionId)) {
        invalid(
          'invalid_transaction_id',
          'Bitte wähle eine gültige Lohnbuchung aus.'
        )
      }
      const payment = lookupPayment(String(body.transactionId))
      const key = counterpartyKey(payment.counterparty)
      if (!key)
        invalid(
          'missing_counterparty',
          'Für diese Buchung fehlt eine Gegenseite.'
        )
      return write(async (transaction) => {
        await checkEmployee(employeeId, transaction)
        return save(
          req,
          transaction,
          'payee_links',
          { counterparty_key: key },
          { employee_id: employeeId },
          'payee_link',
          employeeId,
          { employeeId }
        )
      })
    },

    async assignPayment(req: Request, remove = false) {
      const transactionId = req.params.transactionId
      if (!core.isTransactionId(transactionId)) {
        invalid(
          'invalid_transaction_id',
          'Die Buchungs-ID muss aus 16 Hex-Zeichen bestehen.'
        )
      }
      if (remove) {
        return write((transaction) =>
          save(
            req,
            transaction,
            'payment_assignments',
            { transaction_id: transactionId },
            null,
            'payment_assignment',
            transactionId,
            {}
          )
        )
      }
      const body = bodyOf(req)
      const employeeId = employeeFromBody(body)
      const month = monthParam(body.month)
      lookupPayment(transactionId)
      return write(async (transaction) => {
        await checkEmployee(employeeId, transaction)
        return save(
          req,
          transaction,
          'payment_assignments',
          { transaction_id: transactionId },
          { employee_id: employeeId, month },
          'payment_assignment',
          transactionId,
          { employeeId, month }
        )
      })
    },

    async cash(req: Request, remove = false) {
      const employeeId = pathId(req.params.employeeId, employeeNotFound)
      const month = monthParam(req.params.month)
      let values = null
      if (!remove) {
        const { amountCents, paidOn, note } = bodyOf(req)
        if (
          typeof amountCents !== 'number' ||
          !Number.isInteger(amountCents) ||
          amountCents <= 0 ||
          amountCents > core.MAX_PAYOUT_CENTS
        ) {
          invalid(
            'invalid_amount',
            'Bitte gib einen positiven und zulässigen Betrag in ganzen Cent an.'
          )
        }
        if (
          typeof paidOn !== 'string' ||
          !isValidDate(paidOn) ||
          paidOn > dienstplan.today()
        ) {
          invalid(
            'invalid_date',
            'Bitte gib ein gültiges Auszahlungsdatum bis heute an.'
          )
        }
        values = {
          amount_cents: amountCents,
          paid_on: paidOn,
          note: noteParam(note),
        }
      }
      return write(async (transaction) => {
        await checkEmployee(employeeId, transaction)
        return save(
          req,
          transaction,
          'cash_payouts',
          { employee_id: employeeId, month },
          values,
          'cash_payout',
          employeeId,
          { employeeId, month }
        )
      })
    },

    async clear(req: Request, remove = false) {
      const { scope } = req.params
      if (scope !== 'person' && scope !== 'sv' && scope !== 'lohnsteuer') {
        invalid(
          'invalid_scope',
          'Bitte wähle Person, Sozialversicherung oder Lohnsteuer aus.'
        )
      }
      const period = monthParam(req.params.period)
      const employeeId =
        scope === 'person'
          ? pathId(req.params.employeeId, employeeNotFound)
          : null
      if (scope !== 'person' && req.params.employeeId) {
        invalid('invalid_scope', 'Eine Zahlungssumme hat keine Personen-ID.')
      }
      const values = remove ? null : { note: noteParam(bodyOf(req).note) }
      return write(async (transaction) => {
        if (employeeId !== null) await checkEmployee(employeeId, transaction)
        const frequency =
          scope === 'lohnsteuer'
            ? await frequencyFor(Number(period.slice(0, 4)), transaction)
            : null
        if (frequency && core.taxPeriod(period, frequency).start !== period) {
          invalid(
            'invalid_period',
            'Bitte gib den ersten Monat des Anmeldungszeitraums an.'
          )
        }
        return save(
          req,
          transaction,
          'payroll_reconciliations',
          { scope, period, employee_id: employeeId, frequency },
          values,
          'payroll_reconciliation',
          employeeId,
          { scope, period }
        )
      })
    },

    async setTaxPeriod(req: Request) {
      const year = yearParam(req.params.year)
      const { frequency } = bodyOf(req)
      if (typeof frequency !== 'string' || !core.isTaxFrequency(frequency)) {
        invalid(
          'invalid_tax_period',
          'Bitte wähle monatlich, vierteljährlich oder jährlich.'
        )
      }
      return write((transaction) =>
        save(
          req,
          transaction,
          'payroll_tax_periods',
          { year },
          { frequency },
          'payroll_tax_period',
          year,
          { year }
        )
      )
    },
  }
}
