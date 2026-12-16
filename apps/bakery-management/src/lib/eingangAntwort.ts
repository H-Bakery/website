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

/** „Mittwoch, 16.12.“ (Jahr entfällt, der Wochentag steht voll da). */
function fullWeekdayDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!match) return formatDateWithWeekday(date)
  const js = new Date(`${date}T12:00:00Z`).getUTCDay()
  return `${weekdayName(js === 0 ? 7 : js)}, ${match[3]}.${match[2]}.`
}

/** Der vorbereitete Text „Bestellung bestätigt …“ (bearbeitbar). */
export function buildConfirmationText(input: ConfirmationInput): string {
  const lines = input.items.map(
    (item) => `• ${item.quantity}× ${itemName(item)}`
  )
  const when = `${fullWeekdayDate(input.pickupDate)}${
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
    case 'app':
      return 'Diese Bestellung kam aus der Kunden-App. Rückfragen erscheinen dort; die Kundschaft sieht auch, sobald die Bestellung übernommen ist.'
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
  chat_inaktiv: 'Kunde hat seit über 7 Tagen nicht geschrieben',
  chat_fehlt: 'Chat nicht mehr bekannt',
  anonymisiert: 'Eintrag wurde anonymisiert',
  lease_abgelaufen: 'Empfänger hat nicht geantwortet',
  text_unzulaessig: 'Text nicht zulässig',
  text_fehlt: 'Text fehlt',
  schluessel_fehlt: 'Nachrichtenschlüssel fehlt',
  link: 'Enthält einen Link oder eine Web-Adresse',
  emoji_unzulaessig: 'Reaktion nicht erlaubt',
  text_zu_lang: 'Text zu lang',
  zeitueberschreitung: 'Unklar, ob gesendet – bitte am Ladenhandy prüfen',
  unsicher: 'Unklar, ob gesendet – bitte am Ladenhandy prüfen',
  send_fehler: 'Senden fehlgeschlagen',
  kein_einzelchat: 'Chat ungültig',
  ungueltig: 'Chat ungültig',
  outbox_state_defekt: 'Empfänger-Störung (Ausgang gesperrt)',
}

/** Deutsche Erklärung zu einem Fehlercode des Empfängers (oder `null`). */
export function errorCodeText(code: string | null | undefined): string | null {
  if (!code) return null
  if (code.startsWith('limit_')) {
    return 'Sendebremse erreicht – wird später erneut versucht'
  }
  return ERROR_CODES[code] ?? 'Senden fehlgeschlagen'
}

/** Zustand eines gesendeten Auftrags im Verlauf (deutsch). */
export function outboxStatusText(item: InboxVerlaufItem): string {
  switch (item.status) {
    case 'wartet':
    case 'in_arbeit':
      return item.fehler?.startsWith('limit_')
        ? (errorCodeText(item.fehler) as string)
        : 'wartet auf den Versand'
    case 'gesendet':
      return 'gesendet'
    case 'fehler': {
      const text = errorCodeText(item.fehler)
      if (!text || text === 'Senden fehlgeschlagen') {
        return 'Senden fehlgeschlagen'
      }
      return `Nicht gesendet: ${text}`
    }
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
