import { QueryTypes } from 'sequelize'
import { openDatabase } from '../../src/db/database'
import { runMigrations } from '../../src/db/migrate'
import { MIGRATIONS } from '../../src/db/migrations'

const name = '20270803000000-lohn-abgleich.js'
const migration = MIGRATIONS.find((entry) => entry.name === name)?.module

it('legt die Abgleichtabellen additiv an, erzwingt eindeutige Schlüssel und baut sie zurück', async () => {
  if (!migration?.down) throw new Error('Migration mit Rückbau fehlt.')
  const { sequelize } = await openDatabase({ storage: ':memory:' })
  const qi = sequelize.getQueryInterface()
  const quiet = { log: () => undefined }
  try {
    await runMigrations(sequelize, {
      ...quiet,
      migrations: MIGRATIONS.filter((entry) => entry.name < name),
    })
    await sequelize.query(`INSERT INTO employees (id, display_name, area, created_at, updated_at)
      VALUES (1, 'Mia Test', 'buero', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
             (2, 'Theo Probe', 'buero', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
    const before = (await qi.showAllTables()).sort()
    expect(
      (
        await runMigrations(sequelize, {
          ...quiet,
          migrations: MIGRATIONS.filter((entry) => entry.name <= name),
        })
      ).executed
    ).toEqual([name])
    await migration.up(qi, undefined)
    expect(
      (await qi.showAllTables())
        .filter((table) => !before.includes(table))
        .sort()
    ).toEqual([
      'cash_payouts',
      'payee_links',
      'payment_assignments',
      'payroll_reconciliations',
      'payroll_tax_periods',
    ])
    const queries = [
      "INSERT INTO cash_payouts VALUES (1, '2026-01', 32190, '2026-02-02', NULL)",
      "INSERT INTO payee_links VALUES ('mia test', 1)",
      "INSERT INTO payment_assignments VALUES ('0710000000000001', 1, '2026-01')",
      "INSERT INTO payroll_reconciliations VALUES ('person', '2026-01', 1, NULL, NULL)",
      "INSERT INTO payroll_reconciliations VALUES ('sv', '2026-01', NULL, NULL, NULL)",
      "INSERT INTO payroll_tax_periods VALUES (2026, 'vierteljaehrlich')",
    ]
    for (const sql of queries) {
      await sequelize.query(sql)
      await expect(sequelize.query(sql)).rejects.toThrow()
    }
    await expect(
      sequelize.query(
        "INSERT INTO cash_payouts VALUES (2, '2026-00', 32190, '2026-02-02', NULL)"
      )
    ).rejects.toThrow()
    await expect(
      sequelize.query(
        "INSERT INTO cash_payouts VALUES (2, '2026-01', 0, '2026-02-02', NULL)"
      )
    ).rejects.toThrow()
    await expect(
      sequelize.query(
        "INSERT INTO cash_payouts VALUES (2, '2026-01', 32190, '2026-02-31', NULL)"
      )
    ).rejects.toThrow()
    await expect(
      sequelize.query("INSERT INTO payee_links VALUES ('fehlende person', 3)")
    ).rejects.toThrow()
    await expect(
      sequelize.query(
        "INSERT INTO payroll_reconciliations VALUES ('lohnsteuer', '2026-01', NULL, NULL, NULL)"
      )
    ).rejects.toThrow()
    await sequelize.query(
      "INSERT INTO payroll_reconciliations VALUES ('lohnsteuer', '2026-01', NULL, 'monatlich', NULL)"
    )
    await sequelize.query(
      "INSERT INTO payroll_reconciliations VALUES ('lohnsteuer', '2026-01', NULL, 'vierteljaehrlich', NULL)"
    )
    await sequelize.query('DELETE FROM employees WHERE id = 1')
    for (const table of [
      'cash_payouts',
      'payee_links',
      'payment_assignments',
    ]) {
      expect(
        await sequelize.query(`SELECT * FROM ${table}`, {
          type: QueryTypes.SELECT,
        })
      ).toEqual([])
    }
    expect(
      await sequelize.query(
        "SELECT employee_id FROM payroll_reconciliations WHERE scope = 'person'",
        { type: QueryTypes.SELECT }
      )
    ).toEqual([])
    await migration.down(qi, undefined)
    expect((await qi.showAllTables()).sort()).toEqual(before)
    expect(
      await sequelize.query('SELECT display_name FROM employees', {
        type: QueryTypes.SELECT,
      })
    ).toEqual([{ display_name: 'Theo Probe' }])
  } finally {
    await sequelize.close()
  }
})
