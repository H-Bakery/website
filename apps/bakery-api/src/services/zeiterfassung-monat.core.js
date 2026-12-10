'use strict'

const {
  coverageStatus,
  coveredRange,
  parsePersonRef,
  unmatchedPersons,
} = require('./zeiterfassung.core')
const { listDates } = require('./dienstplan-datum.core')
const { shiftMinutes, shiftTimeText } = require('./vacation.core')
const { berlinToday } = require('./backzettel-reference.core')
const { SURCHARGE_BUCKETS } = require('./lohn.core')

const ABSENCE_KEYS = ['urlaub', 'feiertag', 'sonstiges_bezahlt']
const BUCKET_KEYS = [...Object.values(SURCHARGE_BUCKETS), 'arbzg_night']
const MONTH_STATUSES = ['no-data', 'offen', 'abgeschlossen']
const MAX_MONTH_MINUTES = 31 * 25 * 60 // Längster Monat, einschließlich Zeitumstellung.

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function duration(value) {
  // Gutschriften und Soll können Bruchteile eines Tagessolls enthalten.
  return Number.isFinite(value) && value >= 0 && value <= MAX_MONTH_MINUTES
}

function count(value) {
  return duration(value) && Number.isSafeInteger(value)
}

function minuteFields(raw, closed) {
  if (
    !record(raw) ||
    !duration(raw.soll) ||
    !record(raw.absence) ||
    !ABSENCE_KEYS.every((key) => duration(raw.absence[key])) ||
    !record(raw.buckets)
  )
    return null

  const openDays = raw.openDays ?? null
  if (
    (openDays !== null && (!count(openDays) || openDays > 31)) ||
    (raw.worked === null
      ? raw.balanceDelta !== null || openDays === 0
      : !count(raw.worked) ||
        typeof raw.balanceDelta !== 'number' ||
        !duration(Math.abs(raw.balanceDelta)) ||
        (openDays !== null && openDays !== 0))
  )
    return null

  const buckets = Object.fromEntries(
    BUCKET_KEYS.filter((key) => Object.hasOwn(raw.buckets, key)).map((key) => [
      key,
      raw.buckets[key],
    ])
  )
  if (
    !Object.values(buckets).every(
      (minutes) =>
        // Im offenen Monat kann der Bucket bereits Arbeit von heute enthalten.
        count(minutes) &&
        (!closed || raw.worked === null || minutes <= raw.worked)
    )
  )
    return null

  return {
    worked: raw.worked,
    soll: raw.soll,
    balanceDelta: raw.balanceDelta,
    openDays,
    absence: Object.fromEntries(
      ABSENCE_KEYS.map((key) => [key, raw.absence[key]])
    ),
    buckets,
  }
}

function monthPayload(raw, month) {
  if (
    !record(raw) ||
    raw.month !== month ||
    !MONTH_STATUSES.includes(raw.status) ||
    !Array.isArray(raw.persons) ||
    (raw.status === 'abgeschlossen'
      ? !/^sha256:[a-f0-9]{64}$/.test(raw.closeHash)
      : raw.closeHash !== null) ||
    (raw.status === 'no-data' && raw.persons.length > 0)
  )
    return null
  const personIds = new Set()
  for (const person of raw.persons) {
    if (
      !record(person) ||
      typeof person.personId !== 'string' ||
      !person.personId ||
      personIds.has(person.personId) ||
      !(person.personRef === null || typeof person.personRef === 'string')
    )
      return null
    personIds.add(person.personId)
  }
  return { month, status: raw.status, closeHash: raw.closeHash }
}

/** Prüft den Monatsstand auch dann, wenn keine Monatssumme vorliegt. */
function normalizeMonthStatus(month, envelope) {
  if (!envelope?.ok) return null
  const status = monthPayload(envelope.data, month)
  if (!status) return null
  const { closedAt, persons } = envelope.data
  if (
    status.status === 'abgeschlossen'
      ? typeof closedAt !== 'string' || !Number.isFinite(Date.parse(closedAt))
      : closedAt !== null
  )
    return null
  if (
    persons.some(
      ({ openSessions, daysWithWarnings }) =>
        !count(openSessions) ||
        !count(daysWithWarnings) ||
        daysWithWarnings > 31
    )
  )
    return null
  return { ...status, closedAt, persons, coverage: envelope.coverage }
}

/** Prüft und bereinigt die Monatssumme unabhängig vom Statusabruf. */
function normalizeMonthSummary(month, envelope) {
  if (!envelope?.ok) return null
  const summary = monthPayload(envelope.data, month)
  if (!summary) return null

  let excessiveScope = false
  const persons = []
  for (const { personId, personRef, minutes: rawMinutes } of envelope.data
    .persons) {
    const minutes =
      rawMinutes === null
        ? null
        : minuteFields(rawMinutes, summary.status === 'abgeschlossen')
    if (rawMinutes !== null && !minutes) return null
    if (minutes && Object.hasOwn(rawMinutes.absence, 'krank')) {
      excessiveScope = true
      // Aus dem gelieferten Saldo ließe sich die entfernte Gutschrift ableiten.
      minutes.balanceDelta = null
    }
    persons.push({ personId, personRef, minutes })
  }
  return { ...summary, coverage: envelope.coverage, persons, excessiveScope }
}

/** Erst übereinstimmende Monatsantworten ergeben einen Stand für die Lohnschätzung. */
function mergeMonthResponses(period, status, summary) {
  if (
    !status ||
    !summary ||
    status.status !== summary.status ||
    status.closeHash !== summary.closeHash
  )
    return null

  const coverage = status.coverage
    ? coveredRange({ coverage: summary.coverage, ...status.coverage })
    : null
  const byPerson = new Map(
    status.persons.map((person) => [person.personId, person])
  )
  const { month, closeHash, excessiveScope } = summary
  const statusWithoutData =
    coverageStatus({ coverage, ...period }) === 'no-data'
  return {
    payload: {
      month,
      closeHash,
      coverage,
      closedAt: status.closedAt,
      persons: statusWithoutData
        ? []
        : summary.persons.map((person) => {
            const gaps = byPerson.get(person.personId)
            return {
              ...person,
              openSessions: gaps?.openSessions ?? null,
              daysWithWarnings: gaps?.daysWithWarnings ?? null,
            }
          }),
      status: statusWithoutData ? 'no-data' : status.status,
    },
    excessiveScope,
  }
}

function payrollPerson(month, person) {
  const minutes = person?.minutes
  const status = !minutes
    ? 'no-data'
    : minutes.worked === null
    ? 'offen'
    : month.status === 'abgeschlossen'
    ? 'abgeschlossen'
    : 'vorläufig'
  return {
    status,
    minutes: minutes ?? null,
    openSessions: person?.openSessions ?? null,
    daysWithWarnings: person?.daysWithWarnings ?? null,
  }
}

function payrollPersons(payload, employeeIds) {
  const persons = (payload?.persons ?? []).map((person) => ({
    ...person,
    employeeId: parsePersonRef(person.personRef),
  }))
  const counts = new Map()
  for (const { employeeId } of persons) {
    counts.set(employeeId, (counts.get(employeeId) ?? 0) + 1)
  }
  const known = new Set(employeeIds)
  const byEmployee = new Map()
  for (const person of persons) {
    if (known.has(person.employeeId) && counts.get(person.employeeId) === 1) {
      byEmployee.set(person.employeeId, payrollPerson(payload, person))
    } else {
      person.employeeId = null
    }
  }
  return { byEmployee, unmatched: unmatchedPersons(persons, employeeIds) }
}

function monthBoundaryEmployees(sessions, { from, to }) {
  const employeeIds = new Set()
  for (const { employeeId, workDate, endAt } of sessions) {
    const end = Date.parse(endAt)
    if (!Number.isFinite(end)) continue
    // Das Ende ist exklusiv. Eine Sitzung bis 00:00 zählt nur zum Vortag.
    const lastDate = berlinToday(new Date(end - 1))
    if (
      workDate <= to &&
      lastDate >= from &&
      (workDate < from || lastDate > to)
    ) {
      employeeIds.add(employeeId)
    }
  }
  return employeeIds
}

function dayComparison({ period, shifts, coverage, readCopy, employeeId }) {
  const sessions = new Map(
    readCopy?.employees
      ?.find((person) => person.employeeId === employeeId)
      ?.days.map(({ date, sessions }) => [date, sessions])
  )
  const planned = new Map()
  for (const shift of shifts) {
    if (!planned.has(shift.date)) planned.set(shift.date, [])
    planned
      .get(shift.date)
      .push({ time: shiftTimeText(shift), minutes: shiftMinutes(shift) })
  }
  return listDates(period.from, period.to).map((date) => {
    const day = { from: date, to: date }
    const covered =
      coverageStatus({ coverage, ...day }) === 'ok' &&
      coverageStatus({ coverage: readCopy?.covered, ...day }) === 'ok'
    const entries = covered ? sessions.get(date) ?? [] : []
    const status = !entries.length
      ? 'no-data'
      : entries.some(({ netMinutes, running }) => netMinutes == null || running)
      ? 'offen'
      : 'ok'
    return {
      date,
      planShifts: planned.get(date) ?? [],
      status,
      istMinutes:
        status === 'ok'
          ? entries.reduce((sum, { netMinutes }) => sum + netMinutes, 0)
          : null,
      hasWarnings: entries.some(({ warnings }) => warnings.length > 0),
    }
  })
}

module.exports = {
  normalizeMonthStatus,
  normalizeMonthSummary,
  mergeMonthResponses,
  monthBoundaryEmployees,
  payrollPerson,
  payrollPersons,
  dayComparison,
}
