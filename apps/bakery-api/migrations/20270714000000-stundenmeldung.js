'use strict'

module.exports = {
  async up(queryInterface, Sequelize) {
    const { STRING, DATE, INTEGER } = Sequelize
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        'hours_reports',
        {
          month: { type: STRING(7), primaryKey: true, allowNull: false },
          confirmed_at: { type: DATE, allowNull: false },
          confirmed_by: {
            type: INTEGER,
            allowNull: false,
            references: { model: 'users', key: 'id' },
          },
          checksum: { type: STRING(64), allowNull: false },
        },
        { transaction }
      )
    })
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable('hours_reports', { transaction })
    })
  },
}
