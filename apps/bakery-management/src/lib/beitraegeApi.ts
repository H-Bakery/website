/**
 * Getippter Client für die Beiträge (`/api/beitraege`, TASK-101). Antwort wie
 * überall `{ success, data }`; Fehler tragen die deutsche `message` (`ApiError`).
 */
import { apiClient } from '@bakery/shared/data-access'

export type BeitragArt =
  | 'morgengruss'
  | 'verkaufsstart'
  | 'angebot'
  | 'ausverkauf'
  | 'story'
  | 'sonstiges'
export type BeitragKanal = 'whatsapp' | 'instagram' | 'facebook'
export type BeitragStatus =
  | 'entwurf'
  | 'freigegeben'
  | 'geplant'
  | 'veroeffentlicht'
  | 'fehler'
  | 'verworfen'
export type BeitraegeAnsicht = 'heute' | 'geplant' | 'erledigt'

export const ART_LABELS: Record<BeitragArt, string> = {
  morgengruss: 'Morgengruß',
  verkaufsstart: 'Verkaufsstart',
  angebot: 'Angebot des Tages',
  ausverkauf: 'Ausverkauf',
  story: 'Story',
  sonstiges: 'Sonstiges',
}
export const ARTEN = Object.keys(ART_LABELS) as BeitragArt[]

export const KANAL_LABELS: Record<BeitragKanal, string> = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  facebook: 'Facebook',
}
export const KANAELE = Object.keys(KANAL_LABELS) as BeitragKanal[]

export const STATUS_LABELS: Record<BeitragStatus, string> = {
  entwurf: 'Entwurf',
  freigegeben: 'Freigegeben',
  geplant: 'Wird veröffentlicht',
  veroeffentlicht: 'Veröffentlicht',
  fehler: 'Fehler',
  verworfen: 'Verworfen',
}

export interface Medium {
  id: number
  typ: 'bild' | 'video'
  mime: string
  breite: number | null
  hoehe: number | null
  dauerSek: number | null
  art: string | null
  notiz: string | null
  url: string
}

export interface KanalErgebnis {
  ok: boolean
  link?: string
  fehler?: string
  at?: string
  uebersprungen?: boolean
  /** Von Hand geteilt (z. B. WhatsApp-Status). */
  manuell?: boolean
  /** Hinweis, z. B. „Möglicherweise schon veröffentlicht …“. */
  warnung?: string
  /** Ausgang unklar: Beitrag ist vielleicht schon erschienen. */
  unsicher?: boolean
  /** Wird nicht gesendet, bis ein Mensch bestätigt hat. */
  blockiert?: boolean
  /** Gemerkter Adapter-Zustand (`unsicher`: Ausgang unklar). */
  zustand?: { unsicher?: boolean }
}

export interface Beitrag {
  id: number
  art: BeitragArt
  artLabel: string
  status: BeitragStatus
  statusLabel: string
  titel: string | null
  texte: Partial<Record<BeitragKanal, string>>
  kanaele: BeitragKanal[]
  medien: Medium[]
  geplantFuer: string | null
  quelle: 'agent' | 'person'
  anlassId: number | null
  freigegebenVon: string | null
  freigegebenAm: string | null
  freigabeAutomatisch: boolean
  ergebnisse: Partial<Record<BeitragKanal, KanalErgebnis>> | null
  veroeffentlichtAm: string | null
  fehler: string | null
  verworfenAm: string | null
  createdAt: string
}

export interface Aktion {
  titel: string
  text: string
  von: string | null
  bis: string | null
}

export interface BeitraegeSettings {
  kanaele: Record<BeitragKanal, boolean>
  zeiten: Record<BeitragArt, string | null>
  freigabeRollen: ('backstube' | 'verkauf')[]
  /** Wer Beiträge für Instagram/Facebook freigeben darf (Inhaber immer). */
  freigabeRollenOeffentlich?: ('inhaber' | 'backstube' | 'verkauf')[]
  /** Dürfen Morgengruß/Verkaufsstart ohne Mensch auf diese Kanäle? */
  autoOeffentlich?: { instagram: boolean; facebook: boolean }
  freigabeNoetig: Record<BeitragArt, boolean>
  aktionen: Aktion[]
  darfFreigeben: boolean
  /** Automatische Freigabe: erlaubte Arten, heute genutzt, Tageslimit. */
  automatisch?: {
    arten: BeitragArt[]
    heute: number
    limit: number
    wartenMinuten: number
  }
}

export interface Anlass {
  id: number
  typ: 'upload' | 'ausverkauf'
  art: BeitragArt
  erstelltAm: string
  medium: Medium | null
  ausverkauf: {
    produkte: {
      productId: string
      name: string
      menge: 'wenig' | 'ausverkauft'
    }[]
    ab: string | null
    rabattProzent: number | null
    notiz: string | null
  } | null
  notiz: string | null
}

export type BeitragAktion =
  | 'freigeben'
  | 'zurueckziehen'
  | 'verwerfen'
  | 'erneut'

const BASE = '/api/beitraege'

export async function listBeitraege(
  ansicht: BeitraegeAnsicht
): Promise<Beitrag[]> {
  const res = await apiClient.get<Beitrag[]>(`${BASE}?ansicht=${ansicht}`)
  return res?.data ?? []
}

export async function listAnlaesse(): Promise<Anlass[]> {
  const res = await apiClient.get<Anlass[]>(`${BASE}/anlaesse`)
  return res?.data ?? []
}

export async function getBeitraegeSettings(): Promise<BeitraegeSettings> {
  const res = await apiClient.get<BeitraegeSettings>(`${BASE}/einstellungen`)
  return res?.data as BeitraegeSettings
}

export interface KanalStatus {
  kanal: BeitragKanal
  zustand:
    | 'verbunden'
    | 'laeuft_ab'
    | 'abgelaufen'
    | 'nicht_eingerichtet'
    | 'fehler'
    | 'manuell'
  text: string
  ablauf: string | null
  eingeschaltet?: boolean
}

/** Zustand der Kanäle (TASK-102, nur Inhaber): verbunden / Token läuft ab am … */
export async function getKanalStatus(fresh = false): Promise<KanalStatus[]> {
  const res = await apiClient.get<KanalStatus[]>(
    `${BASE}/kanaele-status${fresh ? '?neu=1' : ''}`
  )
  return (res?.data as KanalStatus[]) ?? []
}

export async function saveBeitraegeSettings(
  settings: Partial<Omit<BeitraegeSettings, 'darfFreigeben' | 'automatisch'>>
): Promise<BeitraegeSettings> {
  const res = await apiClient.put<BeitraegeSettings>(
    `${BASE}/einstellungen`,
    settings
  )
  return res?.data as BeitraegeSettings
}

export async function updateBeitrag(
  id: number,
  patch: {
    texte?: Partial<Record<BeitragKanal, string>>
    geplantFuer?: string | null
  }
): Promise<Beitrag> {
  const res = await apiClient.patch<Beitrag>(`${BASE}/${id}`, patch)
  return res?.data as Beitrag
}

/** Einen offenen Anlass verwerfen. */
export async function discardAnlass(id: number): Promise<void> {
  await apiClient.post(`${BASE}/anlaesse/${id}/verwerfen`, {})
}

export async function actOnBeitrag(
  id: number,
  action: BeitragAktion
): Promise<Beitrag> {
  const res = await apiClient.post<Beitrag>(`${BASE}/${id}/${action}`, {})
  return res?.data as Beitrag
}

/** „Von Hand geteilt“ (z. B. WhatsApp-Status) eintragen. */
export async function markBeitragShared(
  id: number,
  kanal: BeitragKanal
): Promise<Beitrag> {
  const res = await apiClient.post<Beitrag>(`${BASE}/${id}/geteilt`, { kanal })
  return res?.data as Beitrag
}

/** „Geprüft - nicht veröffentlicht“: löscht den unklaren Ausgang eines Kanals. */
export async function confirmKanalGeprueft(
  id: number,
  kanal: BeitragKanal
): Promise<Beitrag> {
  const res = await apiClient.post<Beitrag>(
    `${BASE}/${id}/kanaele/${kanal}/geprueft`,
    {}
  )
  return res?.data as Beitrag
}

export async function uploadMedium(
  file: File,
  art: BeitragArt,
  notiz: string
): Promise<{ medium: Medium; anlassId: number }> {
  const query = new URLSearchParams({ art })
  if (notiz.trim()) query.set('notiz', notiz.trim())
  const res = await apiClient.postFile<{ medium: Medium; anlassId: number }>(
    `${BASE}/medien?${query.toString()}`,
    file,
    { timeoutMs: 180_000 }
  )
  return res?.data as { medium: Medium; anlassId: number }
}

export interface AusverkaufInput {
  produkte: { productId: string; menge: 'wenig' | 'ausverkauft' }[]
  ab?: string
  rabattProzent?: number
  notiz?: string
}

export async function reportSoldOut(
  input: AusverkaufInput
): Promise<{ anlassId: number }> {
  const res = await apiClient.post<{ anlassId: number }>(
    `${BASE}/ausverkauf`,
    input
  )
  return res?.data as { anlassId: number }
}

/** Mediendatei mit Sitzung laden (ein `<img src>` trägt kein Token). */
export async function fetchMediumBlob(
  medium: Pick<Medium, 'url'>
): Promise<Blob> {
  const download = await apiClient.getBlob(medium.url)
  return download.blob
}

/** Dateiname für den Download eines Mediums, z. B. `beitrag-12.jpg`. */
export function mediumFileName(beitragId: number, medium: Medium): string {
  const ext =
    medium.mime === 'image/jpeg'
      ? 'jpg'
      : medium.mime === 'image/png'
      ? 'png'
      : medium.mime === 'image/webp'
      ? 'webp'
      : medium.mime === 'video/quicktime'
      ? 'mov'
      : 'mp4'
  return `beitrag-${beitragId}.${ext}`
}
