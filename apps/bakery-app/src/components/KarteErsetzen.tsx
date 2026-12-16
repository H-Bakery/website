'use client'

import { useState } from 'react'

import { core, GespeicherteKarte, uebertragenLink } from '../lib/kunde'

/**
 * Ein Übertragen-Link zeigt auf eine andere Karte als die auf diesem Handy.
 * Ersetzt wird erst nach ausdrücklicher Bestätigung - vorher kann die
 * Kundschaft den Link der alten Karte sichern (sonst wäre sie verloren).
 */
export function KarteErsetzen({
  alt,
  neuNummer,
  onBehalten,
  onErsetzen,
}: {
  alt: GespeicherteKarte
  neuNummer: string
  onBehalten: () => void
  onErsetzen: () => void
}) {
  const [gesichert, setGesichert] = useState<string | null>(null)
  const link =
    typeof window === 'undefined'
      ? ''
      : uebertragenLink(
          alt,
          `${window.location.origin}${window.location.pathname}`
        )

  async function sichern() {
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: 'Meine Bäckerei-Karte', url: link })
        setGesichert('Link geteilt.')
        return
      }
      await navigator.clipboard.writeText(link)
      setGesichert('Link kopiert.')
    } catch {
      setGesichert(null)
    }
  }

  return (
    <>
      <header className="kopf">
        <div className="marke">Bäckerei Heusser</div>
        <h1>Andere Karte öffnen?</h1>
      </header>
      <div className="willkommen">
        <section
          className="blatt"
          role="alertdialog"
          aria-labelledby="ersetzen-titel"
          aria-describedby="ersetzen-text"
        >
          <h2 id="ersetzen-titel">Auf diesem Handy ist schon eine Karte</h2>
          <p id="ersetzen-text">
            Der Link öffnet die Karte{' '}
            <strong>{core.formatCardNumber(neuNummer)}</strong>. Auf diesem
            Handy liegt Ihre Karte{' '}
            <strong>{core.formatCardNumber(alt.kartennummer)}</strong>
            {alt.stand?.karten[0]
              ? ` mit ${alt.stand.karten[0].stand} Stempeln`
              : ''}
            . Wenn Sie wechseln, ist die bisherige Karte von diesem Handy weg -
            ohne ihren Link kommen Sie nicht mehr an Stempel und Gutscheine.
          </p>
          <p className="neben">
            Öffnen Sie nur Links, die Sie selbst von Ihrem anderen Handy
            geschickt haben.
          </p>
          <button
            type="button"
            className="knopf hell klein"
            style={{ marginTop: 12 }}
            onClick={() => void sichern()}
          >
            Link der alten Karte sichern
          </button>
          {gesichert ? (
            <p className="neben" role="status">
              {gesichert}
            </p>
          ) : null}
        </section>
        <button type="button" className="knopf gross" onClick={onBehalten}>
          Bisherige Karte behalten
        </button>
        <button
          type="button"
          className="knopf hell"
          style={{ width: '100%', marginTop: 10 }}
          onClick={onErsetzen}
        >
          Karte {core.formatCardNumber(neuNummer)} übernehmen
        </button>
      </div>
    </>
  )
}
