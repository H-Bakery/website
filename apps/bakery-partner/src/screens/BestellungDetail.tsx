'use client'

import { StateView, useAsync } from '@bakery/shared/extern-client'

import { client } from '../lib/api'
import { euro, germanDay } from '../lib/format'
import type { Order } from '../lib/types'
import { StatusBadge } from './Bestellungen'

export function BestellungDetail({ orderRef: ref }: { orderRef: string }) {
  const state = useAsync(
    () =>
      client
        .get<{ data: Order }>(`/partner/bestellungen/${ref}`)
        .then((r) => r.data),
    [ref]
  )
  return (
    <>
      <p>
        <a href="#/bestellungen">← Alle Bestellungen</a>
      </p>
      <StateView state={state}>
        {(o) => (
          <div className="ex-card">
            <h2>
              {o.reference ?? 'Bestellung'} · {germanDay(o.pickupDate)}
              {o.pickupTime ? `, ${o.pickupTime} Uhr` : ''}
            </h2>
            <p>
              <StatusBadge order={o} />
            </p>
            {o.rejectReason ? (
              <p className="ex-error">Grund: {o.rejectReason}</p>
            ) : null}
            <div className="ex-table-wrap">
              <table className="ex-table">
                <thead>
                  <tr>
                    <th>Produkt</th>
                    <th>Menge</th>
                    <th>Preis</th>
                  </tr>
                </thead>
                <tbody>
                  {o.items.map((i) => (
                    <tr key={i.productId}>
                      <td>{i.name}</td>
                      <td>{i.quantity}</td>
                      <td>{euro(i.unitPrice * i.quantity)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              <strong>Summe: {euro(o.total)}</strong>
            </p>
            {o.note ? <p>Anmerkung: {o.note}</p> : null}
            <a className="ex-btn" href={`#/bestellungen/neu?von=${o.ref}`}>
              Nochmal bestellen
            </a>
          </div>
        )}
      </StateView>
    </>
  )
}
