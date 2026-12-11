import { apiClient } from '@bakery/shared/data-access'

export interface Zielband {
  min: number | null
  max: number | null
}

type DataStatus = 'ok' | 'no-data' | 'unvollstaendig'

export interface WochenTrend {
  week: string | null
  wert: number | null
  differenz_prozent: number | null
  fehlt: string | null
}

export interface WochenKachel {
  key: string
  titel: string
  wert: number | null
  einheit: 'EUR' | 'Bons' | 'EUR/h' | '%'
  status: DataStatus
  fehlt: string | null
  hinweis: string | null
  netto?: number | null
  netto_hinweis?: string | null
  zielband: Zielband | null
  zielstatus: 'im_band' | 'darunter' | 'darueber' | 'kein_ziel' | null
  vorwoche: WochenTrend
  vorjahreswoche: WochenTrend
  quellen: string[]
  zeitraum: { von: string; bis: string }
}

export interface WochenEmpfehlung {
  titel: string
  warum: string
  evidenz: 'Hinweis, kein Beweis'
  testplan: {
    design: string
    dauer_wochen: number
    messgroesse: string
    erfolgsschwelle: string
    leitplanken: string
    abbruch: string
  }
}

export interface Positionsrang {
  name: string
  typ: 'gruppe' | 'position'
  umsatz: number
}

export interface KennzahlenWoche {
  week: string
  von: string
  bis: string
  vorherige_woche: string
  naechste_woche: string | null
  letzte_abgeschlossene_woche: string
  datenstand: {
    key: string
    titel: string
    status: DataStatus
    text: string
    hinweis?: string | null
    gruppenanteile?: { gruppe: string; wert: number; teilwert: boolean }[]
    freigaben?: {
      datum: string
      status: 'freigegeben' | 'geplant' | 'fehlt' | 'zukuenftig' | 'unbekannt'
    }[]
  }[]
  kacheln: WochenKachel[]
  hinweise: string[]
  treiber: {
    wochentage: {
      datum: string
      tag: string
      umsatz: number | null
      bons: number | null
      historie_tage: number
      umsatz_mittel: number | null
      bons_mittel: number | null
      hinweis: string | null
    }[]
    stunden: { stunde: string; umsatz: number }[]
    positionen: {
      top: Positionsrang[]
      flop: Positionsrang[]
      gruppen_ohne_produktrangliste: string[]
      fehlt: string | null
    }
  }
  empfehlungen: WochenEmpfehlung[]
  empfehlungen_hinweis: string | null
}

export const EXPERIMENT_STATUS = {
  geplant: 'Geplant',
  laeuft: 'Läuft',
  ausgewertet: 'Ausgewertet',
  abgebrochen: 'Abgebrochen',
} as const

export const EXPERIMENT_OUTCOMES = {
  gewirkt: 'Gewirkt',
  nicht_nachweisbar: 'Nicht nachweisbar',
  geschadet: 'Geschadet',
} as const

export interface ExperimentInput {
  hypothese: string
  messgroesse: string
  start: string
  ende: string
  status: keyof typeof EXPERIMENT_STATUS
  ergebnis: string | null
  bewertung: keyof typeof EXPERIMENT_OUTCOMES | null
}
export interface Experiment extends ExperimentInput {
  id: number
}

const BASE = '/api/kennzahlen'

export async function fetchKennzahlenWoche(
  week?: string
): Promise<KennzahlenWoche> {
  const { data } = await apiClient.get<KennzahlenWoche>(
    `${BASE}/woche`,
    week ? { week } : undefined
  )
  if (!data)
    throw new Error('Die Wochenkennzahlen konnten nicht geladen werden.')
  return data
}

export async function saveZielband(
  key: string,
  band: Zielband | null
): Promise<void> {
  const path = `${BASE}/ziele/${encodeURIComponent(key)}`
  if (band) await apiClient.put(path, band)
  else await apiClient.delete(path)
}

export async function fetchExperimente(): Promise<Experiment[]> {
  const { data } = await apiClient.get<Experiment[]>(`${BASE}/experimente`)
  if (!data) throw new Error('Das Experiment-Log konnte nicht geladen werden.')
  return data
}

export async function saveExperiment(
  input: ExperimentInput,
  id?: number
): Promise<Experiment> {
  const response =
    id === undefined
      ? await apiClient.post<Experiment>(`${BASE}/experimente`, input)
      : await apiClient.put<Experiment>(`${BASE}/experimente/${id}`, input)
  if (!response.data)
    throw new Error('Das Experiment konnte nicht gespeichert werden.')
  return response.data
}
