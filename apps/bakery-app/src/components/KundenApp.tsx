'use client'

import { Fragment, useCallback, useEffect, useRef, useState } from 'react'

import { errorMessage, useOnline } from '@bakery/shared/extern-client'

import {
  anmelden,
  ausLink,
  core,
  GespeicherteKarte,
  Gutschein,
  karteAnlegen,
  ladeKarte,
  Stand,
  standLaden,
} from '../lib/kunde'
import { Bestellen } from './Bestellen'
import { Bestellungen } from './Bestellungen'
import { Gutscheine, GutscheinKarte } from './Gutscheine'
import { Mehr } from './Mehr'
import { Marke, Zeichen } from './Zeichen'
import { KarteErsetzen } from './KarteErsetzen'
import { QrVollbild } from './QrVollbild'
import { Stempelkarte } from './Stempelkarte'

const NAVIGATION = {
  karte: 'Karte',
  gutscheine: 'Gutscheine',
  bestellen: 'Bestellen',
  bestellungen: 'Abholung',
  mehr: 'Mehr',
}
type Seite = keyof typeof NAVIGATION
const SEITEN = Object.keys(NAVIGATION) as Seite[]
const TITEL = {
  ...NAVIGATION,
  karte: 'Meine Karte',
  bestellungen: 'Bestellungen',
  bestellen: 'Vorbestellen',
}

function seiteAusHash(hash: string): Seite {
  const s = hash.replace(/^#\/?/, '') as Seite
  return SEITEN.includes(s) ? s : 'karte'
}

/** Die Kunden-App: eine Seite, Navigation über `#/…` (statischer Export, offline). */
export function KundenApp() {
  const online = useOnline()
  const [bereit, setBereit] = useState(false)
  const [karte, setKarte] = useState<GespeicherteKarte | null>(null)
  const [seite, setSeite] = useState<Seite>('karte')
  const [fehler, setFehler] = useState<string | null>(null)
  // Übertragen-Link einer ANDEREN Karte, während schon eine Karte auf dem
  // Handy liegt: erst nach ausdrücklicher Bestätigung ersetzen (Review #274) -
  // sonst übernimmt ein fremder Link das Handy samt Stempeln und Bestellungen.
  const [ersetzen, setErsetzen] = useState<{
    alt: GespeicherteKarte
    neu: { kartennummer: string; geheimnis: string }
  } | null>(null)

  const mitLinkAnmelden = useCallback(
    (link: { kartennummer: string; geheimnis: string }) => {
      setBereit(false)
      setFehler(null)
      anmelden(link.kartennummer, link.geheimnis)
        .then((k) => setKarte(k))
        .catch((e) => {
          setKarte(ladeKarte())
          setFehler(errorMessage(e))
        })
        .finally(() => setBereit(true))
    },
    []
  )

  /** `#karte=…` in der Adresse? Dann anmelden - oder erst fragen. */
  const linkPruefen = useCallback((): boolean => {
    const link = ausLink(window.location.hash)
    if (!link) return false
    history.replaceState(null, '', window.location.pathname)
    const vorhanden = ladeKarte()
    if (vorhanden && vorhanden.kartennummer !== link.kartennummer) {
      setKarte(vorhanden)
      setErsetzen({ alt: vorhanden, neu: link })
      setBereit(true)
    } else {
      mitLinkAnmelden(link)
    }
    return true
  }, [mitLinkAnmelden])

  // Karte vom Handy, Übertragen-Link, Hash-Navigation
  useEffect(() => {
    if (!linkPruefen()) {
      setKarte(ladeKarte())
      setSeite(seiteAusHash(window.location.hash))
      setBereit(true)
    }
    // Ein Link kann auch in einem offenen Tab ankommen (nur der Hash ändert sich)
    const onHash = () => {
      if (!linkPruefen()) setSeite(seiteAusHash(window.location.hash))
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [linkPruefen])

  if (!bereit) {
    return (
      <div className="spalte">
        <p className="laden" role="status">
          Ihre Karte wird geladen …
        </p>
      </div>
    )
  }
  if (ersetzen) {
    return (
      <div className="hb-app">
        <KarteErsetzen
          alt={ersetzen.alt}
          neuNummer={ersetzen.neu.kartennummer}
          onBehalten={() => setErsetzen(null)}
          onErsetzen={() => {
            const neu = ersetzen.neu
            setErsetzen(null)
            mitLinkAnmelden(neu)
          }}
        />
      </div>
    )
  }
  return (
    <div className="hb-app">
      {fehler && karte ? (
        <p className="fehler spalte" role="alert">
          {fehler}
        </p>
      ) : null}
      {karte ? (
        <MitKarte
          karte={karte}
          setKarte={setKarte}
          seite={seite}
          online={online}
        />
      ) : (
        <Willkommen online={online} fehler={fehler} onKarte={setKarte} />
      )}
    </div>
  )
}

function OfflineHinweis({
  online,
  stand,
}: {
  online: boolean
  stand?: string | null
}) {
  if (online) return null
  return (
    <div className="hinweis offline" role="status">
      <Zeichen name="offline" />
      <p>
        <strong>Sie sind offline.</strong> Sie können den QR-Code trotzdem
        zeigen.
        {stand && (
          <span>
            Stand vom{' '}
            {new Date(stand).toLocaleString('de-DE', {
              dateStyle: 'short',
              timeStyle: 'short',
              timeZone: 'Europe/Berlin',
            })}{' '}
            Uhr
          </span>
        )}
      </p>
    </div>
  )
}

// ------------------------------------------------------------- Willkommen

function Willkommen({
  online,
  fehler,
  onKarte,
}: {
  online: boolean
  fehler: string | null
  onKarte: (k: GespeicherteKarte) => void
}) {
  const [laeuft, setLaeuft] = useState(false)
  const [meldung, setMeldung] = useState<string | null>(fehler)
  async function anlegen() {
    setLaeuft(true)
    setMeldung(null)
    try {
      onKarte(await karteAnlegen())
    } catch (e) {
      setMeldung(errorMessage(e))
    } finally {
      setLaeuft(false)
    }
  }
  return (
    <main className="willkommen">
      <header className="foto">
        <div className="spalte">
          <Marke />
          <h1>
            Herzlich
            <br />
            willkommen!
          </h1>
        </div>
      </header>
      <div className="spalte stapel">
        <h2>Ihre digitale Kundenkarte</h2>
        <ul className="vorteile">
          <li>
            <Zeichen name="qr" />
            Zeigen Sie an der Theke Ihren QR-Code und sammeln Sie Stempel. Das
            geht auch offline.
          </li>
          <li>
            <Zeichen name="gutscheine" />
            Lösen Sie Ihre Gutscheine beim Einkauf ein.
          </li>
          <li>
            <Zeichen name="bestellen" />
            Bestellen Sie vor und holen Sie Ihre Auswahl bei uns ab.
          </li>
        </ul>
        <p>
          Ihre Karte bleibt auf diesem Gerät. Sie brauchen weder E-Mail-Adresse
          noch Passwort.
        </p>
        {!online && (
          <p className="hinweis" role="status">
            Zum Anlegen Ihrer Karte brauchen Sie eine Internetverbindung.
          </p>
        )}
        {meldung && (
          <p className="fehler" role="alert">
            {meldung}
          </p>
        )}
        <button
          type="button"
          className="knopf gross"
          onClick={anlegen}
          disabled={laeuft || !online}
        >
          {laeuft ? 'Karte wird angelegt …' : 'Karte anlegen'}{' '}
          <Zeichen name="weiter" />
        </button>
        <p className="neben">
          <strong>Schon eine Karte?</strong> Öffnen Sie auf Ihrem bisherigen
          Handy „Mehr“ und wählen Sie „Karte auf ein neues Handy“.
        </p>
      </div>
    </main>
  )
}

// -------------------------------------------------------------- Mit Karte

function MitKarte({
  karte,
  setKarte,
  seite,
  online,
}: {
  karte: GespeicherteKarte
  setKarte: (k: GespeicherteKarte | null) => void
  seite: Seite
  online: boolean
}) {
  const [stand, setStand] = useState<Stand | null>(karte.stand)
  const [ladefehler, setLadefehler] = useState<string | null>(null)
  const [neu, setNeu] = useState<Record<number, number>>({})
  const [qr, setQr] = useState<{ gutschein: Gutschein | null } | null>(null)
  const [bestellt, setBestellt] = useState<string | null>(null)

  const aktualisieren = useCallback(async () => {
    try {
      const vorher = ladeKarte()?.stand
      const frisch = await standLaden()
      const zuwachs: Record<number, number> = {}
      for (const k of frisch.karten) {
        const alt = vorher?.karten.find((a) => a.regelId === k.regelId)
        if (alt && alt.stand < k.stand) zuwachs[k.regelId] = k.stand - alt.stand
      }
      setNeu(zuwachs)
      setStand(frisch)
      setLadefehler(null)
    } catch (e) {
      setLadefehler(errorMessage(e))
    }
  }, [])

  useEffect(() => {
    if (online) void aktualisieren()
  }, [online, aktualisieren])

  // Nach dem Scannen an der Theke: beim Zurückkommen in die App neu laden
  useEffect(() => {
    const sichtbar = () => {
      if (document.visibilityState === 'visible' && navigator.onLine)
        void aktualisieren()
    }
    document.addEventListener('visibilitychange', sichtbar)
    return () => document.removeEventListener('visibilitychange', sichtbar)
  }, [aktualisieren])

  const schliessen = useCallback(() => {
    setQr(null)
    if (navigator.onLine) void aktualisieren()
  }, [aktualisieren])

  const inhalt = useRef<HTMLElement>(null)
  useEffect(() => {
    // Nur bei einem Seitenwechsel den Fokus umsetzen.
    inhalt.current?.focus({ preventScroll: true })
    document.documentElement.scrollTop = 0
    setQr(null)
    if (seite !== 'karte') setNeu({})
    if (seite !== 'bestellungen') setBestellt(null)
  }, [seite])

  const start = seite === 'karte'
  return (
    <div className="rahmen">
      <header className="mast">
        <Marke />
      </header>
      <main
        className={start ? 'start' : 'unterseite'}
        tabIndex={-1}
        ref={inhalt}
        aria-label={TITEL[seite]}
      >
        <div key={seite} className="seite">
          {start ? (
            <header className="foto">
              <div className="spalte">
                <Marke />
                <h1>{TITEL.karte}</h1>
                <p className="nummer">
                  <Zeichen name="karte" />
                  <span className="sr">Kartennummer</span>
                  {core.formatCardNumber(karte.kartennummer)}
                </p>
              </div>
            </header>
          ) : (
            <div className="spalte seitenkopf">
              <Marke />
              {seite !== 'bestellen' && <h1>{TITEL[seite]}</h1>}
            </div>
          )}
          <div className="spalte stapel">
            <OfflineHinweis online={online} stand={stand?.stand} />
            {(start || seite === 'gutscheine') && (
              <>
                {online && ladefehler && (
                  <div role="alert" className="fehler">
                    {stand && (
                      <p>
                        Der gespeicherte Stand konnte nicht aktualisiert werden.
                      </p>
                    )}
                    <p>{ladefehler}</p>
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        setLadefehler(null)
                        void aktualisieren()
                      }}
                    >
                      Erneut versuchen
                    </button>
                  </div>
                )}
                {!stand &&
                  (online ? (
                    !ladefehler && (
                      <p role="status" className="laden">
                        Kartenstand wird geladen …
                      </p>
                    )
                  ) : (
                    <p>
                      Auf diesem Gerät ist noch kein Kartenstand gespeichert.
                      Sobald Sie wieder online sind, laden wir ihn für Sie.
                    </p>
                  ))}
              </>
            )}
            {start && (
              <Start
                stand={stand}
                neu={neu}
                zeigen={(gutschein) => setQr({ gutschein })}
              />
            )}
            {seite === 'gutscheine' && stand && (
              <Gutscheine
                liste={stand.gutscheine}
                zeigen={(gutschein) => setQr({ gutschein })}
              />
            )}
            {seite === 'bestellen' && (
              <Bestellen
                online={online}
                onFertig={(ref) => {
                  setBestellt(ref)
                  window.location.hash = '#/bestellungen'
                }}
              />
            )}
            {seite === 'bestellungen' && <Bestellungen neu={bestellt} />}
            {seite === 'mehr' && <Mehr karte={karte} setKarte={setKarte} />}
          </div>
        </div>
      </main>
      <nav className="leiste" aria-label="Hauptnavigation">
        {SEITEN.map((s) => (
          <a
            key={s}
            href={`#/${s}`}
            aria-current={seite === s ? 'page' : undefined}
          >
            <Zeichen name={s} />
            {NAVIGATION[s]}
          </a>
        ))}
      </nav>
      {qr && (
        <QrVollbild
          kartennummer={karte.kartennummer}
          qrSchluessel={stand?.qrSchluessel ?? karte.qrSchluessel}
          gutschein={qr.gutschein}
          onClose={schliessen}
        />
      )}
    </div>
  )
}

function Start({
  stand,
  neu,
  zeigen,
}: {
  stand: Stand | null
  neu: Record<number, number>
  zeigen: (g: Gutschein | null) => void
}) {
  const offen = stand?.gutscheine.filter((g) => !g.eingeloestAm) ?? []
  const qr = (
    <div className="qr-aktion">
      <button
        className="knopf gross zeigen"
        type="button"
        onClick={() => zeigen(null)}
      >
        <Zeichen name="qr" />
        <span>
          Karte <span className="theke">an der Theke </span>zeigen
        </span>
      </button>
    </div>
  )
  return (
    <>
      {stand?.karten.length ? (
        stand.karten.map((karte, i) => (
          <Fragment key={karte.regelId}>
            <Stempelkarte karte={karte} neu={neu[karte.regelId] ?? 0} />
            {i === 0 && qr}
            {karte.beschreibung && (
              <p className="beschreibung">
                <Zeichen name="aehre" />
                {karte.beschreibung}
              </p>
            )}
          </Fragment>
        ))
      ) : (
        <>
          {stand && (
            <section className="blatt">
              <h2>Ihre Kundenkarte</h2>
              <p>
                Zurzeit gibt es keine Stempelaktion. Sie können weiterhin
                vorbestellen und Gutscheine nutzen.
              </p>
            </section>
          )}
          {qr}
        </>
      )}
      {offen.length > 0 && (
        <section className="aktionen">
          <div className="zeile">
            <h2>Ihre Gutscheine</h2>
            <a href="#/gutscheine" className="link">
              Alle ansehen <Zeichen name="rechts" />
            </a>
          </div>
          {offen.slice(0, 2).map((g) => (
            <GutscheinKarte key={g.id} gutschein={g} zeigen={zeigen} />
          ))}
        </section>
      )}
      {stand && stand.verlauf.length > 0 && (
        <section className="verlauf">
          <h2>Zuletzt auf Ihrer Karte</h2>
          <ul>
            {stand.verlauf.slice(0, 5).map((v, i) => (
              <li key={i}>
                <time dateTime={v.am}>
                  {new Date(v.am).toLocaleDateString('de-DE', {
                    day: '2-digit',
                    month: '2-digit',
                    timeZone: 'Europe/Berlin',
                  })}
                </time>
                {v.text}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
