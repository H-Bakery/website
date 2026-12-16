'use client'

import { FormEvent, useMemo, useState } from 'react'

import { StateView, errorMessage, useAsync } from '@bakery/shared/extern-client'

import { client } from '../lib/api'
import { euro, germanDate } from '../lib/format'
import { go } from '../lib/route'
import type { Assortment, Order, Template } from '../lib/types'

function newRequestId(): string {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  return `r-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

interface Loaded {
  assortment: Assortment
  template: Template | null
}

export function NeueBestellung({ fromRef }: { fromRef: string | null }) {
  const state = useAsync<Loaded>(async () => {
    const assortment = (
      await client.get<{ data: Assortment }>('/partner/sortiment')
    ).data
    const template = fromRef
      ? (
          await client.get<{ data: Template }>(
            `/partner/bestellungen/${fromRef}/vorlage`
          )
        ).data
      : null
    return { assortment, template }
  }, [fromRef])
  return (
    <>
      <p>
        <a href="#/bestellungen">← Alle Bestellungen</a>
      </p>
      <StateView state={state}>
        {(loaded) => <OrderForm loaded={loaded} />}
      </StateView>
    </>
  )
}

function OrderForm({ loaded }: { loaded: Loaded }) {
  const { assortment, template } = loaded
  const [quantities, setQuantities] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      (template?.items ?? []).map((i) => [i.productId, i.quantity])
    )
  )
  const [pickupDate, setPickupDate] = useState(
    template?.earliest ?? assortment.earliest
  )
  const [pickupTime, setPickupTime] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const requestId = useMemo(newRequestId, [])

  const closed = assortment.closedDays.find((d) => d.date === pickupDate)
  const lines = assortment.products.filter((p) => (quantities[p.id] ?? 0) > 0)
  const total = lines.reduce((s, p) => s + p.price * (quantities[p.id] ?? 0), 0)
  const byCategory = useMemo(() => {
    const groups = new Map<string, typeof assortment.products>()
    for (const p of assortment.products) {
      const key = p.category || 'Sonstiges'
      groups.set(key, [...(groups.get(key) ?? []), p])
    }
    return [...groups.entries()]
  }, [assortment])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await client.post<{ data: Order }>('/partner/bestellungen', {
        requestId,
        pickupDate,
        pickupTime: pickupTime || undefined,
        note: note || undefined,
        items: lines.map((p) => ({
          productId: p.id,
          quantity: quantities[p.id],
        })),
      })
      go(`/bestellungen/${res.data.ref}`)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} aria-label="Neue Bestellung">
      {template && template.unavailable.length > 0 ? (
        <div className="ex-card" role="status">
          <p>
            Nicht mehr im Sortiment und deshalb nicht übernommen:{' '}
            {template.unavailable.join(', ')}.
          </p>
        </div>
      ) : null}
      <div className="ex-card">
        <h2>Abholung</h2>
        <label className="ex-field">
          Wunschtermin (frühestens {germanDate(assortment.earliest)})
          <input
            type="date"
            required
            value={pickupDate}
            min={assortment.earliest}
            max={assortment.lastDate ?? undefined}
            onChange={(e) => setPickupDate(e.target.value)}
          />
        </label>
        {closed ? (
          <p role="alert" className="ex-error">
            {closed.message}
          </p>
        ) : null}
        <label className="ex-field">
          Uhrzeit (optional)
          <input
            type="time"
            value={pickupTime}
            onChange={(e) => setPickupTime(e.target.value)}
          />
        </label>
        <label className="ex-field">
          Anmerkung (optional)
          <textarea
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      </div>
      {byCategory.length === 0 ? (
        <p className="ex-muted">Zurzeit ist kein Produkt bestellbar.</p>
      ) : (
        byCategory.map(([category, products]) => (
          <div className="ex-card" key={category}>
            <h2>{category}</h2>
            {products.map((p) => (
              <label className="ex-field" key={p.id}>
                {p.name} · {euro(p.price)}
                {p.leadHours > 0 ? (
                  <span className="ex-muted">
                    {' '}
                    (Vorlauf {Math.ceil(p.leadHours / 24)} Tage)
                  </span>
                ) : null}
                <input
                  type="number"
                  min={0}
                  max={999}
                  inputMode="numeric"
                  value={quantities[p.id] ?? 0}
                  onChange={(e) =>
                    setQuantities((q) => ({
                      ...q,
                      [p.id]: Math.max(
                        0,
                        Math.floor(Number(e.target.value) || 0)
                      ),
                    }))
                  }
                />
              </label>
            ))}
          </div>
        ))
      )}
      <div className="ex-card">
        <p>
          <strong>
            {lines.length} {lines.length === 1 ? 'Produkt' : 'Produkte'} ·{' '}
            {euro(total)}
          </strong>
        </p>
        <p className="ex-muted">
          Ihre Bestellung ist eine Anfrage. Die Bäckerei bestätigt sie; den
          Stand sehen Sie unter „Bestellungen“.
        </p>
        {error ? (
          <p role="alert" className="ex-error">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          className="ex-btn"
          disabled={busy || lines.length === 0 || Boolean(closed)}
        >
          {busy ? 'Wird gesendet …' : 'Bestellung absenden'}
        </button>
      </div>
    </form>
  )
}
