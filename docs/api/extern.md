# Öffentliche API `/api/extern` (VM)

Die schmale, öffentliche API für die Kunden-App (TASK-105) und später das Partnerportal. Sie läuft
**auf der Hetzner-VM** (`api.xn--bckerei-heusser-0kb.de`, Bundle `vm.js`, Code `apps/bakery-api/src/vm`),
nicht auf der Box. Die Box ruft die VM nur ausgehend zum Abgleich auf
([extern-sync.md](extern-sync.md)); die VM erreicht die Box nie und kennt keine Verwaltung, keine
Backzettel und keine Kassendaten. Design und Begründungen:
[konzepte/oeffentlicher-server-vm.md](../konzepte/oeffentlicher-server-vm.md). Betrieb, Notaus und
Wiederaufbau: [runbook.md §7.1](../runbook.md) und `deploy/extern-vm/`.

Pfade, Felder und Fehlercodes sind dieselben wie in der ersten (nie eingeschalteten) Fassung auf der
Box; neu ist nur, wo sie laufen und woher die Daten kommen.

## Grundsätze

- **Eigene App, eigene Datenbank.** Sitzungen, Karten und Bestellungen liegen in der SQLite-Datenbank
  der VM (`migrations-vm/`). Die Quelle der Wahrheit bleibt die Box: Sortiment, Öffnungszeiten,
  Stempelkarten, Gutscheine und der Status der Bestellungen schickt sie per Abgleich hoch
  (Takt 1 Minute, danach sofort bei „Übernehmen“, Rückfrage, Verwerfen oder Sperren). Bestellungen
  und neue Karten holt die Box ab; vorher zählt nichts im Backzettel.
- **Getrennt von der Verwaltung.** Eigene Tabellen, eigenes Signaturgeheimnis (`jwt-secret`, aus dem
  systemd-Anmeldeordner), eigene Claims (`typ: extern-access`, `aud: bakery-extern`), Refresh-Tokens
  mit Präfix `ex_`. Ein Verwaltungs-Token gilt hier nicht (401).
- **Noch kein Abgleich oder noch kein Sortiment:** `503 nicht_bereit`. Die Box hat noch nie
  gesendet, Sortiment und Öffnungszeiten fehlen; die App zeigt „Zurzeit nicht verfügbar“.
- **Box still:** meldet sich die Box länger als 15 Minuten nicht (`BOX_STILL_MIN`), nimmt die VM
  **keine Bestellung für heute** mehr an (`409 heute_nicht_online`, „Für heute nehmen wir gerade keine
  Online-Bestellungen an. Bitte rufen Sie uns an.“). Für spätere Tage geht es weiter, die Bestellung
  wartet auf der VM, bis die Box sie abholt. Karten anlegen und anmelden gehen immer. Ist das Sortiment
  älter als 7 Tage, kommen gar keine Bestellungen (`503 nicht_bereit`).
- **CORS macht Caddy** (`deploy/relay/Caddyfile`, nur die Pages-Herkunft der Apps). Die App setzt selbst
  keine `Access-Control-*`-Kopfzeilen; nur lokal ohne Caddy gibt es `VM_DEV_CORS` (verboten mit
  `NODE_ENV=production`).
- **Limits:** je IP 240 Anfragen/Minute, je Konto 240/Minute, `/auth/refresh` 30/Minute je IP, Körper
  höchstens 32 kB (Caddy begrenzt zusätzlich je Pfad). Überschreitung: 429 `too_many_requests`.
  Karten anlegen und Bestellen haben eigene, strengere Limits (unten).
- **Fehler** wie überall `{ success: false, error, message }` mit deutschem Text; unerwartete Fehler
  immer nur als allgemeines 500 ohne Details.
- **Keine Personendaten im Journal:** das Zugriffsprotokoll (`[extern] METHODE PFAD - STATUS - ms`)
  hat weder Query noch Körper. Statt eines `audit_log` zählt die VM Ereignisse
  (`eingang_voll`, `heute_nicht_online`, `nicht_bereit`, `signatur_abgewiesen`), die die Box beim
  Abgleich holt und in der Kachel „Online-Bestellungen“ zeigt.
- **Aufräumen:** die VM löscht selbst (`src/vm/aufraeumen.ts`, beim Start und stündlich): Bestellungen
  35 Tage nach Eingang (nie abgeholte 3 Tage nach dem Abholtag), Name, Telefon und Anmerkung schon bei
  der Quittung der Box, Karten ohne Quittung nach 30 Tagen, Sitzungen 30 Tage nach Ablauf, Medien nach
  höchstens einer Stunde, Zähler nach 30 Tagen.
- **Partnerportal:** bis Stufe 3 antwortet jeder Pfad unter `/api/extern/partner/` mit
  `503 noch_nicht_verfuegbar`.

## Endpunkte

| Methode + Pfad                          | Anmeldung | Antwort                                                                                                             |
| --------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------- |
| `GET /oeffentlich/sortiment`            | nein      | `{ success, data: [Produkt], count }` - nur Positivliste (`extern-public.core.js`)                                  |
| `GET /oeffentlich/oeffnungszeiten`      | nein      | `{ success, data: { zeiten: { "1": null \| {opens, closes}, … }, quelle } }`                                        |
| `POST /auth/refresh` `{ refreshToken }` | -         | `{ success, data: { token, refreshToken, expiresIn } }`; 409 `refresh_superseded` / 401 = Sitzung weg               |
| `POST /auth/logout` `{ refreshToken }`  | -         | `{ success, message }` - beendet die Sitzung                                                                        |
| `/kunde/…`                              | je Pfad   | Kontoart `kunde`, siehe unten                                                                                       |
| `/partner/…`                            | -         | 503 `noch_nicht_verfuegbar` (Stufe 3, [partner-portal.md](./partner-portal.md))                                     |
| `GET /medien/…`                         | Link      | Medien für Instagram und Facebook, kurzlebiger signierter Link ([api/beitraege-kanaele.md](./beitraege-kanaele.md)) |

Produktfelder: `id, name, category, price (Euro, Zahl), short_description, description, allergens,
vegan, seasonal, image`. Sortiment und Öffnungszeiten sind der letzte **Snapshot der Box** (Positivliste
`extern-public.core.js` schon dort angewandt): nur Produkte mit `available !== false` aus dem
freigegebenen hq-Stand. Öffnungszeiten: die in der Verwaltung gespeicherten (`quelle: eingestellt`),
sonst die Standardzeiten (`quelle: standard`); Ruhetag = `null`. Feiertage und Schließtage aus dem
Bäckereikalender stehen nicht in der Wochentabelle `zeiten`, sondern in `abholtage`.

**`abholtage` (Ergänzung, TASK-111 T6):** `GET /oeffentlich/oeffnungszeiten` liefert zusätzlich
`data.abholtage` - je Datum `JJJJ-MM-TT` (heute bis +45 Tage) `null` (geschlossen: Ruhetag, Feiertag,
Schließtag) oder `{ opens, closes }`. Es ist dieselbe Tabelle, mit der die VM jede Bestellung prüft
(sonst 400 „An diesem Tag ist die Bäckerei geschlossen.“). Das Feld ist optional und kommt nur von der
VM; ältere Clients ignorieren es, die Kunden-App fällt ohne das Feld auf die Wochentabelle zurück und
bietet geschlossene Tage nie zur Auswahl an. `Cache-Control: public, max-age=60`.

## Kontoart `kunde` (TASK-105)

| Methode + Pfad                                       | Anmeldung | Antwort                                                                                    |
| ---------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------ |
| `POST /kunde/karte`                                  | nein      | 201 `{ kartennummer, geheimnis, qrSchluessel, sitzung }` - neue Karte, 10 je Stunde und IP |
| `POST /kunde/anmelden` `{ kartennummer, geheimnis }` | nein      | `{ kartennummer, qrSchluessel, sitzung }`; 401 `invalid_credentials`; 20 je 15 Min. und IP |
| `GET /kunde/karte`                                   | ja        | Stempelkarten, Gutscheine (mit `eingeloestAm`), letzte Buchungen, `qrSchluessel`           |
| `GET /kunde/bestellungen`                            | ja        | eigene Bestellungen: `status` eingegangen/rueckfrage/bestaetigt/abgelehnt, `rueckfrage`    |
| `POST /kunde/bestellungen`                           | ja        | 201 `{ id, reference }` (200 bei gleicher `bestellId`); 400 mit `field`; 10 je Stunde      |

Bestellung: `{ bestellId, positionen: [{ produktId, menge }], abholtag, abholzeit, name, telefon,
anmerkung }` (Regeln in `kundenkarte.core.js` `validateAppOrder`, auf der VM **und** in der App
dieselben). `reference` (`A-XXXX`) vergibt die VM; den Status (`eingegangen` → `rueckfrage` /
`bestaetigt` / `abgelehnt`) setzt die Box beim Abgleich. Grenzen: 10 je Stunde und Karte,
20 je Stunde und IP, höchstens 3 offene je Karte (409 `zu_viele_offen`) und 30 offene insgesamt (429
`eingang_voll`). Buchen (Stempel, Einlösen) gibt es
hier nicht - nur an der Theke der Verwaltung auf der Box (`/api/kundenkarten`, siehe
[domains/kundenkarte.md](../domains/kundenkarte.md)). Die VM legt neue Karten sofort an; die Box holt sie
beim nächsten Abgleich ab (an der Theke sofort, wenn eine unbekannte Karte gescannt wird) und gibt
den `qrSchluessel` zurück, mit dem App und Theke den Prüfcode rechnen.

## Tokens

- Access-Token: JWT HS256, 15 Minuten, bei jeder Anfrage gegen Sitzung **und Konto** geprüft. Eine
  Sperre der Box wirkt, sobald der Abgleich sie hochgeladen hat (die Box stößt ihn sofort an).
- Refresh-Token: 32 Zufallsbytes, in der Datenbank nur der SHA-256, 14 Tage gleitend, Rotation bei
  jeder Erneuerung. Ein bereits rotiertes Token beendet die ganze Sitzung, außer innerhalb von 10 s mit
  unbenutztem Nachfolger (zwei Tabs): 409 `refresh_superseded`.
- Eine Kontoart registriert sich in `createExternModule()` (`routes/extern.routes.ts`, von Box und VM
  geteilt) mit `kinds: { <art>: (auth) => { hooks: { isActive }, public?, private? } }`; auf der VM
  hängt `kunde` am `KundeStore` (`src/vm/kunde.store.ts`).

## Client und Apps

Gemeinsame Bausteine in `libs/shared/extern-client` (API-Client mit Token-Erneuerung, Design-Tokens,
PWA-Gerüst, Lade-/Fehler-/Leer-Zustände); Doku: [apps/extern.md](../apps/extern.md). Lokal laufen Box,
VM und App zusammen: [development.md](../development.md#box-vm-und-kunden-app-zusammen).
