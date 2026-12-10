'use strict'

const { monthPayroll, monthPayrollOverview } = require('./lohn-monat.core')
const {
  contractAt,
  employmentExitOpen,
  MAX_HOURLY_WAGE_CENTS,
  salaryConversionWarning,
  taxProfileAt,
} = require('./lohn.core')
const { lohnParameter } = require('./lohn-parameter.core')
const {
  checkTaxProfile,
  TAX_PROFILE_FIELDS,
} = require('./lohn-steuermerkmale.core')
const { listDates, withinEmployment } = require('./dienstplan-datum.core')

class ScenarioInputError extends Error {}

const metrics = ['grossCents', 'netCents', 'payoutCents', 'employerTotalCents']
const mealFields = ['mealBreakfast', 'mealLunch', 'mealDinner']
const voucherFields = ['benefitCents', 'benefitKind', 'benefitConfirmed']
const changesAny = (changes, fields) =>
  fields.some((field) => Object.hasOwn(changes, field))

function employedDates({ month, employee }) {
  return listDates(month.from, month.to).filter((date) =>
    withinEmployment(date, employee.entryDate, employee.exitDate)
  )
}

function scenarioContracts(contracts, from, to, changes) {
  const update = (contract) => {
    const changed = { ...contract, ...changes }
    if (changed.employmentType !== contract.employmentType)
      changed.employmentConfirmed = false
    if (changed.wageMode === 'grundlohn') changed.hourlyWageCents = null
    if (changesAny(changes, mealFields)) delete changed.meals
    if (changesAny(changes, voucherFields)) {
      if (changed.benefitCents === null) changed.benefitKind = null
      if (
        changes.benefitConfirmed === undefined &&
        (changed.benefitCents !== contract.benefitCents ||
          changed.benefitKind !== contract.benefitKind)
      ) {
        changed.benefitConfirmed = false
      }
    }
    return changed
  }
  const first = contractAt(contracts, from)
  return [
    ...contracts.map((contract) =>
      contract.validFrom >= from && contract.validFrom <= to
        ? update(contract)
        : contract
    ),
    ...(first && first.validFrom < from
      ? [update({ ...first, validFrom: from })]
      : []),
  ]
}

function scenarioConversionWarning(dates, before, after) {
  // Der Gutschein gilt monatsweise. Der Vergleich der wirksamen Sätze
  // erfolgt auf jedem Beschäftigungstag, auch bei datierten Zulagen.
  for (const date of dates) {
    const previous = contractAt(before.contracts, date)
    const changed = contractAt(after.contracts, date)
    if (!previous || !changed) continue
    const warning = salaryConversionWarning(
      [{ ...previous, benefitCents: before.benefitCents }],
      { ...changed, validFrom: date, benefitCents: after.benefitCents },
      after.wages,
      { previousDate: date, previousWages: before.wages }
    )
    if (warning) return warning
  }
  return null
}

function scenarioWages(wages, month, baseRate, dates, contracts) {
  if (!baseRate) return wages
  const wageRates = wages?.wageRates ?? []
  const rates = new Map()
  // Nur die Tage mit Grundlohnverträgen prüfen. Fehlende Grundlöhne bleiben
  // bei einer relativen Änderung offen. Ein absoluter Satz ist eine Eingabe.
  for (const date of dates) {
    const current = contractAt(wageRates, date)
    if (contractAt(contracts, date)?.wageMode !== 'grundlohn') continue
    const hourlyCents =
      baseRate.hourlyCents ??
      (current ? current.hourlyCents + baseRate.deltaCents : null)
    if (
      hourlyCents !== null &&
      (hourlyCents < 1 || hourlyCents > MAX_HOURLY_WAGE_CENTS)
    ) {
      throw new ScenarioInputError(
        'Die Änderung ergibt einen Grundlohn außerhalb des zulässigen Bereichs.'
      )
    }
    const validFrom =
      current?.validFrom > month.from ? current.validFrom : month.from
    rates.set(validFrom, { validFrom, hourlyCents })
  }
  return {
    ...wages,
    wageRates: [
      ...wageRates.filter(
        ({ validFrom }) => validFrom < month.from || validFrom > month.to
      ),
      ...rates.values(),
    ],
  }
}

function scenarioProfile(profiles, last, changes) {
  if (!changes || !Object.keys(changes).length) return profiles
  const current = taxProfileAt(profiles, last)
  const fields = Object.fromEntries(
    TAX_PROFILE_FIELDS.map((field) => [field, current?.[field] ?? null])
  )
  Object.assign(fields, changes)
  if (
    Object.hasOwn(changes, 'taxClass') &&
    fields.taxClass !== 4 &&
    !Object.hasOwn(changes, 'factor')
  )
    fields.factor = null
  const error = checkTaxProfile(fields)
  if (error) throw new ScenarioInputError(error.message)
  return [
    ...(profiles ?? []).filter(({ validFrom }) => validFrom !== last),
    { ...fields, validFrom: last },
  ]
}

function boundaryHints(period, params) {
  const employment = period.employment
  const limit = params?.minijob.limitCents
  const upper = params?.uebergangsbereich.upperLimitCents
  const minijob = period.checks.minijob
  const hints = []
  if (minijob?.status === 'over') {
    if (employment !== 'minijob' || upper == null)
      hints.push(
        'Minijob-Grenze für die Tage mit Minijob-Stand überschritten. Prüfe die Beschäftigungsart mit dem Steuerberater.'
      )
    else if (minijob.totalCents <= upper)
      hints.push(
        'Minijob-Grenze überschritten. Prüfe mit dem Steuerberater, ob ein Midijob vorliegt.'
      )
    else
      hints.push(
        'Minijob-Grenze und Übergangsbereich überschritten. Prüfe die Beschäftigungsart mit dem Steuerberater.'
      )
  }
  const earnings = period.svMonthlyEquivalentCents
  if (earnings == null || limit == null || upper == null) return hints
  if (employment === 'midijob' && earnings > upper)
    hints.push(
      'Obergrenze des Übergangsbereichs überschritten. Prüfe die Beschäftigungsart mit dem Steuerberater.'
    )
  if (employment === 'midijob' && earnings <= limit)
    hints.push(
      'Der Monatsverdienst liegt innerhalb der Minijob-Grenze. Prüfe die Beschäftigungsart mit dem Steuerberater.'
    )
  if (
    employment === 'versicherungspflichtig' &&
    earnings > limit &&
    earnings <= upper
  )
    hints.push(
      'Der Monatsverdienst liegt im Übergangsbereich. Prüfe mit dem Steuerberater, ob ein Midijob vorliegt.'
    )
  return hints
}

function amounts(period) {
  return Object.fromEntries(
    metrics.map((key) => [
      key,
      {
        value:
          key === 'grossCents'
            ? period.grossCents ?? period.grossMinimumCents
            : period[key],
        minimum:
          key === 'employerTotalCents'
            ? period.minimum
            : key === 'grossCents' &&
              period.grossCents === null &&
              period.grossMinimumCents !== null,
      },
    ])
  )
}

function compare(basis, result, partialEmployer = false) {
  const delta = Object.fromEntries(
    metrics.map((key) => {
      const before = basis[key]
      const after = result[key]
      const partial = key === 'employerTotalCents' && partialEmployer
      const value =
        before.value == null ||
        after.value == null ||
        ((before.minimum || after.minimum) && !partial)
          ? null
          : after.value - before.value
      return [key, { value, partial: partial && value !== null }]
    })
  )
  const annualize = (values) =>
    Object.fromEntries(
      metrics.map((key) => [
        key,
        {
          ...values[key],
          value: values[key].value === null ? null : values[key].value * 12,
        },
      ])
    )
  return {
    month: { base: basis, scenario: result, delta },
    year: {
      base: annualize(basis),
      scenario: annualize(result),
      delta: annualize(delta),
    },
  }
}

function comparableEmployerParts(before, after) {
  return (
    (before.minimum || after.minimum) &&
    before.sv.ag &&
    after.sv.ag &&
    ['u1', 'u2'].every((key) => {
      const baseLevy = before.sv.levies?.[key]
      const scenarioLevy = after.sv.levies?.[key]
      return (
        (baseLevy != null && scenarioLevy != null) ||
        (!baseLevy && !scenarioLevy)
      )
    })
  )
}

/** Der Vergleich nutzt immer den gesamten gewählten Monat im gemeinsamen Lohnkern. */
function scenario({ base, changes }) {
  const { contract = {}, taxProfile, baseRate } = changes
  const { employee, month, wages } = base
  const contracts = base.contracts ??
    employee.contracts ?? [
      { ...employee, validFrom: employee.entryDate ?? month.from },
    ]
  const dates = employedDates(base)
  const from = dates[0]
  const last = dates.at(-1)
  const openExit = employmentExitOpen(month.from, employee)
  const lastContract = last ? contractAt(contracts, last) : null
  const profiles = base.taxProfiles ?? employee.taxProfiles
  const modelWork =
    Number.isFinite(contract.weeklyHours) &&
    dates.some((date) => {
      const terms = contractAt(contracts, date)
      return (
        terms &&
        (terms.weeklyHours == null ||
          Number(terms.weeklyHours) !== contract.weeklyHours)
      )
    })
  const changedContracts =
    from && Object.keys(contract).length
      ? scenarioContracts(contracts, from, last, contract)
      : contracts
  const changedWages = scenarioWages(
    wages,
    month,
    baseRate,
    dates,
    changedContracts
  )

  // Eine ausdrücklich geänderte Monatsleistung ersetzt nur ihre eigene Abweichung.
  const benefitOverride = { ...employee.benefitOverride }
  if (changesAny(contract, mealFields)) delete benefitOverride.mealCents
  if (Object.hasOwn(contract, 'benefitCents'))
    delete benefitOverride.benefitCents
  const changedLast = last ? contractAt(changedContracts, last) : null
  const benefitConversion =
    lastContract && changedLast && changesAny(contract, voucherFields)
      ? scenarioConversionWarning(
          dates,
          {
            contracts,
            wages,
            benefitCents:
              employee.benefitOverride?.benefitCents ??
              lastContract.benefitCents,
          },
          {
            contracts: changedContracts,
            wages: changedWages,
            benefitCents:
              benefitOverride.benefitCents ?? changedLast.benefitCents,
          }
        )
      : null

  const basis = monthPayroll(base)
  const result = monthPayroll(
    {
      ...base,
      employee: { ...employee, benefitOverride },
      contracts: changedContracts,
      taxProfiles: scenarioProfile(profiles, last ?? month.to, taxProfile),
      wages: changedWages,
      modelWork: modelWork && !openExit,
      benefitConversion,
    },
    { detail: true }
  )
  const before = basis.full
  const after = result.full
  const partialEmployer = Boolean(comparableEmployerParts(before, after))
  const params =
    base.params === undefined
      ? lohnParameter(Number(month.from.slice(0, 4)))
      : base.params
  const messages = [
    ...new Set([
      ...(before.message ? [before.message] : []),
      ...(after.message ? [after.message] : []),
      ...boundaryHints(after, params),
      ...(after.checks.minimumWage ?? []).map(({ message }) => message),
      ...(after.minimumWageOpen.length ? ['Mindestlohnprüfung offen.'] : []),
      ...after.checks.benefitLimit.warnings.map(({ message }) => message),
    ]),
  ]
  return {
    basis,
    result,
    partialEmployer,
    comparison: compare(amounts(before), amounts(after), partialEmployer),
    messages,
    baseSource: basis.source ?? 'plan',
    baseMinutes: before.hours.workedMinutes ?? before.hours.plannedMinutes,
    scenarioMinutes:
      modelWork && (openExit || after.hours.targetMinutes === null)
        ? null
        : after.hours.workedMinutes ?? after.hours.plannedMinutes,
    modelWork,
    hasPlan: before.hours.plannedMinutes > 0,
    employment: {
      base: lastContract?.employmentType ?? null,
      scenario: changedLast?.employmentType ?? null,
    },
    canAdopt: Boolean(
      lastContract && !openExit && Object.keys(contract).length
    ),
  }
}

function scenarioOverview({ bases, baseRate }) {
  const rows = bases.flatMap(({ base, ...person }) => {
    const contracts = base.contracts ?? base.employee.contracts
    if (
      !employedDates(base).some(
        (date) => contractAt(contracts, date)?.wageMode === 'grundlohn'
      )
    )
      return []
    return [{ ...person, ...scenario({ base, changes: { baseRate } }) }]
  })
  const before = monthPayrollOverview(rows.map((row) => row.basis)).full
  const after = monthPayrollOverview(rows.map((row) => row.result)).full
  const partialEmployer =
    rows.some((row) => row.partialEmployer) &&
    rows.every(
      ({ comparison }) =>
        comparison.month.delta.employerTotalCents.value !== null
    )
  return { rows, comparison: compare(before, after, partialEmployer) }
}

module.exports = {
  scenario,
  scenarioOverview,
  employedDates,
  ScenarioInputError,
}
