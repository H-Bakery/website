import Image from 'next/image'
import { useState } from 'react'

import { core, euro, Produkt } from '../lib/kunde'
import { Leer, Zeichen } from './Zeichen'

const KATEGORIEN: Record<string, string> = {
  brot: 'Brot',
  broetchen: 'Brötchen',
  brötchen: 'Brötchen',
  kuchen: 'Kuchen',
  gebaeck: 'Gebäck',
  feingebaeck: 'Feingebäck',
  snacks: 'Snacks',
}
function kategorieName(key: string) {
  return (
    KATEGORIEN[key.toLowerCase()] ??
    (key ? key[0].toUpperCase() + key.slice(1) : 'Sonstiges')
  )
}

export type Position = { produkt: Produkt; menge: number }
type MengeAendern = (id: string, menge: number) => void

export function Sortiment({
  produkte,
  korb,
  aendern,
  kategorie,
  setKategorie,
  suche,
  setSuche,
  weiter,
}: {
  produkte: Produkt[]
  korb: Map<string, number>
  aendern: MengeAendern
  kategorie: string
  setKategorie: (wert: string) => void
  suche: string
  setSuche: (wert: string) => void
  weiter: () => void
}) {
  const anzahl = [...korb.values()].reduce((summe, n) => summe + n, 0)
  const kategorien = [
    ...new Set(produkte.map((p) => kategorieName(p.category))),
  ]
  const sichtbar = produkte.filter(
    (p) =>
      (!kategorie || kategorieName(p.category) === kategorie) &&
      p.name
        .toLocaleLowerCase('de')
        .includes(suche.trim().toLocaleLowerCase('de'))
  )
  return (
    <>
      <div className="suche">
        <Zeichen name="suchen" />
        <input
          type="search"
          aria-label="Artikel suchen"
          placeholder="Artikel suchen"
          value={suche}
          onChange={(e) => {
            setSuche(e.target.value)
            setKategorie('')
          }}
        />
        {suche && (
          <button
            type="button"
            aria-label="Suche löschen"
            onClick={() => setSuche('')}
          >
            <Zeichen name="zu" />
          </button>
        )}
      </div>
      <div className="kategorie" role="group" aria-label="Kategorie">
        {['', ...kategorien].map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kategorie === k}
            onClick={() => setKategorie(k)}
          >
            {k || 'Alle'}
          </button>
        ))}
      </div>
      {korb.size >= core.APP_ORDER_MAX_ITEMS && (
        <p role="status" className="hinweis">
          Sie haben die Höchstzahl verschiedener Artikel erreicht.
        </p>
      )}
      {sichtbar.length ? (
        <ul className="produkte">
          {sichtbar.map((produkt) => (
            <Artikel
              key={produkt.id}
              produkt={produkt}
              menge={korb.get(produkt.id) ?? 0}
              voll={korb.size >= core.APP_ORDER_MAX_ITEMS}
              aendern={aendern}
            />
          ))}
        </ul>
      ) : (
        <Leer zeichen="suchen" titel="Keine passenden Artikel">
          <button
            type="button"
            className="knopf hell"
            onClick={() => {
              setSuche('')
              setKategorie('')
            }}
          >
            Alle Artikel anzeigen
          </button>
        </Leer>
      )}
      {anzahl > 0 && (
        <div className="korb-leiste">
          <button className="knopf gross" type="button" onClick={weiter}>
            <Zeichen name="bestellen" />
            Zum Warenkorb <span>{anzahl}</span>
            <Zeichen name="weiter" />
          </button>
        </div>
      )}
    </>
  )
}

// Die Produktbilder der Landingpage liegen bei Pages auf derselben Origin.
// Nur lokale Produktpfade zulassen, ohne Bild bleibt die Zeile vollständig.
function Produktbild({ bild }: { bild: string | null }) {
  const [fehlt, setFehlt] = useState(false)
  if (
    !bild ||
    fehlt ||
    !/^\/assets\/images\/products\/[\w-]+\.(?:svg|webp|jpe?g|png)$/i.test(bild)
  )
    return null
  return (
    <Image
      unoptimized
      alt=""
      width="62"
      height="62"
      src={bild}
      onError={() => setFehlt(true)}
      loading="lazy"
    />
  )
}

export function Artikel({
  produkt: p,
  menge,
  aendern,
  voll,
  kompakt,
}: Position & { aendern: MengeAendern; voll?: boolean; kompakt?: boolean }) {
  return (
    <li className={`produkt${kompakt ? ' kompakt' : ''}`}>
      <div className="artikel">
        {!kompakt && <Produktbild bild={p.image} />}
        <div>
          <strong>{p.name}</strong>
          {!kompakt && p.short_description && (
            <p className="neben">{p.short_description}</p>
          )}
          <div className="preis">
            {p.price === null ? 'Preis offen' : euro(p.price)}
            {p.vegan && <span>Vegan</span>}
          </div>
        </div>
      </div>
      <div className={`menge${menge ? ' gewaehlt' : ''}`}>
        {menge > 0 && (
          <>
            <button
              type="button"
              aria-label={`${p.name}: eins weniger`}
              onClick={() => aendern(p.id, menge - 1)}
            >
              <Zeichen name="minus" />
            </button>
            <output aria-label={`${p.name}: Menge`}>{menge}</output>
          </>
        )}
        <button
          type="button"
          aria-label={`${p.name}: eins mehr`}
          onClick={() => aendern(p.id, menge + 1)}
          disabled={menge >= core.APP_ORDER_MAX_QTY || (!menge && voll)}
        >
          <Zeichen name="plus" />
        </button>
      </div>
    </li>
  )
}
