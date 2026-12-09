import { Router } from 'express'
import { asyncHandler, requireRole } from '../auth/middleware'
import { catalogueFor, type HqProduct } from '../services/hq-catalogue'
import type { RecipesService } from '../services/recipes.service'
import { sendError } from '../utils/http-error'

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

  async function infoFor(products: readonly Readonly<HqProduct>[]) {
    const files = new Map(
      catalogue.files().map((file) => [file.product?.id, file.content])
    )
    const recipesForInfo = await recipes.publishedForProductInfo(
      products.flatMap(({ allergen_recipe }) =>
        typeof allergen_recipe === 'string' && allergen_recipe.trim()
          ? [allergen_recipe]
          : []
      )
    )
    return products.map((product) => {
      const ingredients = recipesForInfo.get(product.allergen_recipe ?? '')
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

  router.get(
    '/info',
    access,
    asyncHandler(async (_req, res) => {
      const data = await infoFor(catalogue.list())
      res.json({ success: true, data, count: data.length })
    })
  )

  router.get(
    '/:id/info',
    access,
    asyncHandler(async (req, res) => {
      const product = catalogue.get(req.params['id'])
      if (!product) {
        sendError(res, 404, 'not_found', 'Produkt nicht gefunden.')
        return
      }
      const [data] = await infoFor([product])
      res.json({ success: true, data })
    })
  )

  return router
}
