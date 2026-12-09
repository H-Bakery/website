import * as fs from 'fs'
import * as path from 'path'
import request from 'supertest'
import { bearer, sessionFor } from '../helpers/auth'
import { createTestApp, type TestApp } from '../helpers/createTestApp'
import { makeProductsDir, removeTempDirs, tempDir } from '../helpers/hqProducts'

const LIST = '/api/products/info'
const WITH_RECIPE = '/api/products/probekruste-500g/info'
const WITHOUT_RECIPE = '/api/products/probekruste-1000g/info'
const WITH_MISSING_RECIPE = '/api/products/kornbrot-500g/info'
const WITH_BROKEN_RECIPE = '/api/products/musterbrot-hell-500g/info'
const RECIPE = 'Musterkruste.md'

let api: TestApp
let seller: Record<string, string>

beforeAll(async () => {
  const productsDir = makeProductsDir([
    '1-kornbrot-500g.md',
    '9-probekruste-500g.md',
    '10-probekruste-1000g.md',
    '3-musterbrot-hell-500g.md',
  ])
  const writeDir = tempDir('produktinfo-edits-')
  const recipesDir = path.join(tempDir('produktinfo-rezepte-'), 'recipes')
  const breads = path.join(recipesDir, 'breads')
  fs.mkdirSync(breads, { recursive: true })
  fs.copyFileSync(
    path.resolve(__dirname, '../../../../tools/e2e/hq-recipes/breads', RECIPE),
    path.join(breads, RECIPE)
  )
  fs.utimesSync(
    path.join(breads, RECIPE),
    new Date('2030-01-05'),
    new Date('2030-01-05')
  )
  fs.writeFileSync(
    path.join(breads, 'Musterbrot Hell.md'),
    '---\ntitle: Musterbrot Hell\n'
  )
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
      recipes: { recipesDir },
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
    ingredients: [
      'Probemehl dunkel',
      'Wasser',
      'Testansatz',
      'Probemehl hell',
      'Salz',
      'Testhefe',
      'Mustermalz',
      'Ei',
      'Testmilch',
      'Probewasser',
      'Testsaat',
    ],
    recipeModifiedAt: '2030-01-05T00:00:00.000Z',
  })
  expect(JSON.stringify(response.body.data.ingredients)).not.toMatch(
    /\d\s*(?:g|kg|ml|TL|°C)\b/
  )
  expect(response.text).not.toMatch(
    /straff aufrollen|Haltbarkeit|zum Abglänzen|Wartender Probezucker/
  )

  const list = await request(api.app).get(LIST).set(seller).expect(200)
  expect(list.body.count).toBe(4)
  expect(list.body.data).toContainEqual(response.body.data)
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
