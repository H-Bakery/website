// Nur den Platzhalter der Kunden-App ersetzen. Die Dateinamen im gemeinsamen
// Generator bleiben damit auch für den Offline-Cache und das Layout gültig.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'

const manifest = new URL('../public/manifest.webmanifest', import.meta.url)
const daten = JSON.parse(readFileSync(manifest, 'utf8'))
daten.theme_color = '#2a1812'
daten.background_color = '#fdf9f1'
writeFileSync(manifest, JSON.stringify(daten, null, 2) + '\n')
copyFileSync(
  new URL('../src/styles/brotstempel.svg', import.meta.url),
  new URL('icon.svg', manifest)
)
