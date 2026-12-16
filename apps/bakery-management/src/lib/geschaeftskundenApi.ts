/**
 * Getippter Client für das Partnerportal in der Verwaltung (`/api/geschaeftskunden`,
 * TASK-106). Antwort `{ success, data }`; Fehler tragen die deutsche `message`.
 * Gerechnet wird hier nichts - Summen kommen fertig von der API.
 */
import { apiClient } from '@bakery/shared/data-access'

const BASE = '/api/geschaeftskunden'

export type KundeArt = 'backschrank' | 'verein' | 'gastro' | 'sonstige'

export const KUNDE_ART_LABELS: Record<KundeArt, string> = {
  backschrank: 'Backschrank',
  verein: 'Verein',
  gastro: 'Gastronomie',
  sonstige: 'Sonstiges',
}

export interface Geschaeftskunde {
  id: number
  name: string
  art: KundeArt
  artLabel: string
  partnerId: number | null
  contactName: string | null
  email: string | null
  phone: string | null
  street: string
  zip: string
  city: string
  notes: string | null
  active: boolean
}

export interface KundeListItem extends Geschaeftskunde {
  openRequests: number
  zugaenge: number
}

export interface Zugang {
  id: number
  login: string
  displayName: string
  status: 'eingeladen' | 'aktiv' | 'gesperrt'
  inviteExpiresAt: string | null
  lastLoginAt: string | null
}

export interface KundeDetail extends Geschaeftskunde {
  zugaenge: Zugang[]
  invoices: Array<{
    id: number
    number: string | null
    status: string
    invoiceDate: string | null
  }>
  preorders: Array<{ id: number; code: string; pickupDate: string }>
}

export interface Einladung {
  zugang: Zugang
  /** Nur in dieser Antwort - die Datenbank kennt nur den SHA-256. */
  token: string
  inviteUrl: string | null
  expiresAt: string
}

export interface EingangPosition {
  productId: string
  name: string
  unitPrice: number
  quantity: number
}

export interface PortalAnfrage {
  id: number
  reference: string | null
  geschaeftskundeId: number
  geschaeftskunde: string | null
  status: 'neu' | 'uebernommen' | 'verworfen'
  pickupDate: string
  pickupTime: string | null
  note: string | null
  items: EingangPosition[]
  total: number
  preorderId: number | null
  rejectReason: string | null
  createdAt: string | null
}

export type KundeInput = Partial<
  Pick<
    Geschaeftskunde,
    | 'name'
    | 'art'
    | 'partnerId'
    | 'contactName'
    | 'email'
    | 'phone'
    | 'street'
    | 'zip'
    | 'city'
    | 'notes'
    | 'active'
  >
>

function unwrap<T>(response: { data?: T } | undefined): T {
  return response?.data as T
}

export async function listKunden(): Promise<KundeListItem[]> {
  return unwrap(await apiClient.get<KundeListItem[]>(BASE)) ?? []
}

export async function getKunde(id: number): Promise<KundeDetail> {
  return unwrap(await apiClient.get<KundeDetail>(`${BASE}/${id}`))
}

export async function createKunde(body: KundeInput): Promise<Geschaeftskunde> {
  return unwrap(await apiClient.post<Geschaeftskunde>(BASE, body))
}

export async function updateKunde(
  id: number,
  body: KundeInput
): Promise<Geschaeftskunde> {
  return unwrap(await apiClient.put<Geschaeftskunde>(`${BASE}/${id}`, body))
}

export async function inviteZugang(
  kundeId: number,
  body: { login: string; displayName?: string }
): Promise<Einladung> {
  return unwrap(
    await apiClient.post<Einladung>(`${BASE}/${kundeId}/einladung`, body)
  )
}

export async function setZugangGesperrt(
  zugangId: number,
  gesperrt: boolean
): Promise<Zugang> {
  return unwrap(
    await apiClient.post<Zugang>(
      `${BASE}/zugaenge/${zugangId}/${gesperrt ? 'sperren' : 'entsperren'}`,
      {}
    )
  )
}

export async function removeZugang(zugangId: number): Promise<void> {
  await apiClient.delete(`${BASE}/zugaenge/${zugangId}`)
}

export async function assignInvoice(
  kundeId: number,
  invoiceId: number,
  confirm = false
): Promise<void> {
  await apiClient.put(
    `${BASE}/${kundeId}/rechnungen/${invoiceId}`,
    confirm ? { confirm: true } : {}
  )
}

export async function unassignInvoice(
  kundeId: number,
  invoiceId: number
): Promise<void> {
  await apiClient.delete(`${BASE}/${kundeId}/rechnungen/${invoiceId}`)
}

export async function listAnfragen(
  status: 'neu' | 'uebernommen' | 'verworfen' = 'neu'
): Promise<PortalAnfrage[]> {
  return (
    unwrap(
      await apiClient.get<PortalAnfrage[]>(`${BASE}/eingang?status=${status}`)
    ) ?? []
  )
}

export async function uebernehmen(
  id: number,
  body: { pickupDate?: string; pickupTime?: string | null } = {}
): Promise<PortalAnfrage & { preorderCode?: string }> {
  return unwrap(
    await apiClient.post<PortalAnfrage & { preorderCode?: string }>(
      `${BASE}/eingang/${id}/uebernehmen`,
      body
    )
  )
}

export async function verwerfen(
  id: number,
  reason: string
): Promise<PortalAnfrage> {
  return unwrap(
    await apiClient.post<PortalAnfrage>(`${BASE}/eingang/${id}/verwerfen`, {
      reason,
    })
  )
}

export function kundenErrorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message.trim() : ''
  if (!message) return fallback
  if (
    /^(Failed to fetch|NetworkError|Load failed|Network request failed|Request timeout)/i.test(
      message
    )
  ) {
    return 'Der Server ist nicht erreichbar. Bitte Verbindung prüfen und erneut versuchen.'
  }
  return message
}
