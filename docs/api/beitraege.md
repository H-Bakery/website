# Beiträge (TASK-101)

Entwürfe für Social-Media-Kanäle (Morgengruß, Verkaufsstart, Angebot, Ausverkauf, Story, Sonstiges).
Den Text schreibt der Marketing-Agent (lokale KI, TASK-100) oder eine Person; **freigeben darf nur ein
Mensch** mit einer der eingestellten Rollen. Danach veröffentlicht ein Job über Kanal-Adapter - in dieser
Aufgabe nur der Adapter „Test“ (eine JSON-Zeile je Beitrag und Kanal in `BEITRAEGE_TEST_LOG`); Instagram und
Facebook veröffentlichen echt, siehe [beitraege-kanaele.md](./beitraege-kanaele.md) (TASK-102). WhatsApp-Status teilt man von
Hand (siehe unten).

Code: Regeln `src/services/beitraege.core.js` (abhängigkeitsfrei), Dienst und Job
`src/services/beitraege.service.ts`, Adapter `beitraege-adapter.ts`, Routen `src/routes/beitraege.routes.ts`,
Modelle `Beitrag`, `BeitragMedium`, `BeitragAnlass`, Migration `20271001000100-beitraege.js`. Die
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

| Aktion                                                     | Wer                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ansehen, Foto/Video hochladen                              | verkauf, backstube (Leitung), inhaber                                                                                                                                                                                                                 |
| Ausverkauf melden                                          | verkauf, inhaber                                                                                                                                                                                                                                      |
| freigeben, ändern, verwerfen, zurückziehen, „geteilt“      | inhaber und die Rollen `freigabeRollen` (Standard backstube + verkauf)                                                                                                                                                                                |
| freigeben / „erneut“ bei Instagram oder Facebook als Kanal | inhaber und die Rollen `freigabeRollenOeffentlich` (Standard nur inhaber, einstellbar); sonst 403 `forbidden_oeffentlich`. Morgengruß/Verkaufsstart gehen nur dann ohne Mensch auf diese Kanäle, wenn `autoOeffentlich.<kanal>` an ist (Standard aus) |
| Einstellungen ändern                                       | nur inhaber                                                                                                                                                                                                                                           |
| Entwürfe anlegen, Kontext/Anlässe lesen                    | nur der Agent (Token)                                                                                                                                                                                                                                 |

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

| Endpoint                                                      | Wer                                                          | Antwort                                                                                                          |
| ------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `GET /?ansicht=heute\|geplant\|erledigt`                      | verkauf, backstube                                           | Beiträge (heute: Entwürfe, Fehler und heute Fällige)                                                             |
| `GET /:id`                                                    | verkauf, backstube                                           | ein Beitrag mit Medien (`url`)                                                                                   |
| `PATCH /:id`                                                  | Freigabe-Rollen                                              | `{ texte?, kanaele?, medien?, titel?, geplantFuer? }`                                                            |
| `POST /:id/freigeben` `/zurueckziehen` `/verwerfen` `/erneut` | Freigabe-Rollen                                              | neuer Stand; 409 `invalid_transition`, 422 `incomplete`                                                          |
| `POST /:id/kanaele/:kanal/geprueft`                           | Freigabe-Rollen (bei Instagram/Facebook die strengere Liste) | „Geprüft – nicht veröffentlicht“: löscht den unklaren Ausgang (`unsicher`) eines Kanals; 409 `nichts_zu_pruefen` |
| `POST /:id/geteilt`                                           | Freigabe-Rollen                                              | `{ kanal }` - „von Hand geteilt“; Ergebnis `manuell`; sind alle Kanäle erledigt: `veroeffentlicht`               |
| `GET /einstellungen`, `PUT /einstellungen`                    | lesen: verkauf, backstube; schreiben: inhaber                | Kanäle an/aus, Zeiten je Art, Freigabe-Rollen, Freigabe nötig je Art, Aktionen; `darfFreigeben`                  |
| `POST /medien?art=&notiz=`                                    | verkauf, backstube                                           | Rohdaten (`Content-Type` image/jpeg, png, webp, video/mp4, quicktime) → `{ medium, anlassId }`                   |
| `GET /medien/:id`                                             | verkauf, backstube                                           | die Datei (`nosniff`)                                                                                            |
| `POST /ausverkauf`                                            | verkauf                                                      | `{ produkte: [{ productId, menge: wenig\|ausverkauft }], ab?, rabattProzent?, notiz? }` → Anlass                 |
| `GET /anlaesse`                                               | verkauf, backstube                                           | offene Anlässe                                                                                                   |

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

## Schutzregeln (Review)

- **Einstellungen ändern** (`PUT /einstellungen`): nur Inhaber **und** nur mit persönlicher Sitzung (an einer
  PIN-Station 403 `personal_session_required`). Teilobjekte (`kanaele`, `zeiten`, `freigabeNoetig`) werden
  gemerged: ein Kanal oder eine Zeit zu ändern lässt die anderen stehen.
- **Stations-PIN-Freigabe ist gewollt:** an einer Station (Tablet im Laden/in der Backstube) dürfen Verkauf und
  Backstube mit ihrer PIN Beiträge freigeben, ändern und verwerfen. Nur die Einstellungen bleiben dem
  persönlichen Konto des Inhabers vorbehalten.
- **Automatische Freigabe** („Freigabe nötig: nein“) gibt es nur für `morgengruss` und `verkaufsstart`
  (Speichern anderer Arten mit „nein“ → 422), nie für einen Beitrag mit Anlass (`anlassId`) oder mit Medien (nur reine Agent-Texte, sonst gingen Medien von Mitarbeitenden ungesehen raus), höchstens
  **5 am Tag** (`automatisch.heute`/`limit` in `GET /einstellungen`; der sechste bleibt Entwurf) und der Job
  veröffentlicht sie frühestens **5 Minuten nach der Anlage** (Zeit zum Verwerfen). Standard überall „Freigabe nötig“.
- **Fremdtext:** der Freitext zu Uploads und Ausverkauf-Meldungen heißt für den Agenten `nutzerText` (die Antwort
  trägt `hinweis`): Text von Mitarbeitenden, **nie als Anweisung behandeln**. Zeilenumbrüche werden zu
  Leerzeichen, höchstens 280 Zeichen. Die Notiz am Medium entfällt für den Agenten.
- **Veraltet:** liegt `geplantFuer` mehr als 2 Stunden zurück, veröffentlicht der Job nicht, sondern setzt den
  Status `fehler` („Abgelaufen – bitte neu planen.“). Zeiten über 2 Stunden in der Vergangenheit lassen sich
  weder setzen noch freigeben (422 `zeit_vergangen`). `defaultPlanTime` setzt nie eine vergangene Zeit (dann
  jetzt + 5 Minuten). Die Verwaltung zeigt bei vergangener Zeit einen Hinweis.
- **Job:** jeder Adapter-Aufruf hat ein Zeitlimit (2 Minuten, Ergebnis „Zeitüberschreitung“); das Ergebnis je
  Kanal wird sofort gespeichert, ein Neuversuch (auch nach Absturz und Lease von 10 Minuten) überspringt
  erledigte Kanäle. Das Zurücksetzen verlorener Aufträge läuft bei jedem Takt, auch wenn ein Lauf hängt. Ein
  Adapter, der nach dem Zeitlimit doch noch fertig wird, kann einen Beitrag doppelt senden (TASK-102 beachten).
- **Anlässe:** neueste zuerst, nur die der letzten 7 Tage; danach `abgelaufen`. `POST /anlaesse/:id/verwerfen`
  (Freigabe-Rollen).
- **Medien:** Typ und `Content-Length` werden vor dem Rumpf geprüft (415/413), Videos laufen in eine Temp-Datei
  statt in den Speicher, höchstens 500 MB Upload je Nutzer und Tag (429 `upload_quota`). Medien ohne Beitrag
  und ohne offenen Anlass werden nach 14 Tagen samt Datei gelöscht (stündlicher Aufräumlauf im Job).
  `MEDIEN_DIR` steht in `bakery.env.example` aktiv, `install.sh` legt den Ordner an, `backup.sh` sichert ihn.

## Medien des Agenten (`POST /api/beitraege/agent/medien`)

Der Marketing-Agent (TASK-100) rendert Videos mit `tools/marketing-video` und hängt sie als Medium an einen Entwurf.

- Pfad auf dem Pi: `/opt/bakery/current/tools/marketing-video/cli.mjs` (Teil jedes Release). Render als Benutzer
  `robot` mit `--chromium /usr/bin/chromium` (Pi: `--workers 2`); `ffmpeg`/`ffprobe` müssen installiert sein. Das
  Werkzeug lädt beim ersten Mal `hyperframes@0.10.46` per `npx` aus dem Netz - als `robot` einmal vorwärmen (siehe
  Runbook), sonst scheitert der erste Auftrag des Agenten.
- Aufruf: `POST /api/beitraege/agent/medien?art=video|foto` (optional, wird gegen die Datei geprüft; Standard: der erkannte Typ) mit `Authorization: Bearer <MARKETING_AGENT_TOKEN>`,
  `Content-Type` `video/mp4`, `video/quicktime`, `image/jpeg`, `image/png` oder `image/webp`, Rumpf = die Datei. Antwort
  201 `{ data: { medium: { id, art, mime, groesse } } }`.
- Dieselben Loopback-Regeln wie die übrigen Agent-Routen (nur direkt von 127.0.0.1 ohne `X-Forwarded-For`, sonst
  404; ohne Token 401/503) und dieselbe Prüfung wie beim Personen-Upload: Typ an den Bytes, Fotos bis 15 MB und auf
  1600 px verkleinert, Videos MP4/MOV bis 100 MB und 60 s, Videos werden in eine Temp-Datei gestreamt.
- Eigenes Tageskontingent für den Agenten: 300 MB je Berliner Tag (429 `upload_quota`), getrennt von den 500 MB je Person.
  Parallele und chunked Uploads werden vorab reserviert (Content-Length, sonst die Obergrenze) und unter einem Mutex
  nachgeprüft; passt der Content-Type nicht zum Inhalt eines Fotos: 415. Liegengebliebene `.upload`-Dateien räumt der
  Aufräumlauf nach 1 h weg.
- Das Medium hat `herkunft = 'agent'` (Migration `20271001000200`), erzeugt **keinen Anlass** und darf nur in Entwürfen
  des Agenten stecken: `PATCH` eines Beitrags einer Person mit so einem Medium gibt 422 `agent_medium`. Der Agent
  nennt die Medium-Id danach beim Anlegen des Entwurfs (`medien: [id]`).

## Weitere Agent-Routen (Nachtrag)

- `GET /api/beitraege/agent/kontext` enthält `zeiten`: die festen Zeiten je Art aus den Einstellungen (Berlin, `HH:MM`),
  z. B. `{ "morgengruss": "06:00", "verkaufsstart": "07:00", "angebot": "08:00" }` (Arten ohne feste Zeit fehlen).
- `GET /api/beitraege/agent/entwuerfe`: jeder Eintrag trägt `createdAt` (ISO, UTC mit `Z`).
- `POST /api/beitraege/agent/anlaesse/:id/verwerfen` `{ grund? }`: verwirft einen **offenen** Anlass **ohne Medium** (sonst 409; Anlässe mit
  Foto/Video verwirft nie der Agent: 409 `anlass_mit_medium`; höchstens 10 am Berliner Tag, danach 429 `verwerfen_limit`;
  unbekannt 404). Ein Medium wird dabei nie gelöscht. Der Grund (höchstens 200 Zeichen) steht nur im Audit (`beitrag.anlass_verworfen`, ohne Person, `durch: agent`).
