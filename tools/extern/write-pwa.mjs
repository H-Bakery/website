#!/usr/bin/env node
// Schreibt das PWA-Grundgerüst (Manifest, Service Worker, Offline-Seite, Symbol)
// in den public/-Ordner einer externen App (TASK-104). Die Dateien sind
// erzeugt und git-ignoriert; die Quelle ist libs/shared/extern-client/src/pwa.core.js.
//
//   node tools/extern/write-pwa.mjs --out apps/bakery-partner/public \
//     --name "Bäckerei Heusser Partner" --short Partner --base /partner --letter P
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const pwa = require(resolve(
  here,
  '../../libs/shared/extern-client/src/pwa.core.js'
))

const args = process.argv.slice(2)
function arg(name, fallback) {
  const i = args.indexOf(`--${name}`)
  if (i === -1) {
    if (fallback === undefined) {
      console.error(`--${name} fehlt`)
      process.exit(2)
    }
    return fallback
  }
  return args[i + 1]
}

const out = resolve(arg('out'))
const name = arg('name')
const base = (process.env.EXTERN_BASE_PATH ?? arg('base', '')).replace(
  /\/+$/,
  ''
)
if (base !== '' && !/^(\/[A-Za-z0-9._-]+)+$/.test(base)) {
  console.error(`Ungültiger Basispfad: ${base}`)
  process.exit(2)
}
const version = process.env.SW_VERSION || Date.now().toString(36)

mkdirSync(out, { recursive: true })
writeFileSync(
  join(out, 'manifest.webmanifest'),
  JSON.stringify(
    pwa.manifest({ name, shortName: arg('short'), basePath: base }),
    null,
    2
  ) + '\n'
)
writeFileSync(
  join(out, 'sw.js'),
  pwa.serviceWorkerSource({ version, basePath: base })
)
writeFileSync(join(out, 'offline.html'), pwa.offlineHtml({ name }))
writeFileSync(join(out, 'icon.svg'), pwa.iconSvg(arg('letter', 'B')))
console.log(`PWA-Dateien für ${name} (${base || '/'}) nach ${out} geschrieben.`)
