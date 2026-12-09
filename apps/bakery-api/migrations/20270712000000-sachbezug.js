'use strict'

const mealColumns = ['meal_breakfast', 'meal_lunch', 'meal_dinner']
const booleanColumn = (name) =>
  `BOOLEAN NOT NULL DEFAULT 0 CHECK (${name} IN (0, 1))`
const centsCheck = (name) =>
  `CHECK (${name} IS NULL OR (typeof(${name}) = 'integer' AND ${name} BETWEEN 0 AND 9007199254740991))`
// Die Reihenfolge erlaubt, die Spalten mit den Prüfungen zuerst zu entfernen.
const columns = {
  ...Object.fromEntries(mealColumns.map((name) => [name, booleanColumn(name)])),
  benefit_cents: `INTEGER ${centsCheck('benefit_cents')}`,
  benefit_kind: `VARCHAR(16) CHECK (benefit_kind IN ('gutschein', 'sonstiges'))`,
  benefit_confirmed: `${booleanColumn('benefit_confirmed')}
    CHECK ((benefit_cents IS NULL AND benefit_kind IS NULL AND benefit_confirmed = 0)
      OR (benefit_cents IS NOT NULL AND benefit_kind IS NOT NULL))`,
}

module.exports = {
  up: async (queryInterface) => {
    const sequelize = queryInterface.sequelize
    await sequelize.transaction(async (transaction) => {
      const options = { transaction, logging: false }
      const existing = await queryInterface.describeTable(
        'employee_contracts',
        options
      )
      for (const [name, definition] of Object.entries(columns)) {
        if (!existing[name]) {
          await sequelize.query(
            `ALTER TABLE employee_contracts ADD COLUMN ${name} ${definition}`,
            options
          )
        }
      }
      await sequelize.query(
        `CREATE TABLE IF NOT EXISTS employee_benefit_overrides (
          employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
          month VARCHAR(7) NOT NULL,
          meal_cents INTEGER ${centsCheck('meal_cents')},
          benefit_cents INTEGER ${centsCheck('benefit_cents')},
          CHECK (meal_cents IS NOT NULL OR benefit_cents IS NOT NULL),
          PRIMARY KEY (employee_id, month)
        )`,
        options
      )
    })
  },

  down: async (queryInterface) => {
    const sequelize = queryInterface.sequelize
    await sequelize.transaction(async (transaction) => {
      const options = { transaction, logging: false }
      const existing = await queryInterface.describeTable(
        'employee_contracts',
        options
      )
      await queryInterface.dropTable('employee_benefit_overrides', options)
      for (const name of Object.keys(columns).reverse()) {
        if (existing[name]) {
          await sequelize.query(
            `ALTER TABLE employee_contracts DROP COLUMN ${name}`,
            options
          )
        }
      }
    })
  },
}
