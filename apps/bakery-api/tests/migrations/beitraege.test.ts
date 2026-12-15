/**
 * TASK-101: die Migration der Beiträge ist additiv und idempotent, `down()`
 * baut nur sich selbst zurück.
 */
/* eslint-disable @typescript-eslint/no-var-requires */
import { QueryTypes, Sequelize } from 'sequelize'
import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'

const migration = require('../../migrations/20271001000000-beitraege.js')
const quiet = { log: () => undefined }

async function tables(sequelize: Sequelize): Promise<string[]> {
  const rows = await sequelize.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    { type: QueryTypes.SELECT }
  )
  return rows.map((r) => r.name)
}

describe('Migration Beiträge', () => {
  it('legt die drei Tabellen an, ist idempotent und baut nur sich selbst zurück', async () => {
    const { sequelize } = await openDatabase({ storage: ':memory:' })
    const qi = sequelize.getQueryInterface()
    try {
      await runMigrations(sequelize, quiet)
      const before = await tables(sequelize)
      expect(before).toEqual(expect.arrayContaining(migration.TABLES))
      expect(Object.keys(await qi.describeTable('beitraege')).sort()).toEqual([
        'anlass_id',
        'art',
        'created_at',
        'ergebnisse',
        'erstellt_von',
        'fehler',
        'freigabe_automatisch',
        'freigegeben_am',
        'freigegeben_von',
        'geplant_fuer',
        'id',
        'kanaele',
        'medien',
        'quelle',
        'status',
        'texte',
        'titel',
        'updated_at',
        'veroeffentlicht_am',
        'verworfen_am',
        'verworfen_von',
      ])
      await migration.up(qi, Sequelize)
      expect(await tables(sequelize)).toEqual(before)
      const media = (await qi.showIndex('beitrag_medien')) as Array<{
        name: string
        unique?: boolean
      }>
      expect(
        media.find((i) => i.name === 'beitrag_medien_datei_unique')
      ).toMatchObject({ unique: true })
      await migration.down(qi)
      expect(await tables(sequelize)).toEqual(
        before.filter((t) => !migration.TABLES.includes(t))
      )
    } finally {
      await sequelize.close()
    }
  })
})
