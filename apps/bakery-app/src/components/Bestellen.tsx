'use client'

import { useMemo, useState } from 'react'

import { errorMessage, StateView, useAsync } from '@bakery/shared/extern-client'

import {
  abholtage,
  abholzeiten,
  bestellen,
  euro,
  heuteBerlin,
  ladeKarte,
  neueBestellId,
  oeffnungszeitenLaden,
  Produkt,
  sortimentLaden,
  tagKurz,
  tagLang,
} from '../lib/kunde'

const KATEGORIEN: Record<string, string> = {
  brot: 'Brot',
  broetchen: 'Brötchen',
  bröetchen: 'Brötchen',
  kuchen: 'Kuchen',
  gebaeck: 'Gebäck',
  feingebaeck: 'Feingebäck',
  snacks: 'Snacks',
}

function kategorieName(key: string): string {
  return (
    KATEGORIEN[key] ?? (key ? key[0].toUpperCase() + key.slice(1) : 'Sonstiges')
  )
}

type Korb = Record<string, number>

/**
 * Vorbestellen: Artikel wählen → Abholung → Absenden. Die Bestellung geht in
 * den Eingang der Bäckerei; erst wenn sie dort übernommen ist, ist sie fest.
 */
export function Bestellen({
  online,
  onFertig,
}: {
  online: boolean
  onFertig: (reference: string) => void
}) {
  const daten = useAsync(
    () => Promise.all([sortimentLaden(), oeffnungszeitenLaden()]),
    []
  )
  const [schritt, setSchritt] = useState<'auswahl' | 'abholung'>('auswahl')
  const [korb, setKorb] = useState<Korb>({})
  const [kategorie, setKategorie] = useState<string | null>(null)

  return (
    <StateView state={daten}>
      {([produkte, zeiten]) =>
        schritt === 'auswahl' ? (
          <Auswahl
            produkte={produkte}
            korb={korb}
            setKorb={setKorb}
            kategorie={kategorie}
            setKategorie={setKategorie}
            weiter={() => setSchritt('abholung')}
          />
        ) : (
          <Abholung
            produkte={produkte}
            zeiten={zeiten}
            korb={korb}
            online={online}
            zurueck={() => setSchritt('auswahl')}
            onFertig={onFertig}
          />
        )
      }
    </StateView>
  )
}

function Auswahl({
  produkte,
  korb,
  setKorb,
  kategorie,
  setKategorie,
  weiter,
}: {
  produkte: Produkt[]
  korb: Korb
  setKorb: (k: Korb) => void
  kategorie: string | null
  setKategorie: (k: string | null) => void
  weiter: () => void
}) {
  const kategorien = useMemo(
    () => [...new Set(produkte.map((p) => p.category || ''))],
    [produkte]
  )
  const aktiv = kategorie ?? kategorien[0] ?? ''
  const sichtbar = produkte.filter((p) => (p.category || '') === aktiv)
  const anzahl = Object.values(korb).reduce((a, b) => a + b, 0)
  const summe = produkte.reduce(
    (s, p) => s + (korb[p.id] ?? 0) * (p.price ?? 0),
    0
  )
  const setze = (id: string, menge: number) => {
    const next = { ...korb }
    if (menge <= 0) delete next[id]
    else next[id] = Math.min(20, menge)
    setKorb(next)
  }
  return (
    <>
      <p className="neben">
        Bestellen Sie bis zu 14 Tage im Voraus, für heute mit einer Stunde
        Vorlauf. Bezahlt wird bei Abholung im Laden.
      </p>
      <div className="kategorie" role="group" aria-label="Kategorie">
        {kategorien.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={k === aktiv}
            onClick={() => setKategorie(k)}
          >
            {kategorieName(k)}
          </button>
        ))}
      </div>
      <ul className="produkte">
        {sichtbar.map((p) => {
          const menge = korb[p.id] ?? 0
          return (
            <li key={p.id} className="produkt">
              <div>
                <div className="name">{p.name}</div>
                {p.price !== null ? (
                  <div className="preis">{euro(p.price)}</div>
                ) : null}
                {p.vegan ? <div className="neben">vegan</div> : null}
              </div>
              <div className="menge">
                {menge > 0 ? (
                  <>
                    <button
                      type="button"
                      aria-label={`${p.name}: eins weniger`}
                      onClick={() => setze(p.id, menge - 1)}
                    >
                      −
                    </button>
                    <output aria-label={`${p.name}: Menge`}>{menge}</output>
                  </>
                ) : null}
                <button
                  type="button"
                  aria-label={`${p.name}: eins mehr`}
                  onClick={() => setze(p.id, menge + 1)}
                  disabled={menge >= 20}
                >
                  +
                </button>
              </div>
            </li>
          )
        })}
      </ul>
      {anzahl > 0 ? (
        <div className="korb-leiste">
          <button type="button" className="knopf gross" onClick={weiter}>
            Weiter zur Abholung · {anzahl}{' '}
            {anzahl === 1 ? 'Artikel' : 'Artikel'}
            {summe > 0 ? ` · ca. ${euro(summe)}` : ''}
          </button>
        </div>
      ) : null}
    </>
  )
}

function Abholung({
  produkte,
  zeiten,
  korb,
  online,
  zurueck,
  onFertig,
}: {
  produkte: Produkt[]
  zeiten: Parameters<typeof abholtage>[0]
  korb: Korb
  online: boolean
  zurueck: () => void
  onFertig: (reference: string) => void
}) {
  const { date: heute, time: jetzt } = heuteBerlin()
  const tage = abholtage(zeiten, heute, jetzt)
  const kontakt = ladeKarte()?.kontakt
  const [tag, setTag] = useState<string>(tage[0] ?? '')
  const zeitenAmTag = tag ? abholzeiten(zeiten, tag, heute, jetzt) : []
  const [zeit, setZeit] = useState<string>('')
  const [name, setName] = useState(kontakt?.name ?? '')
  const [telefon, setTelefon] = useState(kontakt?.telefon ?? '')
  const [anmerkung, setAnmerkung] = useState('')
  const [bestellId] = useState(() => neueBestellId())
  const [sendet, setSendet] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)

  const positionen = produkte
    .filter((p) => korb[p.id])
    .map((p) => ({ produkt: p, menge: korb[p.id] }))
  const summe = positionen.reduce(
    (s, { produkt, menge }) => s + (produkt.price ?? 0) * menge,
    0
  )
  const gueltigeZeit = zeitenAmTag.includes(zeit) ? zeit : ''

  async function absenden(e: React.FormEvent) {
    e.preventDefault()
    setFehler(null)
    if (!tag || !gueltigeZeit) {
      setFehler('Bitte Abholtag und Uhrzeit wählen.')
      return
    }
    setSendet(true)
    try {
      const res = await bestellen({
        bestellId,
        positionen: positionen.map(({ produkt, menge }) => ({
          produktId: produkt.id,
          menge,
        })),
        abholtag: tag,
        abholzeit: gueltigeZeit,
        name: name.trim(),
        telefon: telefon.trim(),
        anmerkung: anmerkung.trim(),
      })
      onFertig(res.reference)
    } catch (error) {
      setFehler(errorMessage(error))
    } finally {
      setSendet(false)
    }
  }

  return (
    <form
      className="inhalt-form"
      onSubmit={absenden}
      style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
    >
      <button
        type="button"
        className="link"
        onClick={zurueck}
        style={{ alignSelf: 'flex-start' }}
      >
        ← Artikel ändern
      </button>
      <div className="zettel">
        <h2 style={{ fontSize: 'var(--fs-l)' }}>Ihre Bestellung</h2>
        <ul>
          {positionen.map(({ produkt, menge }) => (
            <li key={produkt.id}>
              {menge}× {produkt.name}
            </li>
          ))}
        </ul>
        {summe > 0 ? (
          <p className="neben" style={{ marginTop: 8 }}>
            ca. {euro(summe)} · bezahlt wird bei Abholung
          </p>
        ) : null}
      </div>

      <fieldset
        className="feld-gruppe"
        style={{ border: 0, padding: 0, margin: 0 }}
      >
        <legend
          style={{ fontWeight: 700, fontSize: 'var(--fs-s)', marginBottom: 6 }}
        >
          Abholtag
        </legend>
        {tage.length === 0 ? (
          <p className="hinweis">
            In den nächsten Tagen ist keine Abholung möglich.
          </p>
        ) : (
          <div className="wahl">
            {tage.map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={d === tag}
                aria-label={tagLang(d)}
                onClick={() => setTag(d)}
              >
                {d === heute ? 'Heute' : tagKurz(d)}
              </button>
            ))}
          </div>
        )}
      </fieldset>
      {tag ? (
        <fieldset
          className="feld-gruppe"
          style={{ border: 0, padding: 0, margin: 0 }}
        >
          <legend
            style={{
              fontWeight: 700,
              fontSize: 'var(--fs-s)',
              marginBottom: 6,
            }}
          >
            Uhrzeit am {tagLang(tag)}
          </legend>
          <div className="wahl">
            {zeitenAmTag.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={t === gueltigeZeit}
                onClick={() => setZeit(t)}
              >
                {t}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}
      <div className="feld-gruppe">
        <label htmlFor="b-name">Name</label>
        <input
          id="b-name"
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={80}
        />
      </div>
      <div className="feld-gruppe">
        <label htmlFor="b-tel">Telefon für Rückfragen</label>
        <input
          id="b-tel"
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          value={telefon}
          onChange={(e) => setTelefon(e.target.value)}
          required
          maxLength={24}
        />
      </div>
      <div className="feld-gruppe">
        <label htmlFor="b-anm">Anmerkung (freiwillig)</label>
        <textarea
          id="b-anm"
          rows={2}
          value={anmerkung}
          onChange={(e) => setAnmerkung(e.target.value)}
          maxLength={300}
        />
      </div>
      {fehler ? (
        <p className="fehler" role="alert">
          {fehler}
        </p>
      ) : null}
      {!online ? (
        <p className="hinweis">Zum Bestellen brauchen Sie eine Verbindung.</p>
      ) : null}
      <button
        type="submit"
        className="knopf gross"
        disabled={sendet || !online}
      >
        {sendet ? 'Wird gesendet …' : 'Bestellung senden'}
      </button>
      <p className="neben">
        Ihre Bestellung geht an die Bäckerei. Sobald sie bestätigt ist, sehen
        Sie es unter „Bestellungen“. Name und Telefon nutzen wir nur für diese
        Bestellung.
      </p>
    </form>
  )
}
