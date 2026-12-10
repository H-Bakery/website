import { apiClient } from '@bakery/shared/data-access'
import {
  unwrap,
  type ContractInput,
  type EmploymentType,
  type TaxProfileFields,
} from '../../../../../lib/dienstplanApi'

export type ContractChanges = Omit<
  ContractInput,
  'validFrom' | 'employmentConfirmed'
>
type BaseRate = { hourlyCents: number } | { deltaCents: number }

export type ScenarioRequest = { month: string } & (
  | {
      employeeId: number
      changes: {
        contract?: ContractChanges
        taxProfile?: Partial<TaxProfileFields>
      }
    }
  | { changes: { baseRate: BaseRate } }
)

export type ScenarioMetric =
  | 'grossCents'
  | 'netCents'
  | 'payoutCents'
  | 'employerTotalCents'

type Amount = { value: number | null; minimum?: boolean; partial?: boolean }
type Period = Record<
  'base' | 'scenario' | 'delta',
  Record<ScenarioMetric, Amount>
>

export type ScenarioComparison = Record<'month' | 'year', Period>

export interface ScenarioRow {
  employeeId: number
  displayName: string
  comparison: ScenarioComparison
  messages: string[]
  baseSource: 'plan' | 'ist'
  baseMinutes: number
  scenarioMinutes: number | null
  modelWork: boolean
  hasPlan: boolean
  employment: Record<'base' | 'scenario', EmploymentType | null>
  canAdopt: boolean
}

export type ScenarioResult = {
  month: string
  today: string
  estimated: true
} & (
  | { scope: 'person'; row: ScenarioRow }
  | { scope: 'grundlohn'; comparison: ScenarioComparison; rows: ScenarioRow[] }
)

export async function calculateScenario(input: ScenarioRequest) {
  return unwrap(
    await apiClient.post<ScenarioResult>('/api/dienstplan/lohn/szenario', input)
  )
}
