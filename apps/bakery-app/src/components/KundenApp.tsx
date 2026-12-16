'use client'

import { useCallback, useEffect, useState } from 'react'

import {
  errorMessage,
  StateView,
  useAsync,
  useOnline,
} from '@bakery/shared/extern-client'

import {
  anmelden,
  ausLink,
  core,
  GespeicherteKarte,
  Gutschein,
  karteAnlegen,
  ladeKarte,
  oeffnungszeitenLaden,
  speichereKarte,
  Stand,
  standLaden,
  tagLang,
  uebertragenLink,
} from '../lib/kunde'
import { kundeStyles } from '../styles/kunde'
import { Bestellen } from './Bestellen'
import { Bestellungen } from './Bestellungen'
import { KarteErsetzen } from './KarteErsetzen'
import { QrVollbild } from './QrVollbild'
import { Stempelkarte } from './Stempelkarte'

type Seite = 'karte' | 'gutscheine' | 'bestellen' | 'bestellungen' | 'mehr'
const SEITEN: Seite[] = [
  'karte',
  'gutscheine',
  'bestellen',
  'bestellungen',
  'mehr',
]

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
      <div className="hb-app">
        <style>{kundeStyles}</style>
      </div>
    )
  }
  if (ersetzen) {
    return (
      <div className="hb-app">
        <style>{kundeStyles}</style>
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
      <style>{kundeStyles}</style>
      {fehler && karte ? (
        <p className="fehler" role="alert" style={{ margin: 16 }}>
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
    <p className="offline" role="status">
      Sie sind offline. Karte und QR-Code funktionieren trotzdem
      {stand
        ? ` (Stand ${new Date(stand).toLocaleString('de-DE', {
            dateStyle: 'short',
            timeStyle: 'short',
          })})`
        : ''}
      .
    </p>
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
    <>
      <header className="kopf">
        <div className="marke">Bäckerei Heusser</div>
        <h1>Ihre Karte für die Bäckerei</h1>
        <p>Stempel sammeln, Gutscheine nutzen, vorbestellen.</p>
      </header>
      <div className="willkommen">
        <Stempelkarte
          karte={{
            regelId: 0,
            name: 'Tagesbrot-Karte',
            beschreibung: null,
            stempelZiel: 10,
            tageslimit: 2,
            praemie: '1 Tagesbrot gratis',
            stand: 3,
            praemieBereit: false,
          }}
        />
        <ul className="vorteile">
          <li>Ohne Anmeldung, ohne E-Mail, ohne Passwort.</li>
          <li>
            Ihre Karte liegt auf diesem Handy - der QR-Code geht auch ohne Netz.
          </li>
          <li>Stempel gibt es an der Theke: einfach die Karte zeigen.</li>
        </ul>
        <OfflineHinweis online={online} />
        {meldung ? (
          <p className="fehler" role="alert">
            {meldung}
          </p>
        ) : null}
        <button
          type="button"
          className="knopf gross"
          onClick={anlegen}
          disabled={laeuft || !online}
        >
          {laeuft ? 'Karte wird angelegt …' : 'Karte anlegen'}
        </button>
        <p className="neben">
          Sie haben schon eine Karte auf einem anderen Handy? Öffnen Sie dort
          „Mehr“ → „Karte auf ein neues Handy“.
        </p>
      </div>
    </>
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
  const [laden, setLaden] = useState<string | null>(null)
  const [neu, setNeu] = useState(0)
  const [qr, setQr] = useState<{ gutschein: Gutschein | null } | null>(null)
  const [bestellt, setBestellt] = useState<string | null>(null)

  const aktualisieren = useCallback(async () => {
    try {
      const vorher = ladeKarte()?.stand
      const frisch = await standLaden()
      const alt = vorher?.karten[0]?.stand ?? 0
      const jetzt = frisch.karten[0]?.stand ?? 0
      setNeu(jetzt > alt ? jetzt - alt : 0)
      setStand(frisch)
      setLaden(null)
    } catch (e) {
      setLaden(errorMessage(e))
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

  const titel: Record<Seite, string> = {
    karte: 'Guten Tag!',
    gutscheine: 'Gutscheine',
    bestellen: 'Vorbestellen',
    bestellungen: 'Bestellungen',
    mehr: 'Mehr',
  }

  return (
    <>
      <header
        className={`kopf${
          seite === 'karte' && stand?.karten.length ? '' : ' flach'
        }`}
      >
        <div className="marke">Bäckerei Heusser</div>
        <h1>{titel[seite]}</h1>
        {seite === 'karte' ? (
          <p>Karte {core.formatCardNumber(karte.kartennummer)}</p>
        ) : null}
      </header>
      <OfflineHinweis online={online} stand={stand?.stand} />
      <main
        className={`inhalt${
          seite === 'karte' && stand?.karten.length ? '' : ' oben'
        }`}
      >
        {seite === 'karte' ? (
          <Start
            stand={stand}
            neu={neu}
            fehler={laden}
            zeigen={(gutschein) => setQr({ gutschein })}
          />
        ) : null}
        {seite === 'gutscheine' ? (
          <Gutscheine stand={stand} zeigen={(g) => setQr({ gutschein: g })} />
        ) : null}
        {seite === 'bestellen' ? (
          <Bestellen
            online={online}
            onFertig={(ref) => {
              setBestellt(ref)
              window.location.hash = '#/bestellungen'
            }}
          />
        ) : null}
        {seite === 'bestellungen' ? <Bestellungen neu={bestellt} /> : null}
        {seite === 'mehr' ? <Mehr karte={karte} setKarte={setKarte} /> : null}
      </main>
      <Leiste seite={seite} />
      {qr ? (
        <QrVollbild
          kartennummer={karte.kartennummer}
          qrSchluessel={stand?.qrSchluessel ?? karte.qrSchluessel}
          gutschein={qr.gutschein}
          onClose={schliessen}
        />
      ) : null}
    </>
  )
}

function Start({
  stand,
  neu,
  fehler,
  zeigen,
}: {
  stand: Stand | null
  neu: number
  fehler: string | null
  zeigen: (g: Gutschein | null) => void
}) {
  const offen = stand?.gutscheine.filter((g) => !g.eingeloestAm) ?? []
  return (
    <>
      {stand && stand.karten.length > 0 ? (
        stand.karten.map((k) => (
          <Stempelkarte key={k.regelId} karte={k} neu={neu} aktion={null} />
        ))
      ) : stand ? (
        <div className="blatt">
          <h2>Die Stempelkarte kommt bald</h2>
          <p className="neben">
            Die Bäckerei richtet die Stempelkarte gerade ein. Ihre Karte
            funktioniert schon: Gutscheine und Vorbestellen gehen.
          </p>
        </div>
      ) : null}
      {stand?.karten[0]?.beschreibung ? (
        <p className="tagesbrot">{stand.karten[0].beschreibung}</p>
      ) : null}
      {fehler && !stand ? (
        <p className="fehler" role="alert">
          {fehler}
        </p>
      ) : null}
      <button
        type="button"
        className="knopf gross"
        onClick={() => zeigen(null)}
      >
        Karte an der Theke zeigen
      </button>
      {offen.length > 0 ? (
        <>
          <h2 className="abschnitt-titel">Aktionen</h2>
          {offen.slice(0, 2).map((g) => (
            <GutscheinKarte
              key={g.id}
              gutschein={g}
              onClick={() => zeigen(g)}
            />
          ))}
        </>
      ) : null}
      {stand && stand.verlauf.length > 0 ? (
        <section className="blatt">
          <h2>Zuletzt</h2>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {stand.verlauf.slice(0, 5).map((v, i) => (
              <li key={i}>
                {new Date(v.am).toLocaleDateString('de-DE', {
                  day: '2-digit',
                  month: '2-digit',
                })}
                : {v.text}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  )
}

function GutscheinKarte({
  gutschein,
  onClick,
}: {
  gutschein: Gutschein
  onClick?: () => void
}) {
  const eingeloest = Boolean(gutschein.eingeloestAm)
  return (
    <button
      type="button"
      className={`gutschein${eingeloest ? ' eingeloest' : ''}`}
      onClick={eingeloest ? undefined : onClick}
      aria-disabled={eingeloest}
    >
      <span className="wert">{gutschein.wert}</span>
      <span className="text">
        <strong>{gutschein.titel}</strong>
        {gutschein.bedingung ? (
          <span className="neben">{gutschein.bedingung}</span>
        ) : null}
        <span className="neben">
          gültig bis {tagLang(gutschein.gueltigBis)}
        </span>
        {eingeloest ? (
          <span className="stempel-eingeloest">Eingelöst</span>
        ) : null}
      </span>
    </button>
  )
}

function Gutscheine({
  stand,
  zeigen,
}: {
  stand: Stand | null
  zeigen: (g: Gutschein) => void
}) {
  const liste = stand?.gutscheine ?? []
  if (liste.length === 0) {
    return (
      <p className="neben">
        Gerade gibt es keine Gutscheine. Neue Aktionen erscheinen hier
        automatisch.
      </p>
    )
  }
  return (
    <>
      <p className="neben">
        Tippen Sie auf einen Gutschein und zeigen Sie ihn an der Kasse, bevor
        bezahlt wird. Jeder Gutschein gilt einmal.
      </p>
      {liste.map((g) => (
        <GutscheinKarte key={g.id} gutschein={g} onClick={() => zeigen(g)} />
      ))}
    </>
  )
}

const WOCHENTAGE = [
  'Montag',
  'Dienstag',
  'Mittwoch',
  'Donnerstag',
  'Freitag',
  'Samstag',
  'Sonntag',
]

function Mehr({
  karte,
  setKarte,
}: {
  karte: GespeicherteKarte
  setKarte: (k: GespeicherteKarte | null) => void
}) {
  const [zeigeLink, setZeigeLink] = useState(false)
  const [kopiert, setKopiert] = useState(false)
  const link =
    typeof window === 'undefined'
      ? ''
      : uebertragenLink(
          karte,
          `${window.location.origin}${window.location.pathname}`
        )
  const zeiten = useAsync(() => oeffnungszeitenLaden(), [])
  return (
    <>
      <section className="blatt">
        <h2>Öffnungszeiten</h2>
        <StateView state={zeiten}>
          {(z) => (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {WOCHENTAGE.map((name, i) => {
                const tag = z[String(i + 1)]
                return (
                  <li key={name}>
                    {name}:{' '}
                    {tag ? `${tag.opens} bis ${tag.closes} Uhr` : 'Ruhetag'}
                  </li>
                )
              })}
            </ul>
          )}
        </StateView>
      </section>
      <section className="blatt">
        <h2>Karte auf ein neues Handy</h2>
        <p className="neben">
          Mit diesem Link öffnen Sie Ihre Karte auf einem anderen Handy -
          Stempel und Gutscheine bleiben erhalten. Geben Sie den Link nicht
          weiter: wer ihn hat, kann Ihre Karte nutzen.
        </p>
        {zeigeLink ? (
          <>
            <p
              style={{
                wordBreak: 'break-all',
                fontSize: 'var(--fs-s)',
                marginTop: 10,
              }}
            >
              {link}
            </p>
            <button
              type="button"
              className="knopf hell klein"
              style={{ marginTop: 10 }}
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(link)
                  .then(() => setKopiert(true))
              }}
            >
              {kopiert ? 'Kopiert' : 'Link kopieren'}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="knopf hell klein"
            style={{ marginTop: 10 }}
            onClick={() => setZeigeLink(true)}
          >
            Link anzeigen
          </button>
        )}
      </section>
      <section className="blatt">
        <h2>App auf den Startbildschirm</h2>
        <p className="neben">
          iPhone: in Safari auf „Teilen“ und dann „Zum Home-Bildschirm“.
          Android: im Browser-Menü „App installieren“ oder „Zum Startbildschirm
          hinzufügen“.
        </p>
      </section>
      <section className="blatt">
        <h2>Ihre Daten</h2>
        <p className="neben">
          Ihre Karte hat keine Namen und keine E-Mail. Name und Telefon geben
          Sie nur beim Vorbestellen an; wir löschen sie nach der Abholung.
          Kartennummer: {core.formatCardNumber(karte.kartennummer)}
        </p>
        <button
          type="button"
          className="link"
          onClick={() => {
            if (
              window.confirm(
                'Karte von diesem Handy entfernen? Ohne den Link zum Übertragen ist sie danach verloren.'
              )
            ) {
              speichereKarte(null)
              setKarte(null)
            }
          }}
        >
          Karte von diesem Handy entfernen
        </button>
      </section>
    </>
  )
}

const ICONS: Record<Seite, JSX.Element> = {
  karte: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <circle cx="8.5" cy="12" r="1.8" />
      <circle cx="13" cy="12" r="1.8" />
      <circle cx="17.5" cy="12" r="1.8" strokeDasharray="2 1.5" />
    </svg>
  ),
  gutscheine: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <path d="M3 8a2 2 0 0 0 0 4v0a2 2 0 0 0 0 4v2h18v-2a2 2 0 0 1 0-4 2 2 0 0 1 0-4V6H3z" />
      <path d="M9 9l6 6M9.5 15h0M14.5 9h0" strokeLinecap="round" />
    </svg>
  ),
  bestellen: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <path d="M5 8h14l-1.5 12h-11z" strokeLinejoin="round" />
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
    </svg>
  ),
  bestellungen: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" strokeLinejoin="round" />
      <path d="M9 8h6M9 12h6" strokeLinecap="round" />
    </svg>
  ),
  mehr: (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="19" cy="12" r="2" />
    </svg>
  ),
}

function Leiste({ seite }: { seite: Seite }) {
  const eintraege: Array<[Seite, string]> = [
    ['karte', 'Karte'],
    ['gutscheine', 'Gutscheine'],
    ['bestellen', 'Bestellen'],
    ['bestellungen', 'Bestellungen'],
    ['mehr', 'Mehr'],
  ]
  return (
    <nav className="leiste" aria-label="Hauptnavigation">
      {eintraege.map(([s, label]) => (
        <a
          key={s}
          href={`#/${s}`}
          aria-current={seite === s ? 'page' : undefined}
        >
          {ICONS[s]}
          {label}
        </a>
      ))}
    </nav>
  )
}
