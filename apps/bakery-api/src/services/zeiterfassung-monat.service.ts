import type { Request } from 'express'
import { QueryTypes, Transaction } from 'sequelize'
import { audit } from '../auth/audit'
import { getSequelize } from '../models'
import type { ZeiterfassungSync } from './zeiterfassung-sync.service'

/* eslint-disable @typescript-eslint/no-var-requires */
const {
  coverageStatus,
  coveredRange,
  ERROR_MESSAGES,
  MONTH_SNAPSHOT_FALLBACK_ERRORS,
  retentionCutoff,
} = require('./zeiterfassung.core')
const {
  mergeMonthResponses,
  monthBoundaryEmployees,
  normalizeMonthStatus,
  normalizeMonthSummary,
} = require('./zeiterfassung-monat.core')
const { berlinToday } = require('./backzettel-reference.core')
const { addDays } = require('./dienstplan-datum.core')
/* eslint-enable @typescript-eslint/no-var-requires */

type Coverage = { from: string; to: string } | null

interface MonthEvidence {
  month: string
  status: 'abgeschlossen' | 'offen' | 'no-data'
  closeHash: string | null
  coverage: Coverage
}

interface Payload extends MonthEvidence {
  closedAt: string | null
  invalidated?: boolean
  excessiveScope?: boolean
  persons: {
    personId: string
    personRef: string | null
    minutes: { worked: number | null; balanceDelta: number | null } | null
    openSessions: number | null
    daysWithWarnings: number | null
  }[]
}

interface Snapshot {
  close_hash: string
  payload: string
  fetched_at: string
  revised: number
}

interface MonthRead {
  payload: Payload | null
  error: string | null
  excessiveScope: boolean
  origin: 'live' | 'snapshot' | null
  changedAt: string | null
}

function snapshotCutoffMonth(today: string) {
  return retentionCutoff(today).slice(0, 7)
}

/** Behält den Monat der Fristgrenze, bis er vollständig älter als zwei Jahre ist. */
export async function pruneMonthSnapshots(
  today: string = berlinToday(new Date()),
  db = getSequelize()
) {
  const cutoffMonth = snapshotCutoffMonth(today)
  await db.query('DELETE FROM ze_month_snapshots WHERE month < :cutoffMonth', {
    replacements: { cutoffMonth },
    logging: false,
  })
  return cutoffMonth
}

export class ZeiterfassungMonat {
  private readonly pending = new Map<string, Promise<MonthRead>>()
  private readonly rejectedSnapshots = new Map<string, { closeHash: string }>()

  constructor(private readonly sync: ZeiterfassungSync) {}

  async read(
    req: Request,
    period: NonNullable<Coverage>,
    today: string,
    detail: boolean
  ) {
    const month = period.from.slice(0, 7)
    let pending = this.pending.get(month)
    if (!pending) {
      pending = this.readMonth(req, period, today).finally(() =>
        this.pending.delete(month)
      )
      this.pending.set(month, pending)
    }
    return this.withEvidence(await pending, period, detail)
  }

  /** Nutzt denselben Monatsstand für Simulationen ohne Schnappschuss-Schreibzugriff. */
  async readOnly(period: NonNullable<Coverage>, today: string) {
    return this.withEvidence(
      await this.readMonth(null, period, today),
      period,
      false
    )
  }

  private async withEvidence(
    result: MonthRead,
    period: NonNullable<Coverage>,
    detail: boolean
  ) {
    const hasPersons = Boolean(result.payload?.persons.length)
    const [readCopy, monthBoundaryEmployeeIds] = await Promise.all([
      detail && hasPersons
        ? this.sync.istMonth(period.from.slice(0, 7)).catch(() => null)
        : null,
      hasPersons ? this.readMonthBoundaries(period) : new Set<number>(),
    ])
    return { ...result, readCopy, monthBoundaryEmployeeIds }
  }

  private async readMonthBoundaries(period: NonNullable<Coverage>) {
    // Vertrag v1 liefert ISO-Zeitstempel in Berliner Ortszeit mit Offset.
    // Einschließlich Sitzungen, die bereits vor dem Monat begonnen haben.
    const sessions = await getSequelize().query<{
      employeeId: number
      workDate: string
      endAt: string
    }>(
      `SELECT employee_id AS employeeId, work_date AS workDate, end_at AS endAt
       FROM ze_work_sessions
       WHERE deleted = 0 AND status = 'abgeschlossen' AND employee_id IS NOT NULL
         AND work_date <= :to AND end_at >= :from
         AND (work_date < :from OR end_at >= :nextMonth)`,
      {
        replacements: { ...period, nextMonth: addDays(period.to, 1) },
        type: QueryTypes.SELECT,
        logging: false,
      }
    )
    return monthBoundaryEmployees(sessions, period) as Set<number>
  }

  private async latest(month: string, transaction?: Transaction) {
    const [row] = await getSequelize().query<Snapshot>(
      `SELECT close_hash, payload, fetched_at,
         EXISTS(SELECT 1 FROM ze_month_snapshots AS earlier
           WHERE earlier.month = latest.month AND earlier.rowid < latest.rowid) AS revised
       FROM ze_month_snapshots AS latest WHERE month = :month
       ORDER BY rowid DESC LIMIT 1`,
      {
        replacements: { month },
        transaction,
        type: QueryTypes.SELECT,
        logging: false,
      }
    )
    return row
  }

  private async readMonth(
    req: Request | null,
    period: NonNullable<Coverage>,
    today: string
  ): Promise<MonthRead> {
    const month = period.from.slice(0, 7)
    const rejectionAtStart = this.rejectedSnapshots.get(month)
    const empty = {
      payload: null,
      excessiveScope: false,
      origin: null,
      changedAt: null,
    }
    try {
      const cutoff = req
        ? await pruneMonthSnapshots(today)
        : snapshotCutoffMonth(today)
      for (const key of this.rejectedSnapshots.keys()) {
        if (key < cutoff) this.rejectedSnapshots.delete(key)
      }
      const retain = month >= cutoff
      const fresh = await this.sync.monthEnvelopes(month)
      const status = normalizeMonthStatus(month, fresh.status)
      const summary = normalizeMonthSummary(month, fresh.summary)
      const parsed = fresh.ok
        ? (mergeMonthResponses(period, status, summary) as {
            payload: Payload
            excessiveScope: boolean
          } | null)
        : null
      const error = fresh.ok ? 'invalid_response' : fresh.error ?? null
      const observed = (status ?? summary) as MonthEvidence | null
      const retryable = error && MONTH_SNAPSHOT_FALLBACK_ERRORS.includes(error)
      const saved =
        retain && (parsed ? !req : observed || retryable)
          ? await this.latest(month)
          : undefined
      const contradicted =
        saved &&
        [status, summary].some(
          (answer: MonthEvidence | null) =>
            answer &&
            (answer.status !== 'abgeschlossen' ||
              answer.closeHash !== saved.close_hash)
        )
      if (saved && contradicted) {
        if (req) await this.invalidate(month, saved)
        else this.rejectedSnapshots.set(month, { closeHash: saved.close_hash })
      }

      if (parsed) {
        const changedAt =
          req && retain
            ? await this.store(
                req,
                { ...parsed.payload, excessiveScope: parsed.excessiveScope },
                fresh.fetchedAt
              )
            : null
        // Ein bestätigter Abschluss in der Lohnschätzung darf die Sperre
        // lösen. Eine Beobachtung während dieses Abrufs bleibt wirksam.
        if (
          req &&
          retain &&
          parsed.payload.status === 'abgeschlossen' &&
          rejectionAtStart &&
          this.rejectedSnapshots.get(month) === rejectionAtStart
        ) {
          this.rejectedSnapshots.delete(month)
        }
        return { ...parsed, error: null, origin: 'live', changedAt }
      }

      if (
        saved &&
        retryable &&
        !contradicted &&
        this.rejectedSnapshots.get(month)?.closeHash !== saved.close_hash
      ) {
        const payload: Payload = JSON.parse(saved.payload)
        const coverage = observed
          ? observed.coverage &&
            coveredRange({ coverage: payload.coverage, ...observed.coverage })
          : payload.coverage
        if (
          payload.status === 'abgeschlossen' &&
          !payload.invalidated &&
          coverageStatus({ coverage, ...period }) !== 'no-data'
        ) {
          const excessiveScope =
            summary?.excessiveScope ||
            (payload.excessiveScope ??
              payload.persons.some(
                ({ minutes }) =>
                  minutes &&
                  minutes.worked !== null &&
                  minutes.balanceDelta === null
              ))
          return {
            payload: { ...payload, coverage },
            error,
            excessiveScope,
            origin: 'snapshot',
            changedAt: saved.revised
              ? payload.closedAt ?? saved.fetched_at
              : null,
          }
        }
      }
      return {
        ...empty,
        error,
        excessiveScope: summary?.excessiveScope ?? false,
        ...(observed && {
          payload: {
            month: observed.month,
            status: observed.status,
            closeHash: observed.closeHash,
            coverage: observed.coverage,
            closedAt: status?.closedAt ?? null,
            persons: [],
          },
          origin: 'live' as const,
        }),
      }
    } catch {
      // Keine SQL-Fehler mit Monatsinhalten weiterreichen.
      return { ...empty, error: 'store_failed' }
    }
  }

  private async invalidate(
    month: string,
    snapshot: Snapshot,
    transaction?: Transaction
  ) {
    const payload: Payload = JSON.parse(snapshot.payload)
    if (payload.invalidated || payload.status !== 'abgeschlossen') return
    await getSequelize().query(
      `UPDATE ze_month_snapshots SET payload = :payload
       WHERE month = :month AND close_hash = :closeHash AND payload = :previousPayload`,
      {
        transaction,
        logging: false,
        replacements: {
          month,
          closeHash: snapshot.close_hash,
          previousPayload: snapshot.payload,
          payload: JSON.stringify({ ...payload, invalidated: true }),
        },
      }
    )
  }

  private async store(req: Request, payload: Payload, fetchedAt: string) {
    const { month, closeHash, status, closedAt } = payload
    const sequelize = getSequelize()
    if (status !== 'abgeschlossen' && !(await this.latest(month))) return null
    return sequelize.transaction(
      { type: Transaction.TYPES.IMMEDIATE, logging: false },
      async (transaction) => {
        const previous = await this.latest(month, transaction)
        const options = { transaction, logging: false }
        if (status !== 'abgeschlossen') {
          if (previous) await this.invalidate(month, previous, transaction)
          return null
        }
        const same = previous?.close_hash === closeHash
        const replacements = {
          month,
          closeHash,
          payload: JSON.stringify(payload),
          fetchedAt,
        }
        if (same) {
          await sequelize.query(
            'UPDATE ze_month_snapshots SET payload = :payload WHERE month = :month AND close_hash = :closeHash AND payload <> :payload',
            { ...options, replacements }
          )
          return previous.revised ? closedAt ?? previous.fetched_at : null
        }
        // Wenn ein früherer Hash erneut erscheint, wird seine Kopie zum neuesten Stand.
        if (previous) {
          await sequelize.query(
            'DELETE FROM ze_month_snapshots WHERE month = :month AND close_hash = :closeHash',
            { ...options, replacements }
          )
        }
        await sequelize.query(
          'INSERT INTO ze_month_snapshots (month, close_hash, payload, fetched_at) VALUES (:month, :closeHash, :payload, :fetchedAt)',
          { ...options, replacements }
        )
        if (!previous) return null
        const [year, number] = month.split('-')
        await audit(
          req,
          'update',
          'ze_month_snapshot',
          month,
          {
            message: `Ist-Stand ${number}/${year} neu übernommen`,
          },
          { transaction }
        )
        return closedAt ?? fetchedAt
      }
    )
  }
}

export function monthReadStatus(read: MonthRead) {
  return {
    status: read.payload?.status ?? 'no-data',
    coverage: read.payload?.coverage ?? null,
    closedAt: read.payload?.closedAt ?? null,
    origin: read.origin,
    changedAt: read.changedAt,
    error: read.error,
    message: read.error ? ERROR_MESSAGES[read.error] ?? null : null,
    excessiveScope: read.excessiveScope,
  }
}
