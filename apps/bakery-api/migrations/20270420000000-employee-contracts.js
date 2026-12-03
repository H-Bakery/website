'use strict'

/**
 * TASK-056: bestehende Vertragswerte als ersten Stand übernehmen.
 * „Eintritt, sonst erste Schicht, sonst Migrationstag“ wird erweitert:
 * Mit Eintritt zählt das früheste Datum aus Eintritt, Schicht und
 * Abwesenheitsbeginn, ohne Eintritt aus Schicht, Abwesenheitsbeginn und
 * Erstellungsdatum (Kalendertag in Europa/Berlin). Erst ohne gültigen
 * Datumsanker gilt der Berliner Migrationstag. Der Beginn liegt spätestens
 * am Austritt. So behält jede vorhandene Schicht ihren Lohnsatz und vorhandene
 * Abwesenheiten liegen im übernommenen Vertragszeitraum.
 *
 * Additiv, ohne Umbau der Tabelle employees. Der Rückbau übernimmt nur
 * den heute in Berlin gültigen Stand. Ohne solchen Stand bleiben die
 * alten Vertragswerte offen (NULL).
 */
const { berlinToday } = require('../src/services/backzettel-reference.core')
const { contractAt } = require('../src/services/vacation.core')

const TABLE = 'employee_contracts'
const INDEX = 'employee_contracts_employee_valid_from'
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const DATE_GLOB = '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'

function createdDate(value) {
  if (!value) return null
  // SQLite-Zeitstempel ohne Zeitzonenangabe sind in UTC gespeichert.
  const timestamp = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(
    value
  )
    ? `${value.replace(' ', 'T')}Z`
    : value
  const created = new Date(timestamp)
  return Number.isNaN(created.getTime()) ? null : berlinToday(created)
}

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
           e.entry_date, e.exit_date, e.created_at AS created_timestamp,
           (SELECT MIN(s.date) FROM shifts s WHERE s.employee_id = e.id AND s.date GLOB '${DATE_GLOB}') AS shift_date,
           (SELECT MIN(a.start_date) FROM absences a WHERE a.employee_id = e.id AND a.start_date GLOB '${DATE_GLOB}') AS absence_date
         FROM employees e
         WHERE NOT EXISTS (SELECT 1 FROM ${TABLE} c WHERE c.employee_id = e.id)`,
        { ...options, type: Sequelize.QueryTypes.SELECT }
      )
      if (employees.length === 0) return
      const now = new Date()
      const today = berlinToday(now)
      await queryInterface.bulkInsert(
        TABLE,
        employees.map((e) => {
          const base = DATE_ONLY.test(e.entry_date)
            ? e.entry_date
            : createdDate(e.created_timestamp)
          const start =
            [base, e.shift_date, e.absence_date]
              .filter((date) => DATE_ONLY.test(date))
              .sort()[0] ?? today
          return {
            employee_id: e.id,
            valid_from:
              DATE_ONLY.test(e.exit_date) && start > e.exit_date
                ? e.exit_date
                : start,
            employment_type: e.employment_type,
            weekly_hours: e.weekly_hours,
            hourly_wage_cents: e.hourly_wage_cents,
            created_at: now,
            updated_at: now,
          }
        }),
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
        `SELECT e.id AS employee_id, c.valid_from AS validFrom, c.employment_type, c.weekly_hours, c.hourly_wage_cents
         FROM employees e LEFT JOIN ${TABLE} c ON c.employee_id = e.id ORDER BY e.id, c.valid_from`,
        { ...options, type: Sequelize.QueryTypes.SELECT }
      )
      const byEmployee = new Map()
      for (const row of rows) {
        if (!byEmployee.has(row.employee_id))
          byEmployee.set(row.employee_id, [])
        if (row.validFrom !== null) byEmployee.get(row.employee_id).push(row)
      }
      const today = berlinToday()
      for (const [id, contracts] of byEmployee) {
        const current = contractAt(contracts, today)
        await queryInterface.bulkUpdate(
          'employees',
          {
            employment_type: current?.employment_type ?? null,
            weekly_hours: current?.weekly_hours ?? null,
            hourly_wage_cents: current?.hourly_wage_cents ?? null,
          },
          { id },
          options
        )
      }
      await queryInterface.dropTable(TABLE, options)
    })
  },
}
