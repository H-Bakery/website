'use client'

import { useState, useRef, useEffect } from 'react'

import { core, GespeicherteKarte, uebertragenLink } from '../lib/kunde'

import { Marke } from './Zeichen'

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
  const dialog = useRef<HTMLElement>(null)
  useEffect(() => {
    dialog.current?.focus()
  }, [])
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
    } catch (e) {
      setGesichert(
        e instanceof Error && e.name === 'AbortError'
          ? null
          : 'Link konnte nicht gesichert werden. Behalten Sie Ihre Karte und kopieren Sie den Link unter „Mehr“.'
      )
    }
  }

  return (
    <main className="spalte stapel wechsel">
      <header className="seitenkopf">
        <Marke />
        <h1>Andere Karte öffnen?</h1>
      </header>
      <section
        className="stapel"
        ref={dialog}
        tabIndex={-1}
        role="alertdialog"
        aria-labelledby="ersetzen-titel"
        aria-describedby="ersetzen-text"
      >
        <div className="blatt">
          <h2 id="ersetzen-titel">Auf diesem Handy ist schon eine Karte</h2>
          <p id="ersetzen-text">
            Der Link öffnet die Karte{' '}
            <strong>{core.formatCardNumber(neuNummer)}</strong>. Auf diesem
            Handy liegt Ihre Karte{' '}
            <strong>{core.formatCardNumber(alt.kartennummer)}</strong>
            {alt.stand?.karten[0]
              ? ` mit ${alt.stand.karten[0].stand} Stempeln`
              : ''}
            . Wenn Sie wechseln, ist die bisherige Karte von diesem Handy weg.
            Ohne ihren Link kommen Sie nicht mehr an Stempel und Gutscheine.
          </p>
          <p className="neben">
            Öffnen Sie nur Links, die Sie selbst von Ihrem anderen Handy
            geschickt haben. Wer den Link hat, kann Ihre Karte nutzen.
          </p>
          <button
            type="button"
            className="knopf hell klein"
            onClick={() => void sichern()}
          >
            Link der alten Karte sichern
          </button>
          {gesichert ? (
            <p className="neben" role="status">
              {gesichert}
            </p>
          ) : null}
        </div>
        <button type="button" className="knopf gross" onClick={onBehalten}>
          Bisherige Karte behalten
        </button>
        <button type="button" className="knopf hell" onClick={onErsetzen}>
          Karte {core.formatCardNumber(neuNummer)} übernehmen
        </button>
      </section>
    </main>
  )
}
