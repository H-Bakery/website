# WhatsApp-Eingang (TASK-093)

Warenkorb-Nachrichten der Landing-Page, die der Empfänger auf der Box erkannt hat, liegen vorläufig in
`eingang_entries`, **bevor** ein Mensch sie als Vorbestellung speichert. Ein Eintrag ist keine
Vorbestellung und zählt nirgends (Backzettel, Abholliste, Summen). Fachliche Regeln:
[Vorbestellungen, Kanal WhatsApp](../domains/vorbestellungen.md#whatsapp-eingang-task-093).

Code: Leser `src/services/order-message.core.js` (abhängigkeitsfrei, auch von der Verwaltung benutzt),
DB und Anonymisierung `src/services/eingang.service.ts`, Routen `src/routes/eingang.routes.ts`,
Modell `src/models/InboxEntry.ts`, Migration `20270901000000-eingang.js`.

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
