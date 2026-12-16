'use client'

import { StateView, useAsync } from '@bakery/shared/extern-client'

import { client } from '../lib/api'
import { euro, germanDate, percent } from '../lib/format'
import type { Backschrank as Data } from '../lib/types'

export function Backschrank() {
  const state = useAsync(
    () =>
      client.get<{ data: Data }>('/partner/backschrank').then((r) => r.data),
    []
  )
  return (
    <StateView
      state={state}
      isEmpty={(d) => d.weeks.length === 0}
      empty="In den letzten Wochen gab es keine Lieferung in den Backschrank."
    >
      {(d) => (
        <>
          <div className="ex-card">
            <h2>
              {germanDate(d.range.from)} bis {germanDate(d.range.to)}
            </h2>
            <p>
              Geliefert: <strong>{d.totals.deliveredQty}</strong> · Verkauft:{' '}
              <strong>{d.totals.soldQty}</strong> · Zurück:{' '}
              <strong>{d.totals.returnedQty}</strong>
            </p>
            <p>
              Umsatz: <strong>{euro(d.totals.revenue)}</strong> · Verkaufsquote:{' '}
              {percent(d.totals.sellThroughRate)}
            </p>
            {d.isProvisional ? (
              <p className="ex-muted">
                Vorläufig: Der aktuelle Stand ist noch nicht abgeschlossen.
              </p>
            ) : null}
          </div>
          <div className="ex-card ex-table-wrap">
            <h2>Je Woche</h2>
            <table className="ex-table">
              <thead>
                <tr>
                  <th>Woche ab</th>
                  <th>Geliefert</th>
                  <th>Verkauft</th>
                  <th>Zurück</th>
                  <th>Umsatz</th>
                </tr>
              </thead>
              <tbody>
                {d.weeks.map((w) => (
                  <tr key={w.weekStart}>
                    <td>
                      {germanDate(w.weekStart)}
                      {w.isProvisional ? ' (vorläufig)' : ''}
                    </td>
                    <td>{w.deliveredQty}</td>
                    <td>{w.soldQty}</td>
                    <td>{w.returnedQty}</td>
                    <td>{euro(w.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="ex-card ex-table-wrap">
            <h2>Je Produkt</h2>
            <table className="ex-table">
              <thead>
                <tr>
                  <th>Produkt</th>
                  <th>Geliefert</th>
                  <th>Verkauft</th>
                  <th>Zurück</th>
                  <th>Umsatz</th>
                </tr>
              </thead>
              <tbody>
                {d.products.map((p) => (
                  <tr key={p.name}>
                    <td>{p.name}</td>
                    <td>{p.deliveredQty}</td>
                    <td>{p.soldQty}</td>
                    <td>{p.returnedQty}</td>
                    <td>{euro(p.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </StateView>
  )
}
