'use strict'

const {
  daysInclusive,
  dayInfo,
  minijobCheck,
  monthPhase,
  overtimePay,
  plannedHours,
  wageCost,
  withinEmployment,
} = require('./vacation.core')
const { addDays, listDates } = require('./dienstplan-datum.core')
const {
  benefitCheck,
  employerCost,
  employmentExitOpen,
  hourlyRateAt,
  minimumWageAt,
  minimumWageWarnings,
  monthBenefits,
  monthlyAllowanceCents,
  monthWindowMinutes,
  paidPeriodView,
  payoutFromNet,
  svMonthlyEquivalentCents,
  taxProfileAt,
  termsAt,
  wageTax,
} = require('./lohn.core')
const {
  actualContractualTarget,
  actualMonthCoverage,
  actualMonthSurcharges,
  actualPayrollHours,
  hasMonthBoundaryShift,
  payrollComparison,
  targetComparison,
} = require('./lohn-ist.core')
const {
  lohnParameter,
  PARAMETER_STAND,
  SV_DAYS_PER_MONTH,
} = require('./lohn-parameter.core')

const EMPLOYMENT = {
  vollzeit: 'versicherungspflichtig',
  teilzeit: 'versicherungspflichtig',
  midijob: 'midijob',
  minijob: 'minijob',
  aushilfe: 'kurzfristig',
}
const OVERTIME_MODES = Object.freeze(['auszahlung', 'freizeit'])
const DEDUCTIONS_CENTS = 0
const OTHER_DEDUCTIONS_ASSUMPTION = 'Sonstige Abzüge nicht berücksichtigt.'
const OPEN_TARGET_ASSUMPTION =
  'Soll offen – Aufteilung Grundlohn/Überstunden offen.'

function sumKnown(...amounts) {
  return amounts.some((amount) => amount == null)
    ? null
    : amounts.reduce((sum, amount) => sum + amount, 0)
}

/**
 * Das Arbeitssoll aus plannedHours ist bereits um Urlaub/Abwesenheit
 * gekürzt. Diese Minuten werden getrennt bezahlt, ebenso das Tagessoll
 * eines Feiertags auf einem sonst offenen Wochentag. Bei einer Schicht
 * am Abwesenheitstag entfällt die Gutschrift in beiden Rechnungen: Das
 * Soll bleibt für den Tag stehen und allein die Schicht geht in den Plan.
 * Die frühesten Schichtminuten füllen das Soll; der Rest ist Mehrarbeit.
 * Normale und bezahlte Abwesenheitsminuten gelten zum jeweiligen Tagessatz,
 * Mehrarbeit zum Satz am letzten Beschäftigungstag des Monats.
 */
function payrollHours({
  employee,
  shifts,
  absences,
  closedWeekdays,
  period,
  actual,
  modelWork,
}) {
  const { shiftDays, paidAbsenceDays, ...planHours } =
    actual ??
    plannedHours({
      ...period,
      employee,
      shifts,
      absences,
      closedWeekdays,
      payrollDays: true,
      modelWork,
    })
  const hours = actual?.hours ?? planHours
  if (modelWork) {
    return {
      hours,
      shiftDays,
      normalDays: shiftDays,
      paidAbsenceDays,
      overtimeDays: [],
    }
  }
  let remaining = hours.targetMinutes ?? hours.plannedMinutes
  const normalDays = []
  const overtimeDays = []
  for (const day of shiftDays.sort((a, b) => a.date.localeCompare(b.date))) {
    const minutes = Math.min(remaining, day.minutes)
    if (minutes > 0) normalDays.push({ date: day.date, minutes })
    if (day.minutes > minutes) {
      overtimeDays.push({ date: day.date, minutes: day.minutes - minutes })
    }
    remaining -= minutes
  }
  return { hours, shiftDays, normalDays, paidAbsenceDays, overtimeDays }
}

function normalPay(days, employee, wages) {
  const minutes = sumKnown(...days.map((day) => day.minutes))
  if (!minutes) return minutes
  return wageCost(minutes, null, {
    employee,
    shiftDays: days.filter((day) => day.minutes > 0),
    to: days.at(-1).date,
    wages,
  }).amountCents
}

function minutesByRate(days, employee, wages) {
  const groups = new Map()
  for (const { date, minutes } of days) {
    const hourlyRateCents = hourlyRateAt(employee, date, wages)
    const previous = groups.get(hourlyRateCents)
    groups.set(
      hourlyRateCents,
      sumKnown(previous === undefined ? 0 : previous, minutes)
    )
  }
  return [...groups].map(([hourlyRateCents, minutes]) => ({
    hourlyRateCents,
    minutes,
  }))
}

function contractPeriods(dates, employee) {
  const periods = []
  for (const date of dates) {
    const terms = termsAt(employee, date)
    const previous = periods.at(-1)
    if (previous?.validFrom === (terms?.validFrom ?? null)) {
      previous.to = date
    } else {
      periods.push({
        from: date,
        to: date,
        validFrom: terms?.validFrom ?? null,
        employmentType: terms?.employmentType ?? null,
        weeklyHours:
          terms?.weeklyHours == null ? null : Number(terms.weeklyHours),
      })
    }
  }
  return periods
}

function minijobPayrollCheck({
  employee,
  month,
  period,
  wages,
  payCents,
  baseDays,
  allowanceOpen,
  targetHoursMissing,
  undatedMinijob,
  undatedPay,
  overtimeDays,
  overtimeMode,
  overtimePayResult,
  surcharges,
  benefits,
}) {
  const isMinijob = ({ date }) =>
    termsAt(employee, date)?.employmentType === 'minijob'
  const allowance = allowanceOpen
    ? null
    : monthlyAllowanceCents(employee, month, wages, period.to, 'minijob')
  const minijobBaseDays = baseDays.filter(isMinijob)
  const minijobOvertimeMinutes = overtimeDays
    .filter(isMinijob)
    .reduce((sum, day) => sum + day.minutes, 0)
  const minijobOvertime =
    overtimeMode === 'freizeit' || !minijobOvertimeMinutes
      ? 0
      : minijobOvertimeMinutes === overtimePayResult.overtimeMinutes
      ? overtimePayResult.amountCents
      : overtimePay(
          { diffMinutes: minijobOvertimeMinutes },
          overtimePayResult.hourlyWageCents
        ).amountCents
  return minijobCheck(null, Number(month.from.slice(0, 4)), {
    employee,
    // Ende des Zeitraums bestimmt die Tage für die Grenzprüfung. Der
    // Nebenverdienst hat denselben Monatsstichtag wie die Steuermerkmale.
    month: period,
    taxProfileMonth: month,
    payrollCost: {
      amountCents:
        undatedMinijob ||
        undatedPay ||
        (targetHoursMissing && payCents === null)
          ? null
          : sumKnown(
              minijobBaseDays.length === baseDays.length
                ? payCents
                : normalPay(minijobBaseDays, employee, wages),
              allowance,
              minijobOvertime
            ),
      monthlyAllowanceCents: allowance,
      ...(targetHoursMissing && { status: 'no-target' }),
    },
    minijobSvLiableCents: surcharges.minijobSvLiableCents,
    benefits,
  })
}

/** Die Lohn-API weist nur den Gesamtverdienst aus. */
function publicMinijobCheck(cost) {
  if (!cost) return null
  const { otherMinijobCents, variants, ...result } = cost
  return {
    ...result,
    ...(otherMinijobCents === null
      ? { message: 'Weitere Beschäftigung nicht angegeben.' }
      : {}),
    ...(variants && {
      variants: Object.fromEntries(
        Object.entries(variants).map(([key, variant]) => {
          const outcome = { ...variant }
          delete outcome.otherMinijobCents
          return [key, outcome]
        })
      ),
    }),
  }
}

function payrollGross({
  commonGrossCents,
  meal,
  benefit,
  surcharges,
  employedDays,
}) {
  const grossCents = sumKnown(
    commonGrossCents,
    surcharges.contractualCents,
    meal.grossCents,
    benefit.grossCents
  )
  const hasEmployment = employedDays > 0
  const taxGrossCents = hasEmployment
    ? sumKnown(
        commonGrossCents,
        surcharges.taxableCents,
        meal.taxableCents,
        benefit.taxableCents
      )
    : 0
  const svGrossCents = hasEmployment
    ? sumKnown(
        commonGrossCents,
        surcharges.svLiableCents,
        meal.svLiableCents,
        benefit.svLiableCents
      )
    : 0
  return { grossCents, taxGrossCents, svGrossCents }
}

function wageTaxDescription(year, wageTaxes, taxCents, missingProfile) {
  if (!wageTaxes) return null
  if (taxCents !== null) {
    return wageTaxes.kind === 'pap'
      ? `Lohnsteuer nach PAP ${year}`
      : 'Pauschalbesteuerung im Minijob'
  }
  if (wageTaxes.status === 'no-config') return wageTaxes.message
  if (missingProfile)
    return 'Lohnsteuer offen – die Steuer- und SV-Merkmale fehlen.'
  if (wageTaxes.status === 'open' || wageTaxes.status === 'unsupported')
    return `Lohnsteuer offen. ${wageTaxes.message}`
  return wageTaxes.message ?? 'Lohnsteuer offen.'
}

function deductionsAndCosts({
  commonGrossCents,
  grossMinimumCents = null,
  components = {},
  meal,
  benefit,
  surcharges,
  taxInput,
  employedDays,
  openExit = false,
  detail = false,
}) {
  const hasEmployment = employedDays > 0
  const { grossCents, taxGrossCents, svGrossCents } = payrollGross({
    commonGrossCents,
    meal,
    benefit,
    surcharges,
    employedDays,
  })
  const { profile, year, params, employment } = taxInput
  // employerCost liefert die SV-Aufteilung aus demselben Aufruf von socialInsurance.
  const cost =
    hasEmployment && !openExit && grossCents !== null && svGrossCents !== null
      ? employerCost({ ...taxInput, grossCents, svGrossCents })
      : null
  const wageTaxes = hasEmployment
    ? wageTax({
        ...taxInput,
        monthlyTaxGrossCents: openExit ? null : taxGrossCents,
      })
    : null
  const taxEstimate = profile ? wageTaxes : null
  const tax = {
    status: !hasEmployment
      ? 'no-employment'
      : !profile && wageTaxes.status === 'ok'
      ? 'no-tax-profile'
      : wageTaxes.status,
    lohnsteuer: hasEmployment ? taxEstimate?.lohnsteuerCents ?? null : 0,
    soli: hasEmployment ? taxEstimate?.soliCents ?? null : 0,
    kirchensteuer: hasEmployment ? taxEstimate?.kirchensteuerCents ?? null : 0,
  }
  const noShares = { kv: 0, rv: 0, av: 0, pv: 0, total: 0 }
  const sv = {
    status: hasEmployment ? cost?.sv.status ?? 'open' : 'no-employment',
    an: hasEmployment ? cost?.sv.an ?? null : noShares,
    ag: hasEmployment ? cost?.sv.ag ?? null : noShares,
    levies: hasEmployment
      ? cost?.levies ?? null
      : { baseCents: 0, u1: 0, u2: 0, insolvency: 0 },
    flatTaxCents: hasEmployment ? cost?.flatTaxCents ?? null : 0,
  }
  const taxAndInsurance = sumKnown(
    tax.lohnsteuer,
    tax.soli,
    tax.kirchensteuer,
    sv.an?.total
  )
  const netCents =
    grossCents === null || taxAndInsurance === null
      ? null
      : grossCents - taxAndInsurance

  const wageMissing =
    components.wageMissing || surcharges.contractStatus === 'no-wage'
  const exitMissing =
    openExit ||
    meal.status === 'no-exit' ||
    benefit.status === 'no-exit' ||
    components.allowance === null
  const sources = [wageTaxes, cost, meal, benefit]
  const noConfig = sources.find((source) => source?.status === 'no-config')
  const unsupported = sources.find((source) => source?.status === 'unsupported')
  const missingProfile = hasEmployment && !profile
  const benefitContractMissing =
    meal.status === 'no-contract' || benefit.status === 'no-contract'
  const [status, message] = [
    !hasEmployment && [
      'no-employment',
      'In diesem Zeitraum liegt keine Beschäftigung vor.',
    ],
    noConfig && [
      'no-config',
      noConfig.message ??
        noConfig.warnings?.[0]?.message ??
        `Lohnparameter für ${year} nicht hinterlegt.`,
    ],
    wageMissing && ['no-wage', 'Stundenlohn offen.'],
    exitMissing && [
      'no-exit',
      'Für die Lohnschätzung fehlt das Austrittsdatum.',
    ],
    (unsupported || employment === 'kurzfristig') && [
      'unsupported',
      unsupported?.message ??
        'Die Beschäftigung kann noch nicht vollständig geschätzt werden.',
    ],
    (missingProfile || tax.status === 'no-tax-profile') && [
      'no-tax-profile',
      'Netto offen – Steuer- und SV-Merkmale fehlen.',
    ],
    cost?.sv.status === 'ok' && cost.sv.message && ['open', cost.sv.message],
    components.targetHoursMissing && ['open', 'Sollstunden offen.'],
    benefit.status === 'open' &&
      benefit.taxableCents === null && [
        'open',
        'Steuerfreiheit des Sachbezugs offen.',
      ],
    netCents === null && [
      'open',
      'Einzelne Beträge der Lohnschätzung sind offen.',
    ],
    ['ok'],
  ].find(Boolean)

  // Auch bei offenen AG-Anteilen ist das bekannte Brutto eine Untergrenze.
  const employerTotalCents =
    cost?.totalCents ??
    grossMinimumCents ??
    (benefit.status === 'open' && svGrossCents === null ? null : grossCents)
  const employerContributionsCents =
    cost?.totalCents != null
      ? cost.totalCents - grossCents
      : hasEmployment
      ? null
      : 0
  return {
    estimated: true,
    status,
    ...(message ? { message } : {}),
    grossCents,
    grossMinimumCents,
    taxGrossCents,
    svGrossCents,
    tax,
    sv,
    netCents,
    ...payoutFromNet({
      netCents,
      mealCents: meal.payoutDeductionCents,
      benefitCents: benefit.payoutDeductionCents,
      deductionsCents: DEDUCTIONS_CENTS,
    }),
    deductionsCents: DEDUCTIONS_CENTS,
    ...(detail && {
      svMonthlyEquivalentCents:
        hasEmployment && !openExit && svGrossCents !== null
          ? svMonthlyEquivalentCents(svGrossCents, taxInput.svDays)
          : null,
      parameters: {
        year,
        stand: params ? PARAMETER_STAND : null,
        wageTax: wageTaxDescription(
          year,
          wageTaxes,
          tax.lohnsteuer,
          missingProfile
        ),
      },
      payoutDeductions: {
        meal: meal.payoutDeductionCents,
        benefit: benefit.payoutDeductionCents,
        otherOmission: OTHER_DEDUCTIONS_ASSUMPTION,
      },
    }),
    employerContributionsCents,
    employerTotalCents,
    minimum: Boolean(
      cost?.minimum ||
        (hasEmployment && !cost?.sv.ag && employerTotalCents !== null)
    ),
    assumptions: [
      ...new Set([
        ...(cost?.assumptions ?? []),
        ...(taxEstimate?.assumptions ?? []),
      ]),
    ],
    notes: cost?.notes ?? [],
    missing: [
      ...new Set([
        ...(cost?.missing ?? []),
        ...(profile ? cost?.sv.missing ?? [] : []),
        ...(wageTaxes?.status === 'no-config' || profile
          ? wageTaxes?.missing ?? []
          : []),
        ...(missingProfile ? ['tax-profile'] : []),
        ...(!params && hasEmployment ? ['parameter'] : []),
        ...(wageMissing ? ['hourly-wage'] : []),
        ...(components.targetHoursMissing ? ['target-hours'] : []),
        ...(exitMissing ? ['exit-date'] : []),
        ...(surcharges.contractStatus === 'no-profile'
          ? ['surcharge-profile']
          : []),
        ...(benefitContractMissing ? ['benefit-contract'] : []),
        ...(meal.grossCents === null && meal.status !== 'no-contract'
          ? ['meal-benefit']
          : []),
        ...(benefit.taxableCents === null && benefit.status !== 'no-contract'
          ? ['benefit']
          : []),
      ]),
    ],
  }
}

function payrollPeriod(
  input,
  to,
  { minijobOnly = false, detail = false } = {}
) {
  const {
    month,
    employee,
    shifts,
    absences,
    closedWeekdays,
    getDayInfo,
    wages,
    surchargeProfiles,
    overtimeMode,
    params,
    year,
    actual,
    contractualTarget,
    planMinutes,
    modelWork,
    benefitConversion,
  } = input
  const period = { from: month.from, to }
  const dates = listDates(period.from, period.to).filter((date) =>
    withinEmployment(date, employee.entryDate, employee.exitDate)
  )
  const last =
    employee.exitDate && employee.exitDate < month.to
      ? employee.exitDate
      : month.to
  const lastContract =
    last >= month.from &&
    withinEmployment(last, employee.entryDate, employee.exitDate)
      ? termsAt(employee, last)
      : null
  const employment = EMPLOYMENT[lastContract?.employmentType] ?? null
  const profile = lastContract ? taxProfileAt(employee.taxProfiles, last) : null
  const openExit = dates.length > 0 && employmentExitOpen(month.from, employee)
  const actualHours =
    actual &&
    actualPayrollHours({
      employee,
      dates,
      period,
      wages,
      actual,
      contractualTarget,
    })
  const { hours, shiftDays, normalDays, paidAbsenceDays, overtimeDays } =
    payrollHours({
      employee,
      shifts,
      absences,
      closedWeekdays,
      period,
      actual: actualHours,
      modelWork,
    })
  const overtimePayResult = overtimePay(
    hours,
    hourlyRateAt(employee, last, wages),
    employee,
    { ...month, to: last },
    wages
  )
  const { amountCents, wageChangedInMonth } = overtimePayResult
  const allAushilfe =
    employment === 'kurzfristig' &&
    dates.every(
      (date) => termsAt(employee, date)?.employmentType === 'aushilfe'
    )
  const noWeeklyHours = dates.some(
    (date) => termsAt(employee, date)?.weeklyHours == null
  )
  const noTargetAushilfe =
    allAushilfe && (hours.targetMinutes === null || noWeeklyHours)
  const targetMissing =
    !openExit && !allAushilfe && (hours.targetMinutes === null || noWeeklyHours)
  const targetOpen = openExit || targetMissing
  const overtimeMinutes = targetOpen
    ? null
    : noTargetAushilfe
    ? 0
    : overtimePayResult.overtimeMinutes ?? 0
  const overtime = targetOpen
    ? null
    : overtimeMode === 'freizeit' || noTargetAushilfe
    ? 0
    : amountCents
  const paidDays = openExit ? [] : paidAbsenceDays
  const targetHoursMissing =
    targetMissing || paidDays.some((day) => day.minutes === null)
  const normalWorkDays = noTargetAushilfe ? shiftDays : normalDays
  const baseDays = [...(targetOpen ? shiftDays : normalWorkDays), ...paidDays]
  const canPayWithoutTarget =
    !modelWork && overtimeMode === 'auszahlung' && !wageChangedInMonth
  const missingDailyWage =
    baseDays.some(
      ({ date, minutes }) =>
        minutes > 0 && hourlyRateAt(employee, date, wages) === null
    ) ||
    (!openExit &&
      dates.length > 0 &&
      dates.every((date) => hourlyRateAt(employee, date, wages) === null))
  const payCents =
    actualHours?.undatedPay ||
    missingDailyWage ||
    (targetOpen && !canPayWithoutTarget)
      ? null
      : normalPay(baseDays, employee, wages)
  const base = targetOpen ? null : payCents
  const contractAllowance = monthlyAllowanceCents(employee, month, wages, to)
  const allowance =
    openExit && contractAllowance !== 0 ? null : contractAllowance
  const scalingPlanMinutes = modelWork
    ? plannedHours({ ...period, employee, shifts, closedWeekdays })
        .plannedMinutes
    : null
  const surcharges = actualHours
    ? actualMonthSurcharges({
        employee,
        minutes: actual,
        dates,
        profiles: surchargeProfiles,
        wages,
        params,
        detail,
      })
    : monthWindowMinutes({
        employee,
        shifts:
          modelWork && (scalingPlanMinutes === 0 || hours.plannedMinutes === 0)
            ? []
            : shifts,
        month: period,
        profiles: surchargeProfiles,
        wages,
        getDayInfo,
        params,
        payroll: true,
        detail,
        ...(scalingPlanMinutes > 0 && {
          scale: {
            numerator: BigInt(hours.plannedMinutes),
            denominator: BigInt(scalingPlanMinutes),
          },
        }),
      })
  const benefits = monthBenefits(
    month,
    employee,
    wages,
    dates.length ? employee.benefitOverride : undefined,
    {
      countedTo: to,
      params,
      payroll: true,
      benefitConversion,
    }
  )
  const { meal } = benefits
  const benefit = dates.length
    ? benefits.benefit
    : benefitCheck(month, [], params)
  const minijob = minijobPayrollCheck({
    employee,
    month,
    period,
    wages,
    payCents,
    baseDays,
    allowanceOpen: openExit,
    targetHoursMissing,
    undatedMinijob: actualHours?.undatedMinijob,
    undatedPay: actualHours?.undatedPay,
    overtimeDays: targetOpen ? [] : overtimeDays,
    overtimeMode,
    overtimePayResult,
    surcharges,
    benefits: { meal, benefit },
  })
  if (minijobOnly) return minijob
  const commonGrossCents = openExit
    ? null
    : sumKnown(allowance, targetMissing ? payCents : sumKnown(base, overtime))
  // Ohne Austrittsdatum zählen für die Untergrenze nur belegte Schichten
  // und erfasste Monatsabweichungen. Der Audit-Tag belegt keinen Anspruch.
  const grossMinimumCents = openExit
    ? [
        payCents,
        // Bei offener Monatszulage kann auch die Zuschlagsbasis offen sein.
        allowance === 0 ? surcharges.contractualCents : null,
        employee.benefitOverride?.mealCents != null ? meal.grossCents : null,
        employee.benefitOverride?.benefitCents != null
          ? benefit.grossCents
          : null,
      ].reduce((sum, amount) => sum + (amount ?? 0), 0) || null
    : null
  const benefitsTotal = sumKnown(meal.grossCents, benefit.grossCents)
  const knownBenefits = [
    meal.grossCents ?? meal.minimumCents,
    benefit.grossCents,
  ].filter((amount) => amount != null)
  const components = {
    base,
    allowance,
    overtime,
    // Den gerundeten Gesamtzuschlag erhalten. Eine mögliche Centdifferenz
    // aus separat gerundeten Zuschlagsteilen fällt auf die steuerfreie Zeile.
    surchargeTaxFree:
      surcharges.taxableCents === null
        ? null
        : surcharges.contractualCents - surcharges.taxableCents,
    surchargeTaxable: surcharges.taxableCents,
    mealBenefit: meal.grossCents,
    benefit: benefit.grossCents,
    benefitsTotal,
    benefitsMinimum:
      benefitsTotal === null && knownBenefits.length
        ? sumKnown(...knownBenefits)
        : null,
    ...(detail && {
      baseAndOvertimeCents:
        targetOpen && (!openExit || payCents > 0) ? payCents : null,
      surchargeUnsplitCents:
        surcharges.taxableCents === null ? surcharges.contractualCents : null,
    }),
  }
  const fullEmploymentMonth =
    dates.length === daysInclusive(month.from, month.to)
  const calculate = (variant = benefit, withDetail = false) =>
    deductionsAndCosts({
      commonGrossCents,
      grossMinimumCents,
      components: {
        ...components,
        wageMissing: missingDailyWage || (!targetOpen && overtime === null),
        targetHoursMissing,
      },
      meal,
      benefit: variant,
      surcharges,
      employedDays: dates.length,
      openExit,
      detail: withDetail,
      taxInput: {
        year,
        params,
        employment,
        profile,
        taxDays: fullEmploymentMonth ? undefined : dates.length,
        svDays: fullEmploymentMonth
          ? SV_DAYS_PER_MONTH
          : Math.min(dates.length, SV_DAYS_PER_MONTH),
      },
    })
  const result = calculate(benefit, detail)
  const rateDate = openExit ? null : dates.at(-1) ?? null
  const hourlyRateCents = rateDate
    ? hourlyRateAt(employee, rateDate, wages)
    : null
  const variants = benefit.variants && {
    ifFree: {
      ...calculate({ ...benefit, ...benefit.variants.ifFree }),
      assumption: 'Mit Steuerfreiheit des Sachbezugs.',
    },
    ifTaxable: {
      ...calculate({ ...benefit, ...benefit.variants.ifTaxable }),
      assumption: 'Ohne Steuerfreiheit des Sachbezugs.',
    },
  }
  return {
    ...result,
    employment,
    hourlyRateCents,
    hourlyRateDate: hourlyRateCents === null ? null : rateDate,
    hours: {
      ...hours,
      ...(actual && {
        plannedMinutes: planMinutes,
        workedMinutes: actual.worked,
      }),
      ...((targetOpen || noTargetAushilfe) && {
        status: 'no-target',
        targetMinutes: null,
        diffMinutes: null,
      }),
      ...(openExit && { targetDays: null, creditedDays: null }),
      normalWorkMinutes: targetOpen
        ? null
        : normalWorkDays.reduce((sum, day) => sum + day.minutes, 0),
      paidAbsenceMinutes:
        openExit || (actual && actual.balanceDelta === null)
          ? null
          : sumKnown(...paidDays.map(({ minutes }) => minutes)),
      overtimeMinutes,
    },
    overtimeMode,
    overtimeCreditMinutes: overtimeMode === 'freizeit' ? overtimeMinutes : 0,
    wageChangedInMonth: Boolean(wageChangedInMonth),
    components,
    surcharges,
    ...(variants && { variants }),
    assumptions: [
      ...result.assumptions,
      OTHER_DEDUCTIONS_ASSUMPTION,
      ...(targetMissing && payCents !== null ? [OPEN_TARGET_ASSUMPTION] : []),
      ...(employment && !lastContract.employmentConfirmed
        ? ['Beschäftigungsart nicht bestätigt.']
        : []),
      ...(paidDays.some((day) => day.minutes > 0)
        ? [
            actual
              ? 'Bezahlte Abwesenheitsminuten aus der Zeiterfassung. Der 13-Wochen-Durchschnitt für Urlaubsentgelt ist nicht berücksichtigt.'
              : 'Bezahlte Abwesenheit geschätzt aus dem Tagessoll. Der 13-Wochen-Durchschnitt für Urlaubsentgelt ist nicht berücksichtigt.',
          ]
        : []),
    ],
    notes: [
      ...result.notes,
      'BG-Beitrag nicht enthalten.',
      ...(actualHours?.undatedPay && actual.balanceDelta !== null
        ? [
            'Ist-Grundlohn offen – Monatsminuten lassen sich keinem eindeutigen Stundensatz zuordnen.',
          ]
        : []),
      ...(!fullEmploymentMonth && dates.length
        ? [
            'Lohnsteuer für den Teillohnzahlungszeitraum nach Kalendertagen geschätzt.',
          ]
        : []),
    ],
    checks: {
      minimumWage: minimumWageWarnings(employee, period, wages),
      minijob: publicMinijobCheck(minijob),
      benefitLimit: {
        status: benefit.status,
        limitCents: benefit.limitCents,
        warnings: benefit.warnings,
      },
      nightWithoutSurcharge: surcharges.nightWithoutSurcharge,
    },
    ...(detail && {
      contracts: contractPeriods(dates, employee),
      baseWork: {
        allPlanned: targetOpen,
        rates: minutesByRate(
          targetOpen ? shiftDays : normalWorkDays,
          employee,
          wages
        ),
      },
      minimumWageOpen: [
        ...new Set(
          dates
            .map(
              (date) =>
                minimumWageAt(termsAt(employee, date), date, wages).status
            )
            .filter((status) => status === 'no-wage' || status === 'no-config')
        ),
      ],
      paidAbsence: openExit ? null : minutesByRate(paidDays, employee, wages),
      overtimeRateCents:
        overtimeMode === 'auszahlung' && !targetOpen
          ? overtimePayResult.hourlyWageCents
          : null,
    }),
  }
}

function payrollMonthInput(input) {
  const { month, contracts, taxProfiles, days } = input
  const employee = { ...input.employee }
  employee.contracts = contracts ??
    employee.contracts ?? [
      { ...employee, validFrom: employee.entryDate ?? month.from },
    ]
  employee.taxProfiles = taxProfiles ?? employee.taxProfiles
  const year = Number(month.from.slice(0, 4))
  const dayMap = new Map((days ?? []).map((day) => [day.date, day]))
  // Inhaber (unbezahlt, TASK-091): nur der bezahlte Teil des Monats zählt.
  // Die Ist-Minuten der Zeiterfassung sind nicht nach Tagen getrennt - bei
  // einem Wechsel im Monat gilt deshalb der Plan.
  const paid = paidPeriodView({
    employee,
    shifts: input.shifts ?? [],
    period: month,
  })
  const unpaidPart = paid.status === 'partial' || paid.status === 'unpaid'
  return {
    ...input,
    ...(unpaidPart && {
      shifts: paid.shifts,
      ist: undefined,
      unpaid: paid.status === 'unpaid',
    }),
    employee:
      paid.status === 'unpaid'
        ? { ...paid.employee, benefitOverride: undefined }
        : paid.employee,
    year,
    params: input.params === undefined ? lohnParameter(year) : input.params,
    overtimeMode: input.overtimeMode ?? OVERTIME_MODES[0],
    getDayInfo: (date) =>
      dayMap.get(date) ?? dayInfo(date, input.closedWeekdays),
  }
}

/** Dieselbe Minijob-Prüfung wie in der Lohnschätzung für den gesamten Monat. */
function fullMonthMinijobCheck(input) {
  return payrollPeriod(payrollMonthInput(input), input.month.to, {
    minijobOnly: true,
  })
}

/** Monatsschätzung aus den Tagesständen, für den laufenden Monat zusätzlich bis heute. */
function monthPayroll(input, { detail = false } = {}) {
  const { month, today } = input
  const phase = monthPhase(month, today)
  const common = payrollMonthInput(input)
  const plan = payrollPeriod(common, month.to, { detail })
  // Ein Stundenmodell verwendet Soll und Schichtmuster. Ist-Minuten sind
  // für die übrigen Berechnungen die mögliche Quelle des Monatslohns.
  const ist = input.modelWork ? undefined : common.ist
  const { coverage } = input
  const fullyCovered =
    ist?.minutes && actualMonthCoverage(common.employee, month, coverage)
  const partialPeriod = Boolean(ist?.minutes && !fullyCovered)
  const monthBoundaryShift = Boolean(
    ist &&
      (input.actualMonthBoundary ||
        hasMonthBoundaryShift(common.shifts, common.employee.id, month))
  )
  // Die Monatsantwort der Zeiterfassung zählt im laufenden Monat bis gestern.
  const controlPeriod =
    phase === 'current' ? { ...month, to: addDays(today, -1) } : month
  const contractualTarget = fullyCovered
    ? actualContractualTarget({ ...common, period: controlPeriod })
    : null
  const actual =
    ist?.status === 'abgeschlossen' && fullyCovered && !monthBoundaryShift
      ? payrollPeriod(
          {
            ...common,
            actual: ist.minutes,
            contractualTarget,
            planMinutes: plan.hours.plannedMinutes,
          },
          month.to,
          { detail }
        )
      : null
  const full = actual ?? plan
  return {
    estimated: true,
    ...(common.unpaid && { unpaid: true }),
    phase,
    asOf: phase === 'current' ? today : null,
    full: fullyCovered
      ? {
          ...full,
          zeiterfassungControl: targetComparison(
            contractualTarget,
            ist.minutes,
            !monthBoundaryShift
          ),
        }
      : full,
    toDate: phase === 'current' ? payrollPeriod(common, today) : null,
    ...(ist && {
      source: actual ? 'ist' : 'plan',
      ist: {
        ...ist,
        status:
          partialPeriod && ist.status === 'abgeschlossen'
            ? 'vorläufig'
            : ist.status,
        partialPeriod,
      },
      comparison: payrollComparison(plan, ist, actual, monthBoundaryShift),
    }),
  }
}

function total(rows, value, isMinimum = () => false) {
  let sum = 0
  let openCount = 0
  let knownCount = 0
  for (const row of rows) {
    const amount = value(row)
    if (amount == null || isMinimum(row)) openCount++
    if (amount == null) continue
    knownCount++
    sum += amount
  }
  return {
    value: knownCount || !rows.length ? sum : null,
    minimum: openCount > 0,
    openCount,
  }
}

function periodTotals(rows) {
  const fields = (keys, read) =>
    Object.fromEntries(
      keys.map((key) => [key, total(rows, (row) => read(row)?.[key])])
    )
  const shares = ['kv', 'rv', 'av', 'pv', 'total']
  return {
    ...fields(
      [
        'taxGrossCents',
        'svGrossCents',
        'netCents',
        'payoutCents',
        'deductionsCents',
        'overtimeCreditMinutes',
      ],
      (row) => row
    ),
    grossCents: total(
      rows,
      (row) => row.grossCents ?? row.grossMinimumCents,
      (row) => row.grossCents === null
    ),
    employerTotalCents: total(
      rows,
      (row) => row.employerTotalCents,
      (row) => row.minimum
    ),
    employerContributionsCents: total(
      rows,
      (row) => row.employerContributionsCents,
      (row) => row.minimum
    ),
    hours: fields(
      [
        'plannedMinutes',
        'targetMinutes',
        'diffMinutes',
        'normalWorkMinutes',
        'paidAbsenceMinutes',
        'overtimeMinutes',
      ],
      (row) => row.hours
    ),
    components: {
      ...fields(
        [
          'base',
          'allowance',
          'overtime',
          'surchargeTaxFree',
          'surchargeTaxable',
          'mealBenefit',
          'benefit',
        ],
        (row) => row.components
      ),
      benefitsTotal: total(
        rows,
        ({ components }) =>
          components.benefitsTotal ?? components.benefitsMinimum,
        ({ components }) => components.benefitsTotal === null
      ),
    },
    surcharges: fields(
      [
        'contractualCents',
        'taxFreeCents',
        'svFreeCents',
        'taxableCents',
        'svLiableCents',
      ],
      (row) => row.surcharges
    ),
    tax: fields(['lohnsteuer', 'soli', 'kirchensteuer'], (row) => row.tax),
    sv: {
      an: fields(shares, (row) => row.sv.an),
      ag: fields(shares, (row) => row.sv.ag),
      levies: fields(
        ['baseCents', 'u1', 'u2', 'insolvency'],
        (row) => row.sv.levies
      ),
      flatTaxCents: total(rows, (row) => row.sv.flatTaxCents),
    },
  }
}

function monthPayrollOverview(rows, phase) {
  const toDate = rows.flatMap((row) => (row.toDate ? [row.toDate] : []))
  return {
    full: periodTotals(rows.map((row) => row.full)),
    toDate: toDate.length || phase === 'current' ? periodTotals(toDate) : null,
  }
}

module.exports = {
  OVERTIME_MODES,
  fullMonthMinijobCheck,
  deductionsAndCosts,
  payrollGross,
  monthPayroll,
  monthPayrollOverview,
}
