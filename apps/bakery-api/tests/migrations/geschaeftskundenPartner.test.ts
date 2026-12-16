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

      const snapshot = async () =>
        sequelize.query<{ name: string; sql: string }>(
          `SELECT name, sql FROM sqlite_master WHERE tbl_name IN ('invoices','invoice_lines','preorders','preorder_items') AND name NOT LIKE '%business_customer%' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
          { type: QueryTypes.SELECT }
        )
      // Kindzeilen, die ein removeColumn (Tabelle neu bauen + CASCADE) vernichten würde
      const now = new Date().toISOString()
      await sequelize.query(
        `INSERT INTO preorders (code, channel, pickup_date, status, created_at, updated_at, customer_name) VALUES ('MIG-1','telefon','2099-01-01','offen','${now}','${now}','Synthetisch')`
      )
      const [pre] = await sequelize.query<{ id: number }>(
        `SELECT id FROM preorders WHERE code = 'MIG-1'`,
        { type: QueryTypes.SELECT }
      )
      await sequelize.query(
        `INSERT INTO preorder_items (preorder_id, product_id, product_name, quantity, unit_price, created_at, updated_at) VALUES (${pre.id},'musterweck','Musterweck',2,0.45,'${now}','${now}')`
      )
      await sequelize.query(
        `UPDATE preorders SET business_customer_id = 1 WHERE id = ${pre.id}`
      )
      const before = await snapshot()

      await migration.down(qi, Sequelize)
      // Die Werte sind weg: ein später neu angelegter Kunde mit id 1 (der
      // AUTOINCREMENT-Zähler fällt mit der Tabelle) sähe sonst alte Daten.
      const orphans = await sequelize.query(
        `SELECT 1 FROM preorders WHERE business_customer_id IS NOT NULL`,
        { type: QueryTypes.SELECT }
      )
      expect(orphans).toHaveLength(0)
      expect(await present(sequelize)).toEqual([])
      // Die nullable Spalten bleiben (removeColumn baut auf SQLite die Tabelle neu auf) ...
      expect(await columns(sequelize, 'invoices')).toContain(
        'business_customer_id'
      )
      expect(await columns(sequelize, 'preorders')).toContain(
        'business_customer_id'
      )
      // ... Kindzeilen, übrige Indizes und Tabellendefinitionen sind unverändert
      expect(await snapshot()).toEqual(before)
      const items = await sequelize.query(
        `SELECT 1 FROM preorder_items WHERE preorder_id = ${pre.id}`,
        { type: QueryTypes.SELECT }
      )
      expect(items).toHaveLength(1)
      // eigene Indizes der Spalten sind weg
      const idx = await sequelize.query<{ name: string }>(
        `SELECT name FROM sqlite_master WHERE type='index' AND name LIKE '%business_customer%'`,
        { type: QueryTypes.SELECT }
      )
      expect(idx).toHaveLength(0)
      // und up() läuft danach wieder sauber
      await migration.up(qi, Sequelize)
      expect(await present(sequelize)).toEqual(TABLES)
    } finally {
      await sequelize.close()
    }
  })

  it('ein Backschrank gehört höchstens einem Geschäftskunden', async () => {
    const { sequelize } = await openDatabase({ storage: ':memory:' })
    try {
      await runMigrations(sequelize, quiet)
      const now = new Date().toISOString()
      const insert = (partner: string) =>
        sequelize.query(
          `INSERT INTO geschaeftskunden (name, art, partner_id, street, zip, city, active, created_at, updated_at) VALUES ('A','backschrank',${partner},'','','',1,'${now}','${now}')`
        )
      await insert('NULL')
      await insert('NULL')
      await insert('7')
      await expect(insert('7')).rejects.toThrow()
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
