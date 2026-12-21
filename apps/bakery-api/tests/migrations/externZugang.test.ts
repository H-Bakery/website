/** TASK-104: additive Migration der externen Sitzungen - wiederholbar, umkehrbar. */
import { QueryTypes, Sequelize } from 'sequelize'

import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'
import { MIGRATIONS } from '../../src/db/migrations'

const NAME = '20271001000000-extern-zugang.js'
const quiet = { log: () => undefined }

async function tables(sequelize: Sequelize): Promise<string[]> {
  const rows = await sequelize.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'extern_%' AND name NOT IN ('extern_partner_zugaenge', 'extern_sync_gesendet')",
    { type: QueryTypes.SELECT }
  )
  return rows.map((r) => r.name).sort()
}

describe('Migration extern-zugang (TASK-104)', () => {
  it('legt beide Tabellen an, ist wiederholbar und lässt sich zurücknehmen', async () => {
    const { sequelize } = await openDatabase({ storage: ':memory:' })
    try {
      await runMigrations(sequelize, quiet)
      expect(await tables(sequelize)).toEqual([
        'extern_refresh_tokens',
        'extern_sessions',
      ])
      const migration = MIGRATIONS.find((m) => m.name === NAME)!.module
      await migration.up(sequelize.getQueryInterface(), Sequelize)
      expect(await tables(sequelize)).toHaveLength(2)
      await migration.down(sequelize.getQueryInterface(), Sequelize)
      expect(await tables(sequelize)).toEqual([])
    } finally {
      await sequelize.close()
    }
  }, 30_000)
})
