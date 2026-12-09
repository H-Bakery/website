import { apiClient } from '@bakery/shared/data-access'
import { saveBlob } from '../../../../lib/partnerApi'

export interface HoursReport {
  month: string
  sourceLabel: string
  pauseNote: string
  columns: string[]
  rows: {
    employeeId: number
    displayName: string
    cells: string[]
    nightWindows: ([number, number, true?] | null)[]
    nightWorkWarning: string | null
    absenceConflicts: { date: string; type: 'urlaub' | 'abwesend' }[]
  }[]
  checksum: string
  status: 'open' | 'confirmed' | 'changed'
  confirmation: {
    confirmedAt: string
    confirmedBy: number
    displayName: string | null
  } | null
}

const BASE = '/api/dienstplan/stundenmeldung'

function report(response: { data?: HoursReport }) {
  if (!response.data) throw new Error('Die Stundenmeldung fehlt.')
  return response.data
}

export async function fetchHoursReport(month: string) {
  return report(await apiClient.get<HoursReport>(BASE, { monat: month }))
}

export async function confirmHoursReport(month: string, checksum: string) {
  return report(
    await apiClient.put<HoursReport>(`${BASE}/${month}/bestaetigung`, {
      checksum,
    })
  )
}

export async function downloadHoursReport(month: string, checksum: string) {
  const query = new URLSearchParams({ monat: month, pruefsumme: checksum })
  const { blob, filename } = await apiClient.getBlob(`${BASE}.csv?${query}`)
  saveBlob(blob, filename || `stundenmeldung-${month}.csv`)
}
