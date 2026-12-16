'use strict'

/**
 * TASK-101 (Nachtrag): `beitrag_medien.herkunft` - woher ein Medium kommt:
 * `person` (Upload aus der Verwaltung) oder `agent` (Marketing-Agent, z. B. ein
 * gerendertes Video). Medien des Agenten dürfen nur in Entwürfen des Agenten
 * stecken und zählen für ein eigenes Tageskontingent. Additiv, idempotent.
 */

const TABLE = 'beitrag_medien'
const COLUMN = 'herkunft'

module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = (await queryInterface.showAllTables()).map((t) =>
      typeof t === 'string' ? t : t.tableName
    )
    if (!tables.includes(TABLE)) return
    const columns = await queryInterface.describeTable(TABLE)
    if (!columns[COLUMN]) {
      await queryInterface.addColumn(TABLE, COLUMN, {
        type: Sequelize.STRING(8),
        allowNull: false,
        defaultValue: 'person',
      })
    }
  },

  async down(queryInterface) {
    const tables = (await queryInterface.showAllTables()).map((t) =>
      typeof t === 'string' ? t : t.tableName
    )
    if (!tables.includes(TABLE)) return
    const columns = await queryInterface.describeTable(TABLE)
    if (columns[COLUMN]) await queryInterface.removeColumn(TABLE, COLUMN)
  },
}
