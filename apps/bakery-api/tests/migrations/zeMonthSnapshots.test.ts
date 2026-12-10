import { QueryTypes, Sequelize } from 'sequelize'
import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const migration = require('../../migrations/20270805000000-ze-month-snapshots.js')

it('legt Monatsschnappschüsse additiv an, lässt Wiederholungen zu und baut nur die eigene Tabelle zurück', async () => {
  const { sequelize } = await openDatabase({ storage: ':memory:' })
  const qi = sequelize.getQueryInterface()
  try {
    await runMigrations(sequelize, { log: () => undefined })
    expect(
      Object.keys(await qi.describeTable('ze_month_snapshots')).sort()
    ).toEqual(['close_hash', 'fetched_at', 'month', 'payload'])
    const insert = `INSERT INTO ze_month_snapshots(month, close_hash, payload, fetched_at)
      VALUES ('2027-01', :hash, '{}', '2027-02-01T10:00:00Z')`
    await sequelize.query(insert, { replacements: { hash: 'synthetisch-a' } })
    await sequelize.query(insert, { replacements: { hash: 'synthetisch-b' } })
    await migration.up(qi, Sequelize)
    await expect(
      sequelize.query(insert, { replacements: { hash: 'synthetisch-a' } })
    ).rejects.toThrow()
    expect(
      await sequelize.query(
        'SELECT close_hash FROM ze_month_snapshots ORDER BY close_hash',
        {
          type: QueryTypes.SELECT,
        }
      )
    ).toEqual([
      { close_hash: 'synthetisch-a' },
      { close_hash: 'synthetisch-b' },
    ])
    const tables = await qi.showAllTables()
    await migration.down(qi, Sequelize)
    expect(await qi.showAllTables()).toEqual(
      tables.filter((table) => table !== 'ze_month_snapshots')
    )
  } finally {
    await sequelize.close()
  }
})
