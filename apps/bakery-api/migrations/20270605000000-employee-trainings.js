'use strict'

/** TASK-085: Schulungsnachweise in der SQLite der Box. */
module.exports = {
  async up(queryInterface) {
    const sequelize = queryInterface.sequelize
    await sequelize.transaction(async (transaction) => {
      await sequelize.query(
        `CREATE TABLE IF NOT EXISTS employee_trainings (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
          kind VARCHAR(24) NOT NULL CHECK (kind IN (
            'ifsg_erstbelehrung', 'ifsg_belehrung', 'hygieneschulung', 'sonstige'
          )),
          title VARCHAR(120),
          date DATE NOT NULL CHECK (
            date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
            AND date(date, '+0 days') IS NOT NULL AND date(date, '+0 days') = date
          ),
          created_at DATETIME NOT NULL,
          CHECK (
            (kind = 'sonstige' AND title IS NOT NULL AND length(trim(title)) BETWEEN 1 AND 120 AND length(title) <= 120)
            OR (kind <> 'sonstige' AND title IS NULL)
          )
        )`,
        { transaction }
      )
      await sequelize.query(
        'CREATE INDEX IF NOT EXISTS employee_trainings_employee_date ON employee_trainings (employee_id, date, id)',
        { transaction }
      )
    })
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable('employee_trainings', { transaction })
    })
  },
}
