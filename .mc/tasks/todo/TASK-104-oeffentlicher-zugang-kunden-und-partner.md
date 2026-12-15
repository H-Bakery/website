---
id: TASK-104
title: Öffentlicher Zugang für Kunden und Partner - Seiten auf GitHub Pages, schmale API über einen Tunnel
slug: oeffentlicher-zugang-kunden-und-partner
status: todo
priority: 2
owner: ''
projects: []
customers: []
tags:
  - api
  - sicherheit
  - kunden-app
  - partner
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-15
updated: 2026-12-15
---

# Öffentlicher Zugang für Kunden und Partner

## Kontext

Inhaber, 2026-12-15: Es soll eine **Kunden-App** (TASK-105) und ein Portal **„Bäckerei Heusser
Partner“** (TASK-106) geben. Beide sind eigene Apps, aus dem Internet erreichbar. Frage des Inhabers:
„Könnten wir GitHub Pages dafür nutzen?“

Antwort: **Ja, für die Oberfläche.** Beide Apps werden statisch gebaut (wie die Landing) und auf
GitHub Pages ausgeliefert. GitHub Pages kann aber **nichts speichern und nichts schützen**: Stempel,
Gutscheine, Bestellungen und Rechnungen brauchen einen Server mit Anmeldung, und das Repo ist
öffentlich. Die Daten kommen deshalb von der Bäckerei-Box, über einen **schmalen öffentlichen
Endpunkt** (Weg B aus `docs/fernzugriff-fahrer.md`). Die Verwaltung bleibt intern.

## Aufbau

```
Kunde / Partner (Browser, PWA)
  │  https://baeckerei-heusser.de/app/      ← GitHub Pages (statisch, öffentlich)
  │  https://baeckerei-heusser.de/partner/  ← GitHub Pages
  ▼
https://api.<domain>/api/extern/*           ← Tunnel (kein offener Router-Port)
  ▼
Caddy auf der Box: NUR /api/extern/* → bakery-api :5000, alles andere 404
```

- **Eigener Router `/api/extern/`** in `bakery-api` (`/api/extern/kunde/*`, `/api/extern/partner/*`,
  `/api/extern/oeffentlich/*` für Sortiment und Öffnungszeiten ohne Anmeldung). Er teilt **keine**
  Sitzung, kein Cookie und keine Rolle mit der Verwaltung. Ein Verwaltungs-Token gilt dort nicht, ein
  externes Token gilt nirgends sonst (Test).
- **Eigene Konten:** `extern_kunden` (TASK-105) und `extern_partner_zugaenge` (TASK-106), nicht in
  `Users`. Eigene Tokens (kurzlebiges Access-Token + rotierendes Refresh-Token, wie bei den Fahrern).
- **Schutz:** Rate-Limit je IP und je Konto, Größenlimits, CORS nur für die eigenen Pages-Origins,
  keine Fehlertexte mit internen Details, Audit für jede schreibende Aktion. Keine Kundendaten in Logs.
- **Ein Schalter** `EXTERN_API=an|aus` (Default aus). Aus = der Router antwortet 404.
- **Caddy-Vorlage:** zweiter Site-Block für den Tunnel-Hostnamen, der nur `/api/extern/*` durchlässt.
  Test mit `caddy adapt` wie bei TASK-093.

## Tunnel - Entscheidung des Inhabers (vor dem Livegang, nicht vor dem Bauen)

|               | Cloudflare Tunnel                               | Tailscale Funnel                               |
| ------------- | ----------------------------------------------- | ---------------------------------------------- |
| Adresse       | eigene Domain, z. B. `api.baeckerei-heusser.de` | `<box>.<tailnet>.ts.net` (keine eigene Domain) |
| Voraussetzung | Cloudflare-Konto, DNS der Domain bei Cloudflare | Tailscale ist schon auf der Box                |
| Schutz davor  | DDoS-Schutz, WAF-Regeln möglich                 | keiner extra                                   |
| Aufwand       | `cloudflared` als Dienst                        | ein Befehl, Funnel in der ACL erlauben         |

Empfehlung: **Cloudflare Tunnel** (eigene Domain, Schutz davor). Funnel nur zum Ausprobieren.

## Umfang

1. Router `/api/extern/*` mit Schalter, CORS, Rate-Limit, Fehlerformat, Tests (inkl. „Verwaltungs-Token
   gilt hier nicht“ und umgekehrt).
2. `GET /api/extern/oeffentlich/sortiment` (Produkte, Preise aus hq, nur öffentliche Felder) und
   `…/oeffnungszeiten` (aus `app_settings`).
3. Gemeinsame Bausteine für die beiden Apps: API-Client mit Token-Erneuerung, Branding
   (`docs/brand-identity.md`), PWA-Grundgerüst (Manifest, Service Worker, offline-Hinweis) als Nx-Lib.
4. GitHub-Pages-Build: Landing + `/app` + `/partner` in einem Pages-Deployment
   (`.github/workflows/deploy-to-github-pages.yml`). Die API-Adresse kommt aus einer Build-Variable.
5. Caddy-Vorlage + Runbook-Abschnitt (Tunnel einrichten, Schalter, Notaus).

## Nicht in dieser Aufgabe

Kunden- und Partnerfunktionen selbst (TASK-105, TASK-106). Das Einrichten des Tunnels auf der Box
(Inhaber, nach Entscheidung).

## Fertig, wenn

- Router + Tests grün, Schalter aus = 404, Caddy-Vorlage geprüft.
- Pages-Build liefert Landing, `/app` und `/partner` (Platzhalterseiten reichen), lokal gegen die API.
- Runbook beschreibt beide Tunnel-Wege und das Abschalten.

## Entscheidung des Inhabers (2026-12-15)

- **Cloudflare Tunnel.** Die Domain liegt bei Strato. Für einen Tunnel mit eigener Domain muss die
  DNS-Verwaltung zu Cloudflare (Nameserver bei Strato auf Cloudflare umstellen, vorher alle
  bestehenden Einträge übernehmen - Webseite auf GitHub Pages, Mail!). Das Runbook beschreibt die
  Schritte; der Inhaber führt sie aus.
