import { ApiError, apiClient } from '@bakery/shared/data-access'
import { ABGLEICH_TEXT } from '../../../../../lib/dienstplanInfo'
import { formatEuro } from '../../../../../lib/reportFormat'

export type Frequency = keyof typeof ABGLEICH_TEXT.taxFrequencies
export type Hint = keyof typeof ABGLEICH_TEXT.status
export type Person = { id: number; displayName: string }
export type Difference = { cents: number; flagged: boolean }
export type Clearing = { note: string | null }
export type Cash = { amountCents: number; paidOn: string; note: string | null }
export type Payment = {
  id: string
  bookedOn: string
  amountCents: number
  counterparty: string | null
  canLinkPayee: boolean
  month: string
  automaticMonth: string
  purposeMonth: string | null
  employeeId: number | null
  suggestedEmployeeId: number | null
  manual: boolean
}
export type PersonRow = {
  employeeId: number
  displayName: string | null
  planCents: number | null
  statementCents: number | null
  transferredCents: number | null
  cashCents: number | null
  cash: Cash | null
  cleared: Clearing | null
  payments: Payment[]
  planDifference: Difference | null
  bankDifference: Difference | null
  hints: Hint[]
}
export type Aggregate = {
  period: string
  dueOn: string
  from: string
  to: string
  planCents: number | null
  statementCents: number | null
  actualCents: number | null
  refundsCents: number | null
  bankDifference: Difference | null
  cleared: Clearing | null
  hints: Hint[]
}
export type MonthData = {
  month: string
  wageWindow: { from: string; to: string }
  bankStatus: Hint | 'ok'
  rows: PersonRow[]
  unassigned: Payment[]
  sv: Aggregate & { compensatedWith: string[] }
  tax: Aggregate & { end: string }
  frequency: Frequency
  employees: Person[]
}
type YearTotal = {
  cents: number | null
  monthsWithAmounts: number
  complete: boolean
}
export type YearData = {
  year: number
  payouts: Record<'plan' | 'statement' | 'actual', YearTotal>
  bg: { planCents: null; actualCents: number | null; bankMonths: number }
}
export type ClearTarget = {
  scope: 'person' | 'sv' | 'lohnsteuer'
  period: string
  employeeId?: number
}

const BASE = '/api/dienstplan/lohn/abgleich'

function data<T>(response: { data?: T }): T {
  if (response.data == null) throw new Error(ABGLEICH_TEXT.loadError)
  return response.data
}

export const euro = (cents: number | null) =>
  cents == null ? ABGLEICH_TEXT.open : formatEuro(cents / 100)

export function requestError(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback
}

export const abgleichApi = {
  async month(month: string) {
    return data(await apiClient.get<MonthData>(BASE, { monat: month }))
  },
  async year(year: string) {
    return data(await apiClient.get<YearData>(BASE, { jahr: year }))
  },
  linkPayee(transactionId: string, employeeId: number) {
    return apiClient.put(`${BASE}/payee-links`, { transactionId, employeeId })
  },
  assign(transactionId: string, employeeId: number, month: string) {
    return apiClient.put(`${BASE}/payment-assignments/${transactionId}`, {
      employeeId,
      month,
    })
  },
  resetAssignment(transactionId: string) {
    return apiClient.delete(`${BASE}/payment-assignments/${transactionId}`)
  },
  saveCash(employeeId: number, month: string, values: Cash) {
    return apiClient.put(`${BASE}/bar/${employeeId}/${month}`, values)
  },
  removeCash(employeeId: number, month: string) {
    return apiClient.delete(`${BASE}/bar/${employeeId}/${month}`)
  },
  clear({ scope, period, employeeId }: ClearTarget, note: string | null) {
    return apiClient.put(
      `${BASE}/geklaert/${scope}/${period}${
        employeeId ? `/${employeeId}` : ''
      }`,
      { note }
    )
  },
  unclear({ scope, period, employeeId }: ClearTarget) {
    return apiClient.delete(
      `${BASE}/geklaert/${scope}/${period}${employeeId ? `/${employeeId}` : ''}`
    )
  },
  frequency(year: string, frequency: Frequency) {
    return apiClient.put(`${BASE}/lohnsteuer-zeitraum/${year}`, { frequency })
  },
}
