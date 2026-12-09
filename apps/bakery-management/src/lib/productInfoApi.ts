import { apiClient } from '@bakery/shared/data-access'
import { CATEGORY_LABELS } from './products'

export interface ProductInfo {
  id: string
  name: string
  category: string
  priceText: string | null
  available: boolean
  shortDescription: string
  rawDescription: string
  allergens: string[] | null
  allergensSource: string | null
  vegan: boolean | null
  ingredients: string[] | null
  recipeModifiedAt: string | null
}

export async function fetchProductInfo(): Promise<ProductInfo[]> {
  const response = await apiClient.get<ProductInfo[]>('/api/products/info')
  if (!Array.isArray(response.data)) {
    throw new Error('Die Produktinfo konnte nicht geladen werden.')
  }
  return response.data
}

export const PRODUCT_INFO_PATH = '/admin/products/info'

export function categoryLabel(key: string): string {
  return Object.prototype.hasOwnProperty.call(CATEGORY_LABELS, key)
    ? CATEGORY_LABELS[key]
    : key || 'Ohne Kategorie'
}
