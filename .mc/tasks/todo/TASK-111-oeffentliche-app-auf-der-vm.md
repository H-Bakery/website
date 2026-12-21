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

T1 zuerst. Danach laufen T2, T3, T4 und T5 parallel, T6 zuletzt.

### T1 - Vertrag (klein, zuerst)

Dateien: `apps/bakery-api/src/services/extern-sync.core.js` (neu) + Typen (`extern-sync.types.ts`),
`apps/bakery-api/src/services/kundenkarte.core.js`, Tests dazu, `docs/api/extern-sync.md` (neu).

- Schemas und Prüffunktionen für **jede** Nachricht des Abgleichs in beide Richtungen (§4.3–4.8, §6):
  `hallo`, Snapshots `sortiment|zeiten|kundenkarte`, Karten neu/Quittung/Zustand/Register,
  Bestellungen neu/Quittung/Status, Stand-Listen, Medien (Anlegen, Teil, Fertig). Unbekannte Felder werden
  verworfen; Listen ≤ 200; Texte mit Längengrenzen.
- `version(obj)` = SHA-256 über kanonisches JSON; `signaturText(...)` für Anfrage und Antwort (§4.2),
  Konstanten (Zeitfenster 300 s, Nonce 10 min, Grenzen).
- `kundenkarte.core.js`:
  - `composeStand(snapshot, zustand, heute)` liefert genau das heutige `KundenStandDto` ohne
    `kartennummer/qrSchluessel/stand`;
  - `zustandAusBuchungen(regeln, gutscheine, buchungen)` für die Box;
  - `kartenHerkunft(nr)` (`Z…` = Box);
  - `validateAppOrder` mit `code` je Fehler und Betriebsart `eingang`, die weiche Probleme sammelt
    statt abzubrechen (§4.6). Das bisherige Verhalten (erster Fehler mit `field` + `message`) bleibt
    für die VM gleich.

Fertig, wenn:

- [ ] Prüffunktionen weisen jede Feldverletzung ab (Tabellentests), `version()` ist unabhängig von der
      Reihenfolge der Schlüssel, Signatur-Text hat feste Testvektoren
- [ ] `composeStand` ergibt für dieselben Daten dasselbe wie das heutige `KundenkarteService.stand()`
      (Vergleichstest mit der Box-DB im Test)
- [ ] `validateAppOrder`: alle bisherigen Tests grün; neue Tests für Codes und Betriebsart `eingang`
- [ ] `docs/api/extern-sync.md` beschreibt jeden Endpunkt mit Beispiel (synthetische Daten)

### T2 - App der VM

Dateien: `apps/bakery-api/src/vm/**`, `apps/bakery-api/migrations-vm/**`,
`routes/extern.routes.ts`, `routes/extern-kunde.routes.ts` (neu, aus `kunden-app.routes.ts`
herausgelöst), `services/extern-auth.service.ts` (nur Importe), `build.mjs`, `project.json` (Ziele
`bundle` → auch `vm.js`, `serve-vm`).

- `createExternModule` mit Lieferanten für Sortiment/Öffnungszeiten (§1.2). Die Box behält ihn nur für
  `partner`.
- `extern-kunde.routes.ts` gegen den Port `KundeStore` (§1.2). Umsetzung `src/vm/kunde.store.ts`:
  - Karten mit Zufalls-QR-Schlüssel, nie `Z…`, `user_agent` leer (§3);
  - Bestellungen mit den Grenzen aus §5.4 (`BEGIN IMMEDIATE`);
  - `heute_nicht_online` (§5.3), `nicht_bereit` (§4.4).
- `src/vm/sync.routes.ts` (§4): Signatur vor dem Lesen des Körpers, Nonce-Tabelle, Antwortsignatur,
  alle Endpunkte aus §4.3, Prüfung mit T1.
- `src/vm/medien.ts` (VM-Teil von §6), `src/vm/aufraeumen.ts` (§7, `secure_delete`, wöchentliches
  `VACUUM`).
- Partner → `503 noch_nicht_verfuegbar`. CORS nur mit `VM_DEV_CORS` (Entwicklung), sonst keine
  `Access-Control-*`-Kopfzeilen.
- `build.mjs`: `vm.js` + Prüfung der Positivliste über die esbuild-Metadatei (§1.1). **Zuerst prüfen**
  (Annahme §2.1), ob Sequelize mit `dialectModule` bündelbar ist. Sonst bleiben die reinen JS-Pakete
  extern und T4 nimmt sie ins Paket auf; das im PR sagen.

Fertig, wenn:

- [ ] Der ganze Kundenvertrag aus `docs/api/extern.md` läuft gegen `createVmApp()` (die heutigen
      Box-Tests für `kunde`/`oeffentlich` sind umgezogen und unverändert in ihren Erwartungen)
- [ ] Sync: falsche/abgelaufene Signatur, doppelte Nonce → 401; Antwort jeder Sync-Route signiert;
      Körper > 1 MiB → 413; Listen > 200 → 400
- [ ] Löschfristen aus §7 mit gestellter Uhr getestet, inklusive „Name/Telefon weg nach Quittung“
- [ ] `vm.js` enthält nur Dateien der Positivliste; ein absichtlich falscher Import bricht den Build ab
- [ ] Die VM-App öffnet keine ausgehende Verbindung (Test: `fetch`/`http.request` im Testprozess
      überwacht, null Aufrufe)

### T3 - Box: Abgleich, Eingang, Theke, Verwaltung

Dateien: `services/extern-sync/**` (neu), Migration `migrations/2027…-extern-sync.js`,
`services/eingang.service.ts`, `services/kundenkarte.service.ts`, `routes/kundenkarten.routes.ts`
(Theke/Inhaber, aus `kunden-app.routes.ts`), `routes/extern-sync.routes.ts` (neu), `app.ts`,
`config/env.ts`, `db/migrations.ts`, Verwaltung (`app/admin/kundenkarte/einstellungen`, Hinweis auf
„Heute“), `deploy/scripts/health.sh`, `deploy/bakery.env.example`, `deploy/scripts/install.sh`
(Schlüsselpaar der Box erzeugen).

- Takt nach §4.3 mit HTTP-Client nach §4.3. Die Box gibt nichts weiter, dessen Antwortsignatur nicht
  stimmt.
- Karten abholen und hochschicken (§4.5): Kandidaten, Hash-Vergleich mit `extern_sync_gesendet`,
  Vollabgleich 03:15, Register, Deckel.
- Bestellungen: `ingestVonVm` ersetzt `ingestApp` (§4.6), hart/weich, Sicherheitsdeckel 100,
  `vm_bestellung_id`. `appOrderDto()` wird aus `appOrdersOf` ausgelagert. Status hochschicken, auch
  Löschung bei der Anonymisierung.
- Theke: Prüfcode mit `qr_schluessel`. Unbekannte Karte → sofort Karten abholen (höchstens alle 10 s),
  dann noch einmal prüfen.
- Entfernen: Kontoart `kunde` und `/oeffentlich/*` der Box, `register/login/stand` (§8.4).
- Status-API, Kachel, Hinweis „Heute“, `health.sh`-Prüfung `extern-sync` (§8.3).

Fertig, wenn:

- [ ] Integrationstest mit echtem `createVmApp()` (T2 liefert ihn; bis dahin eine Attrappe nach dem
      T1-Vertrag): Karte → Theke-Scan; Bestellung → Eingang → Übernehmen → Status; Rückfrage; Verwerfen;
      Sperren beendet Sitzungen auf der VM
- [ ] Verlorene Quittung erzeugt keinen zweiten Eintrag. Eine harte ungültige Bestellung landet nicht
      im Eingang, eine weiche mit `attention`. Eine falsche Antwortsignatur übernimmt nichts
- [ ] Die Deckel (500/2000 Karten, 100 offene) greifen, `health.sh` meldet GESTÖRT, ohne Werte im Log
- [ ] `EXTERN_SYNC` aus: keine einzige ausgehende Anfrage, Verwaltung unverändert
- [ ] Migration up/down nach TASK-107, Baseline-Test aktualisiert

### T4 - Betrieb der VM

Dateien: `deploy/relay/Caddyfile`, `deploy/relay/cloud-init.yaml`, `deploy/extern-vm/**` (neu:
`vm-einrichten.sh`, `vm-deploy.sh`, `bakery-extern-installieren`, `bakery-extern.service`,
journald-Drop-in), `.github/workflows/ci.yml` (Job `extern-vm-paket`, `test-caddy` erweitert),
`deploy/tests/**`, `docs/runbook.md` §7.1.

- Caddy nach §2.4: `/api/extern/*` mit CORS (nur Caddy), `/api/sync/v1/*` ohne CORS, Körpergrenzen je
  Pfad, 502/503/504 → 503 mit `Retry-After` und CORS, Positivliste für beide Pfade. Die Caddyfile
  bleibt Byte für Byte in `cloud-init.yaml`.
- Node aus NodeSource mit festem Schlüssel-Fingerabdruck. **Annahme:** der Fingerabdruck ist noch
  offen; ihn gegen den Schlüssel auf der Box prüfen und das im PR sagen. Unit nach §2.3,
  `IPAddressDeny=any`.
- `vm-einrichten.sh`:
  - idempotent;
  - erzeugt JWT-Geheimnis und Schlüsselpaar der VM auf der VM und gibt nur den öffentlichen Schlüssel
    aus;
  - nimmt den öffentlichen Schlüssel der Box als Argument.
- `vm-deploy.sh` (Mac): Paket aus CI per `gh run download`, Prüfsumme, SSH mit der `known_hosts` aus
  `vm-check.sh`, Release-Ordner, Migration mit DB-Kopie vorher, `/gesund`, Rollback, `--rollback`.
- CI `extern-vm-paket`: linux-x64-Paket mit `sqlite3` aus CI, `SHA256SUMS`, Rauchtest (§2.2).

Fertig, wenn:

- [ ] `bash deploy/tests/run-tests.sh` prüft die neue Caddyfile mit echtem Caddy (alle Fälle aus §10
      „Deploy“) und die Einbettung in `cloud-init.yaml`
- [ ] `vm-deploy.sh` bricht bei falscher Prüfsumme ab und rollt bei roter `/gesund` zurück (gegen eine
      Attrappe getestet)
- [ ] CI-Paket startet im Rauchtest; es wird nichts aus dem Netz nachgeladen
- [ ] Runbook §7.1 hat die Schritte des Inhabers (unten) mit genauen Befehlen

### T5 - Medien über die VM

Dateien: `services/extern-medien.ts`, `services/beitraege.service.ts`,
`services/beitraege-meta.adapter.ts`, ihre Tests, `docs/api/beitraege-kanaele.md`. Der VM-Teil
(`src/vm/medien.ts`) gehört T2; die Schnittstelle legt T1 fest.

- `medienBereitstellen(beitrag)` läuft vor dem Adapter: Teile zu 4 MiB, gleicher SHA-256 nur einmal.
  Die Box prüft das URL-Präfix und gibt nur fertige URLs an den Adapter. `DELETE`, wenn der Beitrag
  fertig ist (§6). `EXTERN_MEDIEN_SECRET` fällt weg.

Fertig, wenn:

- [ ] Instagram-Bild, -Story und Facebook-Video bekommen URLs der VM (Adapter-Tests mit Attrappe)
- [ ] Upload-Zeit zählt nicht ins Adapter-Budget von 90 s
- [ ] Abbruch mitten im Upload wird beim nächsten Versuch fortgesetzt

### T6 - Ende zu Ende und Doku (zuletzt)

Dateien: Playwright-Suite unter `apps-e2e/`, `docs/api/extern.md`, `docs/apps/extern.md`,
`docs/domains/kundenkarte.md`, `docs/development.md` (lokales Zusammenspiel).

Fertig, wenn:

- [ ] Lokal nach §10 „Ende zu Ende“: Karte → bestellen → Verwaltung „Übernehmen“ → App „bestätigt“;
      Box gestoppt → Bestellung für morgen geht, für heute `heute_nicht_online` → Box an → Eintrag kommt
- [ ] Die Doku beschreibt die API der VM, nicht mehr die der Box

## Schritte des Inhabers (nach dem Merge, je mit seinem OK)

1. Box: `deploy.sh` mit dem neuen Stand. `install.sh` erzeugt `/etc/bakery/extern-sync.key` und gibt
   den öffentlichen Schlüssel aus.
2. Mac: `bash deploy/extern-vm/vm-einrichten.sh <vm> <öffentlicher Schlüssel der Box>`. Den
   ausgegebenen öffentlichen Schlüssel der VM auf der Box nach `/etc/bakery/extern-vm.pub` legen.
3. Mac: `bash deploy/extern-vm/vm-deploy.sh --run <CI-Lauf>` (Paket aus CI).
4. Box: in `bakery.env` `EXTERN_SYNC=an`, `EXTERN_VM_URL=https://api.xn--bckerei-heusser-0kb.de` eintragen,
   API neu starten. In der Verwaltung prüfen, dass die Kachel „Online-Bestellungen“ einen Abgleich
   zeigt. `HEALTH_CHECKS` um `extern-sync` ergänzen.
5. Prüfen: `SELECT COUNT(*) FROM kunden_karten` auf der Box war vor dem Rollout 0 (Annahme §3.1).
6. GitHub: Repository-Variable `EXTERN_API_URL=https://api.xn--bckerei-heusser-0kb.de` setzen, Pages-Workflow
   neu laufen lassen (Apps und CSP bekommen die Adresse zur Bauzeit).
7. Testbestellung von einem fremden Handy: Karte anlegen, bestellen, an der Theke übernehmen, Status in
   der App.
8. STRATO: CAA-Eintrag (nur Let's Encrypt, `accounturi`), 2FA. Datenschutzerklärung (PR #278) nach
   §7 „Was die Datenschutzerklärung dazu sagen muss“.

## Offene Fragen an den Inhaber

Mit Vorgabe, siehe Design §13: Takt 1 min; Heute-Bestellungen ablehnen, wenn die Box 15 min still ist;
Alarm von der VM aus (heute: nein); Sortiment-Höchstalter 7 Tage; Löschfrist ungenutzter Karten;
Partnerportal Option A–D; Node 24; CAA-Eintrag.

## Fertig, wenn (gesamt)

- [ ] T1–T6 gemergt, CI grün
- [ ] Schritte 1–7 des Inhabers erledigt, Testbestellung kam in den Eingang und der Status in der App
- [ ] `health.sh` meldet `extern-sync` ok. Die VM schreibt keine Personendaten ins Journal (Stichprobe
      `journalctl -u bakery-extern` nach der Testbestellung)
