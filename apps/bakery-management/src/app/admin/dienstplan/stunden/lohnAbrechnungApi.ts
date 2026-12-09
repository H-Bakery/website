import { ApiError, apiClient } from '@bakery/shared/data-access'

// eslint-disable-next-line @nx/enforce-module-boundaries
type Core =
  typeof import('../../../../../../bakery-api/src/services/lohn-abrechnung.core')
// eslint-disable-next-line @typescript-eslint/no-var-requires, @nx/enforce-module-boundaries
const core: Core = require('../../../../../../bakery-api/src/services/lohn-abrechnung.core')

export const { STATEMENT_FIELDS, normalizeStatement } = core
export type Field = (typeof STATEMENT_FIELDS)[number]['name']
type Values = Record<Field, number | null>
export type FieldErrors = Partial<Record<Field | 'body', string>>

type Statement = Values & {
  id: number
  employeeId: number
  month: string
  source: 'manuell' | 'csv' | 'pdf'
  enteredAt: string
  updatedAt: string
}

type Checks = ReturnType<Core['statementChecks']>

export type PayrollEmployee = Checks & {
  id: number
  displayName: string
  statement: Statement | null
}

type AuditEntry = {
  id: number
  employeeId: number
  employeeName: string | null
  userId: number | null
  actorName: string | null
  createdAt: string
  message: string
}

export type PayrollMonth = {
  month: string
  employees: PayrollEmployee[]
  months: { month: string; count: number }[]
  audit: AuditEntry[]
}

export type SavedStatement = Checks & {
  statement: Statement
  audit: AuditEntry | null
}
export type DeletedStatement = Checks & {
  stillEmployedInMonth: boolean
  audit: AuditEntry
}

const BASE = '/api/dienstplan/abrechnung'

function data<T>(response: { data?: T }): T {
  if (response.data == null)
    throw new Error('Die Antwort zur Abrechnung fehlt.')
  return response.data
}

export async function fetchPayrollMonth(month: string) {
  return data(await apiClient.get<PayrollMonth>(BASE, { monat: month }))
}

export async function saveStatement(
  employeeId: number,
  month: string,
  values: Values
) {
  return data(
    await apiClient.put<SavedStatement>(
      `${BASE}/${employeeId}/${month}`,
      values
    )
  )
}

export async function deleteStatement(employeeId: number, month: string) {
  return data(
    await apiClient.delete<DeletedStatement>(`${BASE}/${employeeId}/${month}`)
  )
}

export function payrollError(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

export function monthLabel(month: string) {
  return `${month.slice(5)}/${month.slice(0, 4)}`
}
