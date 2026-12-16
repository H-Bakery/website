/**
 * Getippter Client für die Kundenkarte (`/api/kundenkarten`, TASK-105):
 * Theke (Scan, Stempel, Prämie, Gutschein, rückgängig) und die
 * Inhaber-Verwaltung (Stempelkarte, Gutscheine, Auswertung).
 */
import { apiClient } from '@bakery/shared/data-access'

const BASE = '/api/kundenkarten'

export interface ThekenStempelkarte {
  regelId: number
  name: string
  beschreibung: string | null
  stempelZiel: number
  tageslimit: number
  praemie: string
  stand: number
  praemieBereit: boolean
  heute: number
  erlaubtJetzt: number
  stempelHinweis: string | null
  kassenHinweis: string | null
}

export interface ThekenGutschein {
  id: number
  titel: string
  wert: string
  bedingung: string | null
  gueltigVon: string | null
  gueltigBis: string
  eingeloestAm: string | null
  kassenHinweis: string | null
  einloesbar: boolean
  grund: 'abgelaufen' | 'noch_nicht' | 'inaktiv' | 'eingeloest' | null
}

export interface ThekenKarte {
  kartennummer: string
  karten: ThekenStempelkarte[]
  gutscheine: ThekenGutschein[]
  gewaehlterGutschein: number | null
}

export interface Kasse {
  titel: string
  hinweis: string | null
  nichtsExtra: boolean
}

export interface BuchungErgebnis {
  buchung: {
    id: number
    art: 'stempel' | 'praemie' | 'gutschein'
    anzahl: number
    am: string
    rueckgaengigBis: string
  }
  kasse: Kasse
  karte: ThekenKarte
}

export interface ScanErgebnis {
  karte: ThekenKarte
  scanToken: string
  gueltigBis: string
}

export type ScanEingabe =
  | { qr: string }
  | { kartennummer: string; code: string }

export async function scanKarte(eingabe: ScanEingabe): Promise<ScanErgebnis> {
  const res = await apiClient.post<ScanErgebnis>(`${BASE}/scan`, eingabe)
  return res?.data as ScanErgebnis
}

export async function stempelGeben(
  scanToken: string,
  regelId: number,
  anzahl: number
): Promise<BuchungErgebnis> {
  const res = await apiClient.post<BuchungErgebnis>(`${BASE}/stempel`, {
    scanToken,
    regelId,
    anzahl,
  })
  return res?.data as BuchungErgebnis
}

export async function praemieEinloesen(
  scanToken: string,
  regelId: number
): Promise<BuchungErgebnis> {
  const res = await apiClient.post<BuchungErgebnis>(`${BASE}/praemie`, {
    scanToken,
    regelId,
  })
  return res?.data as BuchungErgebnis
}

export async function gutscheinEinloesen(
  scanToken: string,
  gutscheinId: number
): Promise<BuchungErgebnis> {
  const res = await apiClient.post<BuchungErgebnis>(`${BASE}/gutschein`, {
    scanToken,
    gutscheinId,
  })
  return res?.data as BuchungErgebnis
}

export async function rueckgaengig(
  id: number
): Promise<{ karte: ThekenKarte }> {
  const res = await apiClient.post<{ karte: ThekenKarte }>(
    `${BASE}/buchungen/${id}/rueckgaengig`,
    {}
  )
  return res?.data as { karte: ThekenKarte }
}

export interface HeuteBuchung {
  id: number
  am: string
  kartennummer: string
  art: string
  anzahl: number
  text: string
  storniert: boolean
}

export async function heuteLaden(): Promise<HeuteBuchung[]> {
  const res = await apiClient.get<HeuteBuchung[]>(`${BASE}/heute`)
  return res?.data ?? []
}

// ------------------------------------------------------------- Inhaber

export interface Regel {
  id: number
  name: string
  stempelZiel: number
  tageslimit: number
  praemie: string
  beschreibung: string | null
  stempelHinweis: string | null
  kassenHinweis: string | null
  aktiv: boolean
}

export type RegelEingabe = Omit<Regel, 'id'>

export interface Gutschein {
  id: number
  titel: string
  wert: string
  bedingung: string | null
  kassenHinweis: string | null
  gueltigVon: string | null
  gueltigBis: string
  aktiv: boolean
  einloesungen?: number
}

export type GutscheinEingabe = Omit<Gutschein, 'id' | 'einloesungen'>

export interface Auswertung {
  von: string
  bis: string
  karten: { gesamt: number; neu: number; mitBuchung: number }
  stempel: number
  praemien: number
  gutscheine: Array<{ id: number; titel: string; einloesungen: number }>
  bestellungen: { eingegangen: number; uebernommen: number; verworfen: number }
}

/** Vorschlag aus dem Design (Inhaber 12/2026): eine Tagesbrot-Karte. */
export const REGEL_VORSCHLAG: RegelEingabe = {
  name: 'Tagesbrot-Karte',
  stempelZiel: 10,
  tageslimit: 2,
  praemie: '1 Tagesbrot gratis',
  beschreibung: 'Ein Stempel für jedes Tagesbrot.',
  stempelHinweis: null,
  kassenHinweis: null,
  aktiv: true,
}

export async function regelnLaden(): Promise<Regel[]> {
  const res = await apiClient.get<Regel[]>(`${BASE}/regeln`)
  return res?.data ?? []
}

export async function regelSpeichern(
  id: number | null,
  eingabe: RegelEingabe
): Promise<Regel> {
  const res =
    id === null
      ? await apiClient.post<Regel>(`${BASE}/regeln`, eingabe)
      : await apiClient.put<Regel>(`${BASE}/regeln/${id}`, eingabe)
  return res?.data as Regel
}

export async function gutscheineLaden(): Promise<Gutschein[]> {
  const res = await apiClient.get<Gutschein[]>(`${BASE}/gutscheine`)
  return res?.data ?? []
}

export async function gutscheinSpeichern(
  id: number | null,
  eingabe: GutscheinEingabe
): Promise<Gutschein> {
  const res =
    id === null
      ? await apiClient.post<Gutschein>(`${BASE}/gutscheine`, eingabe)
      : await apiClient.put<Gutschein>(`${BASE}/gutscheine/${id}`, eingabe)
  return res?.data as Gutschein
}

export async function auswertungLaden(): Promise<Auswertung> {
  const res = await apiClient.get<Auswertung>(`${BASE}/auswertung`)
  return res?.data as Auswertung
}

/** Hinweis für den Inhaber: Scan-Sperre eines Kontos, Eingang voll. */
export interface Hinweis {
  art: 'scan_gesperrt' | 'app_eingang_voll' | string
  am: string
  text: string
  /** Nur bei `scan_gesperrt`: das gesperrte Konto … */
  userId?: number
  /** … und ob die Sperre gerade noch gilt. */
  gesperrt?: boolean
}

export async function hinweiseLaden(): Promise<Hinweis[]> {
  const res = await apiClient.get<Hinweis[]>(`${BASE}/hinweise`)
  return res?.data ?? []
}

/** Inhaber: Scan-Sperre eines Kontos aufheben (löscht dessen Fehlversuche). */
export async function sperreAufheben(userId: number): Promise<void> {
  await apiClient.post(`${BASE}/sperren/${userId}/aufheben`, {})
}

/** „K7Q4-M2“ → „K7Q4M2“; Kleinbuchstaben und Leerzeichen sind egal. */
export function normalisiereNummer(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/** Sieht die Eingabe wie der Inhalt eines Karten-QR-Codes aus? */
export function istKartenQr(raw: string): boolean {
  return /^HK1:/i.test(raw.trim())
}
