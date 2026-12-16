#!/usr/bin/env node
// Erzeugt rechtefreie Testmedien (TASK-103) komplett mit ffmpeg - Farbverlaeufe und weiche Formen,
// keine Personen, nichts aus dem Netz. Aufruf: node make-testmedien.mjs [zielordner]
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ziel = resolve(
  process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), 'medien')
)
mkdirSync(ziel, { recursive: true })

function ff(args) {
  const r = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-loglevel', 'error', '-y', ...args],
    { encoding: 'utf8' }
  )
  if (r.status !== 0) throw new Error(r.stderr || 'ffmpeg fehlt')
}

// Querformat 640x360, 4 s, 30 fps: das Zuschneiden auf Hochkant soll mitgetestet werden.
// Langsam wandernde Farbverlaeufe (ffmpeg-Quelle "gradients", guenstig zu rechnen).
function clip(name, farben, speed) {
  ff([
    '-f',
    'lavfi',
    '-i',
    `gradients=s=640x360:r=30:d=4:nb_colors=${farben.length}:${farben
      .map((f, i) => `c${i}=${f}`)
      .join(':')}:speed=${speed}:seed=7`,
    '-vf',
    'gblur=sigma=6,format=yuv420p',
    '-c:v',
    'libx264',
    '-crf',
    '24',
    '-preset',
    'veryfast',
    join(ziel, name),
  ])
}
clip('testclip-1.mp4', ['0xC98B4A', '0x8A4B2E', '0xE8C8A0'], 0.006) // warm, Krustenton
clip('testclip-2.mp4', ['0xB97A6A', '0x6B3E3A', '0xD9B7A0'], 0.008) // rosiger
clip('testclip-3.mp4', ['0xD4A24C', '0x7A6A3A', '0xF0D9A0'], 0.005) // honig

// Standbild: Verlauf mit drei Kreisen
ff([
  '-f',
  'lavfi',
  '-i',
  'gradients=s=1600x1200:c0=0xC98B4A:c1=0x7A4A3A:x0=0:y0=0:x1=1600:y1=1200:d=1:r=1',
  '-vf',
  'drawbox=x=300:y=250:w=500:h=500:color=0xFFF3E6@0.35:t=fill,drawbox=x=900:y=500:w=380:h=380:color=0xE6D8C3@0.35:t=fill',
  '-frames:v',
  '1',
  '-q:v',
  '3',
  join(ziel, 'testbild.jpg'),
])
console.log(`Testmedien in ${ziel}`)
