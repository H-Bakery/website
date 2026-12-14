/**
 * Lohn-Rechenkern der Personalsteuerung (TASK-061 ff., Konzept Abschnitt 6):
 * Sozialversicherung je Zweig (regulär, Übergangsbereich, Minijob, Teilmonat)
 * und Arbeitgeberkosten sowie Lohnsteuer nach dem amtlichen PAP (TASK-062).
 * Die Monatsschätzung (`monthPayroll`) folgt in TASK-065.
 *
 * Die Jahresparameter kommen aus `lohn-parameter.core.js`, die Tarifwerte
 * aus dem PAP. Jede Ausgabe ist eine Schätzung (`estimated: true`).
 * Beträge in ganzen Cent, SV-Rundung je Anteil kaufmännisch auf den Cent mit
 * Ganzzahl-/BigInt-Arithmetik. Die Lohnsteuer rundet nach dem PAP.
 *
 * Quellen der Rechenregeln: § 2 BVV; § 20 Abs. 2a SGB IV; Gemeinsames
 * Rundschreiben „Beschäftigungsverhältnisse im Übergangsbereich ab
 * 01.01.2023“ (20.12.2022); GKV-Spitzenverband, Grundsätzliche Hinweise
 * Beitragssatzdifferenzierung sPV (31.03.2025), Abschnitt 3.3.
 */

'use strict'

const {
  lohnParameter,
  SURCHARGE_CALENDAR_WINDOWS,
  DEFAULT_NIGHT_WINDOW,
  RATE_UNITS_PER_PERCENT,
  FACTOR_SCALE,
  SV_DAYS_PER_MONTH,
} = require('./lohn-parameter.core')
const {
  addDays,
  listDates,
  withinEmployment,
} = require('./dienstplan-datum.core')
const { lohnsteuer2026 } = require('./lohnsteuer-2026.core')

const RATE_SCALE = BigInt(100 * RATE_UNITS_PER_PERCENT)
const PAP_BY_YEAR = { 2026: lohnsteuer2026 }
const MINIJOB_FLAT_TAX_ASSUMPTION = 'Pauschalbesteuerung im Minijob angenommen.'

/**
 * @typedef {NonNullable<ReturnType<typeof lohnParameter>>} PayrollParameters
 * @typedef {{kv: number, rv: number, av: number, pv: number}} BranchAmounts
 * @typedef {{kvGeneral: number, kvAdditional: number, rv: number, av: number, pv: number}} StatutoryRates
 * @typedef {{allgemein: number, zusatz: number}} KvParts
 * @typedef {{surcharge: number, discount: number, childless: boolean, discountCount: number}} PvAdjustments
 * @typedef {'versicherungspflichtig' | 'midijob' | 'minijob' | 'kurzfristig'} Employment
 * @typedef {object} InsuranceProfile
 * @property {'gesetzlich' | 'privat'} [healthInsurance]
 * @property {number | string | null} [kvAdditionalRate] Prozent, bis zu drei Nachkommastellen
 * @property {boolean | null} [pvChildless] Fertiges Merkmal vom Aufrufer. Der Kinderlosenzuschlag gilt
 * frühestens ab dem Folgemonat nach Vollendung des 23. Lebensjahres (§ 55 Abs. 3 SGB XI).
 * @property {number | null} [pvChildrenUnder25] Fertige Anzahl vom Aufrufer, ggf. 0. Kinder zählen
 * bis einschließlich des Monats, in dem sie 25 werden (§ 55 Abs. 3 SGB XI).
 * @property {boolean | null} [rvExemptMinijob]
 * @property {number | null} [otherMinijobCents]
 * @property {boolean | null} [minijobFlatTax] Vorgabe: pauschal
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
 * @property {number | null} [employeeMinijobRvCents] RV-Mindestbemessung berücksichtigt, bei Befreiung 0
 *
 * KV im gesetzlichen Beitragsverfahren: kvParts enthält den allgemeinen Beitrag
 * und den Zusatzbeitrag getrennt. kv ist die Summe. Beim Minijob enthält kv die Pauschale.
 * @typedef {BranchAmounts & {total: number, kvParts?: KvParts}} EmployerShares
 * @typedef {{kv: number, rv: number | null, av: number, pv: number | null, total: number | null, kvParts?: KvParts}} EmployeeShares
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
 *   bases: ContributionBases, an: EmployeeShares, ag: EmployerShares, message?: string}} InsuranceEstimate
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

/** Rechnet beitragspflichtiges Entgelt auf einen vollen SV-Monat hoch. */
function svMonthlyEquivalentCents(cents, svDays) {
  return roundRatio(BigInt(cents) * BigInt(SV_DAYS_PER_MONTH), BigInt(svDays))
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
    return {
      surcharge: sv.pvChildlessRate,
      discount: 0,
      childless: true,
      discountCount: 0,
    }

  const children = profile.pvChildrenUnder25
  if (
    profile.pvChildless !== false ||
    typeof children !== 'number' ||
    !Number.isSafeInteger(children) ||
    children < 0
  )
    return null

  const discountCount = Math.min(Math.max(0, children - 1), sv.pvMaxDiscounts)
  return {
    surcharge: 0,
    discount: sv.pvDiscountPerChildRate * discountCount,
    childless: false,
    discountCount,
  }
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
  const minimum =
    cents === 0 ? 0 : prorateMonthlyCents(minijob.rvMinimumBaseCents, svDays)
  const minimumOpen =
    !profile.rvExemptMinijob && (profile.otherMinijobCents ?? 0) > 0
  const bases = {
    kvCents: profile.healthInsurance === 'privat' ? 0 : cents,
    rvCents: cents,
    avCents: 0,
    pvCents: 0,
    employeeMinijobRvCents: profile.rvExemptMinijob
      ? 0
      : minimumOpen
      ? null
      : Math.max(cents, minimum),
  }
  const ag = withTotal({
    kv: contribution(bases.kvCents, minijob.kvEmployerRate),
    rv: contribution(bases.rvCents, minijob.rvEmployerRate),
    av: 0,
    pv: 0,
  })
  const rv = profile.rvExemptMinijob
    ? 0
    : minimumOpen
    ? null
    : cents < minimum
    ? contribution(minimum, sv.rvRate) - ag.rv
    : contribution(cents, minijob.rvEmployeeRate)
  return {
    bases,
    ag,
    an: { kv: 0, rv, av: 0, pv: 0, total: rv },
    ...(minimumOpen && {
      message:
        'Netto offen – die RV-Mindestbemessung bei mehreren Minijobs wird noch nicht unterstützt.',
    }),
  }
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
 * Schätzt die Beiträge je Zweig in ganzen Cent. Dienstplan-Zuordnung:
 * vollzeit/teilzeit → versicherungspflichtig bzw. midijob laut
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
  // § 163 Abs. 8 SGB VI, Geringfügigkeits-Richtlinien 2026 C 3.2.1:
  // Im Kalendermonat ohne Arbeitsentgelt fällt kein RV-Mindestbeitrag an.
  // Auch die übrigen entgeltabhängigen Beiträge sind bei 0 Cent Entgelt 0.
  if (
    svGrossCents === 0 &&
    (employment === 'midijob' || employment === 'versicherungspflichtig')
  ) {
    const shares = withTotal({ kv: 0, rv: 0, av: 0, pv: 0 })
    return {
      ...context,
      status: 'ok',
      kind: employment === 'midijob' ? 'uebergangsbereich' : 'regulaer',
      bases: {
        kvCents: 0,
        rvCents: 0,
        avCents: 0,
        pvCents: 0,
        ...(employment === 'midijob' ? { employeeTransitionCents: 0 } : {}),
      },
      an: shares,
      ag: shares,
    }
  }
  if (employment === 'minijob') {
    if (svGrossCents > 0 && insuranceProfile.healthInsurance == null) {
      context.assumptions.push(
        'Gesetzliche Krankenversicherung im Minijob angenommen.'
      )
    }
    const shares = minijobShares(svGrossCents, svDays, insuranceProfile, params)
    if (shares.message) {
      context.missing.push('minijob-rv-mindestbemessung')
    }
    if (
      (svGrossCents > 0 || shares.message) &&
      insuranceProfile.rvExemptMinijob == null
    ) {
      context.assumptions.push(
        'Rentenversicherungspflicht im Minijob angenommen.'
      )
    }
    return {
      ...context,
      status: 'ok',
      kind: 'minijob',
      ...shares,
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
      ? svMonthlyEquivalentCents(svGrossCents, svDays)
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
 * Der BG-Beitrag ist nicht enthalten.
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
    if (baseCents === 0) {
      levies[levy] = 0
    } else if (rate === null) {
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
    if (profile?.minijobFlatTax == null)
      assumptions.push(MINIJOB_FLAT_TAX_ASSUMPTION)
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
function contractAt(stands, date) {
  let current = null
  for (const stand of stands || []) {
    if (
      stand.validFrom <= date &&
      (!current || stand.validFrom > current.validFrom)
    ) {
      current = stand
    }
  }
  return current
}

/** Ohne Historie gelten die bisherigen Eingabefelder; eine leere Historie ist offen. */
function termsAt(employee, date) {
  return employee.contracts ? contractAt(employee.contracts, date) : employee
}

// ============================================================================
// INHABER (UNBEZAHLT) - TASK-091
// ============================================================================

/**
 * Beschäftigungsarten ohne Lohn: `mitinhaber` = „Inhaber (unbezahlt)“, die
 * Gesellschafter der GbR. Sie arbeiten mit (Schichten, Plan- und Ist-Stunden,
 * Zeiterfassung), sind aber keine Beschäftigten: kein Lohn, kein Vertrag mit
 * Lohnangaben, keine Steuer- und SV-Merkmale, kein Urlaubsanspruch. Der Wert
 * heißt bewusst nicht `inhaber` - das ist die Rolle eines Benutzerkontos
 * (`users.role`), mit der dieser Wert nichts zu tun hat.
 */
const UNPAID_EMPLOYMENT_TYPES = Object.freeze(['mitinhaber'])

function isUnpaidEmploymentType(type) {
  return UNPAID_EMPLOYMENT_TYPES.includes(type)
}

/**
 * Gilt am Datum der Vertragsstand „Inhaber (unbezahlt)“? Vor dem ersten Stand
 * gilt dessen Art: Ohne Eintrittsdatum beginnt der erste Stand am Tag der
 * Anlage, die Person zählt aber schon davor als beschäftigt - ein
 * Gesellschafter darf dort nicht als bezahlt gelten.
 */
function unpaidAt(employee, date) {
  const terms = termsAt(employee, date) ?? firstContract(employee.contracts)
  return isUnpaidEmploymentType(terms?.employmentType)
}

function firstContract(contracts) {
  let first = null
  for (const stand of contracts || []) {
    if (!first || stand.validFrom < first.validFrom) first = stand
  }
  return first
}

/**
 * Bezahlter Teil eines Zeitraums `{ from, to }`: die Beschäftigungstage, an
 * denen kein Stand „Inhaber (unbezahlt)“ gilt. Ein Tag ohne Vertragsstand
 * zählt als bezahlt (offen, wie bisher).
 *   status  'none' (nicht beschäftigt) | 'paid' (alle Tage bezahlt) |
 *           'partial' (Wechsel im Zeitraum) | 'unpaid' (kein bezahlter Tag)
 *   from, to  erster und letzter bezahlter Tag oder `null`
 */
function paidWindow(employee, period) {
  const employed = listDates(period.from, period.to).filter((date) =>
    withinEmployment(date, employee.entryDate, employee.exitDate)
  )
  const paid = employed.filter((date) => !unpaidAt(employee, date))
  return {
    status: !employed.length
      ? 'none'
      : !paid.length
      ? 'unpaid'
      : paid.length === employed.length
      ? 'paid'
      : 'partial',
    from: paid[0] ?? null,
    to: paid.at(-1) ?? null,
  }
}

/**
 * Zusammenhängende bezahlte Abschnitte eines Zeitraums `[{ from, to }]`
 * (Beschäftigungstage ohne Stand „Inhaber (unbezahlt)“), aufsteigend.
 */
function paidRanges(employee, period) {
  const segments = []
  let previous = null
  for (const date of listDates(period.from, period.to)) {
    const paid =
      withinEmployment(date, employee.entryDate, employee.exitDate) &&
      !unpaidAt(employee, date)
    if (paid && previous && addDays(previous.to, 1) === date) previous.to = date
    else if (paid) segments.push((previous = { from: date, to: date }))
    else previous = null
  }
  return segments
}

/**
 * Sicht der Lohnrechnung auf einen Zeitraum: Bei einem Wechsel zu oder von
 * „Inhaber (unbezahlt)“ endet bzw. beginnt die Beschäftigung für die Lohnrechnung
 * am bezahlten Teil (wie ein Austritt bzw. Eintritt); Schichten an unbezahlten
 * Tagen fallen heraus. Wie beim Lohn zählt der Kalendertag der Minuten: Eine
 * Nachtschicht über den Wechsel wird an Mitternacht geteilt, nur der bezahlte
 * Teil bleibt. Wechselt die Art mehrmals im Zeitraum, zählen nur die
 * Schichten der bezahlten Tage, das Soll aber vom ersten bis zum letzten
 * bezahlten Tag (Näherung, Abschnitt 4.1 der Personalsteuerung).
 * Ohne unbezahlte Tage bleibt alles unverändert. Ganz unbezahlt: keine
 * Beschäftigungstage, keine Schichten.
 *   `{ status, from, to, employee, shifts }` (wie `paidWindow`)
 */
function paidPeriodView({ employee, shifts = [], period }) {
  const window = paidWindow(employee, period)
  const { from, to } = window
  if (window.status === 'paid' || window.status === 'none') {
    return { status: window.status, from, to, employee, shifts }
  }
  const paidShifts = []
  for (const shift of shifts) {
    if (shift.employeeId !== employee.id) {
      paidShifts.push(shift)
      continue
    }
    // Eine Nachtschicht vom Vortag zählt mit ihrem bezahlten Teil.
    if (from === null || shift.date < addDays(from, -1) || shift.date > to)
      continue
    const parts = vacationCore().shiftMinutesByDate(shift)
    const paidParts = parts.filter(({ date }) => !unpaidAt(employee, date))
    if (paidParts.length === parts.length) paidShifts.push(shift)
    else if (paidParts.length === 1) {
      paidShifts.push(splitAtMidnightPart(shift, paidParts[0]))
    }
  }
  return {
    status: window.status,
    from,
    to,
    employee:
      window.status === 'unpaid'
        ? // Ein leeres Fenster: Eintritt nach dem Zeitraum, Austritt davor.
          {
            ...employee,
            entryDate: addDays(period.to, 1),
            exitDate: addDays(period.from, -1),
          }
        : {
            ...employee,
            entryDate:
              window.from > period.from ? window.from : employee.entryDate,
            exitDate: window.to < period.to ? window.to : employee.exitDate,
          },
    shifts: paidShifts,
  }
}

function vacationCore() {
  return require('./vacation.core')
}

/**
 * Bezahlter Teil einer Nachtschicht über einen Wechsel: nur der Kalendertag
 * `part` ({ date, minutes }), als Schicht bis bzw. ab Mitternacht. Die Pause
 * wird so gesetzt, dass genau die Arbeitsminuten des Tages bleiben.
 */
function splitAtMidnightPart(shift, part) {
  const { timeToMinutes } = vacationCore()
  const startsThatDay = part.date === shift.date
  const span = startsThatDay
    ? 24 * 60 - timeToMinutes(shift.startTime)
    : timeToMinutes(shift.endTime)
  return {
    ...shift,
    date: part.date,
    startTime: startsThatDay ? shift.startTime : '00:00',
    endTime: startsThatDay ? '00:00' : shift.endTime,
    breakMinutes: Math.max(0, span - part.minutes),
  }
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
    if (isUnpaidEmploymentType(terms?.employmentType)) continue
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

// ============================================================================
// SACHBEZÜGE (TASK-060)
// ============================================================================

const MEAL_FIELDS = Object.freeze({
  breakfast: 'mealBreakfast',
  lunch: 'mealLunch',
  dinner: 'mealDinner',
})

function contractMeals(contract) {
  return Object.fromEntries(
    Object.entries(MEAL_FIELDS).map(([meal, field]) => [
      meal,
      Boolean(contract?.meals?.[meal] ?? contract?.[field]),
    ])
  )
}

function employedTermsInMonth(month, contracts, countedTo = month.to) {
  const dates = listDates(month.from, month.to)
  const terms = dates
    .filter(
      (date) =>
        date <= countedTo &&
        withinEmployment(date, month.entryDate, month.exitDate)
    )
    .map((date) => contractAt(contracts, date))
  return { dates, terms }
}

/** Der Audit-Tag legt nur fest, ab welchem Monat der Austritt offen ist. */
function employmentExitOpen(monthFrom, employee) {
  return (
    employee.active === false &&
    !employee.exitDate &&
    (!employee.deactivatedOn ||
      monthFrom.slice(0, 7) >= employee.deactivatedOn.slice(0, 7))
  )
}

/** Beiträge dieses Sachbezugs zu den Summen der Monatsabrechnung. */
function benefitComponents(amountCents, taxableCents, minijobCents) {
  return {
    grossCents: amountCents,
    taxableCents,
    svLiableCents: taxableCents,
    minijobCents,
    payoutDeductionCents: amountCents,
  }
}

function mealResult(status, amountCents, minijobCents, message) {
  return {
    status,
    amountCents,
    ...benefitComponents(amountCents, amountCents, minijobCents),
    ...(message ? { message } : {}),
  }
}

/**
 * Verpflegung zählt an Kalendertagen, auch an Tagen ohne Schicht.
 * `override.mealCents` ersetzt den Wert. Zuzahlungen (`coPaymentCents`)
 * und Pauschalversteuerung (`flatTax`) brauchen eine eigene Berechnung.
 */
function mealBenefit(month, contracts, params, override, countedTo, payroll) {
  if (override?.coPaymentCents > 0 || override?.flatTax === true) {
    return mealResult(
      'unsupported',
      null,
      null,
      'Zuzahlung und Pauschalversteuerung werden noch nicht berechnet.'
    )
  }
  const { dates, terms } = employedTermsInMonth(month, contracts, countedTo)
  const minijobDays = terms.filter(
    (contract) => contract?.employmentType === 'minijob'
  ).length
  const minijobPortion = (amount) => {
    if (!minijobDays) return 0
    if (amount === null) return null
    return roundRatio(
      BigInt(amount) * BigInt(minijobDays),
      BigInt(terms.length)
    )
  }
  if (override?.mealCents != null) {
    return mealResult(
      'ok',
      override.mealCents,
      minijobPortion(override.mealCents)
    )
  }
  const meals = terms.map(contractMeals)
  const hasMeals = meals.some((day) => Object.values(day).some(Boolean))
  const contractGap = payroll && terms.includes(null)
  if (!hasMeals) {
    return contractGap
      ? mealResult('no-contract', null, null)
      : mealResult('ok', 0, 0)
  }

  const values = params?.sachbezug?.meals
  const fullMonth =
    meals.length === dates.length &&
    meals.every((day) =>
      Object.keys(MEAL_FIELDS).every((meal) => day[meal] === meals[0][meal])
    )
  const unit = fullMonth ? 'monthlyCents' : 'dailyCents'
  const rate = (meal) =>
    values?.[meal === 'breakfast' ? meal : 'lunchAndDinnerEach']?.[unit]
  const dayValue = (day) => {
    let amount = 0
    for (const meal of Object.keys(MEAL_FIELDS)) {
      if (!day[meal]) continue
      const cents = rate(meal)
      if (cents == null) return null
      amount += cents
    }
    return amount
  }
  const sumKnown = (amounts) =>
    amounts.includes(null)
      ? null
      : amounts.reduce((sum, amount) => sum + amount, 0)
  const amounts = meals.map(dayValue)
  const amountCents = fullMonth ? amounts[0] : sumKnown(amounts)
  const minijobCents = fullMonth
    ? minijobPortion(amountCents)
    : sumKnown(
        amounts.filter((_, index) => terms[index]?.employmentType === 'minijob')
      )
  const exitOpen = employmentExitOpen(month.from, month)
  const minijobAmount = exitOpen && minijobCents !== 0 ? null : minijobCents
  if (amountCents === null) {
    return mealResult(
      'no-config',
      null,
      minijobAmount,
      `Amtliche Verpflegungswerte für ${month.from.slice(0, 4)} fehlen.`
    )
  }
  if (exitOpen) {
    return mealResult(
      'no-exit',
      null,
      minijobAmount,
      'Für die Verpflegung fehlt das Austrittsdatum.'
    )
  }
  if (contractGap) {
    return {
      ...mealResult('no-contract', null, null),
      minimumCents: amountCents,
    }
  }
  return mealResult('ok', amountCents, minijobAmount)
}

/**
 * Nur Sachbezüge für die Freigrenze übergeben. `minijob: false` markiert
 * Beträge, die im Monatsstand einer anderen Beschäftigungsart zugeordnet sind.
 */
function benefitCheck(month, benefits, params, { taxable = false } = {}) {
  const sumCents = (grants) =>
    grants.reduce((sum, grant) => sum + grant.amountCents, 0)
  const amountCents = sumCents(benefits)
  const unconfirmed = benefits.filter((grant) => !grant.confirmed)
  const unconfirmedCents = sumCents(unconfirmed)
  const minijobCents = (grants) =>
    sumCents(grants.filter((grant) => grant.minijob !== false))
  const limitCents = params?.sachbezug?.exemptionLimitMonthlyCents ?? null
  const base = { amountCents, limitCents, warnings: [] }
  const components = (taxableCents, minijobAmount) =>
    benefitComponents(amountCents, taxableCents, minijobAmount)
  if (amountCents === 0) return { ...base, status: 'none', ...components(0, 0) }
  if (limitCents === null) {
    return {
      ...base,
      status: 'no-config',
      ...components(null, minijobCents(benefits) === 0 ? 0 : null),
      warnings: [
        {
          code: 'benefit_no_config',
          message: `Freigrenze für ${month.from.slice(0, 4)} fehlt.`,
        },
      ],
    }
  }
  if (amountCents > limitCents) {
    return {
      ...base,
      status: 'taxable',
      ...components(amountCents, minijobCents(benefits)),
      warnings: [
        {
          code: 'benefit_limit_exceeded',
          message: 'Freigrenze überschritten - ganzer Betrag steuerpflichtig',
        },
      ],
    }
  }
  if (taxable) {
    return {
      ...base,
      status: 'taxable',
      ...components(amountCents, minijobCents(benefits)),
    }
  }
  if (unconfirmedCents > 0) {
    return {
      ...base,
      status: 'open',
      ...components(null, minijobCents(unconfirmed) === 0 ? 0 : null),
      variants: {
        ifFree: components(0, 0),
        ifTaxable: components(unconfirmedCents, minijobCents(unconfirmed)),
      },
      warnings: [
        {
          code: 'benefit_unconfirmed',
          message:
            'Steuerfreiheit offen. Die Bestätigung vom Steuerberater fehlt.',
        },
      ],
    }
  }
  return { ...base, status: 'free', ...components(0, 0) }
}

/** Vergleicht den Stundensatz unmittelbar vor und ab dem neuen Vertragsstand. */
function salaryConversionWarning(
  contracts,
  contract,
  wages,
  { previousDate = addDays(contract.validFrom, -1), previousWages = wages } = {}
) {
  const previous = contractAt(contracts, previousDate)
  if (!previous || (contract.benefitCents ?? 0) <= (previous.benefitCents ?? 0))
    return null
  const before = hourlyRateAt(previous, previousDate, previousWages)
  const after = hourlyRateAt(contract, contract.validFrom, wages)
  return before !== null && after !== null && after < before
    ? {
        code: 'salary_conversion',
        message: 'Gehaltsumwandlung - der Gutschein wäre steuerpflichtig',
      }
    : null
}

/** Monatsbetrag am letzten beschäftigten Tag, unabhängig von der Anzahl der Tage. */
function monthBenefits(
  month,
  employee,
  wages,
  override,
  {
    countedTo,
    params = lohnParameter(Number(month.from.slice(0, 4))),
    payroll = false,
    benefitConversion,
  } = {}
) {
  const employmentMonth = {
    ...month,
    entryDate: employee.entryDate,
    exitDate: employee.exitDate,
    active: employee.active,
    deactivatedOn: employee.deactivatedOn,
  }
  const contracts = employee.contracts ?? [
    { ...employee, validFrom: employee.entryDate ?? month.from },
  ]
  const meal = mealBenefit(
    employmentMonth,
    contracts,
    params,
    override,
    countedTo,
    payroll
  )
  const { terms } = employedTermsInMonth(employmentMonth, contracts)
  const grantAt = (contract) => ({
    amountCents: override?.benefitCents ?? contract?.benefitCents ?? 0,
    confirmed: Boolean(contract?.benefitConfirmed),
    minijob: contract?.employmentType === 'minijob',
    kind: contract?.benefitKind ?? null,
  })
  const contract = terms.at(-1)
  const grant = grantAt(contract)
  const checkGrant = (value) =>
    benefitCheck(month, [value], params, {
      taxable: Boolean(benefitConversion),
    })
  const benefit = checkGrant(grant)
  if (payroll && contract === null && override?.benefitCents == null) {
    return {
      meal,
      minijobVoucher: null,
      benefit: {
        ...benefit,
        ...benefitComponents(null, null, null),
        status: 'no-contract',
        amountCents: null,
        kind: null,
      },
    }
  }
  let minijobVoucher = grant.minijob
  if (employmentExitOpen(month.from, employee)) {
    // Der Audit-Tag ersetzt kein Austrittsdatum. Ohne Abweichung ist auch
    // möglich, dass in diesem Monat kein Sachbezug mehr gewährt wurde.
    const possibleTerms = new Set(terms)
    if (override?.benefitCents == null) possibleTerms.add(null)
    const possible = Array.from(possibleTerms, (term) => {
      const candidate = grantAt(term)
      return {
        ...checkGrant(candidate),
        kind: candidate.kind,
        minijob: candidate.minijob,
      }
    })
    const agrees = (key, value) =>
      possible.every((candidate) => candidate[key] === value)
    const agreed = (key, value) => (agrees(key, value) ? value : null)
    minijobVoucher = agreed('minijob', grant.minijob)
    if (
      !agrees('amountCents', benefit.amountCents) ||
      !agrees('status', benefit.status) ||
      !agrees('minijobCents', benefit.minijobCents)
    ) {
      const warnings = benefit.warnings.filter(({ code }) =>
        possible.every((candidate) =>
          candidate.warnings.some((warning) => warning.code === code)
        )
      )
      const amountCents = agreed('amountCents', benefit.amountCents)
      return {
        meal,
        minijobVoucher,
        benefit: {
          status: 'no-exit',
          amountCents,
          ...benefitComponents(
            amountCents,
            agreed('taxableCents', benefit.taxableCents),
            agreed('minijobCents', benefit.minijobCents)
          ),
          limitCents: benefit.limitCents,
          kind: agreed('kind', grant.kind),
          warnings: [
            ...warnings,
            {
              code: 'benefit_no_exit',
              message:
                'Für den monatlichen Sachbezug fehlt das Austrittsdatum.',
            },
          ],
        },
      }
    }
  }
  const conversion =
    benefitConversion ??
    (grant.amountCents > 0 && contract
      ? salaryConversionWarning(contracts, contract, wages)
      : null)
  return {
    meal,
    minijobVoucher,
    benefit: {
      ...benefit,
      kind: grant.kind,
      warnings: conversion
        ? [...benefit.warnings, conversion]
        : benefit.warnings,
    },
  }
}

/** Netto enthält den Sachbezug bereits. Abzüge und Sachbezüge mindern die Auszahlung. */
function payoutFromNet({
  netCents,
  mealCents,
  benefitCents,
  deductionsCents = 0,
}) {
  if (
    [netCents, mealCents, benefitCents, deductionsCents].some(
      (amount) => amount == null
    )
  ) {
    return { payoutCents: null }
  }
  return { payoutCents: netCents - mealCents - benefitCents - deductionsCents }
}

const SURCHARGE_KINDS = Object.freeze([
  'nacht',
  'nacht_0_4',
  'sonntag',
  'feiertag',
  'feiertag_hoch',
])
const SURCHARGE_BUCKETS = {
  nacht: 'estg_night_25',
  nacht_0_4: 'estg_night_40',
  sonntag: 'estg_sunday_50',
  feiertag: 'estg_holiday_125',
  feiertag_hoch: 'estg_holiday_150',
}
const DAY_MINUTES = 24 * 60
const ARBZG_NIGHT = [22 * 60, 5 * 60]
const ARBZG_NIGHT_WORK_MINUTES = 2 * 60
const NIGHT_WORK_MESSAGE =
  'Ausgleich für Nachtarbeit geregelt? Zuschlag oder freie Tage (§ 6 Abs. 5 ArbZG)'

function inWindow(minute, from, to) {
  if (from === to) return true
  return from < to
    ? minute >= from && minute < to
    : minute >= from || minute < to
}

function windowParts(from, to, boundaries) {
  const cuts = [...new Set(boundaries)]
    .filter((cut) => from < cut && cut < to)
    .sort((a, b) => a - b)
  const ends = [...cuts, to]
  return ends.map((end, index) => [index ? ends[index - 1] : from, end])
}

function holidayKind(day, minute, windows) {
  const md = day.date.slice(5)
  const eve = minute >= windows.eveFromHour * 60
  if (
    windows.specialFullDays.includes(md) ||
    (eve && md === windows.specialHolidayEve)
  )
    return 'feiertag_hoch'
  if (day.holidayName || (eve && md === windows.holidayEve)) return 'feiertag'
  return day.weekday === 7 ? 'sonntag' : null
}

function calendarSurcharge(day, previous, minute, followUntil, windows) {
  const current = holidayKind(day, minute, windows)
  const carried =
    previous && minute < followUntil
      ? holidayKind(previous, DAY_MINUTES - 1, windows)
      : null
  return (
    ['feiertag_hoch', 'feiertag', 'sonntag'].find(
      (kind) => kind === current || kind === carried
    ) ?? null
  )
}

function taxNight(segment, minute, followUntil, nightRule) {
  if (segment.startedPreviousDay && minute < followUntil)
    return SURCHARGE_BUCKETS.nacht_0_4
  if (ruleMatches(nightRule, segment, minute)) return SURCHARGE_BUCKETS.nacht
  return null
}

/** Gearbeitete Abschnitte mit konstantem Zeitfenster, nach Kalendertag. */
function shiftSegments(shift, getDayInfo, reportNightAt) {
  // vacation.core lädt die Lohnfunktionen für die Stundenübersicht.
  // Erst beim Aufruf laden, damit beide Module vollständig initialisiert sind.
  const vacation = require('./vacation.core')
  const lookup = getDayInfo ?? vacation.dayInfo
  const previous = lookup(shift.date)
  return vacation.shiftWorkIntervals(shift).flatMap((part) => {
    const { date, startedPreviousDay } = part
    const day = startedPreviousDay ? lookup(date) : previous
    const config = lohnParameter(Number(date.slice(0, 4)))?.zuschlaege3b
    const windows = config ?? SURCHARGE_CALENDAR_WINDOWS
    const followUntil = windows.afterMidnightUntilHour * 60
    const precedingDay = startedPreviousDay ? previous : null
    // Die Stundenmeldung zählt die Zeitfenster auch ohne Jahreswerte für Lohn
    // und Steuer. Ihr 25-%-Fenster kann vom steuerlichen Fenster abweichen.
    const taxFollowUntil =
      (config?.nightAfterMidnight.untilHour ??
        (reportNightAt ? windows.afterMidnightUntilHour : 0)) * 60
    const nightRule = reportNightAt
      ? reportNightAt(date)
      : config && {
          from: config.night.fromHour * 60,
          to: config.night.untilHour * 60,
        }
    const boundaries = [
      ...ARBZG_NIGHT,
      followUntil,
      windows.eveFromHour * 60,
      taxFollowUntil,
      ...(nightRule ? [nightRule.from, nightRule.to] : []),
    ]
    return windowParts(part.from, part.to, boundaries).map(([from, to]) => {
      const calendarKind = calendarSurcharge(
        day,
        precedingDay,
        from,
        followUntil,
        windows
      )
      return {
        date,
        from,
        to,
        minutes: to - from,
        startedPreviousDay,
        calendarKind,
        taxNight: taxNight(part, from, taxFollowUntil, nightRule),
        taxDay:
          config || reportNightAt
            ? SURCHARGE_BUCKETS[calendarKind] ?? null
            : null,
        arbzgNight: inWindow(from, ...ARBZG_NIGHT),
      }
    })
  })
}

function windowMinutes(segments, configured) {
  const minutes = Object.fromEntries(
    Object.values(SURCHARGE_BUCKETS).map((bucket) => [
      bucket,
      configured ? 0 : null,
    ])
  )
  minutes.arbzg_night = 0
  for (const segment of segments) {
    if (segment.arbzgNight) minutes.arbzg_night += segment.minutes
    if (!configured) continue
    if (segment.taxNight) minutes[segment.taxNight] += segment.minutes
    if (segment.taxDay) minutes[segment.taxDay] += segment.minutes
  }
  return minutes
}

function shiftWindowMinutes(shift, getDayInfo) {
  const segments = shiftSegments(shift, getDayInfo)
  const configured = [
    shift.date,
    ...segments.map((segment) => segment.date),
  ].every((date) => lohnParameter(Number(date.slice(0, 4)))?.zuschlaege3b)
  return windowMinutes(segments, configured)
}

function proposedSurchargeRules(validFrom) {
  const config = lohnParameter(Number(validFrom.slice(0, 4)))?.zuschlaege3b
  if (!config) return null
  const time = (hour) => `${String(hour).padStart(2, '0')}:00`
  return [
    [
      'nacht',
      time(config.night.fromHour),
      time(config.night.untilHour),
      config.night.rate,
    ],
    [
      'nacht_0_4',
      time(0),
      time(config.nightAfterMidnight.untilHour),
      config.nightAfterMidnight.rate,
    ],
    ['sonntag', null, null, config.sundayRate],
    ['feiertag', null, null, config.holidayRate],
    ['feiertag_hoch', null, null, config.specialHolidayRate],
  ].map(([kind, fromTime, toTime, rate]) => ({
    kind,
    fromTime,
    toTime,
    validFrom,
    percent: rate / RATE_UNITS_PER_PERCENT,
    requiresStartBeforeMidnight: kind === 'nacht_0_4',
  }))
}

function surchargeRulesAt(rules, date) {
  const { timeToMinutes } = require('./vacation.core')
  return Object.fromEntries(
    SURCHARGE_KINDS.flatMap((kind) => {
      const rule = contractAt(
        rules.filter((row) => row.kind === kind),
        date
      )
      if (!rule) return []
      const allDay = !rule.fromTime || !rule.toTime
      return [
        [
          kind,
          {
            from: allDay ? 0 : timeToMinutes(rule.fromTime),
            to: allDay ? 0 : timeToMinutes(rule.toTime),
            rate: percentToRate(rule.percent),
            requiresStartBeforeMidnight: rule.requiresStartBeforeMidnight,
          },
        ],
      ]
    })
  )
}

function ruleMatches(rule, segment, minute) {
  return (
    rule &&
    (!rule.requiresStartBeforeMidnight || segment.startedPreviousDay) &&
    inWindow(minute, rule.from, rule.to)
  )
}

function paidSegments(segment, rules) {
  const boundaries = Object.values(rules).flatMap((rule) => [
    rule.from,
    rule.to,
  ])
  return windowParts(segment.from, segment.to, boundaries).map(([from, to]) => {
    const increasedNight =
      ruleMatches(rules.nacht_0_4, segment, from) && rules.nacht_0_4.rate > 0
    const night = increasedNight
      ? rules.nacht_0_4.rate
      : ruleMatches(rules.nacht, segment, from)
      ? rules.nacht.rate
      : 0
    const dayRule = rules[segment.calendarKind]
    return {
      ...segment,
      from,
      minutes: to - from,
      night,
      nightKind: increasedNight ? 'nacht_0_4' : 'nacht',
      day: ruleMatches(dayRule, segment, from) ? dayRule.rate : 0,
    }
  })
}

/** Stundengrundlohn als Cent-Bruch, damit die Monatszulage vor der Summe ungerundet bleibt. */
function surchargeBaseAt(employee, date, wages) {
  const hourly = hourlyRateAt(employee, date, wages)
  const terms = termsAt(employee, date)
  const monthly = responsibilityAt(terms, date, wages)?.centsPerMonth ?? 0
  const weekly = Math.round(Number(terms?.weeklyHours) * 100)
  // R 3b Abs. 2 LStR: Wochenstunden × 4,35. Beide Faktoren sind mit 100 skaliert.
  const denominator = weekly > 0 ? BigInt(weekly) * 435n : 1n
  return {
    numerator:
      hourly === null
        ? null
        : BigInt(hourly) * denominator +
          (weekly > 0 ? BigInt(monthly) * 10000n : 0n),
    denominator,
    hourlyOnly: !(weekly > 0),
  }
}

function limitedBase(base, cap) {
  const limit = BigInt(cap) * base.denominator
  return base.numerator < limit ? base.numerator : limit
}

function exemptSurcharge(segment, base, cappedBase, config) {
  const night = {
    [SURCHARGE_BUCKETS.nacht]: config.night.rate,
    [SURCHARGE_BUCKETS.nacht_0_4]: config.nightAfterMidnight.rate,
  }
  const day = {
    [SURCHARGE_BUCKETS.sonntag]: config.sundayRate,
    [SURCHARGE_BUCKETS.feiertag]: config.holidayRate,
    [SURCHARGE_BUCKETS.feiertag_hoch]: config.specialHolidayRate,
  }
  const exempt = (paidRate, statutoryRate) => {
    const paid = base * BigInt(paidRate)
    const limit = cappedBase * BigInt(statutoryRate ?? 0)
    return paid < limit ? paid : limit
  }
  return (
    exempt(segment.night, night[segment.taxNight]) +
    exempt(segment.day, day[segment.taxDay])
  )
}

function surchargeAmounts(
  parts,
  config,
  missingProfile = false,
  scale = { numerator: 1n, denominator: 1n }
) {
  const groups = new Map()
  const ruleMinutes = Object.fromEntries(
    SURCHARGE_KINDS.map((kind) => [kind, missingProfile ? null : 0])
  )
  let missingWage = false
  let hourlyOnly = false
  for (const { segment, base } of parts) {
    if (!missingProfile) {
      if (segment.night) ruleMinutes[segment.nightKind] += segment.minutes
      if (segment.day) ruleMinutes[segment.calendarKind] += segment.minutes
    }
    if (segment.night + segment.day === 0) continue
    if (base.numerator === null) {
      missingWage = true
      continue
    }
    hourlyOnly ||= base.hourlyOnly
    const minutes = BigInt(segment.minutes)
    const contractual =
      minutes * base.numerator * BigInt(segment.night + segment.day)
    const taxFree = config
      ? minutes *
        exemptSurcharge(
          segment,
          base.numerator,
          limitedBase(base, config.taxHourlyLimitCents),
          config
        )
      : 0n
    const svFree = config
      ? minutes *
        exemptSurcharge(
          segment,
          base.numerator,
          limitedBase(
            base,
            Math.min(config.taxHourlyLimitCents, config.svHourlyLimitCents)
          ),
          config
        )
      : 0n
    const totals = groups.get(base.denominator) ?? [0n, 0n, 0n, 0n, 0n]
    const amounts = [
      contractual,
      taxFree,
      svFree,
      contractual - taxFree,
      contractual - svFree,
    ]
    groups.set(
      base.denominator,
      totals.map((sum, index) => sum + amounts[index])
    )
  }
  // Im Monat können unterschiedliche Wochenstunden und damit Nenner gelten.
  // Vor der Rundung je Ergebnisposten alle Brüche exakt addieren.
  let denominator = 1n
  let totals = [0n, 0n, 0n, 0n, 0n]
  for (const [divisor, amounts] of groups) {
    totals = totals.map(
      (sum, index) => sum * divisor + amounts[index] * denominator
    )
    denominator *= divisor
  }
  const [contractual, taxFree, svFree, taxable, svLiable] = totals.map((sum) =>
    roundRatio(
      sum * scale.numerator,
      denominator * 60n * RATE_SCALE * scale.denominator
    )
  )
  const contractStatus = missingProfile
    ? 'no-profile'
    : missingWage
    ? 'no-wage'
    : 'ok'
  const taxStatus = config ? contractStatus : 'no-config'
  return {
    projected: true,
    contractStatus,
    taxStatus,
    hourlyOnly,
    ruleMinutes,
    contractualCents: contractStatus === 'ok' ? contractual : null,
    taxFreeCents: taxStatus === 'ok' ? taxFree : null,
    svFreeCents: taxStatus === 'ok' ? svFree : null,
    taxableCents: taxStatus === 'ok' ? taxable : null,
    svLiableCents: taxStatus === 'ok' ? svLiable : null,
  }
}

/** Aufteilung für Abschnitte eines Abrechnungsjahrs und einen Stundensatz in Cent. */
function surchargeSplit(segments, rules, baseRate, params, scale) {
  const base =
    typeof baseRate === 'object' && baseRate !== null
      ? baseRate
      : {
          numerator: baseRate == null ? null : BigInt(baseRate),
          denominator: 1n,
          hourlyOnly: false,
        }
  return surchargeAmounts(
    segments.flatMap((segment) =>
      paidSegments(segment, surchargeRulesAt(rules, segment.date)).map(
        (part) => ({ segment: part, base })
      )
    ),
    params?.zuschlaege3b,
    false,
    scale
  )
}

/** Monatsprognose auf Planbasis, mit Regel und Vertrag vom Datum der Minute. */
function monthWindowMinutes({
  employee,
  shifts,
  month,
  profiles = [],
  wages,
  getDayInfo,
  payroll = false,
  detail = false,
  scale,
  params = lohnParameter(Number(month.from.slice(0, 4))),
}) {
  const { minutesToTime } = require('./vacation.core')
  const config = params?.zuschlaege3b
  const parts = []
  const segments = []
  const warnings = []
  const byDate = new Map()
  const nightWithoutSurcharge = []
  const paidWindows = new Map()
  const firstPossibleShift = addDays(month.from, -1)
  let missingProfile = false
  for (const shift of shifts) {
    if (
      shift.employeeId !== employee.id ||
      shift.date < firstPossibleShift ||
      shift.date > month.to
    )
      continue
    // Arbeit als Inhaber (unbezahlt) hat weder Zuschläge noch ArbZG-Hinweise;
    // wie beim Lohn zählt der Kalendertag der Minuten.
    const worked = shiftSegments(shift, getDayInfo).filter(
      ({ date }) => !unpaidAt(employee, date)
    )
    const nightMinutes = worked.reduce(
      (sum, part) => sum + (part.arbzgNight ? part.minutes : 0),
      0
    )
    const nightWork = nightMinutes > ARBZG_NIGHT_WORK_MINUTES
    let missingNightProfile = false
    let uncoveredNightMinutes = 0
    let partialNight = false
    for (const segment of worked) {
      const { date } = segment
      if (date < month.from || date > month.to) continue
      segments.push(segment)
      if (!byDate.has(date)) {
        const terms = termsAt(employee, date)
        const profileId = terms?.surchargeProfileId
        const profile = profiles.find((row) => row.id === profileId)
        const rules = surchargeRulesAt(profile?.rules ?? [], date)
        byDate.set(date, {
          rules,
          profileMissing: profileId != null && !profile,
          minijob:
            terms?.employmentType === 'minijob' &&
            withinEmployment(date, employee.entryDate, employee.exitDate),
          base: surchargeBaseAt(employee, date, wages),
        })
      }
      const { rules, base, minijob, profileMissing } = byDate.get(date)
      if (Object.keys(rules).length === 0) {
        // In der Abrechnung ist ohne zugewiesene Regel kein Zuschlag vereinbart.
        // Ein Verweis auf ein fehlendes Profil hält die Beträge offen.
        missingProfile ||= !payroll || profileMissing
        missingNightProfile ||= nightWork && segment.arbzgNight
        if (payroll && segment.arbzgNight)
          uncoveredNightMinutes += segment.minutes
        continue
      }
      for (const part of paidSegments(segment, rules)) {
        if (payroll && part.arbzgNight && !part.night)
          uncoveredNightMinutes += part.minutes
        partialNight ||=
          config &&
          part.nightKind === 'nacht_0_4' &&
          !part.startedPreviousDay &&
          part.taxNight === SURCHARGE_BUCKETS.nacht &&
          part.from < config.nightAfterMidnight.untilHour * 60 &&
          part.night === config.nightAfterMidnight.rate &&
          part.night > config.night.rate
        parts.push({ segment: part, base, minijob })
        if (detail) {
          for (const [kind, rate] of [
            [part.nightKind, part.night],
            [part.calendarKind, part.day],
          ]) {
            if (!rate) continue
            const { from, to } = rules[kind]
            const hourlyBaseCents =
              base.numerator === null
                ? null
                : Number(base.numerator) / Number(base.denominator)
            const key = JSON.stringify([kind, from, to, rate, hourlyBaseCents])
            const existing = paidWindows.get(key)
            if (existing) existing.minutes += part.minutes
            else {
              paidWindows.set(key, {
                kind,
                fromTime: from === to ? null : minutesToTime(from),
                toTime: from === to ? null : minutesToTime(to),
                percent: rate / RATE_UNITS_PER_PERCENT,
                hourlyBaseCents,
                minutes: part.minutes,
              })
            }
          }
        }
      }
    }
    if (missingNightProfile)
      warnings.push({
        code: 'night_work_without_profile',
        date: shift.date,
        shiftId: shift.id,
        message: NIGHT_WORK_MESSAGE,
      })
    if (payroll && nightWork && uncoveredNightMinutes > 0) {
      nightWithoutSurcharge.push({
        code: 'night_work_without_profile',
        date: shift.date,
        shiftId: shift.id,
        minutes: nightMinutes,
        uncoveredMinutes: uncoveredNightMinutes,
        message: NIGHT_WORK_MESSAGE,
      })
    }
    if (partialNight)
      warnings.push({
        code: 'night_start_not_before_midnight',
        date: shift.date,
        shiftId: shift.id,
        message:
          'Beginn vor 0 Uhr nicht erfasst - 40 % nur teilweise steuerfrei',
      })
  }
  // Minijob-Tage ohne Profil zahlen keinen Zuschlag: sie tragen 0 bei, nicht „offen“.
  const minijobParts = parts.filter(
    (part) => part.minijob && part.segment.night + part.segment.day > 0
  )
  const amounts = surchargeAmounts(parts, config, missingProfile, scale)
  const minutes = windowMinutes(segments, Boolean(config))
  const scaledMinutes = (value) =>
    value === null || !scale
      ? value
      : roundRatio(BigInt(value) * scale.numerator, scale.denominator)
  return {
    ...amounts,
    ruleMinutes: Object.fromEntries(
      Object.entries(amounts.ruleMinutes).map(([key, value]) => [
        key,
        scaledMinutes(value),
      ])
    ),
    minijobSvLiableCents: minijobParts.length
      ? surchargeAmounts(minijobParts, config, false, scale).svLiableCents
      : 0,
    minutes: Object.fromEntries(
      Object.entries(minutes).map(([key, value]) => [key, scaledMinutes(value)])
    ),
    warnings,
    ...(payroll ? { nightWithoutSurcharge } : {}),
    ...(detail ? { paidWindows: [...paidWindows.values()] } : {}),
  }
}

function isNightWork(segments) {
  return (
    segments.reduce(
      (sum, part) => sum + (part.arbzgNight ? part.minutes : 0),
      0
    ) > ARBZG_NIGHT_WORK_MINUTES
  )
}

const NIGHT_WORK_NOTICE =
  'Nachtarbeitnehmer haben nach § 6 Abs. 5 ArbZG Anspruch auf einen Zuschlag oder bezahlte freie Tage.'
const SINGLE_NIGHT_WORK_NOTICE =
  'Bitte prüfe, ob die Nachtarbeit regelmäßig anfällt (§ 6 Abs. 5 ArbZG).'

/**
 * Monatsmeldung je Beschäftigtem. Die Plan-Minuten sind die Quelle für alle
 * Ausgaben. TASK-074 kann hier die abgeschlossenen Ist-Buckets übernehmen.
 */
function monthHoursReport({
  month,
  employee,
  contracts = employee.contracts ?? [],
  shifts = [],
  absences = [],
  days = [],
  rules = [],
  closedWeekdays,
}) {
  const vacation = require('./vacation.core')
  const period =
    typeof month === 'string' ? vacation.monthOf(`${month}-01`) : month
  const calendar = new Map(days.map((day) => [day.date, day]))
  const byDate = new Map()
  const nightAt = (date) => {
    if (!byDate.has(date)) {
      const profileId = contractAt(contracts, date)?.surchargeProfileId
      byDate.set(
        date,
        profileId == null
          ? {
              from: DEFAULT_NIGHT_WINDOW.fromHour * 60,
              to: DEFAULT_NIGHT_WINDOW.untilHour * 60,
            }
          : surchargeRulesAt(
              rules.find((profile) => profile.id === profileId)?.rules ?? [],
              date
            ).nacht ?? null
      )
    }
    return byDate.get(date)
  }
  const segments = []
  let nightWorkShifts = 0
  for (const shift of shifts) {
    if (shift.employeeId !== employee.id) continue
    const worked = shiftSegments(
      shift,
      (date) => calendar.get(date) ?? vacation.dayInfo(date, closedWeekdays),
      nightAt
    )
    // Arbeit als Inhaber (unbezahlt, TASK-091) gehört nicht in die Meldung;
    // wie beim Lohn zählt der Kalendertag der Minuten.
    const inMonth = worked.filter(
      ({ date }) =>
        period.from <= date &&
        date <= period.to &&
        !unpaidAt({ contracts }, date)
    )
    segments.push(...inMonth)
    if (inMonth.some((part) => part.arbzgNight) && isNightWork(worked))
      nightWorkShifts++
  }
  const workedDates = new Set(segments.map(({ date }) => date))
  const notReported = new Set([
    ...workedDates,
    ...listDates(period.from, period.to).filter((date) =>
      unpaidAt({ contracts }, date)
    ),
  ])
  const windows = new Map()
  for (const date of workedDates) {
    const rule = nightAt(date)
    const window = rule
      ? rule.requiresStartBeforeMidnight
        ? [rule.from, rule.to, true]
        : [rule.from, rule.to]
      : null
    windows.set(JSON.stringify(window), window)
  }
  const nightWindows = [...windows.keys()].sort().map((key) => windows.get(key))
  let minutes = null
  if (segments.length) {
    const { arbzg_night: _arbzgNight, ...buckets } = windowMinutes(
      segments,
      true
    )
    if (windows.has('null')) buckets.estg_night_25 = null
    minutes = {
      base: segments.reduce((sum, part) => sum + part.minutes, 0),
      ...buckets,
    }
  }
  const { terms } = employedTermsInMonth(
    { ...period, entryDate: employee.entryDate, exitDate: employee.exitDate },
    contracts
  )
  const breakfast = terms.some((contract) => contractMeals(contract).breakfast)
    ? true
    : terms.length && terms.every(Boolean)
    ? false
    : null
  const absenceTotals = { urlaub: 0, abwesend: 0 }
  const absenceConflicts = []
  for (const absence of absences) {
    if (
      absence.employeeId !== employee.id ||
      !Object.hasOwn(absenceTotals, absence.type)
    )
      continue
    absenceTotals[absence.type] += vacation.absenceDays(
      absence,
      closedWeekdays,
      period,
      notReported
    )
    for (const date of workedDates) {
      if (vacation.absenceCovers(absence, date))
        absenceConflicts.push({ date, type: absence.type })
    }
  }
  return {
    source: 'plan',
    minutes,
    hours:
      minutes &&
      Object.fromEntries(
        Object.entries(minutes).map(([key, value]) => [
          key,
          value == null ? null : vacation.round2(value / 60),
        ])
      ),
    nightWindows,
    breakfast,
    vacationDays: absenceTotals.urlaub,
    absentDays: absenceTotals.abwesend,
    absenceConflicts: absenceConflicts.sort(
      (a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type)
    ),
    nightWorkWarning:
      nightWorkShifts > 1
        ? NIGHT_WORK_NOTICE
        : nightWorkShifts === 1
        ? SINGLE_NIGHT_WORK_NOTICE
        : null,
  }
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
  // Inhaber (unbezahlt): kein Lohn, also auch keine Mindestlohnprüfung.
  if (isUnpaidEmploymentType(terms?.employmentType))
    return { status: 'unpaid', limitCents: null, warning: null }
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

/**
 * @typedef {InsuranceProfile & {
 *   taxClass?: number | null, factor?: number | null,
 *   childAllowances?: number | null, churchTax?: boolean | null,
 *   monthlyAllowanceCents?: number | null
 * }} TaxProfile
 * @typedef {object} WageTaxInput
 * @property {number} year
 * @property {number | null} monthlyTaxGrossCents Laufender steuerpflichtiger Monatslohn in ganzen Cent bzw. offen
 * @property {number} [taxDays] Kalendertage eines Teillohnzahlungszeitraums
 * @property {Employment} employment
 * @property {TaxProfile | null} [profile] Steuer- und SV-Merkmale zum Ende des Monats
 * @property {PayrollParameters | null} [params] Vorgabe: Jahresparameter aus lohnParameter
 * @typedef {Pick<InsuranceContext, 'year' | 'estimated' | 'assumptions' | 'missing'>} WageTaxContext
 * @typedef {WageTaxContext & {
 *   status: 'no-config' | 'no-tax-profile' | 'unsupported' | 'open', message: string
 * }} WageTaxUnavailable
 * @typedef {WageTaxContext & {status: 'ok', message?: string, lohnsteuerCents: number | null,
 *   soliCents: number | null, kirchensteuerCents: number | null,
 *   kirchensteuerBaseCents: number | null} & (
 *     {kind: 'pap', papInput: Parameters<typeof lohnsteuer2026>[0] | null} |
 *     {kind: 'pauschal', papInput: null}
 *   )
 * } WageTaxEstimate
 */

/**
 * Schätzt die Abzüge des Arbeitnehmers für laufenden Monatslohn (LZZ = 2).
 * Im Teilmonat gilt LZZ = 4. Laufenden Lohn durch Kalendertage und den
 * Monatsfreibetrag durch 30 teilen, jeweils kaufmännisch auf Cent.
 * Die gerundeten Tagesbeträge des PAP werden mit taxDays multipliziert.
 * Die Steuerklasse, der Faktor (IV), Kinder-, Kirchen- und PV-Merkmale sowie
 * der Monatsfreibetrag gehen direkt in den PAP, siehe Anlage 1, Abschnitt 3.1.
 * PV wird für das Saarland berechnet (PVS = 0). Altersentlastungsbetrag
 * (ALTER1 = 0) und Versorgungsbezüge werden in der Schätzung nicht
 * unterstützt. Die App speichert dafür nach Konzept 4.8 weder Geburtsdatum
 * noch Versorgungsmerkmale. Sonstige Bezüge bleiben bis P12 unberücksichtigt.
 * Bei status 'ok' nennt missing die offenen Merkmale. Unbekannte
 * Kirchensteuerpflicht lässt Kirchensteuer und deren Basis offen.
 * Unbekannte Kinderfreibeträge lassen Soli, Kirchensteuer und deren Basis offen.
 * Offene Beträge sind null.
 * Bei offenen PV-Merkmalen sind alle vier Beträge und papInput null.
 * Der individuell besteuerte Minijob kommt ohne PV-Merkmale aus.
 * Im pauschal besteuerten Minijob sind die Beträge 0 und papInput ist null.
 * Die Steuerklasse wird nur für den PAP benötigt. Die Pauschsteuer des
 * Arbeitgebers steht in employerCost. assumptions nennt verwendete,
 * dokumentierte Vorgaben, etwa 0 bei fehlendem Monatsfreibetrag.
 * Bei no-config, no-tax-profile, unsupported oder offenem Brutto gibt es eine deutsche
 * message und keine Betragsfelder.
 * @param {WageTaxInput} input
 * @returns {WageTaxEstimate | WageTaxUnavailable}
 */
function wageTax({
  year,
  monthlyTaxGrossCents,
  employment,
  profile,
  taxDays,
  params = lohnParameter(year),
}) {
  /** @type {WageTaxContext} */
  const context = { year, estimated: true, assumptions: [], missing: [] }
  const minijob = employment === 'minijob'
  const minijobFlatTax = profile?.minijobFlatTax
  const flatTax = minijob && minijobFlatTax !== false
  if ((!flatTax || !params) && !Object.hasOwn(PAP_BY_YEAR, year)) {
    return {
      ...context,
      status: 'no-config',
      message:
        year >= 2027
          ? `Lohnsteuer ${year} offen – der endgültige Programmablaufplan ${year} ist noch nicht veröffentlicht.`
          : `Lohnsteuer ${year} offen – für dieses Jahr ist kein Programmablaufplan hinterlegt.`,
      missing: ['pap'],
    }
  }
  if (!params) {
    return {
      ...context,
      status: 'no-config',
      message: `Lohnsteuer ${year} offen – die Jahresparameter fehlen.`,
      missing: ['parameter'],
    }
  }

  if (
    !minijob &&
    employment !== 'versicherungspflichtig' &&
    employment !== 'midijob'
  ) {
    return {
      ...context,
      status: 'unsupported',
      message:
        'Für diese Beschäftigungsart ist die Lohnsteuerschätzung noch nicht verfügbar.',
      missing: ['lohnsteuer'],
    }
  }
  if (!minijob && profile?.healthInsurance === 'privat') {
    return {
      ...context,
      status: 'unsupported',
      message:
        'Für privat Versicherte mit versicherungspflichtiger Beschäftigung ist die Lohnsteuerschätzung noch nicht verfügbar.',
      missing: ['lohnsteuer'],
    }
  }
  if (monthlyTaxGrossCents === null) {
    return {
      ...context,
      status: 'open',
      message: 'Das steuerpflichtige Brutto ist offen.',
      missing: ['tax-gross'],
    }
  }
  if (flatTax) {
    requireCents(monthlyTaxGrossCents, 'Der steuerpflichtige Monatslohn')
    if (minijobFlatTax == null)
      context.assumptions.push(MINIJOB_FLAT_TAX_ASSUMPTION)
    return {
      ...context,
      status: 'ok',
      kind: 'pauschal',
      lohnsteuerCents: 0,
      soliCents: 0,
      kirchensteuerCents: 0,
      kirchensteuerBaseCents: 0,
      papInput: null,
    }
  }

  if (profile?.taxClass == null) {
    return {
      ...context,
      status: 'no-tax-profile',
      message: 'Lohnsteuer offen – die Steuerklasse fehlt.',
      missing: ['taxClass'],
    }
  }
  const {
    taxClass,
    factor,
    childAllowances,
    churchTax,
    kvAdditionalRate,
    // Lohnsteuer-Freibetrag (ELStAM), nicht die Monatszulage aus TASK-058.
    monthlyAllowanceCents: taxAllowanceCents,
    rvExemptMinijob,
  } = profile
  if (!Number.isInteger(taxClass) || taxClass < 1 || taxClass > 6) {
    throw new TypeError(
      'Die Steuerklasse muss eine ganze Zahl zwischen 1 und 6 sein.'
    )
  }
  requireCents(monthlyTaxGrossCents, 'Der steuerpflichtige Monatslohn')

  const useFactor = taxClass === 4 && factor != null
  if (
    useFactor &&
    (typeof factor !== 'number' ||
      factor <= 0 ||
      !/^0\.\d{1,3}$/.test(String(factor)))
  ) {
    throw new TypeError(
      'Der Faktor muss zwischen 0,001 und 0,999 liegen und darf höchstens drei Nachkommastellen haben.'
    )
  }
  const allowance = taxAllowanceCents ?? 0
  requireCents(allowance, 'Der monatliche Lohnsteuer-Freibetrag')
  if (
    taxDays !== undefined &&
    (!Number.isInteger(taxDays) || taxDays < 1 || taxDays > 31)
  ) {
    throw new RangeError('Die Kalendertage müssen zwischen 1 und 31 liegen.')
  }
  if (taxAllowanceCents == null)
    context.assumptions.push('Kein Lohnsteuer-Freibetrag eingetragen.')
  if (churchTax == null) context.missing.push('kirchensteuer')
  if (childAllowances == null) context.missing.push('kinderfreibetraege')

  const adjustments = minijob ? null : pvAdjustments(profile, params.sv)
  if (!minijob && adjustments === null) {
    context.missing.push('pv-merkmale')
    return {
      ...context,
      status: 'ok',
      kind: 'pap',
      message:
        'Lohnsteuer offen – die Merkmale für die Pflegeversicherung fehlen.',
      lohnsteuerCents: null,
      soliCents: null,
      kirchensteuerCents: null,
      kirchensteuerBaseCents: null,
      papInput: null,
    }
  }

  const kvRate =
    kvAdditionalRate == null
      ? params.sv.kvAverageAdditionalRate
      : percentToRate(kvAdditionalRate)
  if (kvAdditionalRate == null)
    context.assumptions.push(
      'Durchschnittlicher Zusatzbeitrag zur Krankenversicherung verwendet.'
    )
  if (minijob && rvExemptMinijob == null) {
    context.assumptions.push(
      'Rentenversicherungspflicht im Minijob angenommen.'
    )
  }
  // BMF vom 14.08.2025, Rn. 7, 11 und 16. Der Übergangsbereich ist für den
  // PAP unbeachtlich. Im individuellen Minijob entfallen AV und AN-KV/PV,
  // bei RV-Befreiung auch der RV-Teilbetrag der Vorsorgepauschale.
  // https://lsth.bundesfinanzministerium.de/lsth/2026/B-Anhaenge/Anhang-30a/inhalt.html
  const papInput = {
    LZZ: taxDays === undefined ? 2 : 4,
    RE4:
      taxDays === undefined
        ? monthlyTaxGrossCents
        : roundRatio(BigInt(monthlyTaxGrossCents), BigInt(taxDays)),
    STKL: taxClass,
    af: useFactor ? 1 : 0,
    f: useFactor ? factor : 1,
    ZKF: childAllowances ?? 0,
    R: churchTax ? 1 : 0,
    KVZ: kvRate / RATE_UNITS_PER_PERCENT,
    PVZ: adjustments?.childless ? 1 : 0,
    PVA: adjustments?.discountCount ?? 0,
    PVS: 0,
    PKV: minijob ? 1 : 0,
    PKPV: 0,
    KRV: minijob && rvExemptMinijob ? 1 : 0,
    ALV: minijob ? 1 : 0,
    LZZFREIB:
      taxDays === undefined
        ? allowance
        : roundRatio(BigInt(allowance), BigInt(SV_DAYS_PER_MONTH)),
    ALTER1: 0,
  }
  const { LSTLZZ, SOLZLZZ, BK } = PAP_BY_YEAR[year](papInput)
  // Im PAP 2026 steht LSTLZZ vor der Korrektur um ZKF fest. R steuert nur BK.
  const kirchensteuerBaseCents =
    churchTax == null || childAllowances == null ? null : BK * (taxDays ?? 1)
  // Für die Schätzung bleiben Bruchteile eines Cents außer Ansatz.
  const kirchensteuerCents =
    kirchensteuerBaseCents === null
      ? null
      : Number(
          (BigInt(kirchensteuerBaseCents) *
            BigInt(params.kirchensteuer.saarlandRate)) /
            RATE_SCALE
        )
  return {
    ...context,
    status: 'ok',
    kind: 'pap',
    lohnsteuerCents: LSTLZZ * (taxDays ?? 1),
    soliCents: childAllowances == null ? null : SOLZLZZ * (taxDays ?? 1),
    kirchensteuerCents,
    kirchensteuerBaseCents,
    papInput,
  }
}

module.exports = {
  roundRatio,
  employmentExitOpen,
  MEAL_FIELDS,
  contractMeals,
  mealBenefit,
  benefitCheck,
  monthBenefits,
  salaryConversionWarning,
  payoutFromNet,
  SURCHARGE_KINDS,
  SURCHARGE_BUCKETS,
  surchargeRulesAt,
  surchargeBaseAt,
  surchargeAmounts,
  NIGHT_WORK_MESSAGE,
  shiftSegments,
  shiftWindowMinutes,
  surchargeSplit,
  monthWindowMinutes,
  monthHoursReport,
  proposedSurchargeRules,
  socialInsurance,
  svMonthlyEquivalentCents,
  employerCost,
  wageTax,
  MAX_HOURLY_WAGE_CENTS,
  isWageCents,
  knownWage,
  contractAt,
  taxProfileAt: contractAt,
  termsAt,
  UNPAID_EMPLOYMENT_TYPES,
  isUnpaidEmploymentType,
  unpaidAt,
  paidWindow,
  paidRanges,
  paidPeriodView,
  baseRateAt,
  hourlyRateAt,
  hasMonthlyAllowanceFrom,
  monthlyAllowanceCents,
  minimumWageCheck,
  minimumWageAt,
  minimumWageWarnings,
  wageComparisonAt,
}
