/* eslint-disable @typescript-eslint/no-var-requires */
import { QueryTypes, Sequelize } from 'sequelize'
import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'
import { MIGRATIONS } from '../../src/db/migrations'

const name = '20270620000000-dienstplan-shift-batches.js'
const migration = require('../../migrations/20270620000000-dienstplan-shift-batches.js')
const quiet = { log: () => undefined }

describe('Migration der Schichtwiederholungen', () => {
  it('erhält Bestandsschichten, indiziert batch_id und baut ohne Datenverlust zurück', async () => {
    const { sequelize } = await openDatabase({ storage: ':memory:' })
    const qi = sequelize.getQueryInterface()
    try {
      await runMigrations(sequelize, {
        ...quiet,
        migrations: MIGRATIONS.filter((entry) => entry.name < name),
      })
      await sequelize.query(
        `INSERT INTO employees (id, display_name, area, created_at, updated_at)
         VALUES (1, 'Vera Beispiel', 'backstube', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      )
      await sequelize.query(
        `INSERT INTO shifts (employee_id, date, start_time, end_time, note, created_at, updated_at)
         VALUES (1, '2027-02-02', '22:00', '06:00', 'Testnotiz', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      )
      const columns = () => qi.describeTable('shifts')
      const indexes = async () => {
        const entries = (await qi.showIndex('shifts')) as {
          name: string
          fields: object[]
          unique: boolean
        }[]
        return entries.map(({ name, fields, unique }) => ({
          name,
          fields,
          unique,
        }))
      }
      const keys = () =>
        sequelize.query('PRAGMA foreign_key_list(shifts)', {
          type: QueryTypes.SELECT,
        })
      const rows = () =>
        sequelize.query('SELECT * FROM shifts', { type: QueryTypes.SELECT })
      const before = {
        columns: await columns(),
        indexes: await indexes(),
        keys: await keys(),
        rows: await rows(),
      }
      const result = await runMigrations(sequelize, {
        ...quiet,
        migrations: MIGRATIONS.filter((entry) => entry.name <= name),
      })
      expect(result.executed).toEqual([name])
      await migration.up(qi, Sequelize)

      expect(await rows()).toEqual([
        { ...before.rows[0], batch_id: null, batch_edited: 0 },
      ])
      expect(await indexes()).toEqual(
        expect.arrayContaining([
          ...before.indexes,
          expect.objectContaining({ name: 'shifts_batch_id' }),
        ])
      )
      expect(await keys()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ from: 'batch_id', table: 'shift_batches' }),
        ])
      )
      await sequelize.query(
        `INSERT INTO shift_batches (created_at, from_date, to_date, shift_count)
         VALUES (CURRENT_TIMESTAMP, '2027-02-02', '2027-02-02', 1)`
      )
      await sequelize.query('UPDATE shifts SET batch_id = 1, batch_edited = 1')
      expect(await rows()).toEqual([
        { ...before.rows[0], batch_id: 1, batch_edited: 1 },
      ])

      await migration.down(qi)
      expect(await qi.showAllTables()).not.toContain('shift_batches')
      expect(await columns()).toEqual(before.columns)
      expect(await indexes()).toEqual(before.indexes)
      expect(await keys()).toEqual(before.keys)
      expect(await rows()).toEqual(before.rows)
    } finally {
      await sequelize.close()
    }
  })
})
