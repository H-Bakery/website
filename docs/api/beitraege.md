# Beiträge (TASK-101)

Entwürfe für Social-Media-Kanäle (Morgengruß, Verkaufsstart, Angebot, Ausverkauf, Story, Sonstiges).
Den Text schreibt der Marketing-Agent (lokale KI, TASK-100) oder eine Person; **freigeben darf nur ein
Mensch** mit einer der eingestellten Rollen. Danach veröffentlicht ein Job über Kanal-Adapter - in dieser
Aufgabe nur der Adapter „Test“ (eine JSON-Zeile je Beitrag und Kanal in `BEITRAEGE_TEST_LOG`); die echten
Kanäle (Instagram, Facebook, WhatsApp-Kanal) folgen mit TASK-102. Bis dahin teilt man WhatsApp-Status von
Hand (siehe unten).

Code: Regeln `src/services/beitraege.core.js` (abhängigkeitsfrei), Dienst und Job
`src/services/beitraege.service.ts`, Adapter `beitraege-adapter.ts`, Routen `src/routes/beitraege.routes.ts`,
Modelle `Beitrag`, `BeitragMedium`, `BeitragAnlass`, Migration `20271001000000-beitraege.js`. Die
Einstellungen stehen in `app_settings` (`beitraege_einstellungen`).

## Status

`entwurf → freigegeben → geplant → veroeffentlicht | fehler | verworfen`. `geplant` setzt nur der Job
(bedingtes UPDATE, „wird gerade veröffentlicht“; nach 10 Minuten ohne Ergebnis geht der Beitrag zurück
auf `freigegeben`). Zurückziehen: `freigegeben → entwurf`. `fehler → erneut → freigegeben`. Verwerfen aus
`entwurf`, `freigegeben`, `fehler`. Den Inhalt (Text, Kanäle, Medien) eines freigegebenen oder
fehlgeschlagenen Beitrags zu ändern setzt ihn auf `entwurf` zurück (neu freigeben); nur die Zeit zu
ändern nicht. Ergebnis je Kanal: `ergebnisse[kanal] = { ok, link?, fehler?, manuell? }` (nie ein
Fehlertext des Adapters).

Zeit: hat der Entwurf keine, gilt die feste Zeit der Art aus den Einstellungen (Berlin, heute); ohne feste
Zeit ist er nach der Freigabe sofort fällig.

## Rollen

| Aktion                                                | Wer                                                                    |
| ----------------------------------------------------- | ---------------------------------------------------------------------- |
| ansehen, Foto/Video hochladen                         | verkauf, backstube (Leitung), inhaber                                  |
| Ausverkauf melden                                     | verkauf, inhaber                                                       |
| freigeben, ändern, verwerfen, zurückziehen, „geteilt“ | inhaber und die Rollen `freigabeRollen` (Standard backstube + verkauf) |
| Einstellungen ändern                                  | nur inhaber                                                            |
| Entwürfe anlegen, Kontext/Anlässe lesen               | nur der Agent (Token)                                                  |

Der Agent hat **keinen** Pfad zum Freigeben, Ändern oder Verwerfen (Test). Stellt der Inhaber für eine Art
„Freigabe nötig“ aus, gilt ein Entwurf dieser Art sofort als freigegeben (`freigabeAutomatisch`, kein
Mensch eingetragen) - Standard: überall nötig. Jede Aktion steht im Audit (Art, Status, Kanäle - nie Texte).

## Agent-Schnittstelle `/api/beitraege/agent/*`

Vor dem Sitzungs-Guard, `Authorization: Bearer <MARKETING_AGENT_TOKEN>` (Muster wie
`WHATSAPP_EINGANG_TOKEN`, Vergleich in konstanter Zeit, mindestens 32 Zeichen; sonst 503 `not_configured`,
falsches Token 401). Caddy antwortet auf den Pfad von außen mit 404; der Agent läuft auf der Box.

| Endpoint          | Antwort                                                                                                                                      |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /kontext`    | `{ datum, wochentag, oeffnungszeiten, sortiment[], backzettel, aktionen[], offeneAnlaesse, kanaele[], arten[] }`                             |
| `GET /anlaesse`   | offene Anlässe: neue Uploads (Medium, Art, Notiz) und Ausverkauf-Meldungen (Produkte, ab, Rabatt)                                            |
| `GET /entwuerfe`  | eigene Entwürfe der letzten 14 Tage (Status, Texte)                                                                                          |
| `POST /entwuerfe` | `{ art, texte: {kanal: text}, kanaele?, medien?: [id], geplantFuer?, anlassId?, titel? }` → 201; 422 bei Unsinn, 429 ab 50 offenen Entwürfen |
| `GET /medien/:id` | die Mediendatei                                                                                                                              |

Der Tageskontext enthält **nur** Sortiment (Name, Kategorie, auch genannt), die Produktnamen des
Backzettels des Tages (`no-data`, wenn es keinen gibt), Öffnungszeiten (Einstellung des Inhabers, sonst
Ladenzeiten, mit Ruhetagen und Feiertagen), laufende Aktionen und die Zahl offener Anlässe - keine
Kunden-, Personal- oder Geldzahlen (Test prüft die Schlüssel). Ein Entwurf mit `anlassId` erledigt den
Anlass.

## Verwaltung `/api/beitraege`

| Endpoint                                                      | Wer                                           | Antwort                                                                                            |
| ------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `GET /?ansicht=heute\|geplant\|erledigt`                      | verkauf, backstube                            | Beiträge (heute: Entwürfe, Fehler und heute Fällige)                                               |
| `GET /:id`                                                    | verkauf, backstube                            | ein Beitrag mit Medien (`url`)                                                                     |
| `PATCH /:id`                                                  | Freigabe-Rollen                               | `{ texte?, kanaele?, medien?, titel?, geplantFuer? }`                                              |
| `POST /:id/freigeben` `/zurueckziehen` `/verwerfen` `/erneut` | Freigabe-Rollen                               | neuer Stand; 409 `invalid_transition`, 422 `incomplete`                                            |
| `POST /:id/geteilt`                                           | Freigabe-Rollen                               | `{ kanal }` - „von Hand geteilt“; Ergebnis `manuell`; sind alle Kanäle erledigt: `veroeffentlicht` |
| `GET /einstellungen`, `PUT /einstellungen`                    | lesen: verkauf, backstube; schreiben: inhaber | Kanäle an/aus, Zeiten je Art, Freigabe-Rollen, Freigabe nötig je Art, Aktionen; `darfFreigeben`    |
| `POST /medien?art=&notiz=`                                    | verkauf, backstube                            | Rohdaten (`Content-Type` image/jpeg, png, webp, video/mp4, quicktime) → `{ medium, anlassId }`     |
| `GET /medien/:id`                                             | verkauf, backstube                            | die Datei (`nosniff`)                                                                              |
| `POST /ausverkauf`                                            | verkauf                                       | `{ produkte: [{ productId, menge: wenig\|ausverkauft }], ab?, rabattProzent?, notiz? }` → Anlass   |
| `GET /anlaesse`                                               | verkauf, backstube                            | offene Anlässe                                                                                     |

## Medien

Dateien unter `MEDIEN_DIR` (Standard `./data/medien`, auf der Box `/var/lib/bakery/medien`) mit eigenem Namen
(UUID), nie dem des Clients; ob `backup.sh` das Verzeichnis mitnimmt, ist offen (Frage im PR). Der Typ wird an den ersten Bytes erkannt
(nicht am Header). Bilder: bis 15 MB, JPEG/PNG/WebP, werden mit `sharp` auf 1600 px Kantenlänge verkleinert
und als JPEG gespeichert (Drehung nach EXIF angewendet). Videos: MP4/MOV bis 100 MB und 60 Sekunden (Dauer
aus der `mvhd`-Box; unlesbar = 422). Caddy lässt für `POST /api/beitraege/medien` 101 MB zu (sonst 5 MB).

## Von Hand geteilt (WhatsApp-Status)

Der Status lässt sich nicht automatisch setzen. In der Verwaltung hat jeder freigegebene Beitrag den Knopf
„Für WhatsApp-Status teilen“: Web Share API mit Datei und Text (der Text wird zusätzlich in die
Zwischenablage kopiert), ohne Share-API Download + „Text kopieren“. Danach „Als geteilt markieren“ →
`POST /:id/geteilt`.
