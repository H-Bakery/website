import type { StempelKarte } from '../lib/kunde'

/** Abdruck eines Stempels: eine Brezel im Kreis (Tinte). */
function Abdruck() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <circle
        cx="24"
        cy="24"
        r="21"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
      />
      <circle
        cx="24"
        cy="24"
        r="17"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        strokeDasharray="2 2.5"
      />
      <path
        d="M16 28c-4-3-3-10 3-10 4 0 5 4 5 7m0 0c0-3 1-7 5-7 6 0 7 7 3 10-3 2-6 1-8-3m0 0c-2 4-5 5-8 3m4-1 8-6m-8 0 8 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Leicht verdreht wie von Hand gestempelt - je Feld gleich (kein Zufall beim Neuzeichnen). */
const DREH = [
  -8, 5, -3, 9, -6, 4, -10, 7, -2, 6, -7, 3, -5, 8, -4, 10, -9, 2, -1, 5,
]

export function Stempelkarte({
  karte,
  neu = 0,
  aktion,
}: {
  karte: StempelKarte
  /** So viele zuletzt dazugekommene Stempel springen ein. */
  neu?: number
  aktion?: React.ReactNode
}) {
  const felder = Array.from({ length: karte.stempelZiel }, (_, i) => i)
  const fehlen = Math.max(0, karte.stempelZiel - karte.stand)
  return (
    <div className="stempelkarte-huelle">
      <section className="stempelkarte" aria-label={karte.name}>
        <div className="karte-kopf">
          <h2>{karte.name}</h2>
          <span className="zaehler">
            {karte.stand} von {karte.stempelZiel}
          </span>
        </div>
        <ol
          className="felder"
          aria-label={`${karte.stand} von ${karte.stempelZiel} Stempeln`}
        >
          {felder.map((i) => {
            const letztes = i === karte.stempelZiel - 1
            const voll = i < karte.stand
            if (letztes && !voll) {
              return (
                <li
                  key={i}
                  className={`feld praemie${
                    karte.praemieBereit ? ' bereit' : ''
                  }`}
                >
                  Prämie
                </li>
              )
            }
            return voll ? (
              <li
                key={i}
                className={`feld voll${i >= karte.stand - neu ? ' neu' : ''}`}
                style={{ ['--dreh' as string]: `${DREH[i % DREH.length]}deg` }}
              >
                <Abdruck />
              </li>
            ) : (
              <li key={i} className="feld leer">
                {i + 1}
              </li>
            )
          })}
        </ol>
        <div className="karte-fuss">
          <p>
            {karte.praemieBereit ? (
              <>
                <strong>Ihre Karte ist voll!</strong> {karte.praemie} - zeigen
                Sie die Karte an der Theke.
              </>
            ) : (
              <>
                Noch <strong>{fehlen}</strong> bis: {karte.praemie}
                {karte.tageslimit ? (
                  <span className="sr">
                    . Höchstens {karte.tageslimit} Stempel am Tag.
                  </span>
                ) : null}
              </>
            )}
          </p>
          {aktion}
        </div>
      </section>
    </div>
  )
}
