import type { StempelKarte } from '../lib/kunde'
import { Zeichen } from './Zeichen'

/** Ungleichmäßige Kreislinie, unterbrochener Innenring, ausgesparte Einschnitte. */
function Abdruck({ praemie }: { praemie: boolean }) {
  return (
    <svg
      className="abdruck"
      viewBox="0 0 60 60"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
    >
      <path
        d="M57 30C57 45 45.4 57.4 30 57 14 56.8 2.8 46 3 30 3.1 15 14 3.5 30 3 46 2.5 57.2 15 57 30Z"
        strokeWidth="3.3"
        strokeDasharray="49 0.8 76 1.3 28 1 15"
      />
      <circle
        cx="30"
        cy="30"
        r="22.5"
        strokeWidth="1.5"
        strokeDasharray="2 2.7"
      />
      {praemie ? (
        <path
          strokeWidth="2.8"
          strokeLinejoin="round"
          d="M19 30h22v12H19zm-2-5h26v5H17zm13 0v16m0-16c-1-11-12-10-9-3 1 2 6 3 9 3 1-11 12-10 9-3-1 2-6 3-9 3Z"
        />
      ) : (
        <g transform="rotate(-12 30 30)">
          <path
            fill="currentColor"
            stroke="none"
            d="M14 34C14 17 42 13 46 32Q47 39 40 39H20Q14 39 14 34Z"
          />
          <path
            stroke="var(--hb-tuete)"
            strokeWidth="2.4"
            strokeLinecap="round"
            d="m21 23 3 5m3-7 3 5m3-5 3 5"
          />
        </g>
      )}
    </svg>
  )
}

const DREH = [-9, 12, -4, 17, -8, 6, -13, 9, -2, 5]

export function Stempelkarte({
  karte,
  neu,
}: {
  karte: StempelKarte
  neu: number
}) {
  const { name, stand, stempelZiel, praemieBereit, praemie } = karte
  const anzahl = `${stand} von ${stempelZiel}`
  const felder = Array.from({ length: stempelZiel }, (_, i) => i)
  return (
    <div className="papier">
      <section
        className={`stempelkarte abriss${praemieBereit ? ' bereit' : ''}`}
        aria-label={name}
      >
        <div className="zeile">
          <h2>{name}</h2>
          <strong className="zaehler" aria-live="polite">
            {anzahl}
          </strong>
        </div>
        <ol
          className="felder"
          aria-label={`${anzahl} Stempeln`}
          style={{
            gridTemplateColumns: `repeat(${Math.min(
              stempelZiel,
              5
            )}, minmax(0, 1fr))`,
          }}
        >
          {felder.map((i) => {
            const ziel = i === stempelZiel - 1
            const voll = i < stand
            return (
              <li
                key={i}
                className={`feld ${voll ? 'voll' : 'frei'}${
                  ziel ? ' ziel' : ''
                }${voll && i >= stand - neu ? ' neu' : ''}`}
                aria-label={`Feld ${i + 1}${ziel ? ', Prämie' : ''}, ${
                  voll ? 'gestempelt' : 'frei'
                }`}
                style={{ ['--dreh' as string]: `${DREH[i % DREH.length]}deg` }}
              >
                {voll ? (
                  <Abdruck praemie={ziel} />
                ) : ziel ? (
                  <Zeichen name="geschenk" />
                ) : (
                  i + 1
                )}
              </li>
            )
          })}
        </ol>
        <div className="praemie">
          <Zeichen name={praemieBereit ? 'check' : 'geschenk'} />
          <p>
            {praemieBereit
              ? 'Karte voll! Ihre Prämie'
              : `Noch ${stempelZiel - stand} Stempel für`}
            <strong>{praemie}</strong>
          </p>
        </div>
      </section>
    </div>
  )
}
