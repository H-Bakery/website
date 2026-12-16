// GSAP wird nicht im Repo mitgeliefert (GreenSock-Standard-Lizenz, Weitergabe unklar). Beim Rendern
// kommt die Kopie aus dem Paket hyperframes@<Version>, das ohnehin per npx geholt wird; sie wird ins
// Projekt kopiert, damit beim Rendern nichts aus dem Netz geladen wird.

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

export const HYPERFRAMES_VERSION = '0.10.46'
export const GSAP_VERSION = '3.15.0'
const REL = join(
  'dist',
  'vendor',
  'npm',
  `gsap@${GSAP_VERSION}`,
  'dist',
  'gsap.min.js'
)

// Laeuft im npx-Kontext: sucht das hyperframes-Binary im PATH und geht zum Paketordner hoch.
const SUCHE = `
const fs = require('fs'), path = require('path');
for (const d of (process.env.PATH || '').split(path.delimiter)) {
  const b = path.join(d, process.platform === 'win32' ? 'hyperframes.cmd' : 'hyperframes');
  if (!fs.existsSync(b)) continue;
  let p = path.dirname(fs.realpathSync(b));
  for (let i = 0; i < 4; i++, p = path.dirname(p)) {
    try { if (JSON.parse(fs.readFileSync(path.join(p, 'package.json'), 'utf8')).name === 'hyperframes') { console.log(p); process.exit(0); } } catch {}
  }
}
process.exit(1);
`

let zwischenspeicher = null

// Datei im Paketordner; fehlt sie, gibt es eine klare deutsche Meldung.
export function gsapImPaket(paketOrdner, hinweis = '') {
  const datei = paketOrdner ? join(paketOrdner, REL) : ''
  if (!datei || !existsSync(datei)) {
    throw new Error(
      `GSAP ${GSAP_VERSION} nicht gefunden: erwartet im Paket hyperframes@${HYPERFRAMES_VERSION} ` +
        `(${REL}). Ist npm/npx verfügbar und das Paket ladbar? Probe: npx -y hyperframes@${HYPERFRAMES_VERSION} --version${hinweis}`
    )
  }
  return datei
}

export function findeGsap() {
  if (zwischenspeicher) return zwischenspeicher
  const r = spawnSync(
    'npm',
    [
      'exec',
      '--yes',
      `--package=hyperframes@${HYPERFRAMES_VERSION}`,
      '--',
      'node',
      '-e',
      SUCHE,
    ],
    { encoding: 'utf8', timeout: 5 * 60 * 1000, killSignal: 'SIGKILL' }
  )
  const paketOrdner =
    r.status === 0 ? (r.stdout || '').trim().split('\n').pop() : ''
  const datei = gsapImPaket(paketOrdner, r.error ? ` (${r.error.message})` : '')
  zwischenspeicher = datei
  return datei
}
