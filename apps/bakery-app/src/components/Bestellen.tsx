'use client'

import { useEffect, useRef, useState } from 'react'
import { errorMessage, StateView, useAsync } from '@bakery/shared/extern-client'

import {
  Abholtage,
  abholkalenderLaden,
  abholtage,
  abholzeiten,
  bestellen,
  BestellEingabe,
  core,
  euro,
  heuteBerlin,
  ladeKarte,
  neueBestellId,
  Oeffnungszeiten,
  Produkt,
  sortimentLaden,
  tagKurz,
  tagLang,
  tagZeit,
} from '../lib/kunde'
import { Sortiment, Artikel, Position } from './Sortiment'
import { Leer, Zeichen } from './Zeichen'

type Props = { online: boolean; onFertig: (reference: string) => void }

export function Bestellen({ online, onFertig }: Props) {
  const daten = useAsync(
    () => Promise.all([sortimentLaden(), abholkalenderLaden()]),
    []
  )
  return (
    <StateView state={daten}>
      {([produkte, kalender]) =>
        produkte.length ? (
          <Vorbestellung
            produkte={produkte}
            zeiten={kalender.zeiten}
            abholtage={kalender.abholtage}
            online={online}
            onFertig={onFertig}
          />
        ) : (
          <Leer zeichen="bestellen" titel="Zurzeit ist das Sortiment leer">
            <p>
              Es stehen gerade keine Artikel zur Vorbestellung bereit. Schauen
              Sie später wieder vorbei.
            </p>
            <button type="button" className="knopf hell" onClick={daten.reload}>
              Neu laden
            </button>
          </Leer>
        )
      }
    </StateView>
  )
}

const SCHRITTE = ['Sortiment', 'Warenkorb', 'Zusammenfassung'] as const
type Schritt = (typeof SCHRITTE)[number]
type Bestellinhalt = Omit<BestellEingabe, 'bestellId'>

function Vorbestellung({
  produkte,
  zeiten,
  abholtage: kalender,
  online,
  onFertig,
}: Props & {
  produkte: Produkt[]
  zeiten: Oeffnungszeiten
  abholtage?: Abholtage
}) {
  const [schritt, setSchritt] = useState<Schritt>('Sortiment')
  const [korb, setKorb] = useState(new Map<string, number>())
  const [kategorie, setKategorie] = useState('')
  const [suche, setSuche] = useState('')
  const [versuch, setVersuch] = useState(() => ({
    bestellId: neueBestellId(),
    inhalt: '',
  }))
  const [entwurf, setEntwurf] = useState(() => {
    const kontakt = ladeKarte()?.kontakt
    const { date, time } = heuteBerlin()
    return {
      abholtag: abholtage(zeiten, date, time, kalender)[0] ?? '',
      abholzeit: '',
      name: kontakt?.name ?? '',
      telefon: kontakt?.telefon ?? '',
      anmerkung: '',
    }
  })
  const [summe, setSumme] = useState<number | null>(null)
  const [fehler, setFehler] = useState('')
  const [feld, setFeld] = useState('')
  const [sendet, setSendet] = useState(false)
  const titel = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    document.documentElement.scrollTop = 0
    titel.current?.focus({ preventScroll: true })
  }, [schritt])

  const positionen = produkte
    .filter((p) => korb.has(p.id))
    .map((produkt) => ({ produkt, menge: korb.get(produkt.id) ?? 0 }))
  const { date, time } = heuteBerlin()
  const tage = abholtage(zeiten, date, time, kalender)
  const uhrzeiten = tage.includes(entwurf.abholtag)
    ? abholzeiten(zeiten, entwurf.abholtag, date, time, kalender)
    : []

  function feldProps(name: keyof typeof entwurf) {
    return {
      id: 'b-' + name,
      'aria-invalid': feld === name,
      'aria-describedby': feld === name ? 'feld-fehler' : undefined,
    }
  }

  function wechseln(ziel: Schritt) {
    setFehler('')
    setFeld('')
    setSchritt(ziel)
  }
  function aendern(id: string, menge: number) {
    const neu = new Map(korb)
    if (menge <= 0) neu.delete(id)
    else neu.set(id, menge)
    setKorb(neu)
    if (!neu.size && schritt === 'Warenkorb') {
      setSuche('')
      setKategorie('')
      wechseln('Sortiment')
    }
  }
  const eingabe: Bestellinhalt = {
    ...entwurf,
    positionen: positionen.map(({ produkt, menge }) => ({
      produktId: produkt.id,
      menge,
    })),
    name: entwurf.name.trim(),
    telefon: entwurf.telefon.trim(),
    anmerkung: entwurf.anmerkung.trim(),
  }

  // Dieselbe Prüfung und Preisschätzung wie im Eingang.
  function pruefen() {
    const jetzt = heuteBerlin()
    const result = core.validateAppOrder(
      { bestellId: versuch.bestellId, ...eingabe },
      {
        products: produkte,
        today: jetzt.date,
        nowTime: jetzt.time,
        hoursOn: (datum: string) => tagZeit(zeiten, datum, kalender),
      }
    )
    if ('message' in result) {
      setSchritt('Warenkorb')
      setFeld(result.field)
      setFehler(result.message)
      requestAnimationFrame(() =>
        document.getElementById('b-' + result.field)?.focus()
      )
      return false
    }
    setSumme(result.order.estimate)
    return true
  }
  async function senden() {
    if (!online || sendet || !pruefen()) return
    // Nach einem Timeout kann die Bestellung schon eingegangen sein. Nur
    // identische, bereinigte Daten dürfen dieselbe Kennung wiederverwenden.
    const inhalt = JSON.stringify(eingabe)
    const bestellId =
      versuch.inhalt && versuch.inhalt !== inhalt
        ? neueBestellId()
        : versuch.bestellId
    setFehler('')
    setSendet(true)
    try {
      const antwort = await bestellen({ bestellId, ...eingabe })
      onFertig(antwort.reference)
    } catch (error) {
      setVersuch({ bestellId, inhalt })
      setFehler(errorMessage(error))
      setSendet(false)
    }
  }

  const meldung = fehler && (
    <p id="feld-fehler" role="alert" className="fehler">
      {fehler}
    </p>
  )
  const terminFehlt = feld === 'abholtag' || feld === 'abholzeit'
  const auswahl = schritt === 'Sortiment'
  const warenkorb = schritt === 'Warenkorb'
  return (
    <>
      <header className="schritt">
        <div className="zeile">
          {!auswahl && (
            <button
              className="link"
              type="button"
              disabled={sendet}
              onClick={() => wechseln(warenkorb ? 'Sortiment' : 'Warenkorb')}
            >
              <Zeichen name="links" />
              {warenkorb ? 'Sortiment' : 'Warenkorb'}
            </button>
          )}
          <span className="schrittnr">
            Schritt {SCHRITTE.indexOf(schritt) + 1} von {SCHRITTE.length}
          </span>
        </div>
        <h1 ref={titel} tabIndex={-1}>
          {auswahl ? 'Vorbestellen' : schritt}
        </h1>
      </header>
      {auswahl ? (
        <Sortiment
          produkte={produkte}
          korb={korb}
          aendern={aendern}
          suche={suche}
          setSuche={setSuche}
          kategorie={kategorie}
          setKategorie={setKategorie}
          weiter={() => wechseln('Warenkorb')}
        />
      ) : warenkorb ? (
        <form
          className="stapel"
          noValidate
          onChange={() => {
            setFehler('')
            setFeld('')
          }}
          onSubmit={(e) => {
            e.preventDefault()
            if (pruefen()) wechseln('Zusammenfassung')
          }}
        >
          <ul className="produkte">
            {positionen.map(({ produkt, menge }) => (
              <Artikel
                key={produkt.id}
                produkt={produkt}
                menge={menge}
                aendern={aendern}
                kompakt
              />
            ))}
          </ul>
          <fieldset>
            <legend>Abholung im Laden</legend>
            {tage.length === 0 ? (
              <p className="hinweis">
                Derzeit ist kein Abholtermin verfügbar. Bitte versuchen Sie es
                später noch einmal.
              </p>
            ) : (
              <div className="terminwahl">
                <label>
                  Abholtag
                  <select
                    {...feldProps('abholtag')}
                    required
                    value={
                      tage.includes(entwurf.abholtag) ? entwurf.abholtag : ''
                    }
                    onChange={(e) =>
                      setEntwurf({
                        ...entwurf,
                        abholtag: e.target.value,
                        abholzeit: '',
                      })
                    }
                  >
                    <option disabled value="">
                      Tag wählen
                    </option>
                    {tage.map((tag) => (
                      <option key={tag} value={tag}>
                        {tagKurz(tag)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Uhrzeit
                  <select
                    {...feldProps('abholzeit')}
                    required
                    value={
                      uhrzeiten.includes(entwurf.abholzeit)
                        ? entwurf.abholzeit
                        : ''
                    }
                    onChange={(e) =>
                      setEntwurf({ ...entwurf, abholzeit: e.target.value })
                    }
                  >
                    <option disabled value="">
                      Zeit wählen
                    </option>
                    {uhrzeiten.map((t) => (
                      <option key={t} value={t}>
                        {t} Uhr
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {terminFehlt && meldung}
          </fieldset>
          <fieldset>
            <legend>Ihre Kontaktdaten</legend>
            <label>
              Name
              <input
                {...feldProps('name')}
                autoComplete="name"
                required
                maxLength={80}
                value={entwurf.name}
                onChange={(e) =>
                  setEntwurf({ ...entwurf, name: e.target.value })
                }
              />
            </label>
            <label>
              Telefon für Rückfragen
              <input
                {...feldProps('telefon')}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                required
                maxLength={24}
                value={entwurf.telefon}
                onChange={(e) =>
                  setEntwurf({ ...entwurf, telefon: e.target.value })
                }
              />
            </label>
            <label>
              Anmerkung (freiwillig)
              <textarea
                {...feldProps('anmerkung')}
                rows={2}
                maxLength={300}
                value={entwurf.anmerkung}
                onChange={(e) =>
                  setEntwurf({ ...entwurf, anmerkung: e.target.value })
                }
              />
            </label>
          </fieldset>

          {!terminFehlt && meldung}
          <button type="submit" className="knopf gross" disabled={!tage.length}>
            Bestellung prüfen <Zeichen name="weiter" />
          </button>
        </form>
      ) : (
        <>
          <Zusammenfassung
            positionen={positionen}
            eingabe={eingabe}
            summe={summe}
          />
          <p className="neben">
            Sie bezahlen bei Abholung. Die Bäckerei muss Ihre Bestellung noch
            bestätigen.
          </p>
          {meldung}
          {!online && (
            <p className="hinweis">
              Zum Senden brauchen Sie eine Internetverbindung.
            </p>
          )}
          <button
            type="button"
            className="knopf gross"
            disabled={!online || sendet}
            onClick={senden}
          >
            {sendet ? 'Wird gesendet …' : 'Bestellung senden'}
            <Zeichen name="weiter" />
          </button>
        </>
      )}
    </>
  )
}

function Zusammenfassung({
  positionen,
  eingabe,
  summe,
}: {
  positionen: Position[]
  eingabe: Bestellinhalt
  summe: number | null
}) {
  return (
    <div className="papier">
      <article className="zettel abriss">
        <h2>
          <Zeichen name="kalender" />
          Abholung im Laden
        </h2>
        <p>
          {tagLang(eingabe.abholtag)}
          <br />
          <strong>{eingabe.abholzeit} Uhr</strong>
        </p>
        <ul>
          {positionen.map(({ produkt, menge }) => (
            <li key={produkt.id} className="zeile">
              <span>
                <strong>{menge}×</strong> {produkt.name}
              </span>
              <span>
                {produkt.price === null
                  ? 'Preis offen'
                  : `je ${euro(produkt.price)}`}
              </span>
            </li>
          ))}
        </ul>
        <p className="zeile gesamt">
          <strong>Gesamt</strong>
          <strong>
            {summe === null ? 'Preis offen' : `ca. ${euro(summe)}`}
          </strong>
        </p>
        <h2>Kontakt</h2>
        <p>
          {eingabe.name}
          <br />
          {eingabe.telefon}
        </p>
        {eingabe.anmerkung && (
          <p className="anmerkung">
            <strong>Anmerkung</strong>
            <br />
            {eingabe.anmerkung}
          </p>
        )}
      </article>
    </div>
  )
}
