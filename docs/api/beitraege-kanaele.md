# Beiträge veröffentlichen: Instagram und Facebook (TASK-102)

Baut auf [Beiträge (TASK-101)](./beitraege.md) auf: der Veröffentlichungsjob ruft je Kanal einen
Adapter (`ChannelAdapter.publish`). Neu sind zwei echte Adapter für die **Graph API** von Meta.
WhatsApp bleibt **halbautomatisch** („Für WhatsApp-Status teilen“, von Hand).

Code: `src/services/meta/graph.ts` (Client, Fehler, Token-Prüfung), `beitraege-meta.adapter.ts`
(Instagram, Facebook), `beitraege-kanaele.ts` (Zustand, Verdrahtung), `extern-medien.ts` (Medien-Links).

## Kanäle und Einstellungen

Ein Kanal ist in der Verwaltung (Beiträge → Einstellungen, nur Inhaber) einzeln schaltbar; darunter
steht sein Zustand: _Verbunden_, _Token läuft ab am …_ (gelb unter 14 Tagen), _abgelaufen_,
_nicht eingerichtet_. `GET /api/beitraege/kanaele-status` (nur Inhaber, `?neu=1` umgeht den
5-Minuten-Merker) liefert `[{ kanal, zustand, text, ablauf, eingeschaltet }]`.

Umgebung (`/etc/bakery/bakery.env`, siehe `deploy/bakery.env.example`); das Token steht **nur** in einer
Datei (root:bakery 640), nie in der Umgebung, nie im Log, nie in einer Fehlermeldung:

| Variable                              | Bedeutung                                                                                                          |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `META_TOKEN_FILE`                     | Datei mit dem langlebigen **Seiten-Token** (wird bei jedem Aufruf neu gelesen)                                     |
| `IG_USER_ID`                          | ID des Instagram-Business-Kontos                                                                                   |
| `FB_PAGE_ID`                          | ID der Facebook-Seite                                                                                              |
| `META_APP_ID`, `META_APP_SECRET_FILE` | optional: damit prüft `debug_token` mit dem App-Token (sonst mit dem Token selbst)                                 |
| `EXTERN_BASIS_URL`                    | öffentliche `https://`-Basis ohne Pfad (für Instagram, s. u.); leer = Instagram meldet „öffentlicher Zugang fehlt“ |
| `EXTERN_MEDIEN_SECRET`                | optional, mind. 32 Zeichen; ohne wird bei jedem Start ein zufälliges verwendet                                     |
| `BEITRAEGE_TAGESLIMIT`                | höchstens so viele Beiträge je Kanal in 24 Stunden (Standard 6, höchstens 50)                                      |

Die Graph-API-Version ist die Konstante `GRAPH_VERSION` in `meta/graph.ts` (jetzt `v27.0`).

## Ablauf je Kanal

**Instagram** (Content Publishing, Token der Facebook-Seite):

1. Container: `POST /<IG_USER_ID>/media` mit `image_url` (Feed-Bild), `media_type=REELS` + `video_url`
   (Video), `media_type=STORIES` (Art „Story“, ohne Beschriftung) oder bei mehreren Bildern je Bild
   `is_carousel_item=true` und dann `media_type=CAROUSEL` + `children`. Instagram braucht immer ein
   Foto/Video; ein Beitrag ohne Medium schlägt mit verständlichem Text fehl.
2. Status: `GET /<container>?fields=status_code` bis `FINISHED` (`ERROR`/`EXPIRED` → Fehler; im Abstand
   von 5 s, höchstens 90 s je Versuch).
3. `POST /<IG_USER_ID>/media_publish` mit `creation_id`, dann `GET /<media>?fields=permalink` als Link.

Zeit und Idempotenz: der Job bricht einen Adapter nach 2 Minuten ab. Ein Instagram-Versuch arbeitet
deshalb höchstens 90 s (Statusabfrage alle 5 s; jede Anfrage hat 25 s Zeitlimit, also unter 2 Minuten
insgesamt). Ist ein Video dann noch nicht verarbeitet, steht der Beitrag auf „fehler“ („Instagram
verarbeitet das Medium noch - in einigen Minuten erneut drücken“) und die Container-ID bleibt im
gespeicherten Kanalergebnis (`ergebnisse.instagram.zustand`, bei Karussell auch die Kind-IDs). „Erneut“
macht dort weiter, ohne neu anzulegen - auch nach einem Neustart. Meldet der Container schon
`PUBLISHED` (die Antwort ging verloren), wird nicht erneut veröffentlicht; ein toter Container
(`ERROR`/`EXPIRED`) wird verworfen. Erfolgreiche Kanäle überspringt der Job beim Neuversuch selbst.

**Facebook-Seite:** Text `POST /<FB_PAGE_ID>/feed`, Foto `/photos`, Video `/videos` als Datei-Upload
(`source`), mehrere Bilder unveröffentlicht hochladen und mit `attached_media` in einen `/feed`-Beitrag.
Keine öffentliche URL nötig. Art „Story“ wird als normaler Beitrag gepostet (Seiten-Stories sind nicht
eingebaut).

Jede HTTP-Anfrage hat ein Zeitlimit von 25 s. Das Token geht nur im `Authorization`-Header hinaus
(einzige Ausnahme: `debug_token` verlangt `input_token` in der Query, nur zu Meta, nie geloggt).

## Fehler und Token-Ablauf

Ein `ChannelError` trägt einen deutschen Text, den der Dienst am Beitrag speichert
(`ergebnisse[kanal].fehler`); Meta-Texte werden nie übernommen. Mapping: Code 190 (oder HTTP 401) →
„Zugangs-Token abgelaufen oder ungültig - Token erneuern“ (zusätzlich `tokenErneuern: true`); 10/200–299
→ Berechtigung fehlt; 4/17/32/613/368 → Meta bremst; sonst „Meta hat die Anfrage abgelehnt (Code N)“.
Der Beitrag steht dann auf `fehler`; nach Korrektur „erneut“. Die **Tagesgrenze** (Standard 6 je
Kanal und 24 h, Meta selbst erlaubt mehr) trägt ebenfalls „fehler“ mit Text; nach Ablauf reicht „erneut“.

Hilfskommando: `node dist/apps/bakery-api/bundle/cli.js meta-check` (auf der Box wie `create-user`, mit
der Umgebung der API) prüft Token, Konten und öffentlichen Zugang und zeigt das Ablaufdatum. Exit 0 = alles
gut, 2 = nicht verbunden oder Ablauf in unter 14 Tagen.

## Öffentliche Medien-URL (Instagram)

Instagram holt Medien selbst von einer öffentlichen URL. `ExternMedien.oeffentlicheMedienUrl(medienId)`
(`extern-medien.ts`) liefert `<EXTERN_BASIS_URL>/api/extern/medien/<token>`; `token` =
`base64url({m: Medien-ID, e: Ablauf}) + '.' + HMAC-SHA256`. Gültig 1 Stunde und nur für diese eine
Datei; Fälschung, Ablauf oder fehlende Datei antworten gleich mit 404. Ohne `EXTERN_BASIS_URL` gibt es
keinen Link, der Instagram-Adapter meldet „öffentlicher Zugang fehlt“ und postet nichts.

**Integration mit TASK-104** (`/api/extern`, eigener Listener `127.0.0.1:5001`, Caddy-Positivliste,
Schalter `EXTERN_API=an`; PR #268): Der Baustein ist ein reiner Express-Router (`GET /:token`) ohne
eigene Sitzung. Bis #268 gemergt ist, hängt `app.ts` ihn selbst vor dem Sitzungs-Guard unter
`/api/extern/medien` ein; dieser Pfad ist nur über Caddy von außen erreichbar, wenn Caddy ihn
durchlässt. Beim Zusammenführen:

1. In `extern.routes.ts` eine Option `medien?: Router` ergänzen und `router.use('/medien', options.medien)`
   **vor** den Kontoart-Routern und dem Token-Guard einhängen (öffentlich, aber signiert). Rate-Limit und
   Fehlerformat von `/api/extern` gelten dann auch dort.
2. In `app.ts` `medien: beitraege.service.meta.extern.router(id => beitraege.service.externMedienDatei(id))`
   an `createExternRouter` geben und den direkten `app.use('/api/extern/medien', …)` löschen. Der
   Router muss in der Instanz laufen, die der Listener auf 5001 bedient (dieselbe Express-App oder
   dieselbe `BeitraegeService`-Instanz, denn das Signier-Geheimnis steckt in `ExternMedien`; mit
   `EXTERN_MEDIEN_SECRET` (mind. 32 Zeichen) ist es unabhängig vom Prozess).
3. Die Caddy-Positivliste des öffentlichen Blocks um `path /api/extern/medien/*` erweitern (nur `GET`).
   Das ist der einzige Weg, auf dem eine Mediendatei von außen erreichbar ist; `EXTERN_BASIS_URL` ist
   der Hostname dieses öffentlichen Blocks.

## WhatsApp-Status vollautomatisch (nicht gebaut)

Entscheidung des Inhabers: halbautomatisch genügt. Später möglich, nur als abschaltbare Option: ein
Baileys-Aufruf `status@broadcast` mit Empfängerliste über den Empfänger aus TASK-093 oder ein eigenes
Modul, hinter demselben Adapter-Interface (`kanal: whatsapp`). Es gibt keine offizielle API für den
Status; Sperr-Risiko für die Ladennummer wie bei TASK-094, Status sehen nur gespeicherte Kontakte.

## Quellen (abgerufen 2026-12-16)

- Instagram Content Publishing: https://developers.facebook.com/docs/instagram-platform/content-publishing
  (Container/`media_publish`, `status_code`-Abfrage höchstens 1× je Minute über 5 Minuten empfohlen,
  nur JPEG-Bilder, Medien öffentlich abrufbar, Rechte `instagram_basic` + `instagram_content_publish`
  (+ `pages_read_engagement` beim Facebook-Login), Beispiele mit `v27.0`).
  **Widerspruch in der Doku:** 100 Beiträge/24 h im Abschnitt „Rate limit“, 50 im Karussell-Abschnitt;
  wir begrenzen ohnehin auf 6. Verbrauch: `GET /<IG>/content_publishing_limit`.
- Seiten-Beiträge: https://developers.facebook.com/docs/pages-api/posts (`/feed`, `/photos`; Rechte
  `pages_manage_posts`, `pages_read_engagement`, `pages_manage_engagement`, `pages_read_user_engagement`,
  für Videos `publish_video`; Seiten-Token).
- Langlebige Token: https://developers.facebook.com/docs/facebook-login/guides/access-tokens/get-long-lived
  (`fb_exchange_token` → ca. 60 Tage; Seiten-Token aus `/<user-id>/accounts` eines langlebigen
  Nutzer-Tokens laufen nicht zeitlich ab, können aber ungültig werden).
- Nicht in den abgerufenen Seiten belegt (aus Erfahrung/Praxis, vor dem ersten echten Lauf prüfen):
  das Video-Endpoint-Detail `/<page>/videos` mit `source`, die Felder von `debug_token`, die
  Fehlercodes (190 = Token, 10/200er = Rechte, 4/17/32/613 = Limit), Reel-Videoformate und -längen.
  Die Meta-Doku ändert sich oft; die Fertigstellung der echten Probe (Testbeitrag) ist ein Inhaber-Schritt.
