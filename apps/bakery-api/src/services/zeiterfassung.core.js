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
 *   - the month view of `GET /api/dienstplan/ist`,
 *   - the breaks of a session (`normalizeBreaks`, TASK-090) and who is at
 *     work right now (`presence`, `freshness`) for
 *     `GET /api/dienstplan/zeiterfassung/anwesend`.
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

/**
 * TASK-090: an open session counts as „Gehen vergessen?“ after more than
 * this many minutes. 11 h by owner decision of 2026-12-14 (P34 in
 * `docs/offene-fragen.md`): § 3 ArbZG allows at most 10 h of work a day, so a
 * session still open after 11 h exceeds that even with 1 h of breaks - the
 * stamp is almost certainly forgotten. The Zeiterfassung's own hint defaults
 * to 14 h; its warning `GEHEN_VERGESSEN` flags a session as well.
 */
const FORGOTTEN_THRESHOLD_MINUTES = 11 * 60
/** The read copy counts as stale after this many missed poll intervals. */
const STALE_POLL_FACTOR = 3
const MINUTE_MS = 60 * 1000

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
 * An ISO timestamp with date, time and offset (`Z` or `±hh:mm`), as the
 * contract sends them - without an offset `Date.parse` would read the box's
 * local zone.
 */
function isTimestamp(value) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(
      value
    ) &&
    !Number.isNaN(Date.parse(value))
  )
}

/**
 * TASK-090: `breaks` of one session → `[{ startAt, endAt|null }]` sorted by
 * start, or `null` = unknown. `null` for a missing field (an answer without
 * breaks) and for anything that does not match the contract: no array, an
 * entry without a valid `startAt`, an `endAt` before its `startAt`, more
 * than one open break (`endAt: null`), or a break that ends after the open
 * one started (the open break must be the last). Malformed breaks do not reject the
 * session - they only feed the presence view, which then says
 * `breaksUnknown` instead of guessing.
 */
function normalizeBreaks(raw) {
  if (!Array.isArray(raw)) return null
  const breaks = []
  let open = 0
  for (const entry of raw) {
    if (!isPlainObject(entry) || !isTimestamp(entry.startAt)) return null
    const endAt = entry.endAt ?? null
    if (endAt !== null) {
      if (!isTimestamp(endAt)) return null
      if (Date.parse(endAt) < Date.parse(entry.startAt)) return null
    } else {
      open += 1
    }
    breaks.push({ startAt: entry.startAt, endAt })
  }
  if (open > 1) return null
  breaks.sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))
  // A running break is the last one: nothing may start or end after it.
  const running = breaks.find((b) => b.endAt === null)
  if (running) {
    const from = Date.parse(running.startAt)
    for (const b of breaks) {
      if (b !== running && Date.parse(b.endAt) > from) return null
    }
  }
  return breaks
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
    breaks: normalizeBreaks(raw.breaks),
    breakMinutes: raw.breakMinutes ?? null,
    netMinutes: raw.netMinutes ?? null,
    corrected: raw.corrected === true,
    warnings,
    monthClosed: raw.monthClosed === true,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
  }
}

/**
 * TASK-090 refill: a live row stored before breaks were kept (`breaks`
 * unknown) is replaced by the same revision when that one brings breaks.
 * Never for tombstones, never by an older revision.
 */
function fillsBreaks(current, incoming) {
  return (
    !current.deleted &&
    !incoming.deleted &&
    current.breaks == null &&
    Array.isArray(incoming.breaks)
  )
}

/**
 * Upsert by `id`: the highest `revision` wins, `deleted: true` turns the
 * session into a tombstone (kept, never shown), an older or equal revision
 * after a newer one changes nothing (except that the same revision fills in
 * unknown breaks, see `fillsBreaks`). Idempotent - the same page twice gives
 * the same result. `existing` and `page` hold normalized sessions; the result
 * is the merged list (in the order first seen) and the ids that changed.
 */
function mergeSessions(existing, page) {
  const byId = new Map()
  for (const session of existing || []) byId.set(session.id, session)
  const changed = new Set()
  for (const session of page || []) {
    const current = byId.get(session.id)
    if (current && current.revision > session.revision) continue
    if (
      current &&
      current.revision === session.revision &&
      !fillsBreaks(current, session)
    ) {
      continue
    }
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
 * `…` + the last 4 characters of a ZE person id - enough to tell people
 * apart, not the id. Ids of 8 characters or fewer get no hint at all (the
 * contract's ids are opaque; 4 characters must stay a fraction of them).
 */
function shortPersonId(personId) {
  if (typeof personId !== 'string' || personId.length <= 8) return null
  return `…${personId.slice(-4)}`
}

/** Total length of the union of `[from, to]` intervals (ms). */
function unionMs(intervals) {
  const sorted = intervals
    .filter(([from, to]) => to > from)
    .sort((a, b) => a[0] - b[0])
  let total = 0
  let end = -Infinity
  for (const [from, to] of sorted) {
    if (to <= end) continue
    total += to - Math.max(from, end)
    end = to
  }
  return total
}

/**
 * TASK-090: freshness of the read copy. `stale` when the last successful
 * read is older than `STALE_POLL_FACTOR` poll intervals; `staleAt` is that
 * moment, so a client that cannot reload can still tell. Without
 * configuration or before the first read nothing is stale (the status says
 * `no-config` / `pending`).
 */
function freshness({ configured, lastSuccessAt, now, pollMs }) {
  const nowMs = now.getTime()
  const none = { stand: null, ageMinutes: null, stale: false, staleAt: null }
  if (!configured) return none
  const last = lastSuccessAt ? Date.parse(lastSuccessAt) : NaN
  if (Number.isNaN(last)) return { ...none, stand: lastSuccessAt ?? null }
  const staleAtMs = last + STALE_POLL_FACTOR * pollMs
  return {
    stand: lastSuccessAt,
    ageMinutes: Math.max(0, Math.floor((nowMs - last) / MINUTE_MS)),
    stale: nowMs > staleAtMs,
    staleAt: new Date(staleAtMs).toISOString(),
  }
}

/**
 * TASK-090: who is at work right now - one entry per open session
 * (`status: 'laufend'`, not deleted), sorted by start. Returns `{ people,
 * unreadable }`: an open session whose `startAt` cannot be read is not
 * guessed but counted in `unreadable`, so nobody can conclude „niemand da“.
 *
 *   input: `{ sessions, employees: [{ id, displayName }], now,
 *             thresholdMinutes? }` (sessions: normalized)
 *   entry: `{ sessionId, employeeId, name, personKurz, state
 *             ('anwesend' | 'in_pause'), since, startAt, breakSince,
 *             workedMinutes, breakMinutes, openMinutes, breaksUnknown,
 *             forgotten }`
 *
 * `workedMinutes` = now − start − finished breaks − the running break, whole
 * minutes, never negative. Breaks are clipped to start … now and counted as
 * a union (overlapping breaks only once, like the Zeiterfassung). With unknown
 * breaks (`breaks: null`, row read before TASK-090 and not refilled yet) the
 * session's `breakMinutes` stand in for the finished breaks, an open break
 * cannot be seen, the state is `anwesend` and `breaksUnknown: true`.
 * `forgotten` when open longer than `thresholdMinutes` (strictly more, like
 * the Zeiterfassung) or when the Zeiterfassung sent `GEHEN_VERGESSEN`. An
 * employee id the Verwaltung does not know counts as „ohne Zuordnung“; then
 * only `personKurz` (last 4 characters) hints at the ZE person.
 */
function presence(input) {
  const nowMs = input.now.getTime()
  const threshold = input.thresholdMinutes ?? FORGOTTEN_THRESHOLD_MINUTES
  const names = new Map(
    (input.employees || []).map((e) => [Number(e.id), e.displayName])
  )
  const people = []
  let unreadable = 0
  for (const s of input.sessions || []) {
    if (s.deleted || s.status !== 'laufend') continue
    const startMs = isTimestamp(s.startAt) ? Date.parse(s.startAt) : NaN
    if (Number.isNaN(startMs)) {
      unreadable += 1
      continue
    }
    const openMs = Math.max(0, nowMs - startMs)
    const clip = (ms) => Math.min(Math.max(ms, startMs), nowMs)
    let breakMs = 0
    let openBreak = null
    const breaksUnknown = !Array.isArray(s.breaks)
    if (breaksUnknown) {
      breakMs = isMinutes(s.breakMinutes)
        ? Math.min(openMs, s.breakMinutes * MINUTE_MS)
        : 0
    } else {
      const intervals = []
      for (const b of s.breaks) {
        const from = clip(Date.parse(b.startAt))
        if (b.endAt === null) {
          openBreak = { startAt: b.startAt }
          intervals.push([from, nowMs])
        } else {
          intervals.push([from, clip(Date.parse(b.endAt))])
        }
      }
      breakMs = Math.min(openMs, unionMs(intervals))
    }
    const openMinutes = Math.floor(openMs / MINUTE_MS)
    const known = s.employeeId !== null && names.has(s.employeeId)
    people.push({
      sessionId: s.id,
      employeeId: known ? s.employeeId : null,
      name: known ? names.get(s.employeeId) : 'ohne Zuordnung',
      personKurz: known ? null : shortPersonId(s.personId),
      state: openBreak ? 'in_pause' : 'anwesend',
      since: openBreak ? openBreak.startAt : s.startAt,
      startAt: s.startAt,
      breakSince: openBreak ? openBreak.startAt : null,
      workedMinutes: Math.floor((openMs - breakMs) / MINUTE_MS),
      breakMinutes: Math.floor(breakMs / MINUTE_MS),
      openMinutes,
      breaksUnknown,
      forgotten:
        openMinutes > threshold ||
        (Array.isArray(s.warnings) && s.warnings.includes('GEHEN_VERGESSEN')),
    })
  }
  people.sort(
    (a, b) =>
      Date.parse(a.startAt) - Date.parse(b.startAt) ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
  )
  return { people, unreadable }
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
  FORGOTTEN_THRESHOLD_MINUTES,
  STALE_POLL_FACTOR,
  CONTRACT_MAJOR,
  SCHEMAS,
  CONTRACT_ERRORS,
  MONTH_SNAPSHOT_FALLBACK_ERRORS,
  ERROR_MESSAGES,
  parsePersonRef,
  parseSchema,
  parseEnvelope,
  checkHealth,
  normalizeBreaks,
  normalizeSession,
  mergeSessions,
  monthRange,
  coverageStatus,
  coveredRange,
  unmatchedPersons,
  istMonth,
  freshness,
  presence,
  parseConfig,
  retentionCutoff,
}
