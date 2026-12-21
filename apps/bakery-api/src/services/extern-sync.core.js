'use strict'

/**
 * Vertrag des Abgleichs zwischen Box und VM (TASK-111, Baustein T1).
 *
 * Eine Umsetzung für beide Seiten: die Box (Abgleich-Dienst) und die VM
 * (`sync.routes`) prüfen **jede** Nachricht hiermit. Design:
 * `docs/konzepte/oeffentlicher-server-vm.md` §4, §6, §9; Endpunkte mit
 * Beispielen: `docs/api/extern-sync.md`; Typen: `extern-sync.types.ts`.
 *
 * Nur Node-Bordmittel (`crypto`), keine Uhr, kein I/O: Zeitpunkte kommen als
 * Parameter. Alles, was von der Gegenseite kommt, ist eine **unsichere
 * Eingabe**:
 *
 * - unbekannte Felder werden **verworfen** (die Prüfung liefert eine Kopie
 *   nur mit den bekannten Feldern),
 * - Listen höchstens 200 Einträge (`MAX_LISTE`), Texte mit Längengrenze,
 * - Fehlermeldungen nennen nie den Wert (keine Kundendaten in Logs).
 *
 * Rückgabe jeder Prüfung: `{ ok: true, value }` oder
 * `{ ok: false, field, code, message }` (`field` mit Pfad, z. B.
 * `karten[3].status`; `code` siehe `FEHLER`).
 */

const crypto = require('crypto')

const kundenkarte = require('./kundenkarte.core')
const antworten = require('./whatsapp-antworten.core')

// ------------------------------------------------------------- Konstanten

/** Kennung im Signatur-Text und in der Pfad-Version. */
const SIGNATUR_KENNUNG = 'BAKERY-SYNC-1'
const SIGNATUR_KENNUNG_ANTWORT = 'BAKERY-SYNC-1-ANTWORT'
/** Pfadpräfix der Endpunkte auf der VM. */
const SYNC_PFAD = '/api/sync/v1'

/** Zeit der Anfrage darf so weit von der Uhr der VM abweichen (Sekunden). */
const ZEITFENSTER_S = 300
/** Zusatz, damit eine Nonce so lange hält, wie ihre Zeit noch gültig wäre. */
const NONCE_NACHLAUF_S = 60
/** Eine Nonce bleibt bis `Zeit + NONCE_AUFBEWAHRUNG_S` gespeichert. */
const NONCE_AUFBEWAHRUNG_S = ZEITFENSTER_S + NONCE_NACHLAUF_S
/** Die Box warnt ab dieser Abweichung zwischen den Uhren (Sekunden). */
const UHR_ABWEICHUNG_WARNUNG_S = 60
/** Falsche Signaturen je IP und Minute, danach 429. */
const SIGNATUR_FEHLER_PRO_MINUTE = 30

const MiB = 1024 * 1024
/** JSON-Körper im Speicher. */
const JSON_MAX_BYTES = 1 * MiB
/** Ein Medien-Teil (Caddy lässt 5 MB zu). */
const MEDIEN_TEIL_MAX_BYTES = 4 * MiB
/** Listen im Körper, überall. */
const MAX_LISTE = 200
/** `limit` beim Abholen. */
const MAX_KARTEN_ABHOLEN = 200
const MAX_BESTELLUNGEN_ABHOLEN = 50
/** Snapshot `sortiment` darf mehr Produkte haben als eine Abgleich-Liste. */
const MAX_PRODUKTE = 500
/** Box-Deckel gegen eine kaputte oder fremde VM (§4.5, §4.6). */
const BOX_MAX_NEUE_KARTEN_LAUF = 500
const BOX_MAX_NEUE_KARTEN_TAG = 2000
const BOX_MAX_OFFENE_APP_EINTRAEGE = 100
/** Höchstens ein vollständiges Register je Stunde (§4.5). */
const REGISTER_MIN_ABSTAND_MIN = 60
/** Sortiment älter als so viele Tage: keine Bestellungen mehr (§4.4). */
const SNAPSHOT_MAX_ALTER_TAGE = 7
/** Tage, die `zeiten.abholtage` vorausschaut (heute … heute + 45). */
const ZEITEN_VORLAUF_TAGE = 45
/** Ohne gültiges `hallo` so lange: keine Bestellungen für heute (§5.3). */
const BOX_STILL_MIN = 15
/** Ein Medien-Link gilt höchstens so lange (§6). */
const MEDIEN_TTL_MIN = 60
/** Obergrenze aller Medien auf der VM (§6, Antwort 507 darüber). */
const MEDIEN_MAX_MB = 2048
const MEDIEN_MAX_TEILE = 64
/** Erlaubte Medien: Typ → größte Datei in Bytes (§6). */
const MEDIEN_TYPEN = Object.freeze({
  'image/jpeg': 8 * MiB,
  'video/mp4': 100 * MiB,
})
/** Rückfrage-Text im Status-Push (§9: keine Links, nie länger). */
const RUECKFRAGE_MAX_ZEICHEN = 500
/** Bestellung/Karte: Zeit-Schranken beim Prüfen auf der Box (§4.6). */
const EINGEGANGEN_MAX_ALTER_TAGE = 15
const EINGEGANGEN_MAX_VORAUS_MIN = 5

/** `art` der Snapshots, Stand-Listen. */
const SNAPSHOT_ARTEN = Object.freeze(['sortiment', 'zeiten', 'kundenkarte'])
const STAND_ARTEN = Object.freeze(['karten', 'bestellungen'])
const KARTEN_STATUS = Object.freeze(['aktiv', 'gesperrt'])
const BESTELL_STATUS = Object.freeze([
  'eingegangen',
  'rueckfrage',
  'bestaetigt',
  'abgelehnt',
])

/** Gründe einer Ablehnung (`code`). Ohne Wert, ohne Personendaten. */
const FEHLER = Object.freeze({
  typ: 'typ',
  fehlt: 'fehlt',
  laenge: 'laenge',
  muster: 'muster',
  bereich: 'bereich',
  wert: 'wert',
  zuViele: 'zu_viele',
  version: 'version',
  link: 'link',
  zeichen: 'zeichen',
})

// ----------------------------------------------------- Schema-Bausteine

const HEX64 = /^[0-9a-f]{64}$/
const B64URL_43 = /^[A-Za-z0-9_-]{43}$/
const B64URL_22 = /^[A-Za-z0-9_-]{22}$/
const B64URL_86 = /^[A-Za-z0-9_-]{86}$/
const BESTELL_ID = /^[A-Za-z0-9_-]{8,64}$/
const PRODUKT_ID = /^[A-Za-z0-9_-]{1,64}$/
const REFERENZ = new RegExp(`^A-[${kundenkarte.ALPHABET}]{4}$`)
const KARTENNUMMER = new RegExp(
  `^[${kundenkarte.ALPHABET}]{${kundenkarte.CARD_LENGTH}}$`
)
const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/
const ISO_ZEIT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/
// eslint-disable-next-line no-control-regex
const STEUERZEICHEN = /[\u0000-\u001f\u007f-\u009f]/
// eslint-disable-next-line no-control-regex
const STEUERZEICHEN_OHNE_UMBRUCH =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/

/** `{ ok: false, … }` ohne den Wert zu nennen. */
function fehler(field, code, message) {
  return { ok: false, field, code, message }
}

const f = {
  /** Text. `min` Zeichen (Standard 0), `max` Zeichen (Code Points). */
  str: (max, opt = {}) => ({ k: 'str', max, min: 0, ...opt }),
  int: (min, max, opt = {}) => ({ k: 'int', min, max, ...opt }),
  bool: (opt = {}) => ({ k: 'bool', ...opt }),
  /** Genau dieser Wert (z. B. `geloescht: true`). */
  konst: (wert) => ({ k: 'konst', wert }),
  enum: (werte, opt = {}) => ({ k: 'enum', werte, ...opt }),
  list: (item, max = MAX_LISTE, opt = {}) => ({ k: 'list', item, max, ...opt }),
  obj: (felder, opt = {}) => ({ k: 'obj', felder, ...opt }),
  /** Schlüssel nach Muster, Werte nach `item`. */
  map: (key, item, max, opt = {}) => ({ k: 'map', key, item, max, ...opt }),
  /** `wahl(wert)` liefert den Baustein, der für diesen Wert gilt. */
  wahl: (wahl, opt = {}) => ({ k: 'wahl', wahl, ...opt }),
  /** Eigene Prüfung `fn(wert, pfad)` → `{ ok, value }` | Fehler. */
  eigen: (fn, opt = {}) => ({ k: 'eigen', fn, ...opt }),
  iso: (opt = {}) => ({ k: 'iso', ...opt }),
  datum: (opt = {}) => ({ k: 'datum', ...opt }),
}

function istObjekt(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

function codePoints(text) {
  let n = 0
  // eslint-disable-next-line no-unused-vars
  for (const _ of text) n += 1
  return n
}

/** Prüft `wert` gegen den Baustein `d`; `pfad` nur für die Fehlermeldung. */
function pruefeWert(d, wert, pfad) {
  if (wert === undefined) {
    if (d.opt) return { ok: true, value: undefined }
    return fehler(pfad, FEHLER.fehlt, `Feld „${pfad}“ fehlt.`)
  }
  if (wert === null) {
    if (d.nul) return { ok: true, value: null }
    return fehler(pfad, FEHLER.typ, `Feld „${pfad}“ darf nicht leer sein.`)
  }
  switch (d.k) {
    case 'str': {
      if (typeof wert !== 'string')
        return fehler(pfad, FEHLER.typ, `Feld „${pfad}“ ist kein Text.`)
      const n = codePoints(wert)
      if (n > d.max || n < d.min)
        return fehler(pfad, FEHLER.laenge, `Feld „${pfad}“ hat falsche Länge.`)
      if (d.re && !d.re.test(wert))
        return fehler(
          pfad,
          FEHLER.muster,
          `Feld „${pfad}“ hat ein falsches Format.`
        )
      if (
        !d.roh &&
        (d.umbruch ? STEUERZEICHEN_OHNE_UMBRUCH : STEUERZEICHEN).test(wert)
      )
        return fehler(
          pfad,
          FEHLER.zeichen,
          `Feld „${pfad}“ enthält Steuerzeichen.`
        )
      return { ok: true, value: wert }
    }
    case 'int':
      if (typeof wert !== 'number' || !Number.isInteger(wert))
        return fehler(pfad, FEHLER.typ, `Feld „${pfad}“ ist keine ganze Zahl.`)
      if (wert < d.min || wert > d.max)
        return fehler(
          pfad,
          FEHLER.bereich,
          `Feld „${pfad}“ liegt außerhalb des Bereichs.`
        )
      return { ok: true, value: wert }
    case 'bool':
      if (typeof wert !== 'boolean')
        return fehler(pfad, FEHLER.typ, `Feld „${pfad}“ ist kein Ja/Nein.`)
      return { ok: true, value: wert }
    case 'konst':
      return wert === d.wert
        ? { ok: true, value: wert }
        : fehler(
            pfad,
            FEHLER.wert,
            `Feld „${pfad}“ hat einen unzulässigen Wert.`
          )
    case 'enum':
      return typeof wert === 'string' && d.werte.includes(wert)
        ? { ok: true, value: wert }
        : fehler(
            pfad,
            FEHLER.wert,
            `Feld „${pfad}“ hat einen unzulässigen Wert.`
          )
    case 'iso': {
      if (typeof wert !== 'string' || !ISO_ZEIT.test(wert))
        return fehler(
          pfad,
          FEHLER.muster,
          `Feld „${pfad}“ ist keine Zeitangabe.`
        )
      const t = new Date(wert)
      if (Number.isNaN(t.getTime()))
        return fehler(
          pfad,
          FEHLER.muster,
          `Feld „${pfad}“ ist keine Zeitangabe.`
        )
      return { ok: true, value: wert }
    }
    case 'datum':
      return kundenkarte.isRealDate(wert)
        ? { ok: true, value: wert }
        : fehler(pfad, FEHLER.muster, `Feld „${pfad}“ ist kein Datum.`)
    case 'list': {
      if (!Array.isArray(wert))
        return fehler(pfad, FEHLER.typ, `Feld „${pfad}“ ist keine Liste.`)
      if (wert.length > d.max)
        return fehler(
          pfad,
          FEHLER.zuViele,
          `Feld „${pfad}“ hat zu viele Einträge.`
        )
      const out = []
      for (let i = 0; i < wert.length; i += 1) {
        const r = pruefeWert(d.item, wert[i], `${pfad}[${i}]`)
        if (!r.ok) return r
        out.push(r.value)
      }
      return { ok: true, value: out }
    }
    case 'obj': {
      if (!istObjekt(wert))
        return fehler(pfad, FEHLER.typ, `Feld „${pfad}“ ist kein Objekt.`)
      const out = {}
      for (const [name, sub] of Object.entries(d.felder)) {
        const has = Object.prototype.hasOwnProperty.call(wert, name)
        const r = pruefeWert(
          sub,
          has ? wert[name] : undefined,
          pfad ? `${pfad}.${name}` : name
        )
        if (!r.ok) return r
        if (r.value !== undefined) out[name] = r.value
      }
      return { ok: true, value: out }
    }
    case 'map': {
      if (!istObjekt(wert))
        return fehler(pfad, FEHLER.typ, `Feld „${pfad}“ ist kein Objekt.`)
      const keys = Object.keys(wert)
      if (keys.length > d.max)
        return fehler(
          pfad,
          FEHLER.zuViele,
          `Feld „${pfad}“ hat zu viele Einträge.`
        )
      const out = {}
      for (const key of keys) {
        if (!d.key.test(key))
          return fehler(
            pfad,
            FEHLER.muster,
            `Feld „${pfad}“ hat einen unzulässigen Schlüssel.`
          )
        const r = pruefeWert(d.item, wert[key], `${pfad}[${key}]`)
        if (!r.ok) return r
        out[key] = r.value
      }
      return { ok: true, value: out }
    }
    case 'wahl':
      return pruefeWert(d.wahl(wert), wert, pfad)
    case 'eigen':
      return d.fn(wert, pfad)
    default:
      throw new Error(`Unbekannter Baustein ${d.k}`)
  }
}

/** Prüft einen Baustein am Wurzelwert. `input` darf ein beliebiger JSON-Wert sein. */
function pruefe(d, input) {
  return pruefeWert(d, input, '')
}

// ------------------------------------------------------- Einzelne Felder

const kartennummer = f.str(6, { min: 6, re: KARTENNUMMER })
const instanzId = f.str(22, { min: 22, re: B64URL_22 })
const uid = f.str(22, { min: 22, re: B64URL_22 })
const hex64 = f.str(64, { min: 64, re: HEX64 })
const bestellId = f.str(64, { min: 8, re: BESTELL_ID })
const referenz = f.str(6, { min: 6, re: REFERENZ })
const zeit = f.str(5, { min: 5, re: ZEIT })
const nonce = f.str(22, { min: 22, re: B64URL_22 })
const tag = f.obj({ opens: zeit, closes: zeit }, { nul: true })
const zeitOderNull = { ...zeit, nul: true }
const referenzOderNull = { ...referenz, nul: true }

/**
 * Rückfrage-Text an die Kundschaft (Status-Push, §9): 1 bis 500 Zeichen, keine
 * Steuerzeichen (Zeilenumbruch erlaubt), **keine Links** - dieselbe Regel wie
 * für Ausgangstexte in `whatsapp-antworten.core.js` (`containsLink`).
 * → `{ ok: true, value }` | Fehler. Der Text wird nicht verändert (nur getrimmt
 * geprüft, nicht gekürzt).
 */
function validateRueckfrage(text, pfad = 'rueckfrage') {
  if (typeof text !== 'string')
    return fehler(pfad, FEHLER.typ, 'Die Rückfrage ist kein Text.')
  const plain = text.replace(/\r\n?/g, '\n')
  if (plain.trim() === '' || codePoints(plain) > RUECKFRAGE_MAX_ZEICHEN)
    return fehler(
      pfad,
      FEHLER.laenge,
      `Die Rückfrage braucht 1 bis ${RUECKFRAGE_MAX_ZEICHEN} Zeichen.`
    )
  if (STEUERZEICHEN_OHNE_UMBRUCH.test(plain))
    return fehler(pfad, FEHLER.zeichen, 'Die Rückfrage enthält Steuerzeichen.')
  if (antworten.containsLink(plain))
    return fehler(pfad, FEHLER.link, 'Die Rückfrage enthält einen Link.')
  return { ok: true, value: plain }
}

// --------------------------------------------------------------- Schemas

/** Ein Produkt des Snapshots `sortiment` (Positivliste aus `extern-public.core.js`). */
const produkt = f.obj({
  id: f.str(64, { min: 1 }),
  name: f.str(120, { min: 1 }),
  category: f.str(60),
  price: f.eigen(
    (v, pfad) =>
      typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 10000
        ? { ok: true, value: v }
        : fehler(pfad, FEHLER.bereich, `Feld „${pfad}“ ist kein Preis.`),
    { nul: true }
  ),
  short_description: f.str(400, { umbruch: true }),
  description: f.str(4000, { umbruch: true }),
  allergens: f.list(f.str(60, { min: 1 }), 40, { nul: true }),
  vegan: f.bool({ nul: true }),
  seasonal: f.bool(),
  image: f.str(300, { min: 1, nul: true }),
})

const wochentage = f.obj({
  1: tag,
  2: tag,
  3: tag,
  4: tag,
  5: tag,
  6: tag,
  7: tag,
})

const stempelregel = f.obj({
  id: f.int(1, 2147483647),
  name: f.str(60, { min: 1 }),
  beschreibung: f.str(200, { nul: true }),
  stempelZiel: f.int(2, 20),
  tageslimit: f.int(1, 10),
  praemie: f.str(80, { min: 1 }),
})

const gutschein = f.obj({
  id: f.int(1, 2147483647),
  titel: f.str(80, { min: 1 }),
  wert: f.str(12, { min: 1 }),
  bedingung: f.str(200, { nul: true }),
  gueltigVon: f.datum({ nul: true }),
  gueltigBis: f.datum(),
})

/** `daten` je Art des Snapshots (§4.4). */
const SNAPSHOT_DATEN = {
  sortiment: f.obj({ produkte: f.list(produkt, MAX_PRODUKTE) }),
  zeiten: f.obj({
    zeiten: wochentage,
    quelle: f.enum(['standard', 'eingestellt']),
    abholtage: f.map(/^\d{4}-\d{2}-\d{2}$/, tag, ZEITEN_VORLAUF_TAGE + 15),
  }),
  kundenkarte: f.obj({
    regeln: f.list(stempelregel, 50),
    gutscheine: f.list(gutschein, MAX_LISTE),
  }),
}

/** Zustand einer Karte (§4.5), berechnet mit `zustandAusBuchungen`. */
const zustand = f.obj({
  stempel: f.list(
    f.obj({ regelId: f.int(1, 2147483647), stand: f.int(-10000, 10000) }),
    50
  ),
  eingeloest: f.list(
    f.obj({ gutscheinId: f.int(1, 2147483647), am: f.datum() }),
    MAX_LISTE
  ),
  verlauf: f.list(
    f.obj({
      art: f.enum(['stempel', 'praemie', 'gutschein']),
      anzahl: f.int(-1000, 1000),
      am: f.iso(),
      text: f.str(200, { min: 1 }),
    }),
    10
  ),
})

/**
 * Eingabe der Kundschaft, wie die VM sie angenommen hat (§4.6). Bewusst
 * großzügig in der Form (Texte ohne Zeichenprüfung): die Bestellung selbst
 * prüft die Box mit `validateAppOrder` (Betriebsart `eingang`).
 */
const eingabe = f.obj({
  positionen: f.list(
    f.obj({
      produktId: f.str(64, { min: 1, roh: true }),
      menge: f.int(-1000000000, 1000000000),
    }),
    100
  ),
  abholtag: f.str(10, { roh: true }),
  abholzeit: f.str(5, { roh: true }),
  name: f.str(200, { roh: true }),
  telefon: f.str(40, { roh: true }),
  anmerkung: f.str(600, { roh: true, opt: true, nul: true }),
})

/** Eine neue Karte der VM (§4.5). Nummern `Z…` gibt die VM nie aus. */
const kartenNeuZeile = f.obj({
  kartennummer,
  geheimnisHash: hex64,
  qrSchluessel: f.str(43, { min: 43, re: B64URL_43 }),
  erstelltAm: f.iso(),
})

/** Eine neue Bestellung der VM (§4.6). */
const bestellungNeuZeile = f.obj({
  uid,
  kartennummer,
  bestellId,
  reference: referenz,
  eingabe,
  eingegangenAm: f.iso(),
})

const bestellKennung = { instanz: instanzId, uid, kartennummer, bestellId }

/** Status einer App-Bestellung, Box → VM (§4.6). `version` = `zeilenVersion(zeile)`. */
const statusZeile = f.obj({
  ...bestellKennung,
  status: f.enum(BESTELL_STATUS),
  rueckfrage: f.eigen((v, pfad) => validateRueckfrage(v, pfad), { nul: true }),
  bestaetigt: f.obj(
    { abholtag: f.datum(), abholzeit: zeitOderNull, storniert: f.bool() },
    { nul: true }
  ),
  reference: referenz,
  version: hex64,
})

const loeschZeile = f.obj({ ...bestellKennung, geloescht: f.konst(true) })

const kartenZeile = f.obj({
  kartennummer,
  status: f.enum(KARTEN_STATUS),
  zustand,
  version: hex64,
})

const registerZeile = f.obj({
  kartennummer,
  geheimnisHash: hex64,
  qrSchluessel: f.str(43, { min: 43, re: B64URL_43 }),
  status: f.enum(KARTEN_STATUS),
})

const ereignisse = f.obj({
  eingang_voll: f.int(0, 1000000000),
  heute_nicht_online: f.int(0, 1000000000),
  nicht_bereit: f.int(0, 1000000000),
  signatur_abgewiesen: f.int(0, 1000000000),
})

const versionOderNull = f.str(64, { min: 64, re: HEX64, nul: true })

const mediumId = f.str(22, { min: 22, re: B64URL_22 })

/**
 * Alle Nachrichten (Körper) des Abgleichs. Der Name nennt Endpunkt und
 * Richtung; Tabelle in `docs/api/extern-sync.md`. Prüfen: `pruefeNachricht(name, input)`.
 */
const SCHEMAS = {
  // POST /hallo
  halloAnfrage: f.obj({ client: f.str(40, { opt: true }) }),
  halloAntwort: f.obj({
    instanz: instanzId,
    zeit: f.iso(),
    versionen: f.obj({
      sortiment: versionOderNull,
      zeiten: versionOderNull,
      kundenkarte: versionOderNull,
    }),
    wartend: f.obj({
      karten: f.int(0, 1000000000),
      bestellungen: f.int(0, 1000000000),
    }),
    aeltesteWartendeAm: f.iso({ nul: true }),
    freierPlatzMb: f.int(0, 100000000),
    medien: f.obj({ anzahl: f.int(0, 1000000), belegtMb: f.int(0, 100000000) }),
    vollabgleichNoetig: f.bool(),
    ereignisse,
  }),
  // PUT /snapshot/:art - siehe `pruefeSnapshot` (Art aus dem Pfad)
  snapshotAntwort: f.obj({ ok: f.konst(true), version: hex64 }),
  // POST /karten/neu/quittung
  kartenQuittungAnfrage: f.obj({ kartennummern: f.list(kartennummer) }),
  quittungAntwort: f.obj({ ok: f.konst(true), anzahl: f.int(0, MAX_LISTE) }),
  // POST /bestellungen/quittung
  bestellungenQuittungAnfrage: f.obj({
    quittungen: f.list(
      f.obj({
        uid,
        kartennummer,
        bestellId,
        ergebnis: f.enum(['eingang', 'ungueltig']),
        reference: referenzOderNull,
      })
    ),
  }),
  // PUT /karten
  kartenAnfrage: f.obj({ karten: f.list(kartenZeile) }),
  kartenAntwort: f.obj({
    ergebnisse: f.list(
      f.obj({ kartennummer, ergebnis: f.enum(['ok', 'unbekannt']) })
    ),
  }),
  // PUT /karten/register
  registerAnfrage: f.obj({
    karten: f.list(registerZeile),
    ersetzen: f.bool({ opt: true }),
  }),
  registerAntwort: f.obj({
    ergebnisse: f.list(
      f.obj({
        kartennummer,
        ergebnis: f.enum(['angelegt', 'bestaetigt', 'abweichend', 'ersetzt']),
      })
    ),
  }),
  // PUT /bestellungen/status
  statusAnfrage: f.obj({
    bestellungen: f.list(
      f.wahl((v) =>
        istObjekt(v) && 'geloescht' in v ? loeschZeile : statusZeile
      )
    ),
  }),
  statusAntwort: f.obj({
    ergebnisse: f.list(
      f.obj({
        uid,
        ergebnis: f.enum(['ok', 'abweichend', 'unbekannt', 'geloescht']),
      })
    ),
  }),
  // GET /stand?art=…
  standKartenAntwort: f.obj({
    art: f.konst('karten'),
    eintraege: f.list(f.obj({ kartennummer, version: hex64 })),
    weiter: f.str(64, { min: 1, re: PRODUKT_ID, nul: true }),
  }),
  standBestellungenAntwort: f.obj({
    art: f.konst('bestellungen'),
    eintraege: f.list(f.obj({ uid, version: hex64 })),
    weiter: f.str(64, { min: 1, re: PRODUKT_ID, nul: true }),
  }),
  // POST /medien
  medienAnlegenAnfrage: f.eigen(pruefeMedienAnlegen),
  medienAnlegenAntwort: f.obj({
    id: mediumId,
    url: f.str(300, { min: 1, opt: true }),
    gueltigBis: f.iso({ opt: true }),
  }),
  // PUT /medien/:id/teil/:n
  medienTeilAntwort: f.obj({ ok: f.konst(true) }),
  // POST /medien/:id/fertig
  medienFertigAntwort: f.obj({
    url: f.str(300, { min: 1 }),
    gueltigBis: f.iso(),
  }),
  // DELETE /medien/:id
  medienLoeschenAntwort: f.obj({ ok: f.konst(true) }),
}

/** Namen aller Nachrichten (für Tests und Dokumentation). */
const NACHRICHTEN = Object.freeze(Object.keys(SCHEMAS))

/** Medien anlegen (§6): Größe je Typ, Teile reichen für die Größe. */
function pruefeMedienAnlegen(input, pfad) {
  const r = pruefeWert(
    f.obj({
      sha256: hex64,
      groesse: f.int(1, Math.max(...Object.values(MEDIEN_TYPEN))),
      mime: f.enum(Object.keys(MEDIEN_TYPEN)),
      teile: f.int(1, MEDIEN_MAX_TEILE),
      zweck: f.enum(['meta']),
    }),
    input,
    pfad
  )
  if (!r.ok) return r
  const v = r.value
  if (v.groesse > MEDIEN_TYPEN[v.mime])
    return fehler(
      'groesse',
      FEHLER.bereich,
      'Die Datei ist für diesen Typ zu groß.'
    )
  if (v.teile < Math.ceil(v.groesse / MEDIEN_TEIL_MAX_BYTES))
    return fehler('teile', FEHLER.bereich, 'Zu wenige Teile für diese Größe.')
  return r
}

/** Prüft einen Körper gegen die benannte Nachricht (`NACHRICHTEN`). */
function pruefeNachricht(name, input) {
  const schema = SCHEMAS[name]
  if (!schema) throw new Error(`Unbekannte Nachricht ${name}`)
  return pruefe(schema, input)
}

// -------------------------------------------------- Version (Inhalts-Hash)

/** Kanonisches JSON: Schlüssel sortiert, keine Leerzeichen, `undefined` fehlt. */
function kanonisch(wert) {
  if (wert === null) return 'null'
  switch (typeof wert) {
    case 'string':
    case 'boolean':
      return JSON.stringify(wert)
    case 'number':
      if (!Number.isFinite(wert)) throw new TypeError('Zahl nicht endlich')
      return JSON.stringify(wert)
    case 'object': {
      if (Array.isArray(wert))
        return `[${wert
          .map((x) => kanonisch(x === undefined ? null : x))
          .join(',')}]`
      const proto = Object.getPrototypeOf(wert)
      if (proto !== Object.prototype && proto !== null)
        throw new TypeError('Nur einfache Objekte')
      const keys = Object.keys(wert)
        .filter((k) => wert[k] !== undefined)
        .sort()
      return `{${keys
        .map((k) => `${JSON.stringify(k)}:${kanonisch(wert[k])}`)
        .join(',')}}`
    }
    default:
      throw new TypeError(`Nicht serialisierbar: ${typeof wert}`)
  }
}

/** SHA-256 (hex) über das kanonische JSON: unabhängig von der Schlüsselreihenfolge. */
function version(obj) {
  return crypto
    .createHash('sha256')
    .update(kanonisch(obj), 'utf8')
    .digest('hex')
}

/** `version` einer Zeile ohne ihr eigenes Feld `version` (Karten, Status). */
function zeilenVersion(zeile) {
  const rest = { ...zeile }
  delete rest.version
  return version(rest)
}

/** SHA-256 (hex) über Bytes, für `X-Bakery-Inhalt` (leerer Körper: Hash von nichts). */
function inhaltHash(bytes) {
  return crypto
    .createHash('sha256')
    .update(bytes === undefined || bytes === null ? Buffer.alloc(0) : bytes)
    .digest('hex')
}

// -------------------------------------------------------------- Signatur

function pruefeKopfFeld(name, wert, re) {
  if (typeof wert !== 'string' || !re.test(wert))
    throw new TypeError(`Ungültiges Feld für den Signatur-Text: ${name}`)
  return wert
}

/**
 * Der Text, über den signiert wird (§4.2). Wirft bei ungültigen Feldern
 * (Zeilenumbruch im Pfad o. Ä.), damit nie etwas Mehrdeutiges signiert wird.
 *
 * - `signaturText('anfrage', { methode, pfad, zeit, nonce, inhalt })`
 *   → `BAKERY-SYNC-1\n<METHODE>\n<Pfad mit Query, roh>\n<Zeit>\n<Nonce>\n<Inhalt>`
 * - `signaturText('antwort', { nonce, status, instanz, inhalt })`
 *   → `BAKERY-SYNC-1-ANTWORT\n<Nonce der Anfrage>\n<Status>\n<Instanz>\n<SHA-256 des Körpers>`
 */
function signaturText(art, felder) {
  const x = felder || {}
  if (art === 'anfrage') {
    const methode = pruefeKopfFeld('methode', x.methode, /^[A-Z]{3,7}$/)
    const pfad = pruefeKopfFeld('pfad', x.pfad, /^\/[\x21-\x7e]*$/)
    const zeitS = pruefeKopfFeld('zeit', String(x.zeit), /^\d{1,12}$/)
    const nonceS = pruefeKopfFeld('nonce', x.nonce, B64URL_22)
    const inhalt = pruefeKopfFeld('inhalt', x.inhalt, HEX64)
    return `${SIGNATUR_KENNUNG}\n${methode}\n${pfad}\n${zeitS}\n${nonceS}\n${inhalt}`
  }
  if (art === 'antwort') {
    const nonceS = pruefeKopfFeld('nonce', x.nonce, B64URL_22)
    const status = pruefeKopfFeld('status', String(x.status), /^[1-5]\d\d$/)
    const instanz = pruefeKopfFeld('instanz', x.instanz, B64URL_22)
    const inhalt = pruefeKopfFeld('inhalt', x.inhalt, HEX64)
    return `${SIGNATUR_KENNUNG_ANTWORT}\n${nonceS}\n${status}\n${instanz}\n${inhalt}`
  }
  throw new Error('art muss „anfrage“ oder „antwort“ sein')
}

/** Ed25519-Signatur über `text` → base64url (86 Zeichen). `privateKey`: `KeyObject` oder PEM. */
function signiere(privateKey, text) {
  return crypto
    .sign(null, Buffer.from(text, 'utf8'), privateKey)
    .toString('base64url')
}

/** Prüft eine Signatur; wirft nie (kaputte Schlüssel/Signaturen → `false`). */
function pruefeSignatur(publicKey, text, signatur) {
  try {
    if (typeof signatur !== 'string' || !B64URL_86.test(signatur)) return false
    return crypto.verify(
      null,
      Buffer.from(text, 'utf8'),
      publicKey,
      Buffer.from(signatur, 'base64url')
    )
  } catch {
    return false
  }
}

/**
 * Liest die Kopfzeilen einer Anfrage der Box (Namen klein, wie Node sie liefert),
 * **bevor** ein Byte des Körpers gelesen wird. Prüft nur das Format.
 * → `{ ok: true, value: { zeit, nonce, inhalt, signatur } }` | `{ ok: false }`
 */
function leseAnfrageKopf(headers) {
  const h = headers || {}
  const get = (name) => (typeof h[name] === 'string' ? h[name] : null)
  const zeitS = get('x-bakery-zeit')
  const nonceS = get('x-bakery-nonce')
  const inhalt = get('x-bakery-inhalt')
  const signatur = get('x-bakery-signatur')
  if (
    !zeitS ||
    !/^\d{1,12}$/.test(zeitS) ||
    !nonceS ||
    !B64URL_22.test(nonceS) ||
    !inhalt ||
    !HEX64.test(inhalt) ||
    !signatur ||
    !B64URL_86.test(signatur)
  ) {
    return { ok: false }
  }
  return {
    ok: true,
    value: { zeit: Number(zeitS), nonce: nonceS, inhalt, signatur },
  }
}

/** Liegt die Zeit der Anfrage im Fenster (± `ZEITFENSTER_S`, Unix-Sekunden)? */
function zeitImFenster(zeitSekunden, jetztSekunden) {
  return (
    Number.isFinite(zeitSekunden) &&
    Math.abs(jetztSekunden - zeitSekunden) <= ZEITFENSTER_S
  )
}

/** Bis wann die VM eine Nonce speichert (Unix-Sekunden). */
function nonceBehaltenBis(zeitSekunden) {
  return zeitSekunden + NONCE_AUFBEWAHRUNG_S
}

// ------------------------------------------------- Besondere Prüfungen

/**
 * Snapshot (`PUT /snapshot/:art`): `{ version, daten }`. Prüft die Art, das
 * Schema der Daten (unbekannte Felder fallen weg) und dass `version` der Hash
 * der **geprüften** Daten ist. → `{ ok: true, value: { art, version, daten } }`
 */
function pruefeSnapshot(art, input) {
  if (!SNAPSHOT_ARTEN.includes(art))
    return fehler('art', FEHLER.wert, 'Unbekannte Art des Snapshots.')
  const r = pruefe(f.obj({ version: hex64, daten: SNAPSHOT_DATEN[art] }), input)
  if (!r.ok) return r
  if (version(r.value.daten) !== r.value.version)
    return fehler(
      'version',
      FEHLER.version,
      'Die Version passt nicht zu den Daten.'
    )
  return {
    ok: true,
    value: { art, version: r.value.version, daten: r.value.daten },
  }
}

/** Zeile `PUT /karten`: `version` muss zur Zeile passen. */
function pruefeKartenAnfrage(input) {
  const r = pruefeNachricht('kartenAnfrage', input)
  if (!r.ok) return r
  for (let i = 0; i < r.value.karten.length; i += 1) {
    if (zeilenVersion(r.value.karten[i]) !== r.value.karten[i].version)
      return fehler(
        `karten[${i}].version`,
        FEHLER.version,
        'Die Version passt nicht zur Zeile.'
      )
  }
  return r
}

/** Zeile `PUT /bestellungen/status`: `version` muss zur Zeile passen (Löschzeilen haben keine). */
function pruefeStatusAnfrage(input) {
  const r = pruefeNachricht('statusAnfrage', input)
  if (!r.ok) return r
  for (let i = 0; i < r.value.bestellungen.length; i += 1) {
    const z = r.value.bestellungen[i]
    if (!z.geloescht && zeilenVersion(z) !== z.version)
      return fehler(
        `bestellungen[${i}].version`,
        FEHLER.version,
        'Die Version passt nicht zur Zeile.'
      )
  }
  return r
}

/** Version einer Karten-Zeile für den Push (`{ kartennummer, status, zustand }`). */
function kartenVersion(kartennr, status, zustandObj) {
  return version({ kartennummer: kartennr, status, zustand: zustandObj })
}

/**
 * Antwort `GET /karten/neu` auf der Box. **Tolerant bei Einzelzeilen:** eine
 * kaputte Zeile (Format, Nummer `Z…`, Zeit in der Zukunft) zählt in `verworfen`
 * und blockiert die anderen nicht. Ein kaputter Rahmen oder mehr als `limit`
 * Zeilen ist ein Fehler. `opt.jetzt` (ms) schaltet die Zeitprüfung ein
 * (`erstelltAm` ≤ jetzt + 5 min).
 * → `{ ok: true, value: { karten, verworfen } }`
 */
function pruefeKartenNeu(input, opt = {}) {
  const limit = opt.limit || MAX_KARTEN_ABHOLEN
  if (!istObjekt(input) || !Array.isArray(input.karten))
    return fehler('karten', FEHLER.typ, 'Feld „karten“ ist keine Liste.')
  if (input.karten.length > limit)
    return fehler(
      'karten',
      FEHLER.zuViele,
      'Feld „karten“ hat zu viele Einträge.'
    )
  const karten = []
  let verworfen = 0
  for (const roh of input.karten) {
    const r = pruefe(kartenNeuZeile, roh)
    const ok =
      r.ok &&
      kundenkarte.kartenHerkunft(r.value.kartennummer) === 'vm' &&
      (opt.jetzt === undefined ||
        Date.parse(r.value.erstelltAm) <=
          opt.jetzt + EINGEGANGEN_MAX_VORAUS_MIN * 60000)
    if (ok) karten.push(r.value)
    else verworfen += 1
  }
  return { ok: true, value: { karten, verworfen } }
}

/**
 * Antwort `GET /bestellungen/neu` auf der Box. Zeilen mit kaputtem Rahmen
 * (Kennung) zählen in `verworfen`. Ist nur die `eingabe` kaputt, bleibt die
 * Zeile mit `eingabe: null` (die Box quittiert sie `ungueltig`, §4.6).
 * → `{ ok: true, value: { bestellungen, verworfen } }`
 */
function pruefeBestellungenNeu(input, opt = {}) {
  const limit = opt.limit || MAX_BESTELLUNGEN_ABHOLEN
  if (!istObjekt(input) || !Array.isArray(input.bestellungen))
    return fehler(
      'bestellungen',
      FEHLER.typ,
      'Feld „bestellungen“ ist keine Liste.'
    )
  if (input.bestellungen.length > limit)
    return fehler(
      'bestellungen',
      FEHLER.zuViele,
      'Feld „bestellungen“ hat zu viele Einträge.'
    )
  const rahmen = f.obj({
    uid,
    kartennummer,
    bestellId,
    reference: referenz,
    eingegangenAm: f.iso(),
    eingabe: f.eigen((v) => ({ ok: true, value: v }), { opt: true, nul: true }),
  })
  const bestellungen = []
  let verworfen = 0
  for (const roh of input.bestellungen) {
    const r = pruefe(rahmen, roh)
    if (!r.ok) {
      verworfen += 1
      continue
    }
    const e = pruefe(eingabe, r.value.eingabe)
    bestellungen.push({ ...r.value, eingabe: e.ok ? e.value : null })
  }
  return { ok: true, value: { bestellungen, verworfen } }
}

/**
 * Zeitpunkt `eingegangenAm` für die Prüfung auf der Box (§4.6): begrenzt auf
 * [jetzt − 15 Tage, jetzt + 5 min]. → `{ wert: ISO, begrenzt: boolean }`
 * (`begrenzt` → der Eintrag bekommt `attention`).
 */
function begrenzeEingegangenAm(iso, jetztMs) {
  const t = Date.parse(iso)
  const min = jetztMs - EINGEGANGEN_MAX_ALTER_TAGE * 86400000
  const max = jetztMs + EINGEGANGEN_MAX_VORAUS_MIN * 60000
  if (Number.isNaN(t) || t < min)
    return { wert: new Date(min).toISOString(), begrenzt: true }
  if (t > max) return { wert: new Date(max).toISOString(), begrenzt: true }
  return { wert: new Date(t).toISOString(), begrenzt: false }
}

/** Die Eingabe der VM als Körper für `validateAppOrder` (die `bestellId` steht neben der Eingabe). */
function eingabeFuerPruefung(zeile) {
  return { ...zeile.eingabe, bestellId: zeile.bestellId }
}

/**
 * Abfrage von `GET /karten/neu` und `GET /bestellungen/neu`: `?limit=`.
 * Fehlt `limit`, gilt die Obergrenze. Darüber → Fehler.
 */
function pruefeAbholenAbfrage(art, query) {
  const max = art === 'karten' ? MAX_KARTEN_ABHOLEN : MAX_BESTELLUNGEN_ABHOLEN
  if (art !== 'karten' && art !== 'bestellungen')
    throw new Error('art muss „karten“ oder „bestellungen“ sein')
  const q = query || {}
  if (q.limit === undefined) return { ok: true, value: { limit: max } }
  if (typeof q.limit !== 'string' || !/^\d{1,4}$/.test(q.limit))
    return fehler('limit', FEHLER.typ, 'Feld „limit“ ist keine Zahl.')
  const limit = Number(q.limit)
  if (limit < 1 || limit > max)
    return fehler(
      'limit',
      FEHLER.bereich,
      'Feld „limit“ liegt außerhalb des Bereichs.'
    )
  return { ok: true, value: { limit } }
}

/** Abfrage von `GET /stand`: `?art=karten|bestellungen&nach=<Schlüssel>&limit=`. */
function pruefeStandAbfrage(query) {
  const q = query || {}
  if (typeof q.art !== 'string' || !STAND_ARTEN.includes(q.art))
    return fehler('art', FEHLER.wert, 'Feld „art“ hat einen unzulässigen Wert.')
  const value = { art: q.art, nach: null, limit: MAX_LISTE }
  if (q.nach !== undefined) {
    if (typeof q.nach !== 'string' || !PRODUKT_ID.test(q.nach))
      return fehler(
        'nach',
        FEHLER.muster,
        'Feld „nach“ hat ein falsches Format.'
      )
    value.nach = q.nach
  }
  if (q.limit !== undefined) {
    if (typeof q.limit !== 'string' || !/^\d{1,4}$/.test(q.limit))
      return fehler('limit', FEHLER.typ, 'Feld „limit“ ist keine Zahl.')
    value.limit = Number(q.limit)
    if (value.limit < 1 || value.limit > MAX_LISTE)
      return fehler(
        'limit',
        FEHLER.bereich,
        'Feld „limit“ liegt außerhalb des Bereichs.'
      )
  }
  return { ok: true, value }
}

/** Pfadteile von `PUT /medien/:id/teil/:n`. `teile` (aus dem Anlegen) prüft den Bereich von `n`. */
function pruefeMedienTeilParameter(id, n, teile) {
  if (typeof id !== 'string' || !B64URL_22.test(id))
    return fehler('id', FEHLER.muster, 'Feld „id“ hat ein falsches Format.')
  if (typeof n !== 'string' || !/^\d{1,3}$/.test(n))
    return fehler('n', FEHLER.muster, 'Feld „n“ hat ein falsches Format.')
  const nr = Number(n)
  const max = teile === undefined ? MEDIEN_MAX_TEILE : teile
  if (nr < 0 || nr >= max)
    return fehler('n', FEHLER.bereich, 'Feld „n“ liegt außerhalb des Bereichs.')
  return { ok: true, value: { id, n: nr } }
}

/**
 * Prüft die URL, die die VM für eine Mediendatei nennt, **bevor** die Box sie an
 * Meta gibt (§6): genau `<basis>/api/extern/medien/<Token>` mit einem Token aus
 * 43 Zeichen base64url, nichts sonst (keine Query, kein Fragment).
 * `basis` = `EXTERN_BASIS_URL` ohne Schrägstrich am Ende.
 */
function pruefeMedienUrl(url, basis) {
  const prefix = `${String(basis).replace(/\/+$/, '')}/api/extern/medien/`
  if (typeof url !== 'string' || !url.startsWith(prefix))
    return fehler('url', FEHLER.muster, 'Die Adresse der Datei passt nicht.')
  const token = url.slice(prefix.length)
  if (!B64URL_43.test(token))
    return fehler('url', FEHLER.muster, 'Die Adresse der Datei passt nicht.')
  return { ok: true, value: url }
}

/** Magic Bytes (§6): JPEG `FF D8 FF`, MP4 `ftyp` ab Byte 4. */
function passtZuTyp(mime, kopfBytes) {
  const b = kopfBytes
  if (!b || b.length < 12) return false
  if (mime === 'image/jpeg')
    return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
  if (mime === 'video/mp4')
    return b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70
  return false
}

module.exports = {
  // Konstanten
  SIGNATUR_KENNUNG,
  SIGNATUR_KENNUNG_ANTWORT,
  SYNC_PFAD,
  ZEITFENSTER_S,
  NONCE_NACHLAUF_S,
  NONCE_AUFBEWAHRUNG_S,
  UHR_ABWEICHUNG_WARNUNG_S,
  SIGNATUR_FEHLER_PRO_MINUTE,
  JSON_MAX_BYTES,
  MEDIEN_TEIL_MAX_BYTES,
  MAX_LISTE,
  MAX_KARTEN_ABHOLEN,
  MAX_BESTELLUNGEN_ABHOLEN,
  MAX_PRODUKTE,
  BOX_MAX_NEUE_KARTEN_LAUF,
  BOX_MAX_NEUE_KARTEN_TAG,
  BOX_MAX_OFFENE_APP_EINTRAEGE,
  REGISTER_MIN_ABSTAND_MIN,
  SNAPSHOT_MAX_ALTER_TAGE,
  ZEITEN_VORLAUF_TAGE,
  BOX_STILL_MIN,
  MEDIEN_TTL_MIN,
  MEDIEN_MAX_MB,
  MEDIEN_MAX_TEILE,
  MEDIEN_TYPEN,
  RUECKFRAGE_MAX_ZEICHEN,
  EINGEGANGEN_MAX_ALTER_TAGE,
  EINGEGANGEN_MAX_VORAUS_MIN,
  SNAPSHOT_ARTEN,
  STAND_ARTEN,
  KARTEN_STATUS,
  BESTELL_STATUS,
  FEHLER,
  // Schemas
  SCHEMAS,
  SNAPSHOT_DATEN,
  NACHRICHTEN,
  pruefe,
  pruefeNachricht,
  // Version, Signatur
  kanonisch,
  version,
  zeilenVersion,
  kartenVersion,
  inhaltHash,
  signaturText,
  signiere,
  pruefeSignatur,
  leseAnfrageKopf,
  zeitImFenster,
  nonceBehaltenBis,
  // Besondere Prüfungen
  validateRueckfrage,
  pruefeSnapshot,
  pruefeKartenAnfrage,
  pruefeStatusAnfrage,
  pruefeKartenNeu,
  pruefeBestellungenNeu,
  begrenzeEingegangenAm,
  eingabeFuerPruefung,
  pruefeAbholenAbfrage,
  pruefeStandAbfrage,
  pruefeMedienTeilParameter,
  pruefeMedienUrl,
  passtZuTyp,
}
