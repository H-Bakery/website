// Rendern: Projekt bauen, mit HyperFrames zu MP4 rendern, Vorschau-Standbild ziehen.

import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { schreibeProjekt, ctxFuer } from './build.mjs'
import { bereiteMedienVor } from './medien.mjs'
import { HYPERFRAMES_VERSION } from './gsap.mjs'
import { ZEIT_FFMPEG_MS, ZEIT_RENDER_MS, laufe } from './prozess.mjs'
import { FORMATE, pruefeDaten } from './schema.mjs'

// Festgenagelte HyperFrames-Version: gleiche Eingabe -> gleiches Video, auch in CI.
export { HYPERFRAMES_VERSION }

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

// Chromium fuer den Render. Auf Linux arm64 (Raspberry Pi) gibt es voraussichtlich keine passende
// mitgeladene Chrome-Headless-Shell: dort muss ein System-Chromium angegeben werden
// (--chromium, VIDEO_CHROMIUM oder HYPERFRAMES_BROWSER_PATH). Gibt die Umgebung fuer den Kindprozess zurueck.
export function pruefeChromium({
  chromium,
  env = process.env,
  platform = process.platform,
  arch = process.arch,
  existiert = (pfad) => {
    try {
      accessSync(pfad, constants.X_OK)
      return statSync(pfad).isFile()
    } catch {
      return false
    }
  },
} = {}) {
  const pfad = chromium || env.VIDEO_CHROMIUM || env.HYPERFRAMES_BROWSER_PATH
  if (!pfad) {
    if (platform === 'linux' && arch === 'arm64') {
      throw new Error(
        'Auf Linux arm64 (Raspberry Pi) ist kein Chromium voreingestellt. Bitte den Pfad angeben, ' +
          'z. B. --chromium /usr/bin/chromium (oder Umgebungsvariable VIDEO_CHROMIUM).'
      )
    }
    return { ...env }
  }
  if (!existiert(pfad)) {
    throw new Error(
      `Chromium nicht gefunden oder nicht ausführbar: ${pfad}. Pfad prüfen (--chromium / VIDEO_CHROMIUM).`
    )
  }
  return { ...env, HYPERFRAMES_BROWSER_PATH: pfad }
}

function hyperframes(args, env) {
  return laufe(
    'HyperFrames-Render',
    'npx',
    ['-y', `hyperframes@${HYPERFRAMES_VERSION}`, ...args],
    { timeoutMs: ZEIT_RENDER_MS, env }
  )
}

export function rendereVorlage({
  vorlage,
  datenDatei,
  aus,
  medienOrdner,
  formate = ['9x16', '4x5'],
  qualitaet = 'looks',
  workers = process.env.VIDEO_WORKERS,
  chromium,
  klein = false,
  behalteProjekt = false,
  log = () => {},
}) {
  const rohDaten = ladeDaten(datenDatei)
  const basis = dirname(resolve(datenDatei))
  const ordnerMedien = resolve(medienOrdner ?? basis)
  if (!existsSync(ordnerMedien) || !statSync(ordnerMedien).isDirectory()) {
    throw new Error(`Medienordner nicht gefunden: ${ordnerMedien}`)
  }
  const { fehler, medien, dauer, daten } = pruefeDaten(
    vorlage,
    rohDaten,
    basis,
    ordnerMedien
  )
  if (fehler.length) {
    const e = new Error(
      `Die Daten sind nicht in Ordnung:\n  - ${fehler.join('\n  - ')}`
    )
    e.fehlerListe = fehler
    throw e
  }
  const env = pruefeChromium({ chromium })
  const zielOrdner = resolve(aus)
  mkdirSync(zielOrdner, { recursive: true })
  // Erst in einen Temp-Ordner neben dem Ziel rendern, am Ende dateiweise umbenennen:
  // bei einem Abbruch liegen in --aus keine halben Dateien.
  const zwischen = mkdtempSync(join(zielOrdner, '.video-tmp-'))
  const ergebnisse = []
  try {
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
        const mp4 = join(zwischen, `${vorlage}-${format}.mp4`)
        const png = join(zwischen, `${vorlage}-${format}.png`)
        log(`${vorlage} ${format}: rendere ${dauer} s ...`)
        hyperframes(
          [
            'render',
            ordner,
            '--output',
            mp4,
            '--quality',
            qualitaet,
            '--quiet',
            ...(workers ? ['--workers', String(workers)] : []),
          ],
          env
        )
        const t2 = Date.now()
        // Vorschau: bei 70 % der Laufzeit, wenn alle Elemente eingeblendet sind
        laufe(
          'Vorschau-Standbild (ffmpeg)',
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
          { timeoutMs: ZEIT_FFMPEG_MS }
        )
        ergebnisse.push({
          format,
          mp4: resolve(zielOrdner, `${vorlage}-${format}.mp4`),
          png: resolve(zielOrdner, `${vorlage}-${format}.png`),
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
    // Alles gerendert: jetzt erst ins Ziel (rename im selben Dateisystem).
    for (const e of ergebnisse) {
      renameSync(join(zwischen, basename(e.mp4)), e.mp4)
      renameSync(join(zwischen, basename(e.png)), e.png)
    }
  } finally {
    rmSync(zwischen, { recursive: true, force: true })
  }
  return ergebnisse
}

export { basename, ctxFuer }
