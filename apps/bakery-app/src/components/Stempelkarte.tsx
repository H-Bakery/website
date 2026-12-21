import type { StempelKarte } from '../lib/kunde'
import { Zeichen } from './Zeichen'

/** Das geschwungene H aus dem Schriftzug, für kleine Abdrücke vereinfacht. */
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
        <path
          transform="translate(17.5 14) scale(.8)"
          fill="currentColor"
          fillRule="evenodd"
          d="M0 11C0 1 12 0 12 10Q12 15 10 26Q15 26 20 21C21 9 23 0 27 0C33 0 31 12 25 19Q23 29 26 38C27 41 22 41 21 38Q19 35 20 25Q15 29 10 29C10 35 10 39 6 39Q4 39 6 28C2 26 3 20 7 19C8 8 7 5 4 7C0 9 6 16 2 16Q0 16 0 11ZM25 14C29 8 29 3 28 3Q27 3 25 14Z"
        />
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
            const folge = i - (stand - neu)
            return (
              <li
                key={i}
                className={`feld ${voll ? 'voll' : 'frei'}${
                  ziel ? ' ziel' : ''
                }${voll && folge >= 0 ? ' neu' : ''}`}
                aria-label={`Feld ${i + 1}${ziel ? ', Prämie' : ''}, ${
                  voll ? 'gestempelt' : 'frei'
                }`}
                style={{
                  ['--dreh' as string]: `${DREH[i % DREH.length]}deg`,
                  ['--folge' as string]: Math.min(4, Math.max(0, folge)),
                }}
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
        {neu > 0 && (
          <p role="status" className="zuwachs">
            <Zeichen name="check" />
            {neu} {neu === 1 ? 'neuer Stempel' : 'neue Stempel'}
          </p>
        )}
        <div className="praemie">
          <Zeichen name={praemieBereit ? 'check' : 'geschenk'} />
          <p>
            {praemieBereit
              ? 'Karte voll! Ihre Prämie'
              : `Noch ${Math.max(0, stempelZiel - stand)} Stempel für`}
            <strong>{praemie}</strong>
          </p>
        </div>
      </section>
    </div>
  )
}
