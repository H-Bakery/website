'use strict'

/** Bereinigte, abgeschlossene Monatssummen der Zeiterfassung (TASK-074). */
module.exports = {
  async up(queryInterface, Sequelize) {
    const { STRING, TEXT } = Sequelize
    await queryInterface.sequelize.transaction(async (transaction) => {
      const tables = await queryInterface.showAllTables({ transaction })
      if (tables.includes('ze_month_snapshots')) return
      await queryInterface.createTable(
        'ze_month_snapshots',
        {
          month: { type: STRING(7), primaryKey: true, allowNull: false },
          close_hash: { type: STRING(71), primaryKey: true, allowNull: false },
          payload: { type: TEXT, allowNull: false },
          fetched_at: { type: STRING(40), allowNull: false },
        },
        { transaction }
      )
    })
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable('ze_month_snapshots', { transaction })
    })
  },
}
