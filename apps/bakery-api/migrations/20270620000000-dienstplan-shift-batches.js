'use strict'

/** TASK-084: Läufe für die Wiederholung von Schichten und ihre Rücknahme. */
module.exports = {
  async up(queryInterface, Sequelize) {
    const { INTEGER, DATE, DATEONLY, BOOLEAN } = Sequelize
    await queryInterface.sequelize.transaction(async (transaction) => {
      const tables = await queryInterface.showAllTables({ transaction })
      if (!tables.includes('shift_batches')) {
        await queryInterface.createTable(
          'shift_batches',
          {
            id: { type: INTEGER, primaryKey: true, autoIncrement: true },
            created_at: { type: DATE, allowNull: false },
            created_by: {
              type: INTEGER,
              allowNull: true,
              references: { model: 'users', key: 'id' },
              onDelete: 'SET NULL',
            },
            from_date: { type: DATEONLY, allowNull: false },
            to_date: { type: DATEONLY, allowNull: false },
            shift_count: { type: INTEGER, allowNull: false },
            undone_at: { type: DATE, allowNull: true },
          },
          { transaction }
        )
      }

      const shifts = await queryInterface.describeTable('shifts', {
        transaction,
      })
      if (!shifts.batch_id) {
        await queryInterface.addColumn(
          'shifts',
          'batch_id',
          {
            type: INTEGER,
            allowNull: true,
            references: { model: 'shift_batches', key: 'id' },
          },
          { transaction }
        )
        await queryInterface.addIndex('shifts', ['batch_id'], { transaction })
      }
      if (!shifts.batch_edited) {
        await queryInterface.addColumn(
          'shifts',
          'batch_edited',
          { type: BOOLEAN, allowNull: false, defaultValue: false },
          { transaction }
        )
      }
    })
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeIndex('shifts', ['batch_id'], { transaction })
      // SQLite unterstützt DROP COLUMN. So bleiben die übrigen Indizes und
      // der Fremdschlüssel auf employees beim Rückbau erhalten.
      await queryInterface.sequelize.query(
        'ALTER TABLE shifts DROP COLUMN batch_edited',
        { transaction }
      )
      await queryInterface.sequelize.query(
        'ALTER TABLE shifts DROP COLUMN batch_id',
        { transaction }
      )
      await queryInterface.dropTable('shift_batches', { transaction })
    })
  },
}
