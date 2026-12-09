'use strict'

const TABLE = 'employee_tax_profiles'

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const { INTEGER, DATEONLY, DECIMAL, BOOLEAN, STRING } = Sequelize
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        TABLE,
        {
          employee_id: {
            type: INTEGER,
            primaryKey: true,
            allowNull: false,
            references: { model: 'employees', key: 'id' },
            onDelete: 'CASCADE',
          },
          valid_from: { type: DATEONLY, primaryKey: true, allowNull: false },
          tax_class: INTEGER,
          factor: DECIMAL(3, 3),
          child_allowances: DECIMAL(3, 1),
          church_tax: BOOLEAN,
          health_insurance: STRING(10),
          kv_additional_rate: DECIMAL(3, 2),
          pv_childless: BOOLEAN,
          pv_children_under_25: INTEGER,
          rv_exempt_minijob: BOOLEAN,
          minijob_flat_tax: BOOLEAN,
          monthly_allowance_cents: INTEGER,
          other_minijob_cents: INTEGER,
        },
        { transaction }
      )
    })
  },

  down: async (queryInterface) => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable(TABLE, { transaction })
    })
  },
}
