/** TASK-106: additive Migration des Partnerportals - wiederholbar, umkehrbar, ohne Datenverlust. */
import { QueryTypes, Sequelize } from 'sequelize'

import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'
import { MIGRATIONS } from '../../src/db/migrations'

const NAME = '20271010000000-geschaeftskunden-partner.js'
const TABLES = [
  'extern_partner_zugaenge',
  'geschaeftskunden',
  'partner_bestellungen',
]
const quiet = { log: () => undefined }

async function present(sequelize: Sequelize): Promise<string[]> {
  const rows = await sequelize.query<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${TABLES.map(
      (t) => `'${t}'`
    ).join(',')})`,
    { type: QueryTypes.SELECT }
  )
  return rows.map((r) => r.name).sort()
}

async function columns(sequelize: Sequelize, table: string): Promise<string[]> {
  return Object.keys(await sequelize.getQueryInterface().describeTable(table))
}

describe('Migration geschaeftskunden-partner (TASK-106)', () => {
  it('legt Tabellen und Spalten an, ist wiederholbar und lässt sich zurücknehmen', async () => {
    const { sequelize } = await openDatabase({ storage: ':memory:' })
    try {
      await runMigrations(sequelize, quiet)
      expect(await present(sequelize)).toEqual(TABLES)
      expect(await columns(sequelize, 'invoices')).toContain(
        'business_customer_id'
      )
      expect(await columns(sequelize, 'preorders')).toContain(
        'business_customer_id'
      )

      const migration = MIGRATIONS.find((m) => m.name === NAME)!.module
      const qi = sequelize.getQueryInterface()
      await migration.up(qi, Sequelize)
      expect(await present(sequelize)).toEqual(TABLES)

      await migration.down(qi, Sequelize)
      expect(await present(sequelize)).toEqual([])
      expect(await columns(sequelize, 'invoices')).not.toContain(
        'business_customer_id'
      )
      expect(await columns(sequelize, 'preorders')).not.toContain(
        'business_customer_id'
      )
    } finally {
      await sequelize.close()
    }
  })

  it('der Login ist je Zugang eindeutig', async () => {
    const { sequelize } = await openDatabase({ storage: ':memory:' })
    try {
      await runMigrations(sequelize, quiet)
      const now = new Date().toISOString()
      await sequelize.query(
        `INSERT INTO geschaeftskunden (name, art, street, zip, city, active, created_at, updated_at) VALUES ('A','verein','','','',1,'${now}','${now}')`
      )
      const insert = () =>
        sequelize.query(
          `INSERT INTO extern_partner_zugaenge (geschaeftskunde_id, login, display_name, status, created_at, updated_at) VALUES (1,'a@example.test','A','eingeladen','${now}','${now}')`
        )
      await insert()
      await expect(insert()).rejects.toThrow()
    } finally {
      await sequelize.close()
    }
  })
})
