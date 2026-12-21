/**
 * Statische Migrationsliste der **VM-Datenbank** (TASK-111). Wie
 * `src/db/migrations.ts` der Box, aber eine andere Datenbank und eine andere
 * Liste: `migrations-vm/*.js`. Neue Migration = eine neue Zeile; die Reihenfolge
 * ist die der Ausführung.
 */
/* eslint-disable @typescript-eslint/no-var-requires */

export interface VmMigration {
  up: (
    queryInterface: unknown,
    Sequelize: unknown,
    options?: { transaction?: unknown }
  ) => Promise<unknown>
  down?: (
    queryInterface: unknown,
    Sequelize: unknown,
    options?: { transaction?: unknown }
  ) => Promise<unknown>
}

export interface VmMigrationEntry {
  name: string
  module: VmMigration
}

export const VM_MIGRATIONS: VmMigrationEntry[] = [
  {
    name: '20271201000000-vm-baseline.js',
    module: require('../../../migrations-vm/20271201000000-vm-baseline.js'),
  },
]
