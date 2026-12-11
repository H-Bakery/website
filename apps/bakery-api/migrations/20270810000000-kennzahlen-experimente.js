'use strict'

module.exports = {
  async up(queryInterface, Sequelize) {
    const { STRING, TEXT, INTEGER, DOUBLE, DATE, DATEONLY } = Sequelize
    await queryInterface.sequelize.transaction(async (transaction) => {
      const tables = await queryInterface.showAllTables({ transaction })
      if (!tables.includes('kennzahlen_ziele'))
        await queryInterface.createTable(
          'kennzahlen_ziele',
          {
            kpi_key: { type: STRING(40), primaryKey: true, allowNull: false },
            min: { type: DOUBLE },
            max: { type: DOUBLE },
            updated_at: { type: DATE, allowNull: false },
            updated_by: { type: INTEGER, allowNull: false },
          },
          { transaction }
        )
      if (!tables.includes('kennzahlen_experimente'))
        await queryInterface.createTable(
          'kennzahlen_experimente',
          {
            id: { type: INTEGER, autoIncrement: true, primaryKey: true },
            hypothese: { type: TEXT, allowNull: false },
            messgroesse: { type: TEXT, allowNull: false },
            start: { type: DATEONLY, allowNull: false },
            ende: { type: DATEONLY, allowNull: false },
            status: { type: STRING(20), allowNull: false },
            ergebnis: { type: TEXT },
            bewertung: { type: STRING(20) },
            created_at: { type: DATE, allowNull: false },
            updated_at: { type: DATE, allowNull: false },
            created_by: { type: INTEGER, allowNull: false },
            updated_by: { type: INTEGER, allowNull: false },
          },
          { transaction }
        )
    })
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable('kennzahlen_experimente', { transaction })
      await queryInterface.dropTable('kennzahlen_ziele', { transaction })
    })
  },
}
