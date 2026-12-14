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

export async function discardInboxEntry(id: number): Promise<InboxEntry> {
  const res = await apiClient.post<InboxEntry>(`${BASE}/${id}/verwerfen`, {})
  return res?.data as InboxEntry
}

/** Anzahl offener Einträge (Kachel „Heute“). */
export async function countOpenInbox(): Promise<number> {
  return (await listInbox('neu')).length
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
