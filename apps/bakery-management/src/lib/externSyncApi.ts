/**
 * Getippter Client für den Stand des Abgleichs mit der öffentlichen VM
 * (`/api/extern-sync`, TASK-111). Ohne `EXTERN_SYNC=an` ist `aktiv` falsch und
 * die Verwaltung zeigt nichts. Keine Kundendaten: nur Zeiten, Zähler und Sätze.
 */
import { apiClient } from '@bakery/shared/data-access'

const BASE = '/api/extern-sync'

export interface ExternSyncAlarm {
  code: string
  text: string
}

export interface ExternSyncEreignisTag {
  tag: string
  eingang_voll: number
  heute_nicht_online: number
  nicht_bereit: number
  signatur_abgewiesen: number
}

export interface ExternSyncStatus {
  /** `EXTERN_SYNC=an`. */
  aktiv: boolean
  /** Der Abgleich ist wirklich gestartet. */
  laeuft: boolean
  gestoert: boolean
  /** ISO-Zeit des letzten gelungenen Laufs. */
  letzterErfolg: string | null
  /** Fester deutscher Satz für „Heute“, nur bei Störung. */
  hinweis: string | null
  // Nur für den Inhaber:
  letzterFehler?: { code: string; text: string; at: string } | null
  alarme?: ExternSyncAlarm[]
  wartend?: { karten: number; bestellungen: number } | null
  aeltesteWartendeAm?: string | null
  vm?: {
    freierPlatzMb: number
    medien: { anzahl: number; belegtMb: number }
    zeit: string
  } | null
  snapshots?: Record<string, { gesendetAm: string | null }>
  ereignisse?: ExternSyncEreignisTag[]
  kartenKonflikte?: number
}

export async function externSyncStatusLaden(): Promise<ExternSyncStatus | null> {
  const res = await apiClient.get<ExternSyncStatus>(`${BASE}/status`)
  return res?.data ?? null
}

export async function externSyncJetzt(): Promise<{ ok: boolean }> {
  const res = await apiClient.post<{ gestartet: boolean; ok: boolean }>(
    `${BASE}/jetzt`,
    {}
  )
  return { ok: res?.data?.ok ?? false }
}
