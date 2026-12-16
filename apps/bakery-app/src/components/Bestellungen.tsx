'use client'

import { StateView, useAsync } from '@bakery/shared/extern-client'
import { LEGAL } from '@bakery/shared/legal'

import { Bestellung, bestellungenLaden, euro, tagLang } from '../lib/kunde'

const STATUS: Record<Bestellung['status'], string> = {
  eingegangen: 'Eingegangen',
  rueckfrage: 'Rückfrage',
  bestaetigt: 'Bestätigt',
  abgelehnt: 'Nicht möglich',
}

/** Eigene Bestellungen mit Stand aus dem Eingang der Bäckerei. */
export function Bestellungen({ neu }: { neu: string | null }) {
  const liste = useAsync(() => bestellungenLaden(), [])
  return (
    <>
      {neu ? (
        <p className="ok" role="status">
          Danke! Ihre Bestellung {neu} ist bei uns eingegangen. Wir bestätigen
          sie hier, sobald wir sie eingeplant haben.
        </p>
      ) : null}
      <StateView
        state={liste}
        isEmpty={(d) => d.length === 0}
        empty="Noch keine Bestellungen. Unter „Bestellen“ können Sie vorbestellen."
      >
        {(bestellungen) => (
          <ul
            style={{
              listStyle: 'none',
              margin: 0,
              padding: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            {bestellungen.map((b) => (
              <li key={b.id} className="blatt bestellung">
                <div className="kopfzeile">
                  <strong>Bestellung {b.reference}</strong>
                  <span className={`status ${b.status}`}>
                    {STATUS[b.status]}
                  </span>
                </div>
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {b.positionen.map((p, i) => (
                    <li key={i}>
                      {p.menge}× {p.name}
                    </li>
                  ))}
                </ul>
                {b.bestaetigt && !b.bestaetigt.storniert ? (
                  <p>
                    Abholung: <strong>{tagLang(b.bestaetigt.abholtag)}</strong>
                    {b.bestaetigt.abholzeit
                      ? `, ${b.bestaetigt.abholzeit} Uhr`
                      : ''}
                  </p>
                ) : b.bestaetigt?.storniert ? (
                  <p className="hinweis">Diese Bestellung wurde storniert.</p>
                ) : b.abholtag ? (
                  <p className="neben">
                    Wunsch: {tagLang(b.abholtag)}
                    {b.abholzeit ? `, ${b.abholzeit} Uhr` : ''}
                  </p>
                ) : null}
                {b.summe ? (
                  <p className="neben">
                    ca. {euro(b.summe)} · bezahlt wird bei Abholung
                  </p>
                ) : null}
                {b.status === 'rueckfrage' && b.rueckfrage ? (
                  <div className="hinweis">
                    <p>
                      <strong>Rückfrage der Bäckerei:</strong> {b.rueckfrage}
                    </p>
                    <a
                      className="knopf klein"
                      href={LEGAL.phoneHref}
                      style={{ marginTop: 10 }}
                    >
                      Bäckerei anrufen
                    </a>
                  </div>
                ) : null}
                {b.status === 'abgelehnt' ? (
                  <p className="neben">
                    Diese Bestellung können wir leider nicht annehmen. Rufen Sie
                    uns gern an: <a href={LEGAL.phoneHref}>{LEGAL.phone}</a>
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </StateView>
    </>
  )
}
