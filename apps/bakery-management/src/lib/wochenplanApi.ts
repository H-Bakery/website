/**
 * Client für die „Hinweise der Woche“ (TASK-097) - `/api/wochenplan/:kw/hinweise`
 * der echten API, nur `inhaber` aus einer persönlichen Sitzung. Der Text
 * kommt in den Wochenplan, den Anna am Montag an die Mitarbeitergruppe
 * schickt (Lieferung kommt früher, Betriebsausflug, …).
 *
 *   GET /api/wochenplan/:kw/hinweise   { woche, text, aktualisiert, maxZeichen }
 *   PUT /api/wochenplan/:kw/hinweise   { text } (leer oder null löscht)
 */
import { apiClient } from '@bakery/shared/data-access'
import { addDays, isoWeekday } from './backzettelFormat'
import { isoWeekNumber } from './dienstplanCalendar'

export interface WochenHinweise {
  woche: string
  text: string | null
  aktualisiert: string | null
  maxZeichen: number
}

/** `2026-12-22` → `2026-W52` (ISO-Woche; das Jahr ist das des Donnerstags). */
export function isoWeekKey(date: string): string {
  const year = addDays(date, 4 - isoWeekday(date)).slice(0, 4)
  return `${year}-W${String(isoWeekNumber(date)).padStart(2, '0')}`
}

const path = (week: string) => `/api/wochenplan/${week}/hinweise`

function unwrap(res: { data?: WochenHinweise } | undefined): WochenHinweise {
  if (!res || res.data === undefined)
    throw new Error('Leere Antwort vom Server.')
  return res.data
}

export async function fetchHinweise(week: string): Promise<WochenHinweise> {
  return unwrap(await apiClient.get<WochenHinweise>(path(week)))
}

export async function saveHinweise(
  week: string,
  text: string | null
): Promise<WochenHinweise> {
  return unwrap(await apiClient.put<WochenHinweise>(path(week), { text }))
}
