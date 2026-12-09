import * as fs from 'fs'
import * as path from 'path'
import request from 'supertest'
import { createApp } from '../../src/app'
import { runHqGit } from '../../src/services/hq-git'
import { bearer, sessionFor } from '../helpers/auth'
import { createTestApp, type TestApp } from '../helpers/createTestApp'
import { makeProductsDir, removeTempDirs, tempDir } from '../helpers/hqProducts'

const LIST = '/api/products/info'
const WITH_RECIPE = '/api/products/probekruste-500g/info'
const WITHOUT_RECIPE = '/api/products/probekruste-1000g/info'
const WITH_MISSING_RECIPE = '/api/products/kornbrot-500g/info'
const WITH_BROKEN_RECIPE = '/api/products/musterbrot-hell-500g/info'
const RECIPE = 'Musterkruste.md'
const INVALID_RECIPES = [
  '## Zutaten\n- Wasser\n- ½ TL Testsaat',
  '## Zutaten\n- Wasser\n- Testhandschuhe und Schutzbrille tragen',
  '## Zutaten\n- Wasser\n- 2 % Salz',
  '## Zutaten\n- Wasser\n- Testsalz 2 g (fein)',
  '## Notizen\n| Zutat | Menge |\n| --- | --- |\n| Wasser | 100 g |',
  '## Zutaten\n- Wasser\n## Zutaten\n- Testsalz',
  'zutaten:\n  - { name: Wasser, g: 100 }\n  - Testsalz: 5',
]
const PRODUCT_RECIPE = [
  '---',
  'title: Musterkruste',
  '---',
  '',
  '## Zutaten',
  '- [ ] 50 g Probemehl dunkel',
  '- [ ] 15 g Wasser',
  '- [ ] 65 g Probeteig',
  '- [ ] 15 g Salz',
  '',
  '## Zubereitung',
  '1. straff aufrollen',
  '',
  '## Notizen',
  'Haltbarkeit',
].join('\n')

let api: TestApp
let seller: Record<string, string>
let productsDir: string
let readRoot: string
let recipesDir: string
const readGit = jest.fn(runHqGit)

async function commitReadRepo(date: string) {
  await runHqGit(readRoot, ['add', '--all'])
  await runHqGit(readRoot, ['commit', '--allow-empty', '-m', 'Teststand'], {
    env: { GIT_AUTHOR_DATE: '2029-12-01T00:00:00Z', GIT_COMMITTER_DATE: date },
  })
}

beforeAll(async () => {
  productsDir = makeProductsDir([
    '1-kornbrot-500g.md',
    '9-probekruste-500g.md',
    '10-probekruste-1000g.md',
    '3-musterbrot-hell-500g.md',
  ])
  const writeDir = tempDir('produktinfo-edits-')
  readRoot = tempDir('produktinfo-rezepte-')
  recipesDir = path.join(readRoot, 'data', 'recipes')
  const breads = path.join(recipesDir, 'breads')
  fs.mkdirSync(breads, { recursive: true })
  fs.writeFileSync(path.join(breads, RECIPE), PRODUCT_RECIPE)
  fs.writeFileSync(
    path.join(breads, 'Musterbrot Hell.md'),
    '---\ntitle: Musterbrot Hell\n'
  )
  for (const [index, recipe] of INVALID_RECIPES.entries()) {
    const id = `testprodukt-${index}`
    const title = `Testrezept ${index}`
    fs.writeFileSync(
      path.join(productsDir, `${100 + index}-${id}.md`),
      `---\nid: ${id}\nname: Testprodukt ${index}\nnumeric_id: ${
        100 + index
      }\nallergen_recipe: ${title}\n---\n`
    )
    fs.writeFileSync(
      path.join(breads, `${id}.md`),
      recipe.startsWith('zutaten:')
        ? `---\nname: ${title}\nart: teig\n${recipe}\n---\n`
        : `# ${title}\n\n${recipe}\n`
    )
  }
  await runHqGit(readRoot, ['init', '-q'])
  await commitReadRepo('2030-01-03T00:00:00Z')
  const doughs = path.join(recipesDir, 'teige')
  fs.mkdirSync(doughs)
  fs.writeFileSync(
    path.join(doughs, 'Probeteig.md'),
    '---\nid: probeteig\nname: Probeteig\nart: teig\nzutaten:\n  - { name: Testkörner, g: 70 }\n---\n'
  )
  await commitReadRepo('2030-01-05T02:00:00+02:00')
  await commitReadRepo('2030-01-06T00:00:00Z')
  const pendingProducts = path.join(writeDir, 'products')
  const pendingRecipes = path.join(writeDir, 'data', 'recipes', 'breads')
  fs.mkdirSync(pendingProducts, { recursive: true })
  fs.mkdirSync(pendingRecipes, { recursive: true })
  fs.writeFileSync(
    path.join(pendingProducts, '9-probekruste-500g.md'),
    '---\nid: probekruste-500g\nname: Probekruste wartet auf Freigabe\n---\n'
  )
  fs.writeFileSync(
    path.join(pendingRecipes, RECIPE),
    '# Wartender Probezucker\n'
  )

  api = await createTestApp({
    app: {
      publicCatalogue: true,
      hqProducts: { productsDir, writeDir },
      recipes: { recipesDir, git: readGit },
    },
  })
  seller = bearer(await sessionFor(api.app, 'test.verkauf', 'verkauf'))
})

afterAll(async () => {
  await api?.close()
  removeTempDirs()
})

it('liefert dem Verkauf freigegebene Produktdaten und nur Zutatennamen aus dem Rezept', async () => {
  const response = await request(api.app)
    .get(WITH_RECIPE)
    .set(seller)
    .expect(200)
  expect(response.body.data).toEqual({
    id: 'probekruste-500g',
    name: 'Probekruste 500g',
    category: 'brot',
    priceText: '2,60\u00a0€',
    available: true,
    shortDescription: 'Krustenbrot in der kleinen Größe.',
    rawDescription: expect.stringContaining('Synthetisches Testprodukt'),
    allergens: null,
    allergensSource: null,
    vegan: null,
    ingredients: ['Probemehl dunkel', 'Wasser', 'Testkörner', 'Salz'],
    recipeModifiedAt: '2030-01-05T00:00:00.000Z',
  })
  expect(JSON.stringify(response.body.data.ingredients)).not.toMatch(
    /\d\s*(?:g|kg|ml|TL|°C)\b/
  )
  expect(response.text).not.toMatch(
    /straff aufrollen|Haltbarkeit|zum Abglänzen|Wartender Probezucker/
  )

  const list = await request(api.app).get(LIST).set(seller).expect(200)
  expect(list.body.count).toBe(4 + INVALID_RECIPES.length)
  expect(list.body.data).toContainEqual(response.body.data)
  expect(
    readGit.mock.calls.filter(([, args]) => args[0] === 'log')
  ).toHaveLength(2)
})

it('liefert für unsichere Rezeptnamen und unvollständige Zutatenbereiche auf beiden Wegen null', async () => {
  const list = await request(api.app).get(LIST).set(seller).expect(200)
  for (const index of INVALID_RECIPES.keys()) {
    const id = `testprodukt-${index}`
    const item = await request(api.app)
      .get(`/api/products/${id}/info`)
      .set(seller)
      .expect(200)
    expect(item.body.data).toMatchObject({
      id,
      ingredients: null,
      recipeModifiedAt: null,
    })
    expect(list.body.data).toContainEqual(item.body.data)
  }
})

it('liefert Zutatennamen mit offenem Stand für Rezepte ohne Git-Repo', async () => {
  const withoutGit = tempDir('produktinfo-ohne-git-')
  fs.cpSync(recipesDir, withoutGit, { recursive: true })
  const app = createApp({
    sequelize: api.sequelize,
    hqProducts: { productsDir },
    recipes: { recipesDir: withoutGit },
  })
  const response = await request(app).get(WITH_RECIPE).set(seller).expect(200)
  expect(response.body.data).toMatchObject({
    ingredients: ['Probemehl dunkel', 'Wasser', 'Testkörner', 'Salz'],
    recipeModifiedAt: null,
  })
})

it.each([WITHOUT_RECIPE, WITH_MISSING_RECIPE, WITH_BROKEN_RECIPE])(
  'liefert Zutaten null für %s',
  async (url) => {
    const response = await request(api.app).get(url).set(seller).expect(200)
    expect(response.body.data).toMatchObject({
      ingredients: null,
      recipeModifiedAt: null,
    })
  }
)

it.each(['fahrer', 'backstube', 'backstubenleiter'] as const)(
  'verweigert beide Lesewege für %s',
  async (role) => {
    const auth = bearer(await sessionFor(api.app, `test.${role}`, role))
    for (const url of [LIST, WITH_RECIPE]) {
      const response = await request(api.app).get(url).set(auth).expect(403)
      expect(response.body).toMatchObject({
        error: 'forbidden',
        message: expect.stringContaining('Berechtigung'),
      })
    }
  }
)

it('schützt die Produktinfo auch bei öffentlichem Sortiment und erlaubt den Inhaber', async () => {
  await request(api.app).get('/api/products').expect(200)
  const owner = bearer(await sessionFor(api.app, 'test.inhaber', 'inhaber'))
  for (const url of [LIST, WITH_RECIPE]) {
    await request(api.app).get(url).expect(401)
    await request(api.app).get(url).set(owner).expect(200)
  }
  await request(api.app)
    .get('/api/products/unbekannt/info')
    .set(seller)
    .expect(404)
  await request(api.app)
    .get('/api/recipes/breads/musterkruste')
    .set(seller)
    .expect(403)
})

it('aktualisiert den gecachten Rezeptstand, wenn sich HEAD ändert', async () => {
  fs.writeFileSync(
    path.join(recipesDir, 'breads', RECIPE),
    PRODUCT_RECIPE.replace('- [ ] 15 g Salz', '- [ ] 15 g Testsalz')
  )
  await commitReadRepo('2030-01-07T00:00:00Z')
  const response = await request(api.app)
    .get(WITH_RECIPE)
    .set(seller)
    .expect(200)
  expect(response.body.data).toMatchObject({
    ingredients: ['Probemehl dunkel', 'Wasser', 'Testkörner', 'Testsalz'],
    recipeModifiedAt: '2030-01-07T00:00:00.000Z',
  })
})
