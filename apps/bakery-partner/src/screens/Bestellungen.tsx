'use client'

import { StateView, useAsync } from '@bakery/shared/extern-client'

import { client } from '../lib/api'
import { euro, germanDay } from '../lib/format'
import type { Order } from '../lib/types'

export function StatusBadge({ order }: { order: Order }) {
  const cls =
    order.status === 'abgelehnt' || order.status === 'storniert'
      ? 'ex-badge ex-badge-warn'
      : order.status === 'angefragt'
      ? 'ex-badge'
      : 'ex-badge ex-badge-ok'
  return <span className={cls}>{order.statusLabel}</span>
}

export function Bestellungen() {
  const state = useAsync(
    () =>
      client
        .get<{ data: Order[] }>('/partner/bestellungen')
        .then((r) => r.data),
    []
  )
  return (
    <>
      <div className="ex-card">
        <a className="ex-btn" href="#/bestellungen/neu">
          Neue Bestellung
        </a>
      </div>
      <StateView
        state={state}
        isEmpty={(orders) => orders.length === 0}
        empty="Noch keine Bestellungen. Mit „Neue Bestellung“ legen Sie die erste an."
      >
        {(orders) => (
          <div className="ex-card ex-table-wrap">
            <table className="ex-table">
              <thead>
                <tr>
                  <th>Abholung</th>
                  <th>Nr.</th>
                  <th>Status</th>
                  <th>Summe</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.ref}>
                    <td>
                      <a href={`#/bestellungen/${o.ref}`}>
                        {germanDay(o.pickupDate)}
                      </a>
                    </td>
                    <td>{o.reference ?? ''}</td>
                    <td>
                      <StatusBadge order={o} />
                    </td>
                    <td>{euro(o.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </StateView>
    </>
  )
}
