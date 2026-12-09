/* eslint-env jest */
const {
  parseRecipeFile,
  recipeIngredientsForSale,
} = require('../../src/services/recipe-file.core')

function recipe(title, ingredients) {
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
  }
}

it('liest sichere Namen in Rezeptreihenfolge und übernimmt strukturierte Mengen nicht', () => {
  const product = recipe('Testbrot', [
    '### Probesauer',
    '- [ ] 50 g Probemehl dunkel',
    '- [ ] 15 g Wasser',
    '- [ ] 7 g Testansatz',
    '',
    '### Hauptteig',
    '- [ ] 65 g Probesauer',
    '- [ ] 100 g Wasser',
    '- [ ] 2 TL Testsaat',
    '- [ ] 3 g Bäcker’s Salz',
    '- [ ] 6 g Weizen-Roggen-Mischung',
    '- [ ] Testöl',
  ])

  expect(recipeIngredientsForSale('Testbrot', [product])?.names).toEqual([
    'Probemehl dunkel',
    'Wasser',
    'Testansatz',
    'Testsaat',
    'Bäcker’s Salz',
    'Weizen-Roggen-Mischung',
    'Testöl',
  ])
})

it.each([
  '½ TL Testsaat',
  '¼ Testsaat',
  '¾ Testsaat',
  '⅓ Testsaat',
  '1/2 TL Testsaat',
  'Testsaat ½ TL',
  'Testhandschuhe und Schutzbrille tragen',
  '2 % Salz',
  'Salz 2 %',
  '% Salz',
  'Testsalz bei 30 °C',
  'Testsalz 2 g (fein)',
  'Testsalz (2 g',
  'Testsalz 2 g)',
  'Testmehl Type 550 g',
  'Testmehl Type 5',
  '1 g 2 TL Testsalz',
  '1 Liter Wasser',
  'Testmehl 1050',
  '405er Testmehl',
  '5-Korn-Mischung',
  '3–6 g Probesalz',
  'ca. 3 g Probesalz',
  'ca Probesalz',
  'Testsalz TL',
  'Testsalz/EL',
  'Testsalz Prise',
  'Testsalz Msp.',
  'Probewasser zum Benetzen',
  'Gut rühren',
  'Salz untermischen und dann ruhen lassen',
  'Hinweis Testsalz',
  'Siehe Testrezept',
  'Achtung Testsalz',
  'Sehr feines heller geröstetes Probemehl',
  '4 g',
])('liefert bei %s keine Teilliste', (ingredient) => {
  const product = recipe('Testbrot', ['- [ ] Wasser', `- [ ] ${ingredient}`])
  expect(recipeIngredientsForSale('Testbrot', [product])).toBeNull()
})

it('lässt Klammerzusätze ganz weg und behält nur eine Mehltype am Ende', () => {
  const product = recipe('Testbrot', [
    '- [ ] Wasser (28°C)',
    '- [ ] Testsalz (2 g)',
    '- [ ] Probebutter (weich, ca. 3 g)',
    '- [ ] Probemehl Type 550',
    '- [ ] Testmehl Typ 1050 (fein (gesiebt))',
    '- [ ] Wasser',
  ])
  const result = recipeIngredientsForSale('Testbrot', [product])
  expect(result.names).toEqual([
    'Wasser',
    'Testsalz',
    'Probebutter',
    'Probemehl Type 550',
    'Testmehl Typ 1050',
  ])
  expect(JSON.stringify(result.names)).not.toMatch(/°|\(|\)|\b\d+\s*g\b|ca/)
})

it('löst den verknüpften Teig auf und meldet alle beteiligten Rezepte', () => {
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
    recipes: [base, addition, product],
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

  expect(recipeIngredientsForSale('Probekuchen', [product])?.names).toEqual([
    'Probequark',
    'Testsaat',
  ])
})

it.each([
  [
    'eine Zutatentabelle in den Notizen',
    [
      '# Testbrot',
      '## Notizen',
      '| Zutat | Menge |',
      '| --- | --- |',
      '| Wasser | 100 g |',
    ],
  ],
  [
    'eine Zutatentabelle ohne Zutatenüberschrift',
    [
      '# Testbrot',
      '## Testtabelle',
      '| Zutat | Menge |',
      '| --- | --- |',
      '| Wasser | 100 g |',
    ],
  ],
  [
    'zwei Zutatenabschnitte',
    ['# Testbrot', '## Zutaten', '- Wasser', '## Zutaten', '- Testsalz'],
  ],
  [
    'einen Unterabschnitt mit Notizen im Zutatenabschnitt',
    ['# Testbrot', '## Zutaten', '- Wasser', '### Notizen', '- Testhandschuhe'],
  ],
  [
    'einen Teig mit einer nicht erkannten YAML-Zeile',
    [
      '---',
      'name: Testbrot',
      'art: teig',
      'zutaten:',
      '  - { name: Wasser, g: 100 }',
      '  - Testsalz: 5',
      '---',
    ],
  ],
  [
    'einen Teig mit einer nicht erkannten Angabe in einer Flow-Zeile',
    [
      '---',
      'name: Testbrot',
      'art: teig',
      'zutaten:',
      '  - { name: Wasser, Testsalz }',
      '---',
    ],
  ],
  [
    'einen Teig mit unterschiedlich eingerückten Zutaten',
    [
      '---',
      'name: Testbrot',
      'art: teig',
      'zutaten:',
      '  - { name: Wasser, g: 100 }',
      '    - { name: Testsalz, g: 5 }',
      '---',
    ],
  ],
  [
    'eine fett gesetzte Zutat, die der Parser als Summe behandelt',
    [
      '# Testbrot',
      '## Zutaten',
      '| Zutat | Menge |',
      '| --- | --- |',
      '| Wasser | 100 g |',
      '| **Testsalz** | 5 g |',
    ],
  ],
])('liefert für %s keine Teilliste', (_description, lines) => {
  const doc = parseRecipeFile(lines.join('\n'))
  // Das bisherige Modell bleibt für die anderen Leser verfügbar.
  expect(doc.model.parts[0].ingredients[0].name).toBe('Wasser')
  expect(doc.ingredientsVerified).toBe(false)
  expect(recipeIngredientsForSale('Testbrot', [{ doc }])).toBeNull()
})
