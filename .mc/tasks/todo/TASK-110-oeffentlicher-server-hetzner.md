---
id: TASK-110
title: Öffentlicher Server bei Hetzner - Grundeinrichtung (VM, Caddy-Platzhalter)
slug: oeffentlicher-server-hetzner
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

# Öffentlicher Server bei Hetzner: Grundeinrichtung

## Kontext

Inhaber, 2026-12-20: **nur deutsche Anbieter** (kein Cloudflare, kein Tailscale Funnel), Domains bleiben
bei STRATO, und **kein eingehender Weg zur Box** - auch kein SSH-Reverse-Tunnel. Der erste Entwurf dieses
Tasks (Relay mit Tunnel von der Box zur VM) ist damit verworfen.

Neues Ziel: eine kleine Hetzner-VM betreibt später eine **eigene kleine öffentliche App mit eigenen Daten**
(Kunden-App, Partnerportal). Die Box ruft die VM nur **ausgehend per HTTPS** auf (Bestellungen abholen,
Änderungen hochschicken); die VM erreicht die Box nie. Das Design dazu folgt in einem eigenen PR.

## Umfang dieses Tasks (PR #277)

Nur die **Grundeinrichtung der VM**, ohne Verbindung zur Box:

- `deploy/relay/cloud-init.yaml` (Debian 13, Hetzner Cloud): Updates mit Neustart 03:30, Caddy aus der
  offiziellen Paketquelle mit festem Schlüssel-Fingerabdruck, nftables (22/80/443 tcp, 443 udp, IPv4+IPv6),
  sshd ohne jede Weiterleitung, `relay-selbsttest`
- `deploy/relay/Caddyfile` (eingebettet, Byte-gleich): `/api/extern/*` antwortet `503 Gerade nicht erreichbar.`
  (`Retry-After: 300`, CORS für die Pages-Herkunft), alles andere `404`, Fremd-Hosts und nackte IP `404`,
  Zeitlimits, Körper höchstens 64 KB, kein Zugriffsprotokoll; Stelle für die spätere App markiert
- Tests in `deploy/tests/run-tests.sh` (echter Caddy, `sshd -T`, cloud-init)
- Runbook §7.1

Die Pi-Seite (Caddy, `install.sh`, `bakery.env`, Tunnel-Unit) gehört **nicht** mehr zu diesem PR.

## Schritte des Inhabers (Runbook §7.1)

1. Hetzner-Konto mit **2FA**, SSH-Schlüssel hochladen
2. Server CX23 (Ausweichen CAX11), Nürnberg/Falkenstein, Debian 13, IPv4+IPv6, „Cloud config“ = `cloud-init.yaml`
3. **Hostschlüssel in der Hetzner-Web-Konsole prüfen**, bevor das erste `ssh` ausgeführt wird
4. STRATO: `A`/`AAAA` für `api.xn--bckerei-heusser-0kb.de`; danach `systemctl restart caddy` (ACME-Backoff)
5. `relay-selbsttest`, von außen 503/404 prüfen
6. AVV in der Hetzner-Konsole abschließen; optional Port 22 in der Hetzner-Cloud-Firewall einschränken

## Nächster Schritt: TASK-111

Kleine öffentliche App auf der VM (`reverse_proxy 127.0.0.1:5010` an der markierten Stelle) mit eigener
Datenbank, dazu der von der Box ausgelöste Abgleich (nur ausgehendes HTTPS). Design:
[docs/konzepte/oeffentlicher-server-vm.md](../../../docs/konzepte/oeffentlicher-server-vm.md), Bauschritte:
[TASK-111](./TASK-111-oeffentliche-app-auf-der-vm.md).

## Fertig, wenn

- [ ] VM läuft, `relay-selbsttest` ohne Abweichung, kein Zugriffsprotokoll
- [ ] `https://api.xn--bckerei-heusser-0kb.de/api/extern/x` antwortet 503 mit `Retry-After: 300`, alles andere 404
- [ ] Hostschlüssel vor dem ersten Login in der Web-Konsole verglichen
- [ ] AVV mit Hetzner abgeschlossen, Datenschutzerklärung (PR #278) angepasst
