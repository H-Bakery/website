# Assistent in der Verwaltung (TASK-096)

Ein Chat in der Verwaltung, der über das lokale Sprachmodell Fragen zu Kasse, Vorbestellungen,
WhatsApp-Eingang, Backzettel, Dienstplan und Kennzahlen beantwortet und auf Seiten **zeigt**. Das Modell
ist derselbe Dienst wie bei den KI-Vorschlägen im WhatsApp-Eingang (TASK-095, `LLM_*`, Einrichtung im
[Runbook](../runbook.md)). Recherche und Abwägungen: [../research/assistent-verwaltung.md](../research/assistent-verwaltung.md).

Alle Pfade unter `/api/assistent` brauchen eine Sitzung mit Rolle **`inhaber`** und eine **persönliche**
Anmeldung (Inhaber an einer PIN-Station: 403, wie bei den Kassenberichten). Fehler haben `error` und eine
deutsche `message`. Ohne `LLM_BASE_URL`/`LLM_MODEL` ist der Assistent aus: `status` meldet
`aktiv: false`, `chat` antwortet 404 `assistent_aus`, die Verwaltung zeigt keinen Knopf.

| Methode und Pfad       | Antwort                                                                                                                                                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /status`          | `{ aktiv, erreichbar, beschaeftigt, zaehler }`. `erreichbar` (30 s zwischengespeichert, `GET <LLM_BASE_URL>/models`) ist `null`, wenn nicht eingerichtet. Keine Adressen, keine Schlüssel.                                    |
| `POST /chat`           | Eingabe `{ messages: [{ role: 'user' \| 'assistant', content }] }` (höchstens 24 Nachrichten, 4000 Zeichen je Nachricht, 16000 insgesamt). Antwort: Server-Sent Events, siehe unten.                                          |
| `POST /sprung`         | 204. Zählt, dass ein Sprungknopf gedrückt wurde (nur der Zähler `gesprungen`, kein Inhalt).                                                                                                                                   |
| `GET /zeitraum`        | Löst eine Zeitangabe auf: `?zeitraum=<Alias>` \| `?datum=JJJJ-MM-TT` \| `?tag_monat=TT.MM.` → `{ art, von, bis, tage, wochentag, beschreibung }`.                                                                             |
| `GET /tagesuebersicht` | Ein Tag aus allen Quellen (Standard heute): `kasse`, `vorbestellungen`, `whatsappEingang`, `backzettel`, `dienstplan`, `werIstDa` (nur heute). Jeder Block trägt seinen eigenen `status`.                                     |
| `GET /vergleich`       | `?metrik=umsatz\|bons\|bon_durchschnitt` und `a_zeitraum`/`a_datum`/`a_tag_monat`, dazu entweder `b_…` oder `b_verschiebung=eine_woche_frueher\|vorperiode\|ein_jahr_frueher`. Differenz und Prozent rechnet der Code (Cent). |

Die drei deterministischen Endpunkte laufen **ohne Modell**; dieselbe Logik benutzen die Werkzeuge des
Assistenten. Zeitaliasse: `heute`, `gestern`, `vorgestern`, `morgen`, `uebermorgen`, `diese_woche`, `letzte_woche`,
`naechste_woche`, `dieser_monat`, `letzter_monat`, `naechster_monat`, `letzte_7_tage`, `letzte_30_tage`. Die Jahreszahl
legt die API fest: `tag_monat` wählt bei Auskünften über Vergangenes (Kasse, Backzettel, Rest, Abgleich, Vergleich, Tagesübersicht) das jüngste Datum bis heute (am 15.12. ist „10.01.“ der 10.01. dieses Jahres, am 05.01. ist „28.12.“ der des Vorjahres), bei Vorausschauendem (Vorbestellungen, Dienstplan) das nächste Datum ab heute, höchstens 60 Tage voraus; Vergleiche mit `vorperiode` / `ein_jahr_frueher` verschieben Monate um ganze Kalendermonate (sonst 7 / 364 Tage); ein explizites Datum, das mehr als 200 Tage von
heute entfernt ist, wird abgelehnt (das Modell rät Jahre falsch). Quelle der Regeln:
`src/services/assistent-zeitraum.core.js`.

## Chat als SSE

Vor dem Strom antworten gewöhnliche JSON-Fehler: 400 `invalid_body`, 404 `assistent_aus`, 409
`assistent_busy` („Der Assistent beantwortet gerade eine andere Frage“: **höchstens ein Lauf zugleich**, der
Rechner mit dem Modell wird geteilt), 429 `rate_limited` (20 Fragen je Stunde und Nutzer). Danach
`200 text/event-stream` (`Cache-Control: no-store`, `X-Accel-Buffering: no`, alle 10 s ein `: ping`):

| Ereignis      | Daten                                                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `status`      | `{ text }` - „Sehe im Backzettel nach …“, während ein Werkzeug läuft                                                                             |
| `text`        | `{ delta }` - Antworttext, in Stücken                                                                                                            |
| `quellen`     | `{ items: string[] }` - woher die Zahlen stammen („Kasse Mittwoch, 11.03.2026“)                                                                  |
| `vorschlaege` | `{ items: [{ id, label, url, anker }] }` - höchstens 3 Sprungziele, **nur aus der festen Zieltabelle**                                           |
| `hinweis`     | `{ text }` - „Hinweis: Eine Zahl in dieser Antwort ist nicht aus den App-Daten belegt.“ (Zahlen-Wächter, siehe unten); die Antwort bleibt stehen |
| `fehler`      | `{ code, message }` - `llm_unavailable`, `timeout`, `limit`, `bad_response`, `internal` (deutsche Meldung)                                       |
| `ende`        | `{}` - immer das letzte Ereignis                                                                                                                 |

Bricht der Browser die Verbindung ab, bricht die API den Modellaufruf ab. Endet der Strom ohne `ende`/`fehler`, zeigt die
Verwaltung „Die Antwort wurde unterbrochen.“ und schickt diese Teilantwort nie wieder als Verlauf an das Modell. Ein
Modellstrom ohne Abschluss (weder `finish_reason` noch `[DONE]`) gilt als `bad_response`.

**Nur der Text der letzten Runde.** Der Text einer Runde, die Werkzeuge aufruft, wird auf dem Server verworfen
(geratene Zahlen vor dem Aufruf); ausgegeben wird nur die Antwort ohne Werkzeugaufruf.

**Zahlen-Wächter** (`assistent-zahlen.core.js`, ohne Modell): jede Zahl der fertigen Antwort muss in den
Werkzeugergebnissen, in den Fragen des Nutzers oder im heutigen Datum stehen (deutsche und englische Schreibweise,
Euro/Prozent, auf die Stellen der Antwort gerundet). Sonst kommt das Ereignis `hinweis`; die Antwort wird nicht
blockiert. Ausgenommen: ganze Zahlen 0 bis 10 (Zählwörter, Aufzählungen) und Uhrzeiten (UTC/Ortszeit). Daten werden
getrennt geprüft (Ergebnisse, Tage dazwischen, heute, Frage). Im Journal steht nur `unbelegt=<Anzahl>`.

## Werkzeuge (nur lesen, feste Tabelle)

Das Modell wählt Werkzeugname und Argumente, mehr nicht. Jedes Werkzeug ist ein `GET` auf einen
vorhandenen Endpunkt, im Loopback mit **dem Token des Nutzers** - es gilt dieselbe Rollenprüfung wie im
Browser. Pfade bestehen aus einer Allowlist verankerter Ausdrücke (`ALLOWED_PATHS` in
`src/services/assistent-tools.ts`, mit Test); alles andere (Schreib-Endpunkte, Pfade mit Freitext) wird nie
abgefragt.

| Werkzeug                      | Liest                                    | Hinweis                                                                                                                        |
| ----------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `tagesuebersicht`             | mehrere Quellen eines Tages              | wie `GET /tagesuebersicht`                                                                                                     |
| `kasse`                       | `/api/reports/daily?from&to`             | Umsatz, Bons, Durchschnittsbon, Zahlarten, Top-Artikel; bis 62 Tage                                                            |
| `vergleich`                   | `/api/reports/daily`                     | zwei Zeiträume; Differenz/Prozent aus dem Code, fehlt ein Tag → kein Vergleich                                                 |
| `vorbestellungen`             | `/api/preorders/sums?date`               | Summen je Produkt, **keine** Kundennamen oder Nummern; bis 7 Tage                                                              |
| `whatsapp_eingang`            | `/api/eingang?status=neu`                | Anzahl und Eckdaten, **kein** Nachrichtentext, keine Nummern                                                                   |
| `backzettel`, `backliste`     | `/api/backzettel/:date[/bake-list]`      | Posten und Mengen; ohne Stammdaten `no-config`                                                                                 |
| `wer_ist_da`                  | `/api/dienstplan/zeiterfassung/anwesend` | Namen und Zeiten der Eingestempelten                                                                                           |
| `dienstplan`                  | `/api/dienstplan?from&to`                | Namen, Schichten, Abwesenheiten (nur „Urlaub“ oder „abwesend“, nie ein anderer Grund); Lohnfelder werden entfernt; bis 14 Tage |
| `kennzahlen_woche`            | `/api/kennzahlen/woche?week`             | Kacheln mit Vorwoche                                                                                                           |
| `rest_auswertung`, `abgleich` | `/api/rest/summary`, `/api/abgleich`     | Zähler, Summen, die ersten 12 Posten; bis 31 Tage                                                                              |
| `produkte_suchen`             | `/api/products`                          | filtert lokal, höchstens 8 Treffer                                                                                             |
| `seite_suchen`                | keine API                                | Suche über die Zieltabelle                                                                                                     |

**Nie an das Modell** (Entscheidung des Inhabers 2026-12-15): Löhne, Gehälter, Steuern, Bankdaten und
Buchungen, IBANs, Passwörter, Telefonnummern, Anschriften, Notizen. Dafür gibt es kein Werkzeug und keinen
erlaubten Pfad (`/api/finance`, `/api/lohn`, `/api/users`, `/api/invoices`, `/api/receipts`, `/api/auth` sind
nicht in der Allowlist); zusätzlich entfernt `redact()` jeden Schlüssel, dessen Name nach Lohn, Bank, Steuer,
Telefon, Adresse, Passwort, Token oder Notiz klingt, kürzt Texte auf 200 Zeichen und entfernt Steuerzeichen
(Freitext aus Daten ist keine Anweisung). Werkzeugergebnisse sind auf 5000 Zeichen begrenzt.
Das Ergebnis eines Werkzeugs nennt Geld immer auch als fertigen Text (`umsatzText: "1.342,50 €"`); das Modell
rechnet nicht.

## Sprungziele

`assistent-ziele.core.js` ist die einzige Quelle: Ziel-ID, Pfad, erlaubte Parameter (Datum, Monat) und Anker.
Das Modell nennt nur ID und Parameter; die API baut die URL (`/admin/reports/2026-03-11?assist=kasse-kennzahlen`),
ein erfundener Pfad oder Anker wird verworfen. Die Verwaltung prüft jeden Vorschlag **noch einmal** (Pfad in der
Tabelle, Rolle darf die Seite öffnen, Anker bekannt) und zeigt ihn als Knopf „Zur Seite: …“. **Springen tut die
App nur auf Knopfdruck.** Auf der Zielseite liest `AssistHighlight` `?assist=<anker>`, scrollt zu
`[data-assist-anker="<anker>"]`, hebt die Stelle 3 s hervor (Bildschirmleser bekommt einen Hinweis) und entfernt
den Parameter wieder aus der Adresse. Drift-Test in der Verwaltung (`src/lib/assistentZiele.spec.ts`): jeder
Pfad ist eine vorhandene Seite, für den Inhaber (auch im Pilot) erlaubt, jeder Anker steht im Code.

## Grenzen und Datenschutz

- Höchstens ein Lauf zugleich; 5 Runden, 4 Werkzeuge je Runde, 90 s, 3000 Ausgabe-Token, Prompt unter
  ≈ 18000 Zeichen (≈ 6000 Token, unter der Grenze, ab der der Modell-Server Gespräche auf die Platte schreibt).
- Journal: je Lauf **eine** Zeile - Nutzer-ID, Dauer, Runden, Werkzeugnamen, Token-Zahlen, Ausgang. Nie Frage,
  Antwort, Argumente oder Ergebnisse. Die Zähler (`fragen`, `ok`, `fehler`, `abgebrochen`, `gesprungen`) sind
  Prozesszähler im Speicher.
- Die API speichert keine Gespräche. Der Verlauf liegt im Browser (`sessionStorage`, endet mit dem Tab) und
  wird beim Abmelden gelöscht; er kommt bei jeder Frage mit.
- Die Anrede im Assistenten ist „du“ (wie in den Inhaber-Seiten Dienstplan und Lohn); sie steht im Systemprompt
  (`buildSystemPrompt`).
- Prüfen gegen das echte Modell (nicht in CI): `node tools/assistent-probe/probe.js --base-url http://llm-host:8080/v1
--model <name> --key-file <datei>`, siehe `tools/assistent-probe/README.md`.
