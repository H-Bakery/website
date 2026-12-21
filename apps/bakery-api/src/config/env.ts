/**
 * Server configuration, read once from the environment.
 *
 * `loadEnvFile()` must run before anything reads `process.env` (B3's auth
 * service reads `JWT_SECRET` in `createApp()`). `main.ts` therefore imports
 * `./config/load-env` first; the CLI calls `loadEnvFile()` itself.
 */
import * as fs from 'fs'
import * as path from 'path'

export interface ServerConfig {
  nodeEnv: string
  isProduction: boolean
  port: number
  /**
   * Port of the second, extern-only listener (`EXTERN_PORT`, default 5001,
   * always 127.0.0.1): the tunnel's Caddy block points here, never at `port`.
   */
  externPort: number
  /**
   * Interface to listen on (`HOST`, e.g. `127.0.0.1` on the box behind Caddy).
   * Undefined = Node's default, all interfaces.
   */
  host: string | undefined
  /** Absolute path of the SQLite file, or `:memory:`. */
  dbPath: string
  /** Milliseconds a connection waits for a lock before SQLITE_BUSY. */
  dbBusyTimeoutMs: number
  /** Log every SQL statement (`DB_LOG_SQL=true`). */
  dbLogSql: boolean
  corsOrigins: string[]
  /**
   * Express `trust proxy` (`TRUST_PROXY`, default `loopback`): which hops may
   * set `X-Forwarded-For`. Decides `req.ip`, which the login rate limit keys on.
   */
  trustProxy: boolean | number | string
  /**
   * hq read clone paths (B4): `HQ_REPORTS_DIR` (holds `converted/`) and
   * `HQ_FINANCE_DIR`, resolved against `cwd`. Undefined = the modules'
   * default `<website>/../hq/data/{reports,finance}`.
   */
  hqReportsDir: string | undefined
  hqFinanceDir: string | undefined
  /**
   * `PUBLIC_CATALOGUE=1` (B12): `GET /api/products` (the approved hq
   * catalogue, the same data the public landing page shows) answers without
   * a session, for the customer shop. Default off - then every `/api` route
   * except login and health needs a session (D5).
   */
  publicCatalogue: boolean
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ConfigError'
  }
}

/** Default relative to the working directory - only allowed outside production. */
export const DEFAULT_DB_PATH = './data/bakery.db'
export const DEFAULT_PORT = 5000
export const DEFAULT_EXTERN_PORT = 5001
export const DEFAULT_BUSY_TIMEOUT_MS = 5000
export const DEFAULT_CORS_ORIGINS = [
  'http://localhost:4201', // bakery-management
  'http://localhost:4200', // bakery-shop
  'http://localhost:3000', // bakery-landing
  'http://localhost:4300', // bakery-delivery (B8: Fahrer-App gegen serve:api)
]

const DEV_JWT_SECRET =
  'dev-jwt-secret-do-not-use-in-production-minimum-32-chars'

/**
 * Loads `.env` from the working directory if there is one. Variables that are
 * already set (systemd `EnvironmentFile`, the shell) win over the file.
 */
export function loadEnvFile(cwd: string = process.cwd()): string | null {
  const file = path.join(cwd, '.env')
  if (!fs.existsSync(file)) return null
  const loader = (process as unknown as { loadEnvFile?: (p: string) => void })
    .loadEnvFile
  if (typeof loader !== 'function') return null
  loader(file)
  return file
}

/**
 * JWT secret policy. Production refuses to start without a real secret
 * (at least 32 characters, not the development default); in development a
 * fixed default keeps tokens valid across restarts. The auth service (B3)
 * refuses secrets shorter than 32 characters in every environment.
 */
export function ensureJwtSecret(env: NodeJS.ProcessEnv = process.env): void {
  const isProduction = env['NODE_ENV'] === 'production'
  const secret = env['JWT_SECRET']
  if (!secret) {
    if (isProduction) {
      throw new ConfigError(
        'JWT_SECRET is not set. Refusing to start in production without it.'
      )
    }
    console.warn(
      '[WARN] JWT_SECRET not set - using the development default. Never in production.'
    )
    env['JWT_SECRET'] = DEV_JWT_SECRET
    return
  }
  if (isProduction && (secret.length < 32 || secret === DEV_JWT_SECRET)) {
    throw new ConfigError(
      'JWT_SECRET must be at least 32 characters and not the development default in production.'
    )
  }
  if (secret.length < 32) {
    throw new ConfigError('JWT_SECRET must be at least 32 characters long.')
  }
}

export function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw === '') return DEFAULT_PORT
  const port = Number(raw)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ConfigError(`PORT must be an integer 1-65535, got "${raw}".`)
  }
  return port
}

export function parseExternPort(
  raw: string | undefined,
  mainPort: number
): number {
  if (raw === undefined || raw === '') return DEFAULT_EXTERN_PORT
  const port = Number(raw)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ConfigError(
      `EXTERN_PORT must be an integer 1-65535, got "${raw}".`
    )
  }
  if (port === mainPort) {
    throw new ConfigError('EXTERN_PORT must differ from PORT.')
  }
  return port
}

function parsePositiveInt(
  name: string,
  raw: string | undefined,
  fallback: number
): number {
  if (raw === undefined || raw === '') return fallback
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 0) {
    throw new ConfigError(
      `${name} must be a non-negative integer, got "${raw}".`
    )
  }
  return value
}

/**
 * `DB_PATH`: absolute path in production (required); in development it
 * defaults to `./data/bakery.db` and relative paths resolve against `cwd`.
 */
export function resolveDbPath(
  raw: string | undefined,
  isProduction: boolean,
  cwd: string = process.cwd()
): string {
  const value = raw && raw.trim() !== '' ? raw.trim() : undefined
  if (isProduction) {
    if (!value) {
      throw new ConfigError(
        'DB_PATH is required in production (absolute path, e.g. /var/lib/bakery/bakery.db).'
      )
    }
    if (value === ':memory:') {
      throw new ConfigError(
        'DB_PATH=:memory: is not allowed in production - every record would be lost on restart.'
      )
    }
    if (!path.isAbsolute(value)) {
      throw new ConfigError(
        `DB_PATH must be absolute in production, got "${value}".`
      )
    }
    // Sequelize would create missing directories and an empty database, so
    // a typo in the path would start silently on a blank DB.
    const dir = path.dirname(value)
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      throw new ConfigError(
        `The directory of DB_PATH does not exist in production: "${dir}".`
      )
    }
    return value
  }
  if (value === ':memory:') return value
  return path.resolve(cwd, value ?? DEFAULT_DB_PATH)
}

/**
 * `TRUST_PROXY`: unset → `loopback` (Caddy on the same box); `false`/`0` →
 * trust nobody; a number → that many hops; anything else is passed to
 * Express as is (e.g. `loopback, 10.0.0.0/8`).
 */
export function parseTrustProxy(
  raw: string | undefined
): boolean | number | string {
  const value = raw?.trim()
  if (!value) return 'loopback'
  if (value === 'false' || value === '0') return false
  if (value === 'true') {
    throw new ConfigError(
      'TRUST_PROXY=true would let every client fake its IP (and dodge the login rate limit). Use "loopback" or a hop count.'
    )
  }
  if (/^[0-9]+$/.test(value)) return Number(value)
  return value
}

/** Optional directory variable: trimmed, resolved against `cwd`, '' = unset. */
export function resolveOptionalDir(
  raw: string | undefined,
  cwd: string = process.cwd()
): string | undefined {
  const value = raw?.trim()
  return value ? path.resolve(cwd, value) : undefined
}

/** Wo die API hq liest und schreibt (B5, D6/D9). */
export interface HqConfig {
  /**
   * Lese-Klon `products/`: `HQ_PRODUCTS_DIR`, sonst `${HQ_DIR}/products`.
   * `null` außerhalb von Produktion = `<website>/../hq/products` (siehe
   * `defaultProductsDir()` in `hq-catalogue.ts`).
   */
  productsDir: string | null
  /** Wurzel des Schreib-Worktrees (`HQ_WRITE_DIR`), `null` = Entwicklung. */
  writeDir: string | null
  /**
   * Z9: zweiter Worktree auf `main` für `data/production/**`
   * (`HQ_SNAPSHOT_DIR`), `null` = keine Snapshots.
   */
  snapshotDir: string | null
}

/** B5b/Z9: Übertragung nach GitHub. */
export interface HqSyncConfig {
  /**
   * Fester Token: `HQ_GITHUB_TOKEN`, sonst - nur ohne `HQ_GITHUB_TOKEN_FILE` -
   * `GITHUB_TOKEN`. `null` und kein `tokenFile` = B5b aus.
   */
  token: string | null
  /**
   * `HQ_GITHUB_TOKEN_FILE` (Q3, GitHub-App): Datei mit einem Installations-
   * token, das `deploy/scripts/hq-token.sh` alle 30 min erneuert. Wird bei
   * jeder Verwendung neu gelesen (services/github-token.ts). `null`, wenn
   * `HQ_GITHUB_TOKEN` gesetzt ist - der feste Token gewinnt.
   */
  tokenFile: string | null
  /** `HQ_GITHUB_REPO`, Vorgabe `H-Bakery/hq`. */
  githubRepo: string
  /** `GITHUB_API_URL`, Vorgabe `https://api.github.com` (Tests: Fake-Server). */
  githubApiUrl: string
  /** `HQ_SYNC_RETRY_MS`, Vorgabe 15 min. */
  retryMs: number
}

export const DEFAULT_HQ_GITHUB_REPO = 'H-Bakery/hq'
export const DEFAULT_GITHUB_API_URL = 'https://api.github.com'
export const DEFAULT_HQ_SYNC_RETRY_MS = 15 * 60 * 1000

export function loadHqSyncConfig(
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd()
): HqSyncConfig {
  const value = (name: string) => env[name]?.trim() || undefined
  const repo = value('HQ_GITHUB_REPO') ?? DEFAULT_HQ_GITHUB_REPO
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new ConfigError(`HQ_GITHUB_REPO must be "owner/repo", got "${repo}".`)
  }
  const apiUrl = value('GITHUB_API_URL') ?? DEFAULT_GITHUB_API_URL
  if (!/^https?:\/\//.test(apiUrl)) {
    throw new ConfigError(`GITHUB_API_URL must be an http(s) URL.`)
  }
  const retryMs = parsePositiveInt(
    'HQ_SYNC_RETRY_MS',
    env['HQ_SYNC_RETRY_MS'],
    DEFAULT_HQ_SYNC_RETRY_MS
  )
  if (retryMs < 1000) {
    throw new ConfigError('HQ_SYNC_RETRY_MS must be at least 1000.')
  }
  // Vorrang: HQ_GITHUB_TOKEN > HQ_GITHUB_TOKEN_FILE > GITHUB_TOKEN.
  const explicitToken = value('HQ_GITHUB_TOKEN')
  const tokenFileRaw = explicitToken ? undefined : value('HQ_GITHUB_TOKEN_FILE')
  if (
    tokenFileRaw &&
    (env['NODE_ENV'] || 'development') === 'production' &&
    !path.isAbsolute(tokenFileRaw)
  ) {
    throw new ConfigError(
      `HQ_GITHUB_TOKEN_FILE must be absolute in production, got "${tokenFileRaw}".`
    )
  }
  return {
    token:
      explicitToken ??
      (tokenFileRaw ? undefined : value('GITHUB_TOKEN')) ??
      null,
    tokenFile: tokenFileRaw ? path.resolve(cwd, tokenFileRaw) : null,
    githubRepo: repo,
    githubApiUrl: apiUrl,
    retryMs,
  }
}

function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/**
 * hq-Verzeichnisse. In Produktion **müssen** Lese-Klon und Schreib-Worktree
 * gesetzt und absolut sein: ohne `HQ_WRITE_DIR` gingen Produktänderungen in den
 * Lese-Klon, den `hq-sync.sh` alle 10 min per `reset --hard` zurücksetzt - der
 * Benutzer sähe „gespeichert" und die Änderung wäre weg (D6). In jeder
 * Umgebung dürfen sich die beiden nicht überlappen.
 */
export function loadHqConfig(
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd()
): HqConfig {
  const isProduction = (env['NODE_ENV'] || 'development') === 'production'
  const value = (name: string) => {
    const raw = env[name]?.trim()
    return raw ? raw : undefined
  }
  const productsRaw =
    value('HQ_PRODUCTS_DIR') ??
    (value('HQ_DIR')
      ? path.join(value('HQ_DIR') as string, 'products')
      : undefined)
  const writeRaw = value('HQ_WRITE_DIR')

  if (isProduction) {
    if (!productsRaw) {
      throw new ConfigError(
        'HQ_PRODUCTS_DIR (or HQ_DIR) is required in production (absolute path of the read clone).'
      )
    }
    if (!path.isAbsolute(productsRaw)) {
      throw new ConfigError(
        `HQ_PRODUCTS_DIR must be absolute in production, got "${productsRaw}".`
      )
    }
    if (!writeRaw) {
      throw new ConfigError(
        'HQ_WRITE_DIR is required in production - product edits must never go into the read clone.'
      )
    }
    if (!path.isAbsolute(writeRaw)) {
      throw new ConfigError(
        `HQ_WRITE_DIR must be absolute in production, got "${writeRaw}".`
      )
    }
  }

  const snapshotRaw = value('HQ_SNAPSHOT_DIR')
  if (isProduction && snapshotRaw && !path.isAbsolute(snapshotRaw)) {
    throw new ConfigError(
      `HQ_SNAPSHOT_DIR must be absolute in production, got "${snapshotRaw}".`
    )
  }

  const productsDir = productsRaw ? path.resolve(cwd, productsRaw) : null
  const writeDir = writeRaw ? path.resolve(cwd, writeRaw) : null
  const snapshotDir = snapshotRaw ? path.resolve(cwd, snapshotRaw) : null
  // Die Wurzel des Lese-Klons: `HQ_DIR`; in Produktion ohne `HQ_DIR`
  // vorsichtshalber das Verzeichnis über `products/`.
  const hqDir = value('HQ_DIR')
  const readRoots = hqDir
    ? [path.resolve(cwd, hqDir)]
    : isProduction && productsDir
    ? [path.dirname(productsDir)]
    : []
  if (productsDir) readRoots.push(productsDir)
  const writers: [string, string | null][] = [
    ['HQ_WRITE_DIR', writeDir],
    ['HQ_SNAPSHOT_DIR', snapshotDir],
  ]
  for (const [name, dir] of writers) {
    if (!dir) continue
    for (const readRoot of readRoots) {
      if (isInside(dir, readRoot) || isInside(readRoot, dir)) {
        throw new ConfigError(
          `${name} ("${dir}") must be a separate clone, not inside or around the read clone ("${readRoot}").`
        )
      }
    }
  }
  // Z9: der main-Worktree ist ein eigener Worktree neben app/edits - nie
  // derselbe Pfad, nie darin (ein Commit nähme sonst die Dateien des anderen mit).
  if (
    writeDir &&
    snapshotDir &&
    (isInside(writeDir, snapshotDir) || isInside(snapshotDir, writeDir))
  ) {
    throw new ConfigError(
      `HQ_SNAPSHOT_DIR ("${snapshotDir}") must be its own worktree, not inside or around HQ_WRITE_DIR ("${writeDir}").`
    )
  }
  return { productsDir, writeDir, snapshotDir }
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd()
): ServerConfig {
  const nodeEnv = env['NODE_ENV'] || 'development'
  const isProduction = nodeEnv === 'production'
  const corsOrigins = env['CORS_ORIGIN']
    ? env['CORS_ORIGIN']
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean)
    : DEFAULT_CORS_ORIGINS

  return {
    nodeEnv,
    isProduction,
    port: parsePort(env['PORT']),
    externPort: parseExternPort(env['EXTERN_PORT'], parsePort(env['PORT'])),
    host: env['HOST']?.trim() || undefined,
    dbPath: resolveDbPath(env['DB_PATH'], isProduction, cwd),
    dbBusyTimeoutMs: parsePositiveInt(
      'DB_BUSY_TIMEOUT_MS',
      env['DB_BUSY_TIMEOUT_MS'],
      DEFAULT_BUSY_TIMEOUT_MS
    ),
    dbLogSql: env['DB_LOG_SQL'] === 'true',
    corsOrigins,
    trustProxy: parseTrustProxy(env['TRUST_PROXY']),
    hqReportsDir: resolveOptionalDir(env['HQ_REPORTS_DIR'], cwd),
    hqFinanceDir: resolveOptionalDir(env['HQ_FINANCE_DIR'], cwd),
    publicCatalogue: parseFlag('PUBLIC_CATALOGUE', env['PUBLIC_CATALOGUE']),
  }
}

/** `1`/`true`/`on`/`yes` → true, unset/`0`/`false`/`off`/`no` → false, else an error. */
function parseFlag(name: string, value: string | undefined): boolean {
  const v = value?.trim().toLowerCase()
  if (!v || ['0', 'false', 'off', 'no'].includes(v)) return false
  if (['1', 'true', 'on', 'yes'].includes(v)) return true
  throw new ConfigError(`${name} must be 1/true or 0/false, got "${value}".`)
}

/**
 * TASK-073: the standalone Zeiterfassung (contract v1). `url`/`token` are
 * handed to `ZeiterfassungSync` unchecked - it decides `no-config` /
 * `bad_config` itself, so a wrong value never stops the API. The token is
 * never logged. `ZEITERFASSUNG_POLL_MS` (default 10 min, at least 10 s) and
 * `ZEITERFASSUNG_TIMEOUT_MS` (default 10 s, 1 s to 60 s): an invalid value
 * falls back to the default and is reported in `warnings`.
 */
export interface ZeiterfassungConfig {
  url: string | null
  token: string | null
  pollMs: number
  timeoutMs: number
  warnings: string[]
}

export const DEFAULT_ZEITERFASSUNG_POLL_MS = 10 * 60 * 1000
export const DEFAULT_ZEITERFASSUNG_TIMEOUT_MS = 10_000

export function loadZeiterfassungConfig(
  env: NodeJS.ProcessEnv = process.env
): ZeiterfassungConfig {
  const warnings: string[] = []
  const int = (name: string, fallback: number, min: number, max: number) => {
    const raw = env[name]?.trim()
    if (!raw) return fallback
    const value = Number(raw)
    if (!Number.isInteger(value) || value < min || value > max) {
      warnings.push(
        `${name} must be an integer from ${min} to ${max}, got "${raw}" - using ${fallback}.`
      )
      return fallback
    }
    return value
  }
  return {
    url: env['ZEITERFASSUNG_URL']?.trim() || null,
    token: env['ZEITERFASSUNG_TOKEN']?.trim() || null,
    pollMs: int(
      'ZEITERFASSUNG_POLL_MS',
      DEFAULT_ZEITERFASSUNG_POLL_MS,
      10_000,
      24 * 60 * 60 * 1000
    ),
    timeoutMs: int(
      'ZEITERFASSUNG_TIMEOUT_MS',
      DEFAULT_ZEITERFASSUNG_TIMEOUT_MS,
      1000,
      60_000
    ),
    warnings,
  }
}

/**
 * TASK-111 T3a: der Abgleich der Box mit der öffentlichen VM
 * (`services/extern-sync`, Design §8.1). Standard **aus**: ohne `EXTERN_SYNC=an`
 * geht keine einzige Anfrage hinaus.
 *
 * Ist er an und fehlt etwas oder ist es ungültig, startet der Dienst nicht:
 * `fehler` nennt nur den **Namen** der Variable und was nicht stimmt, nie ihren
 * Wert (die Adressen und Schlüsselpfade bleiben aus dem Journal heraus).
 */
export interface ExternSyncConfig {
  aktiv: boolean
  /** `https://<host>` ohne Pfad (nur Entwicklung: `http://127.0.0.1:<port>`). */
  vmUrl: string | null
  /** `EXTERN_BASIS_URL`: Präfix der Medien-Links (§6), Pflicht bei `aktiv`. */
  basisUrl: string | null
  intervallS: number
  keyFile: string
  vmPubFile: string
  vmPubNeuFile: string
  /** `EXTERN_VM_UNSICHER_LOKAL=1`: nur Entwicklung, erlaubt `http://127.0.0.1`. */
  unsicherLokal: boolean
  /** Ordner der Zustandsdateien (`extern-sync.ok` / `.fehler`) für `health.sh`. */
  stateDir: string
  fehler: string[]
}

export const DEFAULT_EXTERN_SYNC_INTERVALL_S = 60

/** `https://host[:port]` ohne Pfad, Query, Zugangsdaten; sonst `null`. */
export function parseSyncOrigin(
  raw: string | undefined,
  unsicherLokal: boolean
): string | null {
  const value = raw?.trim()
  if (!value) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname !== '/' && url.pathname !== '') ||
    value.endsWith('?') ||
    value.endsWith('#')
  )
    return null
  const lokal =
    unsicherLokal && url.protocol === 'http:' && url.hostname === '127.0.0.1'
  if (url.protocol !== 'https:' && !lokal) return null
  if (!url.hostname) return null
  return url.origin
}

export function loadExternSyncConfig(
  env: NodeJS.ProcessEnv = process.env
): ExternSyncConfig {
  const fehler: string[] = []
  const flag = (name: string): boolean => {
    const v = env[name]?.trim().toLowerCase()
    if (!v || ['0', 'false', 'off', 'no', 'aus'].includes(v)) return false
    if (['1', 'true', 'on', 'yes', 'an'].includes(v)) return true
    fehler.push(`${name} muss „an“ oder „aus“ sein.`)
    return false
  }
  const aktiv = flag('EXTERN_SYNC')
  const unsicherLokal = flag('EXTERN_VM_UNSICHER_LOKAL')
  if (unsicherLokal && env['NODE_ENV']?.trim() === 'production') {
    fehler.push(
      'EXTERN_VM_UNSICHER_LOKAL ist im Betrieb (NODE_ENV=production) nicht erlaubt.'
    )
  }
  const dir = env['EXTERN_SYNC_STATE_DIR']?.trim()
  const dbPath = env['DB_PATH']?.trim()
  const stateDir =
    dir ||
    (dbPath && dbPath !== ':memory:'
      ? path.join(path.dirname(dbPath), 'state')
      : '/var/lib/bakery/state')
  const config: ExternSyncConfig = {
    aktiv,
    vmUrl: null,
    basisUrl: null,
    intervallS: DEFAULT_EXTERN_SYNC_INTERVALL_S,
    keyFile:
      env['EXTERN_SYNC_KEY_FILE']?.trim() || '/etc/bakery/extern-sync.key',
    vmPubFile:
      env['EXTERN_VM_PUBKEY_FILE']?.trim() || '/etc/bakery/extern-vm.pub',
    vmPubNeuFile:
      env['EXTERN_VM_PUBKEY_NEU_FILE']?.trim() ||
      '/etc/bakery/extern-vm-neu.pub',
    unsicherLokal,
    stateDir,
    fehler,
  }
  if (!aktiv) return { ...config, fehler: [] }
  const vmUrl = parseSyncOrigin(env['EXTERN_VM_URL'], unsicherLokal)
  if (!vmUrl) {
    fehler.push(
      'EXTERN_VM_URL fehlt oder ist ungültig (nur https://<host> ohne Pfad).'
    )
  }
  const basisUrl = parseSyncOrigin(env['EXTERN_BASIS_URL'], unsicherLokal)
  if (!basisUrl) {
    fehler.push(
      'EXTERN_BASIS_URL fehlt oder ist ungültig (Pflicht, nur https://<host> ohne Pfad).'
    )
  }
  const rawInterval = env['EXTERN_SYNC_INTERVALL_S']?.trim()
  if (rawInterval) {
    const n = Number(rawInterval)
    if (!Number.isInteger(n) || n < 15 || n > 3600) {
      fehler.push(
        'EXTERN_SYNC_INTERVALL_S muss eine ganze Zahl von 15 bis 3600 sein.'
      )
    } else {
      config.intervallS = n
    }
  }
  config.vmUrl = vmUrl
  config.basisUrl = basisUrl
  return config
}
