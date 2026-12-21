import { Gutschein, tagLang } from '../lib/kunde'
import { Leer, Zeichen } from './Zeichen'

export function GutscheinKarte({
  gutschein: g,
  zeigen,
}: {
  gutschein: Gutschein
  zeigen: (g: Gutschein) => void
}) {
  const benutzt = Boolean(g.eingeloestAm)
  return (
    <button
      type="button"
      className="gutschein"
      disabled={benutzt}
      onClick={() => zeigen(g)}
    >
      <span className="wert">{g.wert}</span>
      <span className="ticket-text">
        <strong>{g.titel}</strong>
        {g.bedingung && <span className="neben">{g.bedingung}</span>}
        <span className="frist">
          <Zeichen name={benutzt ? 'check' : 'uhr'} />
          {benutzt ? 'Eingelöst' : `Bis ${tagLang(g.gueltigBis)}`}
        </span>
      </span>
      {!benutzt && <Zeichen name="rechts" />}
    </button>
  )
}

export function Gutscheine({
  liste,
  zeigen,
}: {
  liste: Gutschein[]
  zeigen: (g: Gutschein) => void
}) {
  if (!liste.length)
    return (
      <Leer zeichen="gutscheine" titel="Gerade keine Gutscheine">
        <p>Hier finden Sie neue Aktionen, sobald es welche gibt.</p>
        <a className="knopf hell" href="#/karte">
          Zur Stempelkarte
        </a>
      </Leer>
    )
  return (
    <>
      <p className="einleitung">
        Wählen Sie einen Gutschein und zeigen Sie den QR-Code vor dem Bezahlen
        an der Theke. Jeder Gutschein gilt einmal pro Karte.
      </p>
      {liste.map((g) => (
        <GutscheinKarte key={g.id} gutschein={g} zeigen={zeigen} />
      ))}
    </>
  )
}
