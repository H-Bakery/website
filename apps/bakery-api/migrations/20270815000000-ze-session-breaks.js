'use strict'

/**
 * TASK-090 („Wer ist da“): the read copy of the Zeiterfassung keeps the
 * breaks of every session.
 *
 *   ze_work_sessions.breaks   TEXT NULL   JSON `[{ startAt, endAt|null }]`
 *                                         as delivered (normalized); NULL =
 *                                         not known (read before TASK-090,
 *                                         or the Zeiterfassung sent none)
 *
 * Refill: existing rows get no value here (NULL). Instead the migration drops
 * the read cursor in `ze_sync_state`, so the next sync round reads every
 * session from the start. That is safe: the upsert by `id`/`revision` is
 * idempotent, tombstones stay tombstones, an older revision never wins, and
 * the one exception - the same revision fills in breaks that are still
 * NULL (`fillsBreaks` in `zeiterfassung.core.js`) - only adds data. Coverage
 * and timestamps stay; the round rewrites coverage per page as before (the
 * same path as after `invalid_cursor`). The cursor is only dropped when the
 * column is added, so running the migration twice reads nothing again.
 *
 * Additive: plain `ALTER TABLE … ADD COLUMN`, no table rebuild. down():
 * `ALTER TABLE … DROP COLUMN` in place (SQLite ≥ 3.35); the cursor is not
 * restored (a full re-read is harmless). Without `ze_work_sessions`
 * (TASK-073 migration undone) nothing happens.
 */

const TABLE = 'ze_work_sessions'
const COLUMN = 'breaks'

async function hasTable(queryInterface, name, transaction) {
  const tables = await queryInterface.showAllTables({ transaction })
  return tables
    .map((t) => String(typeof t === 'string' ? t : t.tableName).toLowerCase())
    .includes(name)
}

module.exports = {
  TABLE,
  COLUMN,

  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      if (!(await hasTable(queryInterface, TABLE, transaction))) return
      const columns = await queryInterface.describeTable(TABLE, {
        transaction,
      })
      if (columns[COLUMN]) return
      await queryInterface.addColumn(
        TABLE,
        COLUMN,
        { type: Sequelize.TEXT, allowNull: true },
        { transaction }
      )
      if (await hasTable(queryInterface, 'ze_sync_state', transaction)) {
        await queryInterface.sequelize.query(
          'UPDATE ze_sync_state SET cursor = NULL',
          { transaction }
        )
      }
    })
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      if (!(await hasTable(queryInterface, TABLE, transaction))) return
      const columns = await queryInterface.describeTable(TABLE, {
        transaction,
      })
      if (!columns[COLUMN]) return
      await queryInterface.sequelize.query(
        `ALTER TABLE ${TABLE} DROP COLUMN ${COLUMN}`,
        { transaction }
      )
    })
  },
}
