/* eslint-disable @typescript-eslint/no-var-requires */
import { QueryTypes, Sequelize } from 'sequelize'
import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'
import { MIGRATIONS } from '../../src/db/migrations'

const core = require('../../src/services/vacation.core.js')
const {
  berlinToday,
} = require('../../src/services/backzettel-reference.core.js')
const name = '20270420000000-employee-contracts.js'
const migration = require('../../migrations/20270420000000-employee-contracts.js')
const quiet = { log: () => undefined }

interface Contract {
  employeeId: number
  validFrom: string
  employmentType: string | null
  weeklyHours: number | null
  hourlyWageCents: number | null
  employmentConfirmed: number
  wageMode: string
}

describe('Migration der Vertragsstände', () => {
  it('bewahrt Soll und Lohn für abgedeckte Zeiträume, ist idempotent und stellt den heutigen Stand beim Rückbau wieder her', async () => {
    const { sequelize } = await openDatabase({ storage: ':memory:' })
    const qi = sequelize.getQueryInterface()
    try {
      await runMigrations(sequelize, {
        ...quiet,
        migrations: MIGRATIONS.filter((m) => m.name < name),
      })
      await sequelize.query(
        `INSERT INTO employees (id, display_name, area, entry_date, employment_type, weekly_hours, hourly_wage_cents, created_at, updated_at)
         VALUES (1, 'Vera', 'buero', '2027-01-03', 'teilzeit', 20.25, 1737, '2026-12-10 10:00:00', CURRENT_TIMESTAMP),
                (2, 'Bernd', 'buero', NULL, 'minijob', 15, 1893, '2027-02-01 11:00:00', CURRENT_TIMESTAMP),
                (3, 'Mia', 'buero', NULL, NULL, NULL, NULL, '2026-12-27 23:30:00.000 +00:00', CURRENT_TIMESTAMP),
                (4, 'Theo', 'buero', NULL, NULL, NULL, NULL, '', CURRENT_TIMESTAMP)`
      )
      await sequelize.query(
        `INSERT INTO shifts (employee_id, date, start_time, end_time, break_minutes, created_at, updated_at)
         VALUES (1, '2027-01-02', '06:00', '11:01', 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
                (1, '2027-02-03', '06:00', '13:29', 10, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
                (2, '2027-01-05', '06:00', '13:00', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
                (2, '2027-02-21', '06:00', '10:00', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      )
      await sequelize.query(
        `INSERT INTO absences (employee_id, type, start_date, end_date, created_at, updated_at)
         VALUES (2, 'urlaub', '2027-01-01', '2027-01-02', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      )
      const select = <T extends object>(sql: string) =>
        sequelize.query<T>(sql, { type: QueryTypes.SELECT })
      const employees = () =>
        select<{ id: number }>(
          'SELECT id, entry_date AS entryDate, employment_type AS employmentType, weekly_hours AS weeklyHours, hourly_wage_cents AS hourlyWageCents FROM employees ORDER BY id'
        )
      const shifts = await select(
        'SELECT employee_id AS employeeId, date, start_time AS startTime, end_time AS endTime, break_minutes AS breakMinutes FROM shifts'
      )
      const absences = await select(
        'SELECT employee_id AS employeeId, type, start_date AS startDate, end_date AS endDate, half_day AS halfDay FROM absences'
      )
      const employeeSchema = await qi.describeTable('employees')
      const employeeIndexes = await qi.showIndex('employees')
      const oldEmployees = await employees()
      const overview = (
        people: object[],
        dates = ['2027-01-01', '2027-02-01']
      ) =>
        dates.map((date) =>
          core.hoursOverview({
            periods: { month: core.monthOf(date) },
            today: '2027-02-14',
            employees: people,
            shifts,
            absences,
          })
        )
      const before = overview(oldEmployees)

      const beforeMigrationDay = berlinToday()
      expect(
        (
          await runMigrations(sequelize, {
            ...quiet,
            migrations: MIGRATIONS.filter((m) => m.name <= name),
          })
        ).executed
      ).toEqual([name])
      const contracts = () =>
        select<Contract>(
          `SELECT employee_id AS employeeId, valid_from AS validFrom, employment_type AS employmentType,
           weekly_hours AS weeklyHours, hourly_wage_cents AS hourlyWageCents,
           wage_mode AS wageMode, employment_confirmed AS employmentConfirmed
         FROM employee_contracts ORDER BY employee_id, valid_from`
        )
      const rows = await contracts()
      expect(rows).toEqual([
        {
          employeeId: 1,
          validFrom: '2027-01-02',
          employmentType: 'teilzeit',
          weeklyHours: 20.25,
          hourlyWageCents: 1737,
          wageMode: 'individuell',
          employmentConfirmed: 0,
        },
        {
          employeeId: 2,
          validFrom: '2027-01-01',
          employmentType: 'minijob',
          weeklyHours: 15,
          hourlyWageCents: 1893,
          wageMode: 'individuell',
          employmentConfirmed: 0,
        },
        {
          employeeId: 3,
          validFrom: '2026-12-28',
          employmentType: null,
          weeklyHours: null,
          hourlyWageCents: null,
          wageMode: 'individuell',
          employmentConfirmed: 0,
        },
        {
          employeeId: 4,
          validFrom: expect.any(String),
          employmentType: null,
          weeklyHours: null,
          hourlyWageCents: null,
          wageMode: 'individuell',
          employmentConfirmed: 0,
        },
      ])
      expect([beforeMigrationDay, berlinToday()]).toContain(rows[3].validFrom)
      // Die Migration startet Veras Stand vor dem Eintritt, damit der
      // Bestandslohn auch auf der früheren Schicht erhalten bleibt.
      const migrated = oldEmployees.map((employee) => ({
        ...employee,
        contracts: rows.filter((row) => row.employeeId === employee.id),
      }))
      expect(overview(migrated)).toEqual(before)
      // Bernds Vertragsstand beginnt im Januar. Im Dezember bleiben die
      // Vertragswerte offen und die Kosten ohne geplante Schichten bei 0.
      const [oldDecember] = overview([oldEmployees[1]], ['2026-12-01'])
      const [newDecember] = overview([migrated[1]], ['2026-12-01'])
      const oldMonth = oldDecember.rows[0].month
      const newMonth = newDecember.rows[0].month
      expect(oldMonth.targetMinutes).toBeGreaterThan(0)
      expect(newMonth).toMatchObject({
        status: 'no-target',
        targetMinutes: null,
        diffMinutes: null,
        full: { targetMinutes: null },
        pay: { status: 'no-target', overtimeMinutes: null },
        wageCost: {
          toDate: { ...oldMonth.wageCost.toDate, hourlyWageCents: null },
          full: { ...oldMonth.wageCost.full, hourlyWageCents: null },
        },
      })
      expect(newDecember.totals.month.wageCost).toEqual(
        oldDecember.totals.month.wageCost
      )
      const allRows = () =>
        select('SELECT * FROM employee_contracts ORDER BY id')
      const after = await allRows()
      await migration.up(qi, Sequelize)
      expect(await allRows()).toEqual(after)
      expect(await employees()).toEqual(oldEmployees)

      await sequelize.query(
        `INSERT INTO employee_contracts (employee_id, valid_from, employment_type, weekly_hours, hourly_wage_cents, created_at, updated_at)
         VALUES (1, '2027-02-14', 'aushilfe', 11.5, 1947, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
                (1, '2027-02-15', 'vollzeit', 37, 2357, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
                (4, '2999-02-01', 'teilzeit', 17, 1985, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      )
      await sequelize.query(
        "UPDATE employee_contracts SET valid_from = '2999-01-01', employment_type = 'minijob', weekly_hours = 9, hourly_wage_cents = 1647 WHERE employee_id = 4 AND valid_from <> '2999-02-01'"
      )
      await sequelize.query(
        "UPDATE employees SET employment_type = 'teilzeit', weekly_hours = 23, hourly_wage_cents = 1873 WHERE id = 4"
      )
      // In Berlin ist schon der 14., in UTC noch der 13.
      jest.useFakeTimers({
        doNotFake: ['nextTick', 'setImmediate', 'setTimeout'],
      })
      jest.setSystemTime(new Date('2027-02-13T23:30:00Z'))
      try {
        await migration.down(qi, Sequelize)
      } finally {
        jest.useRealTimers()
      }
      expect(await qi.showAllTables()).not.toContain('employee_contracts')
      expect(await qi.describeTable('employees')).toEqual(employeeSchema)
      expect(await qi.showIndex('employees')).toEqual(employeeIndexes)
      expect(await select('PRAGMA foreign_key_check')).toEqual([])
      expect(await employees()).toEqual([
        {
          ...oldEmployees[0],
          employmentType: 'aushilfe',
          weeklyHours: 11.5,
          hourlyWageCents: 1947,
        },
        oldEmployees[1],
        oldEmployees[2],
        oldEmployees[3],
      ])
      await migration.down(qi, Sequelize)
    } finally {
      await sequelize.close()
    }
  })

  it('ignoriert ungeeignete Datumsanker und begrenzt den Beginn auf den Austritt', async () => {
    const { sequelize } = await openDatabase({ storage: ':memory:' })
    try {
      await runMigrations(sequelize, {
        ...quiet,
        migrations: MIGRATIONS.filter((m) => m.name < name),
      })
      await sequelize.query(
        `INSERT INTO employees (id, display_name, area, entry_date, exit_date, created_at, updated_at)
         VALUES (1, 'Ida', 'buero', NULL, '2027-02-01', '2027-02-01 23:30:00', CURRENT_TIMESTAMP),
                (2, 'Nele', 'buero', '2027-2-1', NULL, 'ungueltig', CURRENT_TIMESTAMP)`
      )
      await sequelize.query(
        `INSERT INTO shifts (employee_id, date, start_time, end_time, created_at, updated_at)
         VALUES (2, '2027-01-01-alt', '06:00', '08:00', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
                (2, '2027-02-10', '06:00', '08:00', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      )
      await sequelize.query(
        `INSERT INTO absences (employee_id, type, start_date, end_date, created_at, updated_at)
         VALUES (2, 'urlaub', '2027-01-02-alt', '2027-01-02', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
                (2, 'urlaub', '2027-02-09', '2027-02-09', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      )
      await migration.up(sequelize.getQueryInterface(), Sequelize)
      expect(
        await sequelize.query(
          'SELECT valid_from AS validFrom FROM employee_contracts ORDER BY employee_id',
          { type: QueryTypes.SELECT }
        )
      ).toEqual([{ validFrom: '2027-02-01' }, { validFrom: '2027-02-09' }])
    } finally {
      await sequelize.close()
    }
  })

  it('lässt eine Datenbank ohne Dienstplan unverändert', async () => {
    const { sequelize } = await openDatabase({ storage: ':memory:' })
    try {
      const qi = sequelize.getQueryInterface()
      const before = await qi.showAllTables()
      await migration.up(qi, Sequelize)
      await migration.down(qi, Sequelize)
      expect(await qi.showAllTables()).toEqual(before)
    } finally {
      await sequelize.close()
    }
  })
})
