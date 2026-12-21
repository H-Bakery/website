// Kopiert sqlite3 und seine LAUFZEIT-Abhängigkeiten aus einem fertig installierten node_modules
// (npm ci, also genau die Versionen aus package-lock.json) in das Paket der VM-App.
// Nichts wird aus dem Netz geladen; die vorgebaute Binärdatei kommt aus dem CI-Lauf.
//
//   node deploy/extern-vm/paket-module.mjs <node_modules> <ziel-node_modules>
//
// Nicht kopiert werden Bau- und Installationspakete (prebuild-install, node-addon-api, tar,
// node-gyp) und die C-Quellen von sqlite3: die VM baut und installiert nichts.
import fs from 'node:fs'
import path from 'node:path'

const [nm, ziel] = process.argv.slice(2)
if (!nm || !ziel) {
  console.error(
    'Aufruf: node paket-module.mjs <node_modules> <ziel-node_modules>'
  )
  process.exit(2)
}
const BAUZEIT = new Set([
  'prebuild-install',
  'node-addon-api',
  'tar',
  'node-gyp',
])
const fertig = new Set()

function ordner(name, vonDir) {
  // Node-Auflösung: erst im eigenen node_modules des Aufrufers, dann nach oben bis nm.
  let d = vonDir
  for (;;) {
    const kandidat = path.join(d, 'node_modules', name)
    if (fs.existsSync(path.join(kandidat, 'package.json'))) return kandidat
    const hoch = path.dirname(d)
    if (hoch === d) break
    d = hoch
  }
  const top = path.join(nm, name)
  if (fs.existsSync(path.join(top, 'package.json'))) return top
  throw new Error(`Paket ${name} nicht gefunden (npm ci gelaufen?)`)
}

function kopiere(name, vonDir) {
  const quelle = ordner(name, vonDir)
  const rel = path.relative(nm, quelle)
  if (rel.startsWith('..'))
    throw new Error(`${quelle} liegt außerhalb von ${nm}`)
  if (fertig.has(rel)) return
  fertig.add(rel)
  const ausgabe = path.join(ziel, rel)
  fs.mkdirSync(path.dirname(ausgabe), { recursive: true })
  if (name === 'sqlite3') {
    fs.mkdirSync(path.join(ausgabe, 'build', 'Release'), { recursive: true })
    const binding = path.join(quelle, 'build', 'Release', 'node_sqlite3.node')
    if (!fs.existsSync(binding))
      throw new Error(
        'sqlite3: keine vorgebaute node_sqlite3.node (npm ci ohne Skripte?)'
      )
    fs.copyFileSync(
      binding,
      path.join(ausgabe, 'build', 'Release', 'node_sqlite3.node')
    )
    for (const f of ['package.json', 'LICENSE'])
      if (fs.existsSync(path.join(quelle, f)))
        fs.copyFileSync(path.join(quelle, f), path.join(ausgabe, f))
    fs.cpSync(path.join(quelle, 'lib'), path.join(ausgabe, 'lib'), {
      recursive: true,
    })
  } else {
    fs.cpSync(quelle, ausgabe, { recursive: true })
  }
  const pkg = JSON.parse(
    fs.readFileSync(path.join(quelle, 'package.json'), 'utf8')
  )
  for (const dep of Object.keys(pkg.dependencies || {})) {
    if (BAUZEIT.has(dep)) continue
    kopiere(dep, quelle)
  }
}

kopiere('sqlite3', path.dirname(nm))
console.log(`Pakete kopiert: ${[...fertig].sort().join(', ')}`)
