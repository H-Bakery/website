// Tests der Video-Vorlagen (TASK-103). Ausfuehren: node --test tools/marketing-video/test/
// Der Render-Smoke-Test laeuft nur mit VIDEO_SMOKE=1 (braucht ffmpeg + HyperFrames/Chrome).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { schreibeProjekt } from '../lib/build.mjs'
import { findeGsap, gsapImPaket } from '../lib/gsap.mjs'
import { laufe } from '../lib/prozess.mjs'
import { pruefeChromium, rendereVorlage } from '../lib/render.mjs'
import { FORMATE, VORLAGEN, pruefeDaten } from '../lib/schema.mjs'
import { hauptprogramm } from '../cli.mjs'

// Temp-Ordner der Tests werden am Ende aufgeraeumt.
const angelegt = []
function tmp(praefix) {
  const d = mkdtempSync(join(tmpdir(), praefix))
  angelegt.push(d)
  return d
}
after(() => {
  for (const d of angelegt) rmSync(d, { recursive: true, force: true })
})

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
      const ordner = tmp('video-test-')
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
  const ordner = tmp('video-test-')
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
  const ordner = tmp('video-test-')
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
    const ordner = tmp('video-smoke-')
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

test('keine Netzadresse im erzeugten Projekt (GSAP, Schriften, Logo liegen lokal)', () => {
  for (const name of Object.keys(VORLAGEN)) {
    for (const format of Object.keys(FORMATE)) {
      const ordner = tmp('video-test-')
      schreibeProjekt({
        vorlage: name,
        format,
        daten: ohneMedien(beispiel(name)),
        dauer: VORLAGEN[name].standardDauer,
        medien: [],
        ordner,
      })
      const html = readFileSync(join(ordner, 'index.html'), 'utf8')
      assert.ok(
        !/https?:\/\//i.test(html),
        `${name} ${format}: http(s)-Adresse im HTML`
      )
      assert.ok(!/@import|<link /i.test(html))
      assert.match(html, /<script src="assets\/vendor\/gsap\.min\.js">/)
      for (const datei of [
        'assets/vendor/gsap.min.js',
        'assets/fonts/cinzel-latin.woff2',
        'assets/fonts/merriweather-latin.woff2',
        'assets/fonts/pacifico-latin.woff2',
      ]) {
        assert.ok(existsSync(join(ordner, datei)), datei)
      }
    }
  }
})

test('GSAP kommt aus dem HyperFrames-Paket, fehlt es: klare Meldung', () => {
  const datei = findeGsap()
  assert.match(readFileSync(datei, 'utf8').slice(0, 200), /GSAP 3\.15\.0/)
  assert.throws(
    () => gsapImPaket(tmp('video-leer-')),
    /GSAP 3\.15\.0 nicht gefunden: erwartet im Paket hyperframes@0\.10\.46/
  )
  assert.throws(() => gsapImPaket(''), /nicht gefunden/)
})

test('Medienpfade: nur innerhalb des Medienordners', () => {
  const wurzel = tmp('video-medien-')
  const medien = join(wurzel, 'medien')
  mkdirSync(medien)
  writeFileSync(join(medien, 'ok.jpg'), 'x')
  writeFileSync(join(wurzel, 'draussen.jpg'), 'x')
  symlinkSync(join(wurzel, 'draussen.jpg'), join(medien, 'link.jpg'))
  symlinkSync(wurzel, join(medien, 'ordner-link'))
  const d = ohneMedien(beispiel('morgengruss'))
  const pruefe = (datei) =>
    pruefeDaten('morgengruss', { ...d, medien: [{ datei }] }, medien, medien)

  assert.deepEqual(pruefe('ok.jpg').fehler, [])
  assert.match(pruefe('../draussen.jpg').fehler[0], /"\.\." ist nicht erlaubt/)
  assert.match(
    pruefe('a/../../draussen.jpg').fehler[0],
    /"\.\." ist nicht erlaubt/
  )
  assert.match(pruefe(join(wurzel, 'draussen.jpg')).fehler[0], /absolute Pfade/)
  assert.match(pruefe('C:\\Windows\\x.jpg').fehler[0], /absolute Pfade/)
  assert.match(pruefe('link.jpg').fehler[0], /außerhalb des Medienordners/)
  assert.match(
    pruefe('ordner-link/draussen.jpg').fehler[0],
    /außerhalb des Medienordners/
  )
  assert.match(pruefe('fehlt.jpg').fehler[0], /nicht gefunden/)
})

test('Medienordner kann von der JSON-Datei verschieden sein', () => {
  const wurzel = tmp('video-medien-')
  mkdirSync(join(wurzel, 'bilder'))
  writeFileSync(join(wurzel, 'bilder', 'a.jpg'), 'x')
  const d = { ...ohneMedien(beispiel('morgengruss')), medien: ['a.jpg'] }
  assert.deepEqual(
    pruefeDaten('morgengruss', d, wurzel, join(wurzel, 'bilder')).fehler,
    []
  )
  assert.ok(
    pruefeDaten('morgengruss', d, wurzel).fehler[0].includes('nicht gefunden')
  )
  assert.throws(
    () =>
      rendereVorlage({
        vorlage: 'morgengruss',
        datenDatei: join(BEISPIELE, 'morgengruss.json'),
        aus: join(wurzel, 'aus'),
        medienOrdner: join(wurzel, 'gibt-es-nicht'),
      }),
    /Medienordner nicht gefunden/
  )
})

test('von: endlich und hoechstens 3600', () => {
  const wurzel = tmp('video-medien-')
  writeFileSync(join(wurzel, 'a.mp4'), 'x')
  const d = ohneMedien(beispiel('morgengruss'))
  const von = (v) =>
    pruefeDaten(
      'morgengruss',
      { ...d, medien: [{ datei: 'a.mp4', von: v }] },
      wurzel
    ).fehler
  assert.deepEqual(von(0), [])
  assert.deepEqual(von(3600), [])
  for (const v of [-1, 3601, 1e9, Infinity, NaN, '5']) {
    assert.match(von(v)[0] ?? '', /von: Sekunden von 0 bis 3600/, String(v))
  }
})

test('Prozesse: Zeitgrenze, fehlendes Programm, Fehlerstatus', () => {
  assert.throws(
    () =>
      laufe(
        'Testprozess',
        process.execPath,
        ['-e', 'setTimeout(()=>{}, 30000)'],
        { timeoutMs: 300 }
      ),
    /Testprozess: Zeitgrenze von 0 s überschritten/
  )
  assert.throws(
    () => laufe('X', 'gibt-es-nicht-xyz', [], { timeoutMs: 1000 }),
    /Programm "gibt-es-nicht-xyz" nicht gefunden/
  )
  assert.throws(
    () =>
      laufe(
        'Y',
        process.execPath,
        ['-e', 'console.error("kaputt");process.exit(3)'],
        { timeoutMs: 5000 }
      ),
    /Y fehlgeschlagen \(Exit 3\)[\s\S]*kaputt/
  )
  assert.equal(
    laufe('Z', process.execPath, ['-e', '1'], { timeoutMs: 5000 }).status,
    0
  )
})

test('Chromium: Pfadpruefung und Pflicht auf linux-arm64', () => {
  const gibt = () => true
  const gibtNicht = () => false
  assert.equal(
    pruefeChromium({ chromium: '/x/chromium', env: {}, existiert: gibt })
      .HYPERFRAMES_BROWSER_PATH,
    '/x/chromium'
  )
  assert.equal(
    pruefeChromium({ env: { VIDEO_CHROMIUM: '/y/c' }, existiert: gibt })
      .HYPERFRAMES_BROWSER_PATH,
    '/y/c'
  )
  assert.throws(
    () => pruefeChromium({ chromium: '/weg', env: {}, existiert: gibtNicht }),
    /Chromium nicht gefunden oder nicht ausführbar: \/weg/
  )
  assert.throws(
    () =>
      pruefeChromium({
        env: {},
        platform: 'linux',
        arch: 'arm64',
        existiert: gibt,
      }),
    /Auf Linux arm64.*--chromium/
  )
  // Mac/x64: ohne Angabe geht es mit dem mitgeladenen Chrome
  assert.ok(pruefeChromium({ env: {}, platform: 'darwin', arch: 'arm64' }))
  assert.ok(pruefeChromium({ env: {}, platform: 'linux', arch: 'x64' }))
})

test('Texte: Steuer-/Bidi-Zeichen abgelehnt, Zeichen in Codepoints, Zeilenumbrueche normalisiert', () => {
  const basis = { datum: 'heute' }
  const t = (titel) => pruefeDaten('morgengruss', { ...basis, titel })
  for (const bose of [
    'a\u202Eb',
    'a\u200Bb',
    'a\u0007b',
    'a\u2066b',
    'a\uFEFFb',
  ]) {
    assert.match(
      t(bose).fehler[0] ?? '',
      /Steuer- oder unsichtbare Formatzeichen/,
      JSON.stringify(bose)
    )
  }
  assert.deepEqual(t('Brot 🥖').fehler, [])
  // 60 Emojis sind 60 Zeichen (nicht 120 UTF-16-Einheiten)
  assert.deepEqual(t('🥖'.repeat(60)).fehler, [])
  assert.match(
    t('🥖'.repeat(61)).fehler[0],
    /zu lang \(61 Zeichen, höchstens 60\)/
  )
  const r = t('Zeile eins\r\nZeile zwei\rdrei')
  assert.deepEqual(r.fehler, [])
  assert.equal(r.daten.titel, 'Zeile eins\nZeile zwei\ndrei')
})

test(
  'Render in Temp-Ordner: ein Fehler laesst nichts im Ziel zurueck (VIDEO_SMOKE=1)',
  { skip: !process.env.VIDEO_SMOKE, timeout: 600000 },
  () => {
    const aus = join(tmp('video-ziel-'), 'aus')
    assert.throws(() =>
      rendereVorlage({
        vorlage: 'morgengruss',
        datenDatei: join(BEISPIELE, 'morgengruss.json'),
        aus,
        medienOrdner: tmp('video-leer-'),
        formate: ['9x16'],
        qualitaet: 'draft',
        klein: true,
      })
    )
    // Medien fehlen -> schon die Pruefung bricht ab; dann nochmal mit gueltigen Daten, aber falscher Qualitaet
    const daten = join(tmp('video-d-'), 'd.json')
    writeFileSync(daten, JSON.stringify({ titel: 'Test', datum: 'heute' }))
    assert.throws(() =>
      rendereVorlage({
        vorlage: 'morgengruss',
        datenDatei: daten,
        aus,
        formate: ['9x16'],
        qualitaet: 'gibt-es-nicht',
        klein: true,
      })
    )
    assert.deepEqual(existsSync(aus) ? readdirSync(aus) : [], [])
  }
)
