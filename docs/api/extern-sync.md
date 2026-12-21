# Abgleich Box ↔ VM `/api/sync/v1` (TASK-111)

Der Vertrag zwischen der **Box** (Quelle der Wahrheit) und der **VM** (öffentliche App). Nur die Box
ruft; die VM antwortet. Design und Begründungen:
[konzepte/oeffentlicher-server-vm.md](../konzepte/oeffentlicher-server-vm.md) §4, §6, §9. Die
Kunden-App spricht diese Endpunkte nie an; ihr Vertrag steht in [extern.md](extern.md).

Umsetzung: `apps/bakery-api/src/services/extern-sync.core.js` (Schemas, Prüfungen, `version()`,
`signaturText()`, Konstanten) und `extern-sync.types.ts` (Typen). **Beide Seiten prüfen jede Nachricht
mit diesem Modul.** Die Regeln der Karten und Bestellungen stehen in `kundenkarte.core.js`
(`composeStand`, `zustandAusBuchungen`, `kartenHerkunft`, `validateAppOrder`).

Alle Beispiele sind erfundene Daten.

## Grundregeln

- **Nur ausgehend von der Box**, HTTPS, JSON (`Content-Type: application/json`), Körper höchstens 1 MiB
  (`JSON_MAX_BYTES`), Medien-Teile 4 MiB (`MEDIEN_TEIL_MAX_BYTES`).
- **Unbekannte Felder werden verworfen:** die Prüfung liefert eine Kopie mit nur den bekannten Feldern.
- **Listen höchstens 200 Einträge** (`MAX_LISTE`), beim Abholen Karten ≤ 200, Bestellungen ≤ 50.
- **Texte mit Längengrenze**, ohne Steuerzeichen (Ausnahme: Beschreibungen mit Zeilenumbruch, und die
  Texte der Kundeneingabe, die die Box mit `validateAppOrder` prüft).
- **Fehlermeldungen der Prüfung nennen nie den Wert**, nur Pfad und Code (`typ`, `fehlt`, `laenge`,
  `muster`, `bereich`, `wert`, `zu_viele`, `version`, `link`, `zeichen`).
- **Die Box gewinnt immer.** Alles, was von der VM kommt, ist auf der Box eine unsichere Eingabe.
- **Bestellungen** gehen über Systemgrenzen nur als `(instanz, uid)`. Keine fortlaufende ID der VM
  verlässt die VM. Status-Zeilen tragen zusätzlich `kartennummer` und `bestellId`.
- **Karten** gehen über Systemgrenzen nur als `kartennummer`. Nummern, die mit `Z` beginnen
  (`kartenHerkunft(nr) === 'box'`), gibt nur die Box aus; die VM zieht nie eine.
- **Idempotent:** Abholen, Quittungen und Pushes dürfen wiederholt werden.
- Antworten sind Objekte (nie eine nackte Liste), z. B. `{ "karten": [ … ] }`.

## Schutz (Signatur)

Jede Anfrage trägt vier Kopfzeilen:

| Kopfzeile           | Inhalt                                                                        |
| ------------------- | ----------------------------------------------------------------------------- |
| `X-Bakery-Zeit`     | Unix-Sekunden der Box, `^[1-9]\d{0,11}$` (als Text so signiert, wie gesendet) |
| `X-Bakery-Nonce`    | 16 Byte Zufall, base64url (22 Zeichen)                                        |
| `X-Bakery-Inhalt`   | SHA-256 des Körpers in hex (leerer Körper: Hash von nichts)                   |
| `X-Bakery-Signatur` | Ed25519 über den Text unten, base64url (86 Zeichen)                           |

```
BAKERY-SYNC-1
<METHODE>
<Pfad mit Query, roh>
<Zeit>
<Nonce>
<X-Bakery-Inhalt>
```

Beispiel (`signaturText('anfrage', …)`, Zeilen mit `\n` getrennt):

```
BAKERY-SYNC-1\nPUT\n/api/sync/v1/karten?x=1\n1798761600\nDDDDDDDDDDDDDDDDDDDDDD\naaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
```

**Pfad im Signatur-Text:** der volle Pfad mit Query, **wie empfangen** (`/api/sync/v1/…`, in Express
`req.originalUrl`), nicht der Pfad relativ zu einem Router. **Nonce:** für jede Anfrage eine frische,
auch bei Wiederholungen derselben Nachricht (sonst lehnt die VM die Wiederholung als Replay ab).

**Schlüssel:** nur über `ladeSchluessel(pem | 32 Rohbytes, 'public'|'private')`. Das liefert ein
`KeyObject` und wirft, wenn es kein Ed25519 ist (RSA, EC, … werden nie angenommen). `signiere` und
`pruefeSignatur` verlangen so ein `KeyObject`.

Die VM prüft in **einem** Aufruf `pruefeAnfrage({ headers, methode, pfad, jetztS, schluessel })`
(`schluessel`: `[box.pub]`, bei einem Schlüsselwechsel `[box.pub, box-neu.pub]`; es genügt einer). Das
Ergebnis ist `{ ok: true, value: { nonce, behaltenBis, zeit, inhalt } }` oder `{ ok: false }` (immer
gleich 401, ohne Grund). Die **Nonce speichert der Aufrufer** (doppelt = 401) bis `behaltenBis`; den
Körper liest er erst danach als Strom und vergleicht dessen SHA-256 mit `inhalt`
(`pruefeKoerperHash`, Abweichung: 400). Im Einzelnen prüft `pruefeAnfrage` anhand der Kopfzeilen
(`leseAnfrageKopf`):
Signatur gegen `box.pub`, Zeit ±300 s (`ZEITFENSTER_S`, `zeitImFenster`), Nonce noch nicht gesehen
(gespeichert bis `Zeit + 360 s`, `NONCE_AUFBEWAHRUNG_S`, `nonceBehaltenBis`). Danach liest sie den Körper
als Strom und vergleicht den SHA-256 mit `X-Bakery-Inhalt` (Abweichung: 400). Jeder Fehler der Anmeldung
antwortet gleich: `401 { "success": false, "error": "unauthorized" }`. Falsche Signaturen: 30/min je IP
(`SIGNATUR_FEHLER_PRO_MINUTE`), dann 429.

**Antwort der VM** trägt `X-Bakery-Instanz` und `X-Bakery-Signatur` über

```
BAKERY-SYNC-1-ANTWORT\n<Nonce der Anfrage>\n<Status>\n<Instanz>\n<SHA-256 des Antwortkörpers>
```

(`signaturText('antwort', …)`). Die Box prüft sie mit
`pruefeAntwort({ headers, status, nonce, bodyBytes, schluessel, instanz? })` (`nonce` = die der eigenen
Anfrage, `instanz` = die zuletzt gesehene) und verwirft jede Antwort ohne gültige Signatur
(`{ ok: false }`). Eine gültig signierte Antwort einer **anderen** Instanz meldet
`value.gewechselt: true` (Instanzwechsel, Design §4.6). `signiere` und `pruefeSignatur` kapseln Ed25519
(`crypto.sign(null, …)`), `inhaltHash` den SHA-256.

## Versionen

`version(obj)` ist der SHA-256 (hex) über kanonisches JSON (Schlüssel sortiert, keine Leerzeichen),
**unabhängig von der Reihenfolge der Schlüssel**. Gleicher Hash = nichts zu tun. `zeilenVersion(zeile)`
rechnet sie für eine Zeile ohne ihr Feld `version`; die VM prüft, dass sie stimmt
(`pruefeKartenAnfrage`, `pruefeStatusAnfrage`, `pruefeSnapshot`). Die Prüfung ändert Texte nie: die
geprüfte Zeile ist byte-gleich der gesendeten, ihre `zeilenVersion` bleibt gleich. Zahlen müssen endlich sein, Datums-
Objekte vorher als Text (ISO) in die Nachricht.

## Zeilen kaputt: überspringen statt blockieren

`PUT /karten`, `PUT /karten/register` und `PUT /bestellungen/status` werden **zeilenweise** geprüft.
Ein Fehler in einer Zeile macht die anderen nicht ungültig:

- Die **Box prüft jede Zeile vor dem Senden** mit `pruefeKartenZeile`, `pruefeStatusZeile`,
  `pruefeRegisterZeile` (und die Snapshot-Einträge mit `pruefeProdukt`, `pruefeStempelregel`,
  `pruefeGutschein`, **bevor** sie die `version` des Snapshots berechnet). Eine Zeile oder ein Eintrag mit
  Fehler wird **nicht gesendet**, die Box meldet es (Alarm) und läuft weiter. Beispiele aus der Praxis:
  eine Rückfrage mit Link, ein Steuerzeichen (z. B. U+0085) im Namen einer Regel, das über
  `verlauf[].text` auch in die Kartenzeilen wandert, ein Text mit CRLF.
- Die **VM** prüft dieselben Zeilen beim Empfang. Ein kaputter Rahmen (kein Objekt, keine Liste, mehr
  als 200 Zeilen) bleibt `400`. Eine kaputte Zeile beantwortet sie mit `ergebnis: "ungueltig"` für genau
  diese Zeile (`index` = Stelle in der gesendeten Liste) und verarbeitet die übrigen.
  `pruefeKartenAnfrage`, `pruefeStatusAnfrage` und `pruefeRegisterAnfrage` liefern dafür
  `{ gueltig: [{ index, value }], ungueltig: [{ index, schluessel, field, code }] }`.
- **Snapshots** bleiben ganz oder gar nicht (`400`): ein Snapshot mit kaputtem Eintrag hätte eine
  `version`, die nicht zu den Daten passt. Darum filtert die Box vorher.
- **Rückfrage-Text:** die Box muss ihn schon bei der Eingabe und nochmals vor dem Senden mit
  `validateRueckfrage` prüfen (die Eingabe im Eingang erlaubt heute Links; die Rückfrage-Prüfung nicht).

## Kompatibilität

Die **VM wird vor der Box** ausgeliefert. Neue Felder sind immer optional (`opt`); die VM ignoriert, was sie
nicht kennt, und eine alte Box sendet keine neuen Felder. Pflichtfelder kommen erst, wenn beide Seiten
laufen.

## Endpunkte

Alle Pfade unter `/api/sync/v1`. „Schema“ nennt den Namen für `pruefeNachricht(name, body)`.

| Nr. | Aufruf                                | Anfrage-Schema / Prüfung                  | Antwort-Schema / Prüfung                         |
| --- | ------------------------------------- | ----------------------------------------- | ------------------------------------------------ |
| 1   | `POST /hallo`                         | `halloAnfrage`                            | `halloAntwort`                                   |
| 2   | `PUT /snapshot/:art`                  | `pruefeSnapshot(art, body)`               | `snapshotAntwort`                                |
| 3a  | `GET /karten/neu?limit=200`           | `pruefeAbholenAbfrage('karten', …)`       | `pruefeKartenNeu`                                |
| 3b  | `POST /karten/neu/quittung`           | `kartenQuittungAnfrage`                   | `quittungAntwort`                                |
| 4a  | `GET /bestellungen/neu?limit=50`      | `pruefeAbholenAbfrage('bestellungen', …)` | `pruefeBestellungenNeu`                          |
| 4b  | `POST /bestellungen/quittung`         | `bestellungenQuittungAnfrage`             | `quittungAntwort`                                |
| 5   | `PUT /karten`                         | `pruefeKartenAnfrage`                     | `kartenAntwort`                                  |
| 5b  | `PUT /karten/register`                | `registerAnfrage`                         | `registerAntwort`                                |
| 6   | `PUT /bestellungen/status`            | `pruefeStatusAnfrage`                     | `statusAntwort`                                  |
| 7   | `GET /stand?art=karten\|bestellungen` | `pruefeStandAbfrage`                      | `standKartenAntwort`, `standBestellungenAntwort` |
| 8   | `POST /medien`                        | `medienAnlegenAnfrage`                    | `medienAnlegenAntwort`                           |
| 9   | `PUT /medien/:id/teil/:n`             | roher Körper, `pruefeMedienTeilParameter` | `medienTeilAntwort`                              |
| 10  | `POST /medien/:id/fertig`             | leer                                      | `medienFertigAntwort`                            |
| 11  | `DELETE /medien/:id`                  | leer                                      | `medienLoeschenAntwort`                          |

### 1. `POST /hallo`

Der Takt der Box (jede Minute): Instanz, Uhrzeit und Versionen der VM, wartende Karten und Bestellungen.

```json
{ "client": "box" }
```

```json
{
  "instanz": "CCCCCCCCCCCCCCCCCCCCCC",
  "zeit": "2027-03-01T08:00:00.000Z",
  "versionen": {
    "sortiment": "<sha256>",
    "zeiten": null,
    "kundenkarte": "<sha256>"
  },
  "wartend": { "karten": 1, "bestellungen": 2 },
  "aeltesteWartendeAm": "2027-03-01T07:41:00.000Z",
  "freierPlatzMb": 1200,
  "medien": { "anzahl": 0, "belegtMb": 0 },
  "vollabgleichNoetig": false,
  "ereignisse": {
    "eingang_voll": 0,
    "heute_nicht_online": 1,
    "nicht_bereit": 0,
    "signatur_abgewiesen": 3
  }
}
```

`ereignisse` sind Zähler seit dem letzten Abholen, ohne Personendaten. Eine andere `instanz` als zuletzt
bedeutet eine neu aufgesetzte oder zurückgespielte VM-Datenbank (Instanzwechsel, Design §4.6).

### 2. `PUT /snapshot/:art`

`art` = `sortiment`, `zeiten` oder `kundenkarte`; `version` = `version(daten)` der **geprüften** Daten.

**Neu senden, auch unverändert.** Die Box schickt **jeden** Snapshot mindestens alle 24 Stunden neu, auch wenn
sich nichts geändert hat. Die VM misst das Alter des Sortiments als `max(letzter PUT, letztes gültiges hallo)`
und nimmt Bestellungen nur an, solange das Sortiment höchstens `SNAPSHOT_MAX_ALTER_TAGE` (7) alt ist: Eine Box,
die sich regelmäßig meldet, hält die VM „bereit“ (ruhiger Katalog), eine stumme Box nicht.

```json
{
  "version": "<sha256 von daten>",
  "daten": {
    "regeln": [
      {
        "id": 1,
        "name": "Brotkarte",
        "beschreibung": null,
        "stempelZiel": 10,
        "tageslimit": 2,
        "praemie": "Ein Laib Brot"
      }
    ],
    "gutscheine": [
      {
        "id": 4,
        "titel": "Frühlingsgruß",
        "wert": "−10 %",
        "bedingung": null,
        "gueltigVon": null,
        "gueltigBis": "2027-04-30"
      }
    ]
  }
}
```

- `sortiment`: `{ "produkte": [ { id, name, category, price, short_description, description, allergens,
vegan, seasonal, image } ] }` (Positivliste aus `extern-public.core.js`, höchstens 500 Produkte).
- `zeiten`: `{ "zeiten": { "1": {opens, closes}|null, … "7": … }, "quelle": "standard"|"eingestellt",
"abholtage": { "2027-03-02": {opens, closes}|null, … } }` (heute … heute + 45 Tage). Die VM gibt `abholtage` unverändert
  als optionales Feld von `GET /api/extern/oeffentlich/oeffnungszeiten` weiter ([extern.md](extern.md)), damit die
  Kunden-App geschlossene Tage nicht anbietet.
- `kundenkarte`: wie oben; **nicht** `stempelHinweis` und `kassenHinweis`.

Antwort: `{ "ok": true, "version": "<sha256>" }`.

### 3. Karten abholen

`GET /karten/neu?limit=200` → Karten ohne Quittung, älteste zuerst:

```json
{
  "karten": [
    {
      "kartennummer": "K7Q4M2",
      "geheimnisHash": "<64 hex>",
      "qrSchluessel": "<43 base64url>",
      "erstelltAm": "2027-03-01T07:41:00.000Z"
    }
  ]
}
```

`pruefeKartenNeu(body, { jetzt })` verwirft **einzelne** kaputte Zeilen (Format, Nummer `Z…`,
`erstelltAm` nach jetzt + 5 min) und zählt sie in `verworfen`; ein kaputter Rahmen oder mehr als
`limit` Zeilen ist ein Fehler. Danach `POST /karten/neu/quittung`:

```json
{ "kartennummern": ["K7Q4M2"] }
```

Antwort: `{ "ok": true, "anzahl": 1 }`.

### 4. Bestellungen abholen

`GET /bestellungen/neu?limit=50`:

```json
{
  "bestellungen": [
    {
      "uid": "AAAAAAAAAAAAAAAAAAAAAA",
      "kartennummer": "K7Q4M2",
      "bestellId": "abcdefgh12",
      "reference": "A-K7Q4",
      "eingabe": {
        "positionen": [{ "produktId": "kornbrot-500g", "menge": 2 }],
        "abholtag": "2027-03-03",
        "abholzeit": "09:00",
        "name": "Erika Beispielfrau",
        "telefon": "+49 151 0000 0000",
        "anmerkung": null
      },
      "eingegangenAm": "2027-03-01T08:00:00.000Z"
    }
  ]
}
```

`eingabe` ist die Eingabe der Kundschaft; Namen und Preise der Artikel schickt die VM nicht mit.
`pruefeBestellungenNeu` zählt Zeilen mit kaputter Kennung in `verworfen`; ist nur die `eingabe` kaputt,
bleibt die Zeile mit `eingabe: null` (die Box quittiert `ungueltig`). Die Box prüft jede Eingabe neu:

```js
validateAppOrder(eingabeFuerPruefung(zeile), {
  betriebsart: 'eingang',
  products,
  hoursOn,
  today,
  nowTime, // aus begrenzeEingegangenAm(zeile.eingegangenAm, jetzt)
})
```

Ergebnis in der Betriebsart `eingang`: `{ ok: true, order, probleme: [{ code, field, message }] }` (weiche
Probleme: `produkt_unbekannt`, `abholtag_vergangenheit`, `abholtag_zu_weit`, `tag_geschlossen`,
`abholzeit_ausserhalb`, `vorlauf`; Eintrag mit `attention`) oder `{ ok: false, field, code, message }`
(harter Fehler, Quittung `ungueltig`).

`POST /bestellungen/quittung`:

```json
{
  "quittungen": [
    {
      "uid": "AAAAAAAAAAAAAAAAAAAAAA",
      "kartennummer": "K7Q4M2",
      "bestellId": "abcdefgh12",
      "ergebnis": "eingang",
      "reference": "A-K7Q4"
    },
    {
      "uid": "BBBBBBBBBBBBBBBBBBBBBB",
      "kartennummer": "K7Q4M2",
      "bestellId": "abcdefgh13",
      "ergebnis": "ungueltig",
      "reference": null
    }
  ]
}
```

`reference` ist die Nummer im Eingang der Box (bei Kollision eine neue). Antwort wie bei Karten.

### 5. Kartenstände hochschicken

`PUT /karten`: Zustand mit `zustandAusBuchungen`, Version mit `zeilenVersion`.

```json
{
  "karten": [
    {
      "kartennummer": "K7Q4M2",
      "status": "aktiv",
      "zustand": {
        "stempel": [{ "regelId": 1, "stand": 3 }],
        "eingeloest": [{ "gutscheinId": 4, "am": "2027-03-01" }],
        "verlauf": [
          {
            "art": "stempel",
            "anzahl": 1,
            "am": "2027-03-01T08:12:00.000Z",
            "text": "1 Stempel"
          }
        ]
      },
      "version": "<sha256 der Zeile ohne version>"
    }
  ]
}
```

Antwort: `{ "ergebnisse": [ { "index": 0, "kartennummer": "K7Q4M2", "ergebnis": "ok" } ] }` (`unbekannt`,
wenn die VM die Karte nicht kennt; `ungueltig` für eine kaputte Zeile, `kartennummer` dann `null`, wenn
unlesbar). Die VM setzt die Ansicht der App mit
`composeStand(snapshotKundenkarte, zustand, heute, { erstelltAt, bestaetigtAt })` zusammen (`erstelltAt`
der Karte ist Pflicht: `stand` ist die letzte Bestätigung der Box, sonst `erstelltAt`, nie leer).

### 5b. `PUT /karten/register`

Neuaufbau und Karten der Box (`Z…`). Hash und Schlüssel bleiben unverändert, außer `ersetzen: true`.

```json
{
  "karten": [
    {
      "kartennummer": "ZK7Q4M",
      "geheimnisHash": "<64 hex>",
      "qrSchluessel": "<43 base64url>",
      "status": "aktiv"
    }
  ],
  "ersetzen": false
}
```

Antwort: `{ "ergebnisse": [ { "index": 0, "kartennummer": "ZK7Q4M", "ergebnis": "angelegt" } ] }`
(`angelegt`, `bestaetigt`, `abweichend`, `ersetzt`, `ungueltig`; mit `index`).

### 6. Bestellstatus hochschicken

`PUT /bestellungen/status` mit Status-Zeilen **oder** Löschzeilen (anonymisierter Eintrag):

```json
{
  "bestellungen": [
    {
      "instanz": "CCCCCCCCCCCCCCCCCCCCCC",
      "uid": "AAAAAAAAAAAAAAAAAAAAAA",
      "kartennummer": "K7Q4M2",
      "bestellId": "abcdefgh12",
      "status": "rueckfrage",
      "rueckfrage": "Passt Dienstag um 9 Uhr?",
      "bestaetigt": null,
      "reference": "A-K7Q4",
      "version": "<sha256 der Zeile ohne version>"
    },
    {
      "instanz": "CCCCCCCCCCCCCCCCCCCCCC",
      "uid": "BBBBBBBBBBBBBBBBBBBBBB",
      "kartennummer": "K7Q4M2",
      "bestellId": "abcdefgh13",
      "geloescht": true
    }
  ]
}
```

- `status`: `eingegangen`, `rueckfrage`, `bestaetigt`, `abgelehnt`.
- `bestaetigt`: `{ "abholtag": "2027-03-03", "abholzeit": "09:00" | null, "storniert": false }` oder `null`.
- **Rückfrage-Text:** 1 bis 500 Zeichen, nur `\n` als Umbruch (kein `\r`), keine Steuer- und
  Formatzeichen (`\p{Cf}` wie LRM/RLM, U+2063, U+061C, U+202E; U+2028/2029), **keine Links**
  (`validateRueckfrage`: dieselbe `containsLink`-Regel wie bei Ausgangstexten in
  `whatsapp-antworten.core.js`, zusätzlich nach NFKC und mit `。｡．` als Punkt). Der Text wird nie
  verändert. Die Box prüft ihn vor dem Senden, die VM beim Empfang.
- Die VM übernimmt eine Zeile nur, wenn `instanz` ihre eigene ist und `uid`, `kartennummer` und
  `bestellId` zu **derselben** gespeicherten Bestellung gehören.

Antwort: `{ "ergebnisse": [ { "index": 0, "uid": "AAAAAAAAAAAAAAAAAAAAAA", "ergebnis": "ok" } ] }`
(`ok`, `abweichend`, `unbekannt`, `geloescht`, `ungueltig`; jedes Ergebnis mit `index`, `uid` ist bei einer
unlesbaren Zeile `null`).

### 7. Stand-Listen (nächtlicher Vollabgleich)

`GET /stand?art=karten&nach=K7Q4M2&limit=200` (`nach` und `limit` optional) liefert die Versionen seitenweise:

```json
{
  "art": "karten",
  "eintraege": [{ "kartennummer": "K7Q4M2", "version": "<sha256>" }],
  "weiter": "K7Q4M2"
}
```

`weiter` = Wert für `nach` der nächsten Seite, `null` am Ende. Bei `art=bestellungen` heißen die Einträge
`{ "uid", "version" }`.

### 8. Medien (Meta)

1. `POST /medien`: `{ "sha256": "<64 hex>", "groesse": 5242880, "mime": "image/jpeg", "teile": 2,
"zweck": "meta" }`. Erlaubt: `image/jpeg` bis 8 MiB, `video/mp4` und `video/quicktime` bis 100 MiB (`MEDIEN_TYPEN`); `teile`
   genau `ceil(groesse / 4 MiB)` (jeder Teil 4 MiB, nur der letzte ist kürzer), höchstens 64. Antwort `{ "id": "<22 base64url>" }`, oder mit
   `url` und `gueltigBis`, wenn die Datei schon da ist.
2. `PUT /medien/:id/teil/:n` (n ab 0): roher Körper `application/octet-stream`, `X-Bakery-Inhalt` = Hash
   des Teils. Antwort `{ "ok": true }`. Teile dürfen wiederholt werden.
3. `POST /medien/:id/fertig`: die VM setzt zusammen und prüft Größe, SHA-256, Typ und Magic Bytes
   (`passtZuTyp`), Gesamtgrenze `MEDIEN_MAX_MB` (sonst 507). Antwort
   `{ "url": "https://<basis>/api/extern/medien/<Token 43 Zeichen>", "gueltigBis": "2027-03-01T09:00:00.000Z" }`.
   Die Box prüft die URL mit `pruefeMedienUrl(url, basis)`, bevor sie sie an Meta gibt.
4. `DELETE /medien/:id`: sobald Meta die Datei hat. Antwort `{ "ok": true }`. Ein Link gilt höchstens
   `MEDIEN_TTL_MIN` (60) Minuten.

## Konstanten (Auswahl)

| Name                                              | Wert       | Bedeutung                                  |
| ------------------------------------------------- | ---------- | ------------------------------------------ |
| `ZEITFENSTER_S`                                   | 300        | Zeitfenster der Anfrage                    |
| `NONCE_AUFBEWAHRUNG_S`                            | 360        | Nonce bleibt bis `Zeit + 360 s`            |
| `MAX_LISTE`                                       | 200        | Listen im Körper                           |
| `MAX_KARTEN_ABHOLEN` / `MAX_BESTELLUNGEN_ABHOLEN` | 200 / 50   | `limit` beim Abholen                       |
| `RUECKFRAGE_MAX_ZEICHEN`                          | 500        | Rückfrage-Text                             |
| `BOX_MAX_NEUE_KARTEN_LAUF` / `_TAG`               | 500 / 2000 | Deckel der Box gegen eine kaputte VM       |
| `BOX_MAX_OFFENE_APP_EINTRAEGE`                    | 100        | Sicherheitsdeckel der Box beim Abholen     |
| `SNAPSHOT_MAX_ALTER_TAGE`                         | 7          | älter: keine Bestellungen mehr             |
| `BOX_STILL_MIN`                                   | 15         | ohne `hallo`: keine Bestellungen für heute |
| `MEDIEN_TTL_MIN` / `MEDIEN_MAX_MB`                | 60 / 2048  | Link-Dauer, Gesamtgrenze der Medien        |

## Stand des Abgleichs in der Verwaltung (Box, TASK-111 T3b)

Nicht Teil des Vertrags mit der VM, sondern die Schnittstelle der Box-API für die Verwaltung
(`routes/extern-sync.routes.ts`, hinter dem Guard). Keine Kundendaten: nur Zeiten, Zähler, Codes und feste
Sätze (Kartennummern fehlen, die Konflikte erscheinen nur als Zahl).

- `GET /api/extern-sync/status` (verkauf, inhaber): `{ aktiv, laeuft, gestoert, letzterErfolg, hinweis }`.
  `aktiv` = `EXTERN_SYNC=an`, `laeuft` = der Abgleich ist gestartet, `gestoert` = nicht gestartet oder der
  letzte Erfolg ist älter als 10 Minuten (oder noch nie gelungen und der letzte Lauf fehlgeschlagen).
  `hinweis` ist der Satz für „Heute“. Der Inhaber bekommt zusätzlich `letzterFehler`, `alarme`,
  `wartend`, `aeltesteWartendeAm`, `vm`, `snapshots`, `ereignisse`, `kartenKonflikte`.
  Ohne `EXTERN_SYNC=an`: `aktiv: false`, sonst nichts.
- `POST /api/extern-sync/jetzt` (inhaber): einen Lauf sofort. `409 abgleich_aus`, wenn ausgeschaltet.
