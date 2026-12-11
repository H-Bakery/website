const fs = require('fs')
const os = require('os')
const path = require('path')
const { loadPluProdukte } = require('../../src/services/plu-produkte.loader')

let dir
let file
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plu-produkte-'))
  file = path.join(dir, 'plu-produkte.yaml')
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

it('liest eine PLU-Map und eine Liste aus YAML', () => {
  for (const yaml of [
    '"051":\n  produkt: Musterplunder\n  gruppe: Plunder\n  sammel: true\n',
    '- plu: "051"\n  produkt: Musterplunder\n  gruppe: Plunder\n  sammel: true\n',
  ]) {
    fs.writeFileSync(file, yaml)
    expect(loadPluProdukte(file)).toEqual({
      status: 'ok',
      entries: new Map([
        ['051', { produkt: 'Musterplunder', gruppe: 'Plunder', sammel: true }],
      ]),
    })
  }
})

it('meldet fehlende und unbekannte Dateien ohne Fehlerwurf', () => {
  expect(loadPluProdukte(file)).toEqual({ status: 'missing', entries: null })
  for (const yaml of [
    'liste: [falsches-format]',
    '- plu: 51\n  gruppe: [Plunder]',
    '51: [',
    'plus: {plu: "051"}',
    'plus: [{plu: "051", warengruppe: [Brot]}]',
    'plus: [{plu: "051", unsicher: "ja"}]',
    'plus: [{plu: "051"}, {plu: "051"}]',
  ]) {
    fs.writeFileSync(file, yaml)
    expect(loadPluProdukte(file)).toEqual({ status: 'invalid', entries: null })
  }
})

it('liest das hq-Format plus und übernimmt nur die Felder für die Auswertung', () => {
  fs.writeFileSync(
    file,
    `stand: 2027-01-31
zeitraum: [2027-01-01, 2027-01-31]
plus:
  - plu: "051"
    kassenname: Musterbrot
    warengruppe: Brot
    sammeltaste: false
    umsatzanteil: 3.2
    umsatzanteil_3m: 2.6
    preis: [4.5]
    zuletzt: 2027-01-30
    produkte: [musterbrot]
  - plu: "052"
    kassenname: Probeposition
    warengruppe: null
    sammeltaste: true
    zuletzt: null
    produkte: []
    unsicher: true
    hinweis: Test
`
  )
  expect(loadPluProdukte(file)).toEqual({
    status: 'ok',
    format: 'plus',
    entries: new Map([
      [
        '051',
        {
          produkt: 'Musterbrot',
          gruppe: 'Brot',
          sammel: false,
          unsicher: false,
          hatProduktzuordnung: true,
        },
      ],
      [
        '052',
        {
          produkt: 'Probeposition',
          gruppe: null,
          sammel: true,
          unsicher: true,
          hatProduktzuordnung: false,
        },
      ],
    ]),
  })
})

it('unterscheidet ein fehlendes Sammelmerkmal von einem geprüften Einzelartikel', () => {
  fs.writeFileSync(
    file,
    '501: {gruppe: Brot}\n502: {gruppe: Brot, sammel: false}\n'
  )
  const { entries } = loadPluProdukte(file)
  expect(entries.get('501').sammel).toBeUndefined()
  expect(entries.get('502').sammel).toBe(false)
})
