/**
 * Daten der Kunden-App (TASK-105): Karte auf dem Handy, Sitzung, Stand,
 * Bestellungen. Die Karte (Nummer, Geheimnis, QR-Schlüssel, letzter Stand)
 * liegt im `localStorage` - so zeigt die App Karte und QR-Code auch ohne Netz.
 *
 * Das Geheimnis verlässt das Handy nur zur Anmeldung (neue Sitzung) und im
 * Übertragen-Link, den die Kundschaft selbst teilt. Buchen kann die App nicht:
 * Stempel und Einlösen gehen nur an der Theke.
 */
import { ApiError } from '@bakery/shared/extern-client'

import { client } from './api'

// eslint-disable-next-line @nx/enforce-module-boundaries
type Core = typeof import('../../../bakery-api/src/services/kundenkarte.core')
// eslint-disable-next-line @typescript-eslint/no-var-requires, @nx/enforce-module-boundaries
export const core: Core = require('../../../bakery-api/src/services/kundenkarte.core')

export interface StempelKarte {
  regelId: number
  name: string
  beschreibung: string | null
  stempelZiel: number
  tageslimit: number
  praemie: string
  stand: number
  praemieBereit: boolean
}

export interface Gutschein {
  id: number
  titel: string
  wert: string
  bedingung: string | null
  gueltigVon: string | null
  gueltigBis: string
  eingeloestAm: string | null
}

export interface Stand {
  kartennummer: string
  qrSchluessel: string
  karten: StempelKarte[]
  gutscheine: Gutschein[]
  verlauf: Array<{ art: string; anzahl: number; am: string; text: string }>
  stand: string
}

export interface Bestellung {
  id: number
  reference: string
  status: 'eingegangen' | 'rueckfrage' | 'bestaetigt' | 'abgelehnt'
  eingegangenAm: string
  positionen: Array<{ name: string; menge: number }>
  abholtag: string | null
  abholzeit: string | null
  summe: number | null
  rueckfrage: string | null
  bestaetigt: {
    abholtag: string
    abholzeit: string | null
    storniert: boolean
  } | null
}

export interface Produkt {
  id: string
  name: string
  category: string
  price: number | null
  short_description: string
  allergens: string[] | null
  vegan: boolean | null
  image: string | null
}

export type Oeffnungszeiten = Record<
  string,
  { opens: string; closes: string } | null
>

/** Je Datum die Öffnungszeit samt Bäckereikalender; `null` = geschlossen (optional, nur die VM). */
export type Abholtage = Record<string, { opens: string; closes: string } | null>

/** Was auf dem Handy liegt. */
export interface GespeicherteKarte {
  kartennummer: string
  geheimnis: string
  qrSchluessel: string
  /** Letzter Stand vom Server (offline anzeigen). */
  stand: Stand | null
  /** Name/Telefon der letzten Bestellung (nur auf dem Handy, zum Vorausfüllen). */
  kontakt?: { name: string; telefon: string }
}

const KEY = 'bakery-kunde-karte'

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function store(): Store | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

export function ladeKarte(): GespeicherteKarte | null {
  try {
    const raw = store()?.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as GespeicherteKarte
    if (
      typeof parsed?.kartennummer !== 'string' ||
      typeof parsed.geheimnis !== 'string' ||
      typeof parsed.qrSchluessel !== 'string'
    ) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export function speichereKarte(karte: GespeicherteKarte | null): void {
  if (karte) store()?.setItem(KEY, JSON.stringify(karte))
  else store()?.removeItem(KEY)
}

interface Sitzung {
  token: string
  refreshToken: string
  expiresIn: number
}

/** Neue Karte ohne Registrierung. */
export async function karteAnlegen(): Promise<GespeicherteKarte> {
  const res = await client.post<{
    data: {
      kartennummer: string
      geheimnis: string
      qrSchluessel: string
      sitzung: Sitzung
    }
  }>('/kunde/karte', {}, { auth: false })
  client.adopt(res.data.sitzung)
  const karte: GespeicherteKarte = {
    kartennummer: res.data.kartennummer,
    geheimnis: res.data.geheimnis,
    qrSchluessel: res.data.qrSchluessel,
    stand: null,
  }
  speichereKarte(karte)
  return karte
}

/** Mit Nummer + Geheimnis anmelden (Übertragen-Link, abgelaufene Sitzung). */
export async function anmelden(
  kartennummer: string,
  geheimnis: string
): Promise<GespeicherteKarte> {
  const res = await client.post<{
    data: { kartennummer: string; qrSchluessel: string; sitzung: Sitzung }
  }>('/kunde/anmelden', { kartennummer, geheimnis }, { auth: false })
  client.adopt(res.data.sitzung)
  const vorher = ladeKarte()
  // Name/Telefon und Stand gehören zur Karte - bei einer anderen Karte nicht
  // mitnehmen (sonst sähe der neue Karteninhaber die Kontaktdaten).
  const gleich = vorher?.kartennummer === res.data.kartennummer
  const karte: GespeicherteKarte = {
    kartennummer: res.data.kartennummer,
    geheimnis,
    qrSchluessel: res.data.qrSchluessel,
    stand: gleich && vorher ? vorher.stand : null,
    kontakt: gleich && vorher ? vorher.kontakt : undefined,
  }
  speichereKarte(karte)
  return karte
}

/** Eine Anfrage mit Sitzung; ist sie weg, meldet die Karte sich neu an. */
async function mitSitzung<T>(run: () => Promise<T>): Promise<T> {
  const karte = ladeKarte()
  if (!karte)
    throw new ApiError(401, 'keine_karte', 'Keine Karte auf diesem Handy.')
  if (!client.isLoggedIn()) await anmelden(karte.kartennummer, karte.geheimnis)
  try {
    return await run()
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      await anmelden(karte.kartennummer, karte.geheimnis)
      return run()
    }
    throw error
  }
}

/** Stand holen und speichern (für offline). */
export async function standLaden(): Promise<Stand> {
  const res = await mitSitzung(() =>
    client.get<{ data: Stand }>('/kunde/karte')
  )
  const karte = ladeKarte()
  if (karte) {
    speichereKarte({
      ...karte,
      qrSchluessel: res.data.qrSchluessel,
      stand: res.data,
    })
  }
  return res.data
}

export async function bestellungenLaden(): Promise<Bestellung[]> {
  const res = await mitSitzung(() =>
    client.get<{ data: Bestellung[] }>('/kunde/bestellungen')
  )
  return res.data
}

export interface BestellEingabe {
  bestellId: string
  positionen: Array<{ produktId: string; menge: number }>
  abholtag: string
  abholzeit: string
  name: string
  telefon: string
  anmerkung: string
}

export async function bestellen(
  eingabe: BestellEingabe
): Promise<{ id: number; reference: string }> {
  const res = await mitSitzung(() =>
    client.post<{ data: { id: number; reference: string } }>(
      '/kunde/bestellungen',
      eingabe
    )
  )
  const karte = ladeKarte()
  if (karte) {
    speichereKarte({
      ...karte,
      kontakt: { name: eingabe.name, telefon: eingabe.telefon },
    })
  }
  return res.data
}

export async function sortimentLaden(): Promise<Produkt[]> {
  const res = await client.get<{ data: Produkt[] }>('/oeffentlich/sortiment', {
    auth: false,
  })
  return res.data
}

export async function abholkalenderLaden(): Promise<{
  zeiten: Oeffnungszeiten
  abholtage?: Abholtage
}> {
  const res = await client.get<{
    data: { zeiten: Oeffnungszeiten; abholtage?: Abholtage }
  }>('/oeffentlich/oeffnungszeiten', { auth: false })
  return { zeiten: res.data.zeiten, abholtage: res.data.abholtage }
}

export async function oeffnungszeitenLaden(): Promise<Oeffnungszeiten> {
  return (await abholkalenderLaden()).zeiten
}

/**
 * Die Öffnungszeit an einem Datum: liefert die VM `abholtage`, gilt nur diese
 * Tabelle (`abholtage[date] ?? null`, ein Datum außerhalb des Fensters ist
 * zu - wie bei der VM); ohne das Feld (ältere VM) die Wochentabelle.
 */
export function tagZeit(
  zeiten: Oeffnungszeiten,
  date: string,
  abholtage?: Abholtage
): { opens: string; closes: string } | null {
  // Wie die VM: mit dem Feld zählt nur die Tabelle - was fehlt, ist zu
  if (abholtage) return abholtage[date] ?? null
  return zeiten[String(weekday(date) || 7)] ?? null
}

/** Eine zufällige Kennung je Bestellung (dieselbe bei Wiederholung). */
export function neueBestellId(): string {
  const bytes = new Uint8Array(12)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i += 1)
      bytes[i] = Math.floor(Math.random() * 256)
  }
  return core.bytesToBase64url(bytes)
}

// ---------------------------------------------------------------- Übertragen

/** Link, mit dem die Karte auf ein neues Handy kommt (Fragment: geht an keinen Server). */
export function uebertragenLink(
  karte: GespeicherteKarte,
  basis: string
): string {
  return `${basis}#karte=${karte.kartennummer}.${karte.geheimnis}`
}

export function ausLink(
  hash: string
): { kartennummer: string; geheimnis: string } | null {
  const match = /^#karte=([A-Za-z0-9]{6})\.([A-Za-z0-9_-]{20,100})$/.exec(hash)
  if (!match) return null
  const kartennummer = core.normalizeCardNumber(match[1])
  return kartennummer ? { kartennummer, geheimnis: match[2] } : null
}

// ------------------------------------------------------------- Datum, Zeiten

const WOCHENTAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
const WOCHENTAGE_LANG = [
  'Sonntag',
  'Montag',
  'Dienstag',
  'Mittwoch',
  'Donnerstag',
  'Freitag',
  'Samstag',
]

export function heuteBerlin(now = new Date()): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
  }
}

function weekday(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay()
}

/** „Mi, 03.03.“ */
export function tagKurz(date: string): string {
  const [, m, d] = date.split('-')
  return `${WOCHENTAGE[weekday(date)]}, ${d}.${m}.`
}

/** „Mittwoch, 03.03.2027“ */
export function tagLang(date: string): string {
  const [y, m, d] = date.split('-')
  return `${WOCHENTAGE_LANG[weekday(date)]}, ${d}.${m}.${y}`
}

export function euro(value: number): string {
  return value.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })
}

/** Abholtage: offene Tage ab heute (max. 14 Tage). */
export function abholtage(
  zeiten: Oeffnungszeiten,
  heute: string,
  jetzt: string,
  kalender?: Abholtage
): string[] {
  const out: string[] = []
  for (let i = 0; i <= core.APP_ORDER_MAX_DAYS; i += 1) {
    const date = core.addDays(heute, i)
    if (abholzeiten(zeiten, date, heute, jetzt, kalender).length > 0)
      out.push(date)
  }
  return out
}

function minuten(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
}

function uhrzeit(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(
    min % 60
  ).padStart(2, '0')}`
}

/** Abholzeiten im 30-Minuten-Takt; heute mit 60 Minuten Vorlauf. */
export function abholzeiten(
  zeiten: Oeffnungszeiten,
  date: string,
  heute: string,
  jetzt: string,
  kalender?: Abholtage
): string[] {
  const tag = tagZeit(zeiten, date, kalender)
  if (!tag) return []
  const out: string[] = []
  let start = Math.ceil(minuten(tag.opens) / 30) * 30
  if (date === heute) {
    const frueh = minuten(jetzt) + core.APP_ORDER_LEAD_MINUTES
    while (start < frueh) start += 30
  }
  for (let m = start; m < minuten(tag.closes); m += 30) out.push(uhrzeit(m))
  return out
}
