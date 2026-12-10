import { apiClient } from '@bakery/shared/data-access'
import {
  unwrap,
  type Area,
  type DienstplanWarning,
  type MonthPhase,
} from './dienstplanApi'

export type PayrollStatus =
  | 'ok'
  | 'open'
  | 'no-config'
  | 'no-wage'
  | 'no-tax-profile'
  | 'no-exit'
  | 'no-employment'
  | 'unsupported'

export interface PayrollTotal {
  value: number | null
  minimum: boolean
  openCount: number
}

export interface PayrollJournalAmounts<T> {
  hours: { plannedMinutes: T }
  components: Record<
    | 'base'
    | 'allowance'
    | 'surchargeTaxFree'
    | 'surchargeTaxable'
    | 'overtime'
    | 'benefitsTotal',
    T
  >
  grossCents: T
  tax: Record<'lohnsteuer' | 'soli' | 'kirchensteuer', T>
  sv: { an: { total: T } | null }
  netCents: T
  employerContributionsCents: T
  employerTotalCents: T
}

type DatedWarning = DienstplanWarning & { date: string }

export type PayrollMinijobCheck = {
  message?: string
} & (
  | { status: 'over'; overCents: number }
  | {
      status:
        | 'ok'
        | 'no-limit'
        | 'no-exit'
        | 'no-target'
        | 'no-wage'
        | 'no-surcharges'
        | 'open-benefit'
      overCents: null
    }
)

/** Ausschnitt der Monatsschätzung für das Lohnjournal. Beträge in Cent. */
export interface PayrollPeriod extends PayrollJournalAmounts<number | null> {
  estimated: true
  status: PayrollStatus
  message?: string
  missing: string[]
  hourlyRateCents: number | null
  hourlyRateDate: string | null
  minimum: boolean
  checks: {
    minimumWage: DatedWarning[]
    minijob: PayrollMinijobCheck | null
    benefitLimit: { warnings: DienstplanWarning[] }
    nightWithoutSurcharge: (DatedWarning & { shiftId: number })[]
  }
}

export interface PayrollTotals extends PayrollJournalAmounts<PayrollTotal> {
  sv: { an: { total: PayrollTotal } }
}

export interface PayrollRow {
  employeeId: number
  displayName: string
  area: Area
  estimated: true
  phase: MonthPhase
  asOf: string | null
  full: PayrollPeriod
  toDate: PayrollPeriod | null
}

export interface PayrollOverview {
  month: string
  period: { from: string; to: string }
  today: string
  area: Area | 'alle'
  phase: MonthPhase
  rows: PayrollRow[]
  totals: { full: PayrollTotals; toDate: PayrollTotals | null }
}

export async function fetchPayrollOverview(month: string, area?: Area) {
  return unwrap(
    await apiClient.get<PayrollOverview>('/api/dienstplan/lohn', {
      monat: month,
      ...(area ? { area } : {}),
    })
  )
}
