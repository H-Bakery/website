import { useState } from 'react'
import { StateView, useAsync } from '@bakery/shared/extern-client'
import {
  core,
  GespeicherteKarte,
  heuteBerlin,
  oeffnungszeitenLaden,
  speichereKarte,
  uebertragenLink,
} from '../lib/kunde'
import { Zeichen } from './Zeichen'

const WOCHENTAGE = [
  'Montag',
  'Dienstag',
  'Mittwoch',
  'Donnerstag',
  'Freitag',
  'Samstag',
  'Sonntag',
]

export function Mehr({
  karte,
  setKarte,
}: {
  karte: GespeicherteKarte
  setKarte: (k: null) => void
}) {
  const [zeigeLink, setZeigeLink] = useState(false)
  const [meldung, setMeldung] = useState('')
  const zeiten = useAsync(() => oeffnungszeitenLaden(), [])
  const heute = new Date(heuteBerlin().date).getUTCDay() || 7
  const link = uebertragenLink(
    karte,
    `${window.location.origin}${window.location.pathname}`
  )
  async function kopieren() {
    try {
      await navigator.clipboard.writeText(link)
      setMeldung('Link kopiert.')
    } catch {
      setMeldung(
        'Automatisches Kopieren ist hier nicht möglich. Markieren und kopieren Sie den Link oben.'
      )
    }
  }

  return (
    <>
      <div className="papier">
        <section className="blatt zeiten abriss">
          <h2>
            <Zeichen name="uhr" />
            Öffnungszeiten
          </h2>
          <StateView state={zeiten}>
            {(z) => (
              <dl>
                {WOCHENTAGE.map((tag, i) => {
                  const zeit = z[String(i + 1)]
                  return (
                    <div
                      key={tag}
                      className="zeile"
                      aria-current={heute === i + 1 ? 'date' : undefined}
                    >
                      <dt>
                        {tag}
                        {heute === i + 1 && <span>Heute</span>}
                      </dt>
                      <dd>
                        {zeit
                          ? `${zeit.opens} – ${zeit.closes} Uhr`
                          : zeit === null
                          ? 'Ruhetag'
                          : 'Keine Angabe'}
                      </dd>
                    </div>
                  )
                })}
              </dl>
            )}
          </StateView>
        </section>
      </div>
      <div className="optionen">
        <details
          onToggle={(e) => {
            if (!e.currentTarget.open) {
              setZeigeLink(false)
              setMeldung('')
            }
          }}
        >
          <summary>
            <Zeichen name="handy" />
            Karte auf ein neues Handy
            <Zeichen name="rechts" />
          </summary>
          <p>
            Öffnen Sie den Link auf Ihrem neuen Handy. Ihre Stempel und
            Gutscheine bleiben erhalten.
          </p>
          <p>
            <strong>Halten Sie den Link geheim.</strong> Wer ihn hat, kann Ihre
            Karte nutzen.
          </p>
          {zeigeLink && <p className="geheim">{link}</p>}
          <button
            type="button"
            className="knopf hell"
            onClick={() => (zeigeLink ? void kopieren() : setZeigeLink(true))}
          >
            {zeigeLink ? 'Link kopieren' : 'Link anzeigen'}
          </button>
          {meldung && <p role="status">{meldung}</p>}
        </details>
        <details>
          <summary>
            <Zeichen name="teilen" />
            App auf den Startbildschirm
            <Zeichen name="rechts" />
          </summary>
          <p>
            Auf dem iPhone wählen Sie in Safari „Teilen“ und dann „Zum
            Home-Bildschirm“.
          </p>
          <p>
            Unter Android finden Sie im Browser-Menü „App installieren“ oder
            „Zum Startbildschirm hinzufügen“.
          </p>
        </details>
        <details>
          <summary>
            <Zeichen name="schloss" />
            Ihre Daten und Karte
            <Zeichen name="rechts" />
          </summary>
          <p>
            Ihre Kartennummer ist{' '}
            <strong>{core.formatCardNumber(karte.kartennummer)}</strong>. Die
            Karte braucht keinen Namen. Wenn Sie vorbestellen, bleiben Name und
            Telefonnummer für die nächste Bestellung auf diesem Gerät
            gespeichert.
          </p>
          <p>
            Sichern Sie vor dem Entfernen den Link unter „Karte auf ein neues
            Handy“.
          </p>
          <button
            type="button"
            className="link"
            onClick={() => {
              if (
                window.confirm(
                  'Karte von diesem Handy entfernen? Ohne den Link zum Übertragen ist sie danach verloren.'
                )
              ) {
                speichereKarte(null)
                setKarte(null)
              }
            }}
          >
            Karte von diesem Handy entfernen
          </button>
        </details>
      </div>
    </>
  )
}
