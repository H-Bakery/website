import { Router } from 'express'
import { requireRole } from '../auth/middleware'
import { catalogueFor, type HqProduct } from '../services/hq-catalogue'
import type { RecipesService } from '../services/recipes.service'
import { sendError } from '../utils/http-error'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { recipeIngredientsForSale } = require('../services/recipe-file.core')
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { stripHeading } = require('../services/hq-products.core')
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { readPrice, formatPrice } = require('../services/price-list.core')

export function createProductInfoRouter(
  productsDir: string,
  recipes: RecipesService
): Router {
  const router = Router()
  const catalogue = catalogueFor(productsDir)
  const access = requireRole('verkauf', 'inhaber')

  function infoFor(products: readonly Readonly<HqProduct>[]) {
    const files = new Map(
      catalogue.files().map((file) => [file.product?.id, file.content])
    )
    const recipesForInfo = products.some((product) => product.allergen_recipe)
      ? recipes.publishedForProductInfo()
      : []
    return products.map((product) => {
      const ingredients =
        typeof product.allergen_recipe === 'string' &&
        product.allergen_recipe.trim()
          ? recipeIngredientsForSale(product.allergen_recipe, recipesForInfo)
          : null
      const price = readPrice(product.price)
      return {
        id: product.id,
        name: product.name,
        category: product.category ?? '',
        priceText: price === null ? null : formatPrice(price),
        available: product.available,
        shortDescription: product.short_description,
        rawDescription: stripHeading(files.get(product.id) ?? ''),
        allergens: product.allergens,
        allergensSource: product.allergens_source,
        vegan: product.vegan,
        ingredients: ingredients?.names ?? null,
        recipeModifiedAt: ingredients?.modifiedAt ?? null,
      }
    })
  }

  router.get('/info', access, (_req, res) => {
    const data = infoFor(catalogue.list())
    res.json({ success: true, data, count: data.length })
  })

  router.get('/:id/info', access, (req, res) => {
    const product = catalogue.get(req.params['id'])
    if (!product) {
      sendError(res, 404, 'not_found', 'Produkt nicht gefunden.')
      return
    }
    res.json({ success: true, data: infoFor([product])[0] })
  })

  return router
}
