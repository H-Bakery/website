/**
 * Starts the pilot API: config → open SQLite → migrations (Umzug, static
 * list) → `initializeModels()` → idempotent partner seed → listen.
 *
 * The order matters: models are initialised against the schema the
 * migrations produced; `sequelize.sync()` is never called at runtime.
 */
import { fontsProblem } from './services/invoice-pdf'
import * as http from 'http'
import { Sequelize } from 'sequelize'

import { createApp } from './app'
import { createExternApp, ExternModule } from './routes/extern.routes'
import {
  ServerConfig,
  loadConfig,
  loadHqConfig,
  loadHqSyncConfig,
  loadZeiterfassungConfig,
} from './config/env'
import { openDatabase } from './db/database'
import { runMigrations } from './db/migrate'
import { initializeModels } from './models'
import { runPartnerSeeder } from './seeders/partner.seeder'
import { bootstrapAdmin } from './auth/users.service'
import { defaultProductsDir } from './services/hq-catalogue'
import { createGitHubTokenProvider } from './services/github-token'
import { HqEditsSync } from './services/hq-edits-sync.service'
import { HqSnapshotWriter } from './services/hq-snapshots.service'
import { pruneMonthSnapshots } from './services/zeiterfassung-monat.service'
import { ZeiterfassungSync } from './services/zeiterfassung-sync.service'

/** How long shutdown waits for running requests before cutting them. */
export const SHUTDOWN_DEADLINE_MS = 10_000

export interface RunningServer {
  server: http.Server
  /** Extern-only listener (127.0.0.1:EXTERN_PORT); null when EXTERN_API is off. */
  externServer: http.Server | null
  sequelize: Sequelize
  config: ServerConfig
  close: (deadlineMs?: number) => Promise<void>
}

export async function startServer(
  config: ServerConfig = loadConfig()
): Promise<RunningServer> {
  console.log(`[INFO] Starting bakery-api (${config.nodeEnv})`)
  // Before the database: a misconfigured hq must not migrate anything.
  const hq = loadHqConfig()
  const hqSync = loadHqSyncConfig()
  console.log(`[INFO] Database: ${config.dbPath}`)

  const { sequelize, info } = await openDatabase({
    storage: config.dbPath,
    busyTimeoutMs: config.dbBusyTimeoutMs,
    logSql: config.dbLogSql,
  })
  console.log(
    `[INFO] SQLite journal_mode=${info.journalMode} busy_timeout=${info.busyTimeoutMs}ms`
  )

  const migrations = await runMigrations(sequelize)
  console.log(
    `[INFO] Migrations: ${migrations.executed.length} applied, ${migrations.pending.length} pending`
  )

  await initializeModels(sequelize)
  await pruneMonthSnapshots().catch(() => {
    console.warn(
      '[WARN] Alte Schnappschüsse der Zeiterfassung konnten nicht gelöscht werden.'
    )
  })
  await runPartnerSeeder()
  // Development only (BOOTSTRAP_ADMIN_USER/_PASSWORD); production accounts
  // come from the create-user CLI.
  await bootstrapAdmin()

  if (config.isProduction && (!config.hqReportsDir || !config.hqFinanceDir)) {
    // Not fatal: the endpoints answer "keine Daten" - but on the box the
    // default `<website>/../hq` is almost certainly not the read clone.
    console.warn(
      '[WARN] HQ_REPORTS_DIR / HQ_FINANCE_DIR not set - reports, finance and Tagesziel read <website>/../hq/data.'
    )
  }
  const hqProductsDir = hq.productsDir ?? defaultProductsDir()
  const hqWriteDir = hq.writeDir
  console.log(`[INFO] hq products: ${hqProductsDir}`)
  console.log(
    hqWriteDir
      ? `[INFO] hq writes: commits in ${hqWriteDir}/products`
      : '[INFO] hq writes: HQ_WRITE_DIR not set, writing to the read dir (development)'
  )

  // B5b: push app/edits + one rolling PR; Z9: snapshots to main. Both retry
  // every 15 min (unref'd timers) and are stopped on close. The token is read
  // at the time of use (HQ_GITHUB_TOKEN_FILE: GitHub App token, renewed by
  // bakery-hq-token.timer) - never logged.
  const githubToken = createGitHubTokenProvider(hqSync)
  const edits = new HqEditsSync({
    writeDir: hqWriteDir,
    tokenProvider: githubToken,
    githubRepo: hqSync.githubRepo,
    githubApiUrl: hqSync.githubApiUrl,
    retryMs: hqSync.retryMs,
  })
  const snapshots = new HqSnapshotWriter({
    snapshotDir: hq.snapshotDir,
    tokenProvider: githubToken,
    retryMs: hqSync.retryMs,
  })
  if (githubToken.source === 'file') {
    console.log(`[INFO] hq GitHub token: read per use from ${githubToken.file}`)
  }
  console.log(
    edits.enabled
      ? `[INFO] hq write-back: app/edits -> PR in ${hqSync.githubRepo}`
      : `[INFO] hq write-back off: ${edits.disabledReason}`
  )
  console.log(
    snapshots.enabled
      ? `[INFO] hq snapshots: ${hq.snapshotDir} (data/production/** -> main)`
      : `[INFO] hq snapshots off: ${snapshots.status().reason}`
  )
  await edits.init()

  // TASK-073: read copy of the Zeiterfassung, polled every 10 min (unref'd
  // timer, stopped on close). Without ZEITERFASSUNG_URL/_TOKEN: no-config,
  // no request. The token never reaches a log line.
  const zeConfig = loadZeiterfassungConfig()
  for (const warning of zeConfig.warnings) console.warn(`[WARN] ${warning}`)
  const zeiterfassung = new ZeiterfassungSync({
    url: zeConfig.url,
    token: zeConfig.token,
    pollMs: zeConfig.pollMs,
    timeoutMs: zeConfig.timeoutMs,
  })

  const app = createApp({
    hqProducts: { productsDir: hqProductsDir, writeDir: hqWriteDir },
    hqSync: { edits, snapshots },
    sequelize,
    corsOrigins: config.corsOrigins,
    trustProxy: config.trustProxy,
    hq: { reportsDir: config.hqReportsDir, financeDir: config.hqFinanceDir },
    publicCatalogue: config.publicCatalogue,
    zeiterfassung,
  })
  if (config.publicCatalogue) {
    console.log('[INFO] PUBLIC_CATALOGUE: GET /api/products without a session')
  }
  const server = http.createServer(app)

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(config.port, config.host, () => {
        server.off('error', reject)
        resolve()
      })
    })
  } catch (error) {
    await sequelize.close().catch(() => undefined)
    throw error
  }
  console.log(
    `[INFO] bakery-api listening on http://${config.host ?? 'localhost'}:${
      config.port
    }`
  )
  // TASK-104: der Tunnel spricht NUR diesen Listener an (Caddy-Block "extern"),
  // der nur /api/extern kennt. Immer Loopback, unabhängig von HOST. Der Haupt-
  // Listener hängt den Router ebenfalls ein (Entwicklung, Tests, LAN) - das
  // ist unkritisch: dort schützt ihn derselbe Token-Check, und von außen ist
  // :5000 nie erreichbar.
  let externServer: http.Server | null = null
  const externModule = app.locals['extern'] as ExternModule | undefined
  if (externModule?.enabled) {
    const candidate = http.createServer(createExternApp(externModule))
    try {
      await new Promise<void>((resolve, reject) => {
        candidate.once('error', reject)
        candidate.listen(config.externPort, '127.0.0.1', () => {
          candidate.off('error', reject)
          resolve()
        })
      })
    } catch (error) {
      await new Promise<void>((resolve) => server.close(() => resolve()))
      await sequelize.close().catch(() => undefined)
      throw error
    }
    externServer = candidate
    console.log(
      `[INFO] extern API listening on http://127.0.0.1:${config.externPort} (only /api/extern)`
    )
  }
  // Rechnungen: ohne die Schriftdateien lässt sich kein PDF/A erzeugen - das
  // soll beim Start im Journal stehen, nicht erst beim ersten Ausstellen.
  const fonts = fontsProblem()
  if (fonts) {
    console.warn(
      `[WARN] ${fonts} - Rechnungen können nicht ausgestellt werden (docs/runbook.md §3.6).`
    )
  }
  edits.start()
  snapshots.start()
  zeiterfassung.start()
  // TASK-094: jede Minute 💤 → 👀, sobald geöffnet ist (nur mit
  // WHATSAPP_ANTWORTEN=an). Idempotent über ein bedingtes UPDATE, also auch
  // mit mehreren Prozessen sicher; unref'd, wird beim Schließen gestoppt.
  const eingangSweep = app.locals['eingangSweep'] as
    | (() => Promise<number>)
    | undefined
  let sweeping = false
  const eingangTimer = eingangSweep
    ? setInterval(() => {
        if (sweeping) return
        sweeping = true
        eingangSweep()
          .catch((error) =>
            // Nie Daten aus dem Eintrag ins Journal: nur die Art des Fehlers.
            console.warn(
              '[WARN] WhatsApp-Eingang: Öffnungszeit-Prüfung fehlgeschlagen:',
              error instanceof Error ? error.name : 'Error'
            )
          )
          .finally(() => {
            sweeping = false
          })
      }, 60_000)
    : null
  eingangTimer?.unref()
  // TASK-104: abgelaufene Sitzungen/Refresh-Tokens der externen Konten
  // wegräumen - beim Start und dann stündlich (unref'd, bei close gestoppt).
  const purgeExtern = () => {
    if (!externModule?.enabled) return
    externModule.auth.purgeExpired().catch((error) =>
      // Nie Inhalte ins Journal: nur die Art des Fehlers.
      console.warn(
        '[WARN] extern: Aufräumen alter Sitzungen fehlgeschlagen:',
        error instanceof Error ? error.name : 'Error'
      )
    )
  }
  purgeExtern()
  const externPurgeTimer = externModule?.enabled
    ? setInterval(purgeExtern, 60 * 60 * 1000)
    : null
  externPurgeTimer?.unref()
  // TASK-101: fällige, von Menschen freigegebene Beiträge → Kanal-Adapter
  // (nur „Test“). Bedingtes UPDATE im Dienst: auch mit mehreren Prozessen sicher.
  const beitraegeJob = app.locals['beitraegeJob'] as
    | (() => Promise<number>)
    | undefined
  const beitraegeLease = app.locals['beitraegeLease'] as
    | (() => Promise<void>)
    | undefined
  ;(app.locals['beitraegeStartup'] as (() => void) | undefined)?.()
  // TASK-111: Abgleich mit der öffentlichen VM (nur mit EXTERN_SYNC=an)
  ;(app.locals['externSyncStart'] as (() => unknown) | undefined)?.()
  let publishing = false
  const beitraegeTimer = beitraegeJob
    ? setInterval(() => {
        // Verlorene Aufträge zurücksetzen - auch wenn ein Lauf gerade hängt.
        void beitraegeLease?.().catch(() => undefined)
        if (publishing) return
        publishing = true
        Promise.resolve()
          .then(() => beitraegeJob())
          .catch((error) =>
            console.warn(
              '[WARN] Beiträge: Veröffentlichungslauf fehlgeschlagen:',
              error instanceof Error ? error.name : 'Error'
            )
          )
          .finally(() => {
            publishing = false
          })
      }, Math.max(1000, Number(process.env['BEITRAEGE_JOB_MS']) || 60_000))
    : null
  beitraegeTimer?.unref()
  // W4: catch up Backzettel deltas missed while no master data was loadable
  // (or written by the CLI import) - in the background, never fatal.
  const reconcile = app.locals['reconcileBackzettelDeltas'] as
    | (() => Promise<{ date: string; recorded: number | null }[]>)
    | undefined
  reconcile?.()
    .then((days) => {
      const recorded = days.filter((d) => d.recorded)
      if (recorded.length > 0) {
        console.log(
          `[INFO] Backzettel: Deltas nachgetragen für ${recorded
            .map((d) => `${d.date} (${d.recorded})`)
            .join(', ')}`
        )
      }
    })
    .catch((error) =>
      console.error('[WARN] Backzettel-Delta-Abgleich beim Start:', error)
    )

  let closing: Promise<void> | null = null
  const close = (deadlineMs = SHUTDOWN_DEADLINE_MS) => {
    if (!closing) {
      // Der Abgleich zuerst: kein neuer Lauf, während die Anfragen auslaufen
      const syncIdle = (
        app.locals['externSyncStop'] as (() => Promise<void>) | undefined
      )?.()
      closing = new Promise<void>((resolve) => {
        // Keep-alive sockets would hold server.close() open; drop idle ones
        // now and cut the rest after the deadline (systemd sends SIGKILL
        // after TimeoutStopSec otherwise, without closing the DB).
        const timer = setTimeout(() => {
          console.warn(
            `[WARN] Requests still open after ${deadlineMs} ms - closing connections`
          )
          server.closeAllConnections()
          externServer?.closeAllConnections()
        }, deadlineMs)
        timer.unref()
        const pending = [server, externServer].filter(
          (s): s is http.Server => s !== null
        )
        let open = pending.length
        for (const s of pending) {
          s.close(() => {
            open -= 1
            if (open === 0) {
              clearTimeout(timer)
              resolve()
            }
          })
          s.closeIdleConnections()
        }
      })
        .then(() => {
          edits.stop()
          snapshots.stop()
          zeiterfassung.stop()
          if (eingangTimer) clearInterval(eingangTimer)
          if (externPurgeTimer) clearInterval(externPurgeTimer)
          if (beitraegeTimer) clearInterval(beitraegeTimer)
          return zeiterfassung.idle()
        })
        .then(() => syncIdle)
        .then(() => sequelize.close())
        .then(() => undefined)
    }
    return closing
  }

  return { server, externServer, sequelize, config, close }
}
