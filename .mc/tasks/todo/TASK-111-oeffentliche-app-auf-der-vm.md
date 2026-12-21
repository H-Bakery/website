---
id: TASK-111
title: Öffentliche App auf der VM und Abgleich von der Box (nur ausgehend)
slug: oeffentliche-app-auf-der-vm
status: todo
priority: 2
owner: ''
projects: []
customers: []
tags:
  - betrieb
  - sicherheit
  - kunden-app
  - partner
sprint: ''
depends_on:
  - TASK-104
  - TASK-105
  - TASK-110
due_date: ''
created: 2026-12-21
updated: 2026-12-21
---

# Öffentliche App auf der VM und Abgleich von der Box

## Kontext

Inhaber, 2026-12-20/21:

- kein Weg ins Netz der Box, auch kein Tunnel;
- die Hetzner-VM betreibt eine **eigene kleine App mit eigenen Daten**;
- die Box ist die Quelle der Wahrheit und ruft die VM **nur ausgehend per HTTPS** auf: sie holt
  Bestellungen und Karten ab und schickt Sortiment, Öffnungszeiten, Kartenstände, Bestellstatus und
  Medien hoch;
- fällt die Box aus, nimmt die VM weiter Bestellungen an. Fällt die VM aus, arbeitet die Verwaltung
  weiter.

**Design (verbindlich für alle Bausteine):**
[docs/konzepte/oeffentlicher-server-vm.md](../../../docs/konzepte/oeffentlicher-server-vm.md). Wer
baut, liest es ganz. Die Abschnittsnummern unten (§) beziehen sich darauf.

Stufe 1 = dieser Task: Sortiment, Öffnungszeiten, Kunden-App vollständig, Medien für Meta. Stufe 2
(Rest der Kundenkarte) und Stufe 3 (Partnerportal, Optionen in §12) sind eigene Tasks. Bis dahin
antwortet die VM für `/api/extern/partner/*` mit `503 noch_nicht_verfuegbar`.

## Regeln für alle Bausteine

- Öffentliches Repo: nur synthetische Daten. Keine IP-Adressen, Hostnamen der Geräte des Inhabers,
  Schlüssel oder Tokens in Code, Tests, Doku oder PR-Texten.
- Der Vertrag der Apps (`libs/shared/extern-client`, `apps/bakery-app`, `apps/bakery-partner`) bleibt
  unverändert (§1.3). Ein Test darf nicht angepasst werden, nur weil er jetzt gegen die VM läuft.
- Jede Formel genau einmal in `*.core.js` (`validateAppOrder`, `composeStand`, Schemas des Abgleichs).
- Alles, was von der VM kommt, ist auf der Box eine **unsichere Eingabe** (§4.6, §9).
- Keine Kundendaten in Logs, Audit oder Fehlermeldungen.
- Keine neuen npm-Abhängigkeiten (Ed25519, SHA-256 und `fetch` kommen aus Node).
- Dateien gehören genau einem Baustein (Tabelle unten). Wer eine fremde Datei braucht, spricht das im PR
  an.

## Bausteine

T1 zuerst. Danach laufen T2, T3a, T4 und T5 parallel. T3b kommt nach T3a, T2 und T5 (nur T3b ändert
`app.ts`). T6 zuletzt.

### T1 - Vertrag (klein, zuerst)

Dateien: `apps/bakery-api/src/services/extern-sync.core.js` (neu) + Typen (`extern-sync.types.ts`),
`apps/bakery-api/src/services/kundenkarte.core.js`, Tests dazu, `docs/api/extern-sync.md` (neu).

- Schemas und Prüffunktionen für **jede** Nachricht des Abgleichs in beide Richtungen (§4.3–4.8, §6):
  `hallo`, Snapshots `sortiment|zeiten|kundenkarte`, Karten neu/Quittung/Zustand/Register,
  Bestellungen neu/Quittung/Status, Stand-Listen, Medien (Anlegen, Teil, Fertig). Unbekannte Felder werden
  verworfen; Listen ≤ 200; Texte mit Längengrenzen.
- `version(obj)` = SHA-256 über kanonisches JSON; `signaturText(...)` für Anfrage (mit
  `X-Bakery-Inhalt`) und Antwort (mit Instanz) (§4.2), Konstanten (Zeitfenster 300 s, Nonce-Aufbewahrung
  `Zeit + 360 s`, Grenzen).
- Bestellungen über Systemgrenzen nur als `(instanz, uid)`; Status-Zeilen tragen zusätzlich
  `kartennummer` + `bestellId` (§4.6). Keine fortlaufende ID der VM im Vertrag.
- Rückfrage-Text im Status-Push: höchstens 500 Zeichen, keine Links (gleiche Regel wie
  `whatsapp-antworten.core.js` für Ausgangstexte, falls dort vorhanden; sonst neu im Vertrag).
- `kundenkarte.core.js`:
  - `composeStand(snapshot, zustand, heute)` liefert genau das heutige `KundenStandDto` ohne
    `kartennummer/qrSchluessel/stand`;
  - `zustandAusBuchungen(regeln, gutscheine, buchungen)` für die Box;
  - `kartenHerkunft(nr)` (`Z…` = Box);
  - `validateAppOrder` mit `code` je Fehler und Betriebsart `eingang`, die weiche Probleme sammelt
    statt abzubrechen und zusätzlich C1-, Bidi- und Null-Breite-Zeichen entfernt (§4.6). Das bisherige
    Verhalten (erster Fehler mit `field` + `message`) bleibt für die VM gleich.
  - `composeStand` setzt `stand` nie auf `null` (ohne Bestätigung der Box: `erstellt_at`).

Fertig, wenn:

- [x] Prüffunktionen weisen jede Feldverletzung ab (Tabellentests), `version()` ist unabhängig von der
      Reihenfolge der Schlüssel, Signatur-Text hat feste Testvektoren
- [x] `composeStand` ergibt für dieselben Daten dasselbe wie das heutige `KundenkarteService.stand()`
      (Vergleichstest mit der Box-DB im Test)
- [x] `validateAppOrder`: alle bisherigen Tests grün; neue Tests für Codes und Betriebsart `eingang`
- [x] `docs/api/extern-sync.md` beschreibt jeden Endpunkt mit Beispiel (synthetische Daten)

### T2 - App der VM

Dateien: `apps/bakery-api/src/vm/**`, `apps/bakery-api/migrations-vm/**`,
`routes/extern.routes.ts`, `routes/extern-kunde.routes.ts` (neu, Kopie des `kind`-Teils von
`kunden-app.routes.ts` gegen den Port; die alte Datei löscht T3b), `services/extern-auth.service.ts`,
`auth/audit.ts` (Port-Typ), `utils/result.ts` (neu; `preorders.service.ts` exportiert `Result`/`isFailure`
von dort weiter - nur diese eine Zeile), `build.mjs`, `project.json` (Ziele `bundle` → auch `vm.js`,
`serve-vm`).

- `createExternModule` mit Lieferanten für Sortiment/Öffnungszeiten und **Audit-Port** (§1.1, §1.2).
  Alle neuen Optionen sind **abwärtskompatibel**: fehlen sie, verhält sich der Router wie heute. T2
  ändert `app.ts` nicht.
- `extern-auth.service.ts` bekommt Sequelize-Instanz und die zwei Modelle übergeben (Vorgabe: wie heute
  aus `../models`, damit die Box unverändert läuft).
- `extern-kunde.routes.ts` gegen den Port `KundeStore` (§1.2). Umsetzung `src/vm/kunde.store.ts`:
  - Karten mit Zufalls-QR-Schlüssel, nie `Z…`, `user_agent` leer (§3);
  - Bestellungen mit `uid` (128 Bit) und den Grenzen aus §5.4 (`BEGIN IMMEDIATE`);
  - `heute_nicht_online` (§5.3), `nicht_bereit` (§4.4).
- `vm_meta.instanz` beim Anlegen der DB (§4.2); jede Sync-Antwort trägt und signiert sie.
- `src/vm/sync.routes.ts` (§4): Signatur, Zeit und Nonce **nur aus Kopfzeilen**, erst danach den Körper
  als Strom lesen und gegen `X-Bakery-Inhalt` prüfen (§4.2); Antwortsignatur; alle Endpunkte aus §4.3;
  Status-Zeilen nur bei passender `instanz` + `uid` + `kartennummer` + `bestellId`; `box-neu.pub` nur
  bis `box-neu.bis`.
- `src/vm/medien.ts` (VM-Teil von §6: Teile als Strom auf die Platte, TTL 1 h),
  `src/vm/aufraeumen.ts` (§7, `secure_delete`, wöchentliches `VACUUM`).
- JWT-Geheimnis aus `$CREDENTIALS_DIRECTORY/jwt-secret` als Text (base64url, ≥ 32 Zeichen).
- `vm.js --migrieren` (nur Migrationen, dann Ende) für das Deploy-Skript.
- Partner → `503 noch_nicht_verfuegbar`. CORS nur mit `VM_DEV_CORS` (Entwicklung), sonst keine
  `Access-Control-*`-Kopfzeilen.
- `build.mjs`: `vm.js` + Prüfung der Positivliste über die esbuild-Metadatei (§1.1). **Zuerst prüfen**
  (Annahme §2.1), ob Sequelize mit `dialectModule` bündelbar ist. Sonst bleiben die reinen JS-Pakete
  extern und T4 nimmt sie ins Paket auf; das im PR sagen.

Fertig, wenn:

- [x] Der ganze Kundenvertrag aus `docs/api/extern.md` läuft gegen `createVmApp()` (Kopien der heutigen
      Box-Tests für `kunde`/`oeffentlich`, unverändert in ihren Erwartungen; die Box-Originale löschte T3b;
      `vmApp.test.ts` + `vmKunde.test.ts` decken sie ab)
- [x] Sync: falsche/abgelaufene Signatur, doppelte Nonce → 401, **ohne** dass der Körper gelesen wurde;
      falscher `X-Bakery-Inhalt` → 400; Antwort jeder Sync-Route signiert mit Instanz; Körper > 1 MiB → 413;
      Listen > 200 → 400; Status mit fremder `instanz` oder unpassender `kartennummer`/`bestellId` →
      `abweichend`
- [x] Löschfristen aus §7 mit gestellter Uhr getestet, inklusive „Name/Telefon weg nach Quittung“
- [x] `vm.js` enthält nur Dateien der Positivliste; ein absichtlich falscher Import bricht den Build ab
- [x] Die VM-App öffnet keine ausgehende Verbindung (Test: `fetch`/`http.request` im Testprozess
      überwacht, null Aufrufe)
- [x] Box-Tests (`nx test bakery-api`) laufen unverändert grün (abwärtskompatible Optionen)

### T3a - Box: Abgleich

Dateien: `services/extern-sync/**` (neu), Migration `migrations/2027…-extern-sync.js`,
`db/migrations.ts`, `services/eingang.service.ts`, `config/env.ts`, `deploy/scripts/install.sh`
(Schlüsselpaar der Box, `--extern-sync-neu`), `deploy/scripts/backup.sh` (Ausschluss
`extern-sync.key`) samt Test in `deploy/tests/run-tests.sh`, `deploy/bakery.env.example`.

- Takt und HTTP-Client nach §4.3. Die Box gibt nichts weiter, dessen Antwortsignatur nicht stimmt;
  angenommen werden `extern-vm.pub` und optional `extern-vm-neu.pub` (§2.6).
- Instanz merken; Instanzwechsel nach §4.6 (alte Status verwerfen, `extern_sync_gesendet` der alten
  Instanz löschen, Karten neu registrieren, Telegram-Hinweis). Register höchstens einmal je Stunde.
- Karten abholen und hochschicken (§4.5): Kandidaten, Hash-Vergleich mit `extern_sync_gesendet`,
  Vollabgleich 03:15, Register, Deckel.
- **Zeilen vor dem Senden prüfen (Review T1):** jede Zeile mit `pruefeKartenZeile`/`pruefeStatusZeile`/
  `pruefeRegisterZeile`, Snapshot-Einträge mit `pruefeProdukt`/`pruefeStempelregel`/`pruefeGutschein` vor
  der `version`; kaputte Zeilen auslassen und melden, nie die ganze Anfrage blockieren. Rückfrage-Text
  schon bei der Eingabe und vor dem Senden mit `validateRueckfrage` prüfen (Links, `\r`, Formatzeichen;
  `eingang.service` erlaubt heute Links in `appRueckfrage`). Schlüssel nur über `ladeSchluessel`,
  Antworten mit `pruefeAntwort`, frische Nonce je Anfrage.
- Bestellungen: `ingestVonVm` ersetzt `ingestApp` (§4.6), hart/weich, Sicherheitsdeckel 100,
  `vm_bestellung = <instanz>:<uid>`. `appOrderDto()` wird aus `appOrdersOf` ausgelagert. Status
  hochschicken mit `kartennummer` + `bestellId`; Kandidaten über `eingang_entries.updated_at` und
  `preorder_id` → `preorders.updated_at`; Löschung bei der Anonymisierung.
- Exportiert `startExternSync(deps)` und `externSyncJetzt()`; einhängen in `app.ts` macht T3b.
- `EXTERN_BASIS_URL` ist Pflicht, wenn `EXTERN_SYNC=an` (§8.1).

Fertig, wenn:

- [x] Integrationstest mit echtem `createVmApp()` (T2 liefert ihn; bis dahin eine Attrappe nach dem
      T1-Vertrag, `tests/helpers/fakeVmSync.ts` - gegen `createVmApp()` tauschen, sobald T2 auf main liegt): Karte abholen; Bestellung → Eingang → Übernehmen → Status; Rückfrage; Verwerfen
- [x] **Instanzwechsel:** VM-DB löschen → neue Instanz → kein alter Status geht hoch, Karten werden neu
      registriert; eine neue Bestellung mit derselben VM-`id` wie eine alte bekommt nie deren Status
- [x] Verlorene Quittung erzeugt keinen zweiten Eintrag. Eine harte ungültige Bestellung landet nicht
      im Eingang, eine weiche mit `attention`. Eine falsche Antwortsignatur übernimmt nichts
- [x] Die Deckel (500/2000 Karten, 100 offene, Register 1/h) greifen, ohne Werte im Log
- [x] `backup.sh` sichert `extern-sync.key` nicht (Test)
- [x] `EXTERN_SYNC` aus: keine einzige ausgehende Anfrage
- [x] Migration up/down nach TASK-107, Baseline-Test aktualisiert

### T3b - Box: Theke, Umbau, Anzeige

Dateien: `app.ts` (**nur T3b**), `services/kundenkarte.service.ts`, `routes/kundenkarten.routes.ts`
(neu, Theke/Inhaber aus `kunden-app.routes.ts`), `routes/kunden-app.routes.ts` (löschen) und ihre Tests
(umziehen bzw. löschen, wo T2 Kopien hat), `routes/extern-sync.routes.ts` (neu), Verwaltung
(`app/admin/kundenkarte/einstellungen`, Hinweis auf „Heute“), `deploy/scripts/health.sh`.

- `app.ts` baut den `KundenkarteService` **selbst** (ohne `ExternAuthService`); erst danach fällt die
  Kontoart `kunde` aus `createExternModule` weg (§1.4), sonst antwortet `/api/kundenkarten` mit 503.
- `karteStatus` stößt einen Abgleich an statt `revokeAccountSessions`; `scan` prüft mit
  `qr_schluessel`. Unbekannte Karte → sofort Karten abholen (höchstens alle 10 s), dann noch einmal
  prüfen.
- Aus `app.ts` entfernen: Kontoart `kunde`, Medien-Router-Option (nach T5), `register/login/stand`.
- `startExternSync` aus T3a einhängen; Status-API, Kachel, Hinweis „Heute“, `health.sh`-Prüfung
  `extern-sync` (§8.3).

Fertig, wenn:

- [x] Theke-Tests grün gegen `kundenkarten.routes.ts`; `/api/kundenkarten/*` antwortet nie 503
      `not_ready`; `kunden-app.routes.ts` gibt es nicht mehr
- [x] Integrationstest: Karte von der VM → Theke-Scan mit `qr_schluessel`; Sperren auf der Box beendet
      nach dem Abgleich die Sitzungen auf der VM
- [x] `health.sh` meldet GESTÖRT bei altem `extern-sync.ok`, ohne Werte im Log
- [x] `EXTERN_SYNC` aus: Verwaltung unverändert

Umgesetzt (PR T3b): `routes/kundenkarten.routes.ts`, `routes/extern-sync.routes.ts` (GET `status` auch für verkauf,
nur ohne Details; POST `jetzt`), Kachel `ExternSyncKachel`, Hinweis `ExternSyncHinweis` auf „Heute“, `health.sh`
`extern-sync` (Standard in `HEALTH_CHECKS`, übersprungen ohne `EXTERN_SYNC=an`), `extern-medien.ts` über den
gemeinsamen `SyncClient` (Instanz gepinnt). Start/Stop des Abgleichs über `app.locals.externSyncStart/Stop` in `server.ts`.
Offen für T6: Abgleich nach „Übernehmen/Rückfrage/Verwerfen“ anstoßen (bisher nur der Takt, 60 s).

### T4 - Betrieb der VM

Dateien: `deploy/relay/Caddyfile`, `deploy/relay/cloud-init.yaml`, `deploy/extern-vm/**` (neu:
`vm-einrichten.sh`, `vm-deploy.sh`, `bakery-extern-installieren`, `bakery-extern.service`,
journald-Drop-in), `.github/workflows/ci.yml` (Job `extern-vm-paket`, `test-caddy` erweitert),
`deploy/tests/**`, `docs/runbook.md` §7.1.

- Caddy nach §2.4: Admin-API als Unix-Socket `0600` (kein `localhost:2019`), `cert_issuer` nur Let's
  Encrypt, kein `request_body` und kein CORS auf Site-Ebene; `/api/extern/*` mit CORS (nur Caddy),
  `/api/sync/v1/*` ohne CORS, Körpergrenzen je Pfad, 502/503/504 → 503 mit `Retry-After` (CORS nur
  für `/api/extern/*`), Positivliste für beide Pfade. Die Caddyfile bleibt Byte für Byte in
  `cloud-init.yaml`. `relay-selbsttest` prüft, dass `127.0.0.1:2019` zu ist.
- Ziel-OS **Ubuntu 26.04 LTS** (x86_64), soll auch auf Debian 13 laufen. Node aus NodeSource
  (`nodistro`) mit festem Schlüssel-Fingerabdruck. **Annahmen:** der Fingerabdruck ist noch offen (gegen
  den Schlüssel auf der Box prüfen); NodeSource-Pakete laufen auf Ubuntu 26.04 - beides im PR sagen.
  Unit nach §2.3, `IPAddressDeny=any`.
- `vm-einrichten.sh`:
  - idempotent;
  - erzeugt JWT-Geheimnis und Schlüsselpaar der VM auf der VM und gibt nur den öffentlichen Schlüssel
    aus;
  - nimmt den öffentlichen Schlüssel der Box als Argument.
- `vm-deploy.sh` (Mac): Paket aus CI per `gh run download`, Prüfsumme, SSH mit der `known_hosts` aus
  `vm-check.sh`, Release-Ordner; dann nach §2.2: Dienst stoppen, `VACUUM INTO` als Dienstbenutzer,
  Migration **nur als Dienstbenutzer**, starten, `/gesund`; grün → Kopie sofort löschen, rot → Kopie und
  voriges Release zurück, dann Kopie löschen. `--rollback` (nur Code).
- Runbook: §7.1 um den Betrieb ergänzen und ein Abschnitt **„VM neu aufbauen“** nach Design §2.6
  (neue Schlüssel, `extern-vm-neu.pub`, CAA ohne `accounturi`, Instanzwechsel).
- CI `extern-vm-paket`: linux-x64-Paket mit `sqlite3` aus CI, `SHA256SUMS`, Rauchtest (§2.2).

Fertig, wenn:

- [x] `bash deploy/tests/run-tests.sh` prüft die neue Caddyfile mit echtem Caddy (alle Fälle aus §10
      „Deploy“) und die Einbettung in `cloud-init.yaml`
- [x] `vm-deploy.sh` bricht bei falscher Prüfsumme ab und rollt bei roter `/gesund` zurück (gegen eine
      Attrappe getestet); nach grünem Deploy gibt es keine DB-Kopie mehr, `-wal`/`-shm` gehören dem
      Dienstbenutzer
- [x] `caddy adapt` der neuen Caddyfile: `admin.listen` ist der Socket, nur ein ACME-Aussteller (Let's
      Encrypt)
- [ ] CI-Paket startet im Rauchtest; es wird nichts aus dem Netz nachgeladen
      (Job `extern-vm-paket`, `paket-bauen.sh` und `paket-rauchtest.sh` sind gebaut und lokal mit einer
      Attrappe von `vm.js` geprüft; der echte Lauf, auch `--ohne-netz`, geht erst mit T2 auf `main`)
- [x] Runbook §7.1 hat die Schritte des Inhabers (unten) mit genauen Befehlen

### T5 - Medien über die VM

Dateien: `services/extern-medien.ts`, `services/beitraege.service.ts`,
`services/beitraege-meta.adapter.ts`, ihre Tests, `docs/api/beitraege-kanaele.md`. Der VM-Teil
(`src/vm/medien.ts`) gehört T2; die Schnittstelle legt T1 fest.

- `medienBereitstellen(beitrag)` läuft **direkt vor** dem Adapter (im Schritt Veröffentlichen, nicht bei
  der Freigabe): Teile zu 4 MiB, gleicher SHA-256 nur einmal. Die Box prüft das URL-Präfix und gibt nur
  fertige URLs an den Adapter. `DELETE`, **sobald Meta die Datei hat** (Instagram-Container `FINISHED`,
  Facebook-Video-ID) und bei endgültigem Fehler (§6). `EXTERN_MEDIEN_SECRET` fällt weg. Die
  Medien-Router-Option in `app.ts` entfernt T3b.

Fertig, wenn:

- [x] Instagram-Bild, -Story und Facebook-Video bekommen URLs der VM (Adapter-Tests mit Attrappe)
- [x] Upload-Zeit zählt nicht ins Adapter-Budget von 90 s
- [x] `DELETE` kommt direkt nach `FINISHED` bzw. Video-ID (Test mit Attrappe), nicht erst nach dem
      Veröffentlichen
- [x] Abbruch mitten im Upload wird beim nächsten Versuch fortgesetzt

### T6 - Ende zu Ende und Doku (zuletzt)

Dateien: Playwright-Suite unter `apps-e2e/`, `docs/api/extern.md`, `docs/apps/extern.md`,
`docs/domains/kundenkarte.md`, `docs/development.md` (lokales Zusammenspiel).

Fertig, wenn:

- [x] Lokal nach §10 „Ende zu Ende“: Karte → bestellen → Verwaltung „Übernehmen“ → App „bestätigt“;
      Box gestoppt → Bestellung für morgen geht, für heute `heute_nicht_online` → Box an → Eintrag kommt
      (`apps-e2e/`, `npx nx e2e apps-e2e`, CI-Job `test-e2e-extern`, etwa 1,5 min)
- [x] Die Doku beschreibt die API der VM, nicht mehr die der Box

## Schritte des Inhabers (nach dem Merge, je mit seinem OK)

1. Box: `deploy.sh` mit dem neuen Stand, danach `sudo /opt/bakery/bin/install.sh`. Es erzeugt
   `/etc/bakery/extern-sync.key` und gibt den öffentlichen Schlüssel aus.
2. Mac: `bash deploy/extern-vm/vm-einrichten.sh <vm> <öffentlicher Schlüssel der Box>`. Den
   ausgegebenen öffentlichen Schlüssel der VM auf der Box nach `/etc/bakery/extern-vm.pub` legen.
3. Mac: `bash deploy/extern-vm/vm-deploy.sh --run <CI-Lauf>` (Paket aus CI).
4. Box: in `bakery.env` `EXTERN_SYNC=an`, `EXTERN_VM_URL=https://api.xn--bckerei-heusser-0kb.de` und
   `EXTERN_BASIS_URL=https://api.xn--bckerei-heusser-0kb.de` (ohne sie startet der Abgleich nicht)
   eintragen, API neu starten. In der Verwaltung prüfen, dass die Kachel „Online-Bestellungen“ einen Abgleich
   zeigt. `HEALTH_CHECKS` um `extern-sync` ergänzen.
5. Prüfen: `SELECT COUNT(*) FROM kunden_karten` auf der Box war vor dem Rollout 0 (Annahme §3.1).
6. GitHub: Repository-Variable `EXTERN_API_URL=https://api.xn--bckerei-heusser-0kb.de` setzen, Pages-Workflow
   neu laufen lassen (Apps und CSP bekommen die Adresse zur Bauzeit).
7. Testbestellung von einem fremden Handy: Karte anlegen, bestellen, an der Theke übernehmen, Status in
   der App.
8. STRATO: CAA-Eintrag `0 issue "letsencrypt.org"` (ohne `accounturi`, Design §2.6), 2FA. Datenschutzerklärung (PR #278) nach
   §7 „Was die Datenschutzerklärung dazu sagen muss“.

## Entscheidungen und offene Fragen

Vom Inhaber übernommen (2026-12-21): Takt 1 min; Heute-Bestellungen ablehnen, wenn die Box 15 min still
ist; keine Bestellungen bei Sortiment älter als 7 Tage; ungenutzte Karten nach 24 Monaten löschen
(Stufe 2). Offen (Design §13): Alarm von der VM aus (heute: nein); Partnerportal Option A–D; Node 24;
CAA-Eintrag ohne `accounturi`.

## Fertig, wenn (gesamt)

- [ ] T1, T2, T3a, T3b, T4, T5, T6 gemergt, CI grün
- [ ] Schritte 1–7 des Inhabers erledigt, Testbestellung kam in den Eingang und der Status in der App
- [ ] `health.sh` meldet `extern-sync` ok. Die VM schreibt keine Personendaten ins Journal (Stichprobe
      `journalctl -u bakery-extern` nach der Testbestellung)
