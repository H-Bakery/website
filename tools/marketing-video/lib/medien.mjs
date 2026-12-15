// Medien vorbereiten (TASK-103): auf das Format zuschneiden (Hochkant/4:5), kuerzen, Farbe leicht
// angleichen, Ton entfernen. Nur ffmpeg, keine Netzabrufe. Originale bleiben unveraendert.

import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

function ffmpeg(args) {
  const r = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-loglevel', 'error', '-y', ...args],
    { encoding: 'utf8' }
  )
  if (r.error)
    throw new Error(
      `ffmpeg nicht gefunden oder nicht startbar: ${r.error.message}`
    )
  if (r.status !== 0) throw new Error(`ffmpeg fehlgeschlagen:\n${r.stderr}`)
}

// Mildes Angleichen: etwas Sattheit und Kontrast, eine Spur waermer. Kein "Look", nur Einheitlichkeit.
const FARBE =
  'eq=saturation=1.08:contrast=1.03:brightness=0.01,colorbalance=rm=0.02:bm=-0.02'

export function bereiteMedienVor({ medien, dauer, breite, hoehe, ordner }) {
  mkdirSync(join(ordner, 'assets', 'medien'), { recursive: true })
  const teil = dauer / medien.length
  return medien.map((m, i) => {
    const zuschnitt = `scale=${breite}:${hoehe}:force_original_aspect_ratio=increase,crop=${breite}:${hoehe}`
    if (m.art === 'bild') {
      const rel = `assets/medien/m${i + 1}.jpg`
      ffmpeg([
        '-i',
        m.pfad,
        '-vf',
        `${zuschnitt},${FARBE}`,
        '-frames:v',
        '1',
        '-q:v',
        '2',
        join(ordner, rel),
      ])
      return { src: rel, art: 'bild' }
    }
    const rel = `assets/medien/m${i + 1}.mp4`
    // Schleife, falls der Clip kuerzer ist als sein Anteil; Ton fliegt raus (-an).
    ffmpeg([
      '-stream_loop',
      '-1',
      '-ss',
      String(m.von),
      '-i',
      m.pfad,
      '-t',
      String(Math.ceil(teil * 100) / 100 + 0.1),
      '-vf',
      `${zuschnitt},fps=30,${FARBE},format=yuv420p`,
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-g',
      '30',
      '-movflags',
      '+faststart',
      join(ordner, rel),
    ])
    return { src: rel, art: 'video' }
  })
}
