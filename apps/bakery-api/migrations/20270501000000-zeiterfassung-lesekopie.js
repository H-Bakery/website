'use strict'

/**
 * TASK-073: read copy of the standalone Zeiterfassung (contract v1).
 * Additive, two new tables, nothing else touched. No recording happens here:
 * stamps, corrections and the month close stay in the Zeiterfassung.
 *
 *   ze_work_sessions  one row per ZE work session `id`, the highest revision
 *                     seen; `deleted = 1` is a tombstone (never shown, keeps a
 *                     replayed older revision out). `employee_id` comes from
 *                     `personRef = "bakery-employee:<id>"` - no foreign key,
 *                     a reference to an unknown employee is "nicht zugeordnet".
 *                     Times as delivered (ISO with offset), durations in
 *                     minutes. Rows older than two years are pruned.
 *   ze_sync_state     one row (id 1): cursor, coverage (both NULL = the
 *                     Zeiterfassung reported `coverage: null` or no read yet),
 *                     timestamps and the last error *code* (never the other
 *                     side's text, never the token).
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const { INTEGER, STRING, BOOLEAN, TEXT, DATEONLY } = Sequelize
    await queryInterface.sequelize.transaction(async (transaction) => {
      const existing = new Set(
        await queryInterface.showAllTables({ transaction })
      )
      if (!existing.has('ze_work_sessions')) {
        await queryInterface.createTable(
          'ze_work_sessions',
          {
            id: { type: STRING(128), primaryKey: true, allowNull: false },
            revision: { type: INTEGER, allowNull: false },
            deleted: { type: BOOLEAN, allowNull: false, defaultValue: false },
            employee_id: { type: INTEGER, allowNull: true },
            ze_person_id: { type: STRING(128), allowNull: true },
            work_date: { type: DATEONLY, allowNull: true },
            start_at: { type: STRING(40), allowNull: true },
            end_at: { type: STRING(40), allowNull: true },
            status: { type: STRING(16), allowNull: true },
            break_minutes: { type: INTEGER, allowNull: true },
            net_minutes: { type: INTEGER, allowNull: true },
            corrected: { type: BOOLEAN, allowNull: false, defaultValue: false },
            warning_codes: { type: TEXT, allowNull: false, defaultValue: '[]' },
            month_closed: {
              type: BOOLEAN,
              allowNull: false,
              defaultValue: false,
            },
            // the Zeiterfassung's `updatedAt` as delivered
            updated_at: { type: STRING(40), allowNull: true },
            // when this copy wrote the row (UTC ISO)
            synced_at: { type: STRING(40), allowNull: false },
          },
          { transaction }
        )
        await queryInterface.addIndex('ze_work_sessions', ['work_date'], {
          transaction,
        })
        await queryInterface.addIndex(
          'ze_work_sessions',
          ['employee_id', 'work_date'],
          { transaction }
        )
      }
      if (!existing.has('ze_sync_state')) {
        await queryInterface.createTable(
          'ze_sync_state',
          {
            id: { type: INTEGER, primaryKey: true },
            cursor: { type: STRING(512), allowNull: true },
            coverage_from: { type: DATEONLY, allowNull: true },
            coverage_to: { type: DATEONLY, allowNull: true },
            last_attempt_at: { type: STRING(40), allowNull: true },
            last_success_at: { type: STRING(40), allowNull: true },
            last_error: { type: STRING(40), allowNull: true },
            failing_since: { type: STRING(40), allowNull: true },
          },
          { transaction }
        )
      }
    })
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable('ze_sync_state', { transaction })
      await queryInterface.dropTable('ze_work_sessions', { transaction })
    })
  },
}
