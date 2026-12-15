'use client'

import { StateView, useAsync } from '@bakery/shared/extern-client'

import { client } from '../lib/api'
import { euro, germanDay } from '../lib/format'
import type { Summary } from '../lib/types'

export function Start() {
  const state = useAsync(
    () => client.get<{ data: Summary }>('/partner/start').then((r) => r.data),
    []
  )
  return (
    <StateView state={state}>
      {(s) => (
        <>
          <div className="ex-card">
            <h2>Nächste Bestellung</h2>
            {s.nextOrder ? (
              <p>
                <a href={`#/bestellungen/${s.nextOrder.ref}`}>
                  {germanDay(s.nextOrder.pickupDate)}
                </a>{' '}
                · {s.nextOrder.statusLabel}
              </p>
            ) : (
              <p className="ex-muted">Keine anstehende Bestellung.</p>
            )}
            <a className="ex-btn" href="#/bestellungen/neu">
              Neue Bestellung
            </a>
          </div>
          {s.openRequests > 0 ? (
            <div className="ex-card">
              <p>
                {s.openRequests === 1
                  ? '1 Bestellung wartet noch auf Bestätigung.'
                  : `${s.openRequests} Bestellungen warten noch auf Bestätigung.`}
              </p>
            </div>
          ) : null}
          <div className="ex-card">
            <h2>Rechnungen</h2>
            {s.unpaidInvoices.count === 0 ? (
              <p className="ex-muted">Keine offenen Rechnungen.</p>
            ) : (
              <p>
                {s.unpaidInvoices.count} offen ({euro(s.unpaidInvoices.amount)})
                {s.unpaidInvoices.overdue > 0 ? (
                  <>
                    {' '}
                    ·{' '}
                    <span className="ex-error">
                      {s.unpaidInvoices.overdue} überfällig
                    </span>
                  </>
                ) : null}
              </p>
            )}
            <a href="#/rechnungen">Alle Rechnungen</a>
          </div>
        </>
      )}
    </StateView>
  )
}
