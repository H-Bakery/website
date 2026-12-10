/* eslint-disable @typescript-eslint/no-var-requires */
import { QueryTypes } from 'sequelize'
import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'
import { MIGRATIONS } from '../../src/db/migrations'

const name = '20270801000000-overtime-choices.js'
const migration = require('../../migrations/20270801000000-overtime-choices.js')

it('ergänzt die Monatswahl mit Fremdschlüssel, Eindeutigkeit und Rückbau', async () => {
  const { sequelize } = await openDatabase({ storage: ':memory:' })
  const qi = sequelize.getQueryInterface()
  const quiet = { log: () => undefined }
  try {
    await runMigrations(sequelize, {
      ...quiet,
      migrations: MIGRATIONS.filter((m) => m.name < name),
    })
    await sequelize.query(`INSERT INTO employees (id, display_name, area, created_at, updated_at)
      VALUES (1, 'Vera Beispiel', 'buero', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
             (2, 'Theo Probe', 'buero', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
    const before = (await qi.showAllTables()).sort()
    expect(
      (
        await runMigrations(sequelize, {
          ...quiet,
          migrations: MIGRATIONS.filter((m) => m.name <= name),
        })
      ).executed
    ).toEqual([name])
    await migration.up(qi)
    const insert = (id: number, month: string, mode: string) =>
      sequelize.query('INSERT INTO overtime_choices VALUES (?, ?, ?)', {
        replacements: [id, month, mode],
      })
    await insert(1, '2027-01', 'freizeit')
    await insert(2, '2027-01', 'auszahlung')
    await insert(1, '2027-02', 'freizeit')
    await expect(insert(1, '2027-01', 'auszahlung')).rejects.toThrow()
    await expect(insert(3, '2027-01', 'freizeit')).rejects.toThrow()
    await expect(insert(1, '2027-03', 'unbekannt')).rejects.toThrow()
    for (const month of [
      '2027-00',
      '2027-13',
      '2027-1',
      '27-03',
      '2027-03-01',
      '2027-03\0',
    ]) {
      await expect(insert(1, month, 'freizeit')).rejects.toThrow()
    }
    await sequelize.query('DELETE FROM employees WHERE id = 1')
    expect(
      await sequelize.query('SELECT * FROM overtime_choices', {
        type: QueryTypes.SELECT,
      })
    ).toEqual([{ employee_id: 2, month: '2027-01', mode: 'auszahlung' }])
    await migration.down(qi)
    expect((await qi.showAllTables()).sort()).toEqual(before)
    expect(
      await sequelize.query('SELECT id FROM employees', {
        type: QueryTypes.SELECT,
      })
    ).toEqual([{ id: 2 }])
  } finally {
    await sequelize.close()
  }
})
