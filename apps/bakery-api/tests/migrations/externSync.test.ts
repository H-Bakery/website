/** TASK-111 T3a: additive Migration des Abgleichs - wiederholbar, umkehrbar. */
import { QueryTypes, Sequelize } from 'sequelize'

import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'
import { MIGRATIONS } from '../../src/db/migrations'

const NAME = '20271110000000-extern-sync.js'
const quiet = { log: () => undefined }

describe('Migration extern-sync (TASK-111 T3a)', () => {
  it('legt Tabelle und Spalten an, ist wiederholbar, füllt fehlende Schlüssel und lässt Daten bei down()', async () => {
    const { sequelize } = await openDatabase({ storage: ':memory:' })
    try {
      await runMigrations(sequelize, {
        ...quiet,
        migrations: MIGRATIONS.filter((m) => m.name !== NAME),
      })
      await sequelize.query(
        "INSERT INTO kunden_karten (karten_nummer, geheimnis_hash, status, created_at, updated_at) VALUES ('K7Q4M2', 'h', 'aktiv', datetime('now'), datetime('now'))"
      )
      await sequelize.query(
        "INSERT INTO kunden_buchungen (kunde_id, art, anzahl, created_at) VALUES (1, 'stempel', 1, datetime('now'))"
      )
      const migration = MIGRATIONS.find((m) => m.name === NAME)!.module
      const qi = sequelize.getQueryInterface()
      await migration.up(qi, Sequelize)
      await migration.up(qi, Sequelize)
      const [karte] = await sequelize.query<{ qr_schluessel: string }>(
        'SELECT qr_schluessel FROM kunden_karten',
        { type: QueryTypes.SELECT }
      )
      expect(karte.qr_schluessel).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(Object.keys(await qi.describeTable('eingang_entries'))).toContain(
        'vm_bestellung'
      )
      expect(
        Object.keys(await qi.describeTable('extern_sync_gesendet')).sort()
      ).toEqual(['art', 'gesendet_at', 'instanz', 'schluessel', 'version'])
      await migration.down(qi, Sequelize)
      await migration.down(qi, Sequelize)
      const tables = (await qi.showAllTables()).map((t) =>
        typeof t === 'string' ? t : (t as { tableName: string }).tableName
      )
      expect(tables).not.toContain('extern_sync_gesendet')
      // down() fasst die Buchungen nicht an
      const [b] = await sequelize.query<{ n: number }>(
        'SELECT COUNT(*) AS n FROM kunden_buchungen',
        { type: QueryTypes.SELECT }
      )
      expect(Number(b.n)).toBe(1)
      await migration.up(qi, Sequelize)
    } finally {
      await sequelize.close()
    }
  })
})
