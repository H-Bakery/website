import { QueryTypes, Sequelize } from 'sequelize'
import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'
import { MIGRATIONS } from '../../src/db/migrations'

const name = '20270713000000-steuer-sv-merkmale.js'
const table = 'employee_tax_profiles'

it('legt nur die erlaubten Spalten an, schützt den Schlüssel und lässt sich zurückbauen', async () => {
  const { sequelize } = await openDatabase({ storage: ':memory:' })
  const qi = sequelize.getQueryInterface()
  const migrate = (migrations: typeof MIGRATIONS) =>
    runMigrations(sequelize, { migrations, log: () => undefined })
  const select = (sql: string) =>
    sequelize.query(sql, { type: QueryTypes.SELECT })
  try {
    await migrate(MIGRATIONS.filter((item) => item.name < name))
    await sequelize.query(`INSERT INTO employees (id, display_name, area, created_at, updated_at)
      VALUES (1, 'Mia Test', 'backstube', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
             (2, 'Vera Beispiel', 'verkauf', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
    const before = await select('SELECT * FROM employees ORDER BY id')
    expect(
      (await migrate(MIGRATIONS.filter((item) => item.name <= name))).executed
    ).toEqual([name])
    expect(await select('SELECT * FROM employees ORDER BY id')).toEqual(before)
    expect(await select(`SELECT * FROM ${table}`)).toEqual([])
    const columns = await qi.describeTable(table)
    const keys = Object.keys(columns)
    expect(
      keys.filter((key) =>
        /(?:steuer|tax)_?id|(?:sv|social_(?:security|insurance))_?(?:no|number|num|nr|id)|(?:birth|geburt)|(?:religion|konfession|denomination)|(?:kasse.*name|(?:health|insurance).*name)/i.test(
          key
        )
      )
    ).toEqual([])
    expect(keys).toEqual([
      'employee_id',
      'valid_from',
      'tax_class',
      'factor',
      'child_allowances',
      'church_tax',
      'health_insurance',
      'kv_additional_rate',
      'pv_childless',
      'pv_children_under_25',
      'rv_exempt_minijob',
      'minijob_flat_tax',
      'monthly_allowance_cents',
      'other_minijob_cents',
    ])
    for (const key of keys.slice(2)) expect(columns[key].allowNull).toBe(true)

    const insert = (id: number, date: string) =>
      sequelize.query(
        `INSERT INTO ${table} (employee_id, valid_from) VALUES (:id, :date)`,
        {
          replacements: { id, date },
        }
      )
    await insert(1, '2027-01-01')
    await insert(1, '2027-02-01')
    await insert(2, '2027-01-01')
    await expect(insert(1, '2027-01-01')).rejects.toThrow()
    await expect(insert(3, '2027-01-01')).rejects.toThrow()

    await sequelize.query('DELETE FROM employees WHERE id = 1')
    expect(await select(`SELECT employee_id FROM ${table}`)).toEqual([
      { employee_id: 2 },
    ])
    const migration = MIGRATIONS.find((item) => item.name === name)
    await migration?.module.down?.(qi, Sequelize)
    expect(await qi.showAllTables()).not.toContain(table)
    expect(await select('SELECT * FROM employees')).toEqual([before[1]])
    expect(await select('PRAGMA foreign_key_check')).toEqual([])
  } finally {
    await sequelize.close()
  }
})
