/**
 * Warenkorb-Nachricht lesen und mit dem Sortiment abgleichen - derselbe Kern
 * wie in der API (`order-message.core.js`, TASK-093): eine Regel, ein Ort.
 */

export type MatchStatus = 'matched' | 'variant_open' | 'unmatched'

export interface OrderItemMatch {
  status: MatchStatus
  productId?: string
  productName?: string
  variant?: string
  reason?: string
}

export interface ParsedOrderItem {
  name: string
  quantity: number
  note: string | null
  text: string
  /** TASK-095: bei KI-Vorschlägen die vom Modell gewählte Katalog-ID. */
  productId?: string
}

export interface MatchedOrderItem extends ParsedOrderItem {
  match: OrderItemMatch
}

/** Eine gelesene Bestellung; `items` mit Abgleich. */
export interface ReadOrder {
  reference?: string
  items: MatchedOrderItem[]
  pickupDate: string | null
  pickupTime: string | null
  place: string | null
  name: string | null
  note: string | null
  estimate: number | null
  unparsed: string[]
  problems: string[]
  /** TASK-095: Stichworte des Modells („unsicher“); nur bei KI-Vorschlägen. */
  hints?: string[]
}

type ParseResult =
  | { ok: true; order: Omit<ReadOrder, 'items'> & { items: ParsedOrderItem[] } }
  | { ok: false; reason: string }

interface Core {
  parseOrderMessage: (text: string) => ParseResult
  matchOrderItems: (
    items: ParsedOrderItem[],
    products: Array<{ id: string; name: string }>,
    variants: Record<string, string[]>
  ) => MatchedOrderItem[]
}

// Wie `lohnAbrechnungApi.ts`: nur der abhängigkeitsfreie CommonJS-Kern.
// eslint-disable-next-line @typescript-eslint/no-var-requires, @nx/enforce-module-boundaries
const core: Core = require('../../../bakery-api/src/services/order-message.core')

/**
 * Liest eingefügten Text (Warenkorb-Nachricht) und gleicht ihn mit dem
 * Sortiment ab. `null`, wenn es keine Warenkorb-Nachricht ist.
 */
export function readOrderMessage(
  text: string,
  products: Array<{ productId: string; name: string }>,
  variants: Record<string, string[]>
): ReadOrder | null {
  const result = core.parseOrderMessage(text)
  if (!result.ok) return null
  return {
    ...result.order,
    items: core.matchOrderItems(
      result.order.items,
      products.map((p) => ({ id: p.productId, name: p.name })),
      variants
    ),
  }
}
