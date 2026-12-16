/** TASK-105: additive Migration der Kunden-App - wiederholbar, umkehrbar. */
import { QueryTypes, Sequelize } from 'sequelize'

import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'
import { MIGRATIONS } from '../../src/db/migrations'

const NAME = '20271020000000-kunden-app.js'
const quiet = { log: () => undefined }

async function tables(sequelize: Sequelize): Promise<string[]> {
  const rows = await sequelize.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'kunden_%'",
    { type: QueryTypes.SELECT }
  )
  return rows.map((r) => r.name).sort()
}

async function entryColumns(sequelize: Sequelize): Promise<string[]> {
  return Object.keys(
    await sequelize.getQueryInterface().describeTable('eingang_entries')
  )
}

async function count(sequelize: Sequelize, table: string): Promise<number> {
  const [row] = await sequelize.query<{ n: number }>(
    `SELECT COUNT(*) AS n FROM ${table}`,
    { type: QueryTypes.SELECT }
  )
  return Number(row.n)
}

async function indexNames(sequelize: Sequelize, table: string) {
  const rows = await sequelize.query<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = '${table}' AND name NOT LIKE 'sqlite_%'`,
    { type: QueryTypes.SELECT }
  )
  return rows.map((r) => r.name).sort()
}

describe('Migration kunden-app (TASK-105)', () => {
  it('legt die Tabellen und Spalten an, ist wiederholbar und lässt sich zurücknehmen', async () => {
    const { sequelize } = await openDatabase({ storage: ':memory:' })
    try {
      await runMigrations(sequelize, quiet)
      expect(await tables(sequelize)).toEqual([
        'kunden_buchungen',
        'kunden_gutscheine',
        'kunden_karten',
        'kunden_scan_fehler',
        'kunden_stempelregeln',
      ])
      expect(await entryColumns(sequelize)).toEqual(
        expect.arrayContaining(['extern_kunde_id', 'app_rueckfrage'])
      )
      // alte Einträge bleiben gültig
      await sequelize.query(
        "INSERT INTO eingang_entries (source, message_id, reference, status, received_at, created_at, updated_at) VALUES ('whatsapp', 'm1', 'W-AAAA', 'neu', '2027-01-01', '2027-01-01', '2027-01-01')"
      )
      const migration = MIGRATIONS.find((m) => m.name === NAME)!.module
      await migration.up(sequelize.getQueryInterface(), Sequelize)
      expect(await tables(sequelize)).toHaveLength(5)
      await migration.down(sequelize.getQueryInterface(), Sequelize)
      expect(await tables(sequelize)).toEqual([])
      const rows = await sequelize.query(
        'SELECT message_id FROM eingang_entries',
        {
          type: QueryTypes.SELECT,
        }
      )
      expect(rows).toEqual([{ message_id: 'm1' }])
      // ein erneutes up() findet die stehengebliebenen Spalten
      await migration.up(sequelize.getQueryInterface(), Sequelize)
      expect(await tables(sequelize)).toHaveLength(5)
    } finally {
      await sequelize.close()
    }
  })

  it('down() mit gefüllten Tabellen: Eingang, Folgenachrichten und Indizes bleiben (Review #274)', async () => {
    const { sequelize } = await openDatabase({ storage: ':memory:' })
    try {
      await runMigrations(sequelize, quiet)
      const t = "'2027-01-01'"
      await sequelize.query(
        `INSERT INTO eingang_entries (id, source, message_id, reference, status, received_at, created_at, updated_at, extern_kunde_id, app_rueckfrage) VALUES (1, 'whatsapp', 'm1', 'W-AAAA', 'neu', ${t}, ${t}, ${t}, NULL, NULL), (2, 'app', 'app:1:abcdefgh', 'A-BBBB', 'neu', ${t}, ${t}, ${t}, 1, 'Geschnitten?')`
      )
      await sequelize.query(
        `INSERT INTO eingang_messages (entry_id, message_id, text, received_at, created_at, updated_at) VALUES (1, 'f1', 'Noch zwei Brötchen', ${t}, ${t}, ${t}), (2, 'f2', 'Danke', ${t}, ${t}, ${t})`
      )
      await sequelize.query(
        `INSERT INTO kunden_karten (id, karten_nummer, geheimnis_hash, status, created_at, updated_at) VALUES (1, 'K7Q4M2', 'x', 'aktiv', ${t}, ${t})`
      )
      await sequelize.query(
        `INSERT INTO kunden_buchungen (kunde_id, art, regel_id, anzahl, created_at) VALUES (1, 'stempel', 1, 2, ${t})`
      )
      await sequelize.query('PRAGMA foreign_keys = ON')
      const before = await indexNames(sequelize, 'eingang_entries')
      const migration = MIGRATIONS.find((m) => m.name === NAME)!.module
      await migration.down(sequelize.getQueryInterface(), Sequelize)

      expect(await tables(sequelize)).toEqual([])
      expect(await count(sequelize, 'eingang_entries')).toBe(2)
      expect(await count(sequelize, 'eingang_messages')).toBe(2)
      expect(await indexNames(sequelize, 'eingang_entries')).toEqual(before)
      expect(await entryColumns(sequelize)).toEqual(
        expect.arrayContaining(['extern_kunde_id', 'app_rueckfrage'])
      )
    } finally {
      await sequelize.close()
    }
  })
})
