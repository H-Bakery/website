'use strict'

/**
 * @typedef {'manuell' | 'csv' | 'pdf'} StatementSource
 * @typedef {'netto' | 'auszahlung' | 'arbeitgeber'} CheckCode
 * @typedef {'ok' | 'abweichung' | 'nicht-pruefbar'} CheckStatus
 * @typedef {{code: CheckCode, message: string, differenceCents: number, missing: StatementField[]}} StatementCheck
 */

/** Feldnamen, Beschriftungen und Reihenfolge für API und Verwaltung. */
const STATEMENT_FIELDS = /** @type {const} */ ([
  { name: 'hours', label: 'Stunden', group: 'Stunden', required: false },
  {
    name: 'grossCents',
    label: 'Gesamtbrutto',
    group: 'Bezüge',
    required: true,
  },
  {
    name: 'taxGrossCents',
    label: 'Steuerbrutto',
    group: 'Bezüge',
    required: false,
  },
  {
    name: 'svGrossCents',
    label: 'SV-Brutto',
    group: 'Bezüge',
    required: false,
  },
  {
    name: 'taxFreeSurchargesCents',
    label: 'Steuerfreie Zuschläge',
    group: 'Bezüge',
    required: false,
  },
  {
    name: 'mealBenefitCents',
    label: 'Sachbezug Verpflegung',
    group: 'Bezüge',
    required: false,
  },
  {
    name: 'benefitCents',
    label: 'Sachbezug mit Freigrenze',
    group: 'Bezüge',
    required: false,
  },
  {
    name: 'lohnsteuerCents',
    label: 'Lohnsteuer',
    group: 'Steuern',
    required: false,
  },
  {
    name: 'soliCents',
    label: 'Solidaritätszuschlag',
    group: 'Steuern',
    required: false,
  },
  {
    name: 'kirchensteuerCents',
    label: 'Kirchensteuer',
    group: 'Steuern',
    required: false,
  },
  {
    name: 'kvAnCents',
    label: 'Krankenversicherung (AN)',
    group: 'SV Arbeitnehmer',
    required: false,
  },
  {
    name: 'rvAnCents',
    label: 'Rentenversicherung (AN)',
    group: 'SV Arbeitnehmer',
    required: false,
  },
  {
    name: 'avAnCents',
    label: 'Arbeitslosenversicherung (AN)',
    group: 'SV Arbeitnehmer',
    required: false,
  },
  {
    name: 'pvAnCents',
    label: 'Pflegeversicherung (AN)',
    group: 'SV Arbeitnehmer',
    required: false,
  },
  {
    name: 'netCents',
    label: 'Netto',
    group: 'Netto/Auszahlung',
    required: true,
  },
  {
    name: 'deductionsCents',
    label: 'Sonstige Abzüge',
    group: 'Netto/Auszahlung',
    required: false,
  },
  {
    name: 'payoutCents',
    label: 'Auszahlung',
    group: 'Netto/Auszahlung',
    required: true,
  },
  {
    name: 'kvAgCents',
    label: 'Krankenversicherung (AG)',
    group: 'Arbeitgeber',
    required: false,
  },
  {
    name: 'rvAgCents',
    label: 'Rentenversicherung (AG)',
    group: 'Arbeitgeber',
    required: false,
  },
  {
    name: 'avAgCents',
    label: 'Arbeitslosenversicherung (AG)',
    group: 'Arbeitgeber',
    required: false,
  },
  {
    name: 'pvAgCents',
    label: 'Pflegeversicherung (AG)',
    group: 'Arbeitgeber',
    required: false,
  },
  {
    name: 'leviesCents',
    label: 'Umlagen',
    group: 'Arbeitgeber',
    required: false,
  },
  {
    name: 'flatRateCents',
    label: 'Minijob-Pauschalen',
    group: 'Arbeitgeber',
    required: false,
  },
  {
    name: 'employerTotalCents',
    label: 'Arbeitgeberanteile gesamt',
    group: 'Arbeitgeber',
    required: false,
  },
])

/**
 * @typedef {(typeof STATEMENT_FIELDS)[number]['name']} StatementField
 * @typedef {Record<StatementField, number | null>} StatementValues
 * @typedef {Partial<Record<StatementField | 'body', string>>} StatementErrors
 * @typedef {{cents: number | null, missing: StatementField[]}} StatementSum
 */

const MAX_CENTS = 10_000_000
const MAX_HOURS = 744
const NET_TOLERANCE_CENTS = 100
const PAYOUT_TOLERANCE_CENTS = 0
const EMPLOYER_TOLERANCE_CENTS = 0

const labels = new Map(STATEMENT_FIELDS.map(({ name, label }) => [name, label]))
/** @type {StatementField[]} */
const taxes = ['lohnsteuerCents', 'soliCents', 'kirchensteuerCents']
/** @type {StatementField[]} */
const employeeSv = ['kvAnCents', 'rvAnCents', 'avAnCents', 'pvAnCents']
/** @type {StatementField[]} */
const employerParts = [
  'kvAgCents',
  'rvAgCents',
  'avAgCents',
  'pvAgCents',
  'leviesCents',
  'flatRateCents',
]
/** @type {StatementField[]} */
const payoutDeductions = ['mealBenefitCents', 'benefitCents', 'deductionsCents']

/**
 * @param {unknown} input
 * @param {StatementSource} [source] Vom Aufrufer festgelegt, unabhängig vom Body.
 * @returns {{ok: true, value: StatementValues} | {ok: false, errors: StatementErrors}}
 */
function normalizeStatement(input, source = 'manuell') {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      ok: false,
      errors: { body: 'Bitte gib die Abrechnung als JSON-Objekt an.' },
    }
  }
  const body = /** @type {Record<string, unknown>} */ (input)
  const value = /** @type {StatementValues} */ ({})
  /** @type {StatementErrors} */
  const errors = {}
  for (const { name, label, required } of STATEMENT_FIELDS) {
    const raw = body[name]
    if (raw == null || (typeof raw === 'string' && raw.trim() === '')) {
      value[name] = null
      if (required && source === 'manuell') errors[name] = `${label} fehlt.`
      continue
    }
    if (name === 'hours') {
      if (
        typeof raw !== 'number' ||
        raw < 0 ||
        raw > MAX_HOURS ||
        Math.round(raw * 100) / 100 !== raw
      ) {
        errors[
          name
        ] = `Bitte gib 0 bis ${MAX_HOURS} Stunden mit höchstens zwei Nachkommastellen an.`
        continue
      }
    } else {
      const min = name === 'deductionsCents' ? -MAX_CENTS : 0
      if (
        typeof raw !== 'number' ||
        !Number.isInteger(raw) ||
        raw < min ||
        raw > MAX_CENTS
      ) {
        errors[name] = 'Bitte gib einen zulässigen Betrag in ganzen Cent an.'
        continue
      }
    }
    value[name] = raw === 0 ? 0 : raw
  }
  return Object.keys(errors).length
    ? { ok: false, errors }
    : { ok: true, value }
}

/**
 * @param {Partial<StatementValues>} statement
 * @param {StatementField[]} fields
 * @returns {StatementSum}
 */
function sum(statement, fields) {
  let cents = null
  /** @type {StatementField[]} */
  const missing = []
  for (const field of fields) {
    const value = statement[field]
    if (value == null) missing.push(field)
    else cents = (cents ?? 0) + value
  }
  return { cents, missing }
}

const euro = new Intl.NumberFormat('de-DE', {
  style: 'currency',
  currency: 'EUR',
})

/** @param {Partial<StatementValues> | null} statement */
function statementChecks(statement) {
  /** @type {StatementCheck[]} */
  const checks = []
  /** @type {Record<CheckCode, CheckStatus>} */
  const checkStatuses = {
    netto: 'nicht-pruefbar',
    auszahlung: 'nicht-pruefbar',
    arbeitgeber: 'nicht-pruefbar',
  }
  if (!statement) return { checks, checkStatuses }
  const values = statement

  /**
   * @param {CheckCode} code
   * @param {StatementField} reported
   * @param {string} formula
   * @param {number} tolerance
   * @param {StatementField[]} parts
   * @param {StatementField} [base]
   */
  function compare(code, reported, formula, tolerance, parts, base) {
    const actual = values[reported]
    const start = base ? values[base] : 0
    if (actual == null || start == null) return

    const { cents, missing } = sum(values, parts)
    const expected = base ? start - (cents ?? 0) : cents ?? 0
    const differenceCents = actual - expected
    if (Math.abs(differenceCents) <= tolerance) {
      checkStatuses[code] = 'ok'
      return
    }

    checkStatuses[code] = 'abweichung'
    const missingText = missing.length
      ? ` Nicht ausgewiesen: ${missing
          .map((field) => labels.get(field))
          .join(', ')}.`
      : ''
    checks.push({
      code,
      message: `${labels.get(reported)} weicht um ${euro.format(
        Math.abs(differenceCents) / 100
      )} ab (${formula}).${missingText}`,
      differenceCents,
      missing,
    })
  }

  compare(
    'netto',
    'netCents',
    'Brutto − Steuern − SV-Anteile',
    NET_TOLERANCE_CENTS,
    [...taxes, ...employeeSv],
    'grossCents'
  )
  compare(
    'auszahlung',
    'payoutCents',
    'Netto − Sachbezüge − sonstige Abzüge',
    PAYOUT_TOLERANCE_CENTS,
    payoutDeductions,
    'netCents'
  )
  compare(
    'arbeitgeber',
    'employerTotalCents',
    'Summe der Arbeitgeberanteile',
    EMPLOYER_TOLERANCE_CENTS,
    employerParts
  )
  return { checks, checkStatuses }
}

/** @param {Partial<StatementValues> | null} statement */
function checkStatement(statement) {
  return statementChecks(statement).checks
}

/** @param {Partial<StatementValues>} statement */
function statementTotals(statement) {
  return {
    taxCents: sum(statement, taxes),
    svCents: sum(statement, [...employeeSv, ...employerParts]),
    employerCostCents: sum(statement, [
      'grossCents',
      ...(statement.employerTotalCents == null
        ? employerParts
        : /** @type {const} */ (['employerTotalCents'])),
    ]),
  }
}

module.exports = {
  STATEMENT_FIELDS,
  MAX_CENTS,
  MAX_HOURS,
  NET_TOLERANCE_CENTS,
  PAYOUT_TOLERANCE_CENTS,
  EMPLOYER_TOLERANCE_CENTS,
  normalizeStatement,
  checkStatement,
  statementChecks,
  statementTotals,
}
