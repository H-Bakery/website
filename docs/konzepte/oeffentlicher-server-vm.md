# Öffentlicher Server: eigene App auf der VM, Abgleich nur von der Box aus (TASK-111)

**Stand:** Entwurf 2026-12-21, nichts gebaut. Auftrag und Bauschritte:
[TASK-111](../../.mc/tasks/todo/TASK-111-oeffentliche-app-auf-der-vm.md). Grundeinrichtung der VM:
[TASK-110](../../.mc/tasks/todo/TASK-110-oeffentlicher-server-hetzner.md), [runbook.md §7.1](../runbook.md).
Heutige öffentliche API (läuft noch in der Box-API, nie eingeschaltet): [api/extern.md](../api/extern.md).

Wo dieses Dokument etwas annimmt, das nicht im Code geprüft werden konnte, steht **Annahme**.

## Worum es geht

Kunden-App (`/app/`) und Partnerportal (`/partner/`) liegen statisch auf GitHub Pages und brauchen
eine API unter `https://api.bäckerei-heusser.de/api/extern/*` (Punycode `api.xn--bckerei-heusser-0kb.de`). Die Box (Pi beim Inhaber zu Hause,
hinter NAT) darf aus dem Internet **nicht** erreichbar sein, auch nicht über einen Tunnel. Darum läuft
auf der Hetzner-VM eine **kleine eigene App mit eigenen Daten**. Die Box bleibt die Quelle der Wahrheit
und ruft die VM **nur ausgehend per HTTPS** auf:

```
Handy ── https ──> GitHub Pages (/app/, /partner/)           statische Seiten
Handy ── https ──> VM: Caddy ─> bakery-extern 127.0.0.1:5010  /api/extern/*   (öffentlich)
Box   ── https ──> VM: Caddy ─> bakery-extern 127.0.0.1:5010  /api/sync/v1/*  (nur mit Signatur der Box)
VM    ──  ✗  ──>   Box                                         gibt es nicht
```

- **Box holt ab:** neue Karten und neue Bestellungen. Bestellungen landen im **Eingang** der Verwaltung
  (wie beim WhatsApp-Eingang) und zählen erst nach „Übernehmen“.
- **Box schickt hoch:** Sortiment, Öffnungszeiten und Abholtage, Stempelkarten und Gutscheine, den Stand
  jeder Karte, den Status jeder Bestellung (mit Rückfrage-Text) und Medien für Meta.
- **Ausfälle:** Ist die Box ohne Strom oder Netz, nimmt die VM weiter Bestellungen an; sie warten dort.
  Ist die VM weg, arbeitet die Verwaltung zu Hause normal weiter.

## Entscheidungen auf einen Blick

| Thema            | Entscheidung                                                                                                                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Code             | **Kein neues Nx-Projekt:** zweiter Einstieg `apps/bakery-api/src/vm/main.ts` → Bündel `vm.js`. Die öffentliche API gibt es nur einmal (geteilte Router, Auth, `*.core.js`); eine Prüfung im Build hält Box-Code aus dem Bündel |
| Vertrag der Apps | **Unverändert:** dieselben Pfade, Felder und Fehlercodes. Kleine Bedeutungsänderungen sind in §1.3 aufgeführt                                                                                                                  |
| Laufzeit         | Node 22 LTS wie auf der Box (NodeSource, Schlüssel-Fingerabdruck fest), Sequelize + `sqlite3` wie auf der Box; das Paket wird in CI für linux-x64 gebaut und per Prüfsumme vom Mac aus eingespielt                             |
| Daten auf der VM | eigene SQLite-DB, **kein Backup**: alles außer noch nicht abgeholten Einträgen kann die Box neu hochschicken                                                                                                                   |
| Karten           | Neue Karten entstehen auf der VM. Den **QR-Schlüssel würfelt die VM je Karte** (es gibt kein gemeinsames Geheimnis mit der Box). Nummern mit `Z` am Anfang bleiben der Box vorbehalten                                         |
| Sitzungen        | eigenes JWT-Geheimnis der VM; Sperren auf der Box wirkt spätestens nach einem Abgleich                                                                                                                                         |
| Abgleich-Schutz  | **Ed25519-Signatur** jeder Anfrage der Box (die VM kennt nur den öffentlichen Schlüssel), Zeit ±5 min, Einmal-Nonce; jede Antwort der VM ist ebenfalls signiert (die Box kennt den öffentlichen Schlüssel der VM fest)         |
| Takt             | jede Minute (`EXTERN_SYNC_INTERVALL_S`, 15–3600 s), dazu sofort bei Bedarf                                                                                                                                                     |
| Vertrauen        | Alles von der VM ist **unsicher**. Die Box prüft es mit denselben Regeln noch einmal. Eine kompromittierte VM kann höchstens geprüfte Einträge in den Eingang und leere Karten anlegen, beides gedeckelt                       |
| CORS             | **nur in Caddy** (exakter Origin), die App setzt keine CORS-Kopfzeilen                                                                                                                                                         |
| Medien für Meta  | Die Box lädt vor dem Veröffentlichen in Teilen zu 4 MiB hoch. Die VM gibt einen zufälligen Link aus, der 24 h gilt                                                                                                             |
| Partnerportal    | bis Stufe 3 antwortet die VM `503 noch_nicht_verfuegbar`; Stufe 3 nur als Optionen (§12)                                                                                                                                       |
| KI               | nichts davon auf der VM                                                                                                                                                                                                        |

## Stufen

| Stufe | Umfang                                                                                                                                                                                  |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Sortiment, Öffnungszeiten, Kunden-App vollständig (Karte anlegen/anmelden, Karte mit Stempeln und Gutscheinen ansehen, vorbestellen, Bestellstatus), Medien-Links für Meta              |
| 2     | Rest der Kundenkarte: Karte an der Theke ausgeben (`Z…`), Hinweis „Box offline“ in der App, Löschfrist ungenutzter Karten, QR-Schlüssel-Wechsel als Knopf, Auswertung der VM-Ereignisse |
| 3     | Partnerportal - offen, siehe §12                                                                                                                                                        |

---

## 1. Wo der Code lebt

### 1.1 Ein Projekt, zwei Einstiege

`apps/bakery-api` bekommt einen zweiten Einstieg. `CLAUDE.md` verlangt „eine API“ und jede Formel genau
einmal. Ein eigenes Nx-Projekt müsste die Router und `*.core.js` quer über App-Grenzen importieren oder
eine große Auslagerung der Sequelize-Modelle in eine Lib erzwingen. Beides ist schlechter als ein
zweiter Einstieg im selben Projekt.

```
apps/bakery-api/
  src/vm/main.ts                 Start: Umgebung, DB, Migrationen, Server 127.0.0.1:5010
  src/vm/app.ts                  createVmApp(): /api/extern (geteilter Router) + /api/sync/v1 + /gesund
  src/vm/db/                     eigene Sequelize-Instanz, Modelle der VM, Umzug-Liste
  src/vm/kunde.store.ts          Speicher der Kontoart kunde auf der VM (Port aus 1.2)
  src/vm/sync.routes.ts          /api/sync/v1/* (Signaturprüfung, Abholen, Hochschicken)
  src/vm/medien.ts               Medien-Teile, Zusammensetzen, Auslieferung, Aufräumen
  src/vm/aufraeumen.ts           Löschfristen (§7), stündlich
  migrations-vm/*.js             Migrationen NUR der VM-Datenbank
  src/services/extern-sync.core.js   Vertrag: Schemas, Grenzen, Signatur-Text, Versionen (beide Seiten)
  src/services/extern-sync/      Abgleich-Dienst der Box (Takt, HTTP-Client, Abholen, Hochschicken)
```

`build.mjs` baut zusätzlich `dist/apps/bakery-api/bundle/vm.js`. **Prüfung im Build:** Aus der
esbuild-Metadatei wird gelesen, welche Quelldateien in `vm.js` stecken. Jede Datei außerhalb einer
Positivliste bricht den Build ab: `src/vm/**`, die geteilten Router und Dienste aus 1.2, die nötigen
`*.core.js`, `utils/http-error.ts`, die Modelle `ExternSession`/`ExternRefreshToken`. So gelangt weder
Code noch ein Konfigurationsname der Box auf die VM (hq, Meta-Token, Bank, Whisper, Verwaltung).

### 1.2 Was geteilt wird (eine Umsetzung)

| Datei                                          | Heute                                           | Künftig                                                                                                                                                            |
| ---------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `routes/extern.routes.ts` `createExternModule` | liest Öffnungszeiten selbst aus `AppSetting`    | bekommt `oeffentlich: { sortiment(), oeffnungszeiten() }` als Lieferanten (async); Kontoarten wie bisher. Die Box braucht ihn nur noch für `partner` (bis Stufe 3) |
| `services/extern-auth.service.ts`              | importiert `../models` (alle Modelle)           | importiert nur `ExternSession`, `ExternRefreshToken` und die Sequelize-Instanz. Sonst unverändert (15 min / 14 Tage, Rotation, Wiederverwendung)                   |
| `routes/kunden-app.routes.ts`                  | Kontoart `kunde` + Theke/Inhaber in einer Datei | **geteilt:** `routes/extern-kunde.routes.ts` (nur die Kontoart, gegen einen Port `KundeStore`) und `routes/kundenkarten.routes.ts` (Theke + Inhaber, nur Box)      |
| `services/kundenkarte.core.js`                 | Kartennummer, HOTP, `validateAppOrder`          | dazu `composeStand()` (Ansicht der Karte aus Regeln + Kartenzustand), `kartenHerkunft()` (`Z…` = Box), Fehlercodes in `validateAppOrder` (siehe §4.6)              |
| `services/extern-public.core.js`               | Positivliste Produkt/Öffnungszeiten             | unverändert, zusätzlich auf der VM beim Empfang des Snapshots angewendet (doppelte Positivliste)                                                                   |
| `services/whatsapp-antworten.core.js`          | `berlinParts`, `normalizeOpeningHours`          | unverändert genutzt                                                                                                                                                |

`KundeStore` (Port, in `extern-kunde.routes.ts` definiert):

```ts
interface KundeStore {
  register(): Promise<
    Result<{ kartennummer; geheimnis; qrSchluessel; sitzung }>
  >
  login(body: unknown): Promise<Result<{ kartennummer; qrSchluessel; sitzung }>>
  stand(kartenId: number): Promise<Result<KundenStandDto>>
  bestellungen(kartenId: number): Promise<AppOrderDto[]>
  bestellen(kartenId: number, body: unknown): Promise<Result<{ id; reference }>> // prüft selbst mit validateAppOrder
  isActive(kartenId: number): Promise<boolean>
}
```

Die Routen (Rate-Limits, Antwortformen, Fehlertexte) liegen nur in `extern-kunde.routes.ts`. Die
einzige Umsetzung des Ports ist `src/vm/kunde.store.ts`.

### 1.3 Vertrag der Apps

`libs/shared/extern-client`, `apps/bakery-app/src/lib/kunde.ts` und die Partner-App bleiben **ohne
Änderung**. Pfade, Felder, Statuscodes und Fehlercodes aus [api/extern.md](../api/extern.md) gelten
weiter. Bedeutung im Detail:

- `GET /kunde/karte` → `stand` ist der Zeitpunkt, zu dem die Box den Kartenstand zuletzt bestätigt
  hat (bisher: „jetzt“). Die App zeigt ihn nur im Offline-Hinweis; so ist er ehrlicher.
- `POST /kunde/bestellungen` → `id` ist die Nummer der Bestellung **auf der VM**. `reference` (`A-XXXX`)
  würfelt die VM. Ist die Nummer im Eingang der Box schon vergeben (selten, 32⁴), vergibt die Box eine
  neue und schickt sie mit dem Status hoch. Die App zeigt dann die neue Nummer.
- Neu (Fehlercodes, die die App schon allgemein über `message` anzeigt): `503 nicht_bereit` (die VM hat
  noch keinen Snapshot), `409 heute_nicht_online` (§5.3), `503 noch_nicht_verfuegbar` (Partner).

### 1.4 Was auf der Box bleibt und was dort wegfällt

- **Bleibt:** Verwaltung, Theke (`/api/kundenkarten`), Stempelregeln, Gutscheine, Auswertung, Eingang,
  Vorbestellungen, Backzettel und alle privaten Daten. Dazu der Partner-Teil von `/api/extern` hinter
  `EXTERN_API` (aus) bis zur Entscheidung zu Stufe 3.
- **Fällt weg (Stufe 1):**
  - auf der Box: die Kontoart `kunde`, `/oeffentlich/*` und der Medien-Router unter `/api/extern`;
  - `KundenkarteService.register/login/stand`. Die Ansicht rechnet jetzt `composeStand` auf der VM aus
    dem Zustand, den die Box schickt.
- `EXTERN_API`, Listener `:5001` und der Caddy-Block `:8081` auf der Box: bleiben vorerst (nur
  Partner, aus). Mit Stufe 3 werden sie entfernt oder umgewidmet.

---

## 2. Laufzeit auf der VM

### 2.1 Node und Datenbank

- **Node 22 LTS aus NodeSource**, dieselbe Hauptversion wie auf der Box (runbook §3.3).
  - Eingerichtet wie Caddy in `cloud-init.yaml`: Schlüssel mit festem Fingerabdruck, sonst Abbruch.
    Die Quelle steht in `unattended-upgrades`, damit Sicherheitsupdates von selbst kommen.
  - **Annahme:** Fingerabdruck des NodeSource-Schlüssels ist noch nicht ermittelt. Ihn gegen den auf der
    Box installierten Schlüssel prüfen.
  - Node 22 bekommt nur bis 30.04.2027 Updates: Box und VM gemeinsam auf Node 24 heben (eigener Task).
- Debians `nodejs` 20 kommt nicht in Frage (ohne Sicherheitsupdates seit 04/2026).
- Ein Tarball von nodejs.org mit Prüfsumme bekäme keine automatischen Updates.
- **SQLite über Sequelize + `sqlite3`** wie auf der Box: `extern-auth.service.ts` und die Modelle
  bleiben eine Umsetzung. `node:sqlite` hätte keinen Sequelize-Dialekt. WAL und `busy_timeout` wie
  `src/db/database.ts`.
- **Bündel:** esbuild bündelt für `vm.js` auch die reinen JS-Pakete (express, express-rate-limit,
  sequelize, jsonwebtoken). Nur `sqlite3` bleibt extern; Sequelize bekommt `dialectModule: require('sqlite3')`. **Annahme:** Sequelize lässt sich so bündeln; die übrigen Dialekte werden als
  `external` markiert. Das prüft der erste Bauschritt (T2), sonst bleiben die Pakete extern wie beim
  Box-Bündel.

### 2.2 Paket und Einspielen (kein Weg von der Box)

1. **CI-Job `extern-vm-paket`** (auf `main` und per Hand) baut auf `ubuntu-24.04` (x86_64, passend zu
   CX23; bei CAX11 der arm64-Runner) das Paket `bakery-extern-<sha>-linux-x64.tar.gz`:
   - Inhalt: `vm.js`, `migrations-vm/`, `node_modules/sqlite3` mit seinen Laufzeit-Abhängigkeiten
     (in CI gebaut, nichts wird auf der VM heruntergeladen), `VERSION`, `SHA256SUMS`;
   - Rauchtest im Job: `vm.js` mit Temp-DB starten, `/gesund` 200, `/api/extern/oeffentlich/sortiment`
     → 503 `nicht_bereit`, signiertes `hallo` mit Testschlüssel → 200.
   - glibc des Runners (2.39) ≤ Debian 13 (2.41), also laufen die gebauten Binärdateien.
2. **`deploy/extern-vm/vm-deploy.sh`** (Mac des Inhabers):
   - `gh run download` holt das Paket und die Prüfsumme und vergleicht beide;
   - SSH mit dem eigenen Hetzner-Schlüssel und der `known_hosts`-Datei aus `vm-check.sh`;
   - `scp` in den Release-Ordner, dann auf der VM `bakery-extern-installieren <datei> <sha256>`:
     Prüfsumme prüfen, nach `/opt/bakery-extern/releases/<sha>` entpacken, Migrationen laufen lassen
     (vorher Kopie der DB-Datei), `current`-Link umstellen, Dienst neu starten, `/gesund` abwarten;
     schlägt etwas fehl, zurück auf das vorige Release. `--rollback` von Hand; 3 Releases bleiben.
3. **`deploy/extern-vm/vm-einrichten.sh`** (einmalig, idempotent, per SSH vom Mac):
   - Node-Quelle und `nodejs`, Benutzer `bakery-extern` (nologin), Ordner, systemd-Unit, journald-Drop-in;
   - erzeugt auf der VM das eigene JWT-Geheimnis und das Schlüsselpaar der VM. Den öffentlichen
     Schlüssel gibt es aus; er kommt auf die Box;
   - nimmt den öffentlichen Schlüssel der Box als Argument entgegen (kein Geheimnis);
   - installiert die neue Caddyfile. `cloud-init.yaml` bekommt dieselben Schritte für einen Neuaufbau
     (Caddyfile weiter Byte für Byte eingebettet, Test vergleicht).

### 2.3 Pfade, Benutzer, Unit

| Pfad                                 | Inhalt                                                                                    |
| ------------------------------------ | ----------------------------------------------------------------------------------------- |
| `/opt/bakery-extern/releases/<sha>/` | Paket (root, nur lesbar für den Dienst)                                                   |
| `/opt/bakery-extern/current`         | Link auf das laufende Release                                                             |
| `/var/lib/bakery-extern/extern.db`   | Datenbank (700, `bakery-extern`)                                                          |
| `/var/lib/bakery-extern/medien/`     | Medien-Dateien und Teile im Aufbau                                                        |
| `/etc/bakery-extern/env`             | nicht geheime Einstellungen (root:root 644)                                               |
| `/etc/bakery-extern/jwt-secret`      | JWT-Geheimnis der VM, 64 Byte zufällig (root:root 600, per `LoadCredential`)              |
| `/etc/bakery-extern/vm-sync.key`     | privater Ed25519-Schlüssel der VM für Antwortsignaturen (root:root 600, `LoadCredential`) |
| `/etc/bakery-extern/box.pub`         | öffentlicher Ed25519-Schlüssel der Box; optional `box-neu.pub` für einen Wechsel (§4.2)   |

`env`: `PORT=5010`, `DB_PATH`, `MEDIEN_DIR`, `EXTERN_BASIS_URL=https://api.xn--bckerei-heusser-0kb.de`,
`MEDIEN_MAX_MB=2048`, `BOX_STILL_MIN=15`, `SNAPSHOT_MAX_ALTER_TAGE=7`, `PARTNER=aus`.

`bakery-extern.service`:

```ini
[Service]
User=bakery-extern
ExecStart=/usr/bin/node --enable-source-maps /opt/bakery-extern/current/vm.js
EnvironmentFile=/etc/bakery-extern/env
LoadCredential=jwt-secret:/etc/bakery-extern/jwt-secret
LoadCredential=vm-sync-key:/etc/bakery-extern/vm-sync.key
Restart=on-failure
UMask=0077
NoNewPrivileges=yes
ProtectSystem=strict
ReadWritePaths=/var/lib/bakery-extern
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
LockPersonality=yes
# MemoryDenyWriteExecute bleibt aus: V8 braucht ausführbaren JIT-Speicher.
CapabilityBoundingSet=
SystemCallFilter=@system-service
SystemCallArchitectures=native
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
# Die App ruft NIE nach außen: nur Loopback (Caddy).
IPAddressDeny=any
IPAddressAllow=localhost
MemoryMax=1G
```

Die App lauscht nur auf `127.0.0.1:5010`, `trust proxy` = loopback. `/gesund` (ohne `/api`) gibt
`{ ok, version }` und ist von außen nicht erreichbar (Caddy-Positivliste).

### 2.4 Caddy

Die Caddyfile in `deploy/relay/` wird so geändert (sie bleibt in `cloud-init.yaml` eingebettet):

| Block                                                    | Regel                                                                                                                                                                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@vorabfrage` (OPTIONS)                                  | wie heute, nur `/api/extern/*` und nur der App-Origin → 204 von Caddy                                                                                                                                              |
| `handle @extern`                                         | `request_body max_size 64KB`; `reverse_proxy 127.0.0.1:5010 { header_up X-Forwarded-For {remote_host} }`; CORS-Kopfzeilen **nur hier, in Caddy**; die App setzt keine (Test: keine `Access-Control-*` aus der App) |
| `handle @sync` (`/api/sync/v1/*`, gleiche Roh-URI-Regel) | **ohne** CORS; `request_body max_size 1MB`, für `…/medien/*/teil/*` 5MB; `reverse_proxy` wie oben                                                                                                                  |
| `handle` (Rest)                                          | 404 wie heute                                                                                                                                                                                                      |
| `handle_errors`                                          | 413 wie heute; **neu** 502/503/504 (App nicht da) → `503 Gerade nicht erreichbar.` mit `Retry-After: 60` und CORS, damit die App die Meldung zeigt statt eines Netzwerkfehlers                                     |

`read_body 30s` bleibt: Medien gehen in Teilen zu 4 MiB (§6), auch bei 2 Mbit/s Upload unter 20 s.

### 2.5 Protokolle, Backup

- **Caddy** schreibt kein Zugriffsprotokoll (wie heute).
- **App:** `[extern] METHODE PFAD - STATUS - ms`, ohne Query und Körper, das Medien-Token maskiert
  (wie heute). `[sync] ENDPUNKT - STATUS - n Einträge`. Keine IP-Adressen, Namen, Telefonnummern oder
  Tokens. Die IP-Bremsen halten Adressen nur im Speicher, längstens für ihr Fenster (≤ 1 h).
- **journald** auf der VM: `SystemMaxUse=200M`, `MaxRetentionSec=14day` (Drop-in).
- **Kein Backup, mit Absicht.** Karten, Kartenstände, Snapshots und Status schickt die Box nach
  einem Neuaufbau komplett neu (§4.5 „Vollabgleich“). Sitzungen gehen dabei verloren. Die App meldet
  sich mit dem gespeicherten Geheimnis selbst neu an (`mitSitzung` in `kunde.ts`). Verloren wären nur
  Karten und Bestellungen, die die Box noch nicht abgeholt hat (bei laufender Box höchstens eine
  Minute). Hetzner-Backups und -Snapshots bleiben aus: sie würden Personendaten außerhalb der
  Löschfristen aufheben.

---

## 3. Anmeldung der Kundschaft auf der VM

### 3.1 Karten

- **Anlegen** (`POST /kunde/karte`) nur auf der VM, ohne Name, E-Mail oder Passwort, wie heute.
  - Die VM würfelt:
    - die Kartennummer (6 Zeichen aus `kundenkarte.core.js`),
    - das Geheimnis (32 Byte),
    - den **QR-Schlüssel** (32 Byte zufällig, je Karte).
  - Gespeichert werden: Nummer, SHA-256 des Geheimnisses, QR-Schlüssel, Status `aktiv`.
  - Nummern, die mit `Z` beginnen, zieht die VM nie (`kartenHerkunft(nr) === 'box'`). Sie gehören Karten,
    die später die Box an der Theke ausgibt (Stufe 2) und per `PUT /karten/register` hochschickt. So
    gibt es zwischen VM und Box keine Doppelvergabe, auch wenn beide gleichzeitig anlegen. Kollisionen
    innerhalb der VM: Eindeutigkeit in der DB, neu ziehen (wie heute).
- **Identität über Systemgrenzen = Kartennummer.** Die IDs der Tabellen (VM `vm_karten.id`, Box
  `kunden_karten.id`) bleiben lokal.
- **QR-Schlüssel statt abgeleitetem Schlüssel.** Heute leitet die Box ihn aus `EXTERN_JWT_SECRET` und
  der internen Karten-ID ab. Das ginge nur mit einem gemeinsamen Geheimnis von VM und Box. Künftig hat
  jede Karte einen eigenen zufälligen Schlüssel:
  - die VM braucht ihn, um ihn an die App zu geben (`POST /kunde/karte`, `/anmelden`, `GET /karte`);
  - die Box braucht ihn, um an der Theke den Prüfcode zu prüfen (neue Spalte `kunden_karten.qr_schluessel`);
  - er kommt mit der Karte beim Abholen auf die Box.
- **Bestand:** in Produktion gibt es keine Karten, `EXTERN_API` war nie an. **Annahme**, beim Rollout
  mit `SELECT COUNT(*) FROM kunden_karten` prüfen. Karten ohne `qr_schluessel` (Entwicklungs-DBs)
  bekommen beim Start einen und gehen beim nächsten Vollabgleich per `PUT /karten/register` an die VM.

### 3.2 Was die VM an Geheimnissen hält

| Material              | Form                     | Zweck                                                            |
| --------------------- | ------------------------ | ---------------------------------------------------------------- |
| Karten-Geheimnis      | nur SHA-256              | Anmelden (256 Bit Zufall - ein schneller Hash genügt, wie heute) |
| QR-Schlüssel je Karte | Klartext                 | an die App ausgeben; Folge bei Diebstahl: §9                     |
| Refresh-Tokens        | nur SHA-256              | wie heute (`extern_refresh_tokens`)                              |
| JWT-Geheimnis         | Datei, nur root          | **eigenes** der VM, nie das der Box                              |
| Schlüssel der Box     | nur der öffentliche Teil | Signaturen der Box prüfen                                        |
| Schlüssel der VM      | privat, nur root         | Antworten signieren                                              |

### 3.3 Sitzungen, Bremsen, Sperren

- Sitzungen und Tokens unverändert über `extern-auth.service.ts` (Access 15 min, Refresh 14 Tage
  gleitend, Rotation, Wiederverwendung beendet die Sitzung). `user_agent` speichert die VM **nicht**
  (immer `null`, Datensparsamkeit).
- Bremsen wie heute, im Speicher des einen Prozesses:
  - je IP 240 Anfragen/min, je Konto 240/min, Refresh 30/min je IP;
  - neue Karte 10/h je IP, Anmelden 20 je 15 min je IP;
  - Bestellung 10/h je Karte und 20/h je IP.
- **Keine Sperre je Karte beim Anmelden:** das Geheimnis hat 256 Bit, Raten ist aussichtslos. Eine
  Sperre je Kartennummer würde nur Fremden erlauben, eine Karte auszusperren (die Review-Lehre aus dem
  Partner-Login: verzögern, nie sperren).
- **Karte sperren** geschieht nur auf der Box (Inhaber). Der nächste Abgleich schickt `status: gesperrt` hoch. Die VM setzt den Status, beendet alle Sitzungen der Karte (`revokeAccountSessions`)
  und lehnt Anmeldungen ab (401 `invalid_credentials`, wie heute). Jede Anfrage prüft das Konto
  (`isActive`), also wirkt die Sperre sofort nach dem Push. Verzögerung: höchstens ein Takt (≤ 1 min),
  bei Box offline entsprechend länger.

---

## 4. Abgleich (Kern)

### 4.1 Grundsätze

- **Nur die Box ruft.** Endpunkte unter `https://api.xn--bckerei-heusser-0kb.de/api/sync/v1/*`. Sie sind
  öffentlich erreichbar (die Box kommt aus dem Internet, ihre IP wechselt), aber ohne CORS und ohne
  gültige Signatur nutzlos.
- **Die Box gewinnt immer.** Was die Box schickt, überschreibt die VM. Was die VM liefert, prüft die
  Box wie eine Eingabe von außen.
- **Idempotent:** jedes Abholen kann wiederholt werden, jede Quittung und jeder Push auch.
- **Versionen sind Inhalts-Hashes** (SHA-256 über kanonisches JSON, `extern-sync.core.js`
  `version(obj)`): kein Zähler, der auseinanderlaufen kann. Gleicher Hash = nichts zu tun.

### 4.2 Schutz der Abgleich-Endpunkte

**Anfrage der Box.** Kopfzeilen `X-Bakery-Zeit` (Unix-Sekunden), `X-Bakery-Nonce` (16 Byte
base64url), `X-Bakery-Signatur` (Ed25519, base64url) über:

```
BAKERY-SYNC-1\n<METHODE>\n<Pfad mit Query, roh>\n<Zeit>\n<Nonce>\n<SHA-256 des Körpers, hex>
```

Die VM:

1. berechnet den Hash des Körpers selbst;
2. prüft die Signatur gegen `box.pub` (oder `box-neu.pub`);
3. prüft die Zeit (±300 s gegen die eigene Uhr) und die Nonce (Tabelle `vm_sync_nonces`, 10 min,
   doppelt = 401).

Erst danach wird der Körper als JSON gelesen. Fehler antworten immer gleich (401 `unauthorized`, ohne
Grund). Ungültige Signaturen bremst eine Grenze von 30/min je IP.

**Antwort der VM.** `X-Bakery-Signatur` über
`BAKERY-SYNC-1-ANTWORT\n<Nonce der Anfrage>\n<Status>\n<SHA-256 des Körpers, hex>` mit dem Schlüssel
der VM. Die Box verwirft jede Antwort ohne gültige Signatur. Ein Betrüger mit falschem Zertifikat (DNS
bei STRATO übernommen, Fehlausstellung) kann der Box so keine Bestellungen oder Karten unterschieben
(§9).

**Warum Ed25519 statt Bearer-Token (+ HMAC):** Ein Bearer- oder HMAC-Geheimnis müsste die VM selbst
haben (bei HMAC im Klartext). Mit Ed25519 hält die VM nur den öffentlichen Schlüssel: auf ihrer Platte
ist nichts, mit dem jemand die Box spielen könnte. Node kann das ohne neue Abhängigkeit
(`crypto.sign(null, …)`).

**Schlüssel:**

- Den privaten Schlüssel der Box erzeugt `install.sh` auf der Box (`/etc/bakery/extern-sync.key`,
  root:bakery 640). Er verlässt die Box nie.
- Der öffentliche Schlüssel der VM steht in `/etc/bakery/extern-vm.pub`.
- Wechsel: neuen Box-Schlüssel als `box-neu.pub` auf die VM, auf der Box umstellen, alten entfernen.

### 4.3 Der Takt der Box

Ein Lauf jede Minute (Timer im API-Prozess wie der Zeiterfassungs-Abruf, nie zwei gleichzeitig), dazu
sofort nach „Übernehmen/Rückfrage/Verwerfen“ einer App-Bestellung, nach dem Sperren einer Karte und
nach einem Scan einer unbekannten Kartennummer (höchstens alle 10 s):

| #   | Aufruf                                                           | Zweck                                                                                                                                                          |
| --- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `POST /hallo`                                                    | Uhrzeit und Versionen der VM, Zahl wartender Karten/Bestellungen, älteste wartende, freier Platz, Medien-Belegung, `vollabgleichNoetig` (leere DB), Ereignisse |
| 2   | `PUT /snapshot/:art` (nur bei anderer Version)                   | `sortiment`, `zeiten`, `kundenkarte` (§4.4)                                                                                                                    |
| 3   | `GET /karten/neu?limit=200` → `POST /karten/neu/quittung`        | neue Karten abholen (§4.5)                                                                                                                                     |
| 4   | `GET /bestellungen/neu?limit=50` → `POST /bestellungen/quittung` | neue Bestellungen in den Eingang (§4.6)                                                                                                                        |
| 5   | `PUT /karten` (bis 200 je Aufruf)                                | geänderte Kartenstände und Status                                                                                                                              |
| 6   | `PUT /bestellungen/status` (bis 200 je Aufruf)                   | geänderte Bestellstatus, Löschungen                                                                                                                            |
| 7   | -                                                                | Ergebnis merken: `AppSetting extern_sync_status`, Datei `state/extern-sync.ok` (für `health.sh`) bzw. `extern-sync.fehler` mit einem deutschen Satz            |

Bricht ein Schritt ab, endet der Lauf; der nächste beginnt wieder bei 1. Alle Schritte sind
wiederholbar.

**HTTP-Client der Box** (`extern-sync/http.ts`):

- `fetch` mit `redirect: 'error'`, Zeitlimit 20 s je Aufruf (Medien-Teil 60 s), TLS-Prüfung an, keine
  Proxy-Variablen.
- Die Adresse ist fest: `EXTERN_VM_URL` (nur `https://<host>` ohne Pfad); die Pfade stehen im Code. Eine
  URL aus einer Antwort wird nie aufgerufen.
- Antworten höchstens 1 MiB (beim Lesen gezählt, darüber Abbruch), `Content-Type: application/json`
  Pflicht.
- Nur für die Entwicklung: `EXTERN_VM_UNSICHER_LOKAL=1` erlaubt `http://127.0.0.1:<port>`.

### 4.4 Snapshots (Box → VM)

| Art           | Inhalt (nach Positivliste)                                                                                                                                                                                  | VM nutzt für                                                          |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `sortiment`   | `publicAssortment(hq-Katalog)` - genau die Felder aus `extern-public.core.js`                                                                                                                               | `/oeffentlich/sortiment`, Bestellprüfung, Namen/Preise in der Anzeige |
| `zeiten`      | `zeiten` (Wochentabelle wie `/oeffentlich/oeffnungszeiten`), `quelle`, `abholtage`: je Datum heute … heute+45 `{opens, closes}` oder `null` (Öffnungszeiten **und** Bäckereikalender, wie `hoursOnDate`)    | `/oeffentlich/oeffnungszeiten`, `hoursOn` der Bestellprüfung          |
| `kundenkarte` | aktive Stempelregeln `{id, name, beschreibung, stempelZiel, tageslimit, praemie}` und aktive Gutscheine `{id, titel, wert, bedingung, gueltigVon, gueltigBis}`; **nicht** `stempelHinweis`, `kassenHinweis` | `composeStand`                                                        |

- Die VM prüft jeden Snapshot gegen das Schema in `extern-sync.core.js`, wendet die Positivliste noch
  einmal an und speichert `{art, version, daten, erhalten_at}`. Größe ≤ 1 MiB.
- Ohne Snapshot: die öffentlichen Endpunkte antworten 503 `nicht_bereit`.
- Ist `sortiment` älter als `SNAPSHOT_MAX_ALTER_TAGE` (7), nimmt die VM keine Bestellungen mehr an
  (503 `nicht_bereit`, „Online-Bestellungen gehen gerade nicht. Bitte rufen Sie uns an.“). Das
  Sortiment zeigt sie weiter an.
- Abholtage außerhalb des Snapshots gelten als geschlossen. Bei 45 Tagen Vorlauf und höchstens 14
  Tagen Bestellfenster hält das einen Ausfall der Box von 4 Wochen aus.

### 4.5 Karten

**Abholen (VM → Box).**

- `GET /karten/neu` liefert `[{ vmId, kartennummer, geheimnisHash, qrSchluessel, erstelltAm }]` aller
  Karten ohne Quittung, älteste zuerst.
- Die Box prüft jedes Feld:
  - Nummer: Alphabet, 6 Zeichen, nicht `Z…`;
  - Hash: 64 hex;
  - Schlüssel: 43 Zeichen base64url;
  - Zeit: plausibel (≤ jetzt + 5 min).
- Dann legt die Box `kunden_karten` an (Status `aktiv`, `qr_schluessel`). Gibt es die Nummer schon mit
  **gleichem** Hash: nichts tun. Mit **anderem** Hash: nicht übernehmen, Audit `extern_sync_konflikt`,
  Alarm.
- Quittung `{ vmIds }`. Die VM setzt `box_quittiert_at`; die Karte bleibt auf der VM (sie braucht sie
  zum Anmelden).
- **Deckel gegen eine kaputte oder fremde VM:** höchstens 500 neue Karten je Lauf und 2000 je Tag.
  Darüber holt die Box nichts mehr ab und meldet „ungewöhnlich viele neue Karten“ (Telegram). Normal
  sind es wenige am Tag (10/h je IP auf der VM).

**Hochschicken (Box → VM).**

`PUT /karten` mit `[{ kartennummer, status, zustand, version }]`. `zustand` wird auf der Box mit
`kundenkarte.core.js` berechnet:

```json
{
  "stempel": [{ "regelId": 1, "stand": 3 }],
  "eingeloest": [{ "gutscheinId": 4, "am": "2026-12-20" }],
  "verlauf": [
    {
      "art": "stempel",
      "anzahl": 1,
      "am": "2026-12-20T08:12:00.000Z",
      "text": "1 Stempel"
    }
  ]
}
```

- Die Box rechnet `stand` (`cardBalance`), `eingeloest` und die letzten 10 `verlauf`-Zeilen mit Text
  wie heute in `stand()`. Die VM setzt daraus mit `composeStand(kundenkarte-Snapshot, zustand, heute)` die bekannte Antwort von `GET /kunde/karte` zusammen (`praemieBereit`, Gutscheine nach
  Datum gefiltert).
- Unbekannte Kartennummer → Ergebnis `unbekannt` für diese Zeile (nur nach einem Neuaufbau möglich,
  dann folgt `register`).
- **Welche Karten schickt die Box?**
  - Jeder Lauf nimmt Kandidaten nach Zeitstempel: Karten mit einer Buchung oder einem Storno
    (`kunden_buchungen.created_at`/`storniert_at`) oder einer Statusänderung (`updated_at`) seit dem
    letzten erfolgreichen Lauf minus 5 min.
  - Für jeden Kandidaten rechnet sie `version` und vergleicht mit `extern_sync_gesendet`; nur
    Abweichungen gehen hoch.
  - **Nachts (03:15) ein Vollabgleich:** `GET /stand?art=karten` liefert `[{kartennummer, version}]`
    (seitenweise); die Box vergleicht mit allen Karten und schickt die Abweichungen. Das fängt
    verpasste Änderungen ab, ohne in jeden Dienst Haken einzubauen.
- **Register (Neuaufbau, Box-Karten):**
  - `PUT /karten/register` mit `[{ kartennummer, geheimnisHash, qrSchluessel, status }]` legt Karten an
    oder bestätigt sie. Dabei bleiben Hash und Schlüssel unverändert, außer die Box setzt
    `ersetzen: true`, beim Schlüsselwechsel (§9).
  - Auslöser: `vollabgleichNoetig` aus `hallo`, eine Karte ohne Gegenstück, eine Box-Karte (Stufe 2).

### 4.6 Bestellungen

**Abholen (VM → Box).**

`GET /bestellungen/neu` liefert `[{ vmId, kartennummer, bestellId, reference, eingabe, eingegangenAm }]`,
`eingabe` = die **Eingabe der Kundschaft**, wie die VM sie angenommen hat:
`{ positionen: [{produktId, menge}], abholtag, abholzeit, name, telefon, anmerkung }`. Namen und Preise
schickt die VM **nicht** mit; die Box nimmt sie aus ihrem eigenen Katalog.

Die Box prüft jede Bestellung neu mit `validateAppOrder` (eine Umsetzung):

- Katalog: der eigene, freigegebene hq-Stand;
- `hoursOn`: das eigene `hoursOnDate`;
- „heute“ und „jetzt“ sind der Zeitpunkt `eingegangenAm`, begrenzt auf [jetzt − 15 Tage, jetzt + 5
  min]. Liegt er außerhalb, gilt der Rand und der Eintrag bekommt `attention`.

`validateAppOrder` bekommt dafür (T1) Fehlercodes und eine Betriebsart `eingang`:

| Art              | Codes                                                                                                                    | Folge auf der Box                                                                                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **hart** (Form)  | `bestellId`, Typen, Längen, Anzahl/Menge außerhalb der Grenzen, Name, Telefon, Anmerkung, Datum/Uhrzeit nicht lesbar     | **nicht** in den Eingang. Quittung `ungueltig` → die VM zeigt „nicht möglich“ und löscht Name/Telefon/Anmerkung. Audit `extern_sync_ungueltig` (nur Anzahl). Mehr als 3 am Tag → Telegram                      |
| **weich** (Lage) | Produkt nicht (mehr) im Katalog, Tag inzwischen geschlossen, Vorlauf/Vergangenheit, Abholzeit außerhalb der Öffnungszeit | **in** den Eingang mit `attention` und Problem-Code; ein Mensch entscheidet. Unbekannte Produkte erscheinen als „Artikel <produktId> (nicht im Sortiment)“; `produktId` ist auf `[A-Za-z0-9_-]{1,64}` begrenzt |
| ok               | -                                                                                                                        | Eintrag wie heute                                                                                                                                                                                              |

Ablauf auf der Box (`eingang.service.ingestVonVm`, ersetzt `ingestApp`):

- `source = app`, `messageId = app:<Box-Karten-ID>:<bestellId>` (derselbe Schlüssel wie heute, also
  idempotent bei verlorener Quittung). Neue Spalte `eingang_entries.vm_bestellung_id` (eindeutig).
- Ist `reference` im Eingang vergeben, gibt es eine neue (`uniqueAppReference`).
- Die Grenzen „3 offen je Karte“ und „30 offen gesamt“ zählt die **VM** beim Bestellen. Die Box darf
  eine angenommene Bestellung nicht mehr abweisen.
  - Stattdessen gilt auf der Box ein **Sicherheitsdeckel:** bei 100 offenen App-Einträgen holt sie nichts
    mehr ab (Alarm).
  - Normal sind es höchstens 30; mehr bringt nur eine kaputte oder fremde VM zustande.
- Unbekannte Kartennummer: erst Schritt 3 (Karten) wiederholen; bleibt sie unbekannt, wird die
  Bestellung nicht quittiert (sie wartet) und es gibt einen Alarm.
- Quittung `[{ vmId, ergebnis: 'eingang' | 'ungueltig', reference }]`.

**Status (Box → VM).** Für jeden App-Eintrag rechnet die Box die Sicht der App:

- mit der heutigen Logik aus `appOrdersOf`, ausgelagert in eine Funktion `appOrderDto(entry, preorder)`;
- `status` eingegangen/rueckfrage/bestaetigt/abgelehnt, `rueckfrage`, `bestaetigt {abholtag, abholzeit, storniert}`, `reference`;
- sie schickt `PUT /bestellungen/status` `[{ vmId, …, version }]`.

Kandidaten wie bei Karten: geänderte Einträge (`updated_at`) und Vorbestellungen mit `inboxId`-Bezug,
dazu der nächtliche Vollabgleich (`GET /stand?art=bestellungen`). Wird ein Eintrag auf der Box
anonymisiert (14/30 Tage), schickt sie `{ vmId, geloescht: true }`, und die VM löscht die Zeile.

### 4.7 Ereignisse ohne Personendaten

`hallo` liefert Zähler der VM seit dem letzten Abholen: `eingang_voll`, `heute_nicht_online`,
`nicht_bereit`, abgewiesene Signaturen. Die Box schreibt sie ins Audit (`app_eingang_voll` wie heute,
damit der bestehende Hinweis „Eingang war voll“ unter Einstellungen weiter funktioniert) und zeigt sie
in der Abgleich-Kachel (§8).

### 4.8 Grenzen der Abgleich-Endpunkte

| Endpunkt             | Grenze                                                                        |
| -------------------- | ----------------------------------------------------------------------------- |
| alle JSON-Körper     | 1 MiB (Caddy und Express), Schema-Prüfung, unbekannte Felder werden verworfen |
| Listen im Körper     | höchstens 200 Einträge                                                        |
| `limit` beim Abholen | Karten ≤ 200, Bestellungen ≤ 50                                               |
| Medien-Teil          | 4 MiB (Caddy 5 MB)                                                            |
| falsche Signatur     | 30/min je IP → 429                                                            |

---

## 5. Bestellung von Anfang bis Ende

### 5.1 Normalfall

1. Die App schickt `POST /api/extern/kunde/bestellungen`.
2. Die VM prüft:
   - die Sitzung;
   - die Bremsen (10/h je Karte, 20/h je IP);
   - `validateAppOrder` gegen die Snapshots `sortiment` und `zeiten.abholtage`;
   - offene je Karte ≤ 3 (409 `zu_viele_offen`) und offene gesamt ≤ 30 (429 `eingang_voll`). „Offen“ =
     nicht quittiert, oder quittiert mit Status eingegangen/rueckfrage.
3. Die VM speichert die Bestellung (Eingabe + Anzeige: Positionen mit Namen und Menge aus dem Snapshot,
   Summe, Abholtag/-zeit), würfelt `A-XXXX` und antwortet 201 `{ id, reference }`. Mit derselben
   `bestellId` kommt 200 mit derselben Bestellung.
4. Spätestens nach einer Minute holt die Box ab, prüft neu, legt den Eintrag im Eingang an und
   quittiert. Die VM löscht jetzt **Name, Telefon und Anmerkung** (§7). Die Box hat sie.
5. Die Theke drückt „Übernehmen“ (Vorbestellung, Kanal „Online-Shop“), „Rückfrage in der App“ oder
   „Verwerfen“. Der Abgleich startet sofort und schickt den Status hoch.
6. Die App fragt `GET /kunde/bestellungen` und sieht eingegangen → Rückfrage → bestätigt (mit
   gespeichertem Termin) bzw. nicht möglich.

### 5.2 Box stundenlang offline

- Die VM nimmt weiter an, bis 30 offene Bestellungen erreicht sind (dann 429 `eingang_voll`, „bitte
  rufen Sie uns an“, wie heute). Die App zeigt „eingegangen“.
- Karten anlegen, anmelden und ansehen gehen weiter, mit dem letzten Stand der Box (`stand` zeigt ihn).
- Kommt die Box wieder, holt der erste Lauf alles ab (Bestellungen in Seiten zu 50). Die Theke sieht
  die Einträge im Eingang mit `eingegangenAm` aus der VM.
- Bestellungen, die nie abgeholt werden, löscht die VM 3 Tage nach dem Abholtag (§7). Bis dahin zeigt
  die App „eingegangen“.

### 5.3 Heute-Bestellungen ohne Box

Eine Bestellung für heute mit 60 min Vorlauf, während die Box offline ist, würde niemand sehen. Darum:
hatte die VM seit `BOX_STILL_MIN` (15) Minuten kein gültiges `hallo`, lehnt sie Bestellungen **für
heute** ab: `409 heute_nicht_online`, „Für heute nehmen wir gerade keine Online-Bestellungen an. Bitte
rufen Sie uns an.“. Bestellungen für spätere Tage nimmt sie weiter an. Vorschlag, Inhaber entscheidet
(offene Frage 2).

### 5.4 Wo welche Grenze gilt

| Grenze                                            | Heute (Box)           | Künftig                                                 |
| ------------------------------------------------- | --------------------- | ------------------------------------------------------- |
| Form, Katalog, Tage, Vorlauf (`validateAppOrder`) | Box, beim Bestellen   | VM beim Bestellen **und** Box beim Abholen (weich/hart) |
| 3 offene je Karte, 30 offene gesamt               | Box (DB, Transaktion) | VM (DB, Transaktion `BEGIN IMMEDIATE`)                  |
| 10/h je Karte, 20/h je IP                         | Box (Speicher)        | VM (Speicher)                                           |
| Sicherheitsdeckel 100 offene                      | -                     | Box beim Abholen                                        |
| neue Karten 10/h je IP                            | Box                   | VM; Box-Deckel 500/Lauf, 2000/Tag                       |

---

## 6. Medien für Meta

Heute baut die Box signierte Links `<EXTERN_BASIS_URL>/api/extern/medien/<token>`, die ihr eigener
extern-Router ausliefert (`extern-medien.ts`). Meta holt die Datei, sobald die Box den Container anlegt
(Instagram `image_url`/`video_url`, Facebook-Video `file_url`). Künftig liegt die Datei vorher auf der
VM.

**Hochladen (Box → VM), vor dem Veröffentlichen:**

1. `POST /api/sync/v1/medien` `{ sha256, groesse, mime, teile, zweck: 'meta' }` → `{ id }`. Ist eine
   gültige Datei mit demselben `sha256` schon da: `{ id, url, gueltigBis }` sofort (kein zweiter Upload).
2. `PUT /api/sync/v1/medien/:id/teil/:n` mit dem rohen Körper (≤ 4 MiB, `application/octet-stream`).
   Die Signatur deckt den Hash des Teils ab; Teile dürfen wiederholt werden.
3. `POST /api/sync/v1/medien/:id/fertig` → die VM setzt die Teile zusammen und prüft:
   - Größe und SHA-256;
   - erlaubte Typen: `image/jpeg` bis 8 MB, `video/mp4` bis 100 MB (die Grenzen von `beitraege-bild.ts`
     und `beitraege.routes.ts`);
   - die Magic Bytes (JPEG `FF D8 FF`, MP4 `ftyp` an Byte 4);
   - eine Obergrenze für alle Medien zusammen (`MEDIEN_MAX_MB`, 2 GB; voll → 507).
     Antwort: `{ url, gueltigBis }`.
4. Die URL ist `<EXTERN_BASIS_URL>/api/extern/medien/<token>`, `token` = 32 Byte Zufall (base64url). Die
   VM speichert nur den SHA-256 des Tokens. Die Box prüft, dass die URL mit genau diesem Präfix beginnt
   und das Token nur aus `[A-Za-z0-9_-]{43}` besteht, bevor sie sie an Meta gibt.

**Ausliefern:**

- `GET|HEAD /api/extern/medien/<token>` wie heute: vor dem Token-Guard, eigenes Limit 60/min je IP,
  `Range` erlaubt (für Videos), `X-Content-Type-Options: nosniff`, `Cache-Control: private, max-age=300`.
- Unbekannt oder abgelaufen → 404 `Nicht gefunden.`. Das Token steht nie im Protokoll.

**Ablauf und Löschen:**

- Ein Link gilt 24 h (Meta holt Videos teils verzögert ab).
- Ist der Beitrag fertig (veröffentlicht oder endgültig fehlgeschlagen), schickt die Box `DELETE /api/sync/v1/medien/:id`.
- Das Aufräumen auf der VM löscht abgelaufene Dateien und Teile, die älter als 2 h sind.

**Änderung auf der Box:**

- `ExternMedien.oeffentlicheMedienUrl()` (synchron) wird `medienBereitstellen(beitrag)` (async). Sie
  läuft in `beitraege.service` **vor** dem Adapter, weil das Adapter-Budget nur 90 s hat
  (`ADAPTER_BUDGET_MS`); ein 100-MB-Video braucht bei 10 Mbit/s Upload rund 80 s.
- Der Adapter bekommt fertige URLs. `EXTERN_MEDIEN_SECRET` wird nicht mehr gebraucht.
- Facebook-Fotos lädt die Box weiter direkt als Datei hoch (`source`); daran ändert sich nichts.
- Hinweis: der Zuschnitt (feed/story) entsteht auf der Box. Hochgeladen wird die fertige Variante.

---

## 7. Daten auf der VM und Löschfristen

| Tabelle                  | Felder                                                                                                                                                                                                                                                                                                         | Warum                                      | Wie lange                                                                                                                                                                                                                                                          |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `vm_karten`              | `id`, `karten_nummer`, `geheimnis_hash`, `qr_schluessel`, `status`, `zustand_json` (Stempelstand je Regel, eingelöste Gutscheine mit Datum, letzte 10 Buchungen mit Zeit), `zustand_version`, `zustand_at`, `erstellt_at`, `box_quittiert_at`                                                                  | Karte anmelden, Karte anzeigen, QR offline | solange die Karte auf der Box besteht. Ohne Quittung der Box: gelöscht nach 30 Tagen. Löschfrist ungenutzter Karten: offene Frage 5                                                                                                                                |
| `extern_sessions`        | Konto, Ablauf, Widerruf, Grund (`user_agent` immer leer)                                                                                                                                                                                                                                                       | Sitzungen                                  | `purgeExpired()`: 30 Tage nach Ablauf (wie heute)                                                                                                                                                                                                                  |
| `extern_refresh_tokens`  | SHA-256, Sitzung, Ablauf                                                                                                                                                                                                                                                                                       | Erneuern                                   | wie oben                                                                                                                                                                                                                                                           |
| `vm_bestellungen`        | `id`, `karte_id`, `bestell_id`, `reference`, `eingabe_json` (**mit Name, Telefon, Anmerkung**), `anzeige_json` (Positionen Name+Menge, Summe, Abholtag/-zeit), `status`, `status_json` (Rückfrage-Text, bestätigter Termin, storniert), `status_version`, `eingegangen_at`, `box_quittiert_at`, `box_ergebnis` | Bestellen, Status zeigen                   | **Name, Telefon, Anmerkung:** gelöscht bei der Quittung der Box (spätestens nach einem Takt). **Zeile:** gelöscht, wenn die Box sie anonymisiert (14 Tage nach Erledigung, 30 Tage offen), spätestens 35 Tage nach Eingang. Nie abgeholt: 3 Tage nach dem Abholtag |
| `vm_snapshots`           | Sortiment, Öffnungszeiten/Abholtage, Stempelregeln/Gutscheine (öffentliche Felder)                                                                                                                                                                                                                             | Anzeige, Prüfung                           | nur die letzte Version                                                                                                                                                                                                                                             |
| `vm_medien`              | Token-Hash, Datei, Typ, Größe, SHA-256, `gueltig_bis`                                                                                                                                                                                                                                                          | Meta holt die Datei                        | 24 h oder bis die Box löscht                                                                                                                                                                                                                                       |
| `vm_sync_nonces`         | Nonce, Zeit                                                                                                                                                                                                                                                                                                    | Wiederholung abwehren                      | 10 Minuten                                                                                                                                                                                                                                                         |
| `vm_ereignisse`          | Art, Tag, Anzahl                                                                                                                                                                                                                                                                                               | Hinweise für den Inhaber                   | 30 Tage                                                                                                                                                                                                                                                            |
| Speicher (keine Tabelle) | IP-Adressen in den Bremsen                                                                                                                                                                                                                                                                                     | Missbrauch bremsen                         | Fenster der Bremse (≤ 1 h), nur im Arbeitsspeicher                                                                                                                                                                                                                 |

Das Aufräumen (`src/vm/aufraeumen.ts`) läuft beim Start und stündlich. Wird eine Bestellung gelöscht,
werden alle Spalten gelöscht, nicht geleert. SQLite gibt den Platz mit `VACUUM` einmal in der Woche
nachts frei (`secure_delete=ON`, damit gelöschte Personendaten nicht in freien Seiten liegen bleiben).

### Was die Datenschutzerklärung dazu sagen muss

Für den Entwurf in PR #278 (er nennt Hetzner schon; die Speicherung muss er jetzt beschreiben):

- **Verantwortlich und Auftragsverarbeiter:** Der Server der Kunden-App steht bei der Hetzner Online
  GmbH in Deutschland (Nürnberg/Falkenstein), mit einem Vertrag zur Auftragsverarbeitung (Art. 28
  DSGVO).
- **Was dort gespeichert wird:**
  - je Karte: Kartennummer, ein Prüfwert des Kartengeheimnisses, der Schlüssel für den QR-Code,
    Stempelstand, eingelöste Gutscheine und die letzten 10 Buchungen mit Zeitpunkt. **Keine Namen,
    keine E-Mail-Adressen**;
  - je Bestellung: Artikel, Abholtag und -zeit. **Name, Telefonnummer und Anmerkung** nur, bis die
    Bäckerei die Bestellung abgeholt hat (in der Regel unter einer Minute, bei einer Störung länger,
    höchstens bis 3 Tage nach dem Abholtag). Danach liegen sie nur noch in der Bäckerei;
  - Status und Rückfrage-Text der Bäckerei, bis zur Löschung nach 14 bzw. 30 Tagen (wie in der
    Bäckerei).
- **Zweck und Rechtsgrundlage:** Kundenkarte und Vorbestellung (Art. 6 Abs. 1 lit. b DSGVO). Betrieb
  und Sicherheit (Bremsen gegen Missbrauch, lit. f).
- **IP-Adressen:** nur im Arbeitsspeicher, um Missbrauch zu bremsen (höchstens eine Stunde). Kein
  Zugriffsprotokoll, kein Tracking, keine Cookies.
- **Kein Backup** des Servers. Daten in der Bäckerei: wie bisher beschrieben.
- **Weitere Empfänger:** Bilder und Videos für Instagram/Facebook liegen bis zu 24 Stunden unter einem
  geheimen Link, damit Meta sie abholen kann. Das sind nur Werbebilder, keine Kundendaten.
  Let's Encrypt (Zertifikat) bekommt keine Kundendaten.
- **Partnerportal:** erst mit Stufe 3. Bis dahin ist es dort nicht beschrieben, denn es speichert
  nichts.

---

## 8. Änderungen auf der Box

### 8.1 Abgleich-Dienst

`src/services/extern-sync/` (in `app.ts` gestartet, wenn `EXTERN_SYNC=an`):

| Variable                   | Vorgabe                       | Bedeutung                                                       |
| -------------------------- | ----------------------------- | --------------------------------------------------------------- |
| `EXTERN_SYNC`              | aus                           | `an` startet den Takt                                           |
| `EXTERN_VM_URL`            | -                             | `https://api.xn--bckerei-heusser-0kb.de` (nur https, ohne Pfad) |
| `EXTERN_SYNC_INTERVALL_S`  | 60                            | 15–3600                                                         |
| `EXTERN_SYNC_KEY_FILE`     | `/etc/bakery/extern-sync.key` | privater Ed25519-Schlüssel der Box (von `install.sh` erzeugt)   |
| `EXTERN_VM_PUBKEY_FILE`    | `/etc/bakery/extern-vm.pub`   | öffentlicher Schlüssel der VM                                   |
| `EXTERN_BASIS_URL`         | -                             | Präfix-Prüfung der Medien-URL (§6)                              |
| `EXTERN_VM_UNSICHER_LOKAL` | -                             | nur Entwicklung: `http://127.0.0.1:<port>` erlaubt              |

Fehlt etwas oder ist es ungültig, startet der Dienst nicht. Es gibt eine Warnung ohne Werte, und
`health.sh` meldet „OFFEN“. `env.ts` bekommt die Prüfungen wie bei `ZEITERFASSUNG_*`.

### 8.2 Migration der Box (eine, additiv)

- `kunden_karten.qr_schluessel` (STRING 64, null erlaubt; beim Start befüllt, §3.1)
- `eingang_entries.vm_bestellung_id` (INTEGER, eindeutig, null erlaubt)
- `extern_sync_gesendet` (`art`, `schluessel`, `version`, `gesendet_at`; Schlüssel `art+schluessel`)
- `down()` nach den Regeln von TASK-107. Die Spalten an `eingang_entries` bleiben bewusst stehen, wie
  in `20271020000000-kunden-app.js`.

Die Prüfung an der Theke (`scan`) nimmt den Schlüssel aus `qr_schluessel` statt aus `qrKey(id)`.

### 8.3 Was die Verwaltung zeigt

- `GET /api/extern-sync/status` (verkauf, inhaber) liefert:
  - `aktiv`, `letzterErfolg`, `letzterFehler` (Code + deutscher Satz, ohne Details);
  - `wartend` (Karten/Bestellungen laut `hallo`), `aeltesteWartendSeit`;
  - `vm` (Version, freier Platz, Medien-Belegung), `snapshots` (Art → Version, gesendet am),
    `ereignisse` (letzte 7 Tage).
- `POST /api/extern-sync/jetzt` (inhaber) startet einen Lauf.
- **Kachel „Online-Bestellungen“** unter Kundenkarte → Einstellungen (Inhaber): Stand des Abgleichs,
  Wartende, Ereignisse.
- **Hinweis auf „Heute“** (verkauf), wenn der letzte Erfolg während der Öffnungszeit länger als 10 min
  her ist: „Online-Bestellungen kommen gerade nicht an (letzter Abgleich 14:02).“
- **Alarm:** `health.sh` bekommt die Prüfung `extern-sync`: Alter von `state/extern-sync.ok` > 10 min →
  GESTÖRT (Telegram „STÖRUNG“), Grund aus `extern-sync.fehler`.
  - Ist `EXTERN_SYNC` aus, steht die Prüfung nicht in `HEALTH_CHECKS`.
  - Auch GESTÖRT: die VM meldet weniger als 500 MB frei, die älteste wartende Bestellung ist älter als
    10 min, obwohl der Lauf klappt, ein Deckel (§4.5, §4.6) hat gegriffen oder ein Kartenkonflikt ist
    aufgetreten.

### 8.4 Was entfernt wird

- `kunde` aus den Kontoarten der Box. Dazu `/oeffentlich/*`, der Medien-Router und
  `KundenkarteService.register/login/stand` (§1.4).
- Tests, die diese Wege auf der Box prüfen, ziehen in die VM-Tests um.
- `docs/api/extern.md` beschreibt danach die API der VM.

---

## 9. Bedrohungen

| Fall                                                     | Was der Angreifer sieht/kann                                                                                                                                                                                                    | Was ihn begrenzt                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **VM übernommen** (root)                                 | Alles auf der VM: noch nicht abgeholte Bestellungen mit Name/Telefon, Kartenstände, QR-Schlüssel, Rückfrage-Texte, Medien der letzten 24 h. Er kann falsche Antworten geben und alle künftigen Anfragen der Kundschaft mitlesen | **Kein Weg zur Box:** die VM kann die Box nicht ansprechen (es gibt keinen Pfad, die Unit verbietet ausgehende Verbindungen; root könnte das ändern, kennt aber kein Ziel und hat keine Zugangsdaten). Auf der Box kann er nur geprüfte Einträge in den **Eingang** legen (Deckel 100) und leere Karten anlegen (Deckel 500/2000). Er kann nichts in Vorbestellungen, Backzettel oder Buchungen schreiben, und die Box ändert nichts, was die VM sagt, außer diesen beiden Dingen |
| … mit QR-Schlüsseln                                      | kann gültige QR-Codes fremder Karten zeigen und an der Theke Prämie/Gutschein einlösen                                                                                                                                          | braucht dafür persönliche Anwesenheit; geringer Wert. Abhilfe: Schlüsselwechsel aller Karten (Box würfelt neu, `register` mit `ersetzen: true`; die App holt den neuen Schlüssel beim nächsten Öffnen mit Netz)                                                                                                                                                                                                                                                                   |
| **Signaturschlüssel der Box gestohlen** (Box übernommen) | dann ist die Box selbst verloren - deutlich schlimmer als dieser Pfad                                                                                                                                                           | Schlüssel nur auf der Box (640, root:bakery); Wechsel über `box-neu.pub`                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Daten auf der VM-Platte gestohlen** (Backup, Snapshot) | Kartenhashes, QR-Schlüssel, offene Bestellungen                                                                                                                                                                                 | kein Backup/Snapshot (§2.5); kein Geheimnis, mit dem man die Box spielen könnte (nur öffentlicher Schlüssel)                                                                                                                                                                                                                                                                                                                                                                      |
| **DNS bei STRATO oder Zertifikat fehlausgestellt**       | ein Betrüger mit gültigem Zertifikat für `api.xn--bckerei-heusser-0kb.de` kann Kundschaft auf eine falsche API lenken und mitlesen, was die Box hochschickt (Kartenstände, Status, Rückfragen)                                  | Antwortsignatur: die Box nimmt von ihm keine Karten/Bestellungen an. Gegen das Mitlesen: **CAA-Eintrag** bei STRATO nur für Let's Encrypt mit `accounturi` des Caddy-Kontos, 2FA bei STRATO (Inhaber). Der Rest bleibt Restrisiko (dieselbe Lage wie bei jeder Webseite)                                                                                                                                                                                                          |
| **Wiederholung (Replay)**                                | eine mitgeschnittene Anfrage der Box erneut senden                                                                                                                                                                              | TLS; Zeitfenster ±5 min; Nonce 10 min gespeichert; Abgleich-Aufrufe sind ohnehin idempotent                                                                                                                                                                                                                                                                                                                                                                                       |
| **Uhren laufen auseinander**                             | Signaturen ungültig (Abgleich steht), Daten falsch datiert                                                                                                                                                                      | beide Seiten mit NTP (`systemd-timesyncd`); `hallo` liefert die Uhrzeit der VM, die Box warnt ab 60 s Abweichung; Datumsregeln der Box nutzen `eingegangenAm` nur innerhalb der Grenzen aus §4.6                                                                                                                                                                                                                                                                                  |
| **Box lange offline**                                    | Bestellungen warten, Kundschaft sieht „eingegangen“                                                                                                                                                                             | Deckel 30 offene; heute-Bestellungen nach 15 min abgelehnt (§5.3); Sortiment älter als 7 Tage = keine Bestellungen; Löschung 3 Tage nach Abholtag                                                                                                                                                                                                                                                                                                                                 |
| **VM-Platte voll**                                       | SQLite-Fehler, Uploads scheitern                                                                                                                                                                                                | Medien-Obergrenze 2 GB, journald 200 MB, Aufräumen stündlich; Bestellung bei Schreibfehler 503 („bitte anrufen“), nie halb gespeichert; `hallo` meldet freien Platz, Alarm auf der Box unter 500 MB                                                                                                                                                                                                                                                                               |
| **Spam an der öffentlichen API**                         | viele Karten, viele Bestellungen                                                                                                                                                                                                | Bremsen wie heute, Deckel 30 offene; Caddy-Zeitlimits und 64-KB-Körper                                                                                                                                                                                                                                                                                                                                                                                                            |
| **Fremder ruft `/api/sync/v1/*`**                        | nichts                                                                                                                                                                                                                          | Signatur vor jedem Lesen des Körpers; gleiche 401 für jeden Fehler; 30/min je IP                                                                                                                                                                                                                                                                                                                                                                                                  |

Sache des Inhabers: Hetzner-Konto mit 2FA, STRATO-Konto mit 2FA, CAA-Eintrag, Hostschlüssel prüfen
(runbook §7.1).

---

## 10. Tests

| Stück                                | Tests                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `extern-sync.core.js`                | Schemas (gültig/ungültig je Feld, Längen, Listen > 200), `version()` stabil gegenüber Schlüsselreihenfolge, Signatur-Text (Vektoren), Zeit- und Nonce-Regeln                                                                                                                                                                                                                                                                                  |
| `kundenkarte.core.js`                | `composeStand` (Prämie bereit, Gutschein abgelaufen/eingelöst, Regel inaktiv), `kartenHerkunft`, Fehlercodes und Betriebsart `eingang` von `validateAppOrder`                                                                                                                                                                                                                                                                                 |
| VM-App (supertest, `:memory:`)       | ganzer Kundenvertrag aus `api/extern.md` gegen die VM (dieselben Erwartungen wie die heutigen Box-Tests, die umziehen); keine `Access-Control-*`-Kopfzeilen; Partner → 503; Sync: Signatur falsch/abgelaufen/Nonce doppelt → 401, Körper > 1 MiB → 413; Löschfristen mit gestellter Uhr; Medien-Teile, falsche Magic Bytes, Obergrenze → 507                                                                                                  |
| Bündel-Prüfung                       | `vm.js` enthält nur Dateien der Positivliste (§1.1); ein Test baut absichtlich einen Import aus `services/hq-*.ts` ein und erwartet den Abbruch                                                                                                                                                                                                                                                                                               |
| Box-Abgleich (Integration)           | echter `createVmApp()` im selben Jest-Prozess auf einem freien Port und die Box-API mit `EXTERN_VM_UNSICHER_LOKAL=1`: Karte anlegen → abholen → an der Theke scannen; Bestellung → Eingang → Übernehmen → Status in der App; hart/weich ungültige Bestellung; verlorene Quittung (doppelt abholen = ein Eintrag); Deckel; Sperren; Vollabgleich nach leerer VM-DB; **falsche Antwortsignatur → nichts übernommen**                            |
| Medien                               | Box lädt in Teilen hoch, gleicher SHA-256 ein Upload, URL-Präfixprüfung, `DELETE` nach Veröffentlichen; Adapter bekommt fertige URLs                                                                                                                                                                                                                                                                                                          |
| Ende zu Ende (lokal)                 | `nx run bakery-api:serve-vm` (Port 5010, Temp-DB) + `nx serve bakery-api` mit `EXTERN_SYNC=an`, `EXTERN_VM_URL=http://127.0.0.1:5010`, `EXTERN_VM_UNSICHER_LOKAL=1` + `nx serve bakery-app` mit `NEXT_PUBLIC_EXTERN_API_URL=http://127.0.0.1:5010`; Playwright: Karte → bestellen → Verwaltung „Übernehmen“ → App „bestätigt“. CORS lokal: die VM-App bekommt nur im Entwicklungsmodus (`VM_DEV_CORS`) CORS, weil dort kein Caddy davor steht |
| Deploy (`deploy/tests/run-tests.sh`) | echter Caddy: `/api/extern/*` → Backend-Attrappe mit CORS, `/api/sync/v1/*` ohne CORS, Körpergrenzen 64 KB / 1 MB / 5 MB je Pfad, Backend weg → 503 mit `Retry-After` und CORS, Roh-URI-Positivliste für beide; `cloud-init.yaml` bettet die Caddyfile Byte für Byte ein; `systemd-analyze verify` der Unit, wo verfügbar; `vm-deploy.sh` gegen eine Attrappe (Prüfsumme falsch → Abbruch, Rollback)                                          |

CI: `test-unit` (enthält die VM-Tests, gleiches Projekt), `test-caddy` (erweitert),
`extern-vm-paket` (neu, auf `main` und per Hand, mit Rauchtest).

---

## 11. Bauplan (Kurzfassung; Einzelheiten und Abnahme in TASK-111)

| #   | Baustein                                  | Gehört dazu (Dateien)                                                                                                                                                                                 | Hängt ab von                                    |
| --- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| T1  | Vertrag                                   | `extern-sync.core.js` (+ `.d.ts`/Typen), `kundenkarte.core.js` (`composeStand`, `kartenHerkunft`, Fehlercodes), Tests, `docs/api/extern-sync.md`                                                      | -                                               |
| T2  | App der VM                                | `src/vm/**`, `migrations-vm/**`, `routes/extern.routes.ts`, `routes/extern-kunde.routes.ts` (neu, aus `kunden-app.routes.ts` heraus), `extern-auth.service.ts` (Importe), `build.mjs`, `project.json` | T1                                              |
| T3  | Box: Abgleich, Eingang, Theke, Verwaltung | `services/extern-sync/**`, Box-Migration, `eingang.service.ts`, `kundenkarte.service.ts`, `routes/kundenkarten.routes.ts`, `app.ts`, `config/env.ts`, Verwaltungs-UI, `deploy/scripts/health.sh`      | T1                                              |
| T4  | Betrieb VM                                | `deploy/relay/Caddyfile` + `cloud-init.yaml`, `deploy/extern-vm/**` (Einrichten, Deploy, Unit, journald), CI-Job `extern-vm-paket`, `deploy/tests/**`, runbook §7.1                                   | T1 (Port, Pfade), Paketaufbau mit T2 abgestimmt |
| T5  | Medien über die VM                        | `extern-medien.ts`, `beitraege.service.ts`, `beitraege-meta.adapter.ts`, VM-Seite `src/vm/medien.ts` (Schnittstelle aus T1)                                                                           | T1; T2 für den VM-Teil                          |
| T6  | Ende-zu-Ende, Doku                        | Playwright-Suite, `docs/api/extern.md`, `docs/domains/kundenkarte.md`, `docs/apps/extern.md`                                                                                                          | T2, T3                                          |

---

## 12. Stufe 3: Partnerportal (nur Optionen, nichts entschieden)

Was das Portal heute braucht ([api/partner-portal.md](../api/partner-portal.md)): Login mit Passwort,
Einladungslink, Sortiment mit Vorlauf, eigene Bestellungen und Vorbestellungen, Rechnungen (Liste und
PDF), Backschrank-Statistik.

| Option                                             | So ginge es                                                                                                                                                                                                                                                                                                                                                           | Dafür                                                      | Dagegen                                                                                                                                                                |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A: Logins auf der VM, Rechnungen nur als Liste** | Die Box schickt Einladungen (nur Hash des Links) und Sperren hoch. Passwort-Hash (scrypt) und Sitzungen liegen nur auf der VM. Die Box holt Anfragen ab (wie Bestellungen → `partner_bestellungen`). Je Partner gehen Sortiment, Bestellübersicht, Rechnungsliste (Nummer, Datum, Betrag, Status) und Backschrank-Summen hoch. PDF: „bitte an der Theke / per E-Mail“ | Portal läuft ohne Box; keine Rechnungsdokumente auf der VM | Beträge und Firmennamen der Geschäftskunden liegen auf der VM; Partner vermissen das PDF                                                                               |
| **B: wie A, plus Rechnungs-PDF auf der VM**        | Die Box lädt das festgeschriebene PDF beim Ausstellen hoch (wie Medien). Die VM liefert es nur an den eigenen Partner aus                                                                                                                                                                                                                                             | vollständiges Portal                                       | Rechnungen (Anschrift, Beträge, ggf. Bankverbindung der Bäckerei) auf einem öffentlichen Server; Aufbewahrung und Löschung festlegen; mehr Schaden bei einer Übernahme |
| **C: wie B, PDF Ende-zu-Ende verschlüsselt**       | Die Box verschlüsselt jedes PDF für einen Schlüssel, den der Browser des Partners aus dessen Passwort ableitet. Die VM sieht nur Chiffrat                                                                                                                                                                                                                             | PDF verfügbar, VM liest es nicht                           | deutlich mehr Bau; Passwort vergessen → alte PDFs unlesbar; die Box muss den Schlüssel des Partners kennen (Schlüsselaustausch beim Einladen)                          |
| **D: kein Portal auf der VM**                      | Partner bestellen weiter per Telefon/WhatsApp; der Portal-Code bleibt ungenutzt                                                                                                                                                                                                                                                                                       | nichts Neues auf der VM                                    | Nutzen des fertigen Portals (TASK-106) verfällt                                                                                                                        |

Für jede Option ändert sich auf der VM nur die Kontoart `partner` (Port wie `KundeStore`). Der
Partner-Teil von `extern.routes.ts`, die Prüfungen in `partner-portal.core.js` und der Login mit
`loginGate` (verzögern, nie sperren) bleiben eine Umsetzung.

---

## 13. Offene Fragen an den Inhaber (mit Vorgabe)

1. **Takt:** jede Minute (Vorgabe). Kürzer geht bis 15 s.
2. **Heute-Bestellungen ohne Box:** ablehnen, wenn die Box 15 min still ist (Vorgabe, §5.3), oder immer
   annehmen?
3. **Alarm, wenn die Box offline ist:** Die VM darf heute nichts nach außen schicken (Vorgabe). Soll sie
   dem Inhaber per Telegram melden, wenn die Box während der Öffnungszeit 30 min still ist? Dafür
   bräuchte sie einen Weg zu Telegram (kein deutscher Anbieter) oder einen Mail-Versand.
4. **Sortiment veraltet:** keine Bestellungen mehr, wenn das Sortiment älter als 7 Tage ist (Vorgabe)?
5. **Ungenutzte Karten löschen:** nach 24 Monaten ohne Anmeldung und ohne Buchung, auf VM und Box
   (Vorschlag für Stufe 2)?
6. **Partnerportal (Stufe 3):** Option A, B, C oder D (§12); Logins auf der VM ja/nein; Rechnungs-PDF
   auf der VM ja/nein.
7. **Node 24:** Box und VM vor dem 30.04.2027 gemeinsam umstellen (eigener Task)?
8. **CAA-Eintrag** bei STRATO setzen (Vorschlag, §9)?
