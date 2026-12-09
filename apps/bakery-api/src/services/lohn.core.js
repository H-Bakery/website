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

const RATE_SCALE = BigInt(100 * RATE_UNITS_PER_PERCENT)

/**
 * @typedef {NonNullable<ReturnType<typeof lohnParameter>>} PayrollParameters
 * @typedef {'kv' | 'rv' | 'av' | 'pv'} Branch
 * @typedef {Record<Branch, number>} BranchAmounts
 * @typedef {{surcharge: number, discount: number}} PvAdjustments
 * @typedef {'versicherungspflichtig' | 'minijob' | 'kurzfristig'} Employment
 * @typedef {object} InsuranceProfile
 * @property {'gesetzlich' | 'privat'} [healthInsurance]
 * @property {number | string | null} [kvAdditionalRate] Prozent, bis zu drei Nachkommastellen
 * @property {boolean} [pvChildless] Ob der Kinderlosenzuschlag gilt, inklusive Altersgrenze
 * @property {number} [pvChildrenUnder25] Anzahl, einschließlich 0 bei keinem Kind unter 25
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
 * @typedef {BranchAmounts & {total: number}} EmployerShares
 * @typedef {{kv: number, rv: number, av: number, pv: number | null, total: number | null}} EmployeeShares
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

// Minijob (§ 249b SGB V, §§ 163, 168 und 172 SGB VI).
/** @param {number} cents @param {InsuranceProfile} profile @param {PayrollParameters} params */
function minijobShares(cents, profile, params) {
  const { minijob, sv } = params
  const bases = {
    kvCents: profile.healthInsurance === 'privat' ? 0 : cents,
    rvCents: cents,
    avCents: 0,
    pvCents: 0,
    employeeMinijobRvCents: profile.rvExemptMinijob
      ? 0
      : Math.max(cents, minijob.rvMinimumBaseCents),
  }
  const ag = withTotal({
    kv: contribution(bases.kvCents, minijob.kvEmployerRate),
    rv: contribution(bases.rvCents, minijob.rvEmployerRate),
    av: 0,
    pv: 0,
  })
  const rv = profile.rvExemptMinijob
    ? 0
    : contribution(bases.employeeMinijobRvCents, sv.rvRate) - ag.rv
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
    Math.min(
      cents,
      roundRatio(
        BigInt(monthlyCeiling) * BigInt(svDays),
        BigInt(SV_DAYS_PER_MONTH)
      )
    )
  const rvCents = limit(sv.rvAvMonthlyCeilingCents)
  return {
    kvCents: limit(sv.kvMonthlyCeilingCents),
    rvCents,
    avCents: rvCents,
    pvCents: limit(sv.pvMonthlyCeilingCents),
  }
}

// § 20 Abs. 2a SGB IV, § 2 Abs. 2 BVV, GR 4.3.2.1 / 4.3.2.5 / 4.3.3.2.
// AE wird für einen Teilmonat als Bruch auf den vollen Monat hochgerechnet.
// Die Division durch 30 bildet zusammen mit dem Zähler die anteilige BE.
/**
 * @param {number} cents
 * @param {number} svDays
 * @param {PayrollParameters['uebergangsbereich']} limits
 * @param {number} factorF
 * @returns {ContributionBases}
 */
function transitionBases(
  cents,
  svDays,
  { lowerLimitCents, upperLimitCents },
  factorF
) {
  const g = BigInt(lowerLimitCents - 1)
  const og = BigInt(upperLimitCents)
  const factor = BigInt(factorF)
  const scale = BigInt(FACTOR_SCALE)
  const fullDays = BigInt(SV_DAYS_PER_MONTH)
  const days = BigInt(svDays)
  const excess = BigInt(cents) * fullDays - g * days
  let be
  let anBe
  if (excess <= 0n) {
    be = roundRatio(BigInt(cents) * factor, scale)
    anBe = 0
  } else {
    const spread = og - g
    // BE = F·G + ((OG − F·G)/(OG − G))·(AE − G), danach anteilig kürzen.
    be = roundRatio(
      factor * g * days * spread + (og * scale - factor * g) * excess,
      fullDays * spread * scale
    )
    anBe = roundRatio(og * excess, fullDays * spread)
  }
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
 * @param {BranchAmounts} rates
 * @param {PvAdjustments | null} adjustments
 */
function statutoryShares(bases, rates, adjustments) {
  const employeeBase = bases.employeeTransitionCents
  const an = { kv: 0, rv: 0, av: 0, pv: 0 }
  const ag = { ...an }
  for (const branch of /** @type {const} */ (['kv', 'rv', 'av', 'pv'])) {
    const half = contribution(bases[`${branch}Cents`], rates[branch], 2n)
    an[branch] =
      employeeBase === undefined
        ? half
        : contribution(employeeBase, rates[branch], 2n)
    ag[branch] = employeeBase === undefined ? half : 2 * half - an[branch]
  }

  if (!adjustments)
    return { ag: withTotal(ag), an: { ...an, pv: null, total: null } }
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

  return { ag: withTotal(ag), an: withTotal(an) }
}

/**
 * Schätzt die Beiträge je Zweig in ganzen Cent. Dienstplan-Zuordnung für
 * TASK-065: vollzeit/teilzeit → versicherungspflichtig, minijob → minijob,
 * aushilfe → kurzfristig. Die Beschäftigungsart kommt vom Aufrufer.
 * Bei Versicherungspflicht wird der Übergangsbereich anhand des auf den
 * vollen Monat umgerechneten Entgelts berechnet (gegebenenfalls unter G).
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
    employment === 'versicherungspflichtig' &&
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
    return {
      ...context,
      status: 'ok',
      kind: 'minijob',
      ...minijobShares(svGrossCents, insuranceProfile, params),
    }
  }
  if (employment !== 'versicherungspflichtig') {
    return {
      ...context,
      status: 'unsupported',
      message:
        'Für diese Beschäftigungsart ist die SV-Schätzung noch nicht verfügbar.',
      missing: ['sozialversicherung'],
    }
  }

  const { sv, uebergangsbereich } = params
  const inTransition =
    BigInt(svGrossCents) * BigInt(SV_DAYS_PER_MONTH) <=
    BigInt(uebergangsbereich.upperLimitCents) * BigInt(svDays)
  let bases
  if (inTransition) {
    const { factorF } = uebergangsbereich
    if (factorF === null) {
      return {
        ...context,
        status: 'no-config',
        message: `Der Faktor F für ${year} ist noch nicht amtlich bekanntgegeben.`,
        missing: ['faktor-f'],
      }
    }
    bases = transitionBases(svGrossCents, svDays, uebergangsbereich, factorF)
  } else {
    bases = regularBases(svGrossCents, svDays, sv)
  }

  const kvAdditional = insuranceProfile.kvAdditionalRate
  if (kvAdditional == null)
    context.assumptions.push('Durchschnittlicher KV-Zusatzbeitrag verwendet.')
  const rates = {
    kv:
      sv.kvGeneralRate +
      (kvAdditional == null
        ? sv.kvAverageAdditionalRate
        : percentToRate(kvAdditional)),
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
    kind: inTransition ? 'uebergangsbereich' : 'regulaer',
    bases,
    ...statutoryShares(bases, rates, adjustments),
  }
}

/**
 * @typedef {InsuranceInput & {grossCents: number, taxGrossCents?: number,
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
 * taxGrossCents ist die Bemessung der Pauschsteuer (Vorgabe: svGrossCents).
 * Die BG-Schätzung folgt in TASK-065.
 * @param {EmployerCostInput} input
 * @returns {EmployerCostEstimate | EmployerCostUnavailable}
 */
function employerCost({
  year,
  grossCents,
  svGrossCents,
  taxGrossCents = svGrossCents,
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
    requireCents(taxGrossCents, 'Das Steuerbrutto')
    flatTaxCents = contribution(taxGrossCents, minijobRates.flatTaxRate)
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

module.exports = { socialInsurance, employerCost }
