'use strict'

module.exports = {
  up: async (queryInterface) => {
    await queryInterface.sequelize.query(
      `CREATE TABLE IF NOT EXISTS overtime_choices (
        employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
        month TEXT NOT NULL CHECK (instr(month, char(0)) = 0 AND month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(month, 6, 2) BETWEEN '01' AND '12'),
        mode TEXT NOT NULL CHECK (mode IN ('auszahlung', 'freizeit')),
        PRIMARY KEY (employee_id, month)
      )`,
      { logging: false }
    )
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('overtime_choices', { logging: false })
  },
}
