// Tests der Video-Vorlagen (TASK-103). Ausfuehren: node --test tools/marketing-video/test/
// Der Render-Smoke-Test laeuft nur mit VIDEO_SMOKE=1 (braucht ffmpeg + HyperFrames/Chrome).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  existsSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { schreibeProjekt } from '../lib/build.mjs'
import { FORMATE, VORLAGEN, pruefeDaten } from '../lib/schema.mjs'
import { hauptprogramm } from '../cli.mjs'

const HIER = dirname(fileURLToPath(import.meta.url))
const BEISPIELE = join(HIER, '..', 'beispiele')
const beispiel = (name) =>
  JSON.parse(readFileSync(join(BEISPIELE, `${name}.json`), 'utf8'))
const ohneMedien = (d) => ({ ...d, medien: undefined })

test('alle Beispieldateien sind (ohne Medien) gueltig', () => {
  for (const name of Object.keys(VORLAGEN)) {
    const { fehler } = pruefeDaten(name, ohneMedien(beispiel(name)), BEISPIELE)
    assert.deepEqual(fehler, [], name)
  }
})

test('fehlende Pflichtfelder: klare Meldung je Feld', () => {
  const { fehler } = pruefeDaten('angebot', { titel: 'Angebot' })
  assert.ok(fehler.some((f) => f.startsWith('produkt: Pflichtfeld fehlt')))
  assert.ok(fehler.some((f) => f.startsWith('preis_neu: Pflichtfeld fehlt')))
  assert.ok(fehler.some((f) => f.startsWith('zeitraum: Pflichtfeld fehlt')))
  assert.ok(!fehler.some((f) => f.startsWith('hinweis')))
})

test('Tippfehler, falsche Typen, zu lange Texte, leere Listen', () => {
  const d = {
    ...ohneMedien(beispiel('verkaufsstart')),
    titl: 'x',
    untertitel: 5,
    produkte: [],
  }
  const { fehler } = pruefeDaten('verkaufsstart', d)
  assert.ok(fehler.some((f) => f.startsWith('titl: unbekanntes Feld')))
  assert.ok(fehler.some((f) => f.startsWith('untertitel: muss ein Text sein')))
  assert.ok(
    fehler.some((f) => f.includes('produkte: 0 Einträge, erlaubt sind 1 bis 5'))
  )
  const lang = pruefeDaten('morgengruss', {
    titel: 'x'.repeat(61),
    datum: 'heute',
  })
  assert.ok(
    lang.fehler.some((f) =>
      f.includes('titel: zu lang (61 Zeichen, höchstens 60)')
    )
  )
  const sechs = pruefeDaten('ausverkauf', {
    ...ohneMedien(beispiel('ausverkauf')),
    reste: Array(6).fill({ name: 'a' }),
  })
  assert.ok(sechs.fehler.some((f) => f.includes('reste: 6 Einträge')))
})

test('unbekannte Vorlage, Dauer, Medien', () => {
  assert.match(pruefeDaten('nix', {}).fehler[0], /Unbekannte Vorlage "nix"/)
  const d = ohneMedien(beispiel('morgengruss'))
  assert.ok(
    pruefeDaten('morgengruss', { ...d, dauer: 3 }).fehler[0].startsWith(
      'dauer:'
    )
  )
  assert.equal(pruefeDaten('morgengruss', { ...d, dauer: 12 }).dauer, 12)
  assert.ok(
    pruefeDaten(
      'morgengruss',
      { ...d, medien: [{ datei: 'gibt-es-nicht.mp4' }] },
      BEISPIELE
    ).fehler[0].includes('Datei nicht gefunden')
  )
  assert.ok(
    pruefeDaten(
      'morgengruss',
      { ...d, medien: [{ datei: 'x.txt' }] },
      BEISPIELE
    ).fehler[0].includes('nicht unterstützt')
  )
  assert.ok(
    pruefeDaten(
      'morgengruss',
      { ...d, medien: ['a.mp4', 'b.mp4'] },
      BEISPIELE
    ).fehler[0].includes('höchstens 1')
  )
})

// Sichtbarer Text eines gebauten Projekts: alles ausserhalb von style/script/svg.
function sichtbareTexte(html) {
  const koerper = html
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<svg[\s\S]*?<\/svg>/g, '')
  return [...koerper.matchAll(/>([^<>]+)</g)]
    .map((m) => m[1].trim())
    .filter(Boolean)
}
const entschluesseln = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
function alleStrings(wert, aus = []) {
  if (typeof wert === 'string') aus.push(wert)
  else if (Array.isArray(wert)) wert.forEach((w) => alleStrings(w, aus))
  else if (wert && typeof wert === 'object')
    Object.entries(wert)
      .filter(([k]) => k !== 'medien')
      .forEach(([, w]) => alleStrings(w, aus))
  return aus
}

for (const name of Object.keys(VORLAGEN)) {
  for (const format of Object.keys(FORMATE)) {
    test(`${name} ${format}: kein Text und keine Zahl ausser denen aus dem JSON`, () => {
      const daten = ohneMedien(beispiel(name))
      const ordner = mkdtempSync(join(tmpdir(), 'video-test-'))
      schreibeProjekt({
        vorlage: name,
        format,
        daten,
        dauer: VORLAGEN[name].standardDauer,
        medien: [],
        ordner,
      })
      const html = readFileSync(join(ordner, 'index.html'), 'utf8')
      const erlaubt = new Set(alleStrings(daten))
      const texte = sichtbareTexte(html).map(entschluesseln)
      assert.ok(texte.length >= erlaubt.size - 1)
      for (const t of texte)
        assert.ok(erlaubt.has(t), `Text nicht aus dem JSON: "${t}"`)
      // und umgekehrt: jeder JSON-Text kommt vor
      for (const e of erlaubt)
        assert.ok(texte.includes(e), `JSON-Text fehlt im Video: "${e}"`)
      assert.ok(html.includes(`data-height="${FORMATE[format].hoehe}"`))
    })
  }
}

test('HTML-Sonderzeichen in Texten werden maskiert', () => {
  const ordner = mkdtempSync(join(tmpdir(), 'video-test-'))
  const daten = { titel: '<b>Fett</b> & "mehr"', datum: "Mo, 1. Jan'" }
  schreibeProjekt({
    vorlage: 'morgengruss',
    format: '9x16',
    daten,
    dauer: 10,
    medien: [],
    ordner,
  })
  const html = readFileSync(join(ordner, 'index.html'), 'utf8')
  assert.ok(!html.includes('<b>Fett</b>'))
  assert.ok(html.includes('&lt;b&gt;Fett&lt;/b&gt; &amp; &quot;mehr&quot;'))
})

test('CLI: Hilfe, fehlende Angaben, kaputtes JSON, Datenfehler', () => {
  const stumm = { log() {}, error() {} }
  assert.equal(hauptprogramm(['--help'], stumm), 0)
  assert.equal(hauptprogramm(['render', '--vorlage', 'angebot'], stumm), 2)
  assert.equal(
    hauptprogramm(
      [
        'render',
        '--vorlage',
        'angebot',
        '--daten',
        'x',
        '--aus',
        'y',
        '--format',
        '1x1',
      ],
      stumm
    ),
    2
  )
  const ordner = mkdtempSync(join(tmpdir(), 'video-test-'))
  writeFileSync(join(ordner, 'kaputt.json'), '{ nicht json')
  const meldungen = []
  const mitSammler = { log() {}, error: (m) => meldungen.push(m) }
  assert.equal(
    hauptprogramm(
      [
        'pruefen',
        '--vorlage',
        'angebot',
        '--daten',
        join(ordner, 'kaputt.json'),
      ],
      mitSammler
    ),
    1
  )
  assert.match(meldungen[0], /kein gültiges JSON/)
  writeFileSync(join(ordner, 'leer.json'), '{}')
  assert.equal(
    hauptprogramm(
      ['pruefen', '--vorlage', 'angebot', '--daten', join(ordner, 'leer.json')],
      mitSammler
    ),
    1
  )
  assert.match(meldungen[1], /produkt: Pflichtfeld fehlt/)
})

// Render-Smoke-Test: kleine Aufloesung (360 px breit), schnellste Qualitaet, 8 s.
test(
  'Render-Smoke-Test (VIDEO_SMOKE=1)',
  { skip: !process.env.VIDEO_SMOKE, timeout: 600000 },
  () => {
    const ordner = mkdtempSync(join(tmpdir(), 'video-smoke-'))
    const medien = join(ordner, 'medien')
    assert.equal(
      spawnSync('node', [join(BEISPIELE, 'make-testmedien.mjs'), medien])
        .status,
      0
    )
    const daten = {
      ...beispiel('verkaufsstart'),
      dauer: 8,
      medien: [
        { datei: 'medien/testclip-1.mp4' },
        { datei: 'medien/testbild.jpg' },
      ],
    }
    writeFileSync(join(ordner, 'daten.json'), JSON.stringify(daten))
    const aus = join(ordner, 'aus')
    mkdirSync(aus)
    const r = spawnSync(
      'node',
      [
        join(HIER, '..', 'cli.mjs'),
        'render',
        '--vorlage',
        'verkaufsstart',
        '--daten',
        join(ordner, 'daten.json'),
        '--aus',
        aus,
        '--format',
        '9x16',
        '--klein',
        '--qualitaet',
        'draft',
      ],
      { encoding: 'utf8' }
    )
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.ok(existsSync(join(aus, 'verkaufsstart-9x16.png')))
    const p = spawnSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=width,height,codec_name:format=duration',
        '-of',
        'json',
        join(aus, 'verkaufsstart-9x16.mp4'),
      ],
      { encoding: 'utf8' }
    )
    const info = JSON.parse(p.stdout)
    assert.equal(info.streams[0].codec_name, 'h264')
    assert.equal(info.streams[0].width, 360)
    assert.equal(info.streams[0].height, 640)
    assert.ok(Math.abs(Number(info.format.duration) - 8) < 0.5)
  }
)
