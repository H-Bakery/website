import { apiClient } from '@bakery/shared/data-access'
import {
  unwrap,
  type EmploymentType,
  type TaxProfileFields,
} from '../../../../../lib/dienstplanApi'

export type CalculatorDirection = 'net-to-gross' | 'gross-to-net'
export type CalculatorEmployment =
  | 'minijob'
  | 'midijob'
  | 'versicherungspflichtig'

interface CalculatorInput {
  month: string
  employeeId?: number
  assumption?: TaxProfileFields
  weeklyHours: number | null
  benefitCents: number | null
  surcharges?: {
    profileId: number
    weeklyHours: number
    startTime: string
    endTime: string
  }
}

export type CalculatorRequest = CalculatorInput &
  (
    | { direction: 'net-to-gross'; targetNetCents: number }
    | { direction: 'gross-to-net'; grossCents: number }
  )

export interface CalculatorRow {
  employment: CalculatorEmployment
  status:
    | 'ok'
    | 'unreachable'
    | 'calculator-limit'
    | 'no-config'
    | 'no-tax-profile'
    | 'no-exit'
    | 'open'
    | 'unsupported'
  message?: string
  baseGrossCents?: number | null
  grossCents?: number | null
  netCents?: number | null
  overshootCents?: number | null
  payoutCents?: number | null
  hourlyCents?: number | null
  employerTotalCents?: number | null
  minimum?: boolean
  marginalEmployerCents?: number | null
  benefitCents?: number | null
  netBaseCents?: number | null
  taxFreeBenefitCents?: number | null
  taxFreeSurchargeCents?: number | null
  netTaxableExtrasCents?: number | null
  assumptions?: string[]
  notes?: string[]
}

export interface CalculatorResult {
  estimated: true
  month: string
  person: {
    id: number
    name: string
    confirmedEmploymentType: EmploymentType | null
    profileDate: string | null
    message?: string
  } | null
  assumptions: {
    source: 'assumption' | 'employee' | 'open'
    profile: TaxProfileFields | null
  }
  rows: CalculatorRow[]
}

export async function calculatePayroll(input: CalculatorRequest) {
  return unwrap(
    await apiClient.post<CalculatorResult>(
      '/api/dienstplan/lohn/rechner',
      input
    )
  )
}
