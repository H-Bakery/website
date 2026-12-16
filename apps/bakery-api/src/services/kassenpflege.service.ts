/**
 * Kassenpflege (TASK-098): die Liste „Bitte in der Kasse ändern“ aus hq
 * (`data/reports/scripts/kassenpflege.py --json`, nur lesend) plus das Abhaken
 * mit Datum in der App-DB. Es wird nichts in die Kasse und nichts in hq
 * geschrieben. Regeln: `docs/domains/kassenpflege.md`.
 */
import { execFile } from 'node:child_process'
import path from 'node:path'
import type { Request } from 'express'
import { QueryTypes } from 'sequelize'
import { audit } from '../auth/audit'
import { getSequelize } from '../models'
import { BackzettelError } from './backzettel.service'

/* eslint-disable @typescript-eslint/no-var-requires */
const { AUFGABEN, parseListe, zusammenfuehren } = require('./kassenpflege.core')
/* eslint-enable @typescript-eslint/no-var-requires */

export const SCRIPT = path.join('data', 'reports', 'scripts', 'kassenpflege.py')

export interface KassenpflegePunkt {
  art: string
  key: string
  titel: string
  wert: string
  [extra: string]: unknown
}

export interface KassenpflegeErledigt extends KassenpflegePunkt {
  wert: string
  erledigtAm: string
  erledigtVon: string | null
}

export type KassenpflegeAntwort =
  | {
      status: 'ok'
      stand: string | null
      kassendaten: { von: string | null; bis: string | null }
      /** Zählt nur Aufgaben (`offen`), nicht `zurKenntnis`. */
      anzahlOffen: number
      offen: KassenpflegePunkt[]
      /** Nur zur Kenntnis (kasse_ohne_hq, unklar): kein Abhaken nötig. */
      zurKenntnis: KassenpflegePunkt[]
      erledigt: KassenpflegeErledigt[]
    }
  | { status: 'no-config' | 'no-data'; message: string }

export interface KassenpflegeOptions {
  /** Wurzel des hq-Lese-Klons (`HQ_DIR`); ohne → `no-config`. */
  hqDir?: string | null
  /** Liefert die JSON-Ausgabe des Skripts (Tests; Standard: python3). */
  run?: (hqDir: string) => Promise<string>
  /** Zwischenspeicher in ms (Standard 60 s; 0 = aus). */
  cacheMs?: number
  now?: () => Date
  log?: (message: string) => void
}

/** Nur, was python3 und git brauchen - nicht die Umgebung der API (Schlüssel, Tokens). */
function scriptEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env['PATH'] ?? '/usr/local/bin:/usr/bin:/bin',
    LANG: 'C.UTF-8',
    PYTHONIOENCODING: 'utf-8',
  }
  if (process.env['HOME']) env['HOME'] = process.env['HOME']
  return env
}

function runScript(hqDir: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'python3',
      ['-I', path.join(hqDir, SCRIPT), '--json', '--hq', hqDir],
      {
        timeout: 30_000,
        maxBuffer: 8 * 1024 * 1024,
        cwd: hqDir,
        env: scriptEnv(),
      },
      (error, stdout) => (error ? reject(error) : resolve(stdout))
    )
  })
}

export function createKassenpflegeService(options: KassenpflegeOptions = {}) {
  const hqDir = options.hqDir?.trim() || null
  const run = options.run ?? runScript
  const cacheMs = options.cacheMs ?? 60_000
  const now = options.now ?? (() => new Date())
  let cache: { at: number; liste: ReturnType<typeof parseListe> } | null = null
  let inflight: Promise<ReturnType<typeof parseListe>> | null = null

  async function liste() {
    if (!hqDir) {
      return {
        fail: {
          status: 'no-config',
          message: 'Der hq-Ordner ist nicht eingerichtet (HQ_DIR).',
        },
      } as const
    }
    if (cache && cacheMs > 0 && Date.now() - cache.at < cacheMs) {
      return { liste: cache.liste }
    }
    // Gleichzeitige Anfragen bei kaltem Cache teilen sich einen Skriptlauf.
    inflight ??= (async () => {
      try {
        return parseListe(await run(hqDir))
      } catch (error) {
        options.log?.(
          `Kassenpflege: Skript fehlgeschlagen (${
            error instanceof Error ? error.message.slice(0, 200) : 'Fehler'
          })`
        )
        return null
      } finally {
        inflight = null
      }
    })()
    const parsed = await inflight
    if (!parsed) {
      return {
        fail: {
          status: 'no-data',
          message:
            'Die Kassenpflege-Liste konnte nicht berechnet werden (Skript in hq fehlt oder ist fehlgeschlagen).',
        },
      } as const
    }
    cache = { at: Date.now(), liste: parsed }
    return { liste: parsed }
  }

  async function erledigtMap() {
    const rows = await getSequelize().query<{
      punkt_key: string
      wert: string
      erledigt_am: string
      display_name: string | null
    }>(
      `SELECT e.punkt_key, e.wert, e.erledigt_am, u.display_name
         FROM kassenpflege_erledigt e LEFT JOIN users u ON u.id = e.erledigt_von`,
      { type: QueryTypes.SELECT, logging: false }
    )
    return new Map(
      rows.map((r) => [
        r.punkt_key,
        {
          wert: r.wert,
          erledigtAm: new Date(r.erledigt_am).toISOString(),
          erledigtVon: r.display_name,
        },
      ])
    )
  }

  async function read(): Promise<KassenpflegeAntwort> {
    const result = await liste()
    if ('fail' in result) return result.fail
    const { offen, erledigt, zurKenntnis } = zusammenfuehren(
      result.liste,
      await erledigtMap()
    )
    return {
      status: 'ok',
      stand: result.liste.stand,
      kassendaten: result.liste.kassendaten,
      anzahlOffen: offen.length,
      offen,
      zurKenntnis,
      erledigt,
    }
  }

  async function currentPoint(key: string) {
    const result = await liste()
    if ('fail' in result) {
      throw new BackzettelError(503, result.fail.status, result.fail.message)
    }
    const punkt = result.liste.punkte.find(
      (p: KassenpflegePunkt) => p.key === key
    )
    if (!punkt) {
      throw new BackzettelError(
        404,
        'not_found',
        'Diesen Punkt gibt es in der aktuellen Liste nicht (mehr).'
      )
    }
    return punkt as KassenpflegePunkt
  }

  /** Punkt abhaken; gespeichert wird der aktuelle Wert (Datum = jetzt). */
  async function erledigen(req: Request, key: string) {
    const punkt = await currentPoint(key)
    if (!AUFGABEN.includes(punkt.art)) {
      throw new BackzettelError(
        400,
        'validation_failed',
        'Dieser Punkt steht nur zur Kenntnis und braucht keinen Haken.'
      )
    }
    const db = getSequelize()
    await db.transaction(async (transaction) => {
      await db.query(
        `INSERT INTO kassenpflege_erledigt (punkt_key, wert, erledigt_am, erledigt_von)
         VALUES (:key, :wert, :now, :actor)
         ON CONFLICT (punkt_key) DO UPDATE SET wert = excluded.wert,
           erledigt_am = excluded.erledigt_am, erledigt_von = excluded.erledigt_von`,
        {
          replacements: {
            key,
            wert: punkt.wert,
            now: now().toISOString(),
            actor: req.user?.id,
          },
          transaction,
          logging: false,
        }
      )
      await audit(
        req,
        'update',
        'kassenpflege_erledigt',
        key,
        { art: punkt.art, wert: punkt.wert, erledigt: true },
        { transaction }
      )
    })
  }

  /** Haken zurücknehmen (der Punkt ist wieder offen). */
  async function wiederOeffnen(req: Request, key: string) {
    const db = getSequelize()
    await db.transaction(async (transaction) => {
      const vorhanden = await db.query(
        'SELECT 1 AS da FROM kassenpflege_erledigt WHERE punkt_key = :key',
        {
          replacements: { key },
          type: QueryTypes.SELECT,
          transaction,
          logging: false,
        }
      )
      if (vorhanden.length === 0) {
        throw new BackzettelError(
          404,
          'not_found',
          'Dieser Punkt ist nicht abgehakt.'
        )
      }
      await db.query(
        'DELETE FROM kassenpflege_erledigt WHERE punkt_key = :key',
        {
          replacements: { key },
          transaction,
          logging: false,
        }
      )
      await audit(
        req,
        'update',
        'kassenpflege_erledigt',
        key,
        { erledigt: false },
        { transaction }
      )
    })
  }

  return { read, erledigen, wiederOeffnen }
}

export type KassenpflegeService = ReturnType<typeof createKassenpflegeService>
