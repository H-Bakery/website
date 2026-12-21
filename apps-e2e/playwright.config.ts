import { defineConfig, devices } from '@playwright/test'
import { nxE2EPreset } from '@nx/playwright/preset'

/**
 * Ende-zu-Ende über drei Prozesse (TASK-111 T6, Design §10): die Box-API, die
 * öffentliche App der VM (`serve-vm`) und die Kunden-App. Die Suite startet
 * sie selbst (`src/support/stack.ts`): eigene Temp-Datenbanken, frisch
 * erzeugte Ed25519-Schlüssel, freie Ports. Deshalb kein `webServer` - und ein
 * Worker, weil alle Tests dieselbe Box und VM teilen (Szenario B stoppt die Box).
 */
export default defineConfig({
  ...nxE2EPreset(__filename, { testDir: './src' }),
  workers: 1,
  fullyParallel: false,
  timeout: 120_000,
  globalTimeout: process.env['CI'] ? 15 * 60_000 : 0,
  expect: { timeout: 15_000 },
  use: {
    trace: 'on-first-retry',
    navigationTimeout: 60_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})
