'use strict'

module.exports = {
  up: async (queryInterface) => {
    const sequelize = queryInterface.sequelize
    await sequelize.transaction(async (transaction) => {
      const options = { transaction, logging: false }
      await sequelize.query(
        `CREATE TABLE IF NOT EXISTS wage_rates (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          valid_from DATE NOT NULL UNIQUE,
          hourly_cents INTEGER NOT NULL CHECK (typeof(hourly_cents) = 'integer' AND hourly_cents BETWEEN 1 AND 99999)
        )`,
        options
      )
      await sequelize.query(
        `CREATE TABLE IF NOT EXISTS responsibility_levels (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name VARCHAR(80) NOT NULL UNIQUE
        )`,
        options
      )
      await sequelize.query(
        `CREATE TABLE IF NOT EXISTS responsibility_level_rates (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          responsibility_level_id INTEGER NOT NULL REFERENCES responsibility_levels(id) ON DELETE CASCADE,
          valid_from DATE NOT NULL,
          cents_per_hour INTEGER CHECK (cents_per_hour IS NULL OR (typeof(cents_per_hour) = 'integer' AND cents_per_hour BETWEEN 1 AND 99999)),
          cents_per_month INTEGER CHECK (cents_per_month IS NULL OR (typeof(cents_per_month) = 'integer' AND cents_per_month BETWEEN 1 AND 9999999)),
          CHECK ((cents_per_hour IS NULL) <> (cents_per_month IS NULL)),
          UNIQUE (responsibility_level_id, valid_from)
        )`,
        options
      )
      const contracts = await queryInterface.describeTable(
        'employee_contracts',
        options
      )
      if (!contracts.responsibility_level_id) {
        await sequelize.query(
          `ALTER TABLE employee_contracts ADD COLUMN responsibility_level_id
            INTEGER REFERENCES responsibility_levels(id) ON DELETE RESTRICT`,
          options
        )
      }
      await sequelize.query(
        `CREATE INDEX IF NOT EXISTS employee_contracts_responsibility_level_id
          ON employee_contracts (responsibility_level_id)`,
        options
      )
    })
  },

  down: async (queryInterface) => {
    const sequelize = queryInterface.sequelize
    await sequelize.transaction(async (transaction) => {
      const options = { transaction, logging: false }
      const contracts = await queryInterface.describeTable(
        'employee_contracts',
        options
      )
      if (contracts.responsibility_level_id) {
        await sequelize.query(
          `UPDATE employee_contracts SET wage_mode = 'individuell', hourly_wage_cents = NULL
           WHERE wage_mode = 'grundlohn'`,
          options
        )
        await sequelize.query(
          'DROP INDEX IF EXISTS employee_contracts_responsibility_level_id',
          options
        )
        // Der native Befehl erhält die Fremdschlüssel und den bestehenden Datumsindex.
        await sequelize.query(
          'ALTER TABLE employee_contracts DROP COLUMN responsibility_level_id',
          options
        )
      }
      await queryInterface.dropTable('responsibility_level_rates', options)
      await queryInterface.dropTable('responsibility_levels', options)
      await queryInterface.dropTable('wage_rates', options)
    })
  },
}
