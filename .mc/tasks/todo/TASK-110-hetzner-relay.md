---
id: TASK-110
title: Hetzner-Relay - öffentlicher Zugang zu /api/extern über eine VM in Deutschland und einen SSH-Reverse-Tunnel
slug: hetzner-relay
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
due_date: ''
created: 2026-12-20
updated: 2026-12-20
---

# Hetzner-Relay für den öffentlichen Zugang

## Kontext

Inhaber, 2026-12-20: **nur deutsche Anbieter** - kein Cloudflare (TASK-104, erster Plan) und kein
Tailscale Funnel (zweiter Plan, PR #277). Die Domains bleiben bei STRATO, es gibt keinen DNS-Umzug.
Die Daten (Kundenkarten, Gutscheine, Partner, Bestellungen) bleiben **auf der Box**.

## Aufbau

```
Browser -> https://api.baeckerei-heusser.de   (A/AAAA bei STRATO -> Hetzner-VM)
VM (Debian 13, Caddy + Let's Encrypt): nur /api/extern/* (Positivliste auf der rohen URI wie auf der Box),
   X-Forwarded-For = Adresse des Besuchers  ->  127.0.0.1:9000 (nur auf der VM)
SSH-Reverse-Tunnel, von der Box geöffnet (ausgehend; die VM hat keinen Weg zur Box):
   Box: ssh -N -R 127.0.0.1:9000:127.0.0.1:8082 tunnel@<vm>
Box: Caddy 127.0.0.1:8082 (Block `extern`) -> bakery-api, eigener Listener 127.0.0.1:5001
```

Eine gekaperte VM kann der Box nur HTTP-Anfragen an `:8082` schicken, also dasselbe wie jeder Besucher.
Notaus: `systemctl stop bakery-extern-tunnel` auf der Box.

Bausteine in diesem Task (PR #277):

- `deploy/relay/Caddyfile` (VM), `deploy/relay/cloud-init.yaml` (Debian 13: Updates mit Neustart 03:30,
  Caddy aus der offiziellen Paketquelle mit festem Schlüssel-Fingerabdruck, nftables, sshd-Härtung,
  Benutzer `tunnel` nur mit Remote-Forward auf `127.0.0.1:9000`)
- `deploy/systemd/bakery-extern-tunnel.service` (Box, von `install.sh` installiert, nicht gestartet)
  und `deploy/scripts/relay-tunnel.sh` (`schluessel`, `ziel`, `status`)
- Block `extern` in beiden Caddyfiles (`:8082` für jeden Vorsatz-Proxy, der `X-Forwarded-For` selbst setzt)
- Tests in `deploy/tests/run-tests.sh` (echter Caddy für die Box und den Relay, `sshd -T`, Eingabeprüfung)
- Runbook §7.1

## Warum nicht „die Daten auf die VM kopieren“

Dann lägen Kundenkarten und Partnerdaten auf einer Maschine im Internet: Sicherung, Löschung, Auskunft
und Einbruch müssten dort mitgedacht werden, und jede Änderung müsste zurückfließen. Der Relay ist
absichtlich dumm: nur weiterleiten, nichts speichern, jederzeit wegwerfbar.

## Spätere Optionen (nicht Teil dieses Tasks)

- **Statische Apps von der VM** statt GitHub Pages (Caddy liefert `/app/` und `/partner/` selbst): ein
  Anbieter weniger, dieselbe Herkunft wie die API (dann ginge ein HttpOnly-Cookie statt `sessionStorage`).
- **Bestellpuffer auf der VM**, an einen Schlüssel der Box verschlüsselt: Bestellungen überstehen einen
  Ausfall der Box (die VM nimmt sie an, die Box holt sie ab). Braucht eigenes Design (Replay, Größe, Löschung).
- **Headscale** statt des Koordinationsservers von Tailscale für die Fernwartung (§7), damit auch dort
  kein US-Dienst im Spiel ist.

## Schritte des Inhabers (Runbook §7.1, in dieser Reihenfolge)

1. Fingerabdruck des Caddy-Schlüssels in `cloud-init.yaml` gegen die Caddy-Dokumentation prüfen
2. Hetzner Cloud: Server (Debian 13, Nürnberg/Falkenstein, CX23 oder CAX11, IPv4 + IPv6, eigener SSH-Schlüssel,
   Cloud-Firewall 22/80/443), „Cloud config“ = `cloud-init.yaml`; AVV in der Hetzner-Konsole abschließen
3. STRATO: `A`- und `AAAA`-Eintrag für `api.baeckerei-heusser.de`
4. Box: deployen, `install.sh`, `relay-tunnel.sh schluessel`, Zeile in `/home/tunnel/.ssh/authorized_keys` auf der VM,
   Hostschlüssel prüfen, `relay-tunnel.sh ziel`
5. `bakery.env`: `EXTERN_API=an`, `EXTERN_BASIS_URL`, `EXTERN_CORS_ORIGINS`, `PARTNER_APP_URL`; Tunnel einschalten
6. Von außen prüfen (inkl. Client-IP mit zwei Geräten), Repository-Variable `EXTERN_API_URL`, Pages neu bauen
7. Datenschutzerklärung (PR #278) um Hetzner ergänzen und prüfen

## Fertig, wenn

- [ ] `https://api.baeckerei-heusser.de/api/extern/oeffentlich/sortiment` antwortet 200, alle Umgehungspfade 404
- [ ] ohne Tunnel antwortet der Relay 503 „Gerade nicht erreichbar.“, nach dem Start wieder 200
- [ ] zwei Geräte haben getrennte Rate-Limits (echte Client-IP kommt an)
- [ ] `relay-selbsttest` auf der VM ohne Abweichung, kein Zugriffsprotokoll auf der VM
- [ ] AVV mit Hetzner abgeschlossen, Datenschutzerklärung ergänzt
- [ ] Notaus (Tunnel stoppen) einmal geübt
