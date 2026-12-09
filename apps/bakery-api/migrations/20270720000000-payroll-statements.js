'use strict'

module.exports = {
  up: async (queryInterface) => {
    // Die Migration hält das Schema dieses Stands fest, auch wenn der Kern
    // später um weitere Felder ergänzt wird.
    const amounts = [
      'gross_cents',
      'tax_gross_cents',
      'sv_gross_cents',
      'tax_free_surcharges_cents',
      'meal_benefit_cents',
      'benefit_cents',
      'lohnsteuer_cents',
      'soli_cents',
      'kirchensteuer_cents',
      'kv_an_cents',
      'rv_an_cents',
      'av_an_cents',
      'pv_an_cents',
      'net_cents',
      'deductions_cents',
      'payout_cents',
      'kv_ag_cents',
      'rv_ag_cents',
      'av_ag_cents',
      'pv_ag_cents',
      'levies_cents',
      'flat_rate_cents',
      'employer_total_cents',
    ].map((column) => {
      const min = column === 'deductions_cents' ? -10000000 : 0
      return `${column} INTEGER CHECK (${column} IS NULL OR (typeof(${column}) = 'integer' AND ${column} BETWEEN ${min} AND 10000000))`
    })
    await queryInterface.sequelize.query(
      `CREATE TABLE IF NOT EXISTS payroll_statements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
        month TEXT NOT NULL CHECK (instr(month, char(0)) = 0 AND month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(month, 6, 2) BETWEEN '01' AND '12'),
        hours_hundredths INTEGER CHECK (hours_hundredths IS NULL OR (typeof(hours_hundredths) = 'integer' AND hours_hundredths BETWEEN 0 AND 74400)),
        ${amounts.join(',\n        ')},
        source TEXT NOT NULL CHECK (source IN ('manuell', 'csv', 'pdf')),
        entered_at DATETIME NOT NULL,
        updated_at DATETIME NOT NULL,
        UNIQUE (employee_id, month)
      )`,
      { logging: false }
    )
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('payroll_statements', { logging: false })
  },
}
