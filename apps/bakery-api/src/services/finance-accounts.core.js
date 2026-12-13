'use strict'

const { accountFromKey } = require('./finance-account-labels.core')
const { sanitizeTransaction } = require('./finance-transactions.core')
const { addDays, isValidDate, listDates } = require('./reports.core')

const STALE_AFTER_DAYS = 3
const INTERNAL_TRANSFER = 'umbuchung_intern'

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0
}

function isDateOrNull(value) {
  return value === null || isValidDate(value)
}

/** Liest den Export und gibt nur die für die Kontenübersicht nötigen Felder frei. */
function parseBalances(text) {
  const invalid = {
    status: 'no-data',
    reason: 'Die Kontostanddaten sind ungültig.',
  }
  let raw
  try {
    raw = JSON.parse(text)
  } catch {
    return invalid
  }
  if (raw?.schema_version !== 1 || !isObject(raw.accounts)) return invalid

  const accounts = new Map()
  for (const [key, entry] of Object.entries(raw.accounts)) {
    if (
      !accountFromKey(key) ||
      !isObject(entry) ||
      (entry.balance !== null && !Number.isFinite(entry.balance)) ||
      !isDateOrNull(entry.as_of) ||
      !isDateOrNull(entry.first_booking) ||
      !isDateOrNull(entry.last_booking) ||
      !isCount(entry.transactions) ||
      !isCount(entry.checks?.ok) ||
      !Array.isArray(entry.checks?.mismatches) ||
      !entry.checks.mismatches.every((m) => isValidDate(m?.date)) ||
      !Array.isArray(entry.history)
    ) {
      return invalid
    }

    const history = []
    for (const point of entry.history) {
      if (
        !isValidDate(point?.date) ||
        !Number.isFinite(point.balance) ||
        (history.length > 0 && point.date <= history[history.length - 1].date)
      ) {
        return invalid
      }
      history.push({ date: point.date, balance: point.balance })
    }
    accounts.set(key, {
      balance: entry.balance,
      as_of: entry.as_of,
      first_booking: entry.first_booking,
      last_booking: entry.last_booking,
      transactions: entry.transactions,
      checks: {
        ok: entry.checks.ok,
        mismatch_count: entry.checks.mismatches.length,
      },
      history,
    })
  }
  return { status: 'ok', accounts }
}

function flowOf(bookings) {
  if (bookings.length === 0) return null
  let income = 0
  let expense = 0
  let transfersIn = 0
  let transfersOut = 0
  for (const booking of bookings) {
    const cents = Math.round(booking.amount * 100)
    if (booking.category === INTERNAL_TRANSFER) {
      if (cents > 0) transfersIn += cents
      else transfersOut += cents
    } else if (cents > 0) {
      income += cents
    } else {
      expense += cents
    }
  }
  return {
    income: income / 100,
    expense: expense / 100,
    transfers_in: transfersIn / 100,
    transfers_out: transfersOut / 100,
    net: (income + expense + transfersIn + transfersOut) / 100,
  }
}

/** Für jeden Kalendertag der letzte Stand aus der Historie bis zu diesem Tag. */
function balanceTimeline(history, dates) {
  let index = 0
  let balance = null
  return dates.map((date) => {
    while (index < history.length && history[index].date <= date) {
      balance = history[index].balance
      index += 1
    }
    return { date, balance }
  })
}

function buildAccountsResponse({ accounts, rawTransactions, year, today }) {
  const currentYear = today.slice(0, 4)
  const currentMonth = year === currentYear ? today.slice(0, 7) : null
  const yearStart = `${year}-01-01`
  const yearEnd = year < currentYear ? `${year}-12-31` : today
  const dates = listDates(yearStart, yearEnd)
  const staleBefore = addDays(today, -STALE_AFTER_DAYS)
  const years = new Set([currentYear, year])
  const byAccount = new Map([...accounts.keys()].map((key) => [key, []]))

  for (const raw of rawTransactions) {
    const tx = sanitizeTransaction(raw)
    if (!tx?.account_key) continue
    const list = byAccount.get(tx.account_key) ?? []
    list.push(tx)
    byAccount.set(tx.account_key, list)
    if (tx.booking_date <= today) years.add(tx.booking_date.slice(0, 4))
  }
  if (byAccount.size === 0) {
    return { status: 'no-data', reason: 'Keine Konten gefunden.' }
  }

  const yearBookings = []
  const monthBookings = []
  const result = []
  for (const [key, bookings] of byAccount) {
    const snapshot = accounts.get(key)
    const history = snapshot?.history ?? []
    const ordered = bookings.sort((a, b) =>
      a.booking_date.localeCompare(b.booking_date)
    )
    const firstBooking =
      snapshot?.first_booking ?? ordered[0]?.booking_date ?? null
    const lastBooking =
      snapshot?.last_booking ??
      ordered[ordered.length - 1]?.booking_date ??
      null
    for (const date of [firstBooking, lastBooking, snapshot?.as_of]) {
      if (date && date <= today) years.add(date.slice(0, 4))
    }
    for (const point of history) {
      if (point.date <= today) years.add(point.date.slice(0, 4))
    }

    const selected = ordered.filter(
      (tx) => tx.booking_date >= yearStart && tx.booking_date <= yearEnd
    )
    const byMonth = new Map()
    for (const tx of selected) {
      const month = tx.booking_date.slice(0, 7)
      const list = byMonth.get(month) ?? []
      list.push(tx)
      byMonth.set(month, list)
    }
    const current = byMonth.get(currentMonth) ?? []
    yearBookings.push(...selected)
    monthBookings.push(...current)

    const daily = balanceTimeline(history, dates)
    const endBalances = new Map(
      daily.map(({ date, balance }) => [date.slice(0, 7), balance])
    )
    const balance = snapshot?.balance ?? null
    const asOf = snapshot?.as_of ?? null
    result.push({
      ...accountFromKey(key),
      balance,
      as_of: asOf,
      overdrawn: balance !== null && balance < 0,
      stale: asOf === null || asOf < staleBefore,
      first_booking: firstBooking,
      last_booking: lastBooking,
      transactions: snapshot?.transactions ?? bookings.length,
      checks: snapshot?.checks ?? null,
      year_flow: flowOf(selected),
      month_flow: flowOf(current),
      months: [...endBalances].map(([month, balance]) => {
        const flow = flowOf(byMonth.get(month) ?? [])
        return {
          month,
          income: flow?.income ?? null,
          expense: flow?.expense ?? null,
          balance,
        }
      }),
      daily,
    })
  }
  result.sort(
    (a, b) => a.label.localeCompare(b.label, 'de') || a.key.localeCompare(b.key)
  )
  const complete = result.every((account) => account.balance !== null)
  return {
    status: 'ok',
    data: {
      year,
      years: [...years].sort().reverse(),
      current_month: currentMonth,
      accounts: result,
      total: {
        label: 'Alle Konten',
        balance: complete
          ? result.reduce(
              (sum, account) => sum + Math.round(account.balance * 100),
              0
            ) / 100
          : null,
        balance_reason: complete
          ? null
          : 'Für mindestens ein Konto wurde kein Kontostand gemeldet.',
        year_flow: flowOf(yearBookings),
        month_flow: flowOf(monthBookings),
      },
    },
  }
}

module.exports = { parseBalances, buildAccountsResponse }
