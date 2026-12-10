/**
 * TASK-073: the read copy of the Zeiterfassung is additive - two new tables,
 * idempotent, and its down() leaves the rest of the schema alone.
 */
/* eslint-disable @typescript-eslint/no-var-requires */
import { QueryTypes, Sequelize } from 'sequelize'
import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'

const migration = require('../../migrations/20270501000000-zeiterfassung-lesekopie.js')
const quiet = { log: () => undefined }

async function tables(sequelize: Sequelize): Promise<string[]> {
  const rows = await sequelize.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    { type: QueryTypes.SELECT }
  )
  return rows.map((r) => r.name)
}

describe('Migration Zeiterfassung-Lesekopie', () => {
  it('legt ze_work_sessions und ze_sync_state an, ist idempotent und baut nur sich selbst zurück', async () => {
    const { sequelize } = await openDatabase({ storage: ':memory:' })
    const qi = sequelize.getQueryInterface()
    try {
      await runMigrations(sequelize, quiet)
      const all = await tables(sequelize)
      expect(all).toEqual(
        expect.arrayContaining(['ze_work_sessions', 'ze_sync_state'])
      )
      expect(
        Object.keys(await qi.describeTable('ze_work_sessions')).sort()
      ).toEqual(
        [
          'break_minutes',
          'corrected',
          'deleted',
          'employee_id',
          'end_at',
          'id',
          'month_closed',
          'net_minutes',
          'revision',
          'start_at',
          'status',
          'synced_at',
          'updated_at',
          'warning_codes',
          'work_date',
          'ze_person_id',
        ].sort()
      )
      expect(
        Object.keys(await qi.describeTable('ze_sync_state')).sort()
      ).toEqual(
        [
          'coverage_from',
          'coverage_to',
          'cursor',
          'failing_since',
          'id',
          'last_attempt_at',
          'last_error',
          'last_success_at',
        ].sort()
      )
      await sequelize.query(
        `INSERT INTO ze_work_sessions (id, revision, synced_at) VALUES ('ws_a', 1, '2026-12-05T09:00:00.000Z')`
      )
      await migration.up(qi, Sequelize)
      expect(
        await sequelize.query('SELECT id FROM ze_work_sessions', {
          type: QueryTypes.SELECT,
        })
      ).toEqual([{ id: 'ws_a' }])
      await migration.down(qi, Sequelize)
      expect(await tables(sequelize)).toEqual(
        all.filter((t) => !['ze_work_sessions', 'ze_sync_state'].includes(t))
      )
    } finally {
      await sequelize.close()
    }
  })
})
