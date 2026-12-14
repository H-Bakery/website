/**
 * Round-Trip (TASK-093): der Leser der API (`order-message.core.js`) muss
 * jede Nachricht verstehen, die `buildOrderMessage()` baut. Synthetische Daten.
 */
import { buildOrderMessage, newOrderReference } from './order-message'
import { ORDER_CONFIG } from './order-config'

interface ParsedOrder {
  reference: string
  items: Array<{ name: string; quantity: number; note: string | null }>
  pickupDate: string | null
  pickupTime: string | null
  place: string | null
  name: string | null
  note: string | null
  estimate: number | null
  unparsed: string[]
  problems: string[]
}
interface Core {
  parseOrderMessage: (
    text: string
  ) => { ok: true; order: ParsedOrder } | { ok: false; reason: string }
}
// Wie in cart-estimate.ts: nur der abhängigkeitsfreie CommonJS-Kern.
// nx-ignore-next-line
const core: Core = require('../../../../bakery-api/src/services/order-message.core') // eslint-disable-line @typescript-eslint/no-var-requires, @nx/enforce-module-boundaries

const base = {
  items: [
    { name: 'Beispielbrot 1 kg', quantity: 2 },
    { name: 'Beispielweck', quantity: 3 },
    {
      name: 'Beispieltorte (ganz)',
      quantity: 1,
      note: 'Aufschrift „Alles Gute“',
    },
  ],
  day: '2026-11-28',
  time: '09:30',
  place: 'Laden',
  name: 'Erika Beispielfrau',
  note: 'bitte geschnitten',
  estimate: 24.8 as number | null,
  reference: 'W-7K3F',
}

function roundTrip(order: typeof base) {
  const result = core.parseOrderMessage(buildOrderMessage(order))
  if (!result.ok) throw new Error(`nicht gelesen: ${result.reason}`)
  return result.order
}

it('liest die Nachricht des Warenkorbs vollständig zurück', () => {
  expect(roundTrip(base)).toEqual({
    reference: 'W-7K3F',
    items: [
      expect.objectContaining({ name: 'Beispielbrot 1 kg', quantity: 2 }),
      expect.objectContaining({ name: 'Beispielweck', quantity: 3 }),
      expect.objectContaining({
        name: 'Beispieltorte (ganz)',
        quantity: 1,
        note: 'Aufschrift „Alles Gute“',
      }),
    ],
    pickupDate: '2026-11-28',
    pickupTime: '09:30',
    place: 'Laden',
    name: 'Erika Beispielfrau',
    note: 'bitte geschnitten',
    estimate: 24.8,
    unparsed: [],
    problems: [],
  })
})

it('liest die Nachricht ohne Anmerkung und mit „Summe offen“', () => {
  const order = roundTrip({ ...base, note: '', estimate: null })
  expect(order.note).toBeNull()
  expect(order.estimate).toBeNull()
  expect(order.problems).toEqual([])
})

it('liest Sonderzeichen, Tausenderbeträge und mehrzeilige Notizen', () => {
  const order = roundTrip({
    ...base,
    name: 'Änne Müller-Beispiel',
    note: '50 %\nÖl & Süßes? 🍞',
    estimate: 1234.5,
    items: [{ name: 'Beispiel-Brot', quantity: 12, note: 'ohne – Kruste' }],
  })
  expect(order.name).toBe('Änne Müller-Beispiel')
  expect(order.note).toBe('50 % Öl & Süßes? 🍞')
  expect(order.estimate).toBe(1234.5)
  expect(order.items[0]).toMatchObject({
    name: 'Beispiel-Brot',
    quantity: 12,
    note: 'ohne – Kruste',
  })
})

it('liest jede erzeugte Bestellnummer und jeden Abholtag der Woche', () => {
  for (let i = 0; i < 25; i += 1) {
    const reference = newOrderReference()
    const day = `2026-11-${String(23 + (i % 7)).padStart(2, '0')}`
    const order = roundTrip({ ...base, reference, day })
    expect(order.reference).toBe(reference)
    expect(order.pickupDate).toBe(day)
  }
})

it('liest die Nachricht auch ohne Summenzeile (showEstimate aus)', () => {
  const original = ORDER_CONFIG.showEstimate
  ORDER_CONFIG.showEstimate = false
  try {
    const order = roundTrip(base)
    expect(order.estimate).toBeNull()
    expect(order.problems).toEqual([])
  } finally {
    ORDER_CONFIG.showEstimate = original
  }
})
