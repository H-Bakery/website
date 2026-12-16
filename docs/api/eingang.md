# WhatsApp-Eingang (TASK-093)

Warenkorb-Nachrichten der Landing-Page, die der Empfänger auf der Box erkannt hat, liegen vorläufig in
`eingang_entries`, **bevor** ein Mensch sie als Vorbestellung speichert. Ein Eintrag ist keine
Vorbestellung und zählt nirgends (Backzettel, Abholliste, Summen). Fachliche Regeln:
[Vorbestellungen, Kanal WhatsApp](../domains/vorbestellungen.md#whatsapp-eingang-task-093).

Code: Leser `src/services/order-message.core.js` (abhängigkeitsfrei, auch von der Verwaltung benutzt),
DB und Anonymisierung `src/services/eingang.service.ts`, Routen `src/routes/eingang.routes.ts`,
Modell `src/models/InboxEntry.ts`, Migration `20270901000000-eingang.js`. Antworten (TASK-094): Regeln
`src/services/whatsapp-antworten.core.js`, Modelle `InboxMessage`, `InboxOutbox`, `AppSetting`, Migration
`20270910000000-whatsapp-antworten.js`.

| Endpoint                            | Who                                         | Answer                                                                                                                                                                                      |
| ----------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/eingang/whatsapp`        | Empfänger (Bearer-Token, **keine** Sitzung) | 201 / 200 `{ success, data: { id, status } }`; 401, 503 `not_configured`, 400, 413, 422                                                                                                     |
| `GET /api/eingang?status=neu`       | verkauf (inhaber passes)                    | `{ success, data: Eintrag[], count }`; `status` = `neu`, `uebernommen`, `verworfen` (Komma-Liste)                                                                                           |
| `GET /api/eingang/:id`              | verkauf                                     | `{ success, data: Eintrag }`; 404                                                                                                                                                           |
| `POST /api/eingang/:id/verwerfen`   | verkauf                                     | `neu → verworfen`; wiederholbar (200); 409 `already_adopted` nach „übernommen“                                                                                                              |
| `POST /api/eingang/:id/uebernommen` | verkauf                                     | `{ preorderId }` → `uebernommen`; wiederholbar mit derselben Nummer; 409 `already_handled`                                                                                                  |
| `POST /api/preorders` mit `inboxId` | verkauf                                     | der übliche Weg: legt die Vorbestellung an und setzt den Eintrag in **derselben Transaktion** auf `uebernommen`; 404 `inbox_not_found`, 409 `inbox_already_handled`, 400 `invalid_inbox_id` |

## `POST /api/eingang/whatsapp`

Der Pfad liegt **vor** dem Sitzungs-Guard und ist der einzige ohne Sitzung unter `/api/eingang`.

- `Authorization: Bearer <WHATSAPP_EINGANG_TOKEN>` (Umgebung der API, bei jeder Anfrage gelesen).
  Nicht gesetzt, leer oder **kürzer als 32 Zeichen**: **503** `not_configured` - der Eingang bleibt aus
  (bei zu kurzem Token steht einmal eine Warnung ohne den Wert im Journal). Fehlt das Token oder ist
  es falsch: **401** `unauthorized`. Verglichen wird in konstanter Zeit (SHA-256 beider Werte,
  `timingSafeEqual`).
- **Nur lokal erreichbar:** der Empfänger ruft die API direkt auf `127.0.0.1:5000` auf. Beide Caddyfiles
  (`deploy/caddy/Caddyfile`, `Caddyfile.lan-http`) beantworten `/api/eingang/whatsapp` und alles darunter mit
  **404**, damit der Pfad nicht über Caddy (im LAN-HTTP-Betrieb im Klartext) erreichbar ist. Die Änderung
  kommt per `sudo /opt/bakery/bin/install.sh` + `sudo systemctl reload caddy` auf die Box (`deploy.sh`
  installiert die Caddyfile nicht, es warnt nur - siehe [Runbook](../runbook.md)).
- Body (JSON): `{ messageId: string, from: string | null, pushName?: string, text: string, receivedAt: ISO }`.
  `from` ist eine Nummer wie `+4915112345678` oder `null`. Anderes: **400** `invalid_body` (mit `field`).
  `text` über **8 KB** (UTF-8): **413** `payload_too_large`.
- **201** neuer Eintrag. **200** mit dem bestehenden Eintrag, wenn dieselbe `messageId` noch einmal
  kommt - oder dieselbe Bestell-Nr. von derselben Nummer in einer neuen Nachricht (Kunde schickt
  doppelt): nicht zweimal anzeigen. Ohne Absendernummer (`from: null`) gibt es diese Zusammenführung
  nicht.
- Die **Kopfzeile** („Hallo, ich möchte vorbestellen“) darf in **jeder** Zeile stehen (wie beim Filter des
  Empfängers): ein Gruß oder ein Zitat davor verliert die Bestellung nicht. Zeilen davor werden nicht
  gedeutet, stehen in `order.unparsed` und der Eintrag ist als „bitte prüfen“ markiert (`attention`).
- Die **Bestell-Nr.** ist `W-` plus genau vier Zeichen aus `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (Groß-/
  Kleinschreibung egal, gespeichert wird groß), dahinter darf Text stehen.
- **422** `not_an_order`, wenn **keine** Bestell-Nr. zu finden ist (sie benennt den Eintrag; Freitext,
  nur eine Kopfzeile). Dann wird **nichts** gespeichert, auch nicht der Text. Fehlt nur die Kopfzeile,
  wird der Eintrag gespeichert und mit Problem `header` / `attention` markiert; ebenso bei sonst
  unlesbarem Text - ein 422 würde die Bestellung verlieren.
- Ein Datenbankfehler beim Anlegen antwortet **500** `internal_error`; im Journal stehen nur Art und Code des
  Fehlers, nie SQL, Text, Nummer oder Namen.
- Kein Name, keine Nummer, kein Text in Logs; das Audit (`eingang`: `create`, `discard`, `adopt`,
  `anonymize`) enthält nur Bestell-Nr., Anzahl Positionen und Status.

## Eintrag

`{ id, source, reference, phone, pushName, rawText, status, preorderId, receivedAt, createdAt,
handledAt, handledBy, anonymizedAt, attention, order }` mit
`order = { items: [{ name, quantity, note, text, match }], pickupDate, pickupTime, place, name, note,
estimate, unparsed, problems }`. `match.status` ist `matched` (Produkt + Sorte eindeutig),
`variant_open` (Produkt klar, Sorte nicht) oder `unmatched` (`reason`: `unknown` | `ambiguous`).
Zugeordnet wird beim **Lesen** gegen den hq-Katalog und `backzettel.yaml`. `order` ist nach der
Anonymisierung `null`.

## Aufbewahrung

Der nächtliche `anonymize-preorders` (`preorders-maintenance.ts`, Bericht `inboxEntries`) löscht Rohtext,
Nummer, Namen und `parsed` erledigter Einträge 14 Tage nach der Erledigung, offener nach 30 Tagen
(sie gelten danach als `verworfen`). `messageId` und Bestell-Nr. bleiben.

## Bestellungen aus der Kunden-App (TASK-105)

Die Kunden-App (`POST /api/extern/kunde/bestellungen`, siehe `extern.md`) legt Einträge mit
`source = app`, Bestell-Nr. `A-XXXX` und `messageId = app:<karte>:<bestellId>` (idempotent) an.
Telefon und Name gibt die Kundschaft je Bestellung an. Für solche Einträge:

- `app = { rueckfrage }` im Eintrag; WhatsApp-Antworten sind gesperrt (`sendBlock: 'app'`).
- `POST /api/eingang/:id/app-rueckfrage` `{ text }` (≤ 500 Zeichen, leer = zurücknehmen) zeigt die
  Rückfrage in der App; 409 `not_app` bzw. `already_handled`.
- „Übernehmen“ belegt den Kanal „Online-Shop“ vor; die App zeigt danach „bestätigt“ mit dem
  gespeicherten Abholtermin.
- Die Anonymisierung löscht auch `app_rueckfrage` und die Verbindung zur Karte.

## Antworten an die Kundschaft (TASK-094)

Der Vertrag zwischen API und Empfänger auf der Box. **Alle Pfade** liegen unter `/api/eingang/whatsapp/…`
(Caddy antwortet dort von außen mit 404), mit `Authorization: Bearer <WHATSAPP_EINGANG_TOKEN>`, vor dem
Sitzungs-Guard, nur loopback. Fehler wie oben (401, 503 `not_configured`, 400 `invalid_body` mit `field`,
413). Zwei Schalter, beide müssen an sein: API `WHATSAPP_ANTWORTEN=an` (Standard aus) und Empfänger
`SENDEN=1`. Aus = es entstehen keine Aufträge, `GET …/ausgang` liefert `[]`.

| Endpoint                                 | Antwort                                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `POST /api/eingang/whatsapp` (erweitert) | wie oben; neu **optional** `chatJid`, `messageKey`                                                      |
| `POST /api/eingang/whatsapp/nachricht`   | **201** `{ success, data: { entryId } }` · **204** nicht zugeordnet · 400/401/413 · 503 (erst TASK-095) |
| `GET /api/eingang/whatsapp/ausgang`      | `{ success, data: [{ id, art, chatJid, messageKey?, emoji?, text? }] }`, höchstens 10                   |
| `POST /api/eingang/whatsapp/ausgang/:id` | `{ ergebnis: 'gesendet'\|'fehler', waMessageId?, fehler? }` → `{ id, status }`                          |

- **`chatJid` / `messageKey`** (Eingang): `chatJid` ist die rohe `remoteJid` eines **Einzelchats**
  (`…@s.whatsapp.net` oder `…@lid`), `messageKey` `{ id, remoteJid, participant? }`. Beides wird gespeichert und
  anonymisiert, nie von der Verwaltungs-API ausgegeben. Eine Gruppe oder ein unlesbarer Schlüssel macht die
  Bestellung **nicht** ungültig - sie wird gespeichert und bekommt nur keine Antworten. Neuer Eintrag (201, nicht
  beim 200-Duplikat) mit `chatJid` + `messageKey` → Auftrag Reaktion 👀 oder 💤.
- **`/nachricht`**: `{ messageId, chatJid, messageKey, from, pushName?, text, receivedAt, kontext? }`. Zugeordnet
  wird an den **neuesten** Eintrag (`neu` oder `uebernommen`) mit demselben `chatJid`, dessen letzte eingehende
  Nachricht höchstens 7 Tage alt ist: 201 `{ entryId }`, idempotent über `messageId` (dieselbe noch einmal =
  wieder 201, kein zweiter Verlaufseintrag). Sonst (fremder Chat, Gruppe, verworfen, zu alt, die Bestellung
  selbst) **204 ohne Body: nichts gespeichert, nichts geloggt**, nur ein Zähler im Prozess. `kontext` wird
  geprüft (Liste). Gehört die Nachricht zu **keinem** Eintrag und ist ein Sprachmodell eingerichtet, fragt die
  API es: siehe [KI-Vorschläge für Freitext (TASK-095)](#ki-vorschläge-für-freitext-task-095).
- **`/ausgang`**: fällige Aufträge (`wartet`, oder `in_arbeit` mit abgelaufener Lease), höchstens 10, in
  Reihenfolge der ID; sie gelten **2 Minuten** als `in_arbeit` (Lease), danach sind sie wieder fällig (Abruf
  ohne Antwort, höchstens 5 Ausgaben, dann `fehler` `lease_abgelaufen`). Beim Ausgeben prüft die API noch
  einmal (Schalter, Chat in den letzten 7 Tagen, Schlüssel, Text ohne Link) - sonst `fehler` mit Code
  (`chat_inaktiv`, `chat_fehlt`, `schluessel_fehlt`, `text_unzulaessig`). Die Antwort **behält die
  Standard-Hülle** `{ success, data: [...] }`; `id` ist eine **Zahl**:

  ```json
  {
    "success": true,
    "data": [
      {
        "id": 17,
        "art": "reaktion",
        "chatJid": "4915100000001@s.whatsapp.net",
        "messageKey": {
          "id": "3EB0EXAMPLE1",
          "remoteJid": "4915100000001@s.whatsapp.net"
        },
        "emoji": "👀"
      },
      {
        "id": 18,
        "art": "text",
        "chatJid": "4915100000001@s.whatsapp.net",
        "text": "Guten Tag, vielen Dank für Ihre Bestellung! …"
      }
    ]
  }
  ```

  Schalter aus: `{ "success": true, "data": [] }`. Zurück an `POST /ausgang/:id` geht dieselbe Zahl.

- **`/ausgang/:id`**: wiederholbar, Antwort `{ success, data: { id, status } }`. `gesendet` (auch nach
  `fehler`) setzt den Auftrag auf `gesendet`. `fehler` (nur ein Code `[A-Za-z0-9_.:-]{1,64}`, nie ein Text) ist
  **endgültig**: der Auftrag wird `fehler` und nie wieder ausgegeben (das gilt für `link`, `emoji_unzulaessig`,
  `text_zu_lang`, `kein_einzelchat`, `ungueltig`, `chat_unbekannt`, `chat_inaktiv`, `unsicher`,
  `zeitueberschreitung`, `send_fehler` und jeden unbekannten Code; bei `unsicher`/`zeitueberschreitung` ging die
  Nachricht vielleicht hinaus, deshalb nie ein zweites Mal). Ein neuer Versuch ist ein **neuer Auftrag**.
  Ausnahme `limit_*` (Sendebremse des Empfängers): der Auftrag wird **zurückgestellt**, ohne dass der Versuch
  zählt - `limit_stunde` in 15 Minuten, `limit_tag` / `limit_chat_tag` / `limit_reaktion_tag` am nächsten Tag
  06:00 (Berlin) - und gibt 48 Stunden nach dem Einreihen mit `fehler` auf. Ein Auftrag, der nicht `in_arbeit` ist,
  ändert sich durch ein späteres `fehler` nicht. 404 `not_found`, 400 `invalid_body`.
- **Reaktionen**: nur 👀 💤 ✅. Eine neue ersetzt die alte: jede ältere Reaktion desselben Eintrags, die noch
  `wartet` oder `in_arbeit` ist (auch eine mit Sendebremse zurückgegebene), wird `ersetzt` und geht nie hinaus -
  eine Reaktion geht nie rückwärts (kein 👀 nach ✅). 💤 → 👀: jede Minute (Prozess, `sweepOpening`); ✅: beim Übernehmen (`POST /api/preorders` mit
  `inboxId`, `POST /:id/uebernommen`), auch für spätere KI-Einträge.
- **Schutzregeln** (API, aus der Datenbank gezählt; der Empfänger prüft sie unabhängig noch einmal): nur Chats
  mit einem Eintrag, dessen letzte Nachricht höchstens 7 Tage her ist; je Chat 5 Texte/24 h, 20 Texte/h und 60/24 h
  insgesamt (429 `rate_limited`); 100 Reaktionen/24 h (darüber kein Auftrag, nur eine Warnung ohne Daten im
  Journal); Text 1–1000 Zeichen (gezählt in Codepoints, `[...text].length`), keine Steuerzeichen, **keine Links** (400 `link_not_allowed`: `http(s)://`,
  `www.`, `wa.me` oder ein Buchstabe/eine Ziffer/`-` direkt vor einem Punkt und danach mindestens zwei
  Buchstaben - „Danke.Es“ wird bewusst mit abgelehnt; „z.B. morgen“, „2.50 €“, „Nr. W-AB23“ gehen durch).
- **Fehlercode `chat_unbekannt`** meldet der Empfänger, wenn der Chat schrieb, bevor er das Senden kannte; die
  Verwaltung zeigt „Nicht gesendet: Chat dem Empfänger noch unbekannt“.

Hinter der Anmeldung (verkauf, inhaber passes):

| Endpoint                         | Wer         | Antwort                                                                                                                                                                                                                                                                                                                         |
| -------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/eingang/:id/senden`   | verkauf     | `{ kind: 'bestaetigung'\|'rueckfrage', text }` → Eintrag mit `verlauf`; 201 neu, 200 derselbe Auftrag noch einmal; 400 `invalid_text` / `link_not_allowed`, 413 `text_too_long`, 409 `senden_aus` / `senden_kein_chat` / `senden_chat_inaktiv` / `senden_verworfen` / `senden_anonymisiert` / `not_adopted`, 429 `rate_limited` |
| `POST /api/eingang/:id/gesehen`  | verkauf     | löscht „Antwort da“; wiederholbar                                                                                                                                                                                                                                                                                               |
| `GET /api/eingang/antworten`     | verkauf     | ungesehene Antworten zu **nicht** offenen Einträgen                                                                                                                                                                                                                                                                             |
| `GET /api/eingang/einstellungen` | verkauf     | `{ antwortenAktiv, oeffnungszeiten \| null, standard }`                                                                                                                                                                                                                                                                         |
| `PUT /api/eingang/einstellungen` | **inhaber** | `{ oeffnungszeiten: { "1".."7": null \| { opens, closes } } \| null }` (`null` löscht → immer 👀); 400 `invalid_opening_hours`                                                                                                                                                                                                  |

Der Eintrag trägt jetzt `whatsapp: { enabled, hasChat, canSend, reason, reaction, questionOpen, replyUnseen,
lastIncomingAt, pending, failed }` (nie JID, Schlüssel oder Nummer des Chats) und im Einzelabruf
`verlauf: [{ key, richtung: 'ein'|'aus', art: 'bestellung'|'nachricht'|'reaktion'|'text', kind, emoji, text,
status, fehler, at }]`. `reason`: `aus`, `kein_chat`, `chat_inaktiv`, `anonymisiert`, `verworfen`.
„Rückfrage offen“ gilt ab dem Senden, bis die Kundschaft antwortet oder der Eintrag erledigt ist.
`text` im Verlauf ist nach der Anonymisierung leer.

**Öffnungszeiten.** Gespeichert in `app_settings` (`whatsapp_oeffnungszeiten`, nur der Inhaber schreibt). Geöffnet =
das Zeitfenster des Wochentags in Europa/Berlin **und** kein Ruhetag/Feiertag/geschlossener Tag
(`vacation.core.js` `dayInfo` mit `closed_weekdays` aus der Finanz-Config und dem Kalender). `standard` ist die
Ladenzeiten-Tabelle der App (`opening-hours.core.js`) als Vorschlag. Ohne Einstellung: immer offen (👀).

**Audit** (`eingang`): `message` (Anzahl), `reply` (Art, Auftrags-Nr.), `seen`; `eingang_settings` `update`. Nie Text, Nummer,
JID oder Name. Die Anonymisierung löscht zusätzlich `chat_jid`, `message_key`, die Folgenachrichten-Texte und die
Ausgangstexte; noch wartende Aufträge werden `fehler` (`anonymisiert`).

## KI-Vorschläge für Freitext (TASK-095)

Die meisten Kunden schreiben frei („2 Brezeln für Samstag um 9:30“). Ein **lokales** Sprachmodell
(OpenAI-kompatibler Server, Kundentexte gehen nie an einen Cloud-Anbieter) schlägt dafür einen Eintrag vor;
**eine Verkäuferin bearbeitet jeden** - die KI füllt die Maske nur vor. Standard: aus.

**Schalter.** `LLM_BASE_URL` (und `LLM_MODEL`) in `/etc/bakery/bakery.env`; leer = aus, dann antwortet
`/nachricht` wie in TASK-094 mit 204. Weitere Umgebung, alles bei jedem Aufruf neu gelesen:
`LLM_API_KEY_FILE` (Pfad einer Datei mit dem Schlüssel; nie der Schlüssel selbst), `LLM_TIMEOUT_MS`
(Standard 60000), `LLM_REASONING_EFFORT` (`none` Standard, `minimal|low|medium|high`, `omit` sendet das Feld
nicht), `LLM_MAX_PROMPT_TOKENS` (nur **senken**, 500 bis 6000), `SHOP_NAME` (Name der Bäckerei im Prompt).

**Ablauf von `POST /api/eingang/whatsapp/nachricht`** (Reihenfolge):

1. Gruppe/Status/Unbekanntes → 204. Bestellung selbst oder Folgenachricht eines **offenen** Eintrags desselben
   Chats → Anhängen wie in TASK-094 (201), **ohne** Modellaufruf.
2. Sonst, mit Modell: dieselbe `messageId` schon als KI-Eintrag → 201 `{ entryId }` (idempotent, kein zweiter
   Aufruf). Sonst fragt die API das Modell (Nachricht + `kontext`, höchstens 2 Aufrufe gleichzeitig).
3. Ergebnis: **Bestellung** → neuer Eintrag `source = whatsapp-ki`, 201 `{ entryId }`. **Keine Bestellung** →
   204, **nichts gespeichert, kein Text im Log**, nur ein Zähler. **Modell nicht erreichbar, Fehlerstatus oder
   Zeitüberschreitung, HTTP 5xx oder 429, Schlüsseldatei unlesbar, Warteschlange voll** → **503** `llm_unavailable` (der
   Empfänger wiederholt bis 6 h; ein Modellfehler wird je `messageId` nur einmal gezählt, solange die API läuft).
   **HTTP 4xx oder Antwort ohne Text** → wie „kein gültiges JSON“ (204, `modellfehler`, keine Wiederholung). **Kein gültiges JSON oder falsche Form** → gezählt
   (`modellfehler`), 204, nie ein 500 und keine Wiederholung. **Anfrage zu lang** → gezählt (`zu_lang`), 204.

**Die Anfrage** (`src/services/llm/`, `order-freitext.core.js`): `POST {LLM_BASE_URL}/chat/completions` mit
System-Prompt (Regeln + Katalog `id | Name | Kategorie | auch genannt`, aus hq zur Laufzeit), Nutzer-Nachricht
(Empfangszeit mit Wochentag, **von der API berechneter Kalender der nächsten 14 Tage**, Verlauf, aktuelle
Nachricht in `<<<` … `>>>`), `temperature: 0`, `reasoning_effort`, `response_format: json_schema` (strikt;
`produkt_id` ist eine **Aufzählung der echten Katalog-IDs** plus `unbekannt`). Gesendet wird **keine** Sitzungs-
oder Gesprächs-ID, und es wird nie Text, Nummer oder Name geloggt: das Journal bekommt nur
`KI: ergebnis=… dauer_ms=… code=…`. Die Anfrage bleibt unter **6000 Token** (geschätzt als Zeichen / 3): zuerst
fällt der Verlauf weg (älteste zuerst), dann der Katalog bis auf die in Text/Verlauf erwähnten Produkte, passt
es dann nicht, wird abgelehnt (`zu_lang`).

**„auch genannt“.** Das Feld `auch_genannt` im Frontmatter einer hq-Produktdatei (Liste oder ein Text mit
Kommas, z. B. `auch_genannt: [Wecke, Semmeln]`) landet in der gleichnamigen Katalogspalte. Es ist **optional**,
wird nur gelesen (die API schreibt es nie) und vom Inhaber in hq gepflegt. Spitznamen und Dialektwörter gehören
dorthin, nicht in den Prompt.

**Der Code zweifelt am Modell** - jeder Zweifel wird ein `problem` (Code in `order.problems`) oder ein Hinweis
(`order.hints`, die Stichworte `unsicher` des Modells), nie eine stille Annahme:

| Regel                                                                                            | Folge                                                           |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| Das Jahr des Modells wird verworfen; es gilt der nächste passende Monat/Tag ab dem Empfangsdatum | Datum korrigiert                                                |
| Datum ≥ 7 Tage voraus oder „in zwei Wochen“, „nächste/kommende/übernächste Woche“ im Text        | `date_check` („Datum prüfen“)                                   |
| Datum 1 bis 31 Tage **vor** dem Empfang                                                          | `date_past`, kein Datum                                         |
| Ruhetag/Feiertag/geschlossen laut Bäckereikalender                                               | `rest_day` (Datum bleibt)                                       |
| Uhrzeit nur, wenn sie wörtlich in Text oder Verlauf steht („9:30“, „9.30“, „8 Uhr“, „um 8“)      | sonst `null` + `time_unconfirmed`; ohne Uhrzeit `pickup_time`   |
| Produkt-ID außerhalb des Katalogs                                                                | Position unzugeordnet + `unknown_product`                       |
| Menge außerhalb 1-99                                                                             | begrenzt + `quantity`; mehr als 30 Positionen: `too_many_items` |
| Änderung/Storno                                                                                  | nur `change_or_cancel` (nichts wird geändert)                   |

**Der Eintrag** hat dieselbe `order`-Form wie beim Warenkorb (`items[]` mit `match`, `problems`, `unparsed`, dazu
`hints`); `items[].productId` ist die vom Modell gewählte ID und gilt vor dem Namen. Bestell-Nr. `KI-XXXX`
(aus der `messageId`). `attention` ist immer `true`, die DTO trägt `ki: true`, `kontext` (die Nachrichten, die
das Modell sah) und `handledReason`. **Keine automatische Reaktion** (ein Irrtum wäre eine falsche Quittung):
erst nach „Übernehmen“ + Speichern kommt ✅, und der Bestätigungsdialog aus TASK-094 gilt wie beim Warenkorb.
Rohtext, `kontext` und Vorschlag werden mit dem Eintrag anonymisiert (14/30 Tage); `handledReason` bleibt.

**Verwaltung / Auswertung.**

- `POST /api/eingang/:id/verwerfen` nimmt optional `{ "grund": "kein_bestellwunsch" }` („Kein Bestellwunsch“
  am KI-Vorschlag; zählt als Fehlalarm). Andere Werte: 400 `invalid_reason`.
- `GET /api/eingang/ki-statistik` (nur `inhaber`): `{ aktiv, tage: 30, seit, vorgeschlagen, uebernommen,
verworfen, keinBestellwunsch, offen, modellfehler, zuLang, keineBestellung }`. Vorschläge, übernommen und
  verworfen rechnet die API aus den Einträgen (`source = whatsapp-ki`), die Zähler `modellfehler`, `zu_lang` und
  `keine_bestellung` stehen je Tag in `eingang_ki_counters` - **nie Inhalte**. Die Verwaltung zeigt sie dem
  Inhaber oben im WhatsApp-Eingang. Trefferquote ≈ übernommen / (übernommen + verworfen).

**Tests.** Mock-Sprachmodell `tools/e2e/mock-llm.js` (API-Tests und Playwright, synthetische Daten); manuelle
Prüfung gegen ein echtes Modell: `tools/llm-probe/` (nicht in CI).
