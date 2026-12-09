/* eslint-env jest */
const {
  parseRecipeFile,
  recipeIngredientsForSale,
} = require('../../src/services/recipe-file.core')

function recipe(title, ingredients, modifiedAt = '2030-01-02T00:00:00.000Z') {
  return {
    doc: parseRecipeFile(
      [
        '---',
        `title: ${title}`,
        '---',
        '',
        '## Zutaten',
        ...ingredients,
        '',
        '## Zubereitung',
        '1. Probe kneten',
        '',
        '## Notizen',
        'Vertraulicher Testhinweis',
      ].join('\n')
    ),
    modifiedAt,
  }
}

function dough(id, title, ingredients, base) {
  return {
    id,
    doc: parseRecipeFile(
      [
        '---',
        `id: ${id}`,
        `name: ${title}`,
        `art: ${base ? 'zusatz' : 'teig'}`,
        ...(base ? [`teig: ${base}`] : []),
        'zutaten:',
        ...ingredients.map(
          (name) => `  - { name: ${name}, g: 70, notiz: Testnotiz }`
        ),
        '---',
      ].join('\n')
    ),
    modifiedAt: '2030-01-03T00:00:00.000Z',
  }
}

it('liest Namen in Rezeptreihenfolge und lässt Mengen, Notizen und Wiederholungen weg', () => {
  const product = recipe('Testbrot', [
    '### Probesauer (Vortag)',
    '- [ ] 50 g Probemehl 1050',
    '- [ ] 15 g Wasser (28°C)',
    '- [ ] 4 g',
    '',
    '### Hauptteig',
    '- [ ] 65 g Probesauer (vom Vortag)',
    '- [ ] 1 Ei + 15g Testmilch (zum Abglänzen)',
    '- [ ] 100 g Wasser',
    '- [ ] 1/2 TL Testsaat',
    '- [ ] ca. 3–6 g Probesalz',
    '- [ ] 2 x 500 g Probezucker',
    '- [ ] 5-Korn-Mischung',
    '- [ ] 405er Testmehl',
    '- [ ] Probewasser zum Benetzen',
    '- [ ] 1 Liter Wasser',
    '- [ ] Optional: Testmohn',
    '- [ ] Wasser',
    '',
  ])

  expect(recipeIngredientsForSale('Testbrot', [product])).toEqual({
    names: [
      'Probemehl 1050',
      'Wasser',
      'Ei',
      'Testmilch',
      'Testsaat',
      'Probesalz',
      'Probezucker',
      '5-Korn-Mischung',
      '405er Testmehl',
      'Probewasser',
      'Testmohn',
    ],
    modifiedAt: product.modifiedAt,
  })
})

it('löst den verknüpften Teig am Verweis auf und verwendet den jüngsten Dateistand', () => {
  const base = dough('probeteig', 'Probeteig', ['Wasser', 'Probemehl'])
  const addition = dough(
    'probe-zusatz',
    'Probezutat (Probeteig)',
    ['Testsaat'],
    'probeteig'
  )
  const product = recipe('Testbrot', [
    '- [ ] 10 g Probesalz',
    '- [ ] 1 kg Probezutat (Probeteig)',
    '- [ ] 50 g Probemehl',
  ])

  expect(
    recipeIngredientsForSale('Testbrot', [product, base, addition])
  ).toEqual({
    names: ['Probesalz', 'Wasser', 'Probemehl', 'Testsaat'],
    modifiedAt: addition.modifiedAt,
  })
  expect(recipeIngredientsForSale('Testbrot', [product, addition])).toBeNull()
})

it('gibt zu leeren, mehrdeutigen oder im Namen nicht trennbaren Zutaten keine Teilliste aus', () => {
  const product = recipe('Testbrot', ['- [ ] 15 g Wasser'])
  const empty = recipe('Leer', ['- [ ] 15 g'])
  const mixed = recipe('Muster', [
    '- [ ] Wasser',
    '- [ ] Testsaat mit 5 g Testzucker',
  ])
  expect(recipeIngredientsForSale('Nicht vorhanden', [product])).toBeNull()
  expect(recipeIngredientsForSale('Testbrot', [product, product])).toBeNull()
  expect(recipeIngredientsForSale('Leer', [empty])).toBeNull()
  expect(recipeIngredientsForSale('Muster', [mixed])).toBeNull()
})

it('liest aus Tabellen nur die Zutatenspalte und entfernt Fußnotenmarken', () => {
  const product = {
    doc: parseRecipeFile(
      [
        '# Probekuchen',
        '',
        '### Zutaten:',
        '| Zutat | Menge |',
        '| --- | --- |',
        '| Probequark*** | 200 g (nach Bedarf) |',
        '| Testsaat | 3–6 g |',
        '| **Gesamtmasse** | 206 g |',
      ].join('\n')
    ),
  }

  expect(recipeIngredientsForSale('Probekuchen', [product])).toEqual({
    names: ['Probequark', 'Testsaat'],
    modifiedAt: null,
  })
})
