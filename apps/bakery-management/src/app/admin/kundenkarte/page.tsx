import React from 'react'
import ThekeClient from './ThekeClient'

export const metadata = {
  title: 'Kundenkarte scannen - Bäckerei Heusser',
}

/**
 * Theke „Kundenkarte scannen“ (TASK-105): Verkauf und Inhaber geben Stempel,
 * lösen Prämien und Gutscheine der Kunden-App ein. Daten über
 * `/api/kundenkarten` (Verwaltungssitzung + Prüfcode der Karte).
 */
export default function KundenkartePage() {
  return <ThekeClient />
}
