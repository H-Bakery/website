#!/usr/bin/env node
/**
 * `npx nx run bakery-api:serve-vm`: die öffentliche App der VM lokal starten
 * (TASK-111, Design §10 „Ende zu Ende“). Port 5010, Wegwerf-Ordner mit eigener
 * Datenbank, Medien und frisch erzeugten Schlüsseln; CORS an (kein Caddy davor).
 *
 * Alles liegt unter `$VM_DEV_DIR` (Standard: `<tmp>/bakery-vm-dev`). Beim ersten
 * Start entstehen dort außerdem die Schlüssel der Box für die lokale Box-API:
 *
 *   EXTERN_SYNC=an
 *   EXTERN_VM_URL=http://127.0.0.1:5010   EXTERN_VM_UNSICHER_LOKAL=1
 *   EXTERN_BASIS_URL=http://127.0.0.1:5010
 *   EXTERN_SYNC_KEY_FILE=<dir>/box-sync.key   EXTERN_VM_PUB_FILE=<dir>/vm-sync.pub
 *
 * Löschen: den Ordner entfernen (neue Datenbank = neue Instanz).
 */
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const bundle = path.resolve(appDir, '../../dist/apps/bakery-api/bundle/vm.js')
const dir = process.env.VM_DEV_DIR || path.join(os.tmpdir(), 'bakery-vm-dev')
const port = process.env.PORT || '5010'
const cred = path.join(dir, 'cred')
const keys = path.join(dir, 'keys')
fs.mkdirSync(cred, { recursive: true, mode: 0o700 })
fs.mkdirSync(keys, { recursive: true, mode: 0o700 })

const write = (file, content) => {
  if (!fs.existsSync(file)) fs.writeFileSync(file, content, { mode: 0o600 })
}
write(path.join(cred, 'jwt-secret'), randomBytes(64).toString('base64url'))
if (!fs.existsSync(path.join(cred, 'vm-sync-key'))) {
  const vm = generateKeyPairSync('ed25519')
  write(
    path.join(cred, 'vm-sync-key'),
    vm.privateKey.export({ type: 'pkcs8', format: 'pem' })
  )
  write(
    path.join(dir, 'vm-sync.pub'),
    vm.publicKey.export({ type: 'spki', format: 'pem' })
  )
}
if (!fs.existsSync(path.join(keys, 'box.pub'))) {
  const box = generateKeyPairSync('ed25519')
  write(
    path.join(keys, 'box.pub'),
    box.publicKey.export({ type: 'spki', format: 'pem' })
  )
  write(
    path.join(dir, 'box-sync.key'),
    box.privateKey.export({ type: 'pkcs8', format: 'pem' })
  )
}

const env = {
  ...process.env,
  PORT: port,
  DB_PATH: process.env.DB_PATH || path.join(dir, 'extern.db'),
  MEDIEN_DIR: process.env.MEDIEN_DIR || path.join(dir, 'medien'),
  EXTERN_BASIS_URL: process.env.EXTERN_BASIS_URL || `http://127.0.0.1:${port}`,
  CREDENTIALS_DIRECTORY: cred,
  EXTERN_KEY_DIR: keys,
  VM_DEV_CORS: process.env.VM_DEV_CORS || 'an',
}
console.log(`[serve-vm] Ordner ${dir}`)
console.log(`[serve-vm] Box-Schlüssel: ${path.join(dir, 'box-sync.key')}`)
console.log(
  `[serve-vm] VM-Schlüssel (öffentlich): ${path.join(dir, 'vm-sync.pub')}`
)

const child = spawn(
  process.execPath,
  ['--enable-source-maps', bundle, ...process.argv.slice(2)],
  { env, stdio: 'inherit' }
)
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => child.kill(sig))
}
child.on('exit', (code) => process.exit(code ?? 0))
