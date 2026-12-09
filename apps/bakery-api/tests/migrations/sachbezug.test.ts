/* eslint-disable @typescript-eslint/no-var-requires */
import { QueryTypes } from 'sequelize'
import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'
import { MIGRATIONS } from '../../src/db/migrations'

const name = '20270712000000-sachbezug.js'
const migration = require('../../migrations/20270712000000-sachbezug.js')

it('ergänzt Sachbezüge ohne Änderung der Bestandswerte und baut die Erweiterung zurück', async () => {
  const { sequelize } = await openDatabase({ storage: ':memory:' })
  const qi = sequelize.getQueryInterface()
  const select = (sql: string) =>
    sequelize.query(sql, { type: QueryTypes.SELECT })
  const contracts = () => select('SELECT * FROM employee_contracts')
  try {
    await runMigrations(sequelize, {
      log: () => undefined,
      migrations: MIGRATIONS.filter((item) => item.name < name),
    })
    await sequelize.query(`INSERT INTO employees (id, display_name, area, created_at, updated_at)
      VALUES (1, 'Mia Test', 'backstube', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
    await sequelize.query(`INSERT INTO employee_contracts (employee_id, valid_from, hourly_wage_cents, created_at, updated_at)
      VALUES (1, '2027-01-01', 1845, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
    const before = await contracts()
    const indexes = await qi.showIndex('employee_contracts')
    expect(
      (
        await runMigrations(sequelize, {
          log: () => undefined,
          migrations: MIGRATIONS.filter((item) => item.name <= name),
        })
      ).executed
    ).toEqual([name])
    expect(await contracts()).toEqual([
      {
        ...before[0],
        meal_breakfast: 0,
        meal_lunch: 0,
        meal_dinner: 0,
        benefit_cents: null,
        benefit_kind: null,
        benefit_confirmed: 0,
      },
    ])
    expect(await select('SELECT * FROM employee_benefit_overrides')).toEqual([])

    const update = (assignments: string) =>
      sequelize.query(`UPDATE employee_contracts SET ${assignments}`)
    await expect(update('meal_breakfast = 2')).rejects.toThrow()
    await expect(update("benefit_kind = 'gutschein'")).rejects.toThrow()
    await expect(update('benefit_confirmed = 1')).rejects.toThrow()
    await update(
      "meal_breakfast = 1, benefit_cents = 4750, benefit_kind = 'gutschein', benefit_confirmed = 1"
    )
    const insert = (values: string) =>
      sequelize.query(
        `INSERT INTO employee_benefit_overrides (employee_id, month, meal_cents, benefit_cents) VALUES (${values})`
      )
    await expect(insert("1, '2027-01', NULL, NULL")).rejects.toThrow()
    await expect(insert("1, '2027-01', 0.5, NULL")).rejects.toThrow()
    await expect(insert("2, '2027-01', NULL, 4000")).rejects.toThrow()
    await insert("1, '2027-01', 0, NULL")
    await expect(insert("1, '2027-01', NULL, 4000")).rejects.toThrow()
    await migration.up(qi)
    expect(await select('SELECT * FROM employee_benefit_overrides')).toEqual([
      { employee_id: 1, month: '2027-01', meal_cents: 0, benefit_cents: null },
    ])
    expect(await contracts()).toMatchObject([
      { meal_breakfast: 1, benefit_cents: 4750, benefit_confirmed: 1 },
    ])

    await migration.down(qi)
    await migration.down(qi)
    expect(await contracts()).toEqual(before)
    expect(await qi.showIndex('employee_contracts')).toEqual(indexes)
    expect(await qi.showAllTables()).not.toContain('employee_benefit_overrides')
    expect(await select('PRAGMA foreign_key_check')).toEqual([])
  } finally {
    await sequelize.close()
  }
})
