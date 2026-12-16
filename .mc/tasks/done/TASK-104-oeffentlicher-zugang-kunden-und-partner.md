---
id: TASK-104
title: Öffentlicher Zugang für Kunden und Partner - Seiten auf GitHub Pages, schmale API über einen Tunnel
slug: oeffentlicher-zugang-kunden-und-partner
status: done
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
updated: 2026-12-16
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

**Entscheidung des Inhabers (2026-12-16):** Cloudflare Tunnel, die öffentliche API unter
`api.baeckerei-heusser.de` (Domain ohne Umlaut, nicht die Pages-Domain mit DMARC `p=reject`). Nur diese
Domain zieht mit der DNS-Verwaltung von STRATO zu Cloudflare; die Haupt-Domain samt E-Mail bleibt bei
STRATO. CORS-Allowlist: die Pages-Herkunft in Punycode. Runbook §7.1 Schritt 0-3.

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

## Umsetzung

- **API:** `routes/extern.routes.ts` (`createExternModule`), Sitzungen in `extern_sessions` /
  `extern_refresh_tokens` (Migration 20271001), Tokens in `services/extern-auth.service.ts` mit eigenem
  Signaturgeheimnis; Schalter `EXTERN_API` (Standard aus = 404), CORS nur `EXTERN_CORS_ORIGINS`,
  Limits je IP/Konto, 32-kB-Körper, Fehler ohne Details, Zugriffsprotokoll ohne Query. Öffentlich:
  `/oeffentlich/sortiment` (Positivliste) und `/oeffentlich/oeffnungszeiten`. Doku: `docs/api/extern.md`.
- **Tests:** `tests/integration/extern.test.ts` (Schalter, Trennung in beide Richtungen, Rotation und
  Wiederverwendung, Sperren, Limits, Logs), `tests/migrations/externZugang.test.ts`,
  `libs/shared/extern-client` (Client, Tokens, PWA, Zustände).
- **Lib** `libs/shared/extern-client`: API-Client mit Token-Erneuerung, **zentrale Design-Tokens**
  (`tokens.ts`, `styles.ts`), PWA-Gerüst (Manifest, Service Worker, Offline), `ExternShell`,
  `useAsync`/`StateView`. Apps `apps/bakery-app` (`/app`) und `apps/bakery-partner` (`/partner`) als
  statische Exporte mit Platzhalterseite, die die API erreicht.
- **Pages:** `deploy-to-github-pages.yml` baut beide Apps und hängt sie unter `/app/` und `/partner/`
  ein (API-Adresse aus der Repository-Variable `EXTERN_API_URL`); CI baut sie mit.
- **Caddy:** Block `extern` (`http://:8081`, nur 127.0.0.1) in beiden Caddyfiles mit Positivliste auf der
  **rohen** URI (`path` sieht nur den bereinigten Pfad - `/health/../api/extern/x` & Co. kamen vorbei, Review) und Ziel
  `127.0.0.1:5001` (eigener extern-Listener, kennt nur `/api/extern`). Geprüft in `deploy/tests/run-tests.sh` mit echtem
  `caddy run` + `curl --path-as-is` (übersprungen, wenn `caddy` fehlt).
- **Sicherheits-Review (Opus) behoben:** Caddy-Umgehung, Host-Header, `notExtern` ohne Groß-/Kleinschreibung, Cf-/Funnel-
  Kopfzeilen auf der Haupt-Site getrennt (`handle @x { abort }`), `@eingang_ingest` auf rohem Target, Refresh-Token nur in
  `sessionStorage` (Zugriffs-Token im Speicher), gemeinsame Anmelde-Bremse + `extern_login_failed`, `purgeExpired` stündlich,
  Service-Worker räumt nur eigene Caches, 404 ohne Pfad, Refresh-Rennen per bedingtem UPDATE.
- **Datenschutz (offen, Inhaber):** Cloudflare als Auftragsverarbeiter - DPA abschließen, Datenschutzerklärung ergänzen
  (Textvorschlag Runbook §7.1).
- **Runbook §7.1:** Umzug der DNS-Verwaltung von STRATO zu Cloudflare, Cloudflare Tunnel, Funnel als
  Alternative, Notaus.
