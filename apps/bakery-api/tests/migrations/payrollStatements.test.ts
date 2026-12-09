/* eslint-disable @typescript-eslint/no-var-requires */
import { QueryTypes } from 'sequelize'
import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'
import { MIGRATIONS } from '../../src/db/migrations'

const name = '20270720000000-payroll-statements.js'
const migration = require('../../migrations/20270720000000-payroll-statements.js')

it('ergänzt Abrechnungen mit CHECKs, lässt unvollständige Importe zu und baut nur die Tabelle zurück', async () => {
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
             (2, 'Bernd Muster', 'buero', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
    const before = (await qi.showAllTables()).sort()
    expect(
      (
        await runMigrations(sequelize, {
          ...quiet,
          migrations: MIGRATIONS.filter((m) => m.name <= name),
        })
      ).executed
    ).toEqual([name])
    expect(await qi.showAllTables()).toContain('payroll_statements')

    const insert = (employeeId: number, month: string, source: string) =>
      sequelize.query(
        `INSERT INTO payroll_statements (employee_id, month, source, entered_at, updated_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        { replacements: [employeeId, month, source] }
      )
    await insert(1, '2027-01', 'csv')
    await insert(2, '2027-01', 'pdf')
    await insert(1, '2027-02', 'manuell')
    await expect(insert(1, '2027-01', 'manuell')).rejects.toThrow()
    await expect(insert(789, '2027-01', 'manuell')).rejects.toThrow()
    await expect(insert(1, '2027-03', 'unbekannt')).rejects.toThrow()
    for (const month of [
      '2027-00',
      '2027-13',
      '2027-1',
      '27-03',
      '2027-03-01',
      '2027-03\0',
    ]) {
      await expect(insert(1, month, 'csv')).rejects.toThrow()
    }

    const table = await qi.describeTable('payroll_statements')
    const change = (column: string, value: number | string | null) =>
      sequelize.query(
        `UPDATE payroll_statements SET ${column} = ? WHERE employee_id = 1 AND month = '2027-01'`,
        { replacements: [value] }
      )
    for (const column of Object.keys(table).filter((key) =>
      key.endsWith('_cents')
    )) {
      await change(column, null)
      await change(column, 10000000)
      await expect(change(column, 10000001)).rejects.toThrow()
      await expect(change(column, 12.34)).rejects.toThrow()
      await expect(change(column, 'Text')).rejects.toThrow()
      if (column !== 'deductions_cents') {
        await expect(change(column, -1)).rejects.toThrow()
      }
    }
    await change('deductions_cents', -10000000)
    await expect(change('deductions_cents', -10000001)).rejects.toThrow()
    await change('hours_hundredths', 74400)
    await expect(change('hours_hundredths', 74401)).rejects.toThrow()
    await expect(change('hours_hundredths', 12.34)).rejects.toThrow()
    await expect(change('hours_hundredths', -1)).rejects.toThrow()

    await migration.up(qi)
    await sequelize.query('DELETE FROM employees WHERE id = 1')
    expect(
      await sequelize.query('SELECT employee_id FROM payroll_statements', {
        type: QueryTypes.SELECT,
      })
    ).toEqual([{ employee_id: 2 }])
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
