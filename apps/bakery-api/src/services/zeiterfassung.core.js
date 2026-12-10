'use strict'

/**
 * TASK-073: reading the actual working times from the standalone
 * Zeiterfassung (`../zeiterfassung`, integration contract v1, version 1.0.0).
 * Pure, dependency-free rules - the only place for them, shared by the sync
 * service, the routes and the tests:
 *
 *   - the envelope of every answer (`parseEnvelope`) and the major version
 *     check (`zeiterfassung-zeiten/v1`; `…/v2` is refused, extra fields are
 *     ignored),
 *   - one work session as delivered (`normalizeSession`),
 *   - upsert by `id`, highest `revision` wins, `deleted: true` removes
 *     (`mergeSessions`; a removed session stays as a tombstone so a replayed
 *     older revision cannot bring it back),
 *   - the mapping `personRef = "bakery-employee:<id>"` → employee id,
 *   - `coverage` → `ok` / `teilweise` / `no-data` for a period (a day outside
 *     `coverage` is "keine Daten", never 0),
 *   - the month view of `GET /api/dienstplan/ist`.
 *
 * No surcharge or ArbZG arithmetic from the raw times: the Zeiterfassung
 * computes those (`months/{m}/summary`, TASK-074) - every formula once.
 */

/** Major version of the contract this reader understands. */
const CONTRACT_MAJOR = 1

const SCHEMAS = Object.freeze({
  health: 'zeiterfassung-health/v1',
  zeiten: 'zeiterfassung-zeiten/v1',
  monat: 'zeiterfassung-monat/v1',
  monatssumme: 'zeiterfassung-monatssumme/v1',
  personen: 'zeiterfassung-personen/v1',
})

/** Error codes of the contract (error envelope `{ success: false, error, message }`). */
const CONTRACT_ERRORS = Object.freeze([
  'unauthorized',
  'forbidden',
  'not_found',
  'bad_request',
  'invalid_cursor',
  'rate_limited',
  'internal',
])

const MONTH_SNAPSHOT_FALLBACK_ERRORS = Object.freeze([
  'network',
  'timeout',
  'internal',
  'rate_limited',
])

/**
 * German texts for every code the reader stores (`ze_sync_state.last_error`).
 * The other side's `message` is never shown or stored - only its code.
 */
const ERROR_MESSAGES = Object.freeze({
  unauthorized:
    'Die Zeiterfassung lehnt den Zugangsschlüssel ab - bitte den Token prüfen.',
  forbidden:
    'Die Zeiterfassung verweigert den Zugriff - Berechtigung des Tokens und freigegebenes Netz prüfen.',
  not_found:
    'Die Adresse der Zeiterfassung stimmt nicht (ZEITERFASSUNG_URL prüfen).',
  bad_request: 'Die Zeiterfassung hat die Anfrage abgelehnt.',
  invalid_cursor:
    'Die Zeiterfassung kennt den Lesestand nicht mehr - es wird von vorn gelesen.',
  rate_limited: 'Die Zeiterfassung meldet zu viele Anfragen.',
  internal: 'Die Zeiterfassung meldet einen internen Fehler.',
  network: 'Die Zeiterfassung ist nicht erreichbar.',
  timeout: 'Die Zeiterfassung antwortet nicht rechtzeitig.',
  invalid_response: 'Die Zeiterfassung hat eine ungültige Antwort geschickt.',
  unsupported_version: 'Unbekannte Version der Zeiterfassung.',
  store_failed:
    'Die Ist-Zeiten konnten auf der Box nicht gespeichert werden - der nächste Abruf versucht es erneut.',
  bad_config:
    'ZEITERFASSUNG_URL oder ZEITERFASSUNG_TOKEN auf der Box ist ungültig.',
})

const PERSON_REF_PREFIX = 'bakery-employee:'
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/
const SESSION_STATUSES = Object.freeze(['laufend', 'abgeschlossen'])
/** `ze_int_` + 43 characters base64url (contract "Transport and auth"). */
const TOKEN_RE = /^ze_int_[A-Za-z0-9_-]{43}$/

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0
}

function isMinutes(value) {
  return Number.isInteger(value) && value >= 0
}

/** `bakery-employee:7` → 7; `null`, another prefix or no positive integer → `null`. */
function parsePersonRef(ref) {
  if (typeof ref !== 'string' || !ref.startsWith(PERSON_REF_PREFIX)) {
    return null
  }
  const rest = ref.slice(PERSON_REF_PREFIX.length)
  if (!/^[1-9]\d{0,9}$/.test(rest)) return null
  const id = Number(rest)
  return Number.isSafeInteger(id) ? id : null
}

/** `zeiterfassung-zeiten/v1` → `{ name: 'zeiterfassung-zeiten', major: 1 }`, else `null`. */
function parseSchema(schema) {
  if (typeof schema !== 'string') return null
  const m = /^([a-z][a-z0-9-]*)\/v([1-9]\d*)$/.exec(schema)
  return m ? { name: m[1], major: Number(m[2]) } : null
}

/** `{ from, to }` with valid dates and `from <= to`, or `null`; anything else → `undefined`. */
function parseCoverage(coverage) {
  if (coverage === null) return null
  if (
    !isPlainObject(coverage) ||
    !isDate(coverage.from) ||
    !isDate(coverage.to) ||
    coverage.from > coverage.to
  ) {
    return undefined
  }
  return { from: coverage.from, to: coverage.to }
}

/**
 * Checks one answer of the Zeiterfassung against the contract envelope.
 *
 *   success → `{ ok: true, schema, coverage, data, nextCursor?, hasMore? }`
 *   failure → `{ ok: false, error }` with a contract code (error envelope),
 *             `unsupported_version` (other major or other schema name) or
 *             `invalid_response` (anything that is not the envelope).
 *
 * `coverage` is required on every success except `/health`
 * (`zeiterfassung-health/v1`). `options.list` additionally requires
 * `data: []`, `nextCursor` (string or `null`) and `hasMore` (boolean).
 * Unknown fields are ignored.
 */
function parseEnvelope(body, expectedSchema, options = {}) {
  if (!isPlainObject(body)) return { ok: false, error: 'invalid_response' }
  if (body.success === false) {
    return {
      ok: false,
      error: CONTRACT_ERRORS.includes(body.error)
        ? body.error
        : 'invalid_response',
    }
  }
  if (body.success !== true) return { ok: false, error: 'invalid_response' }

  const expected = parseSchema(expectedSchema)
  const got = parseSchema(body.schema)
  if (!expected) throw new Error(`unknown expected schema ${expectedSchema}`)
  if (!got || got.name !== expected.name || got.major !== expected.major) {
    return { ok: false, error: 'unsupported_version' }
  }

  const result = { ok: true, schema: body.schema, data: body.data }
  if (expectedSchema !== SCHEMAS.health) {
    if (!Object.prototype.hasOwnProperty.call(body, 'coverage')) {
      return { ok: false, error: 'invalid_response' }
    }
    const coverage = parseCoverage(body.coverage)
    if (coverage === undefined) return { ok: false, error: 'invalid_response' }
    result.coverage = coverage
  }
  if (body.data === undefined || body.data === null) {
    return { ok: false, error: 'invalid_response' }
  }
  if (options.list) {
    if (
      !Array.isArray(body.data) ||
      !(body.nextCursor === null || isNonEmptyString(body.nextCursor)) ||
      typeof body.hasMore !== 'boolean'
    ) {
      return { ok: false, error: 'invalid_response' }
    }
    result.nextCursor = body.nextCursor
    result.hasMore = body.hasMore
  }
  return result
}

/** `/health`: `data.contract` must start with the major we read (`1.`). */
function checkHealth(envelope) {
  if (!envelope.ok) return envelope
  const contract = isPlainObject(envelope.data) ? envelope.data.contract : null
  if (typeof contract !== 'string') {
    return { ok: false, error: 'invalid_response' }
  }
  if (!contract.startsWith(`${CONTRACT_MAJOR}.`)) {
    return { ok: false, error: 'unsupported_version' }
  }
  return { ok: true, contract }
}

/**
 * One work session of `GET /time-entries` → the fields the read copy keeps,
 * or `null` when it does not match the contract. A revision with
 * `deleted: true` only needs `id` and `revision`.
 */
function normalizeSession(raw) {
  if (!isPlainObject(raw)) return null
  if (!isNonEmptyString(raw.id)) return null
  if (!Number.isInteger(raw.revision) || raw.revision < 1) return null
  if (raw.deleted === true) {
    return { id: raw.id, revision: raw.revision, deleted: true }
  }
  if (!isNonEmptyString(raw.personId)) return null
  if (!(raw.personRef === null || typeof raw.personRef === 'string')) {
    return null
  }
  if (!isDate(raw.workDate) || !isNonEmptyString(raw.startAt)) return null
  if (!(raw.endAt === null || isNonEmptyString(raw.endAt))) return null
  if (!SESSION_STATUSES.includes(raw.status)) return null
  for (const key of ['breakMinutes', 'netMinutes']) {
    if (!(raw[key] === null || raw[key] === undefined || isMinutes(raw[key]))) {
      return null
    }
  }
  const warnings = Array.isArray(raw.warnings)
    ? raw.warnings.filter((code) => isNonEmptyString(code))
    : []
  return {
    id: raw.id,
    revision: raw.revision,
    deleted: false,
    personId: raw.personId,
    employeeId: parsePersonRef(raw.personRef),
    workDate: raw.workDate,
    startAt: raw.startAt,
    endAt: raw.endAt,
    status: raw.status,
    breakMinutes: raw.breakMinutes ?? null,
    netMinutes: raw.netMinutes ?? null,
    corrected: raw.corrected === true,
    warnings,
    monthClosed: raw.monthClosed === true,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
  }
}

/**
 * Upsert by `id`: the highest `revision` wins, `deleted: true` turns the
 * session into a tombstone (kept, never shown), an older or equal revision
 * after a newer one changes nothing. Idempotent - the same page twice gives
 * the same result. `existing` and `page` hold normalized sessions; the result
 * is the merged list (in the order first seen) and the ids that changed.
 */
function mergeSessions(existing, page) {
  const byId = new Map()
  for (const session of existing || []) byId.set(session.id, session)
  const changed = new Set()
  for (const session of page || []) {
    const current = byId.get(session.id)
    if (current && current.revision >= session.revision) continue
    byId.set(session.id, session)
    changed.add(session.id)
  }
  return { sessions: [...byId.values()], changed: [...changed] }
}

/** `2026-11` → `{ from: '2026-11-01', to: '2026-11-30' }`, else `null`. */
function monthRange(month) {
  const m = typeof month === 'string' ? MONTH_RE.exec(month) : null
  if (!m) return null
  const year = Number(m[1])
  const mon = Number(m[2])
  const last = new Date(Date.UTC(year, mon, 0)).getUTCDate()
  return {
    from: `${month}-01`,
    to: `${month}-${String(last).padStart(2, '0')}`,
  }
}

/**
 * Whether the Zeiterfassung has data for `from … to` (inclusive):
 * `ok` = all of it inside `coverage`, `teilweise` = partly, `no-data` =
 * nothing (also for `coverage: null`).
 */
function coverageStatus({ coverage, from, to }) {
  if (!coverage || !coverage.from || !coverage.to) return 'no-data'
  if (to < coverage.from || from > coverage.to) return 'no-data'
  if (from >= coverage.from && to <= coverage.to) return 'ok'
  return 'teilweise'
}

/** The part of `from … to` inside `coverage`, or `null`. */
function coveredRange({ coverage, from, to }) {
  if (coverageStatus({ coverage, from, to }) === 'no-data') return null
  return {
    from: from > coverage.from ? from : coverage.from,
    to: to < coverage.to ? to : coverage.to,
  }
}

/** Distinct ZE `personId`s of sessions that belong to no known employee. */
function unmatchedPersons(sessions, employeeIds) {
  const known = new Set(employeeIds)
  const ids = new Set()
  for (const s of sessions) {
    if (s.deleted) continue
    if (s.employeeId === null || !known.has(s.employeeId)) ids.add(s.personId)
  }
  const personIds = [...ids].sort()
  return { count: personIds.length, personIds }
}

/**
 * The month view of `GET /api/dienstplan/ist`. Without configuration,
 * before the first successful read or outside `coverage` the answer is
 * `no-data` with `employees: null` - never 0 h and never an empty list that
 * looks like "did not work".
 *
 *   input: `{ month, configured, lastSuccessAt, coverage, sessions,
 *             employeeIds }` (sessions: normalized, the month's work dates)
 */
function istMonth(input) {
  const range = monthRange(input.month)
  if (!range) throw new Error(`invalid month ${input.month}`)
  const base = {
    month: input.month,
    coverage: input.coverage ?? null,
    lastSuccessAt: input.lastSuccessAt ?? null,
  }
  let reason = null
  if (!input.configured) reason = 'no-config'
  else if (!input.lastSuccessAt) reason = 'not-synced'
  else if (!input.coverage) reason = 'no-coverage'
  const status = reason
    ? 'no-data'
    : coverageStatus({ coverage: input.coverage, ...range })
  if (status === 'no-data') {
    return {
      ...base,
      status,
      reason: reason ?? 'outside-coverage',
      covered: null,
      employees: null,
      unmatchedPersons: { count: 0, personIds: [] },
    }
  }

  const covered = coveredRange({ coverage: input.coverage, ...range })
  const known = new Set(input.employeeIds)
  const live = input.sessions.filter(
    (s) => !s.deleted && s.workDate >= range.from && s.workDate <= range.to
  )
  const byEmployee = new Map()
  for (const s of live) {
    if (s.employeeId === null || !known.has(s.employeeId)) continue
    if (!byEmployee.has(s.employeeId)) byEmployee.set(s.employeeId, new Map())
    const days = byEmployee.get(s.employeeId)
    if (!days.has(s.workDate)) days.set(s.workDate, [])
    days.get(s.workDate).push({
      id: s.id,
      startAt: s.startAt,
      endAt: s.endAt,
      breakMinutes: s.breakMinutes,
      netMinutes: s.netMinutes,
      corrected: s.corrected,
      running: s.status === 'laufend',
      warnings: s.warnings,
      monthClosed: s.monthClosed,
    })
  }
  const employees = [...byEmployee.keys()]
    .sort((a, b) => a - b)
    .map((employeeId) => ({
      employeeId,
      days: [...byEmployee.get(employeeId).entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([date, list]) => ({
          date,
          sessions: list.sort((a, b) =>
            a.startAt < b.startAt ? -1 : a.startAt > b.startAt ? 1 : 0
          ),
        })),
    }))
  return {
    ...base,
    status,
    reason: null,
    covered,
    employees,
    unmatchedPersons: unmatchedPersons(live, input.employeeIds),
  }
}

/**
 * The box configuration: `ZEITERFASSUNG_URL` (base URL up to and including
 * `/api/integration/v1`; a bare host gets that path) and
 * `ZEITERFASSUNG_TOKEN` (`ze_int_…`). Both missing → `no-config`; one of
 * them missing or malformed → `bad_config`. The token is never part of the
 * returned `problem`.
 */
function parseConfig(urlValue, tokenValue) {
  const url = typeof urlValue === 'string' ? urlValue.trim() : ''
  const token = typeof tokenValue === 'string' ? tokenValue.trim() : ''
  if (!url && !token) return { state: 'no-config', url: null, token: null }
  if (!url || !token) {
    return {
      state: 'bad_config',
      url: null,
      token: null,
      problem: !url
        ? 'ZEITERFASSUNG_URL fehlt (ZEITERFASSUNG_TOKEN ist gesetzt).'
        : 'ZEITERFASSUNG_TOKEN fehlt (ZEITERFASSUNG_URL ist gesetzt).',
    }
  }
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    parsed = null
  }
  if (
    !parsed ||
    !['http:', 'https:'].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    return {
      state: 'bad_config',
      url: null,
      token: null,
      problem: 'ZEITERFASSUNG_URL ist keine gültige http(s)-Adresse.',
    }
  }
  if (!TOKEN_RE.test(token)) {
    return {
      state: 'bad_config',
      url: null,
      token: null,
      problem:
        'ZEITERFASSUNG_TOKEN hat nicht das Format ze_int_… (43 Zeichen).',
    }
  }
  let pathname = parsed.pathname.replace(/\/+$/, '')
  if (pathname === '') pathname = '/api/integration/v1'
  return {
    state: 'ok',
    url: `${parsed.protocol}//${parsed.host}${pathname}`,
    token,
  }
}

/** `YYYY-MM-DD` two years before `today` (retention of the read copy). */
function retentionCutoff(today) {
  return `${Number(today.slice(0, 4)) - 2}${today.slice(4)}`
}

module.exports = {
  CONTRACT_MAJOR,
  SCHEMAS,
  CONTRACT_ERRORS,
  MONTH_SNAPSHOT_FALLBACK_ERRORS,
  ERROR_MESSAGES,
  parsePersonRef,
  parseSchema,
  parseEnvelope,
  checkHealth,
  normalizeSession,
  mergeSessions,
  monthRange,
  coverageStatus,
  coveredRange,
  unmatchedPersons,
  istMonth,
  parseConfig,
  retentionCutoff,
}
