# Beiträge veröffentlichen: Instagram und Facebook (TASK-102)

Baut auf [Beiträge (TASK-101)](./beitraege.md) auf: der Veröffentlichungsjob ruft je Kanal einen
Adapter (`ChannelAdapter.publish`). Neu sind zwei echte Adapter für die **Graph API** von Meta.
WhatsApp bleibt **halbautomatisch** („Für WhatsApp-Status teilen“, von Hand).

Code (alles unter `apps/bakery-api/src/services/`): `meta/graph.ts` (Client, Fehlertexte,
Token-Prüfung), `beitraege-meta.adapter.ts` (Instagram, Facebook), `beitraege-bild.ts` (Bilder
ableiten), `beitraege-kanaele.ts` (Zustand, Verdrahtung), `extern-medien.ts` (Medien für Meta über die VM).

## Kanäle und Einstellungen

Ein Kanal ist in der Verwaltung (Beiträge → Einstellungen, nur Inhaber) einzeln schaltbar; darunter
steht sein Zustand: _Verbunden_, _Token läuft ab am …_ (gelb unter 14 Tagen), _abgelaufen_, _fehlende
Rechte_, _nicht eingerichtet_. `GET /api/beitraege/kanaele-status` (nur Inhaber mit persönlicher
Sitzung; `?neu=1` umgeht den 5-Minuten-Merker, höchstens einmal je Minute, sonst 429 `zu_oft`) liefert
`[{ kanal, zustand, text, ablauf, eingeschaltet }]`. Geprüft werden: Token gültig, **Rechte**
(Instagram: `instagram_basic`, `instagram_content_publish`, `pages_read_engagement`, `pages_show_list`;
Facebook: `pages_manage_posts`, `pages_read_engagement`, `pages_show_list`), `profile_id` = `FB_PAGE_ID`,
Konto/Seite erreichbar. Ablauf: `expires_at` 0 heißt „Meta meldet keinen Ablauf“ (nicht „läuft nie ab“);
`data_access_expires_at` wird mit angezeigt und warnt ebenfalls unter 14 Tagen.

Umgebung (`/etc/bakery/bakery.env`, siehe `deploy/bakery.env.example`); Token und Geheimnisse stehen
**nur** in Dateien (root:bakery 640), nie in der Umgebung, nie im Log, nie in einer Fehlermeldung. Die API
warnt beim Start laut, wenn eine dieser Dateien für andere lesbar ist.

| Variable                                                                                                     | Bedeutung                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `META_TOKEN_FILE`                                                                                            | Datei mit dem langlebigen Token (wird bei jedem Aufruf neu gelesen)                                                                                                                                                                    |
| `IG_USER_ID`                                                                                                 | ID des Instagram-Business-Kontos                                                                                                                                                                                                       |
| `FB_PAGE_ID`                                                                                                 | ID der Facebook-Seite                                                                                                                                                                                                                  |
| `META_APP_ID`, `META_APP_SECRET_FILE`                                                                        | **im Runbook Pflicht**: `debug_token` läuft mit dem App-Token. Ohne beides bleibt nur `GET /me` („verbunden, Ablauf unbekannt“); Rechte und Ablauf lassen sich dann nicht prüfen                                                       |
| `EXTERN_BASIS_URL`                                                                                           | öffentliche `https://`-Basis der VM ohne Pfad: die Medien-URL muss mit `<EXTERN_BASIS_URL>/api/extern/medien/` beginnen (s. u.)                                                                                                        |
| `EXTERN_SYNC`, `EXTERN_VM_URL`, `EXTERN_SYNC_KEY_FILE`, `EXTERN_VM_PUBKEY_FILE`, `EXTERN_VM_PUBKEY_NEU_FILE` | Weg zur VM (TASK-111, Namen wie Design §8.1): Medien gehen nur bei `EXTERN_SYNC=an` hoch, signiert mit dem Schlüssel der Box; `EXTERN_VM_UNSICHER_LOKAL=1` (nur Entwicklung, im Produktivbetrieb abgelehnt) erlaubt `http://127.0.0.1` |
| `BEITRAEGE_TAGESLIMIT`                                                                                       | höchstens so viele Beiträge je Kanal in 24 Stunden (Standard 6, höchstens 50)                                                                                                                                                          |

Die Graph-API-Version ist die Konstante `GRAPH_VERSION` in `meta/graph.ts` (jetzt `v27.0`).

## Bilder (B1/B2)

Das Original bleibt unverändert. Vor jeder Anfrage an Meta wird je Kanal eine abgeleitete Datei erzeugt
(und unter `<MEDIEN_DIR>/abgeleitet/` gemerkt; sie verschwindet mit dem Original):

- immer **sRGB-JPEG**, EXIF-Drehung angewendet, Transparenz auf die Markenfarbe;
- **Instagram Feed/Karussell:** höchstens 1440 px breit, Seitenverhältnis zwischen 4:5 und 1,91:1.
  **Entscheidung: auffüllen, nicht beschneiden** - zu breite oder zu hohe Bilder bekommen oben/unten bzw.
  seitlich Rand in der Markenfarbe (Beige `#f6efe6`, Konstante `BRAND_BG`), so bleibt das Produkt komplett
  im Bild; höchstens 8 MB;
- **Instagram Story:** 1080 x 1920 (9:16), eingepasst und aufgefüllt; höchstens 8 MB;
- **Facebook:** längste Kante höchstens 2048 px, Seitenverhältnis bleibt; höchstens 4 MB.

Unmögliches (nicht lesbar, unter 320 px Breite, trotz Kompression zu groß) meldet vor dem ersten Aufruf
einen deutschen Text am Beitrag. Umgewandelt wird mit `sharp` (schon im Repo, läuft mit den
vorgebauten Binärdateien auch auf linux-arm64). Videos werden nicht umgewandelt (MP4/H.264/AAC, Reel
höchstens 15 Minuten, sonst meldet Meta einen Videoformat-Fehler).

## Ablauf je Kanal

**Instagram** (Content Publishing, Token der Facebook-Seite):

1. Container: `POST /<IG_USER_ID>/media` mit `image_url` (Feed-Bild), `media_type=REELS` + `video_url`
   (Video), `media_type=STORIES` (Art „Story“, ohne Beschriftung; **genau ein Medium**, mehr wird beim
   Anlegen, Ändern und Freigeben mit 422 abgelehnt) oder bei mehreren Bildern je Bild
   `is_carousel_item=true` und dann `media_type=CAROUSEL` + `children`. Instagram braucht immer ein
   Foto/Video; ein Beitrag ohne Medium schlägt mit verständlichem Text fehl.
2. Status: `GET /<container>?fields=status_code` bis `FINISHED` (`ERROR`/`EXPIRED` → Fehler), alle 5 s,
   höchstens 90 s je Versuch.
3. `POST /<IG_USER_ID>/media_publish` mit `creation_id`, dann `GET /<media>?fields=permalink` als Link.

**Zeit, Zustand und Idempotenz (A1/A2/A3).** Der Job bricht einen Adapter nach 2 Minuten ab (Facebook-
Video: 8,5 Minuten, unter der Lease von 10 Minuten) und löst dabei ein `AbortSignal` aus; der Adapter hört
auf, laufende Anfragen werden abgebrochen. Ein Instagram-Versuch arbeitet höchstens 90 s, jede Anfrage hat
25 s Zeitlimit, und vor `media_publish` muss noch Budget für eine Anfrage übrig sein (sonst Fehler mit
Container, „erneut“ macht weiter).

- Die Container-ID (bei Karussell auch jede Kind-ID) wird über den Rückruf `merke` **sofort** nach der
  Anlage in `ergebnisse.<kanal>.zustand` gespeichert, vor dem Warten auf Meta - auch bei Absturz oder
  Zeitlimit. „Erneut“ macht dort weiter, ohne neu anzulegen. Meldet der Container schon `PUBLISHED` (die
  Antwort ging verloren, auch nach Lease-Ablauf), wird nicht noch einmal veröffentlicht; ein toter
  Container (`ERROR`/`EXPIRED`) wird verworfen.
- Der Zustand trägt einen **Hash** über Art, Medien-IDs und Text des Kanals. Der Dienst reicht ihn nur
  weiter, wenn der Hash passt, und der Adapter prüft ihn noch einmal. Wer Text, Kanäle oder Medien ändert,
  löscht außerdem alle Fehler und Zustände (nur bereits veröffentlichte, unveränderte Kanäle bleiben).
- Die Tagesgrenze (Standard 6 je Kanal und 24 h) trägt den Zustand des letzten Versuchs weiter.

**Facebook-Seite:** Text `POST /<FB_PAGE_ID>/feed`, Foto `/photos` (Datei-Upload, abgeleitetes Bild),
mehrere Bilder unveröffentlicht hochladen und mit `attached_media` in einen `/feed`-Beitrag. Video an
`graph-video.facebook.com/<FB_PAGE_ID>/videos`, als Datei-Upload mit längerem Zeitlimit (nicht über die VM). Den Link
fragt der Adapter per `permalink_url` ab (kein Raten). Art „Story“ wird als normaler Beitrag gepostet.
**Unklarer Ausgang:** schlägt die Anfrage nach dem Senden mit Netzfehler oder Zeitlimit fehl, steht im
Zustand `unsicher` (mit Startzeit); vor einem erneuten Versuch prüft der Adapter
`GET /<page>/published_posts?since=…&fields=id,message,created_time,permalink_url` und übernimmt einen
Treffer mit gleichem Text als erledigt (gilt für `/feed`, `/photos`, `/videos`).

Das Token geht nur im `Authorization`-Header hinaus. **Einzige Ausnahme:** `debug_token` kennt bei Meta
nur GET, dort steht `input_token` in der Query (nur zu Meta über TLS, nie geloggt, nie in einer
Fehlermeldung).

## Fehler und Token-Ablauf

Ein `ChannelError` trägt einen deutschen Text, den der Dienst am Beitrag speichert
(`ergebnisse[kanal].fehler`); Meta-Texte werden nie übernommen. Zuordnung (Code / Unter-Code):

| Meta                       | Text (Kurzform)                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------- |
| 190, HTTP 401              | Token abgelaufen oder ungültig - Token erneuern (zusätzlich `tokenErneuern: true`) |
| 9004 / 2207052             | Medium nicht abrufbar - öffentlichen Zugang prüfen (EXTERN_BASIS_URL, Caddy)       |
| 36000, 36001, 36003, 36004 | Bild zu groß/klein, Format, Seitenverhältnis, Beschreibung zu lang                 |
| 9 / 2207042                | Tagesmaximum von Instagram erreicht                                                |
| 25 / 2207050               | Instagram-Konto eingeschränkt                                                      |
| 352 / 2207026              | Videoformat nicht unterstützt                                                      |
| 9007 / 2207027             | noch nicht verarbeitet - „erneut“ mit demselben Container                          |
| 4 / 2207051                | Spam-Sperre (nicht „Meta bremst“)                                                  |
| 17, 32, 613, 368           | Meta bremst - später erneut                                                        |
| -1, -2, 1, 2, 24 / 2207008 | vorübergehend gestört                                                              |
| 10, 200-299                | Berechtigung fehlt                                                                 |
| sonst                      | „Meta hat die Anfrage abgelehnt (Code N)“                                          |

Der Beitrag steht dann auf `fehler`; nach Korrektur „erneut“. Hilfskommando:
`node dist/apps/bakery-api/bundle/cli.js meta-check` (auf der Box wie `create-user`, mit der Umgebung
der API) prüft Token, Rechte, Konten und öffentlichen Zugang und zeigt das Ablaufdatum. Exit 0 = alles
gut, 2 = nicht verbunden oder Ablauf in unter 14 Tagen.

## Medien für Meta über die VM (TASK-111 T5)

Instagram und das Facebook-Video holen die Datei von einer öffentlichen URL. Die Box hat keine
öffentliche Adresse, also liegt die Datei kurz auf der VM (Design:
[konzepte/oeffentlicher-server-vm.md](../konzepte/oeffentlicher-server-vm.md) §6, Endpunkte:
[extern-sync.md](./extern-sync.md) Abschnitt 8). Die Box schickt nur ausgehend.

**Ablauf je Kanal, im Schritt „Veröffentlichen“ (nicht bei der Freigabe)** - `beitraege.service.ts`,
`publishOne`:

1. `medienFuerMeta` bestimmt die Dateien: nur Instagram, alle Medien (Bilder als **fertige** Feed- oder
   Story-Variante, Video im Original; erlaubt `image/jpeg`, `video/mp4`, `video/quicktime`). **Facebook geht nie
   über die VM**: Fotos und Videos (auch MOV) laden direkt als Datei-Upload, ein Ausfall der VM stört dort nichts.
   Hat ein Instagram-Container schon eine ID (Wiederholung), braucht es keine Datei mehr.
2. `MedienSitzung.bereitstellen` lädt sie hoch (`extern-medien.ts`): Typ (`image/jpeg` bis 8 MiB,
   `video/mp4` und `video/quicktime` bis 100 MiB), Größe und Magic Bytes prüft die Box vorher; dann `POST /medien`, `PUT
/medien/:id/teil/:n` (Teile zu 4 MiB, bis zu 3 Versuche je Teil), `POST /medien/:id/fertig`.
   Gleicher SHA-256 liegt nur einmal auf der VM. Die URL prüft die Box mit `pruefeMedienUrl` (Präfix
   `EXTERN_BASIS_URL`, Token genau 43 Zeichen) und gegen ihre eigene Uhr (nicht abgelaufen, höchstens
   `MEDIEN_TTL_MIN` + 5 min). Die Box nimmt nur Antworten mit gültiger Signatur der VM an.
3. Der Adapter bekommt `medienUrls` (Medien-ID → URL) und lädt nichts selbst hoch. **Der Upload zählt
   nicht ins Zeitbudget des Adapters (90 s):** er läuft davor, mit eigener Gesamtfrist von 5 Minuten
   (Lease des Jobs: 10 Minuten). Zeitlimits: Teil 60 s, übrige Aufrufe 20 s.
4. **`DELETE`, sobald Meta die Datei hat:** wenn der Instagram-Container `FINISHED` meldet (vor
   `media_publish`; beim Karussell je Kind). Der Adapter ruft dafür
   `input.dateiAbgeholt(mediumId)`; die Löschung läuft im Hintergrund und kostet kein Budget. Dieselbe Datei
   (gleicher SHA-256, z. B. zweimal dasselbe Bild) wird erst gelöscht, wenn alle Verwendungen abgeholt sind.
5. **Ende des Versuchs:** was noch liegt, wird gelöscht (Fehler vor Meta, endgültig abgelehnt, Erfolg) -
   **außer** ein Container läuft noch; dort holt Meta vielleicht noch. Die VM-IDs stehen dann im Kanalzustand
   (`vmMedien`); die Wiederholung löscht sie bei `FINISHED` oder einem endgültigen Fehler, sonst räumt die Frist
   von einer Stunde auf. Nach Netzfehler oder Zeitlimit **beim Hochladen** bleiben schon fertige Dateien stehen;
   der nächste Versuch nimmt sie über den SHA-256 wieder.
   Ein wiederverwendeter Link muss noch mindestens 15 Minuten gelten, sonst wird er gelöscht und neu hochgeladen. Ein fehlgeschlagenes `DELETE` ist nie ein Fehler des Beitrags.

**Abbruch mitten im Upload:** die Box merkt je SHA-256 die VM-ID und den nächsten Teil (im Speicher). Der
nächste Versuch setzt dort fort; kennt die VM den Upload nicht mehr (404), beginnt er einmal von vorn.
Nach einem Neustart der API beginnt der Upload von vorn (Teile dürfen wiederholt werden).

**Aus:** ohne `EXTERN_SYNC=an` (oder ohne `EXTERN_VM_URL`/`EXTERN_BASIS_URL`/Schlüssel) gibt es keine
einzige ausgehende Anfrage; der Instagram-Adapter meldet „Öffentlicher Zugang fehlt“ und postet nichts, das
Facebook-Video geht als Datei-Upload. Fehlertexte sind fest und enthalten nie Text der VM, URL oder Token;
das Log nennt nur den Fehlertyp.

**Entfallen:** `EXTERN_MEDIEN_SECRET(_FILE)`, die signierten Box-Links und der Router unter
`/api/extern/medien/<token>` (die Box liefert keine Medien mehr aus; `app.ts` hängt einen leeren Router
ein, bis T3b ihn entfernt - jeder Link antwortet 404). Die VM liefert die Datei aus (`GET|HEAD
/api/extern/medien/<token>`, Token 32 Byte Zufall, höchstens 1 h).

Tests: `tests/unit/externMedien.test.ts` (Upload, Prüfungen, Fortsetzen, Löschen, signierter Transport),
`tests/unit/beitraegeMeta.test.ts` („Datei abgeholt“), `tests/integration/beitraegeKanaele.test.ts`
(Reihenfolge Upload → Container → `FINISHED` → `DELETE` → `media_publish`, Zeitbudget, Wiederholung).

## WhatsApp-Status vollautomatisch (nicht gebaut)

Entscheidung des Inhabers: halbautomatisch genügt. Später möglich, nur als abschaltbare Option: ein
Baileys-Aufruf `status@broadcast` mit Empfängerliste über den Empfänger aus TASK-093 oder ein eigenes
Modul, hinter demselben Adapter-Interface (`kanal: whatsapp`). Es gibt keine offizielle API für den
Status; Sperr-Risiko für die Ladennummer wie bei TASK-094, Status sehen nur gespeicherte Kontakte.

## Quellen (abgerufen 2026-12-16)

- Instagram Content Publishing: https://developers.facebook.com/docs/instagram-platform/content-publishing
  (Container/`media_publish`, `status_code`-Abfrage höchstens 1x je Minute über 5 Minuten empfohlen, nur
  JPEG-Bilder, Medien öffentlich abrufbar, Rechte `instagram_basic` + `instagram_content_publish`
  (+ `pages_read_engagement` beim Facebook-Login), Beispiele mit `v27.0`).
  **Widerspruch in der Doku:** 100 Beiträge/24 h im Abschnitt „Rate limit“, 50 im Karussell-Abschnitt;
  wir begrenzen ohnehin auf 6. Verbrauch: `GET /<IG>/content_publishing_limit`.
- Seiten-Beiträge: https://developers.facebook.com/docs/pages-api/posts (`/feed`, `/photos`; Rechte
  `pages_manage_posts`, `pages_read_engagement`, `pages_manage_engagement`, `pages_read_user_engagement`,
  für Videos `publish_video`; Seiten-Token).
- Langlebige Token: https://developers.facebook.com/docs/facebook-login/guides/access-tokens/get-long-lived
  (`fb_exchange_token` → ca. 60 Tage; Seiten-Token aus `/<user-id>/accounts` eines langlebigen
  Nutzer-Tokens laufen nicht zeitlich ab, können aber ungültig werden). **Die Meta-Doku ist bei der Token-Art
  widersprüchlich** (Seiten-Token bei Facebook-Login, System-User-Token bei Unified Login); das Runbook
  beschreibt beide Wege, die Probe entscheidet.
- Nicht in den abgerufenen Seiten belegt (vor der echten Probe prüfen): Video-Upload an
  `graph-video.facebook.com/<page>/videos` (Host und `file_url`), die Felder von `debug_token`
  (`scopes`, `profile_id`, `data_access_expires_at`), `published_posts` mit `since`, die Fehlercodes in der
  Tabelle oben, Reel-Videoformate und -längen. Die Meta-Doku ändert sich oft; die echte Probe (Testbeitrag)
  ist ein Inhaber-Schritt.

## Nachtrag: Freigabe, Veröffentlichungslauf, Facebook-Unsicherheit

- **Freigabe öffentlicher Kanäle:** Beiträge mit Instagram oder Facebook als Kanal geben nur der Inhaber und die Rollen in `freigabeRollenOeffentlich` frei (Standard nur Inhaber; Einstellungen → „Wer darf für Instagram und Facebook freigeben?“). Der Teilen-Knopf für WhatsApp-Status bleibt unverändert. `autoOeffentlich` (Standard aus, je Kanal) erlaubt Morgengruß/Verkaufsstart ohne Freigabe auch auf Instagram/Facebook.
- **Aktueller Stand beim Veröffentlichen:** nach dem Übernehmen eines Beitrags im Lauf wird die Zeile neu gelesen (Text, von Hand geteilte Kanäle); das Ergebnis wird nur gespeichert, solange Status `geplant` und Inhalt unverändert sind, sonst Log und Audit `beitrag.ergebnis_verworfen`.
- **Facebook:** vor jedem endgültigen Schreibaufruf (`/feed`, `/photos`, `/videos`) wird `unsicher` sofort gespeichert und das Zeitbudget geprüft (mindestens 30 s Rest). HTTP 5xx und unlesbare Antworten gelten wie Netzfehler als unsicher; eine klare Ablehnung löscht den Zustand. Beim nächsten Versuch (auch nach Absturz) prüft der Adapter zuerst `published_posts`.
- **Unklarer Ausgang („unsicher“) bleibt stehen.** Facebook (Anfrage gesendet, Antwort fehlt) und Instagram (Aufruf `media_publish` ohne Antwort) setzen am Kanalergebnis `unsicher: true` samt Warnung „Möglicherweise schon veröffentlicht – bitte auf Instagram/Facebook prüfen.“ und dem Adapter-Zustand (Facebook: `seit`; Instagram: Container-ID). Das Bearbeiten eines Beitrags (`PATCH`) ändert daran nichts:
  - Kanäle mit unverändertem Text und unveränderten Medien behalten ihr Ergebnis samt Zustand; der Hash prüft vor dem Senden (also: nur den WhatsApp-Text ändern lässt den Facebook-Zustand stehen).
  - Ein unsicherer Kanal behält Markierung, Warnung und Zustand **immer**, auch wenn er abgewählt und wieder gewählt wird oder sich sein Text ändert. Nur eine Bestätigung oder ein erfolgreiches Veröffentlichen löscht ihn.
  - Gleicher Inhalt (Hash passt): beim nächsten Versuch prüft der Adapter zuerst (Facebook: `published_posts`; Instagram: Status des Containers, `PUBLISHED` = nicht noch einmal).
  - Geänderter Inhalt: der Kanal wird **nicht gesendet** (`blockiert`, Beitrag steht auf „Fehler“), bis ein Mensch am Kanal nachgesehen und `POST /api/beitraege/:id/kanaele/:kanal/geprueft` („Geprüft – nicht veröffentlicht“, gleiche Rollen wie die Freigabe des Kanals) gedrückt hat. Das ist die einfachere der beiden möglichen Lösungen (Prüfung bei geändertem Text wäre nicht belastbar, weil der alte Text nicht mehr zum neuen passt).
  - Findet `published_posts` mehrere gleiche Beiträge, wird weder übernommen noch gepostet: Fehler „mehrere gleiche Beiträge“ mit `unsicher`, ein Mensch entscheidet.
  - „Kanal ausgeschaltet“, „kein Adapter“ und die Tagesgrenze behalten Container und Markierung.
- **Zwischenspeichern:** `merke` schlägt fehl, wenn nicht genau eine Zeile geschrieben wurde (Beitrag inzwischen verändert); der Adapter sendet dann nicht.
- **Angenommen (nicht in der Meta-Doku belegt, vor der echten Probe prüfen):** dass Video-Beiträge in `published_posts` erscheinen und dass Meta einen neuen Beitrag dort ohne Verzögerung listet. Erscheint er verspätet, würde die Prüfung ihn nicht finden und der Adapter nach dem Netzfehler noch einmal posten; wer das nicht will, wartet vor „erneut“ einige Minuten. Abgefragt werden höchstens 25 Beiträge ab `seit` minus 1 Minute.
- Medien gehen in der Reihenfolge des Beitrags an die Adapter (Karussell, Titelbild).
