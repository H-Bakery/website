import { QueryTypes, Sequelize } from 'sequelize'
import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'
import { MIGRATIONS } from '../../src/db/migrations'

const name = '20270714000000-stundenmeldung.js'

it('ergänzt nur den Status, erzwingt einen Eintrag je Monat und lässt sich zurückbauen', async () => {
  const { sequelize } = await openDatabase({ storage: ':memory:' })
  const qi = sequelize.getQueryInterface()
  const migrate = (migrations: typeof MIGRATIONS) =>
    runMigrations(sequelize, { migrations, log: () => undefined })
  try {
    await migrate(MIGRATIONS.filter((m) => m.name < name))
    const tables = await qi.showAllTables()
    await sequelize.query(`INSERT INTO users (id, username, display_name, role, password_hash, created_at, updated_at)
      VALUES (1, 'vera.test', 'Vera Beispiel', 'inhaber', 'test-hash', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
    expect(
      (await migrate(MIGRATIONS.filter((m) => m.name <= name))).executed
    ).toEqual([name])
    expect(Object.keys(await qi.describeTable('hours_reports')).sort()).toEqual(
      ['checksum', 'confirmed_at', 'confirmed_by', 'month']
    )
    const insert = (userId: number) =>
      sequelize.query(
        `INSERT INTO hours_reports (month, confirmed_at, confirmed_by, checksum)
       VALUES ('2027-01', CURRENT_TIMESTAMP, :userId, :checksum)`,
        { replacements: { userId, checksum: 'a'.repeat(64) } }
      )
    await expect(insert(2)).rejects.toThrow()
    await insert(1)
    await expect(insert(1)).rejects.toThrow()

    const migration = MIGRATIONS.find((m) => m.name === name)
    await migration?.module.down?.(qi, Sequelize)
    expect((await qi.showAllTables()).sort()).toEqual(tables.sort())
    expect(
      await sequelize.query('SELECT display_name FROM users', {
        type: QueryTypes.SELECT,
      })
    ).toEqual([{ display_name: 'Vera Beispiel' }])
  } finally {
    await sequelize.close()
  }
})
