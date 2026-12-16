'use client'

import { ExternShell, StateView, useAsync } from '@bakery/shared/extern-client'

import { client } from '../lib/api'

interface Hours {
  zeiten: Record<string, { opens: string; closes: string } | null>
  quelle: string
}

const DAYS = [
  'Montag',
  'Dienstag',
  'Mittwoch',
  'Donnerstag',
  'Freitag',
  'Samstag',
  'Sonntag',
]

/**
 * Platzhalter aus TASK-104: zeigt, dass die App die API erreicht (öffentliche
 * Öffnungszeiten). Die Anmeldung und die Funktionen bringt TASK-105.
 */
export default function Home() {
  const hours = useAsync(
    () =>
      client
        .get<{ data: Hours }>('/oeffentlich/oeffnungszeiten', { auth: false })
        .then((r) => r.data),
    []
  )
  return (
    <ExternShell title="Bäckerei Heusser">
      <div className="ex-card">
        <h2>Willkommen</h2>
        <p>Die Kunden-App ist in Vorbereitung.</p>
      </div>
      <div className="ex-card">
        <h2>Öffnungszeiten</h2>
        <StateView state={hours}>
          {(data) => (
            <ul>
              {DAYS.map((name, i) => {
                const day = data.zeiten[String(i + 1)]
                return (
                  <li key={name}>
                    {name}:{' '}
                    {day ? `${day.opens} bis ${day.closes} Uhr` : 'Ruhetag'}
                  </li>
                )
              })}
            </ul>
          )}
        </StateView>
      </div>
    </ExternShell>
  )
}
