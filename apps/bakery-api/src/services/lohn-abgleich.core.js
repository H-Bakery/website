'use strict'

const {
  counterpartyKey,
  sanitizeTransaction,
} = require('./finance-transactions.core')
const { holidaysGermany } = require('./kalender.core')
const { MAX_CENTS, statementTotals } = require('./lohn-abrechnung.core')
const { minijobNetAtLimit } = require('./lohn-rechner.core')
const {
  addDays,
  addMonths,
  contractAt,
  isoWeekday,
  paidInMonth,
  isValidDate,
  monthOf,
  taxProfileAt,
} = require('./vacation.core')

const WAGE_WINDOW = Object.freeze({ firstDay: 6 })
const PLAN_THRESHOLD_PERCENT = 2
const PLAN_THRESHOLD_CENTS = 1000
const BANK_THRESHOLD_CENTS = 100
const SV_WINDOW_DAYS = 5
const SV_DUE_WORKDAY_FROM_END = 3
const TAX_DUE_DAY = 10
const REGULAR_PAYMENT_MONTHS = 3
const FREQUENCY_MONTHS = Object.freeze({
  monatlich: 1,
  vierteljaehrlich: 3,
  jaehrlich: 12,
})
const DEFAULT_TAX_FREQUENCY = 'vierteljaehrlich'
const NOTE_MAX_LENGTH = 300
const WAGE = 'loehne'
const SV = 'sozialversicherung'
const TAX = 'lohnsteuer'
const BG = 'berufsgenossenschaft'

const isTransactionId = (value) =>
  typeof value === 'string' && /^[0-9a-f]{16}$/.test(value)
const isTaxFrequency = (value) =>
  typeof value === 'string' && Object.hasOwn(FREQUENCY_MONTHS, value)
const moveMonth = (month, offset) =>
  addMonths(`${month}-01`, offset).slice(0, 7)
const yearMonths = (year) =>
  Array.from({ length: 12 }, (_, i) => moveMonth(`${year}-01`, i))
const wageMonth = (date, window = WAGE_WINDOW) =>
  moveMonth(date.slice(0, 7), Number(date.slice(8)) < window.firstDay ? -1 : 0)

function wageWindow(month) {
  return {
    from: addDays(`${month}-01`, WAGE_WINDOW.firstDay - 1),
    to: addDays(`${moveMonth(month, 1)}-01`, WAGE_WINDOW.firstDay - 2),
  }
}

/** TARGET-Feiertage und bundeseinheitliche Feiertage sowie Heiligabend und Silvester. */
function isBankWorkingDay(date) {
  const day = date.slice(5)
  return (
    isoWeekday(date) <= 5 &&
    day !== '12-24' &&
    day !== '12-31' &&
    !holidaysGermany(Number(date.slice(0, 4))).some(
      (holiday) => holiday.date === date
    )
  )
}

function svWindow(month) {
  let dueOn = monthOf(`${month}-01`).to
  let remaining = SV_DUE_WORKDAY_FROM_END
  for (;;) {
    if (isBankWorkingDay(dueOn) && --remaining === 0) break
    dueOn = addDays(dueOn, -1)
  }
  return {
    dueOn,
    from: addDays(dueOn, -SV_WINDOW_DAYS),
    to: addDays(dueOn, SV_WINDOW_DAYS),
  }
}

function taxPeriod(month, frequency = DEFAULT_TAX_FREQUENCY) {
  const size = FREQUENCY_MONTHS[frequency]
  const year = month.slice(0, 4)
  const offset = Math.floor((Number(month.slice(5)) - 1) / size) * size
  const start = moveMonth(`${year}-01`, offset)
  const months = Array.from({ length: size }, (_, i) => moveMonth(start, i))
  const end = months.at(-1)
  const following = moveMonth(end, 1)
  return {
    months,
    start,
    end,
    frequency,
    dueOn: addDays(`${following}-01`, TAX_DUE_DAY - 1),
    ...monthOf(`${following}-01`),
  }
}

function monthsInWindow({ from, to }) {
  const months = []
  for (
    let month = from.slice(0, 7);
    month <= to.slice(0, 7);
    month = moveMonth(month, 1)
  ) {
    months.push(month)
  }
  return months
}

function paymentKind(raw) {
  if (
    raw?.amount == null ||
    raw.amount === '' ||
    typeof raw.amount === 'boolean'
  )
    return null
  const tx = sanitizeTransaction(raw)
  if (
    !tx ||
    !isTransactionId(tx.id) ||
    !isValidDate(tx.booking_date) ||
    tx.currency !== 'EUR' ||
    tx.status !== 'gebucht' ||
    !tx.amount ||
    !Number.isSafeInteger(cents(tx.amount))
  )
    return null
  const { category, subcategory } = tx
  if (
    (category === 'personal' && [WAGE, SV, BG].includes(subcategory)) ||
    (category === 'steuern' && subcategory === TAX)
  ) {
    return { ...tx, kind: subcategory }
  }
  return null
}

function payrollPayments(transactions, today) {
  const unique = new Map()
  for (const raw of transactions) {
    const tx = paymentKind(raw)
    if (tx && (!today || tx.booking_date <= today)) unique.set(tx.id, tx)
  }
  return [...unique.values()]
}

function purposeMonth(purpose) {
  const match = purpose?.match(/\b(0?[1-9]|1[0-2])[./-](20\d{2}|2100)\b/)
  return match ? `${match[2]}-${match[1].padStart(2, '0')}` : null
}

function nameWords(name) {
  return (
    counterpartyKey(name)
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/ß/g, 'ss')
      .match(/[\p{L}\p{N}]+/gu)
      ?.sort() ?? []
  )
}

function matchWord(left, right) {
  if (left === right) return 2
  // Eine kleine Abweichung kann die Suche erleichtern. Bestätigung bleibt nötig.
  if (
    left.length < 4 ||
    right.length < 4 ||
    Math.abs(left.length - right.length) > 1
  )
    return 0
  const firstDifference = [...left].findIndex(
    (letter, i) => letter !== right[i]
  )
  const index = firstDifference < 0 ? left.length : firstDifference
  const shorter = left.length < right.length ? left : right
  const longer = left.length < right.length ? right : left
  return shorter.slice(index + Number(left.length === right.length)) ===
    longer.slice(index + 1)
    ? 1
    : 0
}

function suggestPerson(counterparty, employees) {
  const words = nameWords(counterparty)
  if (words.length < 2) return null
  let best = 0
  let suggested = null
  for (const { id, displayName } of employees) {
    const candidate = nameWords(displayName)
    if (words.length !== candidate.length) continue
    const scores = words.map((word, i) => matchWord(word, candidate[i]))
    if (scores.includes(0) || scores.filter((score) => score === 1).length > 1)
      continue
    const score = scores.reduce((sum, value) => sum + value, 0)
    if (score > best) {
      best = score
      suggested = id
    } else if (score === best) suggested = null
  }
  return suggested
}

function cents(amount) {
  return Math.round(Math.abs(amount) * 100)
}

function assignWagePayments({
  transactions,
  payeeLinks = [],
  assignments = [],
  employees = [],
  window = WAGE_WINDOW,
  today,
}) {
  const links = new Map(
    payeeLinks.map((row) => [row.counterpartyKey, row.employeeId])
  )
  const overrides = new Map(assignments.map((row) => [row.transactionId, row]))
  return payrollPayments(transactions, today)
    .filter((tx) => tx.kind === WAGE && tx.amount < 0)
    .map((tx) => {
      const manual = overrides.get(tx.id)
      const key = counterpartyKey(tx.counterparty)
      const employeeId = manual?.employeeId ?? links.get(key) ?? null
      const automaticMonth = wageMonth(tx.booking_date, window)
      return {
        id: tx.id,
        bookedOn: tx.booking_date,
        amountCents: cents(tx.amount),
        counterparty: tx.counterparty,
        canLinkPayee: Boolean(key),
        month: manual?.month ?? automaticMonth,
        automaticMonth,
        purposeMonth: purposeMonth(tx.purpose),
        employeeId,
        suggestedEmployeeId:
          employeeId === null
            ? suggestPerson(tx.counterparty, employees)
            : null,
        manual: Boolean(manual),
      }
    })
    .sort(
      (a, b) => a.bookedOn.localeCompare(b.bookedOn) || a.id.localeCompare(b.id)
    )
}

function sumPresent(amounts) {
  const known = amounts.filter((value) => value != null)
  return known.length ? known.reduce((sum, value) => sum + value, 0) : null
}

function sumComplete(amounts) {
  return amounts.some((value) => value == null) ? null : sumPresent(amounts)
}

function difference(
  expected,
  actual,
  threshold = BANK_THRESHOLD_CENTS,
  percent = null
) {
  if (expected == null || actual == null) return null
  const cents = actual - expected
  const size = Math.abs(cents)
  return {
    cents,
    flagged:
      size >= threshold ||
      (percent != null &&
        expected !== 0 &&
        size * 100 >= Math.abs(expected) * percent),
  }
}

function hasBankCoverage(bankMonths, period, window) {
  return (
    isValidDate(period?.from) &&
    isValidDate(period?.to) &&
    period.from <= window.from &&
    period.to >= window.to &&
    monthsInWindow(window).every((month) => bankMonths.has(month))
  )
}

function bankStatus(
  bankMonths,
  bankPeriod,
  window,
  today,
  { closeOn = window.dueOn ?? window.to } = {}
) {
  if (today < (window.dueOn ?? window.to)) return 'not-due'
  if (today <= closeOn) return 'window-open'
  if (!bankMonths.has(window.from.slice(0, 7))) return 'no-bank-data'
  const yesterday = addDays(today, -1)
  const elapsedWindow = {
    from: window.from,
    to: window.to < yesterday ? window.to : yesterday,
  }
  return hasBankCoverage(bankMonths, bankPeriod, elapsedWindow)
    ? 'ok'
    : 'partial-bank-data'
}

function minijobNetLimit(person, month) {
  if (!person) return null
  const { from, to } = monthOf(`${month}-01`)
  const date = person.exitDate && person.exitDate < to ? person.exitDate : to
  if (date < from || (person.entryDate && person.entryDate > date)) return null
  const employmentType = contractAt(person.contracts, date)?.employmentType
  if (!['minijob', 'teilzeit'].includes(employmentType)) return null
  const profile = taxProfileAt(person.taxProfiles, date)
  if (
    !profile ||
    (employmentType === 'minijob' && profile.rvExemptMinijob == null)
  )
    return null
  const netCents = minijobNetAtLimit(Number(month.slice(0, 4)), profile)
  return netCents == null ? null : { netCents, employmentType }
}

function employmentMismatch(month, row, person, rowsByMonth) {
  const limit = minijobNetLimit(person, month)
  if (!limit) return false
  return Array.from({ length: REGULAR_PAYMENT_MONTHS }, (_, i) =>
    moveMonth(month, -i)
  ).every((key) => {
    const previous =
      key === month ? row : rowsByMonth.get(key)?.rows.get(row.employeeId)
    if (
      !previous ||
      previous.actualCents == null ||
      (previous.bankStatus !== 'ok' && previous.cash == null)
    )
      return false
    const threshold = key === month ? limit : minijobNetLimit(person, key)
    if (threshold?.employmentType !== limit.employmentType) return false
    return limit.employmentType === 'minijob'
      ? previous.taxFreeSurchargesCents != null &&
          previous.actualCents >
            threshold.netCents + previous.taxFreeSurchargesCents
      : previous.actualCents > 0 && previous.actualCents <= threshold.netCents
  })
}

function reconcilePerson({
  employeeId,
  plan,
  statement,
  cash,
  payments,
  bank,
  cleared,
}) {
  const plannedMinutes = plan?.full.hours.plannedMinutes ?? null
  const planCents = plan?.full.payoutCents ?? null
  const statementCents = statement?.payoutCents ?? null
  const transferredCents = sumPresent(
    payments.map((payment) => payment.amountCents)
  )
  const cashCents = cash?.amountCents ?? null
  const actualCents = sumPresent([transferredCents, cashCents])
  const hints = []
  if (!statement) hints.push('no-statement')
  else if (statementCents == null) hints.push('open-statement')
  if (bank !== 'ok') hints.push(bank)
  if (actualCents == null) hints.push('no-payment')
  if (actualCents != null && (!plan || plannedMinutes === 0))
    hints.push('unplanned-payment')
  const taxFreeSurchargesCents =
    statement?.taxFreeSurchargesCents ??
    plan?.full.surcharges.taxFreeCents ??
    null
  return {
    employeeId,
    plannedMinutes,
    planCents,
    statementCents,
    transferredCents,
    cashCents,
    actualCents,
    payments,
    cash: cash ?? null,
    cleared: cleared ?? null,
    planDifference: difference(
      planCents,
      statementCents,
      PLAN_THRESHOLD_CENTS,
      PLAN_THRESHOLD_PERCENT
    ),
    bankDifference:
      bank === 'ok' ? difference(statementCents, actualCents) : null,
    bankStatus: bank,
    taxFreeSurchargesCents,
    hints,
  }
}

const completePlanTotal = (total) =>
  total && !total.minimum ? total.value : null

function reconcileAggregate({
  kind,
  period,
  window,
  payments,
  bankMonths,
  bankPeriod,
  today,
  planCents,
  statementCents,
  cleared,
}) {
  const relevant = payments.filter(
    (tx) =>
      tx.kind === kind &&
      tx.booking_date >= window.from &&
      tx.booking_date <= window.to
  )
  const actualCents = sumPresent(
    relevant.filter((tx) => tx.amount < 0).map((tx) => cents(tx.amount))
  )
  const refundsCents =
    kind === SV
      ? sumPresent(
          payments
            .filter(
              (tx) =>
                tx.kind === SV &&
                tx.amount > 0 &&
                tx.booking_date.startsWith(`${period}-`)
            )
            .map((tx) => cents(tx.amount))
        )
      : null
  const status = bankStatus(bankMonths, bankPeriod, window, today, {
    closeOn: kind === SV ? window.to : window.dueOn,
  })
  const hints = []
  if (statementCents == null) hints.push('open-statement-total')
  if (status !== 'ok') hints.push(status)
  if (status === 'ok' && actualCents == null && statementCents > 0)
    hints.push('no-debit')
  return {
    period,
    dueOn: window.dueOn,
    from: window.from,
    to: window.to,
    planCents,
    statementCents,
    actualCents,
    refundsCents,
    bankDifference:
      status === 'ok' ? difference(statementCents, actualCents) : null,
    hints,
    cleared: cleared ?? null,
  }
}

/** Rechnet einen Monat oder ein Jahr mit denselben Regeln und bekannten Quellen. */
function reconcileMonth({
  month,
  year,
  today,
  estimates,
  statements,
  transactions,
  payeeLinks,
  assignments,
  cashPayouts,
  clearings,
  employees,
  bankMonths,
  bankPeriod,
  frequency = DEFAULT_TAX_FREQUENCY,
}) {
  const people = new Map(employees.map((person) => [person.id, person]))
  const wages = assignWagePayments({
    transactions,
    payeeLinks,
    assignments,
    employees,
    today,
  })
  const allPayments = payrollPayments(transactions, today)
  const clearingFor = (scope, period, employeeId = null, taxFrequency = null) =>
    clearings.find(
      (item) =>
        item.scope === scope &&
        item.period === period &&
        item.employeeId === employeeId &&
        item.frequency === taxFrequency
    )
  const byMonth = new Map()
  for (const estimate of estimates) {
    const key = estimate.month
    const plans = new Map(
      estimate.rows
        .filter(
          (row) =>
            row.full.status !== 'no-employment' ||
            row.full.hours.plannedMinutes > 0
        )
        .map((row) => [row.employeeId, row])
    )
    const reported = new Map(
      statements
        .filter((row) => row.month === key)
        .map((row) => [row.employeeId, row])
    )
    const cash = new Map(
      cashPayouts
        .filter((row) => row.month === key)
        .map((row) => [row.employeeId, row])
    )
    const transfers = wages.filter(
      (row) => row.month === key && row.employeeId != null
    )
    const ids = new Set([
      ...plans.keys(),
      ...employees
        // Inhaber (unbezahlt) erwarten keine Auszahlung (TASK-091).
        .filter((person) => paidInMonth(person, key))
        .map(({ id }) => id),
      ...reported.keys(),
      ...cash.keys(),
      ...transfers.map((tx) => tx.employeeId),
    ])
    const bank = bankStatus(bankMonths, bankPeriod, wageWindow(key), today)
    const rows = new Map()
    const totals = []
    let completePlan = plans.size > 0
    for (const employeeId of ids) {
      const plan = plans.get(employeeId)
      const statement = reported.get(employeeId)
      const row = reconcilePerson({
        employeeId,
        plan,
        statement,
        cash: cash.get(employeeId),
        bank,
        payments: transfers.filter((tx) => tx.employeeId === employeeId),
        cleared: clearingFor('person', key, employeeId),
      })
      rows.set(employeeId, row)
      totals.push(statement ? statementTotals(statement) : null)
      if (!plan) completePlan = false
    }
    byMonth.set(key, {
      rows,
      totals,
      estimate: completePlan ? estimate.totals.full : null,
      bank,
    })
  }

  function bankAggregate(kind, period, window, months, cleared) {
    const key = kind === SV ? 'svCents' : 'taxCents'
    const planCents = sumComplete(
      months.map((month) => {
        const estimate = byMonth.get(month)?.estimate
        if (kind === TAX) {
          return sumComplete(
            [
              estimate?.tax.lohnsteuer,
              estimate?.tax.soli,
              estimate?.tax.kirchensteuer,
            ].map(completePlanTotal)
          )
        }
        const sv = estimate?.sv
        return sumComplete(
          [
            sv?.an.total,
            sv?.ag.total,
            sv?.levies.u1,
            sv?.levies.u2,
            sv?.levies.insolvency,
            sv?.flatTaxCents,
          ].map(completePlanTotal)
        )
      })
    )
    const statementCents = sumComplete(
      months.map((month) =>
        sumComplete(
          (byMonth.get(month)?.totals ?? []).map((total) => {
            const part = total?.[key]
            return part && !part.missing.length ? part.cents : null
          })
        )
      )
    )
    return reconcileAggregate({
      kind,
      period,
      window,
      payments: allPayments,
      bankMonths,
      bankPeriod,
      today,
      planCents,
      statementCents,
      cleared,
    })
  }

  const svFor = (key) =>
    bankAggregate(SV, key, svWindow(key), [key], clearingFor('sv', key))
  const taxFor = (key) => {
    const period = taxPeriod(key, frequency)
    return {
      ...bankAggregate(
        TAX,
        period.start,
        period,
        period.months,
        clearingFor('lohnsteuer', period.start, null, frequency)
      ),
      end: period.end,
      frequency,
    }
  }

  if (month) {
    const rows = [...byMonth.get(month).rows.values()].map((row) => {
      const person = people.get(row.employeeId)
      if (employmentMismatch(month, row, person, byMonth)) {
        row.hints.push('employment-mismatch')
      }
      return { ...row, displayName: person?.displayName ?? null }
    })
    const sv = svFor(month)
    const compensatedWith = sv.bankDifference?.flagged
      ? [-1, 1]
          .map((offset) => moveMonth(month, offset))
          .filter((key) => {
            const adjacent = svFor(key).bankDifference
            return (
              adjacent?.flagged &&
              Math.abs(adjacent.cents + sv.bankDifference.cents) <
                BANK_THRESHOLD_CENTS
            )
          })
      : []
    return {
      month,
      bankStatus: byMonth.get(month).bank,
      wageWindow: wageWindow(month),
      rows,
      unassigned: wages.filter(
        (payment) => payment.employeeId == null && payment.month === month
      ),
      sv: { ...sv, compensatedWith },
      tax: taxFor(month),
      frequency,
      employees: employees.map(({ id, displayName }) => ({ id, displayName })),
    }
  }

  const months = yearMonths(year)
  const yearlyPayout = (field) => {
    const monthly = months.map((key) => {
      const { rows, bank } = byMonth.get(key)
      const values = [...rows.values()]
      return {
        amount: sumPresent(values.map((row) => row[field])),
        complete:
          values.length > 0 &&
          values.every((row) => row[field] != null) &&
          (field !== 'actualCents' ||
            (bank === 'ok' &&
              !wages.some((tx) => tx.month === key && tx.employeeId == null))),
      }
    })
    return {
      cents: sumPresent(monthly.map((row) => row.amount)),
      monthsWithAmounts: monthly.filter((row) => row.amount != null).length,
      complete: monthly.every((row) => row.complete),
    }
  }
  const bgCents = sumPresent(
    allPayments
      .filter((tx) => tx.kind === BG && tx.booking_date.startsWith(`${year}-`))
      .map((tx) => (tx.amount < 0 ? cents(tx.amount) : -cents(tx.amount)))
  )
  const bgBankMonths = months.filter((key) => bankMonths.has(key)).length
  return {
    year,
    frequency,
    payouts: {
      plan: yearlyPayout('planCents'),
      statement: yearlyPayout('statementCents'),
      actual: yearlyPayout('actualCents'),
    },
    sv: months.map(svFor),
    tax: months
      .filter((key) => taxPeriod(key, frequency).start === key)
      .map(taxFor),
    bg: { planCents: null, actualCents: bgCents, bankMonths: bgBankMonths },
  }
}

function monthsForReconciliation({ month, year, frequency }) {
  if (!month) return yearMonths(year)
  return [
    ...new Set([
      ...Array.from({ length: REGULAR_PAYMENT_MONTHS }, (_, i) =>
        moveMonth(month, -i)
      ),
      moveMonth(month, 1),
      ...taxPeriod(month, frequency).months,
    ]),
  ].sort()
}

function bankMonthsForReconciliation(months, frequency) {
  return [
    ...new Set(
      months.flatMap((month) => [
        ...monthsInWindow(wageWindow(month)),
        ...monthsInWindow(svWindow(month)),
        ...monthsInWindow(taxPeriod(month, frequency)),
      ])
    ),
  ]
}

module.exports = {
  MAX_PAYOUT_CENTS: MAX_CENTS,
  NOTE_MAX_LENGTH,
  DEFAULT_TAX_FREQUENCY,
  isTransactionId,
  isTaxFrequency,
  wageWindow,
  svWindow,
  taxPeriod,
  monthsForReconciliation,
  bankMonthsForReconciliation,
  assignWagePayments,
  reconcileMonth,
}
