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

describe('Migration kunden-app (TASK-105)', () => {
  it('legt die Tabellen und Spalten an, ist wiederholbar und lässt sich zurücknehmen', async () => {
    const { sequelize } = await openDatabase({ storage: ':memory:' })
    try {
      await runMigrations(sequelize, quiet)
      expect(await tables(sequelize)).toEqual([
        'kunden_buchungen',
        'kunden_gutscheine',
        'kunden_karten',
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
      expect(await tables(sequelize)).toHaveLength(4)
      await migration.down(sequelize.getQueryInterface(), Sequelize)
      expect(await tables(sequelize)).toEqual([])
      expect(await entryColumns(sequelize)).not.toContain('extern_kunde_id')
      const rows = await sequelize.query(
        'SELECT message_id FROM eingang_entries',
        {
          type: QueryTypes.SELECT,
        }
      )
      expect(rows).toEqual([{ message_id: 'm1' }])
    } finally {
      await sequelize.close()
    }
  })
})
