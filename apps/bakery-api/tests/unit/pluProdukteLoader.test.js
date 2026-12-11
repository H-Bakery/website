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
  ]) {
    fs.writeFileSync(file, yaml)
    expect(loadPluProdukte(file)).toEqual({ status: 'invalid', entries: null })
  }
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
