import React from 'react'
import {
  ALLERGEN_SOURCE_NOTES,
  formatAllergens,
  NO_DECLARATION_NOTE,
} from '@bakery/shared/utils'
import type { ProductInfo } from '../../../../lib/productInfoApi'

export const productInfoDate = new Intl.DateTimeFormat('de-DE', {
  dateStyle: 'medium',
  timeZone: 'Europe/Berlin',
})

export function ProductInfoDetails({ product }: { product: ProductInfo }) {
  const allergens = formatAllergens(product.allergens ?? [])
  const source = product.allergensSource
  const allergenNote = !allergens
    ? NO_DECLARATION_NOTE
    : source === 'rezept' || source === 'geprueft'
    ? ALLERGEN_SOURCE_NOTES[source]
    : null
  return (
    <>
      {product.shortDescription && <p>{product.shortDescription}</p>}
      {product.rawDescription && (
        <p style={{ whiteSpace: 'pre-wrap' }}>{product.rawDescription}</p>
      )}
      <p>
        <strong>Zutaten:</strong>{' '}
        {product.ingredients
          ? product.ingredients.join(', ')
          : 'bitte in der Backstube nachfragen'}
        {product.ingredients && (
          <>
            {' '}
            (aus dem Rezept
            {product.recipeModifiedAt &&
              `, Stand ${productInfoDate.format(
                new Date(product.recipeModifiedAt)
              )}`}
            )
          </>
        )}
      </p>
      <p>
        <strong>Allergene:</strong> {allergens || 'bitte nachfragen'}
        {allergenNote && <small>{allergenNote}</small>}
      </p>
    </>
  )
}
