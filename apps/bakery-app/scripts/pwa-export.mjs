// Erst nach dem Next-Export sind die Dateinamen mit Hash bekannt. Die statische
// Hülle des generierten Workers für den ersten Offline-Start und Updates ergänzen.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'

const out = new URL('../out/', import.meta.url)
const html = readFileSync(new URL('index.html', out), 'utf8')
const dateien = new Set()
for (const [, pfad] of html.matchAll(
  /(?:src|href)="[^"]*?(\/_next\/static\/[\w./-]+\.(?:js|css))"/g
)) {
  dateien.add(pfad)
}
const worker = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
if (!dateien.size || !worker.includes('const SHELL = [')) {
  throw new Error(
    'Offline-Export fehlgeschlagen. Next-Ausgabe und PWA-Generator prüfen.'
  )
}
for (const bild of readdirSync(new URL('_next/static/media/', out))) {
  if (/\.(svg|webp)$/.test(bild)) dateien.add('/_next/static/media/' + bild)
}
// Das install-Ereignis läuft nach der Auswertung des Worker-Skripts.
writeFileSync(
  new URL('sw.js', out),
  worker +
    '\nSHELL.push(...' +
    JSON.stringify([...dateien]) +
    '.map(pfad => BASE + pfad))\n'
)
