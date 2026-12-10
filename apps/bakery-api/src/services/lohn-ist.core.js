'use strict'

const { coverageStatus } = require('./zeiterfassung.core')
const { isValidDate } = require('./dienstplan-datum.core')
const {
  minutesToTime,
  plannedHours,
  shiftWorkIntervals,
} = require('./vacation.core')
const { RATE_UNITS_PER_PERCENT } = require('./lohn-parameter.core')
const {
  hourlyRateAt,
  NIGHT_WORK_MESSAGE,
  SURCHARGE_BUCKETS,
  SURCHARGE_KINDS,
  surchargeAmounts,
  surchargeBaseAt,
  surchargeRulesAt,
  termsAt,
} = require('./lohn.core')

function actualContractualTarget({ employee, period, closedWeekdays }) {
  // Das Soll der Zeiterfassung enthält bezahlte Feiertage. Die Monatsrundung
  // folgt erst, wenn deren Minuten zum ungerundeten Vertrags-Soll addiert sind.
  return plannedHours({
    ...period,
    employee,
    shifts: [],
    absences: [],
    closedWeekdays,
    targetWithPaidAbsences: true,
  }).targetMinutesWithPaidAbsences
}

function actualMonthCoverage(employee, period, coverage) {
  const { entryDate, exitDate } = employee
  const from =
    isValidDate(entryDate) && entryDate > period.from ? entryDate : period.from
  const to =
    isValidDate(exitDate) && exitDate < period.to ? exitDate : period.to
  return from <= to && coverageStatus({ coverage, from, to }) === 'ok'
}

function hasMonthBoundaryShift(shifts, employeeId, { from, to }) {
  return (shifts ?? []).some(
    (shift) =>
      shift.employeeId === employeeId &&
      shiftWorkIntervals(shift).some(
        ({ date }) =>
          (shift.date < from && date >= from && date <= to) ||
          (shift.date >= from && shift.date <= to && date > to)
      )
  )
}

function absenceCredits(actual) {
  return Object.values(actual.absence).reduce(
    (sum, minutes) => sum + minutes,
    0
  )
}

function actualPayrollHours({
  employee,
  dates,
  period,
  wages,
  actual,
  contractualTarget,
}) {
  const { worked, balanceDelta } = actual
  const paid = absenceCredits(actual)
  const targetMinutes =
    contractualTarget === null || balanceDelta === null
      ? null
      : Math.max(0, contractualTarget - paid)
  const date = dates.at(-1)
  const rates = new Set(dates.map((day) => hourlyRateAt(employee, day, wages)))
  const minijob = new Set(
    dates.map((day) => termsAt(employee, day)?.employmentType === 'minijob')
  )
  return {
    hours: {
      ...period,
      employeeId: employee.id,
      weeklyHours: Number.isFinite(employee.weeklyHours)
        ? employee.weeklyHours
        : null,
      plannedMinutes: worked,
      shiftCount: null,
      targetMinutes,
      diffMinutes: targetMinutes === null ? null : worked - targetMinutes,
      status: targetMinutes === null ? 'no-target' : 'ok',
      creditedDays: null,
      targetDays: null,
    },
    shiftDays: worked && date ? [{ date, minutes: worked }] : [],
    paidAbsenceDays: paid && date ? [{ date, minutes: paid }] : [],
    // Die Monatsantwort enthält keine Zuordnung von Arbeits- und
    // Abwesenheitsminuten zu einzelnen Tagen oder Beschäftigungsarten.
    undatedPay:
      balanceDelta === null ||
      ((worked > 0 || paid > 0) && (rates.size !== 1 || rates.has(null))),
    undatedMinijob: minijob.size > 1 && (worked > 0 || paid > 0),
  }
}

/** Fenster laut Vertrag §4, mit denen ein Zuschlagsprofil übereinstimmen muss. */
const CONTRACT_WINDOWS = {
  nacht: [20 * 60, 6 * 60, false],
  nacht_0_4: [0, 4 * 60, true],
  sonntag: [0, 0, false],
  feiertag: [0, 0, false],
  feiertag_hoch: [0, 0, false],
}

function sameSurchargeBase(left, right) {
  if (left.numerator === null || right.numerator === null) {
    return left.numerator === right.numerator
  }
  return (
    left.numerator * right.denominator === right.numerator * left.denominator
  )
}

/**
 * Vertraglich passende Regeln je geliefertem Bucket. Ein Monatsbucket lässt
 * sich nicht auf ein kleineres Fenster oder mehrere Tagesstände aufteilen.
 */
function actualSurchargeParts({ buckets, employee, dates, profiles, wages }) {
  const unknown = new Set()
  const parts = []
  let missingProfile = false
  const states = dates.map((date) => {
    const id = termsAt(employee, date)?.surchargeProfileId
    const profile = profiles.find((row) => row.id === id)
    missingProfile ||= id != null && !profile
    return {
      rules: surchargeRulesAt(profile?.rules ?? [], date),
      base: surchargeBaseAt(employee, date, wages),
    }
  })
  for (const kind of SURCHARGE_KINDS) {
    const bucket = SURCHARGE_BUCKETS[kind]
    const minutes = buckets[bucket]
    const night = kind === 'nacht' || kind === 'nacht_0_4'
    const applied = states.map(({ rules, base }) => {
      const ruleKind =
        kind === 'nacht_0_4' && !rules.nacht_0_4?.rate ? 'nacht' : kind
      return { ruleKind, rule: rules[ruleKind], base }
    })
    const active = applied.filter(({ rule }) => rule?.rate > 0)
    if (!active.length) continue

    const matches = active.every(({ ruleKind, rule }) => {
      const [from, to, previous] = CONTRACT_WINDOWS[ruleKind]
      return (
        (from === to
          ? rule.from === rule.to
          : rule.from === from && rule.to === to) &&
        Boolean(rule.requiresStartBeforeMidnight) === previous
      )
    })
    const {
      ruleKind,
      rule: { rate },
      base,
    } = active[0]
    const uniform =
      active.length === applied.length &&
      active.every(
        (state) =>
          state.ruleKind === ruleKind &&
          state.rule.rate === rate &&
          sameSurchargeBase(state.base, base)
      )
    if (!matches || minutes == null || (minutes > 0 && !uniform)) {
      for (const state of active) unknown.add(state.ruleKind)
      continue
    }
    if (!minutes) continue
    parts.push({
      base,
      segment: {
        minutes,
        night: night ? rate : 0,
        nightKind: night ? ruleKind : undefined,
        taxNight: night ? bucket : undefined,
        day: night ? 0 : rate,
        calendarKind: kind,
        taxDay: night ? undefined : bucket,
      },
    })
  }
  return { parts, unknown, missingProfile }
}

function actualMonthSurcharges({
  minutes,
  employee,
  dates,
  profiles = [],
  wages,
  params,
  detail = false,
}) {
  const { buckets, worked } = minutes
  const { parts, unknown, missingProfile } = actualSurchargeParts({
    buckets,
    employee,
    dates,
    profiles,
    wages,
  })
  const result = surchargeAmounts(parts, params?.zuschlaege3b, missingProfile)
  for (const kind of unknown) result.ruleMinutes[kind] = null
  const open = unknown.size > 0 || (!dates.length && worked > 0)
  const minijobDays = dates.filter(
    (date) => termsAt(employee, date)?.employmentType === 'minijob'
  )
  const nightMinutes = buckets.arbzg_night ?? null
  return {
    ...result,
    ...(open && {
      contractStatus: 'open',
      taxStatus: 'open',
      contractualCents: null,
      taxFreeCents: null,
      svFreeCents: null,
      taxableCents: null,
      svLiableCents: null,
    }),
    projected: false,
    minutes: buckets,
    // Detail (TASK-067): Minuten je Vertragsfenster wie im Plan-Pfad.
    ...(detail && {
      paidWindows: parts.map(({ base, segment }) => {
        const kind = segment.nightKind ?? segment.calendarKind
        const [from, to] = CONTRACT_WINDOWS[kind]
        return {
          kind,
          fromTime: from === to ? null : minutesToTime(from),
          toTime: from === to ? null : minutesToTime(to),
          percent: (segment.night || segment.day) / RATE_UNITS_PER_PERCENT,
          hourlyBaseCents:
            base.numerator === null
              ? null
              : Number(base.numerator) / Number(base.denominator),
          minutes: segment.minutes,
        }
      }),
    }),
    minijobSvLiableCents: !minijobDays.length
      ? 0
      : open
      ? null
      : result.svLiableCents === 0 || minijobDays.length === dates.length
      ? result.svLiableCents
      : null,
    warnings: open
      ? [
          {
            code: 'ist_surcharge_open',
            message:
              'Ist-Zuschlag offen – Monatsminuten fehlen für ein Fenster oder lassen sich keinem eindeutigen Satz zuordnen.',
          },
        ]
      : [],
    nightWithoutSurcharge:
      nightMinutes > 0 &&
      !open &&
      !parts.some(({ segment }) => segment.night > 0)
        ? [
            {
              code: 'night_work_without_profile',
              minutes: nightMinutes,
              message: NIGHT_WORK_MESSAGE,
            },
          ]
        : [],
  }
}

function sumBuckets(buckets, ...keys) {
  const values = keys.map((key) => buckets?.[SURCHARGE_BUCKETS[key]])
  return values.some((value) => value == null)
    ? null
    : values.reduce((sum, value) => sum + value, 0)
}

function payrollComparison(plan, ist, actual, monthBoundaryShift) {
  const periodValues = (minutes, buckets, grossCents) => ({
    workedMinutes: minutes,
    nightMinutes: sumBuckets(buckets, 'nacht', 'nacht_0_4'),
    sundayMinutes: sumBuckets(buckets, 'sonntag'),
    holidayMinutes: sumBuckets(buckets, 'feiertag', 'feiertag_hoch'),
    grossCents,
  })
  const worked = ist?.minutes?.worked ?? null
  return {
    plan: periodValues(
      plan.hours.plannedMinutes,
      plan.surcharges.minutes,
      plan.grossCents
    ),
    ist: periodValues(
      worked,
      ist?.minutes?.buckets,
      actual?.grossCents ?? null
    ),
    monthBoundaryShift,
    deltaGrossCents:
      actual?.grossCents != null && plan.grossCents != null
        ? actual.grossCents - plan.grossCents
        : null,
  }
}

function targetComparison(contractualTarget, actual, compareBalance) {
  const { soll, worked, balanceDelta } = actual
  const actualBalance =
    !compareBalance ||
    contractualTarget === null ||
    worked === null ||
    balanceDelta === null
      ? null
      : worked + absenceCredits(actual) - contractualTarget
  const differs = (a, b) => a != null && b != null && Math.abs(a - b) >= 0.5
  return {
    target: differs(contractualTarget, soll)
      ? { verwaltung: contractualTarget, zeiterfassung: soll }
      : null,
    balance: differs(actualBalance, balanceDelta)
      ? { verwaltung: actualBalance, zeiterfassung: balanceDelta }
      : null,
  }
}

module.exports = {
  actualContractualTarget,
  actualMonthCoverage,
  actualPayrollHours,
  hasMonthBoundaryShift,
  actualMonthSurcharges,
  payrollComparison,
  targetComparison,
}
