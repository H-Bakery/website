import type { Request } from 'express'
import {
  bodyOf,
  contractInput,
  DienstplanError,
  DienstplanService,
} from './dienstplan.service'
import { loadPayrollInputs, requireMonth } from './lohn-schaetzung.service'
import type { ZeiterfassungMonat } from './zeiterfassung-monat.service'

/* eslint-disable @typescript-eslint/no-var-requires */
const {
  scenario,
  scenarioOverview,
  employedDates,
  ScenarioInputError,
} = require('./lohn-szenario.core')
const {
  contractAt,
  isUnpaidEmploymentType,
  MAX_HOURLY_WAGE_CENTS,
} = require('./lohn.core')
const { TAX_PROFILE_FIELDS } = require('./lohn-steuermerkmale.core')
/* eslint-enable @typescript-eslint/no-var-requires */

const contractFields = [
  'weeklyHours',
  'hourlyWageCents',
  'wageMode',
  'responsibilityLevelId',
  'surchargeProfileId',
  'employmentType',
  'meals',
  'benefitCents',
  'benefitKind',
  'benefitConfirmed',
]

function invalid(message: string): never {
  throw new DienstplanError(400, 'invalid_scenario', message)
}

function fields(value: unknown, allowed: readonly string[], label: string) {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    invalid(`${label} bitte als JSON-Objekt angeben.`)
  if (Object.keys(value).some((key) => !allowed.includes(key)))
    invalid(`${label} enthält ein unbekanntes Feld.`)
  return value as Record<string, unknown>
}

function readBaseRate(value: unknown) {
  const change = fields(
    value,
    ['hourlyCents', 'deltaCents'],
    'Die Grundlohnänderung'
  )
  if (Object.keys(change).length !== 1)
    invalid('Bitte einen neuen Grundlohn oder eine Änderung in Cent angeben.')
  const [key, cents] = Object.entries(change)[0]
  if (
    typeof cents !== 'number' ||
    !Number.isInteger(cents) ||
    Math.abs(cents) > MAX_HOURLY_WAGE_CENTS ||
    (key === 'hourlyCents' && cents <= 0)
  )
    invalid(
      'Der Grundlohn oder seine Änderung liegt außerhalb des zulässigen Bereichs. Bitte ganze Cent angeben.'
    )
  return change
}

function readContract(
  value: unknown,
  current: Parameters<typeof contractInput>[2]
) {
  const contract = fields(value, contractFields, 'Die Vertragsänderung')
  // Ein Szenario rechnet Lohn - „Inhaber (unbezahlt)“ hat keinen (TASK-091).
  if (isUnpaidEmploymentType(contract.employmentType))
    invalid(
      'Für Inhaber (unbezahlt) gibt es keine Lohnschätzung und kein Szenario.'
    )
  if (
    Object.hasOwn(contract, 'hourlyWageCents') &&
    contract.wageMode === 'grundlohn'
  )
    invalid(
      'Ein individueller Stundenlohn braucht das Lohnmodell „Individuell“.'
    )
  if (Object.hasOwn(contract, 'hourlyWageCents'))
    contract.wageMode = 'individuell'
  // Der Monatsgutschein folgt dem letzten Beschäftigungstag. Das Lohnmodell
  // bleibt dagegen je Tagesstand bestehen, wenn es im Auftrag fehlt.
  return contractInput(
    contract,
    false,
    current && {
      benefitCents: current.benefitCents,
      benefitKind: current.benefitKind,
    }
  )
}

function prepareBase({
  employee,
  ...rest
}: Awaited<ReturnType<typeof loadPayrollInputs>>['rows'][number]['base']) {
  return {
    ...rest,
    employee: {
      ...employee,
      contracts: employee.contracts.map((row) => row.get({ plain: true })),
    },
  }
}

function publicResult<
  T extends { basis: unknown; result: unknown; partialEmployer: boolean }
>({
  basis: _basis,
  result: _result,
  partialEmployer: _partialEmployer,
  ...row
}: T) {
  return row
}

export async function calculateScenario(
  req: Request,
  dienstplan: DienstplanService,
  zeiterfassung: ZeiterfassungMonat
) {
  const {
    month,
    employeeId,
    changes: rawChanges,
  } = fields(
    bodyOf(req),
    ['month', 'employeeId', 'changes'],
    'Die Szenario-Anfrage'
  )
  const period = requireMonth(month)
  const {
    contract: rawContract,
    taxProfile: rawTaxProfile,
    baseRate: rawBaseRate,
  } = fields(
    rawChanges,
    ['contract', 'taxProfile', 'baseRate'],
    'Die Szenario-Änderung'
  )
  const baseRate =
    rawBaseRate === undefined ? undefined : readBaseRate(rawBaseRate)
  if (
    baseRate
      ? employeeId !== undefined ||
        rawContract !== undefined ||
        rawTaxProfile !== undefined
      : typeof employeeId !== 'number' ||
        !Number.isSafeInteger(employeeId) ||
        employeeId <= 0
  ) {
    invalid(
      'Bitte eine Person mit Vertragsänderungen oder ein Grundlohn-Szenario für alle angeben.'
    )
  }
  const taxProfile =
    rawTaxProfile === undefined
      ? undefined
      : fields(
          rawTaxProfile,
          TAX_PROFILE_FIELDS,
          'Die Änderung der Steuer- und SV-Merkmale'
        )
  const zeMonth = await zeiterfassung.readOnly(period, dienstplan.today())
  const inputs = await loadPayrollInputs(
    dienstplan,
    period,
    'alle',
    typeof employeeId === 'number' ? employeeId : undefined,
    { includeEmployed: !!baseRate, zeMonth }
  )
  const people = inputs.rows.map(({ base, ...person }) => ({
    ...person,
    base: prepareBase(base),
  }))
  const common = { month: inputs.month, today: inputs.today, estimated: true }
  try {
    if (baseRate) {
      const result = scenarioOverview({ bases: people, baseRate })
      return {
        ...common,
        scope: 'grundlohn',
        comparison: result.comparison,
        rows: result.rows.map(publicResult),
      }
    }
    const { base, ...person } = people[0]
    if (person.unpaid) {
      invalid(
        'Für Inhaber (unbezahlt) gibt es keine Lohnschätzung und kein Szenario.'
      )
    }
    const last = employedDates(base).at(-1)
    const contract =
      rawContract === undefined
        ? {}
        : readContract(
            rawContract,
            last ? contractAt(base.employee.contracts, last) : null
          )
    for (const [id, settings, label] of [
      [
        contract.responsibilityLevelId,
        base.wages.levels,
        'Verantwortungsstufe',
      ],
      [contract.surchargeProfileId, base.surchargeProfiles, 'Zuschlagsprofil'],
    ] as const) {
      if (id != null && !settings.some((entry) => entry.id === id))
        invalid(`${label} wurde nicht gefunden.`)
    }
    return {
      ...common,
      scope: 'person',
      row: {
        ...person,
        ...publicResult(scenario({ base, changes: { contract, taxProfile } })),
      },
    }
  } catch (error) {
    if (error instanceof ScenarioInputError) invalid((error as Error).message)
    throw error
  }
}
