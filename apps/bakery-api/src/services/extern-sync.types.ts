/**
 * Typen des Abgleichs zwischen Box und VM (TASK-111, T1). Spiegel von
 * `extern-sync.core.js`: die Prüfung dort ist maßgeblich, diese Typen
 * beschreiben nur, was sie nach erfolgreicher Prüfung liefert.
 * Beschreibung der Endpunkte: `docs/api/extern-sync.md`.
 */

/** Fehler jeder Prüfung. `field` mit Pfad, nie der Wert (keine Kundendaten). */
export interface SyncFehler {
  ok: false
  field: string
  code:
    | 'typ'
    | 'fehlt'
    | 'laenge'
    | 'muster'
    | 'bereich'
    | 'wert'
    | 'zu_viele'
    | 'version'
    | 'link'
    | 'zeichen'
  message: string
}

export type SyncPruefung<T> = { ok: true; value: T } | SyncFehler

export type KartenStatus = 'aktiv' | 'gesperrt'
export type BestellStatus =
  | 'eingegangen'
  | 'rueckfrage'
  | 'bestaetigt'
  | 'abgelehnt'
export type SnapshotArt = 'sortiment' | 'zeiten' | 'kundenkarte'

/** Öffnungszeit eines Tages oder `null` (geschlossen). */
export type SyncTag = { opens: string; closes: string } | null

export interface HalloAntwort {
  instanz: string
  zeit: string
  versionen: Record<SnapshotArt, string | null>
  wartend: { karten: number; bestellungen: number }
  aeltesteWartendeAm: string | null
  freierPlatzMb: number
  medien: { anzahl: number; belegtMb: number }
  vollabgleichNoetig: boolean
  ereignisse: {
    eingang_voll: number
    heute_nicht_online: number
    nicht_bereit: number
    signatur_abgewiesen: number
  }
}

export interface SnapshotSortiment {
  produkte: Array<{
    id: string
    name: string
    category: string
    price: number | null
    short_description: string
    description: string
    allergens: string[] | null
    vegan: boolean | null
    seasonal: boolean
    image: string | null
  }>
}

export interface SnapshotZeiten {
  zeiten: Record<'1' | '2' | '3' | '4' | '5' | '6' | '7', SyncTag>
  quelle: 'standard' | 'eingestellt'
  abholtage: Record<string, SyncTag>
}

export interface SnapshotKundenkarte {
  regeln: Array<{
    id: number
    name: string
    beschreibung: string | null
    stempelZiel: number
    tageslimit: number
    praemie: string
  }>
  gutscheine: Array<{
    id: number
    titel: string
    wert: string
    bedingung: string | null
    gueltigVon: string | null
    gueltigBis: string
  }>
}

/** Ergebnis von `zustandAusBuchungen` (`kundenkarte.core.js`). */
export interface KartenZustand {
  stempel: Array<{ regelId: number; stand: number }>
  eingeloest: Array<{ gutscheinId: number; am: string }>
  verlauf: Array<{
    art: 'stempel' | 'praemie' | 'gutschein'
    anzahl: number
    am: string
    text: string
  }>
}

export interface KartenNeu {
  kartennummer: string
  geheimnisHash: string
  qrSchluessel: string
  erstelltAm: string
}

export interface KartenZeile {
  kartennummer: string
  status: KartenStatus
  zustand: KartenZustand
  /** `zeilenVersion(zeile)` */
  version: string
}

export interface RegisterZeile {
  kartennummer: string
  geheimnisHash: string
  qrSchluessel: string
  status: KartenStatus
}

/** Eingabe der Kundschaft, wie die VM sie angenommen hat. */
export interface BestellEingabe {
  positionen: Array<{ produktId: string; menge: number }>
  abholtag: string
  abholzeit: string
  name: string
  telefon: string
  anmerkung?: string | null
}

export interface BestellungNeu {
  uid: string
  kartennummer: string
  bestellId: string
  reference: string
  /** `null`: nicht lesbar - die Box quittiert `ungueltig`. */
  eingabe: BestellEingabe | null
  eingegangenAm: string
}

export interface BestellKennung {
  instanz: string
  uid: string
  kartennummer: string
  bestellId: string
}

export interface BestellStatusZeile extends BestellKennung {
  status: BestellStatus
  rueckfrage: string | null
  bestaetigt: {
    abholtag: string
    abholzeit: string | null
    storniert: boolean
  } | null
  reference: string
  version: string
}

export interface BestellLoeschZeile extends BestellKennung {
  geloescht: true
}

export interface BestellQuittung {
  uid: string
  kartennummer: string
  bestellId: string
  ergebnis: 'eingang' | 'ungueltig'
  reference: string | null
}

export interface MedienAnlegen {
  sha256: string
  groesse: number
  mime: 'image/jpeg' | 'video/mp4'
  teile: number
  zweck: 'meta'
}

/** Fehlercodes von `validateAppOrder` (`kundenkarte.core.js`). */
export type AppOrderCode =
  | 'bestell_id'
  | 'positionen_leer'
  | 'positionen_zu_viele'
  | 'positionen_typ'
  | 'produkt_id'
  | 'produkt_unbekannt'
  | 'menge'
  | 'menge_summe'
  | 'abholtag_ungueltig'
  | 'abholtag_vergangenheit'
  | 'abholtag_zu_weit'
  | 'tag_geschlossen'
  | 'abholzeit_ungueltig'
  | 'abholzeit_ausserhalb'
  | 'vorlauf'
  | 'name'
  | 'telefon'
  | 'anmerkung'

export interface AppOrderProblem {
  code: AppOrderCode
  field: string
  message: string
}

// ------------------------------------------------------------- Antworten

export interface AnfrageErgebnis<E extends string> {
  /** Stelle in der gesendeten Liste. */
  index: number
  kartennummer?: string | null
  uid?: string | null
  ergebnis: E
}

export interface KartenAntwort {
  ergebnisse: Array<
    AnfrageErgebnis<'ok' | 'unbekannt' | 'ungueltig'> & {
      kartennummer: string | null
    }
  >
}

export interface RegisterAntwort {
  ergebnisse: Array<
    AnfrageErgebnis<
      'angelegt' | 'bestaetigt' | 'abweichend' | 'ersetzt' | 'ungueltig'
    > & { kartennummer: string | null }
  >
}

export interface StatusAntwort {
  ergebnisse: Array<
    AnfrageErgebnis<
      'ok' | 'abweichend' | 'unbekannt' | 'geloescht' | 'ungueltig'
    > & { uid: string | null }
  >
}

export interface QuittungAntwort {
  ok: true
  anzahl: number
}

export interface SnapshotAntwort {
  ok: true
  version: string
}

export interface StandAntwort<K extends 'karten' | 'bestellungen'> {
  art: K
  eintraege: Array<
    K extends 'karten'
      ? { kartennummer: string; version: string }
      : { uid: string; version: string }
  >
  weiter: string | null
}

export interface MedienAnlegenAntwort {
  id: string
  url?: string
  gueltigBis?: string
}

export interface MedienFertigAntwort {
  url: string
  gueltigBis: string
}

/** Ergebnis von `pruefeKartenAnfrage`, `pruefeStatusAnfrage`, `pruefeRegisterAnfrage`. */
export interface ZeilenPruefung<T> {
  gueltig: Array<{ index: number; value: T }>
  ungueltig: Array<{
    index: number
    schluessel: string | null
    field: string
    code: SyncFehler['code']
  }>
}

/** Ergebnis von `pruefeAnfrage` (Kopfzeilen der Box). */
export interface AnfrageGeprueft {
  nonce: string
  /** Unix-Sekunden: so lange speichert die VM die Nonce. */
  behaltenBis: number
  zeit: number
  inhalt: string
}

/** Ergebnis von `pruefeAntwort` (Antwort der VM auf der Box). */
export interface AntwortGeprueft {
  instanz: string
  /** Gültig signiert, aber andere Instanz als erwartet (Instanzwechsel). */
  gewechselt: boolean
}

/** Rückgabe von `composeStand` (`KundenStandDto` ohne `kartennummer`, `qrSchluessel`). */
export interface ComposedStand {
  karten: Array<{
    regelId: number
    name: string
    beschreibung: string | null
    stempelZiel: number
    tageslimit: number
    praemie: string
    stand: number
    praemieBereit: boolean
  }>
  gutscheine: Array<{
    id: number
    titel: string
    wert: string
    bedingung: string | null
    gueltigVon: string | null
    gueltigBis: string
    eingeloestAm: string | null
  }>
  verlauf: KartenZustand['verlauf']
  /** Zeitpunkt der letzten Bestätigung der Box, sonst `erstellt_at`; nie leer. */
  stand: string
}
