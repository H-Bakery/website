/**
 * Kassenpflege-Liste (nur Inhaber): `GET /api/kassenpflege` und Abhaken.
 * Die Liste rechnet hq (`kassenpflege.py`), die API reicht sie durch und
 * merkt sich die Haken; hier nur Laden, Typen und Beschriftungen.
 */
import { apiClient } from '@bakery/shared/data-access'

const BASE = '/api/kassenpflege'

export type KassenpflegeArt =
  | 'hq_geaendert'
  | 'preis'
  | 'hq_fehlt'
  | 'kasse_ohne_hq'
  | 'unklar'

export interface KassenpflegePunkt {
  art: KassenpflegeArt
  key: string
  titel: string
  wert: string
}

export interface KassenpflegeErledigt extends KassenpflegePunkt {
  erledigtAm: string
  erledigtVon: string | null
}

export type Kassenpflege =
  | {
      status: 'ok'
      stand: string | null
      kassendaten: { von: string | null; bis: string | null }
      anzahlOffen: number
      /** Aufgaben (hq_geaendert, preis, hq_fehlt) - nur sie zählen in `anzahlOffen`. */
      offen: KassenpflegePunkt[]
      /** Nur zur Kenntnis (kasse_ohne_hq, unklar), ohne Haken. */
      zurKenntnis: KassenpflegePunkt[]
      erledigt: KassenpflegeErledigt[]
    }
  | { status: 'no-config' | 'no-data'; message: string }

/** Aufgaben: Reihenfolge und Überschriften (wie `kassenpflege.py`). */
export const ART_GRUPPEN: { art: KassenpflegeArt; titel: string }[] = [
  {
    art: 'hq_geaendert',
    titel: 'In der Kasse ändern - in hq diese Woche geändert',
  },
  { art: 'preis', titel: 'In der Kasse ändern - Preis weicht ab' },
  { art: 'hq_fehlt', titel: 'In der Kasse anlegen' },
]

/** Nur zur Kenntnis, ohne Abhaken. */
export const KENNTNIS_GRUPPEN: { art: KassenpflegeArt; titel: string }[] = [
  { art: 'kasse_ohne_hq', titel: 'In der Kasse, aber nicht im Sortiment' },
  { art: 'unklar', titel: 'Zuordnung unklar' },
]

function unwrap<T>(res: { data?: T } | undefined): T {
  if (!res || res.data === undefined) {
    throw new Error('Leere Antwort vom Server.')
  }
  return res.data
}

export async function fetchKassenpflege(): Promise<Kassenpflege> {
  return unwrap(await apiClient.get<Kassenpflege>(BASE))
}

export async function setErledigt(
  key: string,
  erledigt: boolean
): Promise<Kassenpflege> {
  const url = `${BASE}/erledigt/${encodeURIComponent(key)}`
  return unwrap(
    erledigt
      ? await apiClient.put<Kassenpflege>(url)
      : await apiClient.delete<Kassenpflege>(url)
  )
}
