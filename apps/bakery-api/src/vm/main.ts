/**
 * Einstieg der öffentlichen App auf der VM (`dist/apps/bakery-api/bundle/vm.js`,
 * TASK-111). Eigener Prozess, eigene Datenbank, Geheimnisse aus dem
 * systemd-Anmeldeordner.
 *
 *   node vm.js              startet den Server (127.0.0.1:PORT)
 *   node vm.js --migrieren  wendet nur die Migrationen an und endet (Deploy)
 *
 * Einstellungen: `vm/config.ts`. Die Migration läuft als **Dienstbenutzer**,
 * nie als root (sonst gehören `-wal`/`-shm` root und der Dienst startet nicht).
 */
import * as fs from 'fs'
import * as path from 'path'

import { startAufraeumen } from './aufraeumen'
import { createVmApp } from './app'
import {
  loadBoxKeys,
  loadJwtSecret,
  loadVmConfig,
  loadVmKey,
  VmConfigError,
} from './config'
import { openVmDatabase, runVmMigrations } from './db/database'

function version(): string {
  try {
    return fs.readFileSync(path.join(__dirname, 'VERSION'), 'utf8').trim()
  } catch {
    return 'dev'
  }
}

async function main(): Promise<void> {
  const config = loadVmConfig()
  const sequelize = await openVmDatabase({
    storage: config.dbPath,
    logSql: process.env['DB_LOG_SQL'] === 'true',
  })
  const result = await runVmMigrations(sequelize)
  if (process.argv.includes('--migrieren')) {
    console.log(
      `[INFO] [migrate] fertig (${result.executed.length} neue Migration(en))`
    )
    await sequelize.close()
    return
  }

  const app = createVmApp({
    sequelize,
    jwtSecret: loadJwtSecret(config),
    boxKeys: loadBoxKeys(config.keysDir),
    vmKey: loadVmKey(config),
    settings: config.settings,
    devCors: config.devCors,
    version: version(),
  })
  const handle = app.locals['vm'] as import('./app').VmHandle
  const server = app.listen(config.port, config.host, () => {
    console.log(
      `[INFO] bakery-extern lauscht auf ${config.host}:${config.port}`
    )
  })
  // Körper kommen von Caddy (30 s Lesefrist); darüber hinaus nichts offen lassen
  server.headersTimeout = 20_000
  server.requestTimeout = 120_000
  const aufraeumer = startAufraeumen(handle.aufraeumen)
  // Medien-Links gelten ≤ 1 h: abgelaufene Dateien sind nach Minuten weg, nicht erst nach einer Stunde
  const medienAufraeumer = startAufraeumen(handle.medienAufraeumen, 5 * 60_000)

  const shutdown = (signal: string) => {
    console.log(`[INFO] ${signal} erhalten, beende`)
    aufraeumer.stop()
    medienAufraeumer.stop()
    server.close(async () => {
      try {
        await handle.ctx.ereignisse.flush()
        await sequelize.close()
        process.exit(0)
      } catch {
        process.exit(1)
      }
    })
    setTimeout(() => process.exit(1), 10_000).unref()
  }
  process.once('SIGTERM', () => shutdown('SIGTERM'))
  process.once('SIGINT', () => shutdown('SIGINT'))
}

main().catch((error) => {
  if (error instanceof VmConfigError) {
    console.error(`[ERROR] ${error.message}`)
  } else {
    // Nur Name: Meldungen von Datenbank und Parsern können Werte enthalten
    console.error(
      `[ERROR] bakery-extern konnte nicht starten (${
        (error as Error | null)?.name ?? 'Error'
      })`
    )
  }
  process.exit(1)
})
