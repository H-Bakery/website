import { QueryTypes, Sequelize } from 'sequelize'
import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'
import { MIGRATIONS } from '../../src/db/migrations'

const migration = MIGRATIONS.find(
  (m) => m.name === '20270605000000-employee-trainings.js'
)
if (!migration) throw new Error('Migration für Schulungen fehlt.')

it('ergänzt Schulungen ohne Datenumbau, erzwingt die DB-Regeln und baut nur die neue Tabelle zurück', async () => {
  const { sequelize } = await openDatabase({ storage: ':memory:' })
  const qi = sequelize.getQueryInterface()
  const log = () => undefined
  const person = {
    id: 8,
    display_name: 'Vera Beispiel',
    area: 'verkauf',
    created_at: '2025-01-01 10:00:00',
    updated_at: '2025-01-01 10:00:00',
  }
  const training = {
    employee_id: person.id,
    kind: 'ifsg_erstbelehrung',
    title: null,
    date: '2024-02-29',
    created_at: '2025-01-01 10:00:00',
  }
  try {
    await runMigrations(sequelize, {
      log,
      migrations: MIGRATIONS.filter((m) => m !== migration),
    })
    await qi.bulkInsert('employees', [person])
    const tables = await qi.showAllTables()
    await migration.module.up(qi, Sequelize)
    expect(await qi.showAllTables()).toEqual([...tables, 'employee_trainings'])
    expect(await qi.showIndex('employee_trainings')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'employee_trainings_employee_date' }),
      ])
    )
    await qi.bulkInsert('employee_trainings', [
      training,
      { ...training, kind: 'sonstige', title: 'a'.repeat(120) },
    ])
    for (const invalid of [
      { employee_id: 999 },
      { kind: 'probe' },
      { kind: 'sonstige', title: null },
      { kind: 'sonstige', title: ' ' },
      { kind: 'sonstige', title: 'a'.repeat(121) },
      { title: 'Probe' },
      { date: '2023-02-29' },
      { date: '2024-2-29' },
      { date: '2024-02-30' },
    ]) {
      await expect(
        qi.bulkInsert('employee_trainings', [{ ...training, ...invalid }])
      ).rejects.toThrow()
    }
    await migration.module.up(qi, Sequelize)
    expect(
      await sequelize.query(
        'SELECT date, kind FROM employee_trainings ORDER BY id',
        { type: QueryTypes.SELECT }
      )
    ).toEqual([
      { date: training.date, kind: training.kind },
      { date: training.date, kind: 'sonstige' },
    ])
    await migration.module.down?.(qi, Sequelize)
    expect(await qi.showAllTables()).toEqual(tables)
    expect(
      await sequelize.query('SELECT display_name FROM employees', {
        type: QueryTypes.SELECT,
      })
    ).toEqual([{ display_name: person.display_name }])
  } finally {
    await sequelize.close()
  }
})
