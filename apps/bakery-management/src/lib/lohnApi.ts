import { apiClient } from '@bakery/shared/data-access'
import {
  unwrap,
  type Area,
  type DienstplanWarning,
  type EmploymentType,
  type MonthPhase,
  type SurchargeKind,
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
  /**
   * Den ganzen Monat Inhaber (unbezahlt, TASK-091): keine Lohnschätzung. Die
   * Liste enthält solche Personen nicht, nur die Detailseite.
   */
  unpaid?: boolean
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

type Cents = number | null
type Shares = Record<'kv' | 'rv' | 'av' | 'pv' | 'total', Cents>
type RateMinutes = { hourlyRateCents: Cents; minutes: number | null }

export interface PayrollComparison {
  grossCents: Cents
  netCents: Cents
  payoutCents: Cents
  employerTotalCents: Cents
}

export interface PayrollDetailPeriod extends PayrollPeriod, PayrollComparison {
  hours: PayrollPeriod['hours'] & { overtimeMinutes: number | null }
  components: PayrollPeriod['components'] & {
    mealBenefit: Cents
    benefit: Cents
    baseAndOvertimeCents: Cents
    surchargeUnsplitCents: Cents
  }
  grossMinimumCents: Cents
  sv: {
    an: Shares | null
    ag: Shares | null
    levies: Record<'u1' | 'u2' | 'insolvency', Cents> | null
    flatTaxCents: Cents
  }
  payoutDeductions: { meal: Cents; benefit: Cents; otherOmission: string }
  overtimeRateCents: Cents
  overtimeMode: 'auszahlung' | 'freizeit'
  baseWork: { allPlanned: boolean; rates: RateMinutes[] }
  paidAbsence: RateMinutes[] | null
  contracts: {
    from: string
    to: string
    validFrom: string | null
    employmentType: EmploymentType | null
    weeklyHours: number | null
  }[]
  surcharges: {
    hourlyOnly: boolean
    taxStatus: 'ok' | 'no-config' | 'no-profile' | 'no-wage'
    minutes: Record<
      | 'estg_night_25'
      | 'estg_night_40'
      | 'estg_sunday_50'
      | 'estg_holiday_125'
      | 'estg_holiday_150',
      number | null
    >
    paidWindows: {
      kind: SurchargeKind
      fromTime: string | null
      toTime: string | null
      percent: number
      hourlyBaseCents: Cents
      minutes: number
    }[]
    warnings: DatedWarning[]
  }
  minimumWageOpen: ('no-wage' | 'no-config')[]
  parameters: { year: number; stand: string | null; wageTax: string | null }
  assumptions: string[]
  notes: string[]
}

export interface PayrollDetail extends PayrollRow {
  month: string
  period: { from: string; to: string }
  today: string
  full: PayrollDetailPeriod
  statement: PayrollComparison | null
}

export async function fetchPayrollOverview(month: string, area?: Area) {
  return unwrap(
    await apiClient.get<PayrollOverview>('/api/dienstplan/lohn', {
      monat: month,
      ...(area ? { area } : {}),
    })
  )
}

export async function fetchPayrollDetail(employeeId: number, month: string) {
  return unwrap(
    await apiClient.get<PayrollDetail>(`/api/dienstplan/lohn/${employeeId}`, {
      monat: month,
    })
  )
}
