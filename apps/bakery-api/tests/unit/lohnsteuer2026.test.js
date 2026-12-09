const { spawnSync } = require('node:child_process')
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { lohnsteuer2026 } = require('../../src/services/lohnsteuer-2026.core')
const {
  allgemein,
  besonders,
} = require('../fixtures/lohnsteuer-2026-prueftabelle.json')
const {
  faelle,
  jahr,
  rechnerVersion,
} = require('../fixtures/lohnsteuer-2026-bmf.json')

const classes = ['I', 'II', 'III', 'IV', 'V', 'VI']

describe.each([
  [
    'Allgemeine',
    allgemein,
    (STKL) => ({ ALV: 0, KRV: 0, PKV: 0, KVZ: 2.9, PVZ: STKL === 2 ? 0 : 1 }),
  ],
  [
    'Besondere',
    besonders,
    (STKL) => ({
      ALV: 1,
      KRV: 1,
      PKV: 1,
      PKPV: { 3: 50000, 6: 0 }[STKL] ?? 30000,
    }),
  ],
])('%s maschinelle Jahreslohnsteuer 2026', (_, rows, markers) => {
  test('Prüftabelle umfasst 43 Jahreslöhne', () => {
    expect(rows).toHaveLength(43)
  })

  test.each(
    rows.flatMap(({ jahresbruttoEuro, lstEuro }) =>
      classes.map((name, index) => [
        jahresbruttoEuro,
        name,
        index + 1,
        lstEuro[name],
      ])
    )
  )('%i Euro, Steuerklasse %s', (gross, _, STKL, expected) => {
    const { LSTLZZ } = lohnsteuer2026({
      LZZ: 1,
      RE4: gross * 100,
      STKL,
      R: 0,
      af: 1,
      f: 1,
      ...markers(STKL),
    })
    expect(LSTLZZ % 100).toBe(0)
    expect(LSTLZZ).toBe(expected * 100)
  })
})

describe('BMF-Referenzfälle für Monatslohn', () => {
  test('Vollständige Fixture für 2026', () => {
    expect(jahr).toBe('2026')
    expect(rechnerVersion).toBe('2026Version1')
    expect(faelle).toHaveLength(24)
  })

  test.each(faelle)('$name', ({ eingaben, ausgaben }) => {
    expect(eingaben.LZZ).toBe(2)
    expect(lohnsteuer2026(eingaben)).toEqual(ausgaben)
  })
})

describe('PAP-Eingaben', () => {
  test('Centbeträge als Zahlen oder Strings und Standardwerte aus dem XML', () => {
    const input = { R: 0, RE4: '3000000', KVZ: '2.90', PVZ: 1 }
    expect(lohnsteuer2026(input)).toEqual(
      lohnsteuer2026({
        ...input,
        LZZ: 1,
        STKL: 1,
        RE4: 3000000,
        KVZ: 2.9,
        VJAHR: 0,
      })
    )
    expect(lohnsteuer2026(input).LSTLZZ).toBe(224800)
  })

  test.each([
    [undefined, 'Objekt'],
    [null, 'Objekt'],
    [[], 'Objekt'],
    [{}, 'R'],
    [{ R: undefined }, 'R'],
    [{ R: '0' }, 'R'],
    [{ R: 0, STKL: 1.5 }, 'STKL'],
    [{ R: 0, f: Infinity }, 'f'],
    [{ R: 0, RE4: '30 Euro' }, 'RE4'],
    [{ R: 0, RE4: null }, 'RE4'],
    [{ R: 0, Unbekannt: 1 }, 'Unbekannt'],
  ])('weist ungültige Eingaben ab (%p)', (input, message) => {
    const calculate = () => lohnsteuer2026(input)
    expect(calculate).toThrow(TypeError)
    expect(calculate).toThrow(message)
  })
})

describe('PAP-Generator', () => {
  const root = resolve(__dirname, '../../../..')
  const generator = join(root, 'tools/lohnsteuer/generate.mjs')
  const xml = join(root, 'tools/lohnsteuer/pap/Lohnsteuer2026.xml')
  const generated = join(
    root,
    'apps/bakery-api/src/services/lohnsteuer-2026.core.js'
  )

  function generate(...args) {
    const result = spawnSync(process.execPath, [generator, ...args], {
      encoding: 'utf8',
    })
    if (result.error) throw result.error
    return result
  }

  test('eingecheckter Code ist bytegenau reproduzierbar', () => {
    const result = generate(xml, generated, '--check')
    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
  })

  test('--check meldet eine abweichende Ausgabedatei', () => {
    const result = generate(xml, xml, '--check')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('weicht vom erzeugten PAP ab')
  })

  test.each([
    [
      'unbekanntes Element',
      (xml) => xml.replace('<MAIN>', '<MAIN><SCHLEIFE/>'),
      'Element SCHLEIFE',
    ],
    [
      'unbekannte Dezimalmethode',
      (xml) => xml.replace('KVZ.divide(ZAHL2)', 'KVZ.min(ZAHL2)'),
      'BigDecimal.min',
    ],
    [
      'primitive Division',
      (xml) => xml.replace('J= VJAHR - 2004', 'J= VJAHR / 2'),
      'unerwartetes Token /',
    ],
    [
      'Dekrement',
      (xml) => xml.replace('J= VJAHR - 2004', 'J= --VJAHR'),
      'Inkrement/Dekrement --',
    ],
    [
      'Inkrement',
      (xml) => xml.replace('J= VJAHR - 2004', 'J= VJAHR++'),
      'Inkrement/Dekrement ++',
    ],
    [
      'numerischer Rundungsmodus in setScale',
      (xml) =>
        xml.replace('setScale(0, BigDecimal.ROUND_DOWN)', 'setScale(0, 3)'),
      'erwartet: symbolischer BigDecimal-Rundungsmodus',
    ],
    [
      'numerischer Rundungsmodus in divide',
      (xml) => xml.replace('KVZ.divide(ZAHL2)', 'KVZ.divide(ZAHL2, 0, 1)'),
      'erwartet: symbolischer BigDecimal-Rundungsmodus',
    ],
    [
      'nicht implementierter symbolischer Rundungsmodus',
      (xml) =>
        xml.replace(
          'setScale(0, BigDecimal.ROUND_DOWN)',
          'setScale(0, BigDecimal.ROUND_FLOOR)'
        ),
      'BigDecimal.ROUND_FLOOR',
    ],
  ])('bricht bei einem unbekannten Konstrukt ab (%s)', (_, mutate, detail) => {
    const dir = mkdtempSync(join(tmpdir(), 'lohnsteuer-'))
    try {
      const badXml = join(dir, 'PAP.xml')
      writeFileSync(badXml, mutate(readFileSync(xml, 'utf8')))
      const { status, stderr } = generate(badXml, join(dir, 'out.js'))
      expect(status).toBe(1)
      expect(stderr).toContain('Nicht unterstütztes PAP-Konstrukt')
      expect(stderr).toContain(detail)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
