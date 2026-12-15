/** Migration TASK-095: Spalten und Zähler-Tabelle, additiv und umkehrbar. */
import { QueryTypes, Sequelize } from 'sequelize'

import { runMigrations } from '../../src/db/migrate'
import { openDatabase } from '../../src/db/database'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const migration = require('../../migrations/20270920000000-whatsapp-ki.js')
const quiet = { log: () => undefined }

async function columns(sequelize: Sequelize, table: string): Promise<string[]> {
  return Object.keys(await sequelize.getQueryInterface().describeTable(table))
}

describe('Migration WhatsApp-KI', () => {
  it('ergänzt eingang_entries, legt den Zähler an, ist wiederholbar und lässt alte Einträge in Ruhe', async () => {
    const { sequelize } = await openDatabase({ storage: ':memory:' })
    const qi = sequelize.getQueryInterface()
    try {
      await runMigrations(sequelize, quiet)
      await migration.down(qi)
      expect(await columns(sequelize, 'eingang_entries')).not.toContain(
        'kontext'
      )
      await sequelize.query(
        `INSERT INTO eingang_entries (source, message_id, reference, raw_text, status, received_at, created_at, updated_at)
         VALUES ('whatsapp', 'ALT-1', 'W-AAAA', 'synthetisch', 'neu', '2026-12-01 08:00:00', '2026-12-01 08:00:00', '2026-12-01 08:00:00')`
      )

      await migration.up(qi, Sequelize)
      await migration.up(qi, Sequelize) // wiederholbar
      expect(await columns(sequelize, 'eingang_entries')).toEqual(
        expect.arrayContaining(['kontext', 'handled_reason'])
      )
      expect(await columns(sequelize, 'eingang_ki_counters')).toEqual(
        expect.arrayContaining(['day', 'kind', 'count'])
      )
      const [row] = await sequelize.query<Record<string, unknown>>(
        'SELECT message_id, kontext, handled_reason FROM eingang_entries',
        { type: QueryTypes.SELECT }
      )
      expect(row).toEqual({
        message_id: 'ALT-1',
        kontext: null,
        handled_reason: null,
      })

      await migration.down(qi)
      await migration.down(qi)
      expect(await columns(sequelize, 'eingang_entries')).not.toContain(
        'handled_reason'
      )
      const tables = (await qi.showAllTables()).map((t) =>
        typeof t === 'string' ? t : (t as { tableName: string }).tableName
      )
      expect(tables).not.toContain('eingang_ki_counters')
    } finally {
      await sequelize.close()
    }
  })
})
