/**
 * Startet und steuert die drei Prozesse der Ende-zu-Ende-Suite (TASK-111 T6):
 *
 *   VM        `apps/bakery-api/scripts/serve-vm.mjs` (das Bundle `vm.js`),
 *             eigene SQLite-Datenbank, CORS an, `BOX_STILL_MIN=1`
 *   Box       das Bundle `main.js` mit eigener Temp-Datenbank, Abgleich an,
 *             `EXTERN_VM_URL` = die VM (nur lokal ohne TLS erlaubt)
 *   Kunden-App `next dev` (statischer Export im Betrieb), Adresse der VM zur Startzeit
 *
 * Alles liegt in einem Temp-Ordner, die Schlüssel erzeugt `serve-vm.mjs` beim
 * Start (nichts davon im Repo), die Ports sind frei gewählte. Gestoppt wird nur,
 * was diese Datei gestartet hat: je Prozessgruppe, über die eigene pid.
 * Daten sind erfunden.
 */
import { ChildProcess, spawn } from 'node:child_process'
import * as fs from 'node:fs'
import * as net from 'node:net'
import * as os from 'node:os'
import * as path from 'node:path'

const ROOT = path.resolve(__dirname, '..', '..', '..')
const HQ_PRODUCTS = path.join(ROOT, 'tools', 'e2e', 'hq-products')

export const ADMIN = {
  username: 'e2e.inhaber',
  password: 'e2e-Passwort-nur-fuer-Tests',
}

export interface Proc {
  name: string
  child: ChildProcess
  log: string[]
}

export interface Stack {
  dir: string
  vmUrl: string
  boxUrl: string
  appUrl: string
  /** Box neu starten (Datenbank und Schlüssel bleiben). */
  stopBox(): Promise<void>
  startBox(): Promise<void>
  stopAll(): Promise<void>
}

export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as net.AddressInfo
      srv.close(() => resolve(port))
    })
  })
}

function launch(
  name: string,
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  cwd: string
): Proc {
  const child = spawn(command, args, {
    cwd,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true, // eigene Prozessgruppe: ein Signal trifft auch Kindprozesse (next)
  })
  const log: string[] = []
  const keep = (chunk: Buffer) => {
    log.push(...chunk.toString().split('\n'))
    if (log.length > 200) log.splice(0, log.length - 200)
  }
  child.stdout?.on('data', keep)
  child.stderr?.on('data', keep)
  return { name, child, log }
}

async function stopProc(proc: Proc | null): Promise<void> {
  if (!proc || proc.child.exitCode !== null || proc.child.signalCode) return
  const pid = proc.child.pid
  if (!pid) return
  const done = new Promise<void>((resolve) => proc.child.once('exit', resolve))
  const kill = (signal: NodeJS.Signals) => {
    try {
      process.kill(-pid, signal)
    } catch {
      // schon beendet
    }
  }
  kill('SIGTERM')
  const timer = setTimeout(() => kill('SIGKILL'), 8_000)
  await done
  clearTimeout(timer)
}

async function waitFor(
  url: string,
  proc: Proc,
  timeoutMs: number
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if (proc.child.exitCode !== null) {
      throw new Error(
        `${proc.name} ist beendet (Code ${proc.child.exitCode}):\n${proc.log
          .slice(-30)
          .join('\n')}`
      )
    }
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch {
      // noch nicht bereit
    }
    if (Date.now() > deadline) {
      throw new Error(
        `${proc.name}: ${url} nicht erreichbar:\n${proc.log
          .slice(-30)
          .join('\n')}`
      )
    }
    await new Promise((r) => setTimeout(r, 300))
  }
}

export async function startStack(): Promise<Stack> {
  for (const bundle of ['main.js', 'vm.js']) {
    const file = path.join(ROOT, 'dist/apps/bakery-api/bundle', bundle)
    if (!fs.existsSync(file)) {
      throw new Error(
        `${file} fehlt: erst \`npx nx run bakery-api:bundle\` (der nx-Target e2e tut das selbst).`
      )
    }
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bakery-e2e-extern-'))
  const [vmPort, boxPort, appPort] = [
    await freePort(),
    await freePort(),
    await freePort(),
  ]
  const vmUrl = `http://127.0.0.1:${vmPort}`
  const boxUrl = `http://127.0.0.1:${boxPort}`
  const appUrl = `http://127.0.0.1:${appPort}`
  const vmDir = path.join(dir, 'vm')
  const procs: Proc[] = []

  const cleanEnv: NodeJS.ProcessEnv = { ...process.env }
  for (const key of Object.keys(cleanEnv)) {
    if (/^(EXTERN_|VM_|HQ_|BOOTSTRAP_|DB_|PORT$|CORS_|NEXT_PUBLIC_)/.test(key))
      delete cleanEnv[key]
  }

  // 1. VM: erzeugt auch die Schlüssel beider Seiten unter vmDir
  const vm = launch(
    'VM',
    process.execPath,
    ['apps/bakery-api/scripts/serve-vm.mjs'],
    {
      ...cleanEnv,
      VM_DEV_DIR: vmDir,
      PORT: String(vmPort),
      BOX_STILL_MIN: '1', // kleinster erlaubter Wert: Szenario B wartet gut eine Minute
      EXTERN_BASIS_URL: vmUrl,
    },
    ROOT
  )
  procs.push(vm)

  const boxEnv: NodeJS.ProcessEnv = {
    ...cleanEnv,
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: String(boxPort),
    DB_PATH: path.join(dir, 'box', 'bakery.db'),
    JWT_SECRET: 'e2e-only-secret-not-for-production-0123456789',
    BOOTSTRAP_ADMIN_USER: ADMIN.username,
    BOOTSTRAP_ADMIN_PASSWORD: ADMIN.password,
    HQ_PRODUCTS_DIR: HQ_PRODUCTS,
    HQ_BACKZETTEL_CONFIG: path.join(dir, 'keine-backzettel-config.yaml'),
    EXTERN_SYNC: 'an',
    EXTERN_VM_URL: vmUrl,
    EXTERN_VM_UNSICHER_LOKAL: '1',
    EXTERN_BASIS_URL: vmUrl,
    EXTERN_SYNC_KEY_FILE: path.join(vmDir, 'box-sync.key'),
    EXTERN_VM_PUBKEY_FILE: path.join(vmDir, 'vm-sync.pub'),
    // Der Takt soll die Suite nie überholen: sie stößt jeden Abgleich selbst an
    EXTERN_SYNC_INTERVALL_S: '3600',
  }
  fs.mkdirSync(path.join(dir, 'box'), { recursive: true })
  // Kein Ruhetag: sonst hinge „heute“/„morgen“ vom Wochentag des Laufs ab
  // (Standard: Montag zu). Feiertage gelten weiter - die Suite überspringt sie.
  const finance = path.join(dir, 'hq-finance')
  fs.mkdirSync(path.join(finance, 'config'), { recursive: true })
  fs.writeFileSync(
    path.join(finance, 'config', 'targets.json'),
    JSON.stringify({ closed_weekdays: [] })
  )
  boxEnv['HQ_FINANCE_DIR'] = finance
  let box: Proc | null = null
  const startBox = async () => {
    box = launch(
      'Box',
      process.execPath,
      ['--enable-source-maps', 'dist/apps/bakery-api/bundle/main.js'],
      boxEnv,
      ROOT
    )
    procs.push(box)
    await waitFor(`${boxUrl}/health`, box, 90_000)
  }

  // `next dev` schreibt in den Quellbaum (next-env.d.ts, AGENTS.md); beides zurücksetzen
  const appDir = path.join(ROOT, 'apps/bakery-app')
  const nextEnv = path.join(appDir, 'next-env.d.ts')
  const nextEnvVorher = fs.existsSync(nextEnv) ? fs.readFileSync(nextEnv) : null
  const agentsVorhanden = fs.existsSync(path.join(appDir, 'AGENTS.md'))

  // Rückhalt, falls der Lauf abbricht, bevor `stopAll` drankommt: nur die eigenen
  // Prozessgruppen beenden (synchron; im `exit`-Ereignis geht nichts Asynchrones)
  const killAlle = (signal: NodeJS.Signals) => {
    for (const p of procs) {
      const pid = p.child.pid
      if (!pid || p.child.exitCode !== null || p.child.signalCode) continue
      try {
        process.kill(-pid, signal)
      } catch {
        // schon beendet
      }
    }
  }
  const beiExit = () => killAlle('SIGKILL')
  const beiSignal = (signal: NodeJS.Signals) => () => {
    killAlle('SIGTERM')
    process.exit(signal === 'SIGINT' ? 130 : 143)
  }
  const sigint = beiSignal('SIGINT')
  const sigterm = beiSignal('SIGTERM')
  process.on('exit', beiExit)
  process.on('SIGINT', sigint)
  process.on('SIGTERM', sigterm)

  const stopAll = async () => {
    process.off('exit', beiExit)
    process.off('SIGINT', sigint)
    process.off('SIGTERM', sigterm)
    await Promise.all(procs.map((p) => stopProc(p)))
    if (nextEnvVorher) fs.writeFileSync(nextEnv, nextEnvVorher)
    if (!agentsVorhanden)
      fs.rmSync(path.join(appDir, 'AGENTS.md'), { force: true })
    fs.rmSync(dir, { recursive: true, force: true })
  }

  try {
    await waitFor(`${vmUrl}/gesund`, vm, 90_000)
    await startBox()
    // 3. Kunden-App im Entwicklungsmodus gegen die VM
    const app = launch(
      'Kunden-App',
      process.execPath,
      [
        path.join(ROOT, 'node_modules/next/dist/bin/next'),
        'dev',
        '--webpack',
        '-p',
        String(appPort),
        '-H',
        '127.0.0.1',
      ],
      {
        ...cleanEnv,
        NEXT_PUBLIC_EXTERN_API_URL: vmUrl,
        KUNDENAPP_START: 'an',
        NEXT_TELEMETRY_DISABLED: '1',
      },
      appDir
    )
    procs.push(app)
    await waitFor(`${appUrl}/`, app, 180_000)
  } catch (error) {
    await stopAll()
    throw error
  }

  return {
    dir,
    vmUrl,
    boxUrl,
    appUrl,
    stopBox: async () => {
      await stopProc(box)
      box = null
    },
    startBox,
    stopAll,
  }
}
