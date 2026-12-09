const matter = require('gray-matter')
const { serializeProductFile } = require('../../src/services/product-file.core')
const { applyProductUpdate } = require('../../src/services/hq-products.core')
const { parsePrice } = require('../../src/services/product-input.core')

/**
 * Synthetische Produktdatei in der Schlüsselreihenfolge der hq-Vorlage.
 */
const FILE = `---
id: testbrot-hell-500-g
numeric_id: 99
name: Testbrot Hell 500 g
category: brot
price: 2.35
weight: 500g
available: true
seasonal: false
tags: [muster]
image: "/bilder/testbrot.svg"
short_description: "Ein helles Testbrot."
allergens: [gluten, weizen]
allergens_source: rezept
allergen_recipe: Testrezept Hell
---

# Testbrot Hell 500 g

Ein erfundenes Produkt für den Dateitest.
`

const FILE_WITH_VEGAN = FILE.replace(
  'allergen_recipe: Testrezept Hell\n',
  'allergen_recipe: Testrezept Hell\nvegan: true\n'
)

/** Wie ein PUT: die Datei parsen, Felder anwenden und zurückschreiben. */
function roundTrip(raw, input = {}) {
  const parsed = matter(raw)
  const { data, body } = applyProductUpdate(
    parsed.data,
    parsed.content,
    input,
    parsePrice
  )
  return serializeProductFile(data, body)
}

describe('serializeProductFile', () => {
  it('schreibt eine Datei ohne vegan beim No-op-Save bytegleich zurück', () => {
    expect(roundTrip(FILE)).toBe(FILE)
    expect(roundTrip(FILE, { vegan: null })).toBe(FILE)
  })

  it('schreibt auch eine Datei mit vegan beim No-op-Save bytegleich zurück', () => {
    expect(roundTrip(FILE_WITH_VEGAN)).toBe(FILE_WITH_VEGAN)
  })

  it('fügt genau eine Zeile nach allergen_recipe ein und entfernt nur diese', () => {
    expect(roundTrip(FILE, { vegan: true })).toBe(FILE_WITH_VEGAN)
    expect(roundTrip(FILE_WITH_VEGAN, { vegan: null })).toBe(FILE)
  })

  it('behaelt Inline-Listen als Inline-Listen', () => {
    // Der eigentliche Regressionsschutz: Block-Syntax (`- gluten` je Zeile)
    // wuerde aus jedem Speichern einen Mehrzeilen-Diff in hq machen.
    const out = roundTrip(FILE)
    expect(out).toContain('allergens: [gluten, weizen]')
    expect(out).not.toContain('  - gluten')
  })

  it('haelt die feste Schluesselreihenfolge ein', () => {
    const shuffled = {
      short_description: 'Teaser',
      name: 'Testbrot',
      id: 'testbrot',
      price: 1.5,
      numeric_id: 99,
      category: 'brot',
    }
    const lines = serializeProductFile(shuffled, '# Testbrot').split('\n')
    // Nur der Frontmatter-Block zwischen den beiden `---`-Zeilen.
    const keys = lines
      .slice(1, lines.indexOf('---', 1))
      .map((line) => line.split(':')[0])
    expect(keys).toEqual([
      'id',
      'numeric_id',
      'name',
      'category',
      'price',
      'short_description',
    ])
  })

  it('sortiert Allergen-Schlüssel und vegan in abweichender Reihenfolge nicht um', () => {
    // Von Hand bearbeitete Datei: Allergen-Schlüssel vertauscht, ein
    // unbekannter Schlüssel dazwischen. Ein Speichern darf nichts verschieben;
    // ein neues vegan steht hinter dem letzten Allergen-Schlüssel.
    const odd = `---
id: probe-broetchen
numeric_id: 98
name: Probe-Brötchen
category: broetchen
price: 0.55
available: true
seasonal: false
image: ""
short_description: "Ein erfundenes Brötchen."
allergen_recipe: Proberezept
notiz_test: frei
allergens: [gluten, weizen]
---

# Probe-Brötchen
`
    expect(roundTrip(odd)).toBe(odd)
    const withVegan = odd.replace(
      'allergens: [gluten, weizen]\n',
      'allergens: [gluten, weizen]\nvegan: false\n'
    )
    expect(roundTrip(odd, { vegan: false })).toBe(withVegan)
    expect(roundTrip(withVegan)).toBe(withVegan)
    expect(roundTrip(withVegan, { vegan: true })).toBe(
      withVegan.replace('vegan: false', 'vegan: true')
    )
    expect(roundTrip(withVegan, { vegan: null })).toBe(odd)
    // Ein vegan vor den Allergen-Schlüsseln bleibt, wo es steht.
    const veganFirst = odd.replace(
      'allergen_recipe: Proberezept\n',
      'vegan: true\nallergen_recipe: Proberezept\n'
    )
    expect(roundTrip(veganFirst)).toBe(veganFirst)
    expect(roundTrip(veganFirst, { vegan: false })).toBe(
      veganFirst.replace('vegan: true', 'vegan: false')
    )
  })

  it('hängt vegan ohne Allergen-Schlüssel ans Ende', () => {
    const plain = FILE.replace(
      /allergens: .*\nallergens_source: .*\nallergen_recipe: .*\n/,
      ''
    )
    expect(roundTrip(plain, { vegan: true })).toBe(
      plain.replace('\n---\n\n#', '\nvegan: true\n---\n\n#')
    )
  })

  it('haengt unbekannte Schluessel hinten an, statt sie zu verlieren', () => {
    const out = serializeProductFile(
      { zweiter_test: 'A', id: 'x', erster_test: 'B', name: 'X', vegan: true },
      '# X'
    )
    expect(out).toContain('zweiter_test: A\nerster_test: B\nvegan: true\n---')
  })

  it('setzt image und short_description immer in Anfuehrungszeichen', () => {
    const out = serializeProductFile(
      { id: 'x', image: '/a/b.svg', short_description: 'Kurz' },
      '# X'
    )
    expect(out).toContain('image: "/a/b.svg"')
    expect(out).toContain('short_description: "Kurz"')
  })

  it('quotet Listenelemente, die ein Komma enthalten', () => {
    const out = serializeProductFile({ id: 'x', tags: ['a,b', 'c'] }, '# X')
    expect(out).toContain('tags: ["a,b", c]')
    expect(matter(out).data.tags).toEqual(['a,b', 'c'])
  })

  // B5-Review: diese Namen ergaben unlesbare oder umgedeutete Frontmatter, und
  // die echte API haette sie nach hq committet.
  it.each([
    "'s Mustersemmel",
    '"Brot" mit Kruste',
    'Brot:',
    '? Brot',
    ':Brot',
    '0x1F',
    '1e3',
    '1_000',
    '12:30',
    '0o17',
    '0b101',
    '017',
    '.inf',
    '-.Inf',
    '.NaN',
    '2026-01-01',
    'Null',
    'Y',
    'n',
    'Brot: Roggen',
    'Brot #1',
    'Brot\tmit Tab',
  ])('liest den Namen %j unveraendert zurueck', (name) => {
    const out = serializeProductFile(
      { id: 'x', name, category: 'brot', allergens: [name] },
      '# X'
    )
    const data = matter(out, {}).data
    expect(data.name).toBe(name)
    expect(data.allergens).toEqual([name])
  })

  it('laesst gewoehnliche Namen ohne Anfuehrungszeichen', () => {
    for (const name of [
      'Kornbrot 500g',
      '4-Korn-Brot',
      '500g Brot',
      "Brot's Bestes",
      'Café frisch',
    ]) {
      expect(serializeProductFile({ id: 'x', name }, '# X')).toContain(
        `name: ${name}\n`
      )
    }
  })
})
