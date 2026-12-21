/**
 * TASK-111 T2: die Baseline-Migration der VM-Datenbank läuft vor und zurück,
 * ist wiederholbar und legt die Instanz einmal an.
 */
import { QueryTypes } from 'sequelize'

import { openVmDatabase, runVmMigrations } from '../../src/vm/db/database'
import { VM_MIGRATIONS } from '../../src/vm/db/migrations'

const tables = async (s: Awaited<ReturnType<typeof openVmDatabase>>) =>
  (
    await s.query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      { type: QueryTypes.SELECT }
    )
  ).map((r) => r.name)

it('läuft hoch, ist wiederholbar und läuft zurück', async () => {
  const s = await openVmDatabase({ storage: ':memory:' })
  const first = await runVmMigrations(s, { log: () => undefined })
  expect(first.executed).toHaveLength(VM_MIGRATIONS.length)
  expect(await tables(s)).toEqual(
    expect.arrayContaining([
      'extern_refresh_tokens',
      'extern_sessions',
      'vm_bestellungen',
      'vm_ereignisse',
      'vm_karten',
      'vm_medien',
      'vm_meta',
      'vm_snapshots',
      'vm_sync_nonces',
    ])
  )
  // keine Tabelle der Box
  expect(await tables(s)).not.toContain('inbox_entries')
  expect((await runVmMigrations(s, { log: () => undefined })).executed).toEqual(
    []
  )
  const [row] = await s.query<{ value: string }>(
    "SELECT value FROM vm_meta WHERE key = 'instanz'",
    { type: QueryTypes.SELECT }
  )
  expect(row.value).toMatch(/^[A-Za-z0-9_-]{22}$/)
  // secure_delete gilt für die Verbindung
  const [sd] = await s.query<{ secure_delete: number }>(
    'PRAGMA secure_delete',
    {
      type: QueryTypes.SELECT,
    }
  )
  expect(Number(sd.secure_delete)).toBeGreaterThan(0)

  const q = s.getQueryInterface()
  for (const m of [...VM_MIGRATIONS].reverse())
    await m.module.down(q, require('sequelize').Sequelize)
  expect((await tables(s)).filter((n) => n.startsWith('vm_'))).toEqual([])
  await s.close()
})
