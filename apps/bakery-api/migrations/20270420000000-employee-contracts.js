'use strict'

/**
 * TASK-056: bestehende Vertragswerte als ersten Stand übernehmen.
 * „Eintritt, sonst erste Schicht, sonst Migrationstag“ wird erweitert:
 * Mit Eintritt zählt das früheste Datum aus Eintritt, Schicht und
 * Abwesenheitsbeginn, ohne Eintritt aus Schicht, Abwesenheitsbeginn und
 * Erstellungsdatum. Erst ohne jedes Datum gilt der Migrationstag. So behält
 * jede vorhandene Schicht ihren Lohnsatz und vorhandene Abwesenheiten
 * liegen im übernommenen Vertragszeitraum.
 *
 * Additiv, ohne Umbau der Tabelle employees. Beim Rückbau wird deren
 * Spiegel aus dem heute gültigen (sonst frühesten) Stand aktualisiert.
 */
const { berlinToday } = require('../src/services/backzettel-reference.core')
const { contractAt } = require('../src/services/vacation.core')

const TABLE = 'employee_contracts'
const INDEX = 'employee_contracts_employee_valid_from'

async function tables(queryInterface, transaction) {
  return new Set(await queryInterface.showAllTables({ transaction }))
}

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const sequelize = queryInterface.sequelize
    await sequelize.transaction(async (transaction) => {
      const options = { transaction, logging: false }
      const existing = await tables(queryInterface, transaction)
      if (!existing.has('employees')) return
      if (!existing.has(TABLE)) {
        await queryInterface.createTable(
          TABLE,
          {
            id: {
              type: Sequelize.INTEGER,
              primaryKey: true,
              autoIncrement: true,
            },
            employee_id: {
              type: Sequelize.INTEGER,
              allowNull: false,
              references: { model: 'employees', key: 'id' },
              onDelete: 'CASCADE',
            },
            valid_from: { type: Sequelize.DATEONLY, allowNull: false },
            employment_type: { type: Sequelize.STRING(16), allowNull: true },
            weekly_hours: { type: Sequelize.DECIMAL(5, 2), allowNull: true },
            wage_mode: {
              type: Sequelize.STRING(16),
              allowNull: false,
              defaultValue: 'individuell',
            },
            hourly_wage_cents: { type: Sequelize.INTEGER, allowNull: true },
            employment_confirmed: {
              type: Sequelize.BOOLEAN,
              allowNull: false,
              defaultValue: false,
            },
            created_at: { type: Sequelize.DATE, allowNull: false },
            updated_at: { type: Sequelize.DATE, allowNull: false },
          },
          options
        )
      }
      await sequelize.query(
        `CREATE UNIQUE INDEX IF NOT EXISTS ${INDEX} ON ${TABLE} (employee_id, valid_from)`,
        options
      )

      const employees = await sequelize.query(
        `SELECT e.id, e.employment_type, e.weekly_hours, e.hourly_wage_cents,
           COALESCE(e.entry_date, SUBSTR(e.created_at, 1, 10)) AS base_date,
           (SELECT MIN(s.date) FROM shifts s WHERE s.employee_id = e.id) AS shift_date,
           (SELECT MIN(a.start_date) FROM absences a WHERE a.employee_id = e.id) AS absence_date
         FROM employees e
         WHERE NOT EXISTS (SELECT 1 FROM ${TABLE} c WHERE c.employee_id = e.id)`,
        { ...options, type: Sequelize.QueryTypes.SELECT }
      )
      if (employees.length === 0) return
      const now = new Date()
      const today = berlinToday(now)
      await queryInterface.bulkInsert(
        TABLE,
        employees.map((e) => ({
          employee_id: e.id,
          valid_from:
            [e.base_date, e.shift_date, e.absence_date]
              .filter(Boolean)
              .sort()[0] ?? today,
          employment_type: e.employment_type,
          weekly_hours: e.weekly_hours,
          hourly_wage_cents: e.hourly_wage_cents,
          created_at: now,
          updated_at: now,
        })),
        options
      )
    })
  },

  down: async (queryInterface, Sequelize) => {
    const sequelize = queryInterface.sequelize
    await sequelize.transaction(async (transaction) => {
      const options = { transaction, logging: false }
      const existing = await tables(queryInterface, transaction)
      if (!existing.has('employees') || !existing.has(TABLE)) return
      const rows = await sequelize.query(
        `SELECT employee_id, valid_from AS validFrom, employment_type, weekly_hours, hourly_wage_cents
         FROM ${TABLE} ORDER BY employee_id, valid_from`,
        { ...options, type: Sequelize.QueryTypes.SELECT }
      )
      const byEmployee = new Map()
      for (const row of rows) {
        if (!byEmployee.has(row.employee_id))
          byEmployee.set(row.employee_id, [])
        byEmployee.get(row.employee_id).push(row)
      }
      const today = berlinToday()
      for (const [id, contracts] of byEmployee) {
        const { employment_type, weekly_hours, hourly_wage_cents } =
          contractAt(contracts, today) ?? contracts[0]
        await queryInterface.bulkUpdate(
          'employees',
          {
            employment_type,
            weekly_hours,
            hourly_wage_cents,
          },
          { id },
          options
        )
      }
      await queryInterface.dropTable(TABLE, options)
    })
  },
}
