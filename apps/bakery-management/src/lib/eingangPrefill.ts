/**
 * Aus einer gelesenen WhatsApp-Bestellung die Vorbelegung der Erfassungsmaske
 * machen (TASK-093). Rein, ohne I/O. **Nichts wird geraten**: nur eindeutig
 * zugeordnete Positionen mit Sorte kommen in die Maske; alles andere steht als
 * Hinweis darüber, mit dem Originaltext. Gespeichert wird erst, wenn ein Mensch
 * „Speichern“ drückt.
 */
import type { ReadOrder } from './orderMessage'
import {
  MAX_ITEMS,
  MAX_QTY_PER_ITEM,
  isBusinessDate,
  type CatalogueProduct,
  type PickupPoint,
} from './preordersTypes'

/** Längste Anmerkung, die die API annimmt (`delivery-preorders.core.js`). */
export const NOTE_MAX = 500

export interface PrefillSource {
  /** Eintrag im WhatsApp-Eingang; fehlt beim Einfügen von Hand. */
  inboxId?: number
  order: ReadOrder
  reference: string
  phone: string | null
  /** Der Originaltext der Nachricht, für die Hinweise. */
  rawText: string
  /** Ein Hinweis zur Herkunft (z. B. „liegt auch im Eingang“), steht vorn. */
  notice?: string
  /** TASK-095: ein Vorschlag der KI aus einer Freitext-Nachricht. */
  ki?: boolean
  /** TASK-105: Bestellung aus der Kunden-App (Kanal „Online-Shop“ statt WhatsApp). */
  app?: boolean
  /** TASK-095: frühere Nachrichten des Chats, die das Modell sah. */
  kontext?: Array<{ text: string; receivedAt: string }>
}

export interface PrefillLine {
  key: string
  productId: string
  name: string
  variant: string
  unit: string
  unitPrice: number
  quantity: number
}

export interface Prefill {
  customerName: string
  customerPhone: string
  pickupPointId: string
  pickupDate: string
  pickupTime: string
  note: string
  lines: PrefillLine[]
  /** Was von Hand nachzutragen ist (deutsche Sätze). */
  hints: string[]
}

const norm = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ')

function describe(item: ReadOrder['items'][number]): string {
  return `${item.quantity}× ${item.text || item.name}`
}

const PROBLEMS: Record<string, string> = {
  header:
    'Die Kopfzeile „Hallo, ich möchte vorbestellen“ fehlt - bitte prüfen, ob das eine Bestellung der Website ist.',
  no_items: 'Es wurden keine Positionen gelesen.',
  pickup_date: 'Der Abholtag war nicht lesbar - bitte wählen.',
  pickup_time: 'Die Uhrzeit fehlt oder war nicht lesbar.',
  name: 'Der Name fehlt in der Nachricht.',
  estimate: 'Die Summe war nicht lesbar (sie wird ohnehin neu berechnet).',
  quantity: 'Eine Menge war ungültig.',
  // TASK-095 (KI-Vorschläge)
  date_check:
    'Der Abholtag liegt eine Woche oder mehr in der Zukunft - bitte das Datum prüfen.',
  date_past:
    'Das genannte Datum liegt in der Vergangenheit - bitte den Abholtag wählen.',
  rest_day:
    'Der genannte Abholtag ist ein Ruhetag oder geschlossen - bitte mit dem Kunden klären.',
  time_unconfirmed:
    'Die Uhrzeit stand nicht wörtlich in der Nachricht - bitte beim Kunden erfragen.',
  change_or_cancel:
    'Der Kunde möchte eine bestehende Bestellung ändern oder absagen - bitte sie suchen und von Hand ändern.',
  unknown_product:
    'Das Modell nannte ein Produkt, das es nicht gibt - bitte Position von Hand wählen.',
  too_many_items: 'Es waren zu viele Positionen - nicht alle wurden gelesen.',
}

export function buildPrefill(
  source: PrefillSource,
  catalogue: CatalogueProduct[],
  points: PickupPoint[]
): Prefill {
  const { order } = source
  const hints: string[] = source.notice ? [source.notice] : []
  const byId = new Map(catalogue.map((p) => [p.productId, p]))
  const lines: PrefillLine[] = []
  const notes: string[] = []

  for (const item of order.items) {
    const { match } = item
    const product =
      match.status === 'matched' && match.productId
        ? byId.get(match.productId)
        : undefined
    if (!product) {
      hints.push(
        match.status === 'variant_open'
          ? `${describe(
              item
            )}: bitte die Sorte wählen und die Position hinzufügen.`
          : match.status === 'matched'
          ? `${describe(item)}: das Produkt ist nicht (mehr) bestellbar.`
          : `${describe(item)}: nicht zugeordnet - bitte von Hand hinzufügen.`
      )
      continue
    }
    const variant = match.variant ?? ''
    const key = `${product.productId}|${variant}`
    const existing = lines.find((l) => l.key === key)
    const total = (existing?.quantity ?? 0) + item.quantity
    if (total > MAX_QTY_PER_ITEM || item.quantity < 1) {
      hints.push(`${describe(item)}: Menge prüfen, nicht übernommen.`)
      continue
    }
    if (!existing && lines.length >= MAX_ITEMS) {
      hints.push(`${describe(item)}: zu viele Positionen, nicht übernommen.`)
      continue
    }
    if (existing) existing.quantity = total
    else {
      lines.push({
        key,
        productId: product.productId,
        name: product.name,
        variant,
        unit: product.unit,
        unitPrice: product.price,
        quantity: item.quantity,
      })
    }
    if (item.note && !variant) notes.push(`${product.name}: ${item.note}`)
  }

  for (const line of order.unparsed) {
    hints.push(`Zeile nicht gelesen: ${line}`)
  }
  for (const code of order.problems) {
    if (PROBLEMS[code] && code !== 'estimate') hints.push(PROBLEMS[code])
  }
  for (const hint of order.hints ?? []) hints.push(`KI-Hinweis: ${hint}`)

  // Abholort: „Laden“ oder eine Sammelstelle mit genau diesem Namen.
  let pickupPointId = ''
  const place = order.place?.trim() ?? ''
  if (place && norm(place) !== 'laden') {
    const point = points.find((p) => norm(p.name) === norm(place))
    if (point) pickupPointId = point.id
    else hints.push(`Abholort laut Nachricht: ${place} - bitte prüfen.`)
  }

  const parts = [
    `WhatsApp ${source.reference}`,
    order.note ?? '',
    ...notes,
  ].filter(Boolean)
  let note = parts.join(' · ')
  if (note.length > NOTE_MAX) {
    note = note.slice(0, NOTE_MAX - 1) + '…'
    hints.push('Die Anmerkung war zu lang und wurde gekürzt - Original unten.')
  }

  return {
    customerName: order.name ?? '',
    customerPhone: source.phone ?? '',
    pickupPointId,
    pickupDate: isBusinessDate(order.pickupDate) ? order.pickupDate! : '',
    pickupTime: pickupPointId ? '' : order.pickupTime ?? '',
    note,
    lines,
    hints,
  }
}
