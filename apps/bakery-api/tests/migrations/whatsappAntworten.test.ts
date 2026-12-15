/**
 * TASK-094: die Migration der WhatsApp-Antworten ist additiv und umkehrbar.
 * Ein Eintrag aus der Zeit davor (ohne Chat-Felder) bleibt in beiden
 * Richtungen unverändert lesbar; Wiederholen ändert nichts.
 */
/* eslint-disable @typescript-eslint/no-var-requires */
import { QueryTypes, Sequelize } from 'sequelize'
import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'

const migration = require('../../migrations/20270910000000-whatsapp-antworten.js')
const quiet = { log: () => undefined }

async function columns(sequelize: Sequelize, table: string): Promise<string[]> {
  return Object.keys(
    await sequelize.getQueryInterface().describeTable(table)
  ).sort()
}

describe('Migration WhatsApp-Antworten', () => {
  it('ergänzt eingang_entries, legt drei Tabellen an und lässt sich zurückbauen', async () => {
    const { sequelize } = await openDatabase({ storage: ':memory:' })
    const qi = sequelize.getQueryInterface()
    try {
      await runMigrations(sequelize, quiet)
      // zurück in die Zeit davor, einen alten Eintrag anlegen
      await migration.down(qi)
      const old = await columns(sequelize, 'eingang_entries')
      expect(old).not.toContain('chat_jid')
      await sequelize.query(
        `INSERT INTO eingang_entries (source, message_id, reference, raw_text, status, received_at, created_at, updated_at)
         VALUES ('whatsapp', 'ALT-1', 'W-AAAA', 'synthetisch', 'neu', '2026-11-12 08:00:00', '2026-11-12 08:00:00', '2026-11-12 08:00:00')`
      )

      await migration.up(qi, Sequelize)
      expect(await columns(sequelize, 'eingang_entries')).toEqual(
        expect.arrayContaining([
          'chat_jid',
          'message_key',
          'reaction',
          'last_incoming_at',
          'question_open_at',
          'reply_unseen_at',
        ])
      )
      expect(await columns(sequelize, 'eingang_outbox')).toEqual(
        [
          'art',
          'attempts',
          'created_at',
          'created_by',
          'emoji',
          'entry_id',
          'error_code',
          'id',
          'kind',
          'lease_until',
          'queued_at',
          'sent_at',
          'status',
          'text',
          'updated_at',
          'wa_message_id',
        ].sort()
      )
      expect(await columns(sequelize, 'eingang_messages')).toEqual(
        [
          'created_at',
          'entry_id',
          'id',
          'message_id',
          'received_at',
          'text',
          'updated_at',
        ].sort()
      )
      expect(await columns(sequelize, 'app_settings')).toEqual(
        ['created_at', 'key', 'updated_at', 'updated_by', 'value'].sort()
      )
      // der alte Eintrag ist unverändert, die neuen Felder sind leer
      const [row] = await sequelize.query<Record<string, unknown>>(
        'SELECT * FROM eingang_entries',
        { type: QueryTypes.SELECT }
      )
      expect(row).toMatchObject({
        message_id: 'ALT-1',
        status: 'neu',
        chat_jid: null,
        message_key: null,
        reaction: null,
        reply_unseen_at: null,
      })

      // Wiederholen ändert nichts
      const tablesBefore = await qi.showAllTables()
      await migration.up(qi, Sequelize)
      expect(await qi.showAllTables()).toEqual(tablesBefore)

      // zurück: nur das eigene verschwindet, der Eintrag bleibt
      await migration.down(qi)
      await migration.down(qi) // wiederholbar
      const tables = (await qi.showAllTables()).map((t) =>
        typeof t === 'string' ? t : (t as { tableName: string }).tableName
      )
      for (const table of migration.TABLES) expect(tables).not.toContain(table)
      expect(await columns(sequelize, 'eingang_entries')).toEqual(old)
      const [kept] = await sequelize.query<Record<string, unknown>>(
        'SELECT message_id, raw_text FROM eingang_entries',
        { type: QueryTypes.SELECT }
      )
      expect(kept).toEqual({ message_id: 'ALT-1', raw_text: 'synthetisch' })
    } finally {
      await sequelize.close()
    }
  })
})
