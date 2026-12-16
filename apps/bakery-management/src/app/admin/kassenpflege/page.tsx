import KassenpflegeClient from './KassenpflegeClient'

export const metadata = {
  title: 'Kassenpflege - Bäckerei Heusser',
}

/**
 * Kassenpflege für den Inhaber: was in der Kasse zu ändern oder anzulegen
 * ist, weil Preise oder Sortiment in hq anders sind. Abhaken mit Datum.
 * Daten über `GET /api/kassenpflege` (nur `inhaber`). Nur lesen: in die
 * Kasse wird nichts geschrieben.
 */
export default function KassenpflegePage() {
  return <KassenpflegeClient />
}
