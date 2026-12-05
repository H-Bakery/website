import KennzahlenClient from './KennzahlenClient'

/**
 * Kennzahlen (TASK-086): Personalkostenquote und Wareneinsatzquote je Monat,
 * Kacheln für die letzten drei vollständigen Monate mit Richtwerten. Die
 * Daten kommen nur über `GET /api/finance/kennzahlen` (Rolle Inhaber mit
 * Passwort-Sitzung) - der Next-Server liest nichts selbst.
 */
export default function KennzahlenPage() {
  return <KennzahlenClient />
}
