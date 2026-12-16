'use strict'

module.exports = {
  async up(queryInterface, Sequelize) {
    const { STRING, INTEGER, DATE } = Sequelize
    await queryInterface.sequelize.transaction(async (transaction) => {
      const tables = await queryInterface.showAllTables({ transaction })
      if (!tables.includes('kassenpflege_erledigt'))
        await queryInterface.createTable(
          'kassenpflege_erledigt',
          {
            // Punkt der Kassenpflege-Liste (key aus hq kassenpflege.py)
            punkt_key: {
              type: STRING(120),
              primaryKey: true,
              allowNull: false,
            },
            // Wert beim Abhaken: ändert er sich, ist der Punkt wieder offen
            wert: { type: STRING(200), allowNull: false },
            erledigt_am: { type: DATE, allowNull: false },
            erledigt_von: { type: INTEGER, allowNull: false },
          },
          { transaction }
        )
    })
  },

  async down(queryInterface) {
    await queryInterface.dropTable('kassenpflege_erledigt')
  },
}
