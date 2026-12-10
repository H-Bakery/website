'use strict'

const {
  benefitCheck,
  roundRatio,
  shiftSegments,
  surchargeSplit,
} = require('./lohn.core')
const { deductionsAndCosts, payrollGross } = require('./lohn-monat.core')
const { lohnParameter, SV_DAYS_PER_MONTH } = require('./lohn-parameter.core')

const MAX_CALCULATOR_CENTS = 10_000_000
const EMPLOYMENTS = Object.freeze([
  'minijob',
  'midijob',
  'versicherungspflichtig',
])

// Ein Rechenmonat ohne Teillohnzeitraum. 13 Wochen gehören zu drei Monaten.
const FULL_MONTH = { employedDays: SV_DAYS_PER_MONTH }
const NO_EXTRAS = { contractualCents: 0, taxableCents: 0, svLiableCents: 0 }
// Eingaben in Hundertstel Stunden als Bruch mit dem Monatsfaktor 13/3.
const MONTHLY_HOURS_DENOMINATOR = 300n
const monthlyHoursNumerator = (weeklyHours) =>
  BigInt(Math.round(weeklyHours * 100)) * 13n

function prepare({
  year,
  month = `${year}-01-01`,
  profile = null,
  weeklyHours,
  benefitCents = 0,
  surcharges,
}) {
  const params = lohnParameter(year)
  const monthHours = weeklyHours ? monthlyHoursNumerator(weeklyHours) : null
  const period = { from: month }
  const meal = benefitCheck(period, [], params)
  const benefit = benefitCheck(
    period,
    benefitCents ? [{ amountCents: benefitCents, confirmed: true }] : [],
    params
  )
  const segments =
    surcharges?.weeklyHours > 0 &&
    shiftSegments(
      {
        date: `${year}-01-02`,
        startTime: surcharges.startTime,
        endTime: surcharges.endTime,
        breakMinutes: 0,
      },
      (date) => ({ date, weekday: 2, holidayName: null })
    ).map((segment) => ({ ...segment, date: month }))
  // Das eingegebene Zeitfenster bestimmt die Verteilung der typischen
  // Wochenstunden auf die Zuschlagsarten. Erst die Monatsbeträge runden.
  const scale = segments && {
    numerator: monthlyHoursNumerator(surcharges.weeklyHours) * 60n,
    denominator:
      MONTHLY_HOURS_DENOMINATOR *
      BigInt(segments.reduce((sum, segment) => sum + segment.minutes, 0)),
  }
  const amountsAt = (baseGrossCents) => ({
    ...FULL_MONTH,
    commonGrossCents: baseGrossCents,
    meal,
    benefit,
    surcharges: segments
      ? surchargeSplit(
          segments,
          surcharges.rules,
          {
            numerator: BigInt(baseGrossCents) * MONTHLY_HOURS_DENOMINATOR,
            denominator: monthHours,
          },
          params,
          scale
        )
      : NO_EXTRAS,
  })
  const taxInput = (employment) => ({
    year,
    params,
    employment,
    profile:
      profile &&
      (employment === 'minijob'
        ? { ...profile, minijobFlatTax: true }
        : profile),
  })
  const netFromGross = (employment, baseGrossCents) =>
    deductionsAndCosts({
      ...amountsAt(baseGrossCents),
      taxInput: taxInput(employment),
    })
  const assumptions = [
    ...(benefit.status === 'free'
      ? ['Sachbezug unter der Freigrenze als steuerfrei angenommen.']
      : []),
    ...(segments
      ? [
          'Nachtstunden nach dem eingegebenen Zeitfenster und den Zuschlagsregeln am Monatsende geschätzt.',
        ]
      : []),
    ...(profile?.otherMinijobCents == null
      ? ['Weitere Beschäftigung nicht angegeben.']
      : []),
    ...(profile?.otherMinijobCents > 0
      ? [
          'Ein weiterer Minijob verkleinert den Spielraum im Minijob. Beiträge aus mehreren Beschäftigungen sind offen.',
        ]
      : []),
    'Sonstige Abzüge und BG-Beitrag nicht berücksichtigt.',
  ]

  function result(employment, baseGrossCents, calculated) {
    const amounts = amountsAt(baseGrossCents)
    const taxFreeBenefitCents =
      benefit.taxableCents === null
        ? null
        : benefit.grossCents - benefit.taxableCents
    const { contractualCents, taxableCents, svLiableCents } = amounts.surcharges
    const taxFreeSurchargeCents =
      taxableCents === null ? null : contractualCents - taxableCents
    const netBaseCents =
      calculated.netCents === null
        ? null
        : taxableCents || svLiableCents || benefit.taxableCents
        ? deductionsAndCosts({
            ...amounts,
            benefit: meal,
            surcharges: NO_EXTRAS,
            taxInput: taxInput(employment),
          }).netCents
        : calculated.netCents - taxFreeBenefitCents - taxFreeSurchargeCents

    return {
      ...calculated,
      employment,
      baseGrossCents,
      hourlyCents: monthHours
        ? roundRatio(
            BigInt(baseGrossCents) * MONTHLY_HOURS_DENOMINATOR,
            monthHours
          )
        : null,
      benefitCents,
      taxFreeBenefitCents,
      taxFreeSurchargeCents,
      netBaseCents,
      netTaxableExtrasCents:
        netBaseCents === null
          ? null
          : calculated.netCents -
            netBaseCents -
            taxFreeBenefitCents -
            taxFreeSurchargeCents,
      assumptions: [
        ...calculated.assumptions,
        ...assumptions,
        ...(employment === 'minijob'
          ? ['Minijob mit Pauschalsteuer zu Lasten des Arbeitgebers gerechnet.']
          : []),
      ],
      notes: [
        ...calculated.notes,
        ...benefit.warnings.map(({ message }) => message),
      ],
    }
  }

  return { params, profile, netFromGross, result, amountsAt }
}

function firstMatching(low, high, matches) {
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (matches(middle)) high = middle
    else low = middle + 1
  }
  return low
}

function limitsFor({ params, profile }, employment) {
  const minijobLimit =
    params.minijob.limitCents - (profile?.otherMinijobCents ?? 0)
  const { lowerLimitCents, upperLimitCents } = params.uebergangsbereich
  if (employment === 'minijob') return [0, minijobLimit]
  if (employment === 'midijob') return [lowerLimitCents, upperLimitCents]
  return [upperLimitCents + 1, Infinity]
}

function searchFor(context, employment) {
  const cache = new Map()
  const at = (baseGrossCents) => {
    if (!cache.has(baseGrossCents)) {
      cache.set(
        baseGrossCents,
        context.netFromGross(employment, baseGrossCents)
      )
    }
    return cache.get(baseGrossCents)
  }
  if (!context.params) return { at, find: () => at(0) }

  const [minSv, maxSv] = limitsFor(context, employment)
  const svAt = (base) => payrollGross(context.amountsAt(base)).svGrossCents
  const low = firstMatching(
    0,
    MAX_CALCULATOR_CENTS,
    (base) => svAt(base) >= minSv
  )
  const high = Number.isFinite(maxSv)
    ? firstMatching(
        low,
        MAX_CALCULATOR_CENTS + 1,
        (base) => svAt(base) > maxSv
      ) - 1
    : MAX_CALCULATOR_CENTS

  function firstNet(low, high, target) {
    const left = at(low)
    if (left.netCents >= target) return low
    if (low >= high) return null

    // Ab dem ersten Cent SV-Entgelt ist der pauschal versteuerte Minijob
    // monoton. Bei 0 Cent entfällt der RV-Mindestbeitrag, daher separat prüfen.
    if (employment === 'minijob') {
      if (at(high).netCents < target) return null
      return firstMatching(low + 1, high, (base) => at(base).netCents >= target)
    }

    // SV wird je Anteil gerundet und der Monats-PAP rundet über den Jahreslohn.
    // Netto kann dadurch an einzelnen Cent-Grenzen fallen. Für das ganze
    // Intervall gilt: Brutto höchstens am rechten Rand, Abzüge mindestens
    // am linken Rand abzüglich Rundungsspielraum. Beim PAP 2026 wirken
    // Rundungen der Pauschalen und des Tarifs auf Jahres-Euro; 100 Cent
    // Spielraum decken diese und die SV-Rundung im Monatsbetrag ab.
    const maxNet = at(high).grossCents - (left.grossCents - left.netCents) + 100
    if (maxNet < target) return null
    const middle = Math.floor((low + high) / 2)
    return firstNet(low, middle, target) ?? firstNet(middle + 1, high, target)
  }

  return {
    at,
    find(target) {
      if (high < low || svAt(low) < minSv) return unreachable(employment)
      const first = at(low)
      if (first.netCents === null) return first
      const base = firstNet(low, high, target)
      return base === null
        ? unreachable(employment)
        : context.result(employment, base, at(base))
    },
  }
}

function unreachable(
  employment,
  message = 'Das Wunsch-Netto ist mit dieser Beschäftigungsart innerhalb der Rechnergrenzen nicht erreichbar.'
) {
  return { employment, status: 'unreachable', message }
}

function withMarginalCost(outcome, target, find) {
  const extra = outcome.netCents == null ? null : find(target + 100)
  return {
    ...outcome,
    marginalEmployerCents:
      extra?.status === 'ok' &&
      outcome.status === 'ok' &&
      !outcome.minimum &&
      !extra.minimum
        ? extra.employerTotalCents - outcome.employerTotalCents
        : null,
  }
}

function grossFromNet(input) {
  const context = prepare(input)
  return EMPLOYMENTS.map((employment) => {
    const { find } = searchFor(context, employment)
    const outcome = find(input.targetNetCents)
    if (!('baseGrossCents' in outcome)) {
      return {
        employment,
        status: outcome.status,
        message: outcome.message,
        assumptions: outcome.assumptions ?? [],
        missing: outcome.missing ?? [],
        notes: outcome.notes ?? [],
        netCents: null,
        payoutCents: null,
        marginalEmployerCents: null,
      }
    }
    return withMarginalCost(outcome, input.targetNetCents, find)
  })
}

/** Schätzt aus Monatsgrundbrutto. Für die Suche kann die Art fest vorgegeben werden. */
function netFromGross(input) {
  const context = prepare(input)
  const { employment, grossCents } = input
  const outcome = context.netFromGross(employment, grossCents)
  return context.result(employment, grossCents, outcome)
}

function payrollCalculator(input) {
  if (input.direction === 'net-to-gross') return grossFromNet(input)
  const context = prepare(input)
  return EMPLOYMENTS.map((employment) => {
    const { grossCents } = input
    if (context.params) {
      const [min, max] = limitsFor(context, employment)
      const { svGrossCents } = payrollGross(context.amountsAt(grossCents))
      if (svGrossCents < min || svGrossCents > max) {
        return unreachable(
          employment,
          'Das beitragspflichtige Brutto liegt außerhalb der Grenzen dieser Beschäftigungsart.'
        )
      }
    }
    const { at, find } = searchFor(context, employment)
    const outcome = context.result(employment, grossCents, at(grossCents))
    if (outcome.netCents === null)
      return { ...outcome, marginalEmployerCents: null }
    const base = find(outcome.netCents)
    const marginal = withMarginalCost(base, outcome.netCents, find)
    return { ...outcome, marginalEmployerCents: marginal.marginalEmployerCents }
  })
}

module.exports = {
  MAX_CALCULATOR_CENTS,
  grossFromNet,
  netFromGross,
  payrollCalculator,
}
