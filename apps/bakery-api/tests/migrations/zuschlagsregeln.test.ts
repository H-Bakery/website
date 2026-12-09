/* eslint-disable @typescript-eslint/no-var-requires */
import { QueryTypes } from 'sequelize'
import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'
import { MIGRATIONS } from '../../src/db/migrations'

const name = '20270711000000-zuschlagsregeln.js'
const migration = require('../../migrations/20270711000000-zuschlagsregeln.js')

it('ergänzt leere Zuschlagsprofile, schützt Verweise und erhält Bestandsverträge beim Rückbau', async () => {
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
      VALUES (1, '2027-01-01', 1525, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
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
      { ...before[0], surcharge_profile_id: null },
    ])
    expect(await select('SELECT * FROM surcharge_profiles')).toEqual([])
    expect(await select('SELECT * FROM surcharge_rules')).toEqual([])

    await sequelize.query(
      "INSERT INTO surcharge_profiles (id, name) VALUES (1, 'Testprofil'), (2, 'Zweites Testprofil')"
    )
    const rule = (
      profile: number,
      kind: string,
      percent: number,
      date: string
    ) =>
      sequelize.query(`INSERT INTO surcharge_rules (profile_id, kind, from_time, to_time, percent, valid_from)
        VALUES (${profile}, '${kind}', '20:00', '06:00', ${percent}, '${date}')`)
    await expect(rule(3, 'nacht', 25, '2027-01-01')).rejects.toThrow()
    await expect(rule(1, 'unbekannt', 25, '2027-01-01')).rejects.toThrow()
    await expect(rule(1, 'nacht', 25.123, '2027-01-01')).rejects.toThrow()
    await rule(1, 'nacht', 25.12, '2027-01-01')
    await expect(rule(1, 'nacht', 26, '2027-01-01')).rejects.toThrow()
    await rule(1, 'nacht', 26, '2027-02-01')
    await rule(2, 'nacht', 27, '2027-02-01')
    await sequelize.query(
      'UPDATE employee_contracts SET surcharge_profile_id = 1'
    )
    await expect(
      sequelize.query('DELETE FROM surcharge_profiles WHERE id = 1')
    ).rejects.toThrow()
    await sequelize.query('DELETE FROM surcharge_profiles WHERE id = 2')
    expect(
      await select('SELECT * FROM surcharge_rules WHERE profile_id = 2')
    ).toEqual([])

    await migration.up(qi)
    expect(await contracts()).toEqual([
      { ...before[0], surcharge_profile_id: 1 },
    ])
    await migration.down(qi)
    await migration.down(qi)
    expect(await contracts()).toEqual(before)
    expect(await qi.showIndex('employee_contracts')).toEqual(indexes)
    expect(await qi.showAllTables()).not.toContain('surcharge_profiles')
    expect(await qi.showAllTables()).not.toContain('surcharge_rules')
    expect(await select('PRAGMA foreign_key_check')).toEqual([])
  } finally {
    await sequelize.close()
  }
})
