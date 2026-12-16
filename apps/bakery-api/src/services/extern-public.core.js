/**
 * Was der öffentliche Teil des externen Zugangs (TASK-104) herausgibt:
 * Sortiment und Öffnungszeiten ohne Anmeldung. Abhängigkeitsfreies CommonJS.
 *
 * Eine **Positivliste**: nur die hier genannten Felder verlassen die API. Ein
 * neues Feld im Produkt (z. B. ein internes Backfeld) ist damit nie
 * automatisch öffentlich.
 */

'use strict'

/** Ein Produkt, wie die Landingpage es auch zeigt - ohne interne Felder. */
function toPublicProduct(product) {
  if (!product || typeof product !== 'object') return null
  return {
    id: String(product.id),
    name: String(product.name),
    category: typeof product.category === 'string' ? product.category : '',
    price: typeof product.price === 'number' ? product.price : null,
    short_description: product.short_description || '',
    description: product.description || '',
    allergens: Array.isArray(product.allergens) ? product.allergens : null,
    vegan: typeof product.vegan === 'boolean' ? product.vegan : null,
    seasonal: Boolean(product.seasonal),
    image: product.image || null,
  }
}

/** Alle bestellbaren Produkte (`available !== false`) in öffentlicher Form. */
function publicAssortment(products) {
  return (Array.isArray(products) ? products : [])
    .filter((p) => p && p.available !== false)
    .map(toPublicProduct)
    .filter(Boolean)
}

/**
 * Öffnungszeiten je ISO-Wochentag (`"1"` Montag … `"7"` Sonntag) als
 * `{ opens, closes }` oder `null` (Ruhetag). Nur dieses Format, nie ein
 * Rohwert aus der Einstellung.
 */
function publicOpeningHours(hours) {
  const out = {}
  for (let weekday = 1; weekday <= 7; weekday += 1) {
    const day = hours ? hours[weekday] : null
    out[String(weekday)] =
      day && typeof day.opens === 'string' && typeof day.closes === 'string'
        ? { opens: day.opens, closes: day.closes }
        : null
  }
  return out
}

module.exports = { toPublicProduct, publicAssortment, publicOpeningHours }
