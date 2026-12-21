/**
 * TASK-093: die Migration des WhatsApp-Eingangs ist additiv und idempotent,
 * die Nachricht ist je Quelle eindeutig, `down()` baut nur sich selbst zurück.
 */
/* eslint-disable @typescript-eslint/no-var-requires */
import { QueryTypes, Sequelize } from 'sequelize'
import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'

const migration = require('../../migrations/20270901000000-eingang.js')
const antworten = require('../../migrations/20270910000000-whatsapp-antworten.js')
const ki = require('../../migrations/20270920000000-whatsapp-ki.js')
const quiet = { log: () => undefined }

async function tables(sequelize: Sequelize): Promise<string[]> {
  const rows = await sequelize.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    { type: QueryTypes.SELECT }
  )
  return rows.map((r) => r.name)
}

describe('Migration WhatsApp-Eingang', () => {
  it('legt eingang_entries an, ist idempotent und baut nur sich selbst zurück', async () => {
    const { sequelize } = await openDatabase({ storage: ':memory:' })
    const qi = sequelize.getQueryInterface()
    try {
      await runMigrations(sequelize, quiet)
      expect(await tables(sequelize)).toContain('eingang_entries')
      expect(
        Object.keys(await qi.describeTable('eingang_entries')).sort()
      ).toEqual([
        'anonymized_at',
        // TASK-105 (Migration 20271020)
        'app_rueckfrage',
        // TASK-094 (Migration 20270910) kommt beim vollen Lauf dazu
        'chat_jid',
        'created_at',
        // TASK-105 (Migration 20271020)
        'extern_kunde_id',
        'handled_at',
        'handled_by',
        // TASK-095 (Migration 20270920)
        'handled_reason',
        'id',
        'kontext',
        'last_incoming_at',
        'message_id',
        'message_key',
        'parsed',
        'phone',
        'preorder_id',
        'push_name',
        'question_open_at',
        'raw_text',
        'reaction',
        'received_at',
        'reference',
        'reply_unseen_at',
        'source',
        'status',
        'updated_at',
        // TASK-111 T3a (Migration 20271110)
        'vm_bestellung',
      ])
      const before = await tables(sequelize)
      await migration.up(qi, Sequelize)
      expect(await tables(sequelize)).toEqual(before)
      const indexes = (await qi.showIndex('eingang_entries')) as Array<{
        name: string
        unique?: boolean
      }>
      expect(
        indexes.find((i) => i.name === 'eingang_entries_source_message_unique')
      ).toMatchObject({ unique: true })
      await ki.down(qi) // TASK-095 und 094 hängen an dieser Tabelle
      await antworten.down(qi)
      await migration.down(qi)
      const after = await tables(sequelize)
      expect(after).not.toContain('eingang_entries')
      expect(after).toEqual(
        before.filter(
          (t) =>
            !['eingang_entries', ...antworten.TABLES, ...ki.TABLES].includes(t)
        )
      )
    } finally {
      await sequelize.close()
    }
  })
})
