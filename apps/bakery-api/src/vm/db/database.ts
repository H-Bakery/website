/**
 * Datenbank der VM (TASK-111): SQLite wie auf der Box (WAL, `busy_timeout`,
 * eine Schreib-Transaktion nach der anderen, `BEGIN IMMEDIATE`) - und
 * `secure_delete`, damit gelöschte Personendaten nicht in freien Seiten
 * liegen bleiben (Design §7).
 *
 * Die Migrationen laufen mit einem kleinen eigenen Läufer statt mit Umzug:
 * `vm.js` bleibt klein, und der Ablauf ist derselbe wie `sequelize-cli`
 * (Tabelle `SequelizeMeta`, eine Zeile je angewandter Migration).
 */
import { QueryTypes, Sequelize } from 'sequelize'

import { openDatabase } from '../../db/database'
import type { OpenDatabaseOptions } from '../../db/database'
import { VM_MIGRATIONS, VmMigrationEntry } from './migrations'

interface Sqlite3Connection {
  exec?: (sql: string, cb: (error: Error | null) => void) => void
}

/**
 * Öffnet die Datenbank (WAL, busy_timeout) und schaltet `secure_delete` für
 * **jede** Verbindung ein (die Einstellung gilt je Verbindung, nicht je Datei).
 */
export async function openVmDatabase(
  options: OpenDatabaseOptions
): Promise<Sequelize> {
  const { sequelize } = await openDatabase(options)
  const manager = sequelize.connectionManager as unknown as {
    getConnection: (opts?: unknown) => Promise<Sqlite3Connection>
  }
  const original = manager.getConnection.bind(manager)
  const secured = new WeakSet<object>()
  manager.getConnection = async (opts?: unknown) => {
    const connection = await original(opts)
    if (connection && !secured.has(connection)) {
      secured.add(connection)
      await new Promise<void>((resolve, reject) => {
        connection.exec?.('PRAGMA secure_delete = ON', (error) =>
          error ? reject(error) : resolve()
        )
        if (!connection.exec) resolve()
      })
    }
    return connection
  }
  return sequelize
}

export interface VmMigrationResult {
  executed: string[]
}

/** Wendet alle noch fehlenden Migrationen der Reihe nach an. Wirft beim ersten Fehler. */
export async function runVmMigrations(
  sequelize: Sequelize,
  options: {
    migrations?: VmMigrationEntry[]
    log?: (message: string) => void
  } = {}
): Promise<VmMigrationResult> {
  const migrations = options.migrations ?? VM_MIGRATIONS
  const log =
    options.log ??
    ((message: string) => console.log(`[INFO] [migrate] ${message}`))
  const queryInterface = sequelize.getQueryInterface()
  await sequelize.query(
    'CREATE TABLE IF NOT EXISTS `SequelizeMeta` (`name` VARCHAR(255) NOT NULL PRIMARY KEY)'
  )
  const done = new Set(
    (
      await sequelize.query<{ name: string }>(
        'SELECT name FROM SequelizeMeta',
        {
          type: QueryTypes.SELECT,
        }
      )
    ).map((row) => row.name)
  )
  const executed: string[] = []
  for (const { name, module } of migrations) {
    if (done.has(name)) continue
    // Migration und Eintrag in einer Transaktion: eine halbe Migration bleibt nie stehen
    await sequelize.transaction(async (transaction) => {
      await module.up(queryInterface, Sequelize, { transaction })
      await sequelize.query('INSERT INTO SequelizeMeta (name) VALUES (?)', {
        replacements: [name],
        transaction,
      })
    })
    log(`migrated ${name}`)
    executed.push(name)
  }
  return { executed }
}
