// Rendern: Projekt bauen, mit HyperFrames zu MP4 rendern, Vorschau-Standbild ziehen.

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { schreibeProjekt, ctxFuer } from './build.mjs'
import { bereiteMedienVor } from './medien.mjs'
import { FORMATE, pruefeDaten } from './schema.mjs'

// Festgenagelte HyperFrames-Version: gleiche Eingabe -> gleiches Video, auch in CI.
export const HYPERFRAMES_VERSION = '0.10.46'

export function ladeDaten(datei) {
  let roh
  try {
    roh = readFileSync(datei, 'utf8')
  } catch {
    throw new Error(`Datendatei nicht lesbar: ${datei}`)
  }
  try {
    return JSON.parse(roh)
  } catch (e) {
    throw new Error(
      `Datendatei ist kein gültiges JSON (${datei}): ${e.message}`
    )
  }
}

function hyperframes(args, opts = {}) {
  const [cmd, ...vorn] = process.env.HYPERFRAMES_CMD
    ? process.env.HYPERFRAMES_CMD.split(' ')
    : ['npx', '-y', `hyperframes@${HYPERFRAMES_VERSION}`]
  return spawnSync(cmd, [...vorn, ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  })
}

export function rendereVorlage({
  vorlage,
  datenDatei,
  aus,
  formate = ['9x16', '4x5'],
  qualitaet = 'looks',
  workers,
  klein = false,
  behalteProjekt = false,
  log = () => {},
}) {
  const daten = ladeDaten(datenDatei)
  const basis = dirname(resolve(datenDatei))
  const { fehler, medien, dauer } = pruefeDaten(vorlage, daten, basis)
  if (fehler.length) {
    const e = new Error(
      `Die Daten sind nicht in Ordnung:\n  - ${fehler.join('\n  - ')}`
    )
    e.fehlerListe = fehler
    throw e
  }
  mkdirSync(aus, { recursive: true })
  const ergebnisse = []
  for (const format of formate) {
    const f = FORMATE[format]
    const t0 = Date.now()
    const ordner = mkdtempSync(join(tmpdir(), `video-${vorlage}-${format}-`))
    try {
      const S = klein ? 1 / 3 : 1
      const vorbereitet = bereiteMedienVor({
        medien,
        dauer,
        breite: Math.round(f.breite * S),
        hoehe: Math.round(f.hoehe * S),
        ordner,
      })
      const t1 = Date.now()
      schreibeProjekt({
        vorlage,
        format,
        daten,
        dauer,
        medien: vorbereitet,
        ordner,
        klein,
      })
      const mp4 = resolve(aus, `${vorlage}-${format}.mp4`)
      const png = resolve(aus, `${vorlage}-${format}.png`)
      log(`${vorlage} ${format}: rendere ${dauer} s ...`)
      const r = hyperframes([
        'render',
        ordner,
        '--output',
        mp4,
        '--quality',
        qualitaet,
        '--quiet',
        ...(workers ? ['--workers', workers] : []),
      ])
      if (r.status !== 0)
        throw new Error(
          `HyperFrames-Render fehlgeschlagen (${vorlage} ${format}):\n${r.stdout}\n${r.stderr}`
        )
      const t2 = Date.now()
      // Vorschau: bei 70 % der Laufzeit, wenn alle Elemente eingeblendet sind
      const p = spawnSync(
        'ffmpeg',
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-y',
          '-ss',
          String(dauer * 0.7),
          '-i',
          mp4,
          '-frames:v',
          '1',
          png,
        ],
        { encoding: 'utf8' }
      )
      if (p.status !== 0)
        throw new Error(`Vorschau-Standbild fehlgeschlagen:\n${p.stderr}`)
      ergebnisse.push({
        format,
        mp4,
        png,
        dauer,
        groesseMB: Math.round((statSync(mp4).size / 1048576) * 100) / 100,
        sekundenMedien: (t1 - t0) / 1000,
        sekundenRender: (t2 - t1) / 1000,
      })
    } finally {
      if (!behalteProjekt) rmSync(ordner, { recursive: true, force: true })
      else log(`Projekt behalten: ${ordner}`)
    }
  }
  return ergebnisse
}

export { basename, ctxFuer }
