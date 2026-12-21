import { StateView, useAsync } from '@bakery/shared/extern-client'
import { LEGAL } from '@bakery/shared/legal'

import {
  Bestellung,
  bestellungenLaden,
  euro,
  heuteBerlin,
  tagLang,
} from '../lib/kunde'
import { Leer, Zeichen } from './Zeichen'

const STATUS = {
  eingegangen: ['Eingegangen', 'uhr'],
  rueckfrage: ['Rückfrage', 'frage'],
  bestaetigt: ['Bestätigt', 'check'],
  abgelehnt: ['Nicht möglich', 'zu'],
  storniert: ['Storniert', 'zu'],
  unbekannt: ['Unbekannt', 'uhr'],
} as const

/** Nur zugesagte Termine als nächste Abholung auszeichnen. */
function naechsteAbholung(liste: Bestellung[]) {
  const { date, time } = heuteBerlin()
  return liste
    .filter(
      ({ status, bestaetigt: b }) =>
        status === 'bestaetigt' &&
        b &&
        !b.storniert &&
        (b.abholtag > date ||
          (b.abholtag === date && (!b.abholzeit || b.abholzeit >= time)))
    )
    .sort(({ bestaetigt: a }, { bestaetigt: b }) =>
      `${a?.abholtag}${a?.abholzeit ?? ''}`.localeCompare(
        `${b?.abholtag}${b?.abholzeit ?? ''}`
      )
    )[0]
}

export function Bestellungen({ neu }: { neu: string | null }) {
  const liste = useAsync(() => bestellungenLaden(), [])
  return (
    <>
      {neu && (
        <p className="ok" role="status">
          <Zeichen name="check" />
          Vielen Dank! Ihre Bestellung {neu} ist eingegangen. Die Bestätigung
          sehen Sie hier, sobald die Bäckerei Ihre Bestellung eingeplant hat.
        </p>
      )}
      <StateView state={liste}>
        {(daten) => {
          if (!daten.length)
            return (
              <Leer
                zeichen="bestellen"
                titel={
                  neu ? 'Bestellung wird bearbeitet' : 'Noch keine Bestellungen'
                }
              >
                <p>
                  {neu
                    ? 'Bitte prüfen Sie den Stand in Kürze noch einmal.'
                    : 'Bestellen Sie hier vor. Ihre Abholzeit und die Bestätigung finden Sie anschließend auf dieser Seite.'}
                </p>
                {neu ? (
                  <button
                    type="button"
                    className="knopf"
                    onClick={liste.reload}
                  >
                    Aktualisieren
                  </button>
                ) : (
                  <a className="knopf" href="#/bestellen">
                    Zum Sortiment <Zeichen name="weiter" />
                  </a>
                )}
              </Leer>
            )
          const zuerst = naechsteAbholung(daten)
          const sortiert = zuerst
            ? [zuerst, ...daten.filter((b) => b !== zuerst)]
            : daten
          return (
            <ul className="stapel">
              {sortiert.map((b) => (
                <li key={b.id} className="papier">
                  <Bestellzettel bestellung={b} naechste={b === zuerst} />
                </li>
              ))}
            </ul>
          )
        }}
      </StateView>
    </>
  )
}

function Bestellzettel({
  bestellung: b,
  naechste,
}: {
  bestellung: Bestellung
  naechste: boolean
}) {
  const status = b.bestaetigt?.storniert
    ? 'storniert'
    : Object.hasOwn(STATUS, b.status)
    ? b.status
    : 'unbekannt'
  const [text, zeichen] = STATUS[status]
  const tag = b.bestaetigt?.abholtag ?? b.abholtag
  const zeit = b.bestaetigt ? b.bestaetigt.abholzeit : b.abholzeit
  return (
    <article
      className={`blatt bestellung abriss${naechste ? ' naechste' : ''}`}
    >
      <div className="zeile">
        <h2>Nr. {b.reference}</h2>
        <span className={`status ${status}`}>
          <Zeichen name={zeichen} />
          {text}
        </span>
      </div>
      {tag && status !== 'storniert' && status !== 'abgelehnt' && (
        <div className="termin">
          <span>
            {naechste
              ? 'Nächste Abholung'
              : b.bestaetigt
              ? 'Abholung'
              : 'Gewünschte Abholung'}
          </span>
          <strong>
            {tagLang(tag)}
            {zeit && <time dateTime={zeit}>{zeit} Uhr</time>}
          </strong>
        </div>
      )}
      <ul>
        {b.positionen.map((p, i) => (
          <li key={i}>
            <strong>{p.menge}×</strong> {p.name}
          </li>
        ))}
      </ul>
      {b.summe !== null && (
        <p className="neben">
          Ca. {euro(b.summe)}
          {status !== 'storniert' &&
            status !== 'abgelehnt' &&
            ' · Zahlung bei Abholung'}
        </p>
      )}
      {status === 'eingegangen' && (
        <p className="neben">Die Bestätigung steht noch aus.</p>
      )}
      {(status === 'rueckfrage' || status === 'abgelehnt') && (
        <div className="hinweis">
          <p>
            {status === 'abgelehnt'
              ? 'Diese Bestellung können wir leider nicht annehmen.'
              : b.rueckfrage || 'Bitte melden Sie sich bei uns.'}
          </p>
          <a href={LEGAL.phoneHref} className="link">
            Bäckerei anrufen
          </a>
        </div>
      )}
    </article>
  )
}
