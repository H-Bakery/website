'use strict'

const monthCheck = (column) =>
  `length(${column}) = 7 AND instr(${column}, char(0)) = 0 AND
   ${column} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(${column}, 6, 2) BETWEEN '01' AND '12'`
const employee = 'REFERENCES employees(id) ON DELETE CASCADE'
const tables = {
  cash_payouts: `
    employee_id INTEGER NOT NULL ${employee},
    month TEXT NOT NULL CHECK (${monthCheck('month')}),
    amount_cents INTEGER NOT NULL CHECK (typeof(amount_cents) = 'integer' AND amount_cents > 0),
    paid_on TEXT NOT NULL CHECK (length(paid_on) = 10 AND paid_on IS date(paid_on, '+0 days')),
    note TEXT,
    PRIMARY KEY (employee_id, month)`,
  payee_links: `
    counterparty_key TEXT NOT NULL PRIMARY KEY CHECK (length(counterparty_key) BETWEEN 1 AND 200),
    employee_id INTEGER NOT NULL ${employee}`,
  payment_assignments: `
    transaction_id TEXT NOT NULL PRIMARY KEY CHECK (length(transaction_id) = 16 AND
      instr(transaction_id, char(0)) = 0 AND transaction_id NOT GLOB '*[^0-9a-f]*'),
    employee_id INTEGER NOT NULL ${employee},
    month TEXT NOT NULL CHECK (${monthCheck('month')})`,
  payroll_reconciliations: `
    scope TEXT NOT NULL CHECK (scope IN ('person', 'sv', 'lohnsteuer')),
    period TEXT NOT NULL CHECK (${monthCheck('period')}),
    employee_id INTEGER ${employee},
    frequency TEXT CHECK (frequency IN ('monatlich', 'vierteljaehrlich', 'jaehrlich')),
    note TEXT,
    CHECK (
      (scope = 'person' AND employee_id IS NOT NULL AND frequency IS NULL) OR
      (scope = 'sv' AND employee_id IS NULL AND frequency IS NULL) OR
      (scope = 'lohnsteuer' AND employee_id IS NULL AND frequency IS NOT NULL)
    )`,
  payroll_tax_periods: `
    year INTEGER NOT NULL PRIMARY KEY CHECK (year BETWEEN 2000 AND 2100),
    frequency TEXT NOT NULL CHECK (frequency IN ('monatlich', 'vierteljaehrlich', 'jaehrlich'))`,
}

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const options = { transaction, logging: false }
      for (const [table, definition] of Object.entries(tables)) {
        await queryInterface.sequelize.query(
          `CREATE TABLE IF NOT EXISTS ${table} (${definition})`,
          options
        )
      }
      await queryInterface.sequelize.query(
        `CREATE UNIQUE INDEX IF NOT EXISTS payroll_reconciliations_period
         ON payroll_reconciliations (scope, period, coalesce(employee_id, 0), coalesce(frequency, ''))`,
        options
      )
    })
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const table of Object.keys(tables).reverse()) {
        await queryInterface.dropTable(table, { transaction, logging: false })
      }
    })
  },
}
