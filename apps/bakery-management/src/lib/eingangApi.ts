/**
 * Getippter Client für den WhatsApp-Eingang (`/api/eingang`, TASK-093).
 * Antwort wie überall `{ success, data }`; Fehler tragen die deutsche
 * `message` (`ApiError`).
 */
import { apiClient } from '@bakery/shared/data-access'
import type { ReadOrder } from './orderMessage'

export type InboxStatus = 'neu' | 'uebernommen' | 'verworfen'

export interface InboxEntry {
  id: number
  source: string
  reference: string
  phone: string | null
  pushName: string | null
  rawText: string
  status: InboxStatus
  preorderId: number | null
  receivedAt: string
  createdAt: string
  handledAt: string | null
  anonymizedAt: string | null
  /** `null` nach der Anonymisierung. */
  order: ReadOrder | null
  /** Etwas ist nicht zugeordnet oder nicht lesbar. */
  attention: boolean
  /** TASK-095: `true` bei einem KI-Vorschlag (`source = whatsapp-ki`). */
  ki?: boolean
  /** TASK-095: frühere Nachrichten, die das Modell sah (nur KI-Vorschläge). */
  kontext?: InboxKontext[] | null
  /** TASK-095: `kein_bestellwunsch`, wenn so verworfen. */
  handledReason?: string | null
  /** TASK-094; fehlt bei einem älteren Server. */
  whatsapp?: InboxWhatsapp
  /** Nur im Einzelabruf (`getInboxEntry`). */
  verlauf?: InboxVerlaufItem[]
  /** TASK-105: Bestellung aus der Kunden-App (`source = app`), sonst `null`/fehlt. */
  app?: { rueckfrage: string | null } | null
}

export interface InboxKontext {
  text: string
  receivedAt: string
}

/** Warum nicht gesendet werden kann (siehe `blockReasonText`). */
export type SendBlockReason =
  | 'app'
  | 'aus'
  | 'kein_chat'
  | 'chat_inaktiv'
  | 'anonymisiert'
  | 'verworfen'

export interface InboxWhatsapp {
  enabled: boolean
  hasChat: boolean
  canSend: boolean
  reason: SendBlockReason | null
  reaction: string | null
  questionOpen: boolean
  replyUnseen: boolean
  lastIncomingAt: string | null
  pending: number
  failed: number
}

export type OutboxStatus =
  | 'wartet'
  | 'in_arbeit'
  | 'gesendet'
  | 'fehler'
  | 'ersetzt'

export interface InboxVerlaufItem {
  key: string
  richtung: 'ein' | 'aus'
  art: 'bestellung' | 'nachricht' | 'reaktion' | 'text'
  kind: 'bestaetigung' | 'rueckfrage' | null
  emoji: string | null
  text: string
  status: OutboxStatus | null
  /** Nur ein Fehlercode. */
  fehler: string | null
  at: string
}

export type OpeningHours = Record<
  string,
  { opens: string; closes: string } | null
>

export interface InboxSettings {
  antwortenAktiv: boolean
  oeffnungszeiten: OpeningHours | null
  standard: OpeningHours
}

const BASE = '/api/eingang'

export async function listInbox(
  status: InboxStatus = 'neu'
): Promise<InboxEntry[]> {
  const res = await apiClient.get<InboxEntry[]>(`${BASE}?status=${status}`)
  return res?.data ?? []
}

export async function getInboxEntry(id: number | string): Promise<InboxEntry> {
  const res = await apiClient.get<InboxEntry>(
    `${BASE}/${encodeURIComponent(String(id))}`
  )
  return res?.data as InboxEntry
}

/**
 * Verwerfen; `kein_bestellwunsch` (TASK-095) bei einem KI-Vorschlag, der gar
 * keine Bestellung war - das zählt in der Auswertung als Fehlalarm.
 */
export async function discardInboxEntry(
  id: number,
  reason?: 'kein_bestellwunsch'
): Promise<InboxEntry> {
  const res = await apiClient.post<InboxEntry>(
    `${BASE}/${id}/verwerfen`,
    reason ? { grund: reason } : {}
  )
  return res?.data as InboxEntry
}

/** Zähler der KI-Vorschläge der letzten Tage (nur der Inhaber), ohne Inhalte. */
export interface KiStats {
  aktiv: boolean
  tage: number
  seit: string
  vorgeschlagen: number
  uebernommen: number
  verworfen: number
  keinBestellwunsch: number
  offen: number
  modellfehler: number
  zuLang: number
  keineBestellung: number
}

export async function getKiStats(): Promise<KiStats> {
  const res = await apiClient.get<KiStats>(`${BASE}/ki-statistik`)
  return res?.data as KiStats
}

/** Anzahl offener Einträge (Kachel „Heute“). */
export async function countOpenInbox(): Promise<number> {
  return (await listInbox('neu')).length
}

/** Antworten der Kundschaft zu schon übernommenen Einträgen, ungesehen. */
export async function listInboxReplies(): Promise<InboxEntry[]> {
  const res = await apiClient.get<InboxEntry[]>(`${BASE}/antworten`)
  return res?.data ?? []
}

/** Kachel „Heute“: offene Einträge und ungesehene Antworten. */
export async function countInboxAttention(): Promise<{
  open: number
  replies: number
  /** Offene Bestellungen aus der Kunden-App (TASK-105). */
  appOpen: number
}> {
  const [open, done] = await Promise.all([
    listInbox('neu'),
    listInboxReplies().catch(() => [] as InboxEntry[]),
  ])
  return {
    open: open.length,
    replies: open.filter((e) => e.whatsapp?.replyUnseen).length + done.length,
    appOpen: open.filter((e) => e.source === 'app').length,
  }
}

/**
 * Ab so vielen offenen App-Bestellungen nimmt die API keine neuen an
 * (`APP_ORDER_MAX_OPEN_TOTAL` in `kundenkarte.core.js`).
 */
export const APP_EINGANG_VOLL: number =
  // eslint-disable-next-line @typescript-eslint/no-var-requires, @nx/enforce-module-boundaries
  require('../../../bakery-api/src/services/kundenkarte.core').APP_ORDER_MAX_OPEN_TOTAL

/** Bestätigung oder Rückfrage an den Kunden (`POST /:id/senden`). */
export async function sendInboxText(
  id: number,
  kind: 'bestaetigung' | 'rueckfrage',
  text: string
): Promise<InboxEntry> {
  const res = await apiClient.post<InboxEntry>(`${BASE}/${id}/senden`, {
    kind,
    text,
  })
  return res?.data as InboxEntry
}

/**
 * TASK-105: Rückfrage an eine Bestellung aus der Kunden-App - die App zeigt
 * sie mit einem Anruf-Knopf. Leerer Text nimmt sie zurück.
 */
export async function setAppRueckfrage(
  id: number,
  text: string
): Promise<InboxEntry> {
  const res = await apiClient.post<InboxEntry>(`${BASE}/${id}/app-rueckfrage`, {
    text,
  })
  return res?.data as InboxEntry
}

/** „Antwort da“ löschen. */
export async function markInboxSeen(id: number): Promise<InboxEntry> {
  const res = await apiClient.post<InboxEntry>(`${BASE}/${id}/gesehen`, {})
  return res?.data as InboxEntry
}

export async function getInboxSettings(): Promise<InboxSettings> {
  const res = await apiClient.get<InboxSettings>(`${BASE}/einstellungen`)
  return res?.data as InboxSettings
}

/** Nur der Inhaber; `null` löscht die Einstellung (dann immer 👀). */
export async function saveInboxOpeningHours(
  hours: OpeningHours | null
): Promise<InboxSettings> {
  const res = await apiClient.put<InboxSettings>(`${BASE}/einstellungen`, {
    oeffnungszeiten: hours,
  })
  return res?.data as InboxSettings
}

/** „vor 5 Min.“, „vor 2 Std.“, „vor 3 Tagen“ - `now` für Tests. */
export function formatAgo(iso: string, now: number = Date.now()): string {
  const time = Date.parse(iso)
  if (!Number.isFinite(time)) return ''
  const minutes = Math.max(0, Math.floor((now - time) / 60000))
  if (minutes < 1) return 'gerade eben'
  if (minutes < 60) return `vor ${minutes} Min.`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `vor ${hours} Std.`
  const days = Math.floor(hours / 24)
  return days === 1 ? 'vor 1 Tag' : `vor ${days} Tagen`
}
