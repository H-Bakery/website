import type { Request } from 'express'
import { QueryTypes, Transaction } from 'sequelize'
import { audit } from '../auth/audit'
import { getSequelize } from '../models'
import { BackzettelError } from './backzettel.service'
import type { TargetBand } from './kennzahlen-woche.service'

/* eslint-disable @typescript-eslint/no-var-requires */
const { KPIS, validTargetBand } = require('./kennzahlen-woche.core')
const { isValidDate } = require('./reports.core')
/* eslint-enable @typescript-eslint/no-var-requires */

const EXPERIMENT_STATUS = [
  'geplant',
  'laeuft',
  'ausgewertet',
  'abgebrochen',
] as const
const EXPERIMENT_OUTCOMES = [
  'gewirkt',
  'nicht_nachweisbar',
  'geschadet',
] as const
type ExperimentStatus = (typeof EXPERIMENT_STATUS)[number]
type ExperimentOutcome = (typeof EXPERIMENT_OUTCOMES)[number]

interface ExperimentInput {
  hypothese: string
  messgroesse: string
  start: string
  ende: string
  status: ExperimentStatus
  ergebnis: string | null
  bewertung: ExperimentOutcome | null
}

type Experiment = ExperimentInput & { id: number }
const EXPERIMENT_FIELDS =
  'id, hypothese, messgroesse, start, ende, status, ergebnis, bewertung'

function invalid(message: string): never {
  throw new BackzettelError(400, 'validation_failed', message)
}

function objectBody(raw: unknown) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    invalid('Bitte die Eingaben als Objekt übermitteln.')
  }
  return raw as Record<string, unknown>
}

export function targetKey(key: string) {
  if (!Object.prototype.hasOwnProperty.call(KPIS, key)) {
    throw new BackzettelError(404, 'not_found', 'Diese Kennzahl gibt es nicht.')
  }
  return key
}

function bandInput(raw: unknown): TargetBand {
  const { min = null, max = null } = objectBody(raw)
  if (!validTargetBand(min, max)) {
    invalid(
      'Bitte mindestens eine gültige Zahl als Grenze angeben. Die Untergrenze darf nicht über der Obergrenze liegen.'
    )
  }
  return { min: min as number | null, max: max as number | null }
}

function experimentInput(raw: unknown): ExperimentInput {
  const body = objectBody(raw)
  function readText(
    key: string,
    label: string,
    limit: number,
    required = true
  ) {
    const value = body[key]
    if (!required && (value === undefined || value === null)) return ''
    if (
      typeof value !== 'string' ||
      (required && !value.trim()) ||
      value.trim().length > limit
    ) {
      invalid(
        `${label} bitte als Text mit ${required ? '1' : 'höchstens'} ${
          required ? 'bis ' : ''
        }${limit} Zeichen angeben.`
      )
    }
    return value.trim()
  }
  const hypothese = readText('hypothese', 'Die Hypothese', 2000)
  const messgroesse = readText('messgroesse', 'Die Messgröße', 1000)
  const ergebnis = readText('ergebnis', 'Das Ergebnis', 5000, false) || null
  const { start, ende, status = 'geplant', bewertung = null } = body
  if (
    typeof start !== 'string' ||
    typeof ende !== 'string' ||
    !isValidDate(start) ||
    !isValidDate(ende) ||
    ende < start
  ) {
    invalid(
      'Bitte gültige Daten für Start und Ende angeben. Das Ende darf nicht vor dem Start liegen.'
    )
  }
  if (!EXPERIMENT_STATUS.includes(status as ExperimentStatus))
    invalid('Der Status des Experiments ist ungültig.')
  if (
    bewertung !== null &&
    !EXPERIMENT_OUTCOMES.includes(bewertung as ExperimentOutcome)
  ) {
    invalid('Die Bewertung des Experiments ist ungültig.')
  }
  return {
    hypothese,
    messgroesse,
    start,
    ende,
    status: status as ExperimentStatus,
    ergebnis,
    bewertung: bewertung as ExperimentOutcome | null,
  }
}

export function experimentId(raw: string): number {
  const id = Number(raw)
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(id)) {
    invalid('Die Nummer des Experiments ist ungültig.')
  }
  return id
}

export async function readTarget(key: string, transaction?: Transaction) {
  const [band] = await getSequelize().query<TargetBand>(
    'SELECT min, max FROM kennzahlen_ziele WHERE kpi_key = :key',
    {
      replacements: { key },
      type: QueryTypes.SELECT,
      transaction,
      logging: false,
    }
  )
  return band ?? null
}

export async function writeTarget(req: Request, key: string, remove: boolean) {
  const band = remove ? null : bandInput(req.body)
  const db = getSequelize()
  return db.transaction(async (transaction) => {
    const old = await readTarget(key, transaction)
    if (
      (!old && !band) ||
      (old && band && old.min === band.min && old.max === band.max)
    )
      return band
    const options = { transaction, logging: false as const }
    if (!band) {
      await db.query('DELETE FROM kennzahlen_ziele WHERE kpi_key = :key', {
        ...options,
        replacements: { key },
      })
    } else {
      await db.query(
        `INSERT INTO kennzahlen_ziele (kpi_key, min, max, updated_at, updated_by)
         VALUES (:key, :min, :max, :now, :actor)
         ON CONFLICT (kpi_key) DO UPDATE SET min = excluded.min, max = excluded.max,
           updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
        {
          ...options,
          replacements: {
            key,
            ...band,
            now: new Date().toISOString(),
            actor: req.user?.id,
          },
        }
      )
    }
    await audit(
      req,
      !band ? 'delete' : old ? 'update' : 'create',
      'kennzahlen_ziel',
      key,
      null,
      { transaction }
    )
    return band
  })
}

export function listExperiments() {
  return getSequelize().query<Experiment>(
    `SELECT ${EXPERIMENT_FIELDS} FROM kennzahlen_experimente ORDER BY start DESC, id DESC`,
    { type: QueryTypes.SELECT, logging: false }
  )
}

export async function writeExperiment(req: Request, id?: number) {
  const input = experimentInput(req.body)
  const db = getSequelize()
  return db.transaction(async (transaction) => {
    const options = {
      replacements: {
        ...input,
        now: new Date().toISOString(),
        actor: req.user?.id,
      },
      transaction,
      logging: false as const,
    }
    if (id !== undefined) {
      const [old] = await db.query<Experiment>(
        `SELECT ${EXPERIMENT_FIELDS} FROM kennzahlen_experimente WHERE id = :id`,
        {
          replacements: { id },
          type: QueryTypes.SELECT,
          transaction,
          logging: false,
        }
      )
      if (!old)
        throw new BackzettelError(
          404,
          'not_found',
          'Das Experiment wurde nicht gefunden.'
        )
      if (
        Object.entries(input).every(
          ([key, value]) => old[key as keyof ExperimentInput] === value
        )
      )
        return old
      await db.query(
        `UPDATE kennzahlen_experimente SET hypothese = :hypothese, messgroesse = :messgroesse,
           start = :start, ende = :ende, status = :status, ergebnis = :ergebnis, bewertung = :bewertung,
           updated_at = :now, updated_by = :actor WHERE id = :id`,
        { ...options, replacements: { ...options.replacements, id } }
      )
      await audit(req, 'update', 'kennzahlen_experiment', id, null, {
        transaction,
      })
      return { id, ...input }
    }
    const [created] = await db.query(
      `INSERT INTO kennzahlen_experimente
         (hypothese, messgroesse, start, ende, status, ergebnis, bewertung, created_at, updated_at, created_by, updated_by)
       VALUES (:hypothese, :messgroesse, :start, :ende, :status, :ergebnis, :bewertung, :now, :now, :actor, :actor)`,
      { ...options, type: QueryTypes.INSERT }
    )
    await audit(req, 'create', 'kennzahlen_experiment', created, null, {
      transaction,
    })
    return { id: created, ...input }
  })
}
