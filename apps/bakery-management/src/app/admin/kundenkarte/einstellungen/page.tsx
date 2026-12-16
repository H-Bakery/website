import React from 'react'
import EinstellungenClient from './EinstellungenClient'

export const metadata = {
  title: 'Kundenkarte: Einstellungen - Bäckerei Heusser',
}

/**
 * Kundenkarte - Einstellungen (TASK-105, nur Inhaber): Stempelkarte,
 * Gutscheine mit Kassen-Text „In die Kasse“ und die Auswertung.
 */
export default function KundenkarteEinstellungenPage() {
  return <EinstellungenClient />
}
