'use client'

import { useState } from 'react'

import { StateView, errorMessage, useAsync } from '@bakery/shared/extern-client'

import { client } from '../lib/api'
import { downloadPdf } from '../lib/download'
import { euro, germanDate } from '../lib/format'
import type { Invoice } from '../lib/types'

function PdfButton({ invoice }: { invoice: Invoice }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <button
        type="button"
        className="ex-btn ex-btn-secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          setError(null)
          try {
            await downloadPdf(
              `/partner/rechnungen/${invoice.id}/pdf`,
              `${invoice.number ?? 'Rechnung'}.pdf`
            )
          } catch (e) {
            setError(errorMessage(e))
          } finally {
            setBusy(false)
          }
        }}
      >
        {busy ? 'Lädt …' : 'PDF'}
      </button>
      {error ? (
        <span role="alert" className="ex-error">
          {' '}
          {error}
        </span>
      ) : null}
    </>
  )
}

export function Rechnungen() {
  const state = useAsync(
    () =>
      client
        .get<{ data: Invoice[] }>('/partner/rechnungen')
        .then((r) => r.data),
    []
  )
  return (
    <StateView
      state={state}
      isEmpty={(rows) => rows.length === 0}
      empty="Noch keine Rechnungen. Sie erscheinen hier, sobald die Bäckerei sie ausgestellt hat."
    >
      {(rows) => (
        <div className="ex-card ex-table-wrap">
          <table className="ex-table">
            <thead>
              <tr>
                <th>Nr.</th>
                <th>Datum</th>
                <th>Betrag</th>
                <th>Status</th>
                <th>Beleg</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.number}</td>
                  <td>{germanDate(r.invoiceDate)}</td>
                  <td>{euro(r.amount)}</td>
                  <td>
                    <span
                      className={
                        r.status === 'bezahlt'
                          ? 'ex-badge ex-badge-ok'
                          : r.status === 'offen'
                          ? 'ex-badge'
                          : 'ex-badge ex-badge-warn'
                      }
                    >
                      {r.statusLabel}
                    </span>
                    {r.status === 'offen' || r.status === 'ueberfaellig' ? (
                      <div className="ex-muted">
                        fällig {germanDate(r.dueDate)}
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <PdfButton invoice={r} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </StateView>
  )
}
