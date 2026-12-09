/* eslint-disable @typescript-eslint/no-var-requires */
import { QueryTypes } from 'sequelize'
import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'
import { MIGRATIONS } from '../../src/db/migrations'

const name = '20270710000000-grundlohn-stufen.js'
const migration = require('../../migrations/20270710000000-grundlohn-stufen.js')

it('ergänzt leere Lohntabellen, erhält Bestandsverträge und baut die neuen Tabellen zurück', async () => {
  const { sequelize } = await openDatabase({ storage: ':memory:' })
  const qi = sequelize.getQueryInterface()
  const select = (sql: string) =>
    sequelize.query(sql, { type: QueryTypes.SELECT })
  const rows = () => select('SELECT * FROM employee_contracts ORDER BY id')
  try {
    await runMigrations(sequelize, {
      log: () => undefined,
      migrations: MIGRATIONS.filter((m) => m.name < name),
    })
    await sequelize.query(`INSERT INTO employees (id, display_name, area, created_at, updated_at)
      VALUES (1, 'Vera Beispiel', 'buero', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
    await sequelize.query(`INSERT INTO employee_contracts (employee_id, valid_from, hourly_wage_cents, created_at, updated_at)
      VALUES (1, '2027-01-01', 1723, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
    const before = await rows()
    const indexes = await qi.showIndex('employee_contracts')
    expect(
      (
        await runMigrations(sequelize, {
          log: () => undefined,
          migrations: MIGRATIONS.filter((m) => m.name <= name),
        })
      ).executed
    ).toEqual([name])
    expect(await rows()).toEqual([
      { ...before[0], responsibility_level_id: null },
    ])
    expect(await select('SELECT * FROM wage_rates')).toEqual([])
    expect(await select('SELECT * FROM responsibility_levels')).toEqual([])
    expect(await select('SELECT * FROM responsibility_level_rates')).toEqual([])

    await sequelize.query(
      "INSERT INTO responsibility_levels (id, name) VALUES (1, 'Stufe Muster')"
    )
    const rate = (amounts: string) =>
      sequelize.query(
        `INSERT INTO responsibility_level_rates (responsibility_level_id, valid_from, cents_per_hour, cents_per_month)
       VALUES (1, '2027-01-01', ${amounts})`
      )
    await expect(rate('NULL, NULL')).rejects.toThrow()
    await expect(rate('100, 10000')).rejects.toThrow()
    await expect(rate('1.5, NULL')).rejects.toThrow()
    await rate('100, NULL')
    await expect(rate('NULL, 10000')).rejects.toThrow()
    await expect(
      sequelize.query(
        'UPDATE employee_contracts SET responsibility_level_id = 999'
      )
    ).rejects.toThrow()
    await sequelize.query(
      'UPDATE employee_contracts SET responsibility_level_id = 1'
    )
    await expect(
      sequelize.query('DELETE FROM responsibility_levels WHERE id = 1')
    ).rejects.toThrow()
    await sequelize.query(`INSERT INTO employee_contracts (employee_id, valid_from, wage_mode, responsibility_level_id, created_at, updated_at)
      VALUES (1, '2027-02-01', 'grundlohn', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)

    const migrated = await rows()
    await migration.up(qi)
    expect(await rows()).toEqual(migrated)

    await migration.down(qi)
    await migration.down(qi)
    expect(await qi.showAllTables()).not.toContain('wage_rates')
    expect(await qi.showAllTables()).not.toContain('responsibility_levels')
    expect(await qi.showAllTables()).not.toContain('responsibility_level_rates')
    const after = await rows()
    expect(after[0]).toEqual(before[0])
    expect(after[1]).toMatchObject({
      wage_mode: 'individuell',
      hourly_wage_cents: null,
    })
    expect(after[1]).not.toHaveProperty('responsibility_level_id')
    expect(await qi.showIndex('employee_contracts')).toEqual(indexes)
    expect(await select('PRAGMA foreign_key_check')).toEqual([])
  } finally {
    await sequelize.close()
  }
})
