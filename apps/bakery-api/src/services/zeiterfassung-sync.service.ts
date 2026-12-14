/**
 * TASK-073: reads the actual working times from the standalone
 * Zeiterfassung (integration contract v1, `1.0.0`) into a read copy
 * (`ze_work_sessions`, `ze_sync_state`). Pull only - the Verwaltung never
 * writes to the Zeiterfassung.
 *
 *   - every `pollMs` (default 10 min, `setInterval` + `unref`, like the hq
 *     timers): `GET /time-entries?since=<cursor>&limit=500` with
 *     `Authorization: Bearer <token>`, following `hasMore`/`nextCursor`.
 *     Each page, its `nextCursor` and `coverage` are stored in **one**
 *     transaction - an aborted round keeps the old cursor and the next round
 *     repeats the page (upsert, no duplicates).
 *   - errors by the code of the error envelope: `invalid_cursor` drops the
 *     cursor and reads from the start once; everything else keeps cursor and
 *     data and sets status `error` until the next round.
 *   - TASK-090: each session's `breaks` are kept (JSON, NULL = unknown); the
 *     migration that added them drops the cursor once, the next round reads
 *     from the start and fills them in for the same revision
 *     (`core.mergeSessions`).
 *   - a schema with another major version (`…/v2`) is refused, nothing is
 *     taken over.
 *   - without `ZEITERFASSUNG_URL`/`_TOKEN`: status `no-config`, no network
 *     polling. Local snapshot retention runs daily in every configuration.
 *
 * The token is only ever put into the `Authorization` header: never logged,
 * never in an answer, never in the audit log. The other side's German
 * `message` is not shown or stored - only its code. Rules live in
 * `zeiterfassung.core.js`.
 */
import { QueryTypes, Sequelize, Transaction } from 'sequelize'

import { getSequelize } from '../models'
import { pruneMonthSnapshots } from './zeiterfassung-monat.service'

/* eslint-disable @typescript-eslint/no-var-requires */
const core = require('./zeiterfassung.core')
const { berlinToday } = require('./backzettel-reference.core')
/* eslint-enable @typescript-eslint/no-var-requires */

export const DEFAULT_POLL_MS = 10 * 60 * 1000
export const DEFAULT_TIMEOUT_MS = 10_000
export const PAGE_LIMIT = 500
/** Safety net: pages per round (500 × 2000 = one million sessions). */
const MAX_PAGES = 2000
const SNAPSHOT_CLEANUP_MS = 24 * 60 * 60 * 1000

export type ZeStatus = 'ok' | 'no-config' | 'pending' | 'error'

export interface ZeSyncLog {
  info: (...args: unknown[]) => void
  warn: (...args: unknown[]) => void
}

export interface ZeiterfassungSyncOptions {
  /** `ZEITERFASSUNG_URL` (base URL incl. `/api/integration/v1`). */
  url?: string | null
  /** `ZEITERFASSUNG_TOKEN` (`ze_int_…`). */
  token?: string | null
  pollMs?: number
  timeoutMs?: number
  fetch?: typeof fetch
  now?: () => Date
  log?: ZeSyncLog
  sequelize?: () => Sequelize
}

export interface ZeNormalizedSession {
  id: string
  revision: number
  deleted: boolean
  personId?: string
  employeeId?: number | null
  workDate?: string
  startAt?: string
  endAt?: string | null
  status?: string
  /** TASK-090: `null` = not known (stored before breaks were kept). */
  breaks?: ZeBreak[] | null
  breakMinutes?: number | null
  netMinutes?: number | null
  corrected?: boolean
  warnings?: string[]
  monthClosed?: boolean
  updatedAt?: string | null
}

export interface ZeBreak {
  startAt: string
  endAt: string | null
}

export interface ZePresencePerson {
  sessionId: string
  employeeId: number | null
  name: string
  personKurz: string | null
  state: 'anwesend' | 'in_pause'
  since: string
  startAt: string
  breakSince: string | null
  workedMinutes: number
  breakMinutes: number
  openMinutes: number
  breaksUnknown: boolean
  forgotten: boolean
}

/** `GET /api/dienstplan/zeiterfassung/anwesend` (TASK-090). */
export interface ZePresenceView {
  status: ZeStatus
  error: string | null
  message: string | null
  stand: string | null
  ageMinutes: number | null
  stale: boolean
  /** From when the copy counts as stale (`null` without a read). */
  staleAt: string | null
  pollMs: number
  now: string
  thresholdMinutes: number
  people: ZePresencePerson[]
  /** Open sessions with an unreadable start time (not listed, not guessed). */
  unreadable: number
}

export interface ZeSyncState {
  cursor: string | null
  coverage: { from: string; to: string } | null
  lastAttemptAt: string | null
  lastSuccessAt: string | null
  lastError: string | null
  failingSince: string | null
}

export interface ZeStatusView {
  status: ZeStatus
  error: string | null
  message: string | null
  lastAttemptAt: string | null
  lastSuccessAt: string | null
  failingSince: string | null
  coverage: { from: string; to: string } | null
  unmatchedPersons: { count: number; personIds: string[] }
}

export interface RoundOutcome {
  ok: boolean
  error: string | null
  pages: number
  sessions: number
}

const DEFAULT_LOG: ZeSyncLog = {
  info: (...a) => console.log('[zeiterfassung]', ...a),
  warn: (...a) => console.warn('[zeiterfassung]', ...a),
}

/** A failed request: only the code travels, never a body or the token. */
class ZeRequestError extends Error {
  constructor(readonly code: string) {
    super(code)
    this.name = 'ZeRequestError'
  }
}

/** HTTP status → contract code, for answers without an error envelope. */
function codeForStatus(status: number): string {
  if (status === 401) return 'unauthorized'
  if (status === 403) return 'forbidden'
  if (status === 404) return 'not_found'
  if (status === 429) return 'rate_limited'
  if (status >= 500) return 'internal'
  if (status === 400) return 'bad_request'
  return 'invalid_response'
}

interface SessionRow {
  id: string
  revision: number
  deleted: number
  employee_id: number | null
  ze_person_id: string | null
  work_date: string | null
  start_at: string | null
  end_at: string | null
  status: string | null
  breaks?: string | null
  break_minutes: number | null
  net_minutes: number | null
  corrected: number | null
  warning_codes: string | null
  month_closed: number | null
  updated_at: string | null
}

/** Stored JSON → breaks; NULL, an old row or anything unreadable → `null`. */
function breaksFromRow(value: string | null | undefined): ZeBreak[] | null {
  if (value === null || value === undefined) return null
  try {
    return core.normalizeBreaks(JSON.parse(value))
  } catch {
    return null
  }
}

function fromRow(row: SessionRow): ZeNormalizedSession {
  let warnings: string[] = []
  try {
    const parsed = JSON.parse(row.warning_codes || '[]')
    if (Array.isArray(parsed)) warnings = parsed.map(String)
  } catch {
    warnings = []
  }
  return {
    id: row.id,
    revision: Number(row.revision),
    deleted: Boolean(row.deleted),
    personId: row.ze_person_id ?? undefined,
    employeeId: row.employee_id === null ? null : Number(row.employee_id),
    workDate: row.work_date ?? undefined,
    startAt: row.start_at ?? undefined,
    endAt: row.end_at,
    status: row.status ?? undefined,
    breaks: breaksFromRow(row.breaks),
    breakMinutes: row.break_minutes,
    netMinutes: row.net_minutes,
    corrected: Boolean(row.corrected),
    warnings,
    monthClosed: Boolean(row.month_closed),
    updatedAt: row.updated_at,
  }
}

export class ZeiterfassungSync {
  readonly configState: 'ok' | 'no-config' | 'bad_config'
  readonly pollMs: number
  readonly timeoutMs: number
  private readonly url: string | null
  /** Never logged, never returned. */
  #token: string | null
  private readonly configProblem: string | null
  private readonly fetchFn: typeof fetch
  private readonly now: () => Date
  private readonly log: ZeSyncLog
  private readonly db: () => Sequelize
  private timer: NodeJS.Timeout | null = null
  private snapshotCleanupTimer: NodeJS.Timeout | null = null
  private snapshotCleanup: Promise<unknown> | null = null
  private running: Promise<RoundOutcome> | null = null
  private healthChecked = false
  private stopping = false
  private lastLoggedError: string | null | undefined = undefined

  constructor(options: ZeiterfassungSyncOptions = {}) {
    const config = core.parseConfig(options.url, options.token)
    this.configState = config.state
    this.url = config.url
    this.#token = config.token
    this.configProblem = config.problem ?? null
    this.pollMs = options.pollMs ?? DEFAULT_POLL_MS
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.fetchFn = options.fetch ?? ((input, init) => fetch(input, init))
    this.now = options.now ?? (() => new Date())
    this.log = options.log ?? DEFAULT_LOG
    this.db = options.sequelize ?? getSequelize
  }

  /** URL and token are set and valid - requests may be made. */
  get configured(): boolean {
    return this.configState === 'ok'
  }

  /** Never contains the token (the toString of a sync must stay harmless). */
  toJSON(): Record<string, unknown> {
    return { configState: this.configState, url: this.url }
  }

  start(): void {
    if (!this.snapshotCleanupTimer) {
      this.snapshotCleanupTimer = setInterval(() => {
        this.snapshotCleanup ??= pruneMonthSnapshots(
          berlinToday(this.now()),
          this.db()
        )
          .catch(() =>
            this.log.warn(
              'Alte Monatsschnappschüsse konnten nicht gelöscht werden.'
            )
          )
          .finally(() => {
            this.snapshotCleanup = null
          })
      }, SNAPSHOT_CLEANUP_MS)
      this.snapshotCleanupTimer.unref()
    }
    if (this.configState === 'no-config') {
      this.log.info(
        'nicht eingerichtet (ZEITERFASSUNG_URL/ZEITERFASSUNG_TOKEN leer) - kein Abruf'
      )
      return
    }
    if (this.configState === 'bad_config') {
      this.log.warn(`${this.configProblem} - kein Abruf`)
      return
    }
    if (this.timer) return
    this.stopping = false
    this.log.info(
      `Abruf alle ${Math.round(this.pollMs / 1000)} s von ${this.url}`
    )
    this.timer = setInterval(() => {
      void this.syncOnce().catch((error) =>
        this.log.warn('Abruf fehlgeschlagen:', (error as Error)?.message)
      )
    }, this.pollMs)
    this.timer.unref()
    void this.syncOnce().catch((error) =>
      this.log.warn('Abruf fehlgeschlagen:', (error as Error)?.message)
    )
  }

  /** Stops the timer; a running round ends after its current page. */
  stop(): void {
    if (this.timer) clearInterval(this.timer)
    if (this.snapshotCleanupTimer) clearInterval(this.snapshotCleanupTimer)
    this.timer = null
    this.snapshotCleanupTimer = null
    this.stopping = true
  }

  /** Wartet auf laufenden Abruf und Bereinigung. */
  async idle(): Promise<void> {
    while (this.running || this.snapshotCleanup) {
      await Promise.allSettled([this.running, this.snapshotCleanup])
    }
  }

  /** One round; a round already running is joined, not doubled. */
  syncOnce(): Promise<RoundOutcome> {
    if (!this.configured) {
      return Promise.resolve({ ok: false, error: null, pages: 0, sessions: 0 })
    }
    if (!this.running) {
      this.running = this.round().finally(() => {
        this.running = null
      })
    }
    return this.running
  }

  // ------------------------------------------------------------ reading

  async readState(transaction?: Transaction): Promise<ZeSyncState> {
    const [row] = await this.db().query<Record<string, string | null>>(
      'SELECT * FROM ze_sync_state WHERE id = 1',
      { type: QueryTypes.SELECT, transaction }
    )
    return {
      cursor: row?.['cursor'] ?? null,
      coverage:
        row?.['coverage_from'] && row?.['coverage_to']
          ? { from: row['coverage_from'], to: row['coverage_to'] }
          : null,
      lastAttemptAt: row?.['last_attempt_at'] ?? null,
      lastSuccessAt: row?.['last_success_at'] ?? null,
      lastError: row?.['last_error'] ?? null,
      failingSince: row?.['failing_since'] ?? null,
    }
  }

  private async employeeIds(): Promise<number[]> {
    const rows = await this.db().query<{ id: number }>(
      'SELECT id FROM employees',
      { type: QueryTypes.SELECT }
    )
    return rows.map((r) => Number(r.id))
  }

  /** Status and error code of the read copy (shared by the views). */
  private syncStatus(state: ZeSyncState): {
    status: ZeStatus
    error: string | null
  } {
    if (this.configState === 'no-config') {
      return { status: 'no-config', error: null }
    }
    if (this.configState === 'bad_config') {
      return { status: 'error', error: 'bad_config' }
    }
    if (state.lastError) return { status: 'error', error: state.lastError }
    if (state.lastSuccessAt) return { status: 'ok', error: null }
    return { status: 'pending', error: null }
  }

  /** `GET /api/dienstplan/zeiterfassung/status`. */
  async status(): Promise<ZeStatusView> {
    const state = await this.readState()
    const { status, error } = this.syncStatus(state)

    const sessions = (
      await this.db().query<SessionRow>(
        'SELECT * FROM ze_work_sessions WHERE deleted = 0 AND (employee_id IS NULL OR employee_id NOT IN (SELECT id FROM employees))',
        { type: QueryTypes.SELECT }
      )
    ).map(fromRow)
    return {
      status,
      error,
      message: error ? core.ERROR_MESSAGES[error] ?? null : null,
      lastAttemptAt: state.lastAttemptAt,
      lastSuccessAt: state.lastSuccessAt,
      failingSince: state.failingSince,
      coverage: state.coverage,
      unmatchedPersons: core.unmatchedPersons(
        sessions,
        await this.employeeIds()
      ),
    }
  }

  /**
   * `GET /api/dienstplan/zeiterfassung/anwesend` (TASK-090): who is clocked
   * in right now, from the read copy (as fresh as the last round). Without
   * configuration nothing is read - `people: []`, status `no-config`. With a
   * broken configuration (`bad_config`) the copy is still shown like after
   * any other error, with its `stand` and `stale`.
   */
  async presence(
    thresholdMinutes: number = core.FORGOTTEN_THRESHOLD_MINUTES
  ): Promise<ZePresenceView> {
    const state = await this.readState()
    const { status, error } = this.syncStatus(state)
    const now = this.now()
    const hasCopy = this.configState !== 'no-config'
    let people: ZePresencePerson[] = []
    let unreadable = 0
    if (hasCopy) {
      const sessions = (
        await this.db().query<SessionRow>(
          "SELECT * FROM ze_work_sessions WHERE deleted = 0 AND status = 'laufend'",
          { type: QueryTypes.SELECT }
        )
      ).map(fromRow)
      const employees = (
        await this.db().query<{ id: number; display_name: string }>(
          'SELECT id, display_name FROM employees',
          { type: QueryTypes.SELECT }
        )
      ).map((e) => ({ id: Number(e.id), displayName: e.display_name }))
      ;({ people, unreadable } = core.presence({
        sessions,
        employees,
        now,
        thresholdMinutes,
      }))
    }
    const fresh = core.freshness({
      configured: hasCopy,
      lastSuccessAt: state.lastSuccessAt,
      now,
      pollMs: this.pollMs,
    })
    return {
      status,
      error,
      message: error ? core.ERROR_MESSAGES[error] ?? null : null,
      stand: fresh.stand,
      ageMinutes: fresh.ageMinutes,
      stale: fresh.stale,
      staleAt: fresh.staleAt,
      pollMs: this.pollMs,
      now: now.toISOString(),
      thresholdMinutes,
      people,
      unreadable,
    }
  }

  /** `GET /api/dienstplan/ist?monat=` (month already validated). */
  async istMonth(month: string): Promise<Record<string, unknown>> {
    const range = core.monthRange(month)
    const state = await this.readState()
    const sessions = this.configured
      ? (
          await this.db().query<SessionRow>(
            'SELECT * FROM ze_work_sessions WHERE deleted = 0 AND work_date BETWEEN :from AND :to',
            { type: QueryTypes.SELECT, replacements: range }
          )
        ).map(fromRow)
      : []
    const view = core.istMonth({
      month,
      configured: this.configured,
      lastSuccessAt: state.lastSuccessAt,
      coverage: state.coverage,
      sessions,
      employeeIds: await this.employeeIds(),
    })
    const sync = await this.status()
    return {
      ...view,
      sync: { status: sync.status, error: sync.error, message: sync.message },
    }
  }

  /** Monatsabruf auf Anfrage. Ein langsamer Dienst soll die Lohnansicht kaum bremsen. */
  async monthEnvelopes(month: string) {
    if (!this.configured) {
      return {
        ok: false as const,
        status: null,
        summary: null,
        error: this.configState === 'bad_config' ? 'bad_config' : null,
      }
    }
    const read = async (endpoint: string, schema: string) => {
      try {
        return core.parseEnvelope(
          await this.request(`/months/${month}/${endpoint}`, true, 2500),
          schema
        )
      } catch (error) {
        return {
          ok: false,
          error: error instanceof ZeRequestError ? error.code : 'network',
        }
      }
    }
    const [status, summary] = await Promise.all([
      read('status', core.SCHEMAS.monat),
      read('summary', core.SCHEMAS.monatssumme),
    ])
    if (status.ok && summary.ok) {
      return { ok: true as const, status, summary, fetchedAt: this.iso() }
    }
    const errors = [status.error, summary.error]
    return {
      ok: false as const,
      status: status.ok ? status : null,
      summary: summary.ok ? summary : null,
      error: errors.includes('unsupported_version')
        ? 'unsupported_version'
        : errors.find(
            (error) =>
              error && !core.MONTH_SNAPSHOT_FALLBACK_ERRORS.includes(error)
          ) ?? errors.find(Boolean),
    }
  }

  // ------------------------------------------------------------ internals

  private iso(): string {
    return this.now().toISOString()
  }

  private async request(
    path: string,
    withToken: boolean,
    timeoutMs = this.timeoutMs
  ): Promise<unknown> {
    const controller = new AbortController()
    const timer = setTimeout(
      () => controller.abort(),
      Math.min(this.timeoutMs, timeoutMs)
    )
    timer.unref?.()
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (withToken) headers['Authorization'] = `Bearer ${this.#token}`
    let response: Response
    try {
      response = await this.fetchFn(`${this.url}${path}`, {
        method: 'GET',
        headers,
        // A redirect could carry the token elsewhere - refuse it.
        redirect: 'error',
        signal: controller.signal,
      })
    } catch {
      clearTimeout(timer)
      throw new ZeRequestError(
        controller.signal.aborted ? 'timeout' : 'network'
      )
    }
    let body: unknown
    try {
      body = JSON.parse(await response.text())
    } catch {
      clearTimeout(timer)
      if (controller.signal.aborted) throw new ZeRequestError('timeout')
      throw new ZeRequestError(
        response.ok ? 'invalid_response' : codeForStatus(response.status)
      )
    }
    clearTimeout(timer)
    if (!response.ok) {
      const code =
        body &&
        typeof body === 'object' &&
        (body as { success?: unknown }).success === false &&
        core.CONTRACT_ERRORS.includes((body as { error?: unknown }).error)
          ? ((body as { error: string }).error as string)
          : codeForStatus(response.status)
      throw new ZeRequestError(code)
    }
    return body
  }

  private async round(): Promise<RoundOutcome> {
    const outcome: RoundOutcome = {
      ok: false,
      error: null,
      pages: 0,
      sessions: 0,
    }
    await this.writeState({ last_attempt_at: this.iso() })
    try {
      if (!this.healthChecked) {
        const health = core.checkHealth(
          core.parseEnvelope(
            await this.request('/health', false),
            core.SCHEMAS.health
          )
        )
        if (!health.ok) throw new ZeRequestError(health.error)
        this.healthChecked = true
      }
      let restarted = false
      let cursor = (await this.readState()).cursor
      for (;;) {
        // Shutdown: the stored pages and cursor stay, the next start resumes.
        if (this.stopping) return outcome
        if (outcome.pages >= MAX_PAGES) break
        const query = `?limit=${PAGE_LIMIT}${
          cursor ? `&since=${encodeURIComponent(cursor)}` : ''
        }`
        let body: unknown
        try {
          body = await this.request(`/time-entries${query}`, true)
        } catch (error) {
          if (
            error instanceof ZeRequestError &&
            error.code === 'invalid_cursor' &&
            cursor &&
            !restarted
          ) {
            // The other side no longer knows our cursor (e.g. restored from a
            // backup): read everything again - upsert keeps it correct.
            restarted = true
            cursor = null
            await this.writeState({ cursor: null })
            this.log.warn(
              'Lesestand unbekannt (invalid_cursor) - lese von vorn'
            )
            continue
          }
          throw error
        }
        const page = core.parseEnvelope(body, core.SCHEMAS.zeiten, {
          list: true,
        })
        if (!page.ok) throw new ZeRequestError(page.error)
        const sessions: (ZeNormalizedSession | null)[] = (
          page.data as unknown[]
        ).map(core.normalizeSession)
        if (sessions.some((s) => s === null)) {
          throw new ZeRequestError('invalid_response')
        }
        const next: string | null = page.nextCursor ?? cursor
        if (page.hasMore && (!page.nextCursor || page.nextCursor === cursor)) {
          // Would loop forever on the same page.
          throw new ZeRequestError('invalid_response')
        }
        await this.storePage(
          sessions as ZeNormalizedSession[],
          next,
          page.coverage
        )
        outcome.pages += 1
        outcome.sessions += sessions.length
        cursor = next
        if (!page.hasMore) break
      }
      await this.writeState({
        last_success_at: this.iso(),
        last_error: null,
        failing_since: null,
      })
      await this.prune()
      outcome.ok = true
      this.logChange(null)
      return outcome
    } catch (error) {
      // Anything that is not a request error happened on our side (DB).
      const code = error instanceof ZeRequestError ? error.code : 'store_failed'
      if (!(error instanceof ZeRequestError)) {
        this.log.warn('Abruf: unerwarteter Fehler', (error as Error)?.message)
      }
      const state = await this.readState()
      await this.writeState({
        last_error: code,
        failing_since: state.failingSince ?? this.iso(),
      })
      outcome.error = code
      this.logChange(code)
      return outcome
    }
  }

  /** Logs only when the outcome changes - no line every 10 minutes. */
  private logChange(code: string | null): void {
    if (this.lastLoggedError === code) return
    this.lastLoggedError = code
    if (code) this.log.warn(`Abruf fehlgeschlagen (${code})`)
    else this.log.info('Abruf in Ordnung')
  }

  /** Page + cursor + coverage in one transaction. */
  private async storePage(
    page: ZeNormalizedSession[],
    cursor: string | null,
    coverage: { from: string; to: string } | null
  ): Promise<void> {
    const sequelize = this.db()
    await sequelize.transaction(async (transaction) => {
      if (page.length > 0) {
        const ids = [...new Set(page.map((s) => s.id))]
        const existing = (
          await sequelize.query<SessionRow>(
            'SELECT * FROM ze_work_sessions WHERE id IN (:ids)',
            { type: QueryTypes.SELECT, replacements: { ids }, transaction }
          )
        ).map(fromRow)
        const merged = core.mergeSessions(existing, page)
        const byId = new Map<string, ZeNormalizedSession>(
          merged.sessions.map((s: ZeNormalizedSession) => [s.id, s])
        )
        const syncedAt = this.iso()
        for (const id of merged.changed as string[]) {
          const s = byId.get(id) as ZeNormalizedSession
          if (s.deleted) {
            // Tombstone: keep the row (never shown) so a replayed older
            // revision cannot bring the session back.
            await sequelize.query(
              `INSERT INTO ze_work_sessions (id, revision, deleted, synced_at)
               VALUES (:id, :revision, 1, :syncedAt)
               ON CONFLICT(id) DO UPDATE SET revision = excluded.revision,
                 deleted = 1, synced_at = excluded.synced_at`,
              {
                replacements: { id, revision: s.revision, syncedAt },
                transaction,
              }
            )
            continue
          }
          await sequelize.query(
            `INSERT INTO ze_work_sessions (id, revision, deleted, employee_id,
               ze_person_id, work_date, start_at, end_at, status, breaks,
               break_minutes, net_minutes, corrected, warning_codes,
               month_closed, updated_at, synced_at)
             VALUES (:id, :revision, 0, :employeeId, :personId, :workDate,
               :startAt, :endAt, :status, :breaks, :breakMinutes, :netMinutes,
               :corrected, :warnings, :monthClosed, :updatedAt, :syncedAt)
             ON CONFLICT(id) DO UPDATE SET revision = excluded.revision,
               deleted = 0, employee_id = excluded.employee_id,
               ze_person_id = excluded.ze_person_id,
               work_date = excluded.work_date, start_at = excluded.start_at,
               end_at = excluded.end_at, status = excluded.status,
               breaks = excluded.breaks,
               break_minutes = excluded.break_minutes,
               net_minutes = excluded.net_minutes,
               corrected = excluded.corrected,
               warning_codes = excluded.warning_codes,
               month_closed = excluded.month_closed,
               updated_at = excluded.updated_at,
               synced_at = excluded.synced_at`,
            {
              replacements: {
                id,
                revision: s.revision,
                employeeId: s.employeeId ?? null,
                personId: s.personId ?? null,
                workDate: s.workDate ?? null,
                startAt: s.startAt ?? null,
                endAt: s.endAt ?? null,
                status: s.status ?? null,
                breaks: Array.isArray(s.breaks)
                  ? JSON.stringify(s.breaks)
                  : null,
                breakMinutes: s.breakMinutes ?? null,
                netMinutes: s.netMinutes ?? null,
                corrected: s.corrected ? 1 : 0,
                warnings: JSON.stringify(s.warnings ?? []),
                monthClosed: s.monthClosed ? 1 : 0,
                updatedAt: s.updatedAt ?? null,
                syncedAt,
              },
              transaction,
            }
          )
        }
      }
      await this.writeState(
        {
          cursor,
          coverage_from: coverage?.from ?? null,
          coverage_to: coverage?.to ?? null,
        },
        transaction
      )
    })
  }

  private async writeState(
    fields: Record<string, string | null>,
    transaction?: Transaction
  ): Promise<void> {
    const keys = Object.keys(fields)
    await this.db().query(
      `INSERT INTO ze_sync_state (id, ${keys.join(', ')}) VALUES (1, ${keys
        .map((k) => `:${k}`)
        .join(', ')})
       ON CONFLICT(id) DO UPDATE SET ${keys
         .map((k) => `${k} = excluded.${k}`)
         .join(', ')}`,
      { replacements: fields, transaction }
    )
  }

  /** Retention like the source: sessions older than two years go. */
  private async prune(): Promise<void> {
    const cutoff = core.retentionCutoff(berlinToday(this.now()))
    // Tombstones of sessions never seen alive have no work date: by sync time.
    await this.db().query(
      'DELETE FROM ze_work_sessions WHERE work_date < :cutoff OR (work_date IS NULL AND synced_at < :cutoff)',
      { replacements: { cutoff } }
    )
  }
}
