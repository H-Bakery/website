/**
 * Einstellungen der VM-App (TASK-111 §2.3): nicht geheime Werte aus der
 * Umgebung (`/etc/bakery-extern/env`), Geheimnisse aus dem systemd-
 * Anmeldeordner (`$CREDENTIALS_DIRECTORY`, per `LoadCredential`), öffentliche
 * Schlüssel der Box aus `/etc/bakery-extern`.
 *
 *   PORT=5010            nur 127.0.0.1 (Caddy davor)
 *   DB_PATH              Datenbank (SQLite)
 *   MEDIEN_DIR           Medien-Dateien und Teile im Aufbau
 *   EXTERN_BASIS_URL     https://<host>, ohne Pfad: Präfix der Medien-Links
 *   MEDIEN_MAX_MB=2048   BOX_STILL_MIN=15   SNAPSHOT_MAX_ALTER_TAGE=7
 *   PARTNER=aus          bis Stufe 3 (`503 noch_nicht_verfuegbar`)
 *   VM_DEV_CORS          nur Entwicklung (ohne Caddy): `an` = jede Origin,
 *                        sonst Liste erlaubter Origins; ohne: **keine** CORS-Kopfzeilen
 *   EXTERN_KEY_DIR=/etc/bakery-extern   box.pub, box-neu.pub, box-neu.bis
 *   $CREDENTIALS_DIRECTORY/jwt-secret    Text (base64url), mindestens 32 Zeichen
 *   $CREDENTIALS_DIRECTORY/vm-sync-key   privater Ed25519-Schlüssel der VM (PEM)
 */
import { KeyObject } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'

import { defaultSettings, VmSettings } from './context'

/* eslint-disable @typescript-eslint/no-var-requires */
const sync = require('../services/extern-sync.core')
/* eslint-enable @typescript-eslint/no-var-requires */

export class VmConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VmConfigError'
  }
}

export interface VmConfig {
  port: number
  host: string
  dbPath: string
  settings: VmSettings
  partner: 'aus' | 'an'
  devCors: string[] | true | null
  keysDir: string
  credentialsDir: string | null
}

function intIn(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  min: number,
  max: number
): number {
  const raw = (env[name] ?? '').trim()
  if (raw === '') return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new VmConfigError(
      `${name} muss eine ganze Zahl von ${min} bis ${max} sein.`
    )
  }
  return n
}

export function loadVmConfig(env: NodeJS.ProcessEnv = process.env): VmConfig {
  const dbPath = (env['DB_PATH'] ?? '').trim()
  if (!dbPath) throw new VmConfigError('DB_PATH fehlt.')
  const medienDir = (env['MEDIEN_DIR'] ?? '').trim()
  if (!medienDir) throw new VmConfigError('MEDIEN_DIR fehlt.')
  const basisUrl = (env['EXTERN_BASIS_URL'] ?? '').trim().replace(/\/+$/, '')
  // https, ohne Pfad; `http://` nur für die lokale Entwicklung (Loopback)
  if (
    !/^https:\/\/[^\s/]+$/i.test(basisUrl) &&
    !/^http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?$/i.test(basisUrl)
  ) {
    throw new VmConfigError(
      'EXTERN_BASIS_URL muss mit https:// beginnen und darf keinen Pfad enthalten.'
    )
  }
  const cors = (env['VM_DEV_CORS'] ?? '').trim()
  const devCors =
    cors === ''
      ? null
      : /^(an|1|true)$/i.test(cors)
      ? true
      : cors
          .split(',')
          .map((s) => s.trim().replace(/\/+$/, ''))
          .filter(Boolean)
  if (cors !== '' && env['NODE_ENV'] === 'production') {
    throw new VmConfigError(
      'VM_DEV_CORS ist nur für die Entwicklung und mit NODE_ENV=production verboten (CORS macht Caddy).'
    )
  }
  const partner = (env['PARTNER'] ?? 'aus').trim().toLowerCase()
  if (partner !== 'aus') {
    throw new VmConfigError(
      'PARTNER=an gibt es erst mit Stufe 3; bis dahin muss es „aus“ sein.'
    )
  }
  return {
    port: intIn(env, 'PORT', 5010, 1, 65535),
    host: '127.0.0.1',
    dbPath,
    settings: defaultSettings({
      medienDir: path.resolve(medienDir),
      basisUrl,
      medienMaxMb: intIn(
        env,
        'MEDIEN_MAX_MB',
        sync.MEDIEN_MAX_MB,
        1,
        1_000_000
      ),
      boxStillMin: intIn(env, 'BOX_STILL_MIN', sync.BOX_STILL_MIN, 1, 1440),
      snapshotMaxAlterTage: intIn(
        env,
        'SNAPSHOT_MAX_ALTER_TAGE',
        sync.SNAPSHOT_MAX_ALTER_TAGE,
        1,
        365
      ),
    }),
    partner: 'aus',
    devCors,
    keysDir: (env['EXTERN_KEY_DIR'] ?? '/etc/bakery-extern').trim(),
    credentialsDir: (env['CREDENTIALS_DIRECTORY'] ?? '').trim() || null,
  }
}

/** Das JWT-Geheimnis als Text (base64url, mindestens 32 Zeichen), aus dem Anmeldeordner. */
export function loadJwtSecret(config: VmConfig): string {
  if (!config.credentialsDir) {
    throw new VmConfigError(
      'CREDENTIALS_DIRECTORY fehlt (systemd LoadCredential=).'
    )
  }
  let text: string
  try {
    text = fs
      .readFileSync(path.join(config.credentialsDir, 'jwt-secret'), 'utf8')
      .trim()
  } catch {
    throw new VmConfigError('jwt-secret fehlt im Anmeldeordner.')
  }
  if (text.length < 32) {
    throw new VmConfigError('jwt-secret ist kürzer als 32 Zeichen.')
  }
  return text
}

/** Privater Schlüssel der VM (Antwortsignatur). */
export function loadVmKey(config: VmConfig): KeyObject {
  if (!config.credentialsDir) {
    throw new VmConfigError(
      'CREDENTIALS_DIRECTORY fehlt (systemd LoadCredential=).'
    )
  }
  try {
    return sync.ladeSchluessel(
      fs.readFileSync(path.join(config.credentialsDir, 'vm-sync-key')),
      'private'
    )
  } catch {
    throw new VmConfigError(
      'vm-sync-key fehlt oder ist kein Ed25519-Schlüssel.'
    )
  }
}

/** Längste Gültigkeit von `box-neu.pub` ab dem Ablegen der Datei (Design §4.2). */
const BOX_NEU_MAX_TAGE = 14

/**
 * Öffentliche Schlüssel der Box: `box.pub` immer, `box-neu.pub` nur bis zu dem
 * Datum in `box-neu.bis` (höchstens 14 Tage nach dem Ablegen der Datei). Die
 * Funktion prüft die Frist bei **jedem** Aufruf, ein vergessener Schlüssel
 * verfällt also von selbst.
 */
export function loadBoxKeys(
  dir: string,
  now: () => Date = () => new Date()
): () => KeyObject[] {
  let aktiv: KeyObject
  try {
    aktiv = sync.ladeSchluessel(
      fs.readFileSync(path.join(dir, 'box.pub')),
      'public'
    )
  } catch {
    throw new VmConfigError('box.pub fehlt oder ist kein Ed25519-Schlüssel.')
  }
  let neu: { key: KeyObject; bis: number } | null = null
  const pubFile = path.join(dir, 'box-neu.pub')
  if (fs.existsSync(pubFile)) {
    const ignoriert = (grund: string) =>
      console.warn(`[WARN] box-neu.pub wird ignoriert: ${grund}`)
    try {
      const key = sync.ladeSchluessel(fs.readFileSync(pubFile), 'public')
      const bisText = fs
        .readFileSync(path.join(dir, 'box-neu.bis'), 'utf8')
        .trim()
      const nurDatum = /^\d{4}-\d{2}-\d{2}$/.test(bisText)
      const jetzt = now().getTime()
      const bis = Date.parse(nurDatum ? `${bisText}T23:59:59Z` : bisText)
      if (!Number.isFinite(bis)) {
        ignoriert('box-neu.bis ist weder Datum noch Zeitpunkt')
      } else if (bis < jetzt) {
        ignoriert('box-neu.bis liegt in der Vergangenheit (abgelaufen)')
      } else {
        const heute = new Date(jetzt).toISOString().slice(0, 10)
        // Nur ein Datum: Tage vergleichen (heute + 14 ist erlaubt); sonst Zeitpunkte
        const zuWeit = nurDatum
          ? Date.parse(`${bisText}T00:00:00Z`) >
            Date.parse(`${heute}T00:00:00Z`) + BOX_NEU_MAX_TAGE * 86_400_000
          : bis > jetzt + BOX_NEU_MAX_TAGE * 86_400_000
        if (zuWeit) {
          ignoriert('box-neu.bis liegt mehr als 14 Tage in der Zukunft')
        } else {
          // zusätzlich höchstens 14 Tage ab dem Ablegen der Datei (bis Tagesende UTC)
          const abgelegt = new Date(
            fs.statSync(pubFile).mtimeMs + BOX_NEU_MAX_TAGE * 86_400_000
          )
          const grenze = Date.parse(
            `${abgelegt.toISOString().slice(0, 10)}T23:59:59Z`
          )
          neu = { key, bis: Math.min(bis, grenze) }
        }
      }
    } catch {
      ignoriert('box-neu.pub oder box-neu.bis fehlt oder ist unlesbar')
    }
  }
  return () => (neu && now().getTime() <= neu.bis ? [aktiv, neu.key] : [aktiv])
}
