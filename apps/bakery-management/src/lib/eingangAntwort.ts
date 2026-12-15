/**
 * Texte und Erklärungen für die WhatsApp-Antworten an die Kundschaft
 * (TASK-094). Rein, ohne I/O. Anrede „Sie“; der Name des Ladens kommt aus der
 * Konfiguration (`SELLER`), nicht aus diesem Code.
 */
import type {
  InboxVerlaufItem,
  OpeningHours,
  SendBlockReason,
} from './eingangApi'
import {
  formatDateWithWeekday,
  itemName,
  type Preorder,
} from './preordersTypes'

/** Vorlagen für „Rückfrage stellen“. */
export const QUICK_QUESTIONS: readonly string[] = [
  'Für welchen Tag dürfen wir die Bestellung vormerken?',
  'Welche Sorte möchten Sie?',
  'Zu welcher Uhrzeit möchten Sie abholen?',
  'Auf welchen Namen darf die Bestellung laufen?',
]

export interface ConfirmationInput {
  /** Name des Ladens aus der Konfiguration. */
  shopName: string
  /** Bestell-Nr. der Warenkorb-Nachricht (`W-XXXX`). */
  reference: string
  pickupDate: string
  pickupTime: string | null
  items: Pick<
    Preorder['items'][number],
    'name' | 'variant' | 'quantity' | 'productId'
  >[]
}

/** Der vorbereitete Text „Bestellung bestätigt …“ (bearbeitbar). */
export function buildConfirmationText(input: ConfirmationInput): string {
  const lines = input.items.map(
    (item) => `• ${item.quantity}× ${itemName(item)}`
  )
  const when = `${formatDateWithWeekday(input.pickupDate)}${
    input.pickupTime ? `, ${input.pickupTime} Uhr` : ''
  }`
  return [
    'Guten Tag,',
    `vielen Dank für Ihre Bestellung! Bestellung ${input.reference} ist bestätigt:`,
    '',
    ...lines,
    '',
    `Abholung: ${when}`,
    '',
    `Wir freuen uns auf Sie!`,
    input.shopName,
  ].join('\n')
}

/** Warum die Knöpfe „Senden“ / „Rückfrage stellen“ fehlen. */
export function blockReasonText(reason: SendBlockReason): string {
  switch (reason) {
    case 'aus':
      return 'Das Senden von WhatsApp-Antworten ist auf der Box ausgeschaltet. Bitte wie bisher im Ladenhandy antworten.'
    case 'kein_chat':
      return 'Diese Bestellung kam vor der Antwort-Funktion an, deshalb kennt die App den Chat nicht. Bitte wie bisher im Ladenhandy antworten.'
    case 'chat_inaktiv':
      return 'Die Kundschaft hat seit mehr als 7 Tagen nicht geschrieben - dorthin sendet die App nichts. Bitte anrufen oder im Ladenhandy schreiben.'
    case 'anonymisiert':
      return 'Der Eintrag ist schon anonymisiert, der Chat ist nicht mehr bekannt.'
    case 'verworfen':
      return 'Der Eintrag ist verworfen.'
  }
}

const ERROR_CODES: Record<string, string> = {
  chat_unbekannt: 'Chat dem Empfänger noch unbekannt',
  chat_inaktiv: 'Kundschaft hat seit mehr als 7 Tagen nicht geschrieben',
  chat_fehlt: 'Chat nicht mehr bekannt',
  anonymisiert: 'Eintrag wurde anonymisiert',
  lease_abgelaufen: 'Empfänger hat nicht geantwortet',
  text_unzulaessig: 'Text nicht zulässig',
  schluessel_fehlt: 'Nachrichtenschlüssel fehlt',
}

/** Zustand eines gesendeten Auftrags im Verlauf (deutsch). */
export function outboxStatusText(item: InboxVerlaufItem): string {
  switch (item.status) {
    case 'wartet':
    case 'in_arbeit':
      return 'wartet auf den Versand'
    case 'gesendet':
      return 'gesendet'
    case 'fehler':
      return item.fehler && ERROR_CODES[item.fehler]
        ? `Nicht gesendet: ${ERROR_CODES[item.fehler]}`
        : 'Fehler beim Senden'
    default:
      return ''
  }
}

const WEEKDAYS = [
  'Montag',
  'Dienstag',
  'Mittwoch',
  'Donnerstag',
  'Freitag',
  'Samstag',
  'Sonntag',
]

export function weekdayName(weekday: number): string {
  return WEEKDAYS[weekday - 1] ?? String(weekday)
}

export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

/** Prüft die Eingabe der Öffnungszeiten; Meldung (deutsch) oder `null`. */
export function openingHoursError(hours: OpeningHours): string | null {
  for (let weekday = 1; weekday <= 7; weekday += 1) {
    const day = hours[String(weekday)]
    if (!day) continue
    if (!TIME.test(day.opens) || !TIME.test(day.closes)) {
      return `${weekdayName(weekday)}: Zeiten bitte als HH:MM angeben.`
    }
    if (day.opens >= day.closes) {
      return `${weekdayName(
        weekday
      )}: Die Öffnung muss vor dem Schließen liegen.`
    }
  }
  return null
}
