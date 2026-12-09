'use strict'

module.exports = {
  up: async (queryInterface) => {
    const sequelize = queryInterface.sequelize
    await sequelize.transaction(async (transaction) => {
      const options = { transaction, logging: false }
      await sequelize.query(
        `CREATE TABLE IF NOT EXISTS surcharge_profiles (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name VARCHAR(80) NOT NULL UNIQUE
        )`,
        options
      )
      await sequelize.query(
        `CREATE TABLE IF NOT EXISTS surcharge_rules (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          profile_id INTEGER NOT NULL REFERENCES surcharge_profiles(id) ON DELETE CASCADE,
          kind VARCHAR(16) NOT NULL CHECK (kind IN ('nacht', 'nacht_0_4', 'sonntag', 'feiertag', 'feiertag_hoch')),
          from_time VARCHAR(5),
          to_time VARCHAR(5),
          percent DECIMAL(5,2) NOT NULL CHECK (percent BETWEEN 0 AND 999.99 AND percent = round(percent, 2)),
          valid_from DATE NOT NULL,
          requires_start_before_midnight BOOLEAN NOT NULL DEFAULT 0 CHECK (requires_start_before_midnight IN (0, 1)),
          UNIQUE (profile_id, kind, valid_from)
        )`,
        options
      )
      const contracts = await queryInterface.describeTable(
        'employee_contracts',
        options
      )
      if (!contracts.surcharge_profile_id) {
        await sequelize.query(
          `ALTER TABLE employee_contracts ADD COLUMN surcharge_profile_id
            INTEGER REFERENCES surcharge_profiles(id) ON DELETE RESTRICT`,
          options
        )
      }
      await sequelize.query(
        `CREATE INDEX IF NOT EXISTS employee_contracts_surcharge_profile_id
          ON employee_contracts (surcharge_profile_id)`,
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
      if (contracts.surcharge_profile_id) {
        await sequelize.query(
          'DROP INDEX IF EXISTS employee_contracts_surcharge_profile_id',
          options
        )
        await sequelize.query(
          'ALTER TABLE employee_contracts DROP COLUMN surcharge_profile_id',
          options
        )
      }
      await queryInterface.dropTable('surcharge_rules', options)
      await queryInterface.dropTable('surcharge_profiles', options)
    })
  },
}
