/**
 * Lohn-Rechenkern der Personalsteuerung (TASK-061 ff., Konzept Abschnitt 6):
 * Sozialversicherung je Zweig (regulär, Übergangsbereich, Minijob, Teilmonat)
 * und Arbeitgeberkosten. Später kommen hier Lohnsteuer (`wageTax`, TASK-062)
 * und die Monatsschätzung (`monthPayroll`, TASK-065) dazu.
 *
 * Alle Zahlen des Rechtsrahmens kommen aus `lohn-parameter.core.js`; jede
 * Ausgabe ist eine Schätzung (`estimated: true`), keine Lohnabrechnung.
 * Beträge in ganzen Cent, Rundung je Anteil kaufmännisch auf den Cent mit
 * Ganzzahl-/BigInt-Arithmetik (keine Gleitkomma-Prozentrechnung).
 *
 * Quellen der Rechenregeln: § 2 BVV; § 20 Abs. 2a SGB IV; Gemeinsames
 * Rundschreiben „Beschäftigungsverhältnisse im Übergangsbereich ab
 * 01.01.2023“ (20.12.2022); GKV-Spitzenverband, Grundsätzliche Hinweise
 * Beitragssatzdifferenzierung sPV (31.03.2025), Abschnitt 3.3.
 */

'use strict'

const {
  lohnParameter,
  RATE_UNITS_PER_PERCENT,
  FACTOR_SCALE,
  SV_DAYS_PER_MONTH,
} = require('./lohn-parameter.core')
const { listDates, withinEmployment } = require('./dienstplan-datum.core')

const RATE_SCALE = BigInt(100 * RATE_UNITS_PER_PERCENT)

/**
 * @typedef {NonNullable<ReturnType<typeof lohnParameter>>} PayrollParameters
 * @typedef {{kv: number, rv: number, av: number, pv: number}} BranchAmounts
 * @typedef {{kvGeneral: number, kvAdditional: number, rv: number, av: number, pv: number}} StatutoryRates
 * @typedef {{allgemein: number, zusatz: number}} KvParts
 * @typedef {{surcharge: number, discount: number}} PvAdjustments
 * @typedef {'versicherungspflichtig' | 'midijob' | 'minijob' | 'kurzfristig'} Employment
 * @typedef {object} InsuranceProfile
 * @property {'gesetzlich' | 'privat'} [healthInsurance]
 * @property {number | string | null} [kvAdditionalRate] Prozent, bis zu drei Nachkommastellen
 * @property {boolean} [pvChildless] Fertiges Merkmal vom Aufrufer. Der Kinderlosenzuschlag gilt
 * frühestens ab dem Folgemonat nach Vollendung des 23. Lebensjahres (§ 55 Abs. 3 SGB XI).
 * @property {number} [pvChildrenUnder25] Fertige Anzahl vom Aufrufer, ggf. 0. Kinder zählen
 * bis einschließlich des Monats, in dem sie 25 werden (§ 55 Abs. 3 SGB XI).
 * @property {boolean} [rvExemptMinijob]
 * @property {boolean} [minijobFlatTax] Vorgabe: pauschal
 *
 * @typedef {object} InsuranceInput
 * @property {number} year
 * @property {number} svGrossCents Laufendes SV-Entgelt des Abrechnungszeitraums in ganzen Cent
 * @property {Employment} employment
 * @property {InsuranceProfile | null} [profile]
 * @property {number} [svDays] SV-Tage des Abrechnungszeitraums (1 bis 30, Vorgabe 30)
 * @property {PayrollParameters | null} [params] Nur für amtliche Testfälle anderer Jahre
 *
 * @typedef {object} ContributionBases
 * @property {number} kvCents
 * @property {number} rvCents Auch die Umlagebasis für laufendes Entgelt
 * @property {number} avCents
 * @property {number} pvCents
 * @property {number} [employeeTransitionCents] Reduzierte AN-Bemessung im Übergangsbereich
 * @property {number} [employeeMinijobRvCents] RV-Mindestbemessung berücksichtigt, bei Befreiung 0
 *
 * KV im gesetzlichen Beitragsverfahren: kvParts enthält den allgemeinen Beitrag
 * und den Zusatzbeitrag getrennt. kv ist die Summe. Beim Minijob enthält kv die Pauschale.
 * @typedef {BranchAmounts & {total: number, kvParts?: KvParts}} EmployerShares
 * @typedef {{kv: number, rv: number, av: number, pv: number | null, total: number | null, kvParts?: KvParts}} EmployeeShares
 *
 * @typedef {object} InsuranceContext
 * @property {number} year
 * @property {true} estimated
 * @property {string[]} assumptions Deutsche Hinweise zu verwendeten Vorgaben
 * @property {string[]} notes Deutsche Hinweise zum Rechtsstand und zu offenen Angaben
 * @property {string[]} missing Schlüssel der offenen Werte
 *
 * @typedef {InsuranceContext & {status: 'no-config' | 'unsupported', message: string}} InsuranceUnavailable
 * @typedef {InsuranceContext & {status: 'ok', kind: 'regulaer' | 'uebergangsbereich' | 'minijob',
 *   bases: ContributionBases, an: EmployeeShares, ag: EmployerShares}} InsuranceEstimate
 */

// Kaufmännische Rundung für nicht negative Brüche. Eingaben und Zwischenwerte
// bleiben ganzzahlig, auch an der 0,5-Cent-Grenze.
/** @param {bigint} numerator @param {bigint} denominator */
function roundRatio(numerator, denominator) {
  return Number((numerator + denominator / 2n) / denominator)
}

/** @param {number} monthlyCents @param {number} svDays */
function prorateMonthlyCents(monthlyCents, svDays) {
  return roundRatio(
    BigInt(monthlyCents) * BigInt(svDays),
    BigInt(SV_DAYS_PER_MONTH)
  )
}

/** @param {number} cents @param {number} rate */
function contribution(cents, rate, divisor = 1n) {
  return roundRatio(BigInt(cents) * BigInt(rate), RATE_SCALE * divisor)
}

/** @param {number} value @param {string} label */
function requireCents(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(
      `${label} muss in ganzen, nicht negativen Cent angegeben werden.`
    )
  }
}

/** @param {number | string} percent */
function percentToRate(percent) {
  const match = /^(\d+)(?:\.(\d{1,3}))?$/.exec(String(percent))
  const rate =
    match &&
    Number(match[1]) * RATE_UNITS_PER_PERCENT +
      Number((match[2] ?? '').padEnd(3, '0'))
  if (rate === null || !Number.isSafeInteger(rate)) {
    throw new RangeError(
      'Beitragssatz muss als nicht negativer Prozentwert mit bis zu drei Nachkommastellen angegeben werden.'
    )
  }
  return rate
}

/** @param {BranchAmounts} shares */
function withTotal({ kv, rv, av, pv }) {
  return { kv, rv, av, pv, total: kv + rv + av + pv }
}

/** @param {InsuranceProfile} profile @param {PayrollParameters['sv']} sv */
function pvAdjustments(profile, sv) {
  if (profile.pvChildless === true)
    return { surcharge: sv.pvChildlessRate, discount: 0 }

  const children = profile.pvChildrenUnder25
  if (
    profile.pvChildless !== false ||
    typeof children !== 'number' ||
    !Number.isSafeInteger(children) ||
    children < 0
  )
    return null

  const discounts = Math.min(Math.max(0, children - 1), sv.pvMaxDiscounts)
  return { surcharge: 0, discount: sv.pvDiscountPerChildRate * discounts }
}

/**
 * Minijob (§ 249b SGB V, §§ 163, 168 und 172 SGB VI, § 2 Abs. 1 BVV,
 * Geringfügigkeits-Richtlinien 2026 C 3.2.1, Beispiel 29).
 * @param {number} cents
 * @param {number} svDays
 * @param {InsuranceProfile} profile
 * @param {PayrollParameters} params
 */
function minijobShares(cents, svDays, profile, params) {
  const { minijob, sv } = params
  const minimum = prorateMonthlyCents(minijob.rvMinimumBaseCents, svDays)
  const bases = {
    kvCents: profile.healthInsurance === 'privat' ? 0 : cents,
    rvCents: cents,
    avCents: 0,
    pvCents: 0,
    employeeMinijobRvCents: profile.rvExemptMinijob
      ? 0
      : Math.max(cents, minimum),
  }
  const ag = withTotal({
    kv: contribution(bases.kvCents, minijob.kvEmployerRate),
    rv: contribution(bases.rvCents, minijob.rvEmployerRate),
    av: 0,
    pv: 0,
  })
  let rv = 0
  if (!profile.rvExemptMinijob) {
    rv =
      cents < minimum
        ? contribution(minimum, sv.rvRate) - ag.rv
        : contribution(cents, minijob.rvEmployeeRate)
  }
  return { bases, ag, an: withTotal({ kv: 0, rv, av: 0, pv: 0 }) }
}

// § 1 BVV. Erst die anteilige BBG auf Cent runden, dann das Entgelt begrenzen.
/**
 * @param {number} cents
 * @param {number} svDays
 * @param {PayrollParameters['sv']} sv
 * @returns {ContributionBases}
 */
function regularBases(cents, svDays, sv) {
  /** @param {number} monthlyCeiling */
  const limit = (monthlyCeiling) =>
    Math.min(cents, prorateMonthlyCents(monthlyCeiling, svDays))
  const rvCents = limit(sv.rvAvMonthlyCeilingCents)
  return {
    kvCents: limit(sv.kvMonthlyCeilingCents),
    rvCents,
    avCents: rvCents,
    pvCents: limit(sv.pvMonthlyCeilingCents),
  }
}

// § 20 Abs. 2a SGB IV, § 2 Abs. 2 BVV, GR 4.3.2.1 / 4.3.2.5 / 4.3.3.2.
// GR-Beispiel 6: Auf die gerundeten Monatsbemessungen folgt die anteilige
// Berechnung und Rundung für die SV-Tage des Abrechnungszeitraums.
/**
 * @param {number} monthlyCents Auf den vollen Monat hochgerechnetes, gerundetes Entgelt
 * @param {number} svDays
 * @param {PayrollParameters['uebergangsbereich']} limits
 * @param {number} factorF
 * @returns {ContributionBases}
 */
function transitionBases(
  monthlyCents,
  svDays,
  { lowerLimitCents, upperLimitCents },
  factorF
) {
  const g = BigInt(lowerLimitCents - 1)
  const og = BigInt(upperLimitCents)
  const factor = BigInt(factorF)
  const scale = BigInt(FACTOR_SCALE)
  const monthlyPay = BigInt(monthlyCents)
  const excess = monthlyPay - g
  let be
  let anBe
  if (excess <= 0n) {
    be = roundRatio(monthlyPay * factor, scale)
    anBe = 0
  } else {
    const spread = og - g
    // BE = F·G + ((OG − F·G)/(OG − G))·(AE − G).
    be = roundRatio(
      factor * g * spread + (og * scale - factor * g) * excess,
      spread * scale
    )
    anBe = roundRatio(og * excess, spread)
  }
  be = prorateMonthlyCents(be, svDays)
  anBe = prorateMonthlyCents(anBe, svDays)
  return {
    kvCents: be,
    rvCents: be,
    avCents: be,
    pvCents: be,
    employeeTransitionCents: anBe,
  }
}

// § 2 BVV. Im Übergangsbereich erfolgt die AG-Berechnung vor der PV-Korrektur
// des AN-Anteils (GKV-Hinweise vom 31.03.2025, Abschnitt 3.3).
/**
 * @param {ContributionBases} bases
 * @param {StatutoryRates} rates
 * @param {PvAdjustments | null} adjustments
 */
function statutoryShares(bases, rates, adjustments) {
  const employeeBase = bases.employeeTransitionCents
  /** @param {number} base @param {number} rate */
  const shares = (base, rate) => {
    const half = contribution(base, rate, 2n)
    if (employeeBase === undefined) return { an: half, ag: half }
    const an = contribution(employeeBase, rate, 2n)
    return { an, ag: 2 * half - an }
  }

  // GR 4.3.3.1: allgemeiner KV-Beitrag und Zusatzbeitrag werden einzeln gerundet.
  const general = shares(bases.kvCents, rates.kvGeneral)
  const additional = shares(bases.kvCents, rates.kvAdditional)
  const an = { kv: general.an + additional.an, rv: 0, av: 0, pv: 0 }
  const ag = { kv: general.ag + additional.ag, rv: 0, av: 0, pv: 0 }
  for (const branch of /** @type {const} */ (['rv', 'av', 'pv'])) {
    const branchShares = shares(bases[`${branch}Cents`], rates[branch])
    an[branch] = branchShares.an
    ag[branch] = branchShares.ag
  }
  const employer = {
    ...withTotal(ag),
    kvParts: { allgemein: general.ag, zusatz: additional.ag },
  }
  const kvParts = { allgemein: general.an, zusatz: additional.an }

  if (!adjustments) {
    return { ag: employer, an: { ...an, pv: null, total: null, kvParts } }
  }
  if (employeeBase === undefined) {
    const rate = Math.max(
      0,
      rates.pv + 2 * (adjustments.surcharge - adjustments.discount)
    )
    an.pv = contribution(bases.pvCents, rate, 2n)
  } else {
    const surcharge = contribution(bases.pvCents, adjustments.surcharge)
    const discount = contribution(employeeBase, adjustments.discount)
    an.pv = Math.max(0, an.pv + surcharge - discount)
  }

  return { ag: employer, an: { ...withTotal(an), kvParts } }
}

/**
 * Schätzt die Beiträge je Zweig in ganzen Cent. Dienstplan-Zuordnung für
 * TASK-065: vollzeit/teilzeit → versicherungspflichtig bzw. midijob laut
 * bestätigtem Vertragsstand, minijob → minijob, aushilfe → kurzfristig.
 * Bei midijob bestimmt das auf den vollen Monat umgerechnete Entgelt die
 * Beitragsberechnung. Oberhalb der Übergangsgrenze gelten reguläre Beiträge.
 * versicherungspflichtig verwendet immer die reguläre Berechnung.
 * Die RV-Mindestbemessung bei mehreren Beschäftigungen wird nicht unterstützt.
 * Die PV-Hälften gelten für einen Beschäftigungsort außerhalb Sachsens.
 * Bei fehlenden PV-Merkmalen sind AN-PV und AN-Summe offen; ein ausdrücklich
 * geltender Kinderlosenzuschlag genügt als Angabe. Bei no-config/unsupported
 * gibt es eine deutsche message und keine Beitragsbeträge.
 * @param {InsuranceInput} input
 * @returns {InsuranceEstimate | InsuranceUnavailable}
 */
function socialInsurance({
  year,
  svGrossCents,
  employment,
  profile = null,
  svDays = SV_DAYS_PER_MONTH,
  params = lohnParameter(year),
}) {
  /** @type {InsuranceContext} */
  const context = {
    year,
    estimated: true,
    assumptions: [],
    notes: [...(params?.notes ?? [])],
    missing: [],
  }
  if (!params) {
    return {
      ...context,
      status: 'no-config',
      message: `Parameter ${year} nicht hinterlegt`,
      missing: ['parameter'],
    }
  }
  if (employment === 'kurzfristig') {
    return {
      ...context,
      status: 'unsupported',
      message:
        'Für kurzfristige Beschäftigungen ist die SV-Schätzung noch nicht verfügbar.',
      missing: ['sozialversicherung'],
    }
  }
  const insuranceProfile = profile ?? {}
  if (
    (employment === 'versicherungspflichtig' || employment === 'midijob') &&
    insuranceProfile.healthInsurance === 'privat'
  ) {
    return {
      ...context,
      status: 'unsupported',
      message:
        'Für privat Versicherte mit versicherungspflichtiger Beschäftigung ist die SV-Schätzung noch nicht verfügbar.',
      missing: ['sozialversicherung'],
    }
  }

  requireCents(svGrossCents, 'Das SV-Entgelt')
  if (!Number.isInteger(svDays) || svDays < 1 || svDays > SV_DAYS_PER_MONTH) {
    throw new RangeError(
      `SV-Tage müssen als ganze Zahl zwischen 1 und ${SV_DAYS_PER_MONTH} angegeben werden.`
    )
  }
  if (employment === 'minijob') {
    if (insuranceProfile.healthInsurance == null) {
      context.assumptions.push(
        'Gesetzliche Krankenversicherung im Minijob angenommen.'
      )
    }
    if (insuranceProfile.rvExemptMinijob == null) {
      context.assumptions.push(
        'Rentenversicherungspflicht im Minijob angenommen.'
      )
    }
    return {
      ...context,
      status: 'ok',
      kind: 'minijob',
      ...minijobShares(svGrossCents, svDays, insuranceProfile, params),
    }
  }
  if (employment !== 'versicherungspflichtig' && employment !== 'midijob') {
    return {
      ...context,
      status: 'unsupported',
      message:
        'Für diese Beschäftigungsart ist die SV-Schätzung noch nicht verfügbar.',
      missing: ['sozialversicherung'],
    }
  }

  const { sv, uebergangsbereich } = params
  const monthlyCents =
    employment === 'midijob'
      ? roundRatio(
          BigInt(svGrossCents) * BigInt(SV_DAYS_PER_MONTH),
          BigInt(svDays)
        )
      : null
  let bases
  if (
    monthlyCents !== null &&
    monthlyCents <= uebergangsbereich.upperLimitCents
  ) {
    const { factorF } = uebergangsbereich
    if (factorF === null) {
      return {
        ...context,
        status: 'no-config',
        message: `Der Faktor F für ${year} ist noch nicht amtlich bekanntgegeben.`,
        missing: ['faktor-f'],
      }
    }
    bases = transitionBases(monthlyCents, svDays, uebergangsbereich, factorF)
  } else {
    bases = regularBases(svGrossCents, svDays, sv)
  }

  const kvAdditional = insuranceProfile.kvAdditionalRate
  if (kvAdditional == null)
    context.assumptions.push('Durchschnittlicher KV-Zusatzbeitrag verwendet.')
  const rates = {
    kvGeneral: sv.kvGeneralRate,
    kvAdditional:
      kvAdditional == null
        ? sv.kvAverageAdditionalRate
        : percentToRate(kvAdditional),
    rv: sv.rvRate,
    av: sv.avRate,
    pv: sv.pvRate,
  }
  const adjustments = pvAdjustments(insuranceProfile, sv)
  if (!adjustments) {
    context.missing.push('pv-merkmale')
    context.notes.push(
      'Arbeitnehmeranteil zur Pflegeversicherung offen, da PV-Merkmale fehlen.'
    )
  }
  return {
    ...context,
    status: 'ok',
    kind:
      bases.employeeTransitionCents === undefined
        ? 'regulaer'
        : 'uebergangsbereich',
    bases,
    ...statutoryShares(bases, rates, adjustments),
  }
}

/**
 * @typedef {InsuranceInput & {grossCents: number,
 *   levyRates?: {u1?: number | string | null, u2?: number | string | null}}} EmployerCostInput
 * @typedef {{baseCents: number, u1: number | null, u2: number | null, insolvency: number}} Levies
 * @typedef {InsuranceContext & {grossCents: number, sv: InsuranceEstimate,
 *   status: 'ok', levies: Levies, flatTaxCents: number, totalCents: number, minimum: boolean}} EmployerCostEstimate
 * @typedef {InsuranceUnavailable & {grossCents: number, sv: InsuranceUnavailable,
 *   levies: null, flatTaxCents: null, totalCents: null, minimum: false}} EmployerCostUnavailable
 */

/**
 * Schätzt das Gesamtbrutto zuzüglich AG-SV, Umlagen und Minijob-Pauschsteuer.
 * U1/U2 in levyRates sind Prozentwerte mit bis zu drei Nachkommastellen.
 * Ein fehlendes Feld nutzt die Jahresvorgabe, ein explizites null bleibt
 * offen. Sind Umlagen offen, ist totalCents der bekannte Mindestbetrag und
 * missing nennt die offenen Kostenpositionen. Die AN-Merkmale stehen in
 * sv.missing. Kann SV insgesamt nicht berechnet werden, ist totalCents null.
 * Die Minijob-Pauschsteuer verwendet das SV-Entgelt (R 40a.2 LStR).
 * Die BG-Schätzung folgt in TASK-065.
 * @param {EmployerCostInput} input
 * @returns {EmployerCostEstimate | EmployerCostUnavailable}
 */
function employerCost({
  year,
  grossCents,
  svGrossCents,
  employment,
  profile,
  svDays,
  levyRates = {},
  params = lohnParameter(year),
}) {
  const sv = socialInsurance({
    year,
    svGrossCents,
    employment,
    profile,
    svDays,
    params,
  })
  if (sv.status !== 'ok') {
    return {
      ...sv,
      grossCents,
      sv,
      levies: null,
      flatTaxCents: null,
      totalCents: null,
      minimum: false,
    }
  }

  requireCents(grossCents, 'Das Gesamtbrutto')
  const minijob = sv.kind === 'minijob'
  const baseCents = sv.bases.rvCents
  // socialInsurance liefert 'ok' nur mit Parametern.
  const { minijob: minijobRates, umlagen } = /** @type {PayrollParameters} */ (
    params
  )
  const defaults = minijob ? minijobRates : umlagen
  /** @type {Levies} */
  const levies = {
    baseCents,
    u1: null,
    u2: null,
    insolvency: contribution(baseCents, umlagen.insolvencyRate),
  }
  const missing = []
  const notes = [...sv.notes]
  const assumptions = [...sv.assumptions]
  for (const levy of /** @type {const} */ (['u1', 'u2'])) {
    const override = levyRates[levy]
    const rate =
      override === undefined
        ? defaults[`${levy}Rate`]
        : override === null
        ? null
        : percentToRate(override)
    const label = levy.toUpperCase()
    if (rate === null) {
      missing.push(levy)
      notes.push(`Umlagesatz ${label} offen.`)
    } else {
      levies[levy] = contribution(baseCents, rate)
      if (!minijob && override === undefined)
        assumptions.push(`Umlagesatz geschätzt (${label}).`)
    }
  }

  let flatTaxCents = 0
  if (minijob && profile?.minijobFlatTax !== false) {
    flatTaxCents = contribution(svGrossCents, minijobRates.flatTaxRate)
  }

  return {
    status: sv.status,
    estimated: sv.estimated,
    year,
    grossCents,
    sv,
    levies,
    flatTaxCents,
    totalCents:
      grossCents +
      sv.ag.total +
      (levies.u1 ?? 0) +
      (levies.u2 ?? 0) +
      levies.insolvency +
      flatTaxCents,
    minimum: missing.length > 0,
    missing,
    assumptions,
    notes,
  }
}

// ============================================================================
// STUNDENSATZ, ZULAGEN, MINDESTLOHN (TASK-058)
// ============================================================================

/**
 * Höchster Stundenlohn in Cent (999,99 €) - Schutz vor Tippfehlern, keine
 * Lohnregel. Der Stundenlohn ist Personendaten (D13): SQLite der Box, nur
 * Inhaber, nie in hq und nie im Audit-Log.
 */
const MAX_HOURLY_WAGE_CENTS = 99999

function isWageCents(value) {
  return Number.isInteger(value) && value >= 1 && value <= MAX_HOURLY_WAGE_CENTS
}

function knownWage(value) {
  return isWageCents(value) ? value : null
}

/** Der jüngste Stand, der am Datum schon gilt, unabhängig von der Reihenfolge. */
function contractAt(contracts, date) {
  let current = null
  for (const contract of contracts || []) {
    if (
      contract.validFrom <= date &&
      (!current || contract.validFrom > current.validFrom)
    ) {
      current = contract
    }
  }
  return current
}

/** Ohne Historie gelten die bisherigen Eingabefelder; eine leere Historie ist offen. */
function termsAt(employee, date) {
  return employee.contracts ? contractAt(employee.contracts, date) : employee
}

function baseRateAt(terms, date, wages) {
  if (terms?.wageMode === 'grundlohn') {
    return knownWage(contractAt(wages?.wageRates, date)?.hourlyCents)
  }
  return knownWage(terms?.hourlyWageCents)
}

function responsibilityAt(terms, date, wages) {
  if (terms?.responsibilityLevelId == null) return null
  const level = wages?.levels?.find(
    (row) => row.id === terms.responsibilityLevelId
  )
  return contractAt(level?.versions, date)
}

function hourlyRateAt(employee, date, wages) {
  const terms = termsAt(employee, date)
  const base = baseRateAt(terms, date, wages)
  return base === null
    ? null
    : base + (responsibilityAt(terms, date, wages)?.centsPerHour ?? 0)
}

/** Ein Monatsbetrag kann sich an einem Vertrags- oder Zulagenbeginn ändern. */
function hasMonthlyAllowanceFrom(employee, from, wages) {
  const start =
    employee.entryDate && employee.entryDate > from ? employee.entryDate : from
  const dates = [
    start,
    ...(employee.contracts ?? []).map((contract) => contract.validFrom),
    ...wages.levels.flatMap((level) =>
      (level.versions ?? []).map((rate) => rate.validFrom)
    ),
  ]
  return dates.some(
    (date) =>
      date >= start &&
      responsibilityAt(termsAt(employee, date), date, wages)?.centsPerMonth > 0
  )
}

/** Monatszulagen taggenau gewichten und erst die Summe auf Cent runden. */
function monthlyAllowanceCents(
  employee,
  month,
  wages,
  to = month.to,
  employmentType
) {
  if (!wages?.levels?.length) return 0
  const dates = listDates(month.from, month.to)
  let sum = 0
  for (const date of dates) {
    if (
      date > to ||
      !withinEmployment(date, employee.entryDate, employee.exitDate)
    )
      continue
    const terms = termsAt(employee, date)
    if (employmentType && terms?.employmentType !== employmentType) continue
    sum += responsibilityAt(terms, date, wages)?.centsPerMonth ?? 0
  }
  if (
    sum > 0 &&
    employee.active === false &&
    !employee.exitDate &&
    (!employee.deactivatedOn ||
      month.from.slice(0, 7) > employee.deactivatedOn.slice(0, 7))
  )
    return null
  return dates.length ? Math.round(sum / dates.length) : 0
}

const euros = new Intl.NumberFormat('de-DE', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

function minimumWageCheck(baseCents, date) {
  const year = date.slice(0, 4)
  const limitCents =
    lohnParameter(Number(year))?.mindestlohn?.hourlyCents ?? null
  if (limitCents === null)
    return { status: 'no-config', limitCents, warning: null }
  if (baseCents === null)
    return { status: 'no-wage', limitCents, warning: null }
  if (baseCents >= limitCents)
    return { status: 'ok', limitCents, warning: null }
  return {
    status: 'below',
    limitCents,
    warning: {
      code: 'below_minimum_wage',
      message: `unter Mindestlohn ${year}: ${euros.format(
        limitCents / 100
      )} € - prüfen`,
    },
  }
}

function minimumWageAt(terms, date, wages) {
  return minimumWageCheck(baseRateAt(terms, date, wages), date)
}

function minimumWageWarnings(employee, period, wages) {
  const warnings = new Map()
  for (const date of listDates(period.from, period.to)) {
    const year = date.slice(0, 4)
    if (
      warnings.has(year) ||
      !withinEmployment(date, employee.entryDate, employee.exitDate)
    )
      continue
    const check = minimumWageAt(termsAt(employee, date), date, wages)
    if (check.warning) warnings.set(year, { ...check.warning, date })
  }
  return [...warnings.values()]
}

function wageComparisonAt(employee, date, wages) {
  const employed = withinEmployment(date, employee.entryDate, employee.exitDate)
  const terms = employed ? termsAt(employee, date) : null
  const hourlyRateCents = employed ? hourlyRateAt(employee, date, wages) : null
  const reference = baseRateAt({ wageMode: 'grundlohn' }, date, wages)
  return {
    hourlyRateCents,
    differenceCents:
      hourlyRateCents === null || reference === null
        ? null
        : hourlyRateCents - reference,
    wageMode: terms?.wageMode ?? (terms ? 'individuell' : null),
    responsibilityLevelId: terms?.responsibilityLevelId ?? null,
    minimumWage: minimumWageAt(terms, date, wages),
  }
}

module.exports = {
  socialInsurance,
  employerCost,
  MAX_HOURLY_WAGE_CENTS,
  isWageCents,
  knownWage,
  contractAt,
  termsAt,
  baseRateAt,
  hourlyRateAt,
  hasMonthlyAllowanceFrom,
  monthlyAllowanceCents,
  minimumWageCheck,
  minimumWageAt,
  minimumWageWarnings,
  wageComparisonAt,
}
