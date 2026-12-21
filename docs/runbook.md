# Runbook: Bäckerei-Box

_Betriebshandbuch für den Server in der Bäckerei (roadmap.md D4, O1–O4). Stand 2026-11-08.
Vorläufig läuft der Pilot auf dem Agenten-Pi `robot0` (Pi 5, 4 GB, Debian 13; §3.1), eine eigene
Box folgt (Q1). Bis zum Zertifikat (Q2) im LAN über HTTP (§3.7), hq-Zugang über die GitHub-App
statt eines PAT (§3.6). Alles hier ist, soweit ohne Hardware möglich, getestet
(`deploy/tests/run-tests.sh`)._

Die Dateien liegen im Repo unter `deploy/`:

| Pfad                                  | Zweck                                                               |
| ------------------------------------- | ------------------------------------------------------------------- |
| `deploy/scripts/install.sh`           | Box einrichten (idempotent), `--check` prüft nur                    |
| `deploy/scripts/deploy.sh`            | Deploy, Rollback, Status                                            |
| `deploy/scripts/hq-sync.sh`           | hq-Lese-Klon auf `origin/main` halten                               |
| `deploy/scripts/backup.sh`            | nächtliche DB-Kopie + restic off-site                               |
| `deploy/scripts/restore.sh`           | Backup zurückholen, prüfen, optional einspielen                     |
| `deploy/scripts/health.sh`            | Health-Check, Telegram-Meldung bei Zustandswechsel                  |
| `deploy/scripts/sqlite-tool.js`       | SQLite-Kopie/Prüfung ohne `sqlite3`-CLI, Prüfung des nativen Moduls |
| `deploy/scripts/hq-token.sh`          | GitHub-App-Token für hq erneuern (root, alle 30 min)                |
| `deploy/scripts/gh-app-token.mjs`     | JWT + Installationstoken, nur Node-Bordmittel                       |
| `deploy/systemd/*.service`, `*.timer` | Dienste und Zeitpläne                                               |
| `deploy/caddy/Caddyfile`              | HTTPS für `intern.<domain>`                                         |
| `deploy/caddy/Caddyfile.lan-http`     | HTTP auf Port 80 im LAN, bis das Zertifikat da ist (Q2)             |
| `deploy/bakery.env.example`           | Umgebung von API und Verwaltung → `/etc/bakery/bakery.env`          |
| `deploy/ops.env.example`              | Telegram, restic, Deploy → `/etc/bakery/ops.env`                    |
| `deploy/caddy/caddy.env.example`      | Domain + DNS-Token → `/etc/caddy/bakery.env`                        |
| `deploy/tests/run-tests.sh`           | lokale Tests der Skripte (macOS/Linux, ohne root)                   |

## 1. Überblick

```
Handy / Laden-Tablet / Backstube-Tablet / Büro-PC
        │  WLAN der Bäckerei, https://intern.<domain>  (bis Q2: http://<IP der Box>)
        ▼
Caddy :443 (bis Q2 :80) ── /api/* ──► bakery-api   127.0.0.1:5000  (node, esbuild-Bundle)
                        └─ sonst ───► bakery-management  127.0.0.1:4201  (next start)
                                │
                                ├─ /var/lib/bakery/bakery.db      SQLite (WAL)
                                ├─ /var/lib/bakery/hq             hq-Lese-Klon (main)
                                ├─ /var/lib/bakery/hq-write       hq-Schreib-Klon, Branch app/edits (B5b)
                                └─ /var/lib/bakery/hq-write-main  zweiter Worktree davon auf main (Z9)
Timer: hq-Sync alle 10 min + 14:50/17:50 · Vorbestellungs-Snapshot 22:15 · Backup 23:30 ·
       Anonymisierung 23:45 · Health alle 5 min · GitHub-App-Token alle 30 min ·
       in der API: Push/PR + Snapshots alle 15 min
```

| Ort                                 | Inhalt                                                         |
| ----------------------------------- | -------------------------------------------------------------- |
| `/opt/bakery/repo.git`              | Bare-Klon von `H-Bakery/website`                               |
| `/opt/bakery/releases/<sha>-<Zeit>` | ein Build je Deploy (git-Worktree mit `node_modules` + `dist`) |
| `/opt/bakery/current`               | Symlink auf das aktive Release                                 |
| `/opt/bakery/src`                   | root-eigener Klon: Quelle für Units und Skripte                |
| `/opt/bakery/bin`                   | die Skripte aus `deploy/scripts` (aktualisiert jedes Deploy)   |
| `/etc/bakery/bakery.env`            | Konfiguration von API und Verwaltung (root:bakery 0640)        |
| `/etc/bakery/ops.env`               | Telegram, restic, Deploy (root:root 0600)                      |
| `/etc/bakery/restic-password`       | Schlüssel des Off-site-Backups (root:root 0600)                |
| `/etc/bakery/github-app.pem`        | privater Schlüssel der GitHub-App (root:root 0600, Q3)         |
| `/etc/bakery/hq-token`              | daraus erzeugtes hq-Token, 1 h gültig (root:bakery 0640)       |
| `/var/lib/bakery/`                  | Daten: DB, hq-Klone, `backup/`, `state/`                       |
| `journalctl -u bakery-*`            | alle Logs                                                      |

Dienste: `bakery-api`, `bakery-management` (laufen dauerhaft, `Restart=always`), dazu
`bakery-hq-sync`, `bakery-backup`, `bakery-health`, `bakery-anonymize`,
`bakery-snapshot-preorders` als Timer. Alles läuft als
Benutzer `bakery` – bis auf `bakery-hq-token` (root, Timer alle 30 min), das als Einziges den
Schlüssel der GitHub-App liest.
Die Zeitpläne stehen ausdrücklich in `Europe/Berlin`.

**Rechte – nicht lockern.** `ops.env` und `restic-password` kann der Benutzer `bakery` nicht
lesen: systemd liest `ops.env` als root und gibt die Werte nur an `bakery-backup` und
`bakery-health` weiter, das restic-Passwort bekommt nur `bakery-backup` (`LoadCredential=`,
systemd ≥ 247). Wer die API übernimmt, kommt so nicht an Telegram-Token und Backup-Zugang.
`/opt/bakery` gehört root; `bakery` darf nur `releases/` und `repo.git` beschreiben, denn dort
laufen `npm ci` und der Build. Was root ausführt (Skripte in `bin/`, Units), kommt aus dem
root-eigenen Klon `src/`, nie aus einem Release. Den Schlüssel der GitHub-App
(`github-app.pem`) liest nur `bakery-hq-token`; `bakery` sieht nur das daraus erzeugte Token,
das eine Stunde gilt und nur für hq taugt (Contents + Pull requests).

### 1.1 Vor einer Änderung an `deploy/`

- **Neue Geheimnisse der Betriebs-Skripte gehören in `ops.env`, nie in `bakery.env`.** `bakery.env`
  kann der Benutzer `bakery` lesen - und damit jeder, der die API oder ein npm-Skript übernimmt.
- **`NEXT_PUBLIC_*` werden beim Build eingebacken.** Eine Änderung in `bakery.env` wirkt erst nach
  `deploy.sh --rebuild` (§4).
- **Braucht der Build eine neue Variable, sie in `DEPLOY_BUILD_ENV_KEYS` freigeben**
  (`deploy/scripts/deploy.sh`, Vorgabe: `NEXT_PUBLIC_*`, `API_URL`, `HQ_*_DIR`, `TZ`) - nicht die
  geleerte Umgebung (`env -i`) des Builds aushebeln. npm-Skripte sind fremder Code.
- **Was root ausführt, nie aus einem Release** (das gehört `bakery`), sondern aus `/opt/bakery/src`.
- **Node 22 LTS** auf der Box (§3.3).
- **Testen:** `deploy/tests/run-tests.sh` (macOS/Linux, ohne root, fünf Ports ab 5120 -
  `TEST_PORT_BASE` -, nur synthetische Daten). Nicht abgedeckt sind `install.sh`, die systemd-Units,
  Caddy, restic gegen ein echtes Repository und `npm ci`/Build im Release - das braucht die Box.

## 2. Wer macht was

| Aufgabe                                           | Wer                          | Wann                            |
| ------------------------------------------------- | ---------------------------- | ------------------------------- |
| Box kaufen, Router: feste IP, DNS-Zugang (Q1, Q2) | Inhaber                      | vor Inbetriebnahme              |
| GitHub-Token für hq (Q3), Backup-Ziel (Q4)        | Inhaber                      | vor Inbetriebnahme              |
| Box einrichten, Deploy, Updates                   | Entwickler                   | nach Bedarf, nie 02–13 Uhr      |
| Telegram-Alarm lesen und reagieren                | Entwickler (+ Inhaber)       | sofort                          |
| Tägliche 5-Minuten-Prüfung (M3)                   | Entwickler                   | täglich bis 24.12.              |
| Restore-Übung                                     | Entwickler mit Inhaber       | vor M0 (14.11.), dann monatlich |
| Entscheidung „auf Papier umstellen"               | wer im Laden/Backstube steht | wenn die App > 10 min blockiert |
| restic-Passwort im Passwort-Safe                  | Inhaber                      | bei Inbetriebnahme              |

**Deploy-Fenster:** nachmittags nach Ladenschluss, Montag (Ruhetag) bevorzugt. Nie zwischen
02:00 und 13:00 (Backstube und Laden arbeiten), nie Freitag nach 14:00 (Samstags-Backzettel).

## 3. Inbetriebnahme der Box

### 3.1 Hardware und Betriebssystem

1. Raspberry Pi 5 (8 GB) mit NVMe-SSD **oder** ein Mini-PC (x86_64). Notlösung: der Büro-PC mit
   demselben Debian-Setup (roadmap §8).
2. Betriebssystem: Raspberry Pi OS Lite 64-bit (Debian 12) bzw. Debian 12 ohne Desktop. Vom
   SSD booten, nicht von der SD-Karte.
3. Beim Flashen: Hostname `bakery-box`, ein Admin-Benutzer mit SSH-Schlüssel, **kein**
   Passwort-Login.
4. Erste Anmeldung, dann:

   ```bash
   sudo apt update && sudo apt full-upgrade -y
   sudo apt install -y unattended-upgrades git curl sqlite3 restic openssl ufw
   sudo dpkg-reconfigure -plow unattended-upgrades
   ```

**Vorläufig (Entscheidung 2026-11-08): der Agenten-Pi `robot0`** (Pi 5, 4 GB, Debian 13), auf
dem auch die Agenten (OpenClaw) laufen – Schritte 1–3 entfallen. Vor `install.sh` prüfen,
dass die Ports frei sind (`sudo ss -ltnp | grep -E ':(80|443|5000|4201) '`). 4 GB reichen für
den Betrieb, knapp aber für `npm ci` + Build (`DEPLOY_NODE_OPTIONS`, Vorgabe
`--max-old-space-size=4096`): vor dem ersten Deploy Swap auf mindestens 4 GB setzen
(`/etc/dphys-swapfile` bzw. zram) und nicht um 14:30/17:30 deployen (Kassen-Pipeline der
Agenten). Die Agenten und ihre Dateien bleiben, wie sie sind – die Units
der App laufen mit `ProtectHome=yes` und sehen kein Home-Verzeichnis.

### 3.2 Netzwerk

1. Box per **Kabel** an den Router (WLAN nur für die Geräte).
2. Im Router eine **feste IP** für die Box vergeben (DHCP-Reservierung), z. B. `192.168.178.20` (Q2).
3. **WLAN in der Backstube testen** (Tablet an den Arbeitsplatz, Seite laden). Schwach → Access
   Point oder ausgedruckter Backzettel (roadmap §8).
4. FRITZ!Box und andere Router mit **DNS-Rebind-Schutz** blockieren öffentliche Namen, die auf
   eine LAN-IP zeigen. Ausnahme eintragen: FRITZ!Box → Heimnetz → Netzwerk →
   Netzwerkeinstellungen → DNS-Rebind-Schutz → `intern.<domain>`. Ohne diese Ausnahme lädt
   `https://intern.<domain>` auf keinem Gerät.

### 3.3 Node.js

Die Units erwarten Node unter `/usr/bin/node`. Node 20 hat seit 30.04.2026 keine
Sicherheitsupdates mehr; **Node 22 LTS** nehmen (die API wird für `node20` gebaut und läuft
darauf unverändert):

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/nodesource_setup.sh
less /tmp/nodesource_setup.sh          # lesen, dann:
sudo bash /tmp/nodesource_setup.sh && sudo apt install -y nodejs
node -v                                # v22.x
```

### 3.4 Caddy mit DNS-Plugin

Für den LAN-HTTP-Betrieb bis Q2 (§3.7) reichen die ersten beiden Zeilen; Plugin und `hold`
kommen erst mit dem Zertifikat.

```bash
# Caddy-Paketquelle laut https://caddyserver.com/docs/install#debian-ubuntu-raspbian, dann:
sudo apt install -y caddy
sudo caddy add-package github.com/caddy-dns/desec   # Plugin je nach Antwort auf Q2, siehe 3.7
sudo apt-mark hold caddy                             # sonst überschreibt apt das Plugin-Binary
caddy list-modules | grep dns.providers              # muss den Anbieter zeigen
```

### 3.5 install.sh

```bash
git clone https://github.com/H-Bakery/website.git ~/website
sudo ~/website/deploy/scripts/install.sh --apt
```

Das Skript legt an bzw. prüft (jeder Schritt ist wiederholbar):

- Zeitzone `Europe/Berlin`, Benutzer `bakery` (System-Benutzer, Home `/var/lib/bakery`)
- `/etc/bakery/bakery.env` und `ops.env` aus den Vorlagen, `JWT_SECRET` und
  `/etc/bakery/restic-password` zufällig erzeugt. Vorhandene Dateien bleiben unangetastet (nur
  die Rechte von `ops.env`/`restic-password` werden auf root:root 0600 nachgezogen); neue
  Schlüssel aus den Vorlagen werden als WARNUNG gemeldet.
- `/etc/caddy/bakery.env` und `/etc/caddy/Caddyfile` (eine vorhandene Caddyfile wird gesichert):
  `Caddyfile.lan-http`, solange dort `BAKERY_LAN_HTTP=1` steht oder die Domain noch der
  Platzhalter ist, sonst die HTTPS-`Caddyfile` (§3.7)
- GitHub-App (§3.6): Rechte von `github-app.pem` (root:root 0600) und `hq-token`
  (root:bakery 0640) nachziehen; fehlt das Token oder ist es älter als 40 min, gleich eins holen.
  Fehlt der Schlüssel, nur eine WARNUNG.
- Bare-Klon `/opt/bakery/repo.git`, root-eigener Klon `/opt/bakery/src`, hq-Lese-Klon (sobald
  ein Token da ist – App-Token-Datei oder fester `HQ_GITHUB_TOKEN`; es erreicht git nur über
  die Umgebung, nie über die Befehlszeile). Einen **schon vorhandenen** hq-Klon markiert
  `install.sh` nicht selbst als Lese-Klon (das würde die Schutzprüfung von `hq-sync.sh`
  aushebeln), sondern meldet ihn – Markierung dann von Hand, §6.
- hq-Schreib-Klon `HQ_WRITE_DIR` auf Branch `app/edits` (Markierung `bakery.role=write-clone`)
  und daneben der Snapshot-Worktree `HQ_SNAPSHOT_DIR` auf `main` (§6.1) – ebenfalls erst mit
  einem Token, einen vorhandenen Klon fasst `install.sh` nicht an.
- Skripte nach `/opt/bakery/bin`, Units nach `/etc/systemd/system`, Timer aktiviert (auch
  `bakery-hq-token.timer`). Nach dem ersten Deploy genügt `sudo /opt/bakery/bin/install.sh`:
  Vorlagen, Units und Caddyfiles nimmt es dann aus `/opt/bakery/src`, das `deploy.sh` auf dem
  aktiven Commit hält. Davor (dort steht noch `main`) den Klon von oben nehmen.

**Sofort danach:** den Inhalt von `/etc/bakery/restic-password` in den Passwort-Safe des Inhabers.
Ohne dieses Passwort ist jedes Off-site-Backup wertlos.

### 3.6 Konfiguration ausfüllen

```bash
sudoedit /etc/bakery/bakery.env    # CORS_ORIGIN (bis Q2 http://<IP der Box>), HQ_GITHUB_TOKEN_FILE; NEXT_PUBLIC_API_URL leer lassen
sudoedit /etc/bakery/ops.env       # GH_APP_ID (Q3), TELEGRAM_*, RESTIC_REPOSITORY + Zugang (Q4)
sudoedit /etc/caddy/bakery.env     # bis Q2: BAKERY_LAN_HTTP=1; danach BAKERY_DOMAIN, ACME_EMAIL, ACME_DNS_*
sudo ~/website/deploy/scripts/install.sh   # noch einmal: holt das App-Token, legt die hq-Klone an
```

**GitHub-App statt PAT (Q3, Entscheidung 2026-11-08).** Die Box benutzt die vorhandene
GitHub-App der Agenten statt eines langlebigen Tokens. `bakery-hq-token.timer` (root, beim Start
und alle 30 min) erzeugt mit dem privaten Schlüssel ein **Installationstoken**: eine Stunde
gültig, nur für `H-Bakery/hq` (das Repo aus `HQ_REPO_URL`), nur Contents + Pull requests
schreiben (`GH_APP_PERMISSIONS`). Es landet atomar in `/etc/bakery/hq-token`; API (B5b, Z9),
`hq-sync.sh` und `install.sh` lesen die Datei **bei jeder Verwendung** neu. Fehlt sie oder ist
sie leer, verhält sich alles wie ohne Token: Produktänderungen bleiben als Commits auf der Box,
`GET /api/hq-sync/status` nennt den Grund (`token.problem`: `missing`, `empty`, …). Ein fester
`HQ_GITHUB_TOKEN` gewinnt weiterhin, wenn er gesetzt ist.

1. Die App muss auf GitHub für `H-Bakery/hq` installiert sein (Organisation → Settings → GitHub
   Apps) und dort mindestens _Contents_ und _Pull requests_ mit Schreibrecht haben.
2. Schlüssel nach `/etc/bakery/github-app.pem`, **root:root 0600** – nie für `bakery` lesbar,
   nie ins Backup (`backup.sh` lässt ihn aus):
   `sudo install -m 600 -o root -g root <pem-Datei> /etc/bakery/github-app.pem`
3. `ops.env`: `GH_APP_ID=<App-ID>`, `GH_APP_KEY=/etc/bakery/github-app.pem`.
4. `bakery.env`: `HQ_GITHUB_TOKEN_FILE=/etc/bakery/hq-token`, `HQ_GITHUB_TOKEN=` leer.
5. `sudo systemctl start bakery-hq-token.service && journalctl -u bakery-hq-token -n 5`
   („Token für H-Bakery/hq erneuert"), dann `sudo systemctl restart bakery-api`.

Das Token steht nie im Log. `install.sh --check` meldet das Alter der Datei (über 60 min =
abgelaufen), der Health-Check alarmiert ab 70 min (`HQ_TOKEN_MAX_AGE_MIN`).

Format beider Dateien: `KEY=wert`, ohne `export`, ohne Leerzeichen um `=`. Sie werden von
systemd **und** von bash gelesen.

`NEXT_PUBLIC_API_URL` und `NEXT_PUBLIC_PILOT_MODE` werden beim Build in die Web-App eingebacken.
Wer sie ändert, muss neu bauen: `sudo /opt/bakery/bin/deploy.sh --rebuild`. `NEXT_PUBLIC_API_URL`
bleibt im Normalfall **leer** (F4): die Verwaltung fragt `/api` auf der eigenen Origin, Caddy
schickt es an die API. `API_URL` liest die Verwaltung zur Laufzeit (kein Rebuild). Solange
`NEXT_PUBLIC_API_URL` oder `CORS_ORIGIN` noch `example.` aus der Vorlage enthalten, bricht
`deploy.sh` vor dem Build ab, und `install.sh --check` meldet es. Eine Domain braucht es dafür
nicht: im LAN-HTTP-Betrieb ist `CORS_ORIGIN=http://<IP der Box>`.

`HEALTH_TLS_HOST` in `ops.env` auf `intern.<domain>` setzen, sobald das Zertifikat da ist (§3.7;
im LAN-HTTP-Betrieb leer lassen):
dann prüft der Health-Check HTTPS über Caddy und meldet, wenn das Zertifikat in weniger als 14
Tagen abläuft – eine ausgefallene DNS-01-Erneuerung fällt so Wochen vor dem Ablauf auf.

Telegram: mit @BotFather einen eigenen Bot „Bäckerei Box" anlegen (nicht Annas Bot), dem Bot im
gewünschten Chat schreiben, die Chat-ID über `https://api.telegram.org/bot<TOKEN>/getUpdates`
ablesen.

**Bankverbindung für Rechnungen.** Die Ausgangsrechnungen (`/admin/rechnungen`,
[domains/rechnungen.md](domains/rechnungen.md)) drucken die Bankverbindung der Bäckerei und
schreiben sie in die ZUGFeRD-XML. Sie steht nicht im öffentlichen Repo, sondern in
`/etc/bakery/bakery.env`:

```bash
sudoedit /etc/bakery/bakery.env
#   INVOICE_IBAN="DE.. .... .... .... .... .."     Leerzeichen erlaubt, dann in Anführungszeichen
#   INVOICE_BIC=........
#   INVOICE_ACCOUNT_HOLDER="Vorname Nachname"
#   INVOICE_BANK_NAME="Name der Bank"              optional, nur Fußzeile
sudo systemctl restart bakery-api                  # kein Rebuild nötig
```

Eine Box, deren `bakery.env` älter ist als diese Funktion, hat die Zeilen noch nicht - von Hand
ergänzen (Vorlage: `deploy/bakery.env.example`). Prüfen: als Inhaber `/admin/rechnungen` öffnen und
einen Entwurf anlegen; fehlt etwas oder ist die IBAN falsch (Prüfziffer), steht dort
„Die Bankverbindung der Bäckerei ist auf der Box nicht eingerichtet …“ und „Ausstellen“ wird
abgelehnt. Die Tabellen `invoices` / `invoice_lines` legt die Migration beim ersten Start der API
nach dem Deploy an (wie jede Migration, §4). Die Rechnungen liegen in der SQLite-Datenbank und sind
damit im Backup (§5) - **auch die ausgestellten PDF-Dateien selbst** (Spalte `invoices.pdf` mit
SHA-256, etwa 40 kB je Rechnung): es gibt kein eigenes Verzeichnis, das zusätzlich gesichert werden
müsste. Ausgestellte Rechnungen werden **nicht** nach 90 Tagen anonymisiert (Aufbewahrung § 14b
UStG); liegengebliebene Entwürfe verlieren im nächtlichen Lauf Name und Anschrift.

- **Schriften:** das PDF braucht `apps/bakery-api/assets/fonts/LiberationSans-*.ttf` aus dem
  Release (kommen mit dem Repo, nichts zu installieren). Fehlen sie, steht beim Start der API
  `[WARN] Rechnungs-PDF: Schriften nicht gefunden …` im Journal
  (`journalctl -u bakery-api | grep Rechnungs-PDF`), der Entwurf zeigt einen roten Hinweis und
  „Ausstellen“ antwortet mit 503 `invoice_fonts_missing` - es wird nichts halb ausgestellt.
  Abhilfe: Release prüfen bzw. neu deployen; notfalls `INVOICE_FONTS_DIR` auf ein Verzeichnis mit
  beiden Dateien setzen.
- **Anmeldung:** Rechnungen gibt es nur mit Benutzername und Passwort, nicht mit der PIN am
  Laden-Tablet.
- **Rollback:** die Migration der Rechnungstabellen lässt sich nicht zurückrollen, solange es
  ausgestellte oder stornierte Rechnungen gibt (`down` bricht ab). Das ist Absicht. Nur mit
  gesicherter Datenbank und `INVOICES_ALLOW_DROP=1` wird trotzdem gelöscht. Ein Rollback des
  Releases (§4.1) braucht das nicht: ältere Releases lassen die Tabellen einfach unbenutzt.

**Zeiterfassung (TASK-073).** Die Verwaltung erfasst keine Arbeitszeit; sie **liest** die
Ist-Zeiten alle 10 Minuten aus der eigenständigen Zeiterfassung (eigener Dienst, eigenes Gerät
oder als Übergang ein eigener Dienst auf derselben Box) über deren Integrationsvertrag v1
([api/dienstplan.md](api/dienstplan.md#ist-zeiten-aus-der-zeiterfassung-task-073)). Ohne
Einrichtung läuft alles normal weiter; „Stunden & Lohn“ zeigt dann „Zeiterfassung: nicht
eingerichtet“ und die Ist-Zeiten sind „keine Daten“, nie 0 h.

1. **Token anlegen - in der Zeiterfassung**, nicht hier: dort als Inhaber (Rolle `inhaber`, eigene
   Anmeldung) unter „Einstellungen“ → „Verwaltungssystem“ einen neuen Zugangsschlüssel anlegen
   (Bezeichnung „Verwaltung“). **Nur** „Arbeitszeiten (Sitzungen)“ (`time-entries:read`) und
   „Monatsstatus und Monatssummen“ (`months:read`) anhaken. „Personenliste“ (`employees:read`) ist
   vorbelegt und wird nicht gebraucht - abwählen. **Nie** „Krank getrennt ausweisen“
   (`absences-health:read`) - die Verwaltung speichert keine Gesundheitsdaten. Der Schlüssel
   (`ze_int_…`, 50 Zeichen) wird **nur einmal** angezeigt: direkt in Schritt 3 kopieren, nirgends
   sonst ablegen (kein Chat, keine Datei im Repo).
2. **Netz freigeben - in der Zeiterfassung:** die Adresse, von der die Box anfragt, muss in deren
   `ZE_INTEGRATION_ALLOWED_CIDRS` liegen (Vorgabe: das LAN). Läuft die Zeiterfassung auf derselben
   Box und wird über `127.0.0.1` angesprochen, muss `127.0.0.1/32` darin stehen. Sonst antwortet
   sie `403` und die Statuszeile meldet „verweigert den Zugriff - Berechtigung des Tokens und
   freigegebenes Netz prüfen“.
3. **Auf der Box eintragen** und die API neu starten (kein Rebuild nötig):

   ```bash
   sudoedit /etc/bakery/bakery.env
   #   ZEITERFASSUNG_URL=http://<host>:<port>/api/integration/v1
   #   ZEITERFASSUNG_TOKEN=ze_int_...
   sudo systemctl restart bakery-api
   journalctl -u bakery-api --since '-2 min' | grep -i zeiterfassung
   ```

   Erwartet: `[zeiterfassung] Abruf alle 600 s von http://…` und kurz danach
   `[zeiterfassung] Abruf in Ordnung`. Der Token steht nie im Journal. Fehlt eine der beiden
   Zeilen oder hat der Token nicht das Format `ze_int_…`, meldet das Journal das ohne Abruf und
   die Statuszeile zeigt „nicht erreichbar“ mit dem Grund.

4. **Prüfen:** als Inhaber „Dienstplan → Stunden & Lohn“ öffnen: „Zeiterfassung: verbunden, Stand
   HH:MM“. Steht dort „In der Zeiterfassung ohne Zuordnung: n Personen“, in der Zeiterfassung bei
   diesen Personen `externalRef` auf `bakery-employee:<Nr.>` setzen (die Nummer ist die
   Mitarbeiter-Nummer der Verwaltung, sichtbar in der Adresse des Profils
   `/admin/dienstplan/mitarbeiter/<Nr.>`); die nächste Runde ordnet sie zu.

**Token wechseln** (z. B. jährlich, oder sofort, wenn er irgendwo sichtbar war): in der
Zeiterfassung einen neuen Schlüssel mit denselben zwei Berechtigungen anlegen, in `bakery.env` ersetzen,
`sudo systemctl restart bakery-api`, Statuszeile prüfen - erst dann den alten Schlüssel in der
Zeiterfassung widerrufen. Ein widerrufener oder falscher Schlüssel zeigt „lehnt den
Zugangsschlüssel ab - bitte den Token prüfen“; die schon gelesenen Zeiten bleiben stehen.
**Abschalten:** beide Zeilen leeren und die API neu starten - die Lesekopie bleibt in der
Datenbank (wird nach zwei Jahren gelöscht), es wird nichts mehr abgerufen. Über reines HTTP im LAN
schützt den Token nur die WLAN-Verschlüsselung (Vertrag, „Transport and auth“).

**WhatsApp-Eingang (TASK-093).** Der Empfänger auf der Box (zweites verknüpftes WhatsApp-Gerät) legt
erkannte Warenkorb-Bestellungen über `POST /api/eingang/whatsapp` ab ([api/eingang.md](api/eingang.md)).
Die Verwaltung zeigt sie unter Vorbestellungen → „WhatsApp-Eingang“; erst „Speichern“ in der
Erfassungsmaske macht daraus eine Vorbestellung. **Ohne Token bleibt der Eingang aus** (503
`not_configured`), alles andere läuft normal.

```bash
openssl rand -hex 32                 # den Wert nirgends sonst ablegen (kein Chat, keine Datei im Repo)
sudoedit /etc/bakery/bakery.env      #   WHATSAPP_EINGANG_TOKEN=<Wert>   (derselbe Wert beim Empfänger)
sudo systemctl restart bakery-api
```

Das Token muss **mindestens 32 Zeichen** haben (`openssl rand -hex 32` hat 64); ein kürzeres gilt als
nicht eingerichtet (503, im Journal einmal eine Warnung ohne den Wert).

**Der Pfad ist nur lokal erreichbar.** Der Empfänger ruft die API direkt auf `127.0.0.1:5000` auf, nicht
über Caddy. Beide Caddyfiles antworten auf `/api/eingang/whatsapp` mit 404. `deploy.sh` installiert die
Caddyfile **nicht** (es warnt nur, wenn `/etc/caddy/Caddyfile` nicht zur Vorlage passt) - nach dem
Deploy, der diese Änderung bringt, einmal:

```bash
sudo /opt/bakery/bin/install.sh      # sichert die alte Caddyfile, installiert die neue
sudo systemctl reload caddy          # (restart tut es auch)
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://<Adresse der Box>/api/eingang/whatsapp   # 404 über Caddy
```

**Beiträge (TASK-101).** Der Marketing-Agent auf der Box spricht `/api/beitraege/agent/*` mit eigenem Token
(`MARKETING_AGENT_TOKEN` in `/etc/bakery/bakery.env`, mindestens 32 Zeichen, sonst 503) über Loopback; beide
Caddyfiles antworten dort von außen mit 404 und lassen für `POST /api/beitraege/medien` 101 MB zu - die
Caddyfile also wie oben neu installieren (`install.sh`, `reload caddy`). Uploads liegen in `MEDIEN_DIR`
(`/var/lib/bakery/medien`, von `install.sh` angelegt, Besitzer `bakery`; die API warnt beim Start laut, wenn der Ordner nicht beschreibbar ist; `backup.sh` sichert ihn off-site mit). WhatsApp schreibt im Veröffentlichungslauf nur in `BEITRAEGE_TEST_LOG` (Status wird von Hand geteilt); Instagram/Facebook siehe unten (TASK-102).
Details: [api/beitraege.md](api/beitraege.md).

**Instagram und Facebook veröffentlichen (TASK-102).** Technik: [api/beitraege-kanaele.md](api/beitraege-kanaele.md).
Ohne die folgenden Schritte meldet jeder Beitrag in diesen Kanälen „nicht eingerichtet“ (nichts wird gepostet).

1. _Meta-App anlegen_ (Inhaber): <https://developers.facebook.com/apps> → App erstellen, Typ „Business“.
   Der Entwicklermodus genügt, solange nur eigene Konten bedient werden (kein App-Review). Produkte
   „Facebook Login for Business“ bzw. die Instagram-API hinzufügen; Rechte `instagram_basic`,
   `instagram_content_publish`, `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`
   (Video zusätzlich `publish_video`). **App-ID und App-Geheimnis notieren** - sie sind Pflicht (Schritt 4).
2. _Instagram-Business-Konto mit einer Facebook-Seite verbinden_: Instagram-App → Einstellungen →
   Kontotyp auf „Professionell/Business“ → mit der Facebook-Seite verknüpfen (gibt es keine Seite,
   eine nur dafür anlegen). Wer die Seite verwaltet, erzeugt das Token.
3. _Token erzeugen._ **Die Meta-Doku widerspricht sich bei der Token-Art**, deshalb zwei Wege; die
   Probe (Schritt 5) zeigt, welcher funktioniert:
   - _Weg A (Standard): langlebiges Seiten-Token._ Im Graph-API-Explorer
     (<https://developers.facebook.com/tools/explorer>) ein Nutzer-Token mit den Rechten oben erzeugen und
     dort (nicht im Terminal, nicht als URL im Browserverlauf) gegen ein ca. 60 Tage gültiges Token
     tauschen (`fb_exchange_token`); will man es doch am Terminal tun, dann nur als POST mit
     `curl --data-urlencode` und Werten aus Dateien bzw. `read -s`, nie als URL mit `client_secret=`.
     Mit dem langlebigen Nutzer-Token `GET /<Nutzer-ID>/accounts` aufrufen: das `access_token` der
     Seite läuft nicht zeitlich ab (kann aber ungültig werden: Passwortwechsel, App entfernt,
     Rollenänderung). Dort auch `IG_USER_ID` (`GET /<Seiten-ID>?fields=instagram_business_account`)
     und `FB_PAGE_ID` ablesen.
   - _Weg B (Ersatz): System-User-Token_ im Meta Business Manager (Business-Einstellungen → Systemnutzer
     → Token erzeugen, Seite und Instagram-Konto als Ressource zuweisen, gleiche Rechte). Wählen, wenn
     `meta-check` das Seiten-Token als ungültig, ohne Rechte oder mit falscher Seite meldet.
     Nie in Chat, Repo oder Log einfügen.
4. _Auf der Box ablegen_ (Eingabe per Stdin, nicht als Argument): Token
   `sudo install -m 640 -o root -g bakery /dev/stdin /etc/bakery/meta-token`, App-Geheimnis genauso nach
   `/etc/bakery/meta-app-secret`. In `/etc/bakery/bakery.env`: `META_TOKEN_FILE=/etc/bakery/meta-token`,
   `IG_USER_ID=…`, `FB_PAGE_ID=…`, `META_APP_ID=…`, `META_APP_SECRET_FILE=/etc/bakery/meta-app-secret`.
   **App-ID und -Geheimnis sind Pflicht:** nur damit kann die API per `debug_token` Ablauf, Rechte und die
   Seite prüfen; ohne sie bleibt „verbunden (Ablauf unbekannt)“. Für Instagram außerdem
   `EXTERN_BASIS_URL=https://…` (öffentliche Adresse der VM; die Medien-Links stellt die VM aus,
   ein Signier-Geheimnis für Medien gibt es nicht mehr). Alle Dateien
   dürfen für andere nicht lesbar sein (sonst warnt die API beim Start). `sudo systemctl restart bakery-api`.
5. _Prüfen_ (Inhaber-Probe): `sudo -u bakery node /opt/bakery/dist/apps/bakery-api/bundle/cli.js meta-check`
   (mit der Umgebung der API) oder Beiträge → Einstellungen. Erwartet: Token gültig, alle Rechte,
   Seite = `FB_PAGE_ID`, Ablaufdatum bzw. „Meta meldet keinen Ablauf“, öffentlicher Zugang gesetzt. Dann den
   Kanal einschalten und je Kanal einen **Testbeitrag** (Foto, danach Video) freigeben. Hier bestätigen sich
   auch die in der Doku unsicheren Punkte (Token-Art, `debug_token`-Felder, Videoformate); bis dahin ist
   TASK-102 nicht abgenommen.
6. _Token erneuern_ (Hinweis „Token erneuern“ am Beitrag oder rot in den Einstellungen): wie Schritt 3,
   neue Datei an dieselbe Stelle (`META_TOKEN_FILE` wird bei jedem Aufruf neu gelesen, kein Neustart),
   `meta-check`, am Beitrag „erneut“. „Neu prüfen“ in den Einstellungen geht höchstens einmal je Minute.
7. _Kanal abschalten_: Beiträge → Einstellungen → Schalter aus (sofort wirksam; offene Beiträge dieses
   Kanals werden übersprungen). Zugang endgültig kappen: Datei `/etc/bakery/meta-token` löschen und die
   App in den Facebook-Einstellungen entfernen.

**Video-Werkzeug für den Marketing-Agenten (TASK-103).** Jedes Release enthält `tools/marketing-video/` (Quelltext
aus dem Git-Worktree, ohne Testmedien und Ausgaben; kein Build nötig), aktiv unter
`/opt/bakery/current/tools/marketing-video/cli.mjs`. `deploy.sh` warnt, wenn es fehlt. Gerendert wird als Benutzer
`robot` (der Agent), nicht als `bakery`: `node /opt/bakery/current/tools/marketing-video/cli.mjs render --vorlage … --daten … --aus … --chromium /usr/bin/chromium --workers 2`. Voraussetzungen: `ffmpeg`/`ffprobe` (apt). **Einmal
vorwärmen:** das Werkzeug ruft `npx hyperframes@0.10.46`, das beim ersten Mal aus dem Netz geladen wird
(Cache `~/.cache/hyperframes` und npx-Cache des Benutzers). Darum als `robot` einmal von Hand
`npx --yes hyperframes@0.10.46 --version` und einen Beispiel-Render (`--klein`) laufen lassen, bevor der Agent es
braucht. Das fertige Video lädt der Agent mit `POST /api/beitraege/agent/medien` hoch (Details in
[api/beitraege.md](api/beitraege.md)).

**WhatsApp-Antworten (TASK-094, Standard aus).** Mit `WHATSAPP_ANTWORTEN=an` in `/etc/bakery/bakery.env`
(und `sudo systemctl restart bakery-api`) legt die API Aufträge für den Empfänger an: eine Reaktion
👀 / 💤 auf jede neue Warenkorb-Bestellung, ✅ nach dem Speichern, dazu die Texte, die die Verkäuferin in
der Verwaltung freigibt (Bestätigung, Rückfrage). Der Empfänger hat einen **zweiten, eigenen Schalter**
(`SENDEN=1`); beide müssen an sein. Ohne `an` entstehen keine Reaktionen und keine Aufträge, und der Ausgang liefert eine leere Liste; Folgenachrichten des Kunden (`/nachricht`) werden trotzdem am Eintrag gespeichert (und mit ihm anonymisiert).
Die Verwaltung erklärt dann am Eintrag, warum nichts gesendet wird. Aus- und Einschalten ist jederzeit
möglich; Aufträge, die beim Ausschalten noch warteten, gehen erst wieder hinaus, wenn der Schalter an ist
(und der Chat in den letzten 7 Tagen geschrieben hat).

**KI-Vorschläge für Freitext (TASK-095, Standard aus).** Ein lokales, OpenAI-kompatibles Sprachmodell liest
Freitext-Nachrichten des WhatsApp-Eingangs und schlägt Einträge vor (Vertrag: `docs/api/eingang.md`). In
`/etc/bakery/bakery.env`:

```bash
LLM_BASE_URL=http://<Adresse des Modell-Rechners>:8080/v1   # Tailnet o. ä.; leer = aus
LLM_MODEL=<Modellname>
LLM_API_KEY_FILE=/etc/bakery/llm-api-key
# optional: LLM_TIMEOUT_MS=60000  LLM_REASONING_EFFORT=none  SHOP_NAME="<Name der Bäckerei>"
```

Der **Schlüssel steht in einer Datei, nie in der Umgebung**: `/etc/bakery/llm-api-key`, Modus 600, Eigentümer
der Benutzer der API (`install -m 600 -o bakery -g bakery /dev/null /etc/bakery/llm-api-key`, dann den
Schlüssel hineinschreiben - nicht per Kommandozeile, sie landet sonst im Shell-Verlauf). Danach
`sudo systemctl restart bakery-api`.

- **Ausschalten:** `LLM_BASE_URL` leeren (oder die Zeile auskommentieren) und `bakery-api` neu starten. Der
  Endpunkt antwortet wieder 204; bestehende KI-Einträge bleiben und werden wie alle anonymisiert. Ist der
  Rechner nur nicht erreichbar, antwortet die API 503 `llm_unavailable` und der Empfänger wiederholt bis 6 h
  - kein Handeln nötig.
- **Datenschutz:** Kundentexte gehen nur an dieses Modell im eigenen Netz. Die API hält jede Anfrage unter
  6000 Token (geschätzt, Verlauf und Katalog werden gekürzt, sonst abgelehnt) und sendet **keine** Sitzungs-
  oder Gesprächs-ID. Der Modell-Server schreibt seinen Gesprächs-Cache erst ab 8192 Token auf die Platte -
  die Anfragen der Bäckerei bleiben darunter und landen dort nie. Im Journal der API steht nie Text, Nummer
  oder Name, nur `KI: ergebnis=… dauer_ms=…`. Der Schlüssel ist nur für die Bäckerei gedacht (eigener
  Schlüssel, kein geteilter), und der Port des Modells sollte im Netz nur für die Box erreichbar sein.
- **Großer Katalog:** wird die Anfrage zu lang, fällt zuerst der Verlauf (Kontext) weg, dann der nicht erwähnte Teil des Katalogs; passt es dann nicht, wird die Nachricht abgelehnt (`zu_lang`). Die API fragt höchstens 2 Aufrufe gleichzeitig, bis zu 10 warten; ist die Schlange voll, antwortet sie 503 und der Empfänger wiederholt. Eine Schlüsseldatei mit weiteren Rechten als 0640 meldet die API einmal im Journal.
- **Auswertung:** der Inhaber sieht unter Vorbestellungen → WhatsApp-Eingang die Zähler der letzten 30 Tage
  (vorgeschlagen / übernommen / verworfen / „Kein Bestellwunsch“ / Modellfehler / zu lang).
- **Spitznamen:** `auch_genannt: [Wecke, Semmeln]` im Frontmatter der hq-Produktdatei (in hq, nicht hier).
- **Prüfen gegen das echte Modell** (nicht in CI, erfundene Nachrichten): `node tools/llm-probe/probe.js --base-url … --model … --key-file …`, siehe `tools/llm-probe/README.md`.

**Assistent in der Verwaltung (TASK-096, Standard aus).** Chat in der Verwaltung für den Inhaber (Knopf „Assistent“
in der Kopfzeile, Strg/Cmd+K). Er braucht **dasselbe Modell** wie die KI-Vorschläge - es gibt keine eigene
Einrichtung: sind `LLM_BASE_URL`, `LLM_MODEL` und `LLM_API_KEY_FILE` gesetzt (siehe oben), erscheint der Knopf nach
dem nächsten Laden der Verwaltung; ohne sie gibt es ihn nicht (`GET /api/assistent/status` → `aktiv: false`).
Vertrag, Werkzeuge und Grenzen: [docs/api/assistent.md](api/assistent.md).

- **Caddy:** die Antwort kommt als Strom (Server-Sent Events). `deploy/caddy/Caddyfile` und `Caddyfile.lan-http`
  haben dafür einen eigenen Block `handle /api/assistent/*` mit `flush_interval -1` und ohne Antwortkompression -
  nach einem Update `sudo /opt/bakery/bin/install.sh && sudo systemctl reload caddy` (wie beim WhatsApp-Eingang). Ohne
  das erscheint die Antwort erst am Ende.
- **Ausschalten:** `LLM_BASE_URL` leeren und `bakery-api` neu starten (schaltet auch die KI-Vorschläge aus), oder den
  Schlüssel der Bäckerei am Modell-Rechner sperren - dann meldet der Assistent „nicht erreichbar“ und die Verwaltung
  bietet nur die Seitensuche ohne Modell an.
- **Last:** höchstens eine Frage zugleich (die zweite bekommt „beschäftigt“), 20 Fragen je Stunde und Nutzer, 90 s je
  Frage; der Modell-Rechner wird geteilt. Der Assistent (1 Lauf) und die WhatsApp-Freitexte (TASK-095, höchstens 2
  zugleich) teilen sich denselben Modell-Rechner: zusammen **höchstens 3 gleichzeitige Anfragen** der Bäckerei.
- **Datenschutz:** nie an das Modell gehen Löhne, Steuern, Bankdaten, IBANs, Passwörter, Telefonnummern, Anschriften
  und Notizen (feste Werkzeugliste, Pfad-Allowlist und Schlüssel-Sperrliste in `assistent-tools.ts`). Dienstplan-Namen
  und -zeiten gehen mit (Entscheidung des Inhabers 2026-12-15). Im Journal steht je Frage eine Zeile ohne Inhalt:
  `[assistent] nutzer=… dauer=…ms runden=… werkzeuge=… token=… unbelegt=… ausgang=…` (`unbelegt` = Zahl der Zahlen in der Antwort, die in keinem Ergebnis stehen).
- **Prüfen gegen das echte Modell** (nicht in CI, erfundene Daten): `node tools/assistent-probe/probe.js --base-url … --model … --key-file …`.

**Öffnungszeiten für 💤 / 👀** stellt der **Inhaber** in der Verwaltung ein (Vorbestellungen →
WhatsApp-Eingang, ganz unten; „Ladenzeiten übernehmen“ füllt die Zeiten der App ein). Ruhetage und
Feiertage aus dem Bäckereikalender zählen immer als geschlossen. **Ohne gespeicherte Einstellung gibt es
immer 👀.** „Zurücksetzen“ löscht die Einstellung. Jede Minute stellt die API offene Einträge mit 💤 auf
👀 um, sobald geöffnet ist (bedingtes UPDATE, mit mehreren Prozessen sicher). Die Einstellung steht in
`app_settings` (`whatsapp_oeffnungszeiten`).

Mengenbremsen (in der API, aus der Datenbank gezählt): je Chat 5 Texte pro 24 Stunden, 20 Texte pro Stunde
und 60 pro 24 Stunden insgesamt, 100 Reaktionen pro 24 Stunden. Ein Text hat höchstens 1000 Zeichen und
keine Links. Ein Auftrag, der 5-mal ausgegeben wurde, ohne „gesendet“ zu melden, bleibt `fehler` - die
Verwaltung zeigt „Senden fehlgeschlagen“ am Eintrag. Nach der Anonymisierung (14/30 Tage) sind Chat-Kennung,
Schlüssel und alle Texte gelöscht.

Prüfen: `curl -s -o /dev/null -w '%{http_code}\n' -X POST http://127.0.0.1:5000/api/eingang/whatsapp`
antwortet `401` (Token eingerichtet, keiner mitgeschickt), `503` heißt „nicht eingerichtet“ (oder Token
zu kurz). Von außen über Caddy kommt `404`. Token
wechseln: neuen Wert in `bakery.env` und beim Empfänger eintragen, API neu starten. Abschalten: Zeile
leeren, API neu starten. Rohtext, Nummer und Namen löscht der nächtliche `anonymize-preorders`
(14 Tage nach Erledigung, offene nach 30 Tagen).

**Spracheingabe für Rest am Abend (TASK-048/049).** Vor der Pilotfreigabe:

- [ ] HTTPS gemäß §3.7 einrichten. Beide Caddy-Profile erlauben den Mikrofonzugriff für dieselbe Origin. Die Aufnahme braucht einen sicheren Browserkontext mit HTTPS.
- [ ] Mitarbeitende schriftlich gemäß Art. 13 DSGVO über die Verarbeitung informieren. Die Nutzung ist freiwillig. Tippen bleibt gleichwertig. [Art. 13 DSGVO](https://eur-lex.europa.eu/eli/reg/2016/679/oj/deu)
- [ ] Nur bei Cloud-Nutzung (STT oder Claude) AVV/DPA für die genutzten Anbieter in hq ablegen.
- [ ] Bei Claude einen eigenen Workspace „Verwaltung“ und einen eigenen API-Schlüssel getrennt von den Agenten anlegen. Für den Workspace eine monatliche Ausgabengrenze in der Console setzen. [Claude-Workspace-Limits](https://platform.claude.com/docs/en/manage-claude/workspaces)
- [ ] Bei Cloud-STT eine harte Ausgabengrenze in der Console setzen. Bei Mistral den Workspace begrenzen. Bei OpenAI im Projekt das harte Limit aktivieren. [Mistral-Ausgabengrenzen](https://docs.mistral.ai/admin/billing-usage/usage-limits) · [OpenAI-Ausgabengrenzen](https://developers.openai.com/api/docs/guides/spend-limits)
- [ ] Das Pilotmodell anhand synthetischer Aufnahmen festlegen. Für lokale Erkennung den Server wie unten beschrieben messen. Beim Cloud-Vergleich gilt `gpt-transcribe` als OpenAI-Vorgabe. Die Mistral-Vorgabe `voxtral-mini-2602` ist als veraltet markiert. Den Nachfolger `voxtral-mini-transcribe-3-0` mit deutschen Aufnahmen am EU-Endpunkt mittesten. [Mistral-Modellstatus](https://docs.mistral.ai/models/voxtral-mini-transcribe-26-02) · [OpenAI-Transkriptionsdoku](https://developers.openai.com/api/docs/guides/speech-to-text)

Zur lokalen Freigabe siehe die Schritte unten. Für Mistral in `bakery.env`
`VOICE_ENABLED=1`, `VOICE_STT_PROVIDER=mistral` und `MISTRAL_API_KEY` setzen.
Für OpenAI `openai` und `OPENAI_API_KEY` setzen.
`VOICE_STT_MODEL` überschreibt die Vorgabe. Mit `ANTHROPIC_API_KEY` und
`VOICE_LLM_MODEL` (Vorgabe `claude-haiku-5-5`) kann die API Parser-Lücken an
Claude schicken. Die Schlüssel bleiben in der API-Umgebung. Nach Änderungen
reicht ein Neustart der API.

`VOICE_MONTHLY_BUDGET_EUR` (Vorgabe 10) steuert das Budget auf Basis lokaler
Kostenschätzungen. `VOICE_STT_USD_PER_MINUTE` überschreibt den Schätzwert
(0,003 USD/min für Mistral, 0,006 USD/min für OpenAI). Die harte Ausgabengrenze
gilt in der jeweiligen Anbieter-Console. `VOICE_RATE_PER_MINUTE` (10) und
`VOICE_RATE_PER_DAY` (150) begrenzen die Nutzung je Benutzer. Bei 80 % steht
einmal pro Monat eine Warnung im API-Journal und die Zählseite zeigt einen
Hinweis. [Spracheingabe und Kostenschätzung](api/sprache.md)

#### Lokale Spracherkennung (whisper.cpp)

Mit `local` arbeitet die Spracherkennung ohne API-Schlüssel und ohne Anbietergebühren.
Mit dem Loopback-Endpunkt bleibt die Aufnahme auf der Bäckerei-Box. Das reduziert die Weitergabe
von Sprachdaten. Wenn Claude eingerichtet ist, kann bei Parser-Lücken weiterhin das Transkript an
Anthropic gehen. Für einen vollständig lokalen Ablauf `ANTHROPIC_API_KEY` leer lassen.
Der Mikrofonzugriff am Tablet braucht weiterhin HTTPS (§3.7).

1. Abhängigkeiten installieren und auf der Box als normaler Benutzer den Server aus dem
   festgelegten Tag bauen. Whisper- und GGML-Bibliotheken werden statisch eingebunden, damit
   für den Dienst das installierte Binary genügt. [whisper.cpp v1.9.6](https://github.com/ggml-org/whisper.cpp/tree/v1.9.6)

   ```bash
   sudo apt-get update
   sudo apt-get install git cmake build-essential curl
   (
     set -e
     version=v1.9.6
     build_dir=$(mktemp -d)
     trap 'rm -r -- "$build_dir"' EXIT
     git clone --depth 1 --branch "$version" https://github.com/ggml-org/whisper.cpp.git "$build_dir/src"
     cmake -S "$build_dir/src" -B "$build_dir/build" -DCMAKE_BUILD_TYPE=Release \
       -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF
     cmake --build "$build_dir/build" --target whisper-server --parallel 2
     sudo install -d -o root -g root -m 0755 "/opt/whisper.cpp/$version/bin"
     sudo install -o root -g root -m 0755 "$build_dir/build/bin/whisper-server" \
       "/opt/whisper.cpp/$version/bin/whisper-server"
     sudo ln -sfnT "/opt/whisper.cpp/$version" /opt/whisper.cpp/current
   )
   ```

2. Das Modell laden und die Prüfsumme kontrollieren. Der SHA-256-Wert stammt aus der
   LFS-Dateiinformation bei Hugging Face (Stand 2026-11-29, Repo-Commit `5359861c`,
   190 085 487 Bytes). Die Datei erst nach erfolgreicher Prüfsumme installieren. Weicht der Wert
   ab, nicht installieren, sondern die Dateiinformation erneut prüfen. [Dateiinformation zu ggml-small-q5_1.bin](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-small-q5_1.bin)

   ```bash
   (
     set -e
     model_dir=$(mktemp -d)
     trap 'rm -r -- "$model_dir"' EXIT
     cd "$model_dir"
     curl --fail --location --output ggml-small-q5_1.bin \
       https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin
     printf '%s  %s\n' 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb' ggml-small-q5_1.bin | sha256sum -c
     sudo install -d -o root -g root -m 0755 /var/lib/bakery/whisper
     sudo install -o root -g root -m 0644 ggml-small-q5_1.bin /var/lib/bakery/whisper/
   )
   ```

3. `install.sh` kopiert die Unit bei der regulären Installation. Die optionale
   Konfiguration kann aus dem root-eigenen Checkout übernommen werden. Danach den Dienst
   von Hand aktivieren. In den folgenden Befehlen den eingestellten `WHISPER_PORT`
   verwenden (Vorgabe 8178).

   ```bash
   sudo install -o root -g root -m 0640 /opt/bakery/src/deploy/whisper.env.example /etc/bakery/whisper.env
   # Bei Bedarf vor der Aktivierung WHISPER_PORT in whisper.env ändern.
   sudo systemctl enable --now bakery-whisper
   whisper_port=8178 # Hier den eingestellten Port einsetzen.
   whisper_url="http://127.0.0.1:${whisper_port}"
   (
     for attempt in {1..15}; do
       if curl --fail --silent --max-time 2 "$whisper_url/health"; then
         printf '\n'
         exit 0
       fi
       sleep 2
     done
     printf '%s\n' 'Der Whisper-Dienst ist noch nicht bereit.' >&2
     sudo journalctl -u bakery-whisper -n 50 --no-pager
     exit 1
   )
   ```

   `/health` meldet nach dem Laden `{"status":"ok"}`. Nach erfolgreicher Prüfung
   den POST in derselben Shell testen. Der Dienst lauscht nur auf `127.0.0.1`,
   weil er auch einen Endpunkt zum Laden von Modellen anbietet. Caddy
   leitet Sprachaufrufe an die Bäckerei-API weiter. Systemd blendet unter `/var/lib/bakery` alles
   bis auf das schreibgeschützte Modellverzeichnis aus. WAV wird direkt verarbeitet.
   [systemd-Dokumentation zum Dateisystem-Namensraum](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html#TemporaryFileSystem=)

4. Eine synthetische WAV mit PCM16, mono und 16 kHz vorbereiten, zum Beispiel mit
   „Testsemmel zwei“, und den POST auf der Box prüfen.

   ```bash
   curl --fail --max-time 30 --write-out '\nDauer: %{time_total}s\n' \
     -F 'file=@test-rest.wav;type=audio/wav;filename=aufnahme.wav' \
     -F 'response_format=json' -F 'language=de' -F 'temperature=0' \
     -F 'prompt=Produktnamen: Testsemmel' -F 'audio_ctx=0' "$whisper_url/inference"
   ```

5. Mit `sudoedit /etc/bakery/bakery.env` `VOICE_ENABLED=1` und `VOICE_STT_PROVIDER=local`
   setzen. Bei geändertem Port auch `VOICE_STT_URL` anpassen. `sudo systemctl restart bakery-api`
   ausführen und am Tablet über HTTPS eine synthetische Abendzählung prüfen. Die API wählt das
   Audiofenster standardmäßig pro Clip. Mit `VOICE_STT_AUDIO_CTX=0` fordert sie das
   volle 30-Sekunden-Fenster ausdrücklich an. Die Servervorgabe `WHISPER_AUDIO_CTX`
   gilt für andere Aufrufer, die `audio_ctx` weglassen.

6. Bei warmem Modell kurze Clips von 2 bis 8 Sekunden und einen 30-Sekunden-Clip mit
   Sprache bis zum Ende prüfen. Automatischen und vollen Audiokontext bei gleicher Aufnahme
   vergleichen. Bei zwei gleichzeitigen Anfragen wartet eine auf die andere. Laufzeit,
   Erkennungsqualität, Speicher und Reaktionszeit der API messen. Die Grenzen
   `MemoryHigh=1G` und `MemoryMax=1500M` mit `small-q5_1` auf der Box bestätigen.

Für ein Update den Bau mit einem neuen festgelegten Tag wiederholen, den Link `current`
umschalten und `sudo systemctl restart bakery-whisper` ausführen. Für den Rollback den Link
auf den vorherigen Build setzen. Falls er schon entfernt wurde, den alten Tag neu bauen.
Anschließend den Dienst neu starten und `/health` sowie den synthetischen POST erneut prüfen.

### 3.7 Zertifikat (DNS-01, Q2)

**LAN-HTTP bis Q2 (Entscheidung 2026-11-08).** Bis das Zertifikat da ist, läuft Caddy mit
`Caddyfile.lan-http`: Port 80, jeder Hostname, dieselbe Weiterleitung (`/api/*` → 5000, sonst
→ 4201) und dieselben Sicherheits-Header, nur ohne TLS und ohne HSTS. Dafür in
`/etc/caddy/bakery.env` `BAKERY_LAN_HTTP=1` (Vorgabe der Vorlage), in `bakery.env`
`CORS_ORIGIN=http://<IP der Box>`, `HEALTH_TLS_HOST` leer. Die Geräte öffnen
`http://<IP der Box>` (feste IP, §3.2). Was dabei anders ist:

- Passwörter, PINs und Daten gehen unverschlüsselt durchs WLAN – geschützt nur durch das
  WLAN-Passwort. Port 80 deshalb nur aus dem LAN (§3.8), nie im Router freigeben.
- Die Verwaltung ist **keine installierbare App** (der Service Worker braucht HTTPS) und hat
  keine Offline-Seite; ein Lesezeichen auf dem Startbildschirm tut es.
- Das Sitzungs-Cookie geht ohne `Secure` raus (die App entscheidet das zur Laufzeit am Protokoll).

**Umstieg auf HTTPS** braucht keinen neuen Build und kein Deploy: Schritte unten ausführen,
in `/etc/caddy/bakery.env` `BAKERY_LAN_HTTP=0` setzen, dann

```bash
sudo /opt/bakery/bin/install.sh                  # installiert die HTTPS-Caddyfile (die alte wird gesichert)
sudo systemctl restart caddy
sudoedit /etc/bakery/bakery.env                  # CORS_ORIGIN=https://intern.<domain>
sudo systemctl restart bakery-api                # liest CORS_ORIGIN neu
sudoedit /etc/bakery/ops.env                     # HEALTH_TLS_HOST=intern.<domain>
```

Danach die Geräte auf `https://intern.<domain>` umstellen; dort wird die Verwaltung wieder
installierbar.

`intern.<domain>` braucht zwei Dinge im öffentlichen DNS:

1. einen **A-Eintrag** `intern` → feste LAN-IP der Box (z. B. `192.168.178.20`). Von außen ist
   die Adresse nutzlos, im WLAN der Bäckerei führt sie zur Box.
2. einen Weg, den TXT-Eintrag `_acme-challenge.intern.<domain>` **per API** zu setzen. Damit
   holt Caddy das Let's-Encrypt-Zertifikat, ohne dass die Box aus dem Internet erreichbar ist.

**Befund 2026-11-05:** die Domain der Bäckerei (`bäckerei-heusser.de`) liegt bei **STRATO**
(Nameserver `*.rzone.de`). STRATO hat keine DNS-API, also gibt es kein Caddy-Plugin dafür.
Drei Wege, Entscheidung beim Inhaber (Q2):

| Weg                                                         | Aufwand                                                                                           | Caddyfile                                                     |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| **A. CNAME-Delegation zu deSEC** (Vorschlag)                | kostenloses Konto bei desec.io, Zone z. B. `baeckerei-box.dedyn.io`; bei STRATO nur zwei Einträge | aktiver Block (`dns desec` + `dns_challenge_override_domain`) |
| B. ganze Domain zu Cloudflare oder Hetzner DNS              | Umzug aller Einträge (Website auf GitHub Pages, **E-Mail/MX**) – riskant                          | Alternative einkommentieren, Override streichen               |
| C. eigene Domain nur für die Box bei einem Anbieter mit API | neue Domain (wenige Euro/Jahr)                                                                    | wie B                                                         |

Weg A Schritt für Schritt:

1. Bei deSEC registrieren, Domain `baeckerei-box.dedyn.io` (Beispielname) anlegen, einen
   API-Token erzeugen.
2. Bei STRATO (DNS-Verwaltung der Domain): A-Eintrag `intern` → LAN-IP, und
   CNAME `_acme-challenge.intern` → `_acme-challenge.intern.baeckerei-box.dedyn.io`.
   Vorher prüfen, ob STRATO einen CNAME mit Unterstrich für eine Subdomain zulässt; wenn nicht,
   Weg C.
3. `/etc/caddy/bakery.env`: `ACME_DNS_API_TOKEN=<deSEC-Token>`,
   `ACME_DNS_OVERRIDE=_acme-challenge.intern.baeckerei-box.dedyn.io`.
4. `sudo bash -c 'set -a; . /etc/caddy/bakery.env; caddy validate --config /etc/caddy/Caddyfile'`,
   dann `sudo systemctl daemon-reload && sudo systemctl restart caddy && journalctl -u caddy -f` –
   nach ein bis zwei Minuten „certificate obtained successfully".

Caddy erneuert das Zertifikat selbst (alle ~60 Tage). Läuft es trotzdem ab, siehe §8.

### 3.8 Firewall

API und Verwaltung lauschen auf `127.0.0.1`; die Firewall ist die zweite Linie (die API lauscht
bis zur B0-Folgeaufgabe noch auf allen Schnittstellen, siehe §10). Die Verwaltung bindet über
den Namen `localhost` mit `node --dns-result-order=ipv4first` - nicht über `--hostname 127.0.0.1`,
sonst antwortet jede Seite, die die Sitzung prüfen muss, mit „Internal Server Error“ (Next hält die
Rewrites des Proxys dann für externe URLs). `ss -ltnp | grep 4201` muss `127.0.0.1:4201` zeigen.

```bash
sudo ufw default deny incoming
sudo ufw allow from 192.168.178.0/24 to any port 22,80,443 proto tcp   # LAN-Netz anpassen
sudo ufw allow in on tailscale0 to any port 22 proto tcp                # erst nach §7
sudo ufw enable
```

Im LAN-HTTP-Betrieb ist Port 80 der einzige Weg zur App: nur aus dem LAN-Netz freigeben (wie
oben), im Router **keine** Portweiterleitung. Caddy trennt Anfragen von außerhalb privater
Netze zusätzlich selbst (`@outside`). Auf `robot0` vorhandene Regeln der Agenten nicht
überschreiben – mit `sudo ufw status numbered` ansehen und nur ergänzen.

### 3.9 Erstes Deploy und Abnahme

```bash
sudo /opt/bakery/bin/deploy.sh main      # npm ci + Build dauern auf dem Pi ~10–15 min
sudo /opt/bakery/bin/install.sh --check  # prüft u. a. node -e "require('sqlite3')" im Release
```

Konten anlegen (B3; Liste der Mitarbeitenden: Q5). Die CLI läuft als `bakery` mit der Umgebung
der API, also gegen dieselbe `DB_PATH`; sie migriert bei Bedarf und braucht kein `JWT_SECRET`.
Das Passwort wird am Terminal zweimal verdeckt abgefragt, die PIN (4–6 Ziffern, optional) kommt
aus `CREATE_USER_PIN`:

```bash
sudo -u bakery bash -c 'set -a; . /etc/bakery/bakery.env; set +a; cd /opt/bakery/current &&
  node dist/apps/bakery-api/bundle/cli.js create-user \
    --username anna --display-name "Anna" --role verkauf'
# mit Stations-PIN:  ... set +a; export CREATE_USER_PIN=1234; cd ...
```

- Rollen: `inhaber`, `verkauf`, `backstube`, `backstubenleiter` (Backstubenleitung: wie
  `backstube`, dazu Rezepte anlegen und ändern), `fahrer`. Zuerst das Inhaber-Konto.
- Derselbe Befehl für ein vorhandenes Konto setzt Name, Rolle und Passwort neu, aktiviert es
  wieder und beendet alle seine Sitzungen (vergessenes Passwort, gesperrtes Konto). Es gibt kein
  Standardkonto; `BOOTSTRAP_ADMIN_*` wird in Produktion ignoriert.
- Danach in der App: Inhaber registriert Laden- und Backstube-Tablet als Station
  (`POST /api/auth/stations`, Oberfläche kommt mit F1) und setzt die PINs unter **Benutzer & Stationen**.

Vorbestellungen aus dem Mock-Server übernehmen (B7, einmal vor dem Go-live 17.11.): die Datei
`apps/bakery-api/data/delivery-store.json` vom Entwicklungsrechner auf die Box kopieren, erst
einen Probelauf, dann den echten Lauf. Idempotent – ein zweiter Lauf überspringt alles schon
Importierte; Touren und Fahrer bleiben liegen (D11).

```bash
sudo -u bakery bash -c 'set -a; . /etc/bakery/bakery.env; set +a; cd /opt/bakery/current &&
  node dist/apps/bakery-api/bundle/cli.js import-preorders --file /tmp/delivery-store.json --dry-run'
# Bericht prüfen (imported / alreadyImported / skipped), dann ohne --dry-run; Datei danach löschen
```

Abnahme M0 (roadmap §6):

- [ ] `https://intern.<domain>` lädt auf Handy, Laden-Tablet, Backstube-Tablet und Büro-PC,
      Schloss-Symbol ohne Warnung (bis Q2: `http://<IP der Box>`, ohne Schloss)
- [ ] jede Person kann sich anmelden; das Laden-Tablet wechselt per PIN
- [ ] `curl -s -o /dev/null -w '%{http_code}' https://intern.<domain>/api/preorders` → `401`
      (bis Q2 `http://<IP der Box>/api/preorders`)
- [ ] `install.sh --check`: GitHub-Token-Datei jünger als 60 min, `/api/hq-sync/status` ohne
      `reason`
- [ ] `sudo reboot` → nach 2 Minuten alles wieder da, keine Daten verloren
- [ ] Restore-Übung auf einem anderen Rechner bestanden (§5.3)
- [ ] Testalarm per Telegram angekommen (§8.1)

## 4. Deploy

Pull-basiert: die Box holt sich den Code, es gibt keinen Runner und keinen Zugang von GitHub zur
Box. Jedes Deploy baut in ein **neues** Verzeichnis, während die alte Version weiterläuft; erst
danach wird umgeschaltet. Ausfallzeit: die Sekunden des Neustarts.

```bash
sudo /opt/bakery/bin/deploy.sh                # DEPLOY_REF aus ops.env (Vorgabe main)
sudo /opt/bakery/bin/deploy.sh pilot          # Branch, Tag oder Commit
sudo /opt/bakery/bin/deploy.sh --status       # aktives, vorheriges und alle gebauten Releases
sudo /opt/bakery/bin/deploy.sh --rebuild      # gleichen Commit neu bauen (nach NEXT_PUBLIC_*-Änderung)
sudo /opt/bakery/bin/deploy.sh --no-restart X # nur bauen (z. B. morgens vorbereiten, abends umschalten)
```

Was passiert:

1. `git fetch`, Commit auflösen, Worktree `releases/<sha>-<Zeit>` anlegen
2. `npm ci` – oder `node_modules` des laufenden Releases kopieren, wenn `package-lock.json`
   gleich ist (`--force-install` erzwingt `npm ci`)
3. Prüfung, ob das native `sqlite3` lädt (D12)
4. Build: `npx nx run bakery-api:bundle` und `npx nx build bakery-management` mit
   `NX_ISOLATE_PLUGINS=false NODE_ENV=production`
5. lokale DB-Kopie `backup/snapshots/bakery-pre-deploy-*.db` (die API migriert beim Start);
   der Pfad steht in `state/deploy-pre-db`
6. Skripte und Units übernehmen: root holt denselben Commit in `/opt/bakery/src` selbst von
   origin und ruft von dort `install.sh --units-only`. Gibt es den Commit auf origin nicht, wird
   nicht umgeschaltet (Exit 3).
7. `current` umschalten, Dienste neu starten, bis zu 120 s auf `/health` und die Startseite warten
8. Telegram-Nachricht mit dem Ergebnis; alte Releases über `KEEP_RELEASES` (3) hinaus löschen

Während des Neustarts liegt `state/maintenance`, damit der Health-Check nicht Alarm schlägt.

Von wo aus man `deploy.sh` (oder ein anderes Skript aus `/opt/bakery/bin`) startet, ist egal: jedes
Skript wechselt beim Start nach `/`. Bis 12.11. brach ein Deploy aus `/home/<admin>` mit „DB-Kopie
vor dem Deploy fehlgeschlagen“ ab, weil `bakery` dieses Verzeichnis nicht betreten darf (`find: Failed to restore initial working directory`) – die Kopie war da, nur das Aufräumen scheiterte.
Relative Pfade (`restore.sh --from-file`, `--target`) gelten weiter ab dem eigenen Verzeichnis.

`npm ci` und der Build laufen als `bakery` mit **geleerter Umgebung** (`env -i`): sie sehen nur
`PATH`, `HOME`, Locale, die Nx-/Node-Schalter und die Build-Schlüssel aus `bakery.env`
(`NEXT_PUBLIC_*`, `API_URL`, `HQ_*_DIR`, `TZ`; einstellbar über `DEPLOY_BUILD_ENV_KEYS`) – kein
`JWT_SECRET`, kein `HQ_GITHUB_TOKEN`, keine Telegram-, restic- oder AWS-Zugänge. npm-Skripte sind
fremder Code. Aus `ops.env` übernimmt `deploy.sh` selbst nur `TELEGRAM_*`, `DEPLOY_*`,
`KEEP_RELEASES` und `HEALTH_*`.

### 4.1 Rollback

Schlägt der Health-Check nach dem Deploy fehl, schaltet das Skript **nicht** selbst zurück und
nennt die Befehle – in dieser Reihenfolge:

```bash
sudo /opt/bakery/bin/deploy.sh --rollback     # zurück auf das vorherige Release, Sekunden
```

**Rollback mit Migration:** hat die neue Version das Datenbankschema geändert, versteht die alte
Version die DB womöglich nicht mehr. Dann zusätzlich die Kopie von vor dem Deploy einspielen –
alles, was seit dem Deploy erfasst wurde, ist dabei verloren und muss nachgetragen werden:

```bash
cat /var/lib/bakery/state/deploy-pre-db       # Kopie dieses Deploys (oder: ls -t …/bakery-pre-deploy-*.db)
sudo /opt/bakery/bin/restore.sh --from-file <diese Datei> --apply
```

**Erst `--rollback`, dann `restore.sh`.** Andersherum würde die noch aktive neue Version die
eingespielte Kopie beim Start sofort wieder migrieren. `restore.sh --apply` verweigert sich
deshalb, solange das fehlgeschlagene Release aktiv ist (`state/deploy-failed`; `--force` übergeht
das).

## 5. Backup und Restore

### 5.1 Was gesichert wird

Jede Nacht um 23:30 (`bakery-backup.timer`; Backbeginn ist 02:00):

1. konsistente Kopie der laufenden DB – `sqlite3 .backup`, ohne CLI über `VACUUM INTO` mit dem
   npm-Modul – und `integrity_check`
2. lokal: `backup/snapshots/bakery-nightly-<Zeit>.db` (7 Stück), `backup/current/bakery.db`
3. off-site mit restic: `backup/current/bakery.db`, `/etc/bakery/bakery.env` (ohne `ops.env`
   und restic-Passwort – sie öffnen das Backup selbst und gehören in den Passwort-Safe –, und
   ohne Schlüssel und Token der GitHub-App: das Token entsteht nach einem Restore neu),
   `BACKUP_EXTRA_PATHS` (Vorgabe: hq-Schreib-Klon mit evtl. noch nicht gepushten Commits)
   sowie der Belegordner `RECEIPTS_DIR` (Vorgabe `/var/lib/bakery/belege`)
4. `restic forget --keep-daily 14 --keep-weekly 8 --prune` (nicht bei `RESTIC_FORGET=0`),
   sonntags zusätzlich `restic check`
5. `backup/last-success` – der Health-Check meldet, wenn es älter als 36 h ist

Das verschlüsselte restic-Backup enthält mit der SQLite-Datenbank auch Grundlöhne,
Verantwortungszulagen und deren Gültigkeitsverläufe sowie die manuell erfassten
Abrechnungszahlen des Steuerberaters (TASK-070).

**Solange das Off-site-Ziel fehlt (Q4, `RESTIC_REPOSITORY` in `ops.env` leer):** die Schritte 1–2
laufen jede Nacht, dann endet `bakery-backup.service` mit Exit 11 und steht in `systemctl --failed` – das ist gewollt, das Log nennt Q4 und die lokale Kopie. Der Health-Check prüft
währenddessen `backup/current/bakery.db` (jünger als 36 h) und führt das Backup als „OFFEN“ (§8.1).
Die Daten liegen dann nur auf der Box selbst.

Nicht gesichert, weil reproduzierbar: Code (`/opt/bakery`), hq-Lese-Klon (liegt auf GitHub).

**Anonymisierung (P4, DSGVO).** Jede Nacht um 23:45 (`bakery-anonymize.timer`) setzt
`cli.js anonymize-preorders` bei **jeder** Vorbestellung, deren Abholtag mehr als 90 Tage
zurückliegt – egal in welchem Status –, den Namen auf `anonymisiert` und löscht Telefon und
Anmerkung; Positionen und Summen bleiben. Im selben Lauf (seit B8) verlieren Lieferstopps, deren
Tourtag mehr als 90 Tage zurückliegt, Name, Telefon, Hinweis, Straße und Koordinaten (Bericht
`deliveryStops`). Der Bericht zählt unter `unfinished`, wie viele davon nie
abgeschlossen waren (offen/bereit) – wächst die Zahl, werden Übergaben nicht abgehakt. Der Lauf
**migriert nie**: stehen nach einem Deploy Migrationen aus (API-Neustart fehlgeschlagen), bricht er
mit Exit 1 ab und nennt sie – dann zuerst die API in Ordnung bringen (§4). Von Hand:
`sudo systemctl start bakery-anonymize && journalctl -u bakery-anonymize -n 50` (Probelauf:
`cli.js anonymize-preorders --dry-run`). Die Backups enthalten die Namen noch bis zu ihrem Ablauf
(`--keep-weekly 8`, also höchstens etwa 8 Wochen länger).

### Belegoriginale

Standardordner ist `/var/lib/bakery/belege`. Bei einem abweichenden Verzeichnis `RECEIPTS_DIR`
in der gemeinsamen Box-Umgebung setzen, damit API und Backup denselben absoluten Pfad nutzen.
Im regulären Systemdienst liegt dieser Ordner unter `/var/lib/bakery`, wo die API schreiben darf.
Der Benutzer `bakery` braucht Schreibzugriff im Ablageordner und Lesezugriff für die Sicherung.
Die API erzeugt die Unterordner bei Bedarf. Neue Originale erhalten Modus `0440`. Die nächtliche
Off-site-Sicherung nimmt den Ordner auf, sobald er existiert. Die Sicherung prüft anhand der
SQLite-Kopie, ob alle registrierten Originale vorhanden und lesbar sind. Ein fehlender Ordner
bei registrierten Originalen oder eine fehlende Datei beendet den Lauf mit Exit 15 vor der
Aufbewahrungsbereinigung. Die lokale SQLite-Kopie bleibt dabei erhalten.
`--local-only` erzeugt wie bisher
eine reine Datenbankkopie. Datenbank und Originale werden beim vollständigen Restore aus derselben
Snapshot-ID geholt und mit `cli.js verify-receipt-files` geprüft (§5.3).

Beim Löschen eines ungeprüften Belegs wird dessen Eintrag aus der App entfernt. Die unveränderten
Dateibytes bleiben im Sicherungsordner, damit eine bereits laufende DB-Sicherung konsistent
zurückgespielt werden kann. Die Betriebs- und Aufbewahrungsregeln für diese Dateien bleiben offen.

Für automatische Vorschläge aus PDF-Textschichten kann auf der Box optional `poppler-utils`
installiert werden. Die API findet `pdftotext` über den Programmpfad. Ohne das Programm werden die
Belegfelder von Hand erfasst.

### 5.2 Erstes Einrichten des Off-site-Ziels (Q4)

```bash
sudo bash -c 'set -a; . /etc/bakery/ops.env; restic init'
sudo systemctl start bakery-backup.service && journalctl -u bakery-backup -n 30
sudo bash -c 'set -a; . /etc/bakery/ops.env; restic snapshots'
```

**Empfohlen: Zugang der Box nur zum Anhängen.** Wer die Box übernimmt, soll das Off-site-Backup
nicht löschen können. Je nach Ziel (Q4):

- `rest-server --append-only` (eigener Server): die Box darf nur hinzufügen.
- S3-kompatibel (RustFS, MinIO, B2): Schlüssel der Box ohne `DeleteObject` – außer auf dem Präfix
  `locks/`, den restic für seine Sperren braucht.

Dann in `ops.env` `RESTIC_FORGET=0` setzen; `forget --prune` läuft ab dann monatlich vom
Entwickler-Rechner mit einem eigenen, vollen Zugang (nicht auf der Box):
`restic forget --host bakery-box --tag bakery --keep-daily 14 --keep-weekly 8 --prune`.

### 5.3 Restore-Übung (vor M0, dann monatlich)

Ziel ist eine geprüfte Kopie der Datenbank und der Belegoriginale auf einem anderen Rechner.

1. Restic installieren. Repository-Adresse und Zugangsdaten aus `ops.env` und das
   Repository-Passwort aus dem Passwort-Safe verwenden. Das Website-Repo auschecken,
   Abhängigkeiten installieren und `npm run build:api` ausführen.
2. Eine **konkrete Snapshot-ID** aus der Liste auswählen. Die Pfade in diesem Beispiel entsprechen
   der Standardkonfiguration der gesicherten Box. Bei abweichendem `BACKUP_DIR` oder
   `RECEIPTS_DIR` hier und beim Einspielen die passenden absoluten Pfade setzen.

   ```bash
   restic snapshots --tag bakery
   read -r -p 'Snapshot-ID: ' snapshot
   backup_dir=/var/lib/bakery/backup
   receipt_dir=/var/lib/bakery/belege
   stage=$(mktemp -d)
   restic restore "$snapshot" --target "$stage" \
     --include "$backup_dir/current/bakery.db" \
     --include "$receipt_dir"
   db="$stage$backup_dir/current/bakery.db"
   mkdir -p "$stage$receipt_dir"
   ```

   Die Datenbank und die Originale stammen so aus demselben Snapshot. Das leere Verzeichnis
   deckt Sicherungen vor dem ersten Upload ab. Enthält die Datenbank Belege, meldet die
   Hash-Prüfung jeden fehlenden Eintrag.

3. Die Kopie per `integrity_check` und die Originale gegen die SHA-256-Werte der Datenbank prüfen.
   Bei Fehlern oder unerwarteter Zeilenzahl die Kopie untersuchen, bevor sie eingespielt wird.
   Bei Dateien mit abweichendem Modus meldet `find` deren Pfad.

   ```bash
   deploy/scripts/restore.sh --from-file "$db" --target "$stage/db-check"
   node dist/apps/bakery-api/bundle/cli.js verify-receipt-files \
     --db "$db" --files "$stage$receipt_dir"
   find "$stage$receipt_dir" -type f ! -perm 0440 -print
   ```

   Der Hash-Befehl öffnet SQLite schreibgeschützt. Exit 0 bestätigt alle registrierten Originale.
   Exit 2 meldet fehlende oder veränderte Dateien. Bei älteren Sicherungen aus der Zeit vor der
   Belegfunktion fehlt die Tabelle `receipt_files` und es ist nur die Datenbankprüfung möglich.

4. Snapshot-ID, Datum und Ergebnis im Log von roadmap.md §11 vermerken. Die Restore-Kopie
   anschließend löschen.

### 5.4 Ernstfall: Datenbank und Belegoriginale einspielen

1. Wie in §5.3 **beide Pfade aus derselben Snapshot-ID** in ein privates Temporärverzeichnis holen.
   Auf der Box die Prüfungen mit `/opt/bakery/bin/restore.sh` und
   `/opt/bakery/current/dist/apps/bakery-api/bundle/cli.js` ausführen. Die Shell-Variablen
   `stage`, `db` und `receipt_dir` aus diesem Abruf beibehalten.
2. Das Backup-Timerfenster schließen und gegebenenfalls das bereits laufende Backup beenden
   lassen. Dann die API und die Verwaltung stoppen. Die bisherige Belegablage als Ganzes
   sichern und die geprüfte Kopie mit Eigentümer `bakery:bakery`, Verzeichnismodus `0750`
   und Dateimodus `0440` einsetzen.

   ```bash
   sudo systemctl stop bakery-backup.timer
   # Erst fortfahren, wenn bakery-backup.service inaktiv ist.
   sudo systemctl is-active bakery-backup.service
   sudo systemctl stop bakery-management.service bakery-api.service
   stamp=$(date +%Y%m%d-%H%M%S)
   if sudo test -e "$receipt_dir"; then
     sudo mv -- "$receipt_dir" "$receipt_dir.vor-restore-$stamp"
   fi
   sudo install -d -o bakery -g bakery -m 0750 "$receipt_dir"
   sudo cp -a -- "$stage$receipt_dir/." "$receipt_dir/"
   sudo chown -R bakery:bakery "$receipt_dir"
   sudo find "$receipt_dir" -type d -exec chmod 0750 {} +
   sudo find "$receipt_dir" -type f -exec chmod 0440 {} +
   ```

3. Die zugehörige Datenbank einspielen. `--apply` legt die bisherige DB samt `-wal` und
   `-shm` beiseite und startet die API. Danach als Benutzer `bakery` die installierte DB
   und den installierten Belegordner verifizieren. Hier den konfigurierten `DB_PATH` einsetzen.
   Die Verwaltung und den Timer erst nach erfolgreicher Prüfung wieder starten.

   ```bash
   sudo /opt/bakery/bin/restore.sh --from-file "$db" --apply
   sudo -u bakery node /opt/bakery/current/dist/apps/bakery-api/bundle/cli.js \
     verify-receipt-files --db /var/lib/bakery/bakery.db --files "$receipt_dir"
   sudo systemctl start bakery-management.service bakery-backup.timer
   ```

Bei einem Fehler die Dienste bis zur Klärung gestoppt halten und die beiseitegelegte Kopie
aus Datenbank und Belegen gemeinsam zurücksetzen. Eine lokale `--local-only`-Kopie eignet sich
für einen reinen DB-Rollback mit weiterhin vorhandenen passenden Originalen. Vor solch einem
Rollback das Kopiepaar ebenfalls mit dem Hash-Befehl prüfen.

### 5.5 Box komplett verloren

Neue Box nach §3 vorbereiten. Eine konkrete Snapshot-ID wie in §5.3 auswählen. Aus diesem
Snapshot auch die gesicherte `bakery.env` holen. `ops.env` und das Restic-Passwort stammen
aus dem Passwort-Safe.

```bash
restic restore "$snapshot" --target "$stage" --include /etc/bakery/bakery.env
```

`bakery.env` wieder einrichten, `install.sh` und `deploy.sh` ausführen und anschließend
Datenbank und Belegordner derselben Snapshot-ID nach §5.4 einspielen. Die Hash-Prüfung
vor der Freigabe der Verwaltung ausführen.

## 6. hq-Sync

Der **Lese-Klon** `/var/lib/bakery/hq` steht immer auf `origin/main` (roadmap §4a). Produkte,
Kassenberichte, Finanzen und Tagesziel liest die App von dort.
Die Bankbuchungen kommen täglich um 07:00 per FinTS in hq an - außerhalb der App, als eigener
Benutzer `bakery-bank` mit eigenem hq-Klon; Betrieb und Störungen: `agent/CLAUDE.md` §10.

- `bakery-hq-sync.timer`: alle 10 Minuten, dazu 14:50 und 17:50 (20 Minuten nach den
  Pipeline-Läufen auf `robot0`). War die Box um 14:50 aus, läuft der Sync beim Start nach.
- `hq-sync.sh` macht `git fetch` + `checkout -B main` + `reset --hard origin/main` + `clean -ffd`.
  Es committet und pusht **nie**.
- Schreiben (Stammdaten-PR `app/edits`, Snapshots nach `data/production/**`) passiert nur im
  separaten **Schreib-Klon** `HQ_WRITE_DIR` (B5b, Z9).

Von Hand:

```bash
sudo systemctl start bakery-hq-sync.service && journalctl -u bakery-hq-sync -n 20
cat /var/lib/bakery/state/hq-sync.ok      # Zeitpunkt + Commit des letzten Erfolgs
```

| Exit | Bedeutung                                                               | Abhilfe                                                                                                                                                                                         |
| ---- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | aktuell                                                                 | –                                                                                                                                                                                               |
| 2    | kein Klon, nicht als Lese-Klon markiert, oder `HQ_DIR` = `HQ_WRITE_DIR` | `install.sh` erneut; Markierung **nur, wenn es wirklich der Lese-Klon ist** (der Sync setzt ihn hart zurück): `sudo -u bakery git -C /var/lib/bakery/hq config bakery.role read-clone`          |
| 3    | `fetch` fehlgeschlagen                                                  | Internet? Token abgelaufen (App-Token: `journalctl -u bakery-hq-token`, sonst `HQ_GITHUB_TOKEN`, Q3)? App läuft mit altem Stand weiter                                                          |
| 4    | lokale Commits im Lese-Klon                                             | Jemand hat hineingeschrieben. Commits ansehen (`git -C … log origin/main..HEAD`), nötigenfalls im Schreib-Klon nachziehen, dann `sudo -u bakery env HQ_SYNC_FORCE=1 /opt/bakery/bin/hq-sync.sh` |
| 5    | reset/clean fehlgeschlagen                                              | Platte voll? Rechte (`chown -R bakery: /var/lib/bakery/hq`)?                                                                                                                                    |

Der Health-Check meldet, wenn der letzte erfolgreiche Sync älter als 90 Minuten ist.

**GitHub-Token (Q3).** `hq-sync.sh` liest das Token bei jedem Lauf frisch aus
`HQ_GITHUB_TOKEN_FILE` (fehlt die Datei: WARNUNG, Versuch ohne Token). Erneuert wird es von
`bakery-hq-token.timer` (§3.6):

```bash
sudo systemctl start bakery-hq-token.service && journalctl -u bakery-hq-token -n 10
sudo ls -l --time-style=+%H:%M /etc/bakery/hq-token   # root bakery, 0640, höchstens 30 min alt
```

| Exit (`hq-token.sh`) | Bedeutung                                                         | Abhilfe                                                                            |
| -------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 0                    | erneuert (oder `GH_APP_ID` leer: nichts zu tun)                   | –                                                                                  |
| 2                    | Schlüssel fehlt oder zu offen, App-ID passt nicht, Uhr falsch     | §3.6; `chown root:root` + `chmod 600`; `timedatectl` (JWT ist nur 10 min gültig)   |
| 3                    | GitHub nicht erreichbar / Fehler – die alte Datei bleibt (60 min) | Internet? Wiederholt sich alle 30 min                                              |
| 4                    | App für hq nicht installiert oder Rechte fehlen                   | GitHub → Organisation → GitHub Apps: hq freigeben, Contents + Pull requests: write |
| 5                    | `/etc/bakery/hq-token` nicht schreibbar                           | Platte voll? Rechte von `/etc/bakery`?                                             |

### 6.1 Schreiben nach hq (B5b, Z9)

Die API schreibt an zwei Stellen, beide im **Schreib-Klon**, nie im Lese-Klon (roadmap §4a):

| Was                                             | Worktree                                            | Branch      | Wie es in hq landet                                                                                                                                                                        |
| ----------------------------------------------- | --------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Produktänderungen (Verwaltung → Produkte)       | `HQ_WRITE_DIR` (`/var/lib/bakery/hq-write`)         | `app/edits` | Commit als „Verwaltung (App)“ + `Co-authored-by`, Rebase auf `origin/main`, `push --force-with-lease`, **eine** offene PR „Stammdaten aus der Verwaltung“; H2 mergt sie bei grüner Prüfung |
| Freigegebener Backzettel, Vorbestellungs-Summen | `HQ_SNAPSHOT_DIR` (`/var/lib/bakery/hq-write-main`) | `main`      | Commit nur von `data/production/**`, Push direkt nach `main`; abgelehnt → `pull --rebase` + ein zweiter Versuch                                                                            |

- Push und PR laufen nach jedem Speichern und **alle 15 Minuten** (`HQ_SYNC_RETRY_MS`); ohne
  Internet bleiben die Commits auf der Box und gehen beim nächsten Versuch raus. Nichts geht
  verloren, solange niemand die Klone löscht.
- Snapshots: beim Freigeben des Backzettels `data/production/backzettel/<Tag>.json` + `.md`
  (Mengen, Hefeteig-Wiegeliste, Füllungen, Vorbereitung; „Freigegeben (Backstube)“ – **nie ein
  Name**), jede Nacht 22:15 `data/production/vorbestellungen/<Tag>.json` (Summen je Produkt/Sorte,
  Zahl je Kanal und Sammelstelle – keine Kundendaten).
- Ohne Token (fehlende oder leere `HQ_GITHUB_TOKEN_FILE`, kein `HQ_GITHUB_TOKEN`) ist die
  PR-Übertragung aus (Produktänderungen bleiben lokale Commits); ohne `HQ_SNAPSHOT_DIR` gibt es
  keine Snapshots. Der Status sagt beides – `token` nennt Quelle, Datei, Stand und Problem, nie
  das Token. Kommt das Token später (Timer), geht es beim nächsten Versuch von selbst weiter.

Status (als Inhaber angemeldet; in der Oberfläche folgt er mit F4):

```bash
curl -s -H "Authorization: Bearer <token>" https://intern.<domain>/api/hq-sync/status
# pendingCommits  noch nicht auf GitHub   unmergedCommits  wartet auf Freigabe (PR offen)
# lastError.code  network | push_rejected | rebase_conflict | github_failed | wrong_branch | …
# snapshots.*     dasselbe für data/production/**
curl -s -X POST -H "Authorization: Bearer <token>" https://intern.<domain>/api/hq-sync/retry   # sofort statt in 15 min
```

Von Hand:

```bash
sudo systemctl start bakery-snapshot-preorders.service && journalctl -u bakery-snapshot-preorders -n 20
# einen verpassten Tag nachholen (Box war um 22:15 und bis Mitternacht aus):
sudo -u bakery bash -c 'set -a; . /etc/bakery/bakery.env; set +a; cd /opt/bakery/current &&
  node dist/apps/bakery-api/bundle/cli.js snapshot-preorders --date 2026-11-28'
sudo -u bakery git -C /var/lib/bakery/hq-write log --oneline origin/main..app/edits   # wartet auf Freigabe
sudo -u bakery git -C /var/lib/bakery/hq-write-main log --oneline origin/main..main   # Snapshots noch nicht oben
```

| `lastError.code`                 | Bedeutung                                                                                                     | Abhilfe                                                                                                                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `network`                        | GitHub nicht erreichbar oder Token ungültig                                                                   | Internet? Token (Q3, `journalctl -u bakery-hq-token`)? Wiederholt sich selbst                                                                                                                 |
| `push_rejected`                  | jemand hat parallel geschrieben, auch der zweite Versuch scheiterte                                           | wiederholt sich selbst; bleibt es, Log ansehen                                                                                                                                                |
| `rebase_conflict` (`files`)      | dieselbe Datei wurde in hq anders geändert                                                                    | Commits bleiben auf der Box. In `files` nachsehen, Konflikt im Schreib-Klon von Hand auflösen (`git rebase origin/main`, Dateien richten, `git rebase --continue`), dann `/api/hq-sync/retry` |
| `github_failed`                  | Push ok, PR ließ sich nicht anlegen                                                                           | wiederholt sich selbst; Token braucht „Pull requests: write“                                                                                                                                  |
| `wrong_branch`, `worktree_dirty` | jemand hat im Schreib-Klon gearbeitet                                                                         | `git status` im betroffenen Worktree, auf `app/edits` bzw. `main` zurück, nichts verwerfen ohne Rücksprache                                                                                   |
| `foreign_conflict` (`files`)     | auf `app/edits` liegt ein Commit von Hand (nicht aus der App), der sich nicht mit den App-Änderungen verträgt | Nichts wird überschrieben, nichts gepusht. Im Schreib-Klon `git cherry-pick <commit>` von Hand auflösen oder den fremden Commit in die PR auf GitHub übernehmen, dann `/api/hq-sync/retry`    |
| `repo_locked`                    | ein anderer Vorgang (Server/CLI) hielt das Verzeichnis zu lange                                               | wiederholt sich selbst; ein Snapshot ist dann schon lokal committet                                                                                                                           |

Eine PR, die jemand **ohne Merge schließt**, öffnet die App beim nächsten Speichern neu – die
Commits liegen ja weiter auf `app/edits`. Änderungen wirklich verwerfen: im Schreib-Klon
`git reset --hard origin/main` auf `app/edits` (vorher `git log origin/main..` ansehen), dann
`git push --force-with-lease origin app/edits`.

Ein **Squash-Merge** der PR wird am Inhalt erkannt (die Dateien der App stehen gleich auf `main`),
auch wenn `main` inzwischen weitergelaufen ist; spätere Änderungen werden neu aufgesetzt. Trotzdem
lieber mit Merge-Commit mergen (H2). Wer auf `app/edits` von Hand einen Commit pusht (z. B. um die
Prüfung grün zu machen), dem überschreibt die App ihn nicht: sie übernimmt ihn per Cherry-Pick
(Merge-Commits aus der GitHub-Oberfläche nicht – Konfliktlösungen dort gehen verloren).

## 7. Fernwartung (O4, wartet auf Q8)

Vorschlag: **Tailscale nur auf der Box** – keine Portfreigabe im Router, kein Subnet-Routing,
also kein Zugriff auf andere Geräte der Bäckerei.

```bash
curl -fsSL https://tailscale.com/install.sh -o /tmp/tailscale-install.sh
less /tmp/tailscale-install.sh && sudo sh /tmp/tailscale-install.sh
sudo tailscale up --hostname bakery-box        # Link im Browser mit dem Tailnet-Konto bestätigen
```

Danach in der Tailscale-Admin-Konsole:

1. für `bakery-box` **Key expiry deaktivieren** (sonst ist die Box nach 180 Tagen weg)
2. ACL: nur die Geräte des Entwicklers dürfen `bakery-box:22`; die Box selbst darf nichts im
   Tailnet ansprechen
3. **keine** Subnet-Routes und kein Exit-Node für die Box freigeben

Zugriff: `ssh <admin>@bakery-box` (MagicDNS). Die Web-App aus der Ferne:
`ssh -L 8443:127.0.0.1:443 <admin>@bakery-box`, dann im Browser
`https://intern.<domain>:8443` mit einem `hosts`-Eintrag `127.0.0.1 intern.<domain>`.

### Zugriff über Tailscale (HTTPS, ts.net)

Im LAN-HTTP-Betrieb kann `tailscale serve` die App mit einem Tailscale-Zertifikat unter
`https://<box>.<tailnet>.ts.net` anbieten und an Caddy weiterreichen:

```bash
sudo tailscale serve --bg http://127.0.0.1:80
```

Die Spracheingabe (`POST /api/sprache/verstehen`) braucht HTTPS und erkennt das am Header
`X-Forwarded-Proto`. Caddy übernimmt ihn nur von einem Proxy auf der Box selbst
(`trusted_proxies static 127.0.0.1/32 ::1` im globalen Block beider Caddyfiles); vorher
überschrieb Caddy ihn mit `http`, und die App antwortete 403 `voice_https_required`. Auf einer Box
mit älterer Caddyfile nach dem Deploy einmal
`sudo /opt/bakery/bin/install.sh && sudo systemctl reload caddy`.

Ohne Tailscale (Q8 = nein): Fernwartung nur vor Ort oder per Bildschirmfreigabe vom Büro-PC.

### 7.1 Öffentlicher Server (Hetzner-VM) (TASK-110)

**Entscheidung des Inhabers (2026-12-20): nur deutsche Anbieter, kein Cloudflare, kein Tailscale
Funnel - und gar kein eingehender Weg zur Box** (auch kein SSH-Reverse-Tunnel). Die Oberflächen
(`/app/`, `/partner/`) liegen auf GitHub Pages; ihre API `api.bäckerei-heusser.de` (in Konfigurationen als Punycode `api.xn--bckerei-heusser-0kb.de`) soll künftig
auf einer **kleinen Hetzner-VM** laufen, die eine eigene kleine öffentliche App mit eigenen Daten
betreibt. Die Box ruft die VM nur **ausgehend per HTTPS** auf (Bestellungen abholen, Änderungen
hochschicken); die VM erreicht die Box nie.

Domain (Inhaber, 2026-12-21): `api.` hängt an der Haupt-Domain `bäckerei-heusser.de`, deren DNS bei
STRATO bleibt. Ein einzelner `A`-/`AAAA`-Eintrag für `api` berührt weder GitHub Pages (Haupt-Domain
und `www`) noch die E-Mail (MX, SPF, DMARC). Die frühere Wahl `api.baeckerei-heusser.de` galt nur, weil
für Cloudflare die ganze Zone hätte umziehen müssen.

**Stand:** Grundeinrichtung (cloud-init) und Betrieb der App (TASK-111 T4). Die App selbst (`vm.js`, T2) und
der Abgleich der Box (T3a/T3b) sind eigene Bausteine; bis die App läuft, antwortet `/api/extern/*` mit
`503 Gerade nicht erreichbar.` (`Retry-After: 60`, CORS für die Pages-Herkunft). Die Pi-Seite (Caddy,
`install.sh`, `bakery.env`) ist von der VM-Einrichtung **unverändert**.

Dateien (der Ordnername `relay` ist nur historisch):

| Datei                                         | Zweck                                                                                                             |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `deploy/relay/cloud-init.yaml`                | Grundeinrichtung beim Anlegen der VM; enthält `deploy/relay/Caddyfile` Byte für Byte                              |
| `deploy/relay/Caddyfile`                      | Caddy vor der App (Positivlisten, CORS nur `/api/extern/*`, Körpergrenzen je Pfad, Admin-API nur als Unix-Socket) |
| `deploy/relay/vm-check.sh`                    | Prüfung von außen und per SSH; legt die geprüfte `known_hosts` an                                                 |
| `deploy/extern-vm/vm-einrichten.sh`           | (Mac) Node, Benutzer, Ordner, Unit, journald, Schlüssel, Caddyfile; Schlüsselwechsel                              |
| `deploy/extern-vm/vm-deploy.sh`               | (Mac) Paket aus CI einspielen, `--rollback`                                                                       |
| `deploy/extern-vm/bakery-extern-installieren` | (VM, root) Prüfsumme, Release, Sicherungskopie, Migration, `/gesund`, Rückweg                                     |
| `deploy/extern-vm/bakery-extern.service`      | Unit der App (gehärtet, `IPAddressDeny=any` außer Loopback)                                                       |
| `deploy/extern-vm/paket-*.sh`                 | Paket bauen und Rauchtest (CI-Job `extern-vm-paket`)                                                              |

Ziel-System ist **Ubuntu 26.04 LTS (x86_64)**; alles soll auch auf Debian 13 laufen. Was die
Grundeinrichtung tut: Sicherheitsupdates automatisch mit Neustart 03:30 (auch für die Caddy-Quelle);
Caddy aus der offiziellen Paketquelle mit festem Schlüssel-Fingerabdruck
`65760C51EDEA2017CEA2CA15155B6D79CA56EA34` (gegen den auf der Box installierten Schlüssel
gegengeprüft; bei Abweichung wird Caddy nicht installiert); nftables: eingehend nur TCP 22/80/443 und
UDP 443 (IPv4 und IPv6, ICMP/ICMPv6); sshd: Root nur mit Schlüssel, kein Passwort, **keinerlei
Weiterleitung** (TCP, Stream-Local, Agent, X11, Tunnel-Gerät, Gateway-Ports); Caddy ohne Zugriffsprotokoll,
Zeitlimits (Header 10 s, Körper 30 s, Leerlauf 2 min), HSTS, **Admin-API nur als Unix-Socket**
(`/run/caddy/admin.sock`, 0600, Benutzer `caddy`; die App darf Loopback erreichen und könnte Caddy sonst über
`127.0.0.1:2019` umkonfigurieren), Zertifikate **nur von Let's Encrypt**. `relay-selbsttest` prüft sshd,
nftables, Caddy, den Socket und dass `127.0.0.1:2019` auch für den Dienstbenutzer zu ist.

Körpergrenzen (nur im jeweiligen `handle`, nie site-weit): `/api/extern/*` 64 KB, `/api/sync/v1/*` 1 MiB,
`/api/sync/v1/medien/<id>/teil/<n>` 5 MiB (Grenzen als `1MiB`/`5MiB`, Caddys `MB` wäre 10^6). CORS setzt nur Caddy und nur für `/api/extern/*` (auch in den
Fehlerantworten 413/503); `/api/sync/*` bekommt nie CORS, und was die App an `Access-Control-*` setzt, wird entfernt.
Ist die App nicht da (502/503/504), antwortet Caddy `503 Gerade nicht erreichbar.` mit `Retry-After: 60`.

**Schritte des Inhabers (Grundeinrichtung):**

1. **Hetzner-Konto** anlegen und **sofort 2FA einschalten**. SSH-Schlüssel hochladen (öffentlicher Teil).
2. **Server anlegen:** Standort Nürnberg oder Falkenstein, Image **Ubuntu 26.04**, Typ **CX23** (x86_64;
   Ausweichen: CAX11, dann arm64-Paket), **IPv4 und IPv6**, den SSH-Schlüssel auswählen. Unter „Cloud config“ den
   Inhalt von `deploy/relay/cloud-init.yaml` einfügen.
3. **Hostschlüssel außerhalb des Netzes prüfen, vor dem ersten `ssh`:** cloud-init schreibt die
   `SSH HOST KEY FINGERPRINTS` auf die Konsole; in der Hetzner-Konsole (Reiter „Console“, Web-Konsole)
   anmelden bzw. mitlesen und `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` ausführen. Beim ersten
   `ssh root@<ip>` muss der angezeigte Fingerabdruck genau diesem entsprechen. Ein gleicher Schlüssel
   bei einer **späteren** Anmeldung beweist nichts (er wurde dann ja schon akzeptiert).
4. **DNS bei STRATO:** `A`- (und `AAAA`-)Eintrag `api.xn--bckerei-heusser-0kb.de` auf die Adressen der VM,
   TTL 300 s. Kein DNS-Umzug.
5. **Prüfen, sobald der Name auflöst** (auf dem Mac, aus dem Repo):
   `VM_KEY=~/.ssh/<schlüssel> bash deploy/relay/vm-check.sh <vm-ipv4> SHA256:<fingerabdruck>`. Das Skript
   vergleicht den Hostschlüssel mit dem Fingerabdruck aus Schritt 3 (erst dann meldet es sich an) und
   **speichert ihn** in `~/.config/bakery-vm/known_hosts` (`vm-einrichten.sh` und `vm-deploy.sh` melden sich nur mit
   dieser Datei an). Es prüft DNS, cloud-init, `/root/RELAY-FEHLER-*` und `relay-selbsttest`, startet Caddy neu
   (Let's Encrypt wartet nach fehlgeschlagenen Versuchen sonst mit Backoff) und prüft von außen: 503 (oder 200,
   wenn die App schon läuft) mit CORS für die Apps, 404 sonst, HTTP → HTTPS, Admin-Port zu. Es fasst die Box nicht an.
6. Von Hand dasselbe: `sudo relay-selbsttest` (alles „ok“), `/root/RELAY-FEHLER-*` darf es nicht geben,
   `curl -si https://api.xn--bckerei-heusser-0kb.de/api/extern/x` (503, `Retry-After: 60`), `/x` (404).
   `/var/log/relay-setup.log` zeigt den Verlauf der Einrichtung.
7. **Auftragsverarbeitungsvertrag (AVV)** mit Hetzner in der Hetzner-Konsole abschließen
   (Datenschutzerklärung: PR #278).
8. Optional: in der **Hetzner-Cloud-Firewall** Port 22 auf eigene Adressen beschränken (zusätzlich zu
   nftables auf der VM).

**Betrieb der App (TASK-111).** Es gibt **keinen Weg von der Pi/Box in die VM oder zurück** außer den
ausgehenden HTTPS-Aufrufen der Box (`/api/sync/v1/*`). Alles Folgende läuft vom Mac des Inhabers über SSH mit
dem eigenen Hetzner-Schlüssel (`VM_KEY`) und der geprüften `known_hosts`.

1. **Schlüssel der Box erzeugen** (Box): `deploy.sh` mit dem neuen Stand, dann `sudo /opt/bakery/bin/install.sh`. Es
   legt `/etc/bakery/extern-sync.key` an und gibt den öffentlichen Schlüssel aus (PEM, T3a). Ihn auf den Mac
   kopieren, z. B. als `box.pub`.
2. **VM einrichten** (Mac, einmalig, idempotent):
   `VM_KEY=~/.ssh/<schlüssel> bash deploy/extern-vm/vm-einrichten.sh <vm-ipv4> box.pub`.
   Installiert Node 22 (NodeSource, Schlüssel mit festem Fingerabdruck), Benutzer `bakery-extern`, Ordner, Unit,
   journald-Begrenzung (200 MB, 14 Tage), die neue Caddyfile (Caddy wird dabei **neu gestartet**, nicht nur
   neu geladen, weil der Admin-Socket neu ist); erzeugt **auf der VM** das JWT-Geheimnis und das Schlüsselpaar
   der VM. Ausgabe: nur der **öffentliche** Schlüssel der VM. Den auf der Box nach `/etc/bakery/extern-vm.pub` legen.
   Der NodeSource-Fingerabdruck in `deploy/extern-vm/node-installieren.sh` wurde am 2026-12-21 vom Inhaber gegen den
   Schlüssel geprüft, der schon auf der Box liegt. Installiert wird nicht die heruntergeladene Datei, sondern nur
   ein Schlüssel: Import in einen temporären Schlüsselbund, genau **ein** Hauptschlüssel mit diesem Fingerabdruck,
   Export genau dieses Schlüssels. Bei Abweichung bricht die Installation ab, bevor etwas installiert wird (ebenso
   der Caddy-Schlüssel in `cloud-init.yaml`).
3. **Paket einspielen** (Mac): die Lauf-ID des CI-Laufs von `main` finden:
   `gh run list -w CI -b main -e push --limit 5` (Job `extern-vm-paket`, Artefakt `bakery-extern-paket`).
   **Artefakte verfallen nach 30 Tagen.** Ist der Lauf älter (z. B. beim Neuaufbau), erst
   `gh workflow run ci.yml --ref main` starten und den neuen Lauf abwarten. Dann
   `VM_KEY=… bash deploy/extern-vm/vm-deploy.sh <vm-ipv4> --run <lauf-id>`. Das Skript prüft **vorher**:

   - der Lauf ist grün, vom Ereignis `push` (oder `workflow_dispatch`), Workflow `CI`, aus `H-Bakery/website`
     selbst (kein Fork, kein Pull Request) und von `main`;
   - das Paket gehört zu genau dem Commit des Laufs (`bakery-extern-<sha>`);
   - die Prüfsumme stimmt (bei Abweichung Abbruch, nichts geht zur VM);
   - `gh attestation verify` bestätigt, dass das Paket vom Workflow `.github/workflows/ci.yml` dieses Repos gebaut
     wurde (Herkunftsnachweis `actions/attest-build-provenance`, nur Pushes auf `main` schreiben ihn). Ohne gültigen
     Nachweis Abbruch; nur im Notfall `--ohne-attestierung`.

   Dann kopiert es das Paket und lässt `bakery-extern-installieren` in einer **eigenen systemd-Einheit**
   (`systemd-run --wait --pipe`) laufen, die einen Abbruch der SSH-Verbindung überlebt: Dienst stoppen (Einheit
   inaktiv und Port frei prüfen), Sicherungskopie `VACUUM INTO vor-deploy.db` (als Dienstbenutzer), Migration
   **nur als Dienstbenutzer** (eigene Einheit ohne Netz, Dateisystem nur lesbar außer dem Datenordner), starten
   (`reset-failed` vorher), prüfen, dass wirklich ein **neuer Prozess** läuft, `/gesund` abwarten. **Grün:** die
   Kopie wird sofort gelöscht (sie enthält Personendaten). **Rot** (auch bei Signal oder Verbindungsabbruch mitten im
   Lauf): Kopie zurückspielen, voriges Release starten, Kopie löschen (Exit 5). Protokoll auf der VM:
   `/var/log/bakery-extern-deploy.log`. Drei Releases bleiben. Von Hand: `… --paket <datei> [--sums <SHA256SUMS>]`.

4. **Zurück auf das vorige Release** (nur Code, die Datenbank bleibt): `bash deploy/extern-vm/vm-deploy.sh <vm-ipv4> --rollback`.
5. **Box umstellen** (Box): `bakery.env` mit `EXTERN_SYNC=an`, `EXTERN_VM_URL` und `EXTERN_BASIS_URL`
   (beide `https://api.xn--bckerei-heusser-0kb.de`), API neu starten, `HEALTH_CHECKS` um `extern-sync` ergänzen
   (siehe TASK-111, Schritte des Inhabers).
6. **Nach einem Deploy prüfen** (VM): `systemctl status bakery-extern`, `journalctl -u bakery-extern -n 50` (darf keine
   Namen, Telefonnummern oder Tokens zeigen), `ls /var/lib/bakery-extern` (**keine** `vor-deploy.db`),
   `ls -l /var/lib/bakery-extern/extern.db*` (alle Dateien gehören `bakery-extern`).
7. **Schlüsselwechsel der Box** (neuer Schlüssel mit `install.sh --extern-sync-neu`):
   `bash deploy/extern-vm/vm-einrichten.sh <vm-ipv4> --box-pub-neu neu.pub [--tage 14]` legt `box-neu.pub` + `box-neu.bis`
   an (höchstens 14 Tage; beide Schlüssel gelten). Wenn die Box mit dem neuen Schlüssel läuft:
   `… --box-pub-uebernehmen` (der alte Schlüssel ist dann weg). **Schlüssel der VM wechseln:**
   `… --vm-schluessel-neu` gibt den neuen öffentlichen Teil aus → auf der Box als `/etc/bakery/extern-vm-neu.pub`
   (die Box nimmt beide an) → `… --vm-schluessel-aktivieren` → auf der Box `extern-vm-neu.pub` nach `extern-vm.pub` umbenennen.

**VM neu aufbauen** (Totalverlust, Umzug, und **nach jeder Übernahme der VM**: dann immer neu, nie reparieren;
Design §2.6). Die Kundschaft merkt eine automatische Neuanmeldung und den Verlust der Bestellungen, die die Box
noch nicht abgeholt hatte (bei laufender Box höchstens eine Minute).

1. Neue VM wie oben mit `cloud-init.yaml` anlegen, Hostschlüssel in der Konsole prüfen, `vm-check.sh` laufen lassen
   (und **nach dem DNS-Schritt 5 noch einmal**: erst dann erreicht es die Adresse und prüft das Zertifikat).
   **Bei einer Übernahme zuerst** `extern-vm.pub` und `extern-vm-neu.pub` auf der Box **löschen** (der alte
   Schlüssel der VM darf keine Antwort mehr beglaubigen) und `bash deploy/extern-vm/vm-einrichten.sh` nur mit einem
   **neuen** Schlüssel der Box aufrufen: `install.sh --extern-sync-neu`, neuen öffentlichen Schlüssel als `box.pub` übergeben.
2. `vm-einrichten.sh <vm-ipv4> box.pub`: neues JWT-Geheimnis (alle Sitzungen enden), **neues** Schlüsselpaar der VM,
   neue leere Datenbank mit neuer **Instanz** (entsteht beim ersten Start der App). Den neuen öffentlichen Schlüssel
   der VM auf der Box als `/etc/bakery/extern-vm-neu.pub` ablegen (die Box nimmt beide an). Läuft der Abgleich,
   `extern-vm-neu.pub` → `extern-vm.pub` umbenennen (nach einer Übernahme: den alten Schlüssel **sofort** entfernen).
3. `vm-deploy.sh <vm-ipv4> --run <lauf-id>` spielt das Paket ein (Lauf-ID und Ablauf der Artefakte: Schritt 3 oben,
   `gh run list -w CI -b main -e push`; ältere Läufe haben kein Artefakt mehr, dann `gh workflow run ci.yml --ref main`).
4. Die Box sieht in `hallo` die neue Instanz und eine leere DB (`vollabgleichNoetig`): sie sendet Snapshots, alle
   Karten (Register) und Kartenstände neu und verwirft offene Bestellstatus der alten Instanz.
5. **DNS** bei STRATO auf die neue Adresse (A; AAAA, sobald es einen gibt).
6. **CAA-Eintrag** (STRATO): `0 issue "letsencrypt.org"` **ohne** `accounturi`. Mit `accounturi` müsste nach jedem
   Neuaufbau erst die neue ACME-Konto-URL gelesen und der Eintrag geändert werden, bevor Caddy ein Zertifikat
   bekommt - sonst bleibt die API ohne Zertifikat. Die Caddyfile erlaubt ohnehin nur Let's Encrypt.
7. **Nach einer Übernahme zusätzlich:** Schlüsselwechsel aller QR-Schlüssel (Design §9), Hetzner-Zugang (Passwort,
   2FA, SSH-Schlüssel) erneuern, die alte VM löschen.

**Alternativen (nicht gewählt):**

- _Hetzner-Relay mit SSH-Reverse-Tunnel_ (`ssh -R` von der Box zur VM, VM leitet `/api/extern/*` durch):
  verworfen, weil die VM dann einen eingehenden Weg zur Box hat; der Inhaber will keinen.
- _Cloudflare Tunnel_ und _Tailscale Funnel_: verworfen (nur deutsche Anbieter, kein DNS-Umzug); der
  alte Entwurf steht unter 7.2.

### 7.2 Pi-Seite von `/api/extern` (Entwurf mit Cloudflare Tunnel, nicht gewählt) (TASK-104)

> Stand vor der Entscheidung für die VM (7.1). Die Pi-Seite (Positivliste in Caddy, eigener Listener
> `:5001`, Schalter `EXTERN_*`) bleibt gültig; **die Beschreibung des Tunnels und des
> Cloudflare-DNS-Umzugs ist nicht der gewählte Weg.**

Die Oberflächen (`/app/`, `/partner/`) liegen auf GitHub Pages (statisch, öffentlich). Ihre Daten
kommen von der Box über **einen** öffentlichen Pfad: `/api/extern/*` ([api/extern.md](api/extern.md)).
Kein Router-Port wird geöffnet; ein Tunnel verbindet die Box nach außen.

```
Browser -> https://xn--bckerei-heusser-0kb.de/partner/   GitHub Pages (Seiten)
        -> https://api.baeckerei-heusser.de/api/extern/*             Tunnel
             -> Caddy 127.0.0.1:8081  (Positivliste auf der rohen URI, sonst 404)
             -> bakery-api, EIGENER Listener 127.0.0.1:5001 (kennt nur /api/extern)
```

Zwei Sicherungen hintereinander, damit ein Fehler in einer nicht die Verwaltung öffnet:

1. **Caddy** (`http://:8081`, nur 127.0.0.1, Block `extern` in beiden Caddyfiles) lässt nur Anfragen
   durch, deren **rohes Request-Target** `^/api/extern(/<Segment>)*/?(\?…)?$` entspricht - Segmente
   ohne führenden Punkt, ohne `%`-Kodierung, ohne `//`. Wichtig: Caddys `path`-Matcher sieht den
   _bereinigten_ Pfad, `reverse_proxy` schickt aber das _Original_ weiter; so kamen
   `/health/../api/extern/x` oder `/api/users/..%2fextern%2fx` an einer Pfadprüfung vorbei. Alles
   andere beantwortet Caddy mit 404 `Nicht gefunden.`. Der Block hat bewusst keinen Host (`http://:8081`):
   der Tunnel reicht `Host: api.baeckerei-heusser.de` durch, und ein Host-Matcher auf 127.0.0.1 lieferte sonst
   eine leere 200. Die Client-IP für die IP-Bremsen setzt Caddy aus `Cf-Connecting-Ip`
   (`header_up X-Forwarded-For {http.request.header.Cf-Connecting-Ip}`): ein vom Client mitgeschicktes
   `X-Forwarded-For` wird ersetzt, nicht ergänzt, und kann nichts fälschen. **Funnel:** dort gibt es
   `Cf-Connecting-Ip` nicht - der Wert ist leer, die API sieht 127.0.0.1, alle Besucher teilen sich
   dann ein Limit. Vor dem Funnel-Betrieb prüfen, welche Kopfzeile die echte Adresse trägt, und
   `header_up` entsprechend anpassen.
2. **Eigener Listener `127.0.0.1:5001`** (`EXTERN_PORT`, immer Loopback, nur mit `EXTERN_API=an`):
   ein eigener Express-Server, der nur den `/api/extern`-Router kennt - keine Verwaltungs-Route,
   keine Sitzungen. Selbst wenn Caddy etwas Falsches durchließe, gibt es dort nur `/api/extern/*`.
   Der Haupt-Listener `:5000` hängt den Router weiterhin ein (Entwicklung, Tests, LAN-Test ohne
   Tunnel): dort schützt ihn derselbe Token-Check, und `:5000` ist von außen nie erreichbar.

Die Verwaltung bleibt unter `intern.<domain>` bzw. im LAN. Zusätzlich trennt die Haupt-Site
(`(bakery_site)`) jede Anfrage mit `Cf-Connecting-Ip`, `Cf-Ray` oder `Tailscale-Funnel-Request`
ohne Antwort: Zeigt ein Tunnel versehentlich auf Port 80/443, öffnet er die Verwaltung nicht.
(`Tailscale-Funnel-Request` steht nicht in der Tailscale-Doku; beim Einrichten von Funnel prüfen,
welche Kopfzeilen tatsächlich ankommen, z. B. mit dem Testaufruf unter „Funnel“.) Bei dieser
Gelegenheit ist auch das `abort` für Fremdadressen auf `handle @outside { abort }` umgestellt:
`abort` allein sortiert Caddy _nach_ `handle` und lief deshalb nie.

**Schalter (Standard aus).** In `/etc/bakery/bakery.env` (Vorlage `deploy/bakery.env.example`):

| Variable              | Bedeutung                                                                                                                                                                                                                                 |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EXTERN_API`          | `an` schaltet `/api/extern/*` ein und startet den Listener auf `EXTERN_PORT`. Alles andere (auch leer): die API antwortet dort 404.                                                                                                       |
| `EXTERN_PORT`         | Port des extern-Listeners, Standard `5001`, nur auf 127.0.0.1. Muss zum Caddy-Block passen und sich von `PORT` unterscheiden.                                                                                                             |
| `EXTERN_CORS_ORIGINS` | Komma-getrennt, genau die Pages-Origins **in Punycode**, ohne Pfad und ohne `/` am Ende: `https://xn--bckerei-heusser-0kb.de` (und `https://www.xn--bckerei-heusser-0kb.de`, falls `www` benutzt wird). Browser senden die Punycode-Form. |
| `EXTERN_JWT_SECRET`   | Optional, mind. 32 Zeichen, **anders als `JWT_SECRET`**. Ohne: wird aus `JWT_SECRET` abgeleitet (anderer Schlüssel).                                                                                                                      |

Nach einer Änderung `sudo systemctl restart bakery-api`. Auf der Seite braucht der Build die
Repository-Variable **`EXTERN_API_URL`** (GitHub → Settings → Secrets and variables → Actions →
Variables), z. B. `https://api.baeckerei-heusser.de`; ohne sie baut der Pages-Workflow die Apps ohne Verbindung
(Warnung im Lauf). Nach dem Setzen den Workflow „Deploy to GitHub Pages“ neu starten.

Die Apps halten das Zugriffs-Token nur im Arbeitsspeicher und das Refresh-Token in `sessionStorage`
(nicht `localStorage`: `/app` und `/partner` teilen eine Origin). Schließt man den Tab, ist man
abgemeldet; ein Neuladen behält die Sitzung. Ein HttpOnly-Cookie wäre noch sicherer gegen Skripte
auf der Seite, geht aber nur, wenn die API in derselben „Site“ liegt wie die Seiten
(`SameSite=Strict`) - mit der empfohlenen zweiten Domain für `api.` wäre sie es nicht.

**Entscheidung des Inhabers: Cloudflare Tunnel** (DDoS-Schutz, WAF-Regeln). Er braucht, dass die
DNS-Verwaltung der Domain **für den Tunnel-Hostnamen** bei Cloudflare liegt. Die Domains liegen heute
bei STRATO.

#### Schritt 0: Welche Domain bekommt `api.`? (entschieden)

**Entscheidung des Inhabers:** die öffentliche API läuft unter **`api.baeckerei-heusser.de`** - der
zweiten Domain ohne Umlaut, nicht unter der Pages-Domain `bäckerei-heusser.de`
(`xn--bckerei-heusser-0kb.de`), an der die E-Mail der Bäckerei hängt (DMARC `p=reject`). Folgen:

- Nur `baeckerei-heusser.de` zieht mit der DNS-Verwaltung zu Cloudflare (Schritt 1, `DOM=baeckerei-heusser.de`);
  die Zone der Haupt-Domain und ihre E-Mail bleiben bei STRATO unberührt. Vorher prüfen, ob an
  `baeckerei-heusser.de` selbst Mail oder Web hängt (Schritt 1, Bestand sichern) - dann gilt dort alles
  aus Schritt 1.
- Tunnel-Adresse: `api.baeckerei-heusser.de`. Repository-Variable `EXTERN_API_URL` (Pages-Build, `API_BASE`
  der Kunden- und Partner-App) = `https://api.baeckerei-heusser.de`; `EXTERN_BASIS_URL` in
  `bakery.env` ebenso.
- `EXTERN_CORS_ORIGINS` = die Pages-Herkunft der Apps, **Punycode**: `https://xn--bckerei-heusser-0kb.de`
  (und `https://www.…`, falls benutzt). Die API ist damit eine andere „Site“ als die Seiten: CORS ist Pflicht
  und eingerichtet, ein Cookie-Token (`SameSite=Strict`) ginge nicht - deshalb liegt das Refresh-Token in
  `sessionStorage`.
- Die Tabelle der Alternative (Haupt-Domain) entfällt; die Schritte 1 ff. beschreiben den Umzug von
  `baeckerei-heusser.de`. Würde der Inhaber doch die Haupt-Domain nehmen, gilt Schritt 1 in voller Länge
  für sie (DKIM `strato-dkim-0001/0002`, `_dmarc`, MX, `autoconfig`/`autodiscover`).

#### Schritt 1: DNS von STRATO zu Cloudflare umziehen

Nur die **DNS-Verwaltung** zieht um (wer antwortet auf „wo ist die Domain?“). Die Domain bleibt bei
STRATO registriert, auch Postfächer und Webspace bleiben dort. Fehler hier legen bei A Webseite
**und E-Mail** lahm - darum diese Reihenfolge und ein ruhiger Zeitpunkt (nicht zu den Stoßzeiten,
nicht Freitag Abend).

1. **Bestand sichern, vor allem anderen - mit `dig` direkt gegen die STRATO-Nameserver**, nicht nur
   per Bildschirmfoto (das Kundenmenü zeigt nicht alles, z. B. Platzhalter-Einträge):

   ```bash
   DOM=baeckerei-heusser.de
   NS=$(dig +short NS $DOM | head -1)         # …rzone.de
   for T in SOA NS A AAAA MX TXT CAA CNAME; do echo "== $T"; dig +noall +answer @$NS $DOM $T; done
   for N in www mail autoconfig autodiscover _dmarc strato-dkim-0001._domainkey strato-dkim-0002._domainkey \
            _autodiscover._tcp intern api '*'; do
     for T in A AAAA CNAME MX TXT SRV; do dig +noall +answer @$NS $N.$DOM $T; done
   done > dns-sicherung-$(date +%F).txt
   ```

   Ausdrücklich festhalten und nach dem Umzug wiedererkennen:

   - GitHub Pages: vier `A`- (und `AAAA`-)Einträge, `CNAME` für `www`, ggf. `TXT _github-pages-challenge-…`
   - **E-Mail:** alle `MX`-Einträge, **auch ein Platzhalter-MX (`*`)**; die DKIM-Schlüssel
     **`strato-dkim-0001._domainkey`** und **`strato-dkim-0002._domainkey`** (jeweils `CNAME`
     oder `TXT`); **`_dmarc`** (steht auf `p=reject`, und es gibt **keinen SPF-Eintrag** - die
     Zustellbarkeit hängt also allein an DKIM; fehlt ein DKIM-Eintrag nach dem Umzug, werden
     Nachrichten abgewiesen); `autoconfig` und `autodiscover` (`CNAME`/`SRV`)
   - Verifizierungs-`TXT` (Google, Bing), `CAA`, Subdomains wie `intern`
   - Ist **DNSSEC** bei STRATO eingeschaltet, vorher ausschalten und die Wartezeit der Vorgabe abwarten.
   - **Offene Frage an STRATO (vor dem Umzug klären):** „Rotiert STRATO die DKIM-Schlüssel
     (`strato-dkim-0001/0002`) bei externem DNS weiter?“ Bei STRATO-DNS tauscht STRATO die Einträge
     selbst. Bei Cloudflare-DNS würde eine Rotation unbemerkt ins Leere laufen, bis jemand den neuen
     Wert dort einträgt. Antwort und ggf. Prüfrhythmus hier eintragen: _(offen)_.

2. **Cloudflare-Konto** anlegen (Tarif „Free“), „Domain hinzufügen“. Cloudflare liest die Einträge
   automatisch ein - **das ist nur ein Vorschlag, nie vollständig**.
3. **Einträge abgleichen:** jede Zeile der Sicherung in Cloudflare prüfen, fehlende von Hand
   ergänzen. **GitHub Pages und E-Mail auf „Nur DNS“ (graue Wolke)**, nicht „Proxied“. Nur der
   Tunnel-Eintrag `api.` ist orange.
4. **TTL senken** (bei STRATO auf 300 s, einen Tag vorher). Die TTL der **NS-Einträge** selbst
   (bis zu 24 h) bleibt: das ist die Zeit, in der ein Zurückdrehen noch auf die alten Server
   verweisen kann.
5. **Nameserver bei STRATO umstellen:** auf die zwei Namen, die Cloudflare anzeigt
   (`<name>.ns.cloudflare.com`). Menüführung je Paket verschieden („Domainverwaltung →
   Nameserver“); sonst Kundenservice.
6. **Warten und prüfen:** Cloudflare zeigt „Aktiv“. Dann der Reihe nach: Webseite lädt (Zertifikat
   von GitHub gültig, mit und ohne `www`); E-Mail **an** die Domain senden und **von** ihr senden,
   Kopfzeilen der empfangenen Nachricht zeigen `dkim=pass`; `dig NS`/`dig MX`/`dig TXT _dmarc`/
   die beiden DKIM-Namen gegen die Sicherung vergleichen.
7. **Zurück, falls etwas fehlt:** bei STRATO wieder die alten Nameserver eintragen - die alten
   Einträge dort sind unverändert. Bis zu 24 h (NS-TTL) kann es dauern, bis alle Resolver wieder
   dort fragen; Sicherung aufbewahren.

Cloudflare Free: Rate-Limiting-Regeln haben ein **festes 10-Sekunden-Fenster** (nicht „je Minute“);
die Regel unten entsprechend wählen (z. B. 30 Anfragen / 10 s je IP).

Nebeneffekt bei A: Mit Cloudflare als DNS-Anbieter funktioniert auch das DNS-01-Zertifikat der Box
(§3.7) direkt (Alternativ-Block `dns cloudflare` im `Caddyfile`).

#### Schritt 2: Tunnel einrichten

Anmelden und Tunnel anlegen **auf dem Mac, nicht auf der Box**: `cloudflared tunnel login`
schreibt eine `cert.pem`, die für das **ganze Konto** DNS ändern darf - sie darf nie auf die Box.

```bash
# auf dem Mac
cloudflared tunnel login                          # Browser, Domain wählen -> ~/.cloudflared/cert.pem (bleibt hier)
cloudflared tunnel create bakery-extern           # -> ~/.cloudflared/<tunnel-id>.json (Zugangsdaten des Tunnels)
cloudflared tunnel route dns bakery-extern api.baeckerei-heusser.de

# auf die Box kommt NUR die Zugangsdaten-Datei, root:root 600
scp ~/.cloudflared/<tunnel-id>.json <box>:/tmp/
ssh <box> 'sudo install -o root -g root -m 600 /tmp/<tunnel-id>.json /etc/cloudflared/<tunnel-id>.json && rm /tmp/<tunnel-id>.json'
ssh <box> 'sudo tee /etc/cloudflared/config.yml >/dev/null' <<'YAML'
tunnel: <tunnel-id>
credentials-file: /etc/cloudflared/<tunnel-id>.json
ingress:
  - hostname: api.baeckerei-heusser.de
    service: http://127.0.0.1:8081      # NUR der Tunnel-Ausgang von Caddy, nie :80/:443
  - service: http_status:404
YAML
ssh <box> 'sudo cloudflared --config /etc/cloudflared/config.yml service install && sudo systemctl enable --now cloudflared'
```

Prüfen: auf der Box darf es **keine** `~/.cloudflared/cert.pem` geben (`sudo find / -name cert.pem -path '*cloudflared*'`).

Token-Variante (Dashboard „Zero Trust → Networks → Tunnels“, Tunnel mit Token): den Token **nie** in
die Unit-Datei oder in die Kommandozeile (sichtbar in `ps`/Journal). Stattdessen eine Datei
`/etc/cloudflared/token` (`root:root`, 600) und in einem Drop-in
(`/etc/systemd/system/cloudflared.service.d/token.conf`) `ExecStart=` leeren und
`ExecStart=/usr/bin/cloudflared tunnel --no-autoupdate run --token-file /etc/cloudflared/token`
setzen. Der Hostname `api.baeckerei-heusser.de` zeigt dort auf `http://127.0.0.1:8081`.

Dann in Cloudflare für `api.baeckerei-heusser.de`: **WAF → Rate-Limiting-Regel** für `/api/extern/*` (siehe
10-Sekunden-Fenster oben; die API hat zusätzlich eigene Limits) und „Bot Fight Mode“ an. Optional
eine **WAF-Regel auf dem rohen Pfad** (zweite Linie vor Caddy): _Block_, wenn
`http.request.uri.path` `..`, `%2f`, `%2e`, `%5c` oder `//` enthält. Der Tunnel-Hostname darf
**nie** auf `intern.<domain>` oder Port 80/443 zeigen.

#### Schritt 3: einschalten und prüfen

```bash
sudo /opt/bakery/bin/install.sh && sudo systemctl reload caddy      # Caddy-Block „extern“
# in /etc/bakery/bakery.env: EXTERN_API=an, EXTERN_CORS_ORIGINS=https://xn--bckerei-heusser-0kb.de
sudo systemctl restart bakery-api
ss -ltn | grep -E ':(5001|8081) '                                   # beide nur auf 127.0.0.1

# erlaubt
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8081/api/extern/oeffentlich/oeffnungszeiten   # 200
curl -s -o /dev/null -w '%{http_code}\n' -H 'Host: api.baeckerei-heusser.de' http://127.0.0.1:8081/api/extern/oeffentlich/sortiment   # 200, nicht leer
# Umgehungsversuche: --path-as-is, sonst bereinigt curl den Pfad vorher. Alle MÜSSEN 404 sein
# UND den Text "Nicht gefunden." liefern (eine leere Antwort ist ein Fehler).
for P in /api/auth/me /health / '/health/../api/extern/x' '/api/users/..%2fextern%2fx' \
         '/api/auth/login;/../../extern/x' '//api/extern/x' '/api/extern%2fx' '/api/extern/../users'; do
  printf '%s -> ' "$P"; curl -s --path-as-is -w ' [%{http_code}]\n' "http://127.0.0.1:8081$P"
done
# von außen, durch den Tunnel
curl -s -o /dev/null -w '%{http_code}\n' https://api.baeckerei-heusser.de/api/extern/oeffentlich/sortiment   # 200
curl -s --path-as-is -w ' [%{http_code}]\n' 'https://api.baeckerei-heusser.de/health/../api/extern/x'         # 404 Nicht gefunden.
curl -s -o /dev/null -w '%{http_code}\n' https://api.baeckerei-heusser.de/api/users                           # 404
```

`deploy/tests/run-tests.sh` prüft dieselben Pfade automatisch gegen einen echten Caddy (wird
übersprungen, wenn `caddy` fehlt).

#### Alternative zum Ausprobieren: Tailscale Funnel

Keine eigene Domain, kein Zusatzdienst - aber auch kein DDoS-/WAF-Schutz. Nur zum Testen.

**Nur auf dem eigenen Port 8443**, nie 443 oder 80: Die Box teilt die Verwaltung bereits per
`tailscale serve` (§7, „Zugriff über Tailscale“); `tailscale funnel --bg 8081` ohne `--https`
würde auf 443 die vorhandene Freigabe **verdrängen** und die Verwaltung wäre öffentlich im Netz.

```bash
tailscale serve status                                  # erst ansehen, was schon geteilt wird
sudo tailscale funnel --bg --https=8443 8081            # Funnel kennt 443, 8443, 10000 - hier nur 8443
curl -s -o /dev/null -w '%{http_code}\n' https://<box>.<tailnet>.ts.net:8443/api/extern/oeffentlich/sortiment   # 200
tailscale funnel status                                 # darf NUR :8443 -> 127.0.0.1:8081 zeigen
```

Die Adresse (mit `:8443`) gehört in `EXTERN_API_URL`. Funnel muss in der Tailnet-Richtlinie erlaubt
sein (`nodeAttrs` → `funnel`). **Ausschalten:** `sudo tailscale funnel --https=8443 off` (nur diese
Freigabe; `tailscale funnel reset` löscht alles und gehört nicht in diesen Ablauf). Danach
`tailscale serve status` prüfen: die bisherige Verwaltungs-Freigabe muss unverändert da sein.

#### Prüfschritt nach dem Rollout: echte Client-IP hinter dem Tunnel

Die Limits der API (je IP) arbeiten mit `req.ip`. Hinter `cloudflared` kommt jede Anfrage von
`127.0.0.1`; deshalb setzt der Caddy-Block `extern` bereits
`header_up X-Forwarded-For {http.request.header.Cf-Connecting-Ip}` (ein mitgeschicktes Original wird ersetzt).
Nach dem Einschalten prüfen: zwei Geräte (Mobilfunk und WLAN) rufen
`https://api.baeckerei-heusser.de/api/extern/oeffentlich/oeffnungszeiten` auf; die 429 eines Geräts darf das
andere nicht treffen. Sehen beide dieselbe Adresse (`127.0.0.1`), kommt `Cf-Connecting-Ip` nicht an
(z. B. bei Tailscale Funnel): die Kopfzeile mit der echten Adresse bestimmen und `header_up` anpassen.

#### Notaus (von sanft nach hart)

1. `EXTERN_API=aus` (oder die Zeile löschen) in `/etc/bakery/bakery.env`, `sudo systemctl restart bakery-api`:
   der Listener `:5001` startet nicht mehr. Ohne Listener würde Caddy mit 502 antworten; der Block
   `extern` hat dafür `handle_errors { respond "Nicht gefunden." 404 }` - von außen kommt also 404
   (Test: `deploy/tests/run-tests.sh`, „Notaus“). Bestehende Anmeldungen bleiben in der Datenbank.
2. `sudo systemctl stop cloudflared` (bzw. `tailscale funnel --https=8443 off`): von außen kommt
   nichts mehr durch (Apps zeigen „keine Verbindung“).
3. Im Cloudflare-Dashboard den DNS-Eintrag `api.baeckerei-heusser.de` löschen oder den Tunnel entfernen.

Ein einzelnes Konto sperrt der Inhaber in der Verwaltung (beendet dessen Sitzungen sofort).

**Beobachten:** Zugriffe stehen als `[extern] <Methode> <Pfad> - <Status>` im Journal (`journalctl -u bakery-api | grep '\[extern\]'`), ohne Query und ohne Inhalte. Auffälligkeiten (`extern_login_failed`,
`extern_refresh_reuse`) stehen im `audit_log`; `extern_login_failed` enthält nur die Kontoart,
nie Namen. Viele 429er in kurzer Zeit = jemand probiert; die Cloudflare-Regel verschärfen.

#### Datenschutz: Cloudflare als Auftragsverarbeiter

Cloudflare sieht als Tunnel-/DNS-Anbieter die IP-Adressen der Besucher von `api.baeckerei-heusser.de`. Vor dem
Livegang: Auftragsverarbeitungsvertrag (DPA) mit Cloudflare abschließen (im Dashboard unter
Konto → Rechtliches) und die Datenschutzerklärung der Seite ergänzen. Textvorschlag zur Prüfung
durch den Inhaber:

> **Cloudflare.** Für den Zugriff auf unsere Bestell- und Partnerfunktionen nutzen wir den Dienst
> Cloudflare (Cloudflare, Inc., 101 Townsend St., San Francisco, CA 94107, USA). Cloudflare leitet
> Anfragen an unseren Server weiter und schützt ihn vor Missbrauch. Dabei werden technisch
> notwendige Verbindungsdaten (insbesondere Ihre IP-Adresse) verarbeitet. Rechtsgrundlage ist
> unser berechtigtes Interesse an einem sicheren und stabilen Betrieb (Art. 6 Abs. 1 lit. f
> DSGVO). Mit Cloudflare besteht ein Vertrag zur Auftragsverarbeitung; die Übermittlung in die
> USA stützt sich auf den Angemessenheitsbeschluss zum EU-US Data Privacy Framework bzw.
> Standardvertragsklauseln.

## 8. Störungen

**Regel (M3):** blockiert die App die Arbeit länger als **10 Minuten**, wird auf Papier
umgestellt (§9). Erst arbeiten, dann reparieren.

### 8.1 Alarm prüfen

```bash
sudo systemctl start bakery-health.service; journalctl -u bakery-health -n 20   # jede Prüfung im Log
systemctl list-timers 'bakery-*'
systemctl --failed
```

Nicht `sudo -u bakery health.sh` von Hand: als `bakery` ist `ops.env` nicht lesbar, das Skript
hätte keinen Telegram-Zugang, würde eine Störung aber trotzdem als „gemeldet" vermerken.

**Drei Zustände je Prüfung.** `ok`, `GESTÖRT` (Telegram „STÖRUNG“, der Lauf endet mit Exit 1, die
Unit steht in `systemctl --failed`) und `OFFEN`: die Box läuft, aber etwas ist noch nicht
eingerichtet – das Off-site-Ziel des Backups (Q4) oder der Alarmkanal selbst (`TELEGRAM_BOT_TOKEN`
/ `TELEGRAM_CHAT_ID` in `ops.env` leer; Prüfung „Alarmkanal“, läuft immer mit). `OFFEN` wird einmal
gemeldet („NICHT EINGERICHTET“, ohne Telegram nur im Journal), steht bei jedem Lauf als eine Zeile
im Log und macht die Unit nicht rot. Eine rote `bakery-health.service` heißt damit immer: jetzt
ist etwas gestört. Bis 12.11. war sie wegen des fehlenden Off-site-Ziels bei jedem Lauf rot.
Sobald Telegram eingetragen ist, kommt beim nächsten Lauf „WIEDER OK … Alarmkanal (jetzt
eingerichtet)“ – das ist zugleich der Test des Kanals.

Testalarm: `sudo systemctl stop bakery-management`, bis zu 5 Minuten warten → Telegram „STÖRUNG",
`sudo systemctl start bakery-management` → „WIEDER OK". Gemeldet wird nur der Wechsel, nicht jede
Minute der Störung.

### 8.2 Was tun bei …

| Symptom                                               | Prüfen                                                                         | Abhilfe                                                                                 |
| ----------------------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| Alarm „API": Seiten laden, aber Daten fehlen / Fehler | `journalctl -u bakery-api -n 100`                                              | Absturzschleife nach Deploy → `deploy.sh --rollback`; DB gesperrt/kaputt → §5.4         |
| Alarm „Verwaltung": Seite lädt nicht                  | `journalctl -u bakery-management -n 100`                                       | `systemctl restart bakery-management`; nach Deploy → `--rollback`                       |
| Seite lädt auf keinem Gerät, Box läuft                | `systemctl status caddy`, vom Handy `https://intern.<domain>`                  | Zertifikat (`journalctl -u caddy`), DNS-Rebind-Ausnahme (§3.2), feste IP geändert?      |
| LAN-HTTP: `http://<IP der Box>` lädt nicht            | `sudo ss -ltnp \| grep ':80 '`, `sudo ufw status`                              | Caddyfile passend? `install.sh --check` nennt den Modus; Port 80 belegt oder gesperrt   |
| Alarm „GitHub-Token (hq)"                             | `journalctl -u bakery-hq-token -n 20`                                          | Exit-Codes §6; die App läuft weiter, nur hq-Abgleich und PRs warten                     |
| Browser warnt vor dem Zertifikat / Alarm „HTTPS"      | `journalctl -u caddy -g acme`                                                  | DNS-Token abgelaufen/geändert (Q2) → `/etc/caddy/bakery.env`, `systemctl restart caddy` |
| Box antwortet gar nicht (kein Ping, kein SSH)         | Strom, Kabel, LED                                                              | Stromstecker ziehen und wieder einstecken; Papier-Fallback; Entwickler anrufen          |
| Alarm „Backup"                                        | `journalctl -u bakery-backup -n 50`                                            | Exit 10–13 siehe `backup.sh`; Ziel/Netz prüfen; `systemctl start bakery-backup`         |
| Alarm „hq-Sync"                                       | `journalctl -u bakery-hq-sync -n 20`                                           | §6; die App läuft mit dem letzten Stand weiter, kein Notfall                            |
| Anonymisierung lief nicht / `unfinished` wächst       | `journalctl -u bakery-anonymize -n 50`                                         | ausstehende Migration → API neu starten; dann `systemctl start bakery-anonymize`        |
| Produkt „wartet auf Freigabe“ seit Stunden            | `/api/hq-sync/status` (§6.1)                                                   | `lastError`? PR offen, aber H2-Prüfung rot → PR auf GitHub ansehen                      |
| Backzettel/Vorbestellungen fehlen in hq               | `/api/hq-sync/status` → `snapshots`, `journalctl -u bakery-snapshot-preorders` | §6.1; offline wird alle 15 min nachgeschoben                                            |
| Alarm „Speicherplatz"                                 | `df -h /var/lib/bakery`, `du -sh /opt/bakery/releases/*`                       | `KEEP_RELEASES` senken, `journalctl --vacuum-time=14d`, alte `backup/snapshots` löschen |
| Produkte/Preise geändert, App zeigt alten Stand       | `cat /var/lib/bakery/state/hq-sync.ok`                                         | Änderung schon in hq `main` gemerged? Sonst „wartet auf Freigabe" (D6); Sync von Hand   |
| Health-Log „OFFEN“ / Meldung „NICHT EINGERICHTET“     | `journalctl -u bakery-health -n 20`                                            | kein Ausfall: Q4 bzw. Telegram in `ops.env` eintragen (§8.1); die Unit bleibt grün      |
| Kein Telegram trotz Störung                           | `journalctl -u bakery-health -n 20`                                            | Token/Chat-ID in `ops.env`; Telegram-Fehler werden beim nächsten Lauf erneut gesendet   |

## 9. Papierbetrieb (Papier-Fallback)

**Regel:** blockiert die App die Arbeit länger als **10 Minuten**, wird auf Papier umgestellt.
Das entscheidet, wer gerade im Laden bzw. in der Backstube steht (§2), ohne Rückfrage; danach
den Inhaber anrufen, der die Technik anruft.

Alle Vordrucke kommen aus der App: **Menü › Hilfe › Papierbetrieb** (`/admin/hilfe`, jede
Rolle, je Blatt eine A4-Seite). Einweisung und Go-live-Checkliste fürs Personal:
[onboarding.md](onboarding.md).

Liegt ausgedruckt im Laden und in der Backstube (P6):

- **Aushang „Papierbetrieb – wann und wie"** in Laden und Backstube, Name und Telefon von
  Inhaber und Technik von Hand eingetragen (nicht in der App, das Repo ist öffentlich).
- **Vorbestellungen:** Vorbestellschein (2 oder 4 pro Seite) an der Theke. Ausgefüllte Scheine
  in einem Fach sammeln. Nachtragen, sobald die App wieder läuft: neue Vorbestellung mit den
  Angaben vom Schein, in der Notiz „Papier, angenommen am …" (tatsächliches Annahmedatum), den
  neuen Code auf den Schein schreiben und „in App übertragen" ankreuzen. Schon übergeben/bezahlt
  → in der Abholliste mit abhaken. Scheine tragen Namen und Telefonnummern: vernichten, sobald
  übertragen und abgeholt; nie fotografieren, nie nach `hq`.
- **Backzettel:** der zuletzt freigegebene Backzettel ist als A4 ausgedruckt (Z7). Für den
  nächsten Tag: den Ausdruck vom gleichen Wochentag mit Hand korrigieren. Ist keiner da: das
  **Backzettel-Notfallblatt** (Posten aus den Stammdaten, Basis / Vorbestellt / Gesamt leer).
  Wenn die App wieder geht: den Tag in der App prüfen und freigeben.
- **Abholliste:** jeden Nachmittag die Abholliste des nächsten Tages ausdrucken (P2), damit sie
  bei einem Ausfall am Morgen vorliegt.

Vordrucke nachdrucken, wenn der Stapel unter zehn Scheine fällt. Nach einer Änderung an
Stammdaten (neue Posten) das Notfallblatt neu drucken.

## 10. Offene Punkte

- **Q1** Hardware (vorläufig `robot0`, §3.1), **Q2** feste IP + DNS-Weg (§3.7; bis dahin
  LAN-HTTP), **Q4** Backup-Ziel, **Q8** Tailscale – ohne sie bleibt O1/O2/O4 Vorbereitung.
  **Q3** ist entschieden (2026-11-08): GitHub-App statt PAT (§3.6).
- **B0 (erledigt, `pilot` 2026-11-05):** `bakery-api:bundle` schreibt
  `dist/apps/bakery-api/bundle/main.js`, `DB_PATH` ist in Produktion Pflicht, `HOST` geht an
  `listen()`, das Bundle loggt nur nach stdout. `deploy/bakery.env.example` ist mit
  `apps/bakery-api/src/config/env.ts` abgeglichen.
- **B3 (erledigt, `feat/B3-auth`):** `create-user`-CLI-Befehl steht in §3.9; `TRUST_PROXY`
  (Vorgabe `loopback`) in `deploy/bakery.env.example` dokumentiert.
- **B5b/Z9 (`feat/B5b-Z9-hq-writeback`):** `install.sh` legt jetzt auch Schreib-Klon und
  Snapshot-Worktree an (§3.5, §6.1) – auf der Box noch nicht ausprobiert. Vor dem ersten Push:
  H1 muss gemergt sein (die Pipeline committet sonst ohne Pfadangabe und scheitert an unseren
  Pushes nach `main`), und H2 für das Automerge der PR.
- Die Caddyfiles sind ohne Caddy-Binary geschrieben und nicht maschinell geprüft (die Tests
  vergleichen nur den gemeinsamen Block); auf der Box nach dem Ausfüllen von
  `/etc/caddy/bakery.env` prüfen:
  `sudo bash -c 'set -a; . /etc/caddy/bakery.env; caddy validate --config /etc/caddy/Caddyfile'`.
- Die systemd-Units sind ohne systemd geschrieben; auf der Box
  `systemd-analyze verify /etc/systemd/system/bakery-*` und
  `systemd-analyze security bakery-api` laufen lassen.
