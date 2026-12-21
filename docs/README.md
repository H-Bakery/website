# Docs

## Current

| Doc                                                                                                       | What                                                                                                                   |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [roadmap.md](./roadmap.md)                                                                                | Pilot plan, decisions D1…, task list, open questions - the one plan                                                    |
| [offene-fragen.md](./offene-fragen.md)                                                                    | Offene Fragen an den Inhaber - alle Entscheidungen mit gewählter Vorgabe an einer Stelle                               |
| [abnahmen.md](./abnahmen.md)                                                                              | Druckbare Checklisten für die offenen Abnahmen im Realbetrieb                                                          |
| [architecture.md](./architecture.md)                                                                      | Apps, backend, hq, how the pieces talk                                                                                 |
| [development.md](./development.md)                                                                        | Install, run, test, build, CI, task tracking                                                                           |
| [known-issues.md](./known-issues.md)                                                                      | Known failures and traps that are not regressions                                                                      |
| [runbook.md](./runbook.md)                                                                                | Operating the Bäckerei-Box (deploy, backup, failures)                                                                  |
| [onboarding.md](./onboarding.md)                                                                          | Staff onboarding and go-live checklist                                                                                 |
| [testing/e2e.md](./testing/e2e.md)                                                                        | Playwright suites and the synthetic catalogue                                                                          |
| [brand-identity.md](./brand-identity.md)                                                                  | Brand and website guide                                                                                                |
| [fernzugriff-fahrer.md](./fernzugriff-fahrer.md)                                                          | Remote access for the Fahrer-App (Q8) - draft for the owner, not built                                                 |
| [apps/extern.md](./apps/extern.md) · [api/extern.md](./api/extern.md)                                     | Öffentlicher Zugang für Kunden-App und Partnerportal: Gerüst, API, Pages-Build, Tunnel (TASK-104)                      |
| [domains/partnerportal.md](./domains/partnerportal.md) · [api/partner-portal.md](./api/partner-portal.md) | Partnerportal „Bäckerei Heusser Partner“: Geschäftskunden, Einladung, Bestellungen, Rechnungen, Backschrank (TASK-106) |
| [konzepte/oeffentlicher-server-vm.md](./konzepte/oeffentlicher-server-vm.md)                              | Öffentliche App auf der Hetzner-VM, Abgleich nur von der Box aus (TASK-111) - Entwurf, nicht gebaut                    |
| [finanzen-buchungen.md](./finanzen-buchungen.md)                                                          | Bank bookings: list + detail built; plan for categorising in the app, CSV upload, linking invoices and receipts        |
| [konzepte/navigation-verwaltung.md](./konzepte/navigation-verwaltung.md)                                  | Umgesetztes Konzept zur Navigation der Verwaltung                                                                      |
| [research/assistent-verwaltung.md](./research/assistent-verwaltung.md)                                    | Recherche + Plan: Assistent-Chat in der Verwaltung über die lokale KI (TASK-096), nicht gebaut                         |

Die PR-Schritte und Prüfergebnisse stehen in der [Abnahme von TASK-050](../.mc/tasks/done/TASK-050-navigation-verwaltung-aufraeumen.md).

**Domains** (German, rules as seen from outside the code):
[Abgleich Produktion ↔ Kasse](./domains/abgleich.md) ·
[Kassenpflege](./domains/kassenpflege.md) ·
[Anmeldung](./domains/anmeldung.md) ·
[Backzettel](./domains/backzettel.md) ·
[Dienstplan & Urlaub](./domains/dienstplan.md) ·
[Finanzen & Tagesziel](./domains/finanzen.md) ·
[Personalsteuerung (Konzept)](./domains/personalsteuerung.md) ·
[Kassenberichte](./domains/kassenberichte.md) ·
[Kennzahlen & Handlungsempfehlungen](./domains/kennzahlen.md) ·
[Kundenkarte & Kunden-App](./domains/kundenkarte.md) ·
[Liefertouren](./domains/liefertouren.md) ·
[Produkte](./domains/produkte.md) ·
[Rechnungen (ZUGFeRD)](./domains/rechnungen.md) ·
[Rest am Abend](./domains/rest-am-abend.md) ·
[Rezepte](./domains/rezepte.md) ·
[Backschrank](./domains/verkaufspartner.md) ·
[Verwaltung (Navigation, Pilotbetrieb, PWA, Hilfe)](./domains/verwaltung.md) ·
[Vorbestellungen](./domains/vorbestellungen.md)

**Real API internals** (English): [overview](./api/overview.md) · [auth](./api/auth.md) ·
[hq-data](./api/hq-data.md) · [Kennzahlen](./api/kennzahlen.md) · [hq-products](./api/hq-products.md) ·
[partners](./api/partners.md) · [preorders](./api/preorders.md) · [WhatsApp-Eingang](./api/eingang.md) · [Assistent](./api/assistent.md) · [Beiträge](./api/beitraege.md) · [Beiträge: Instagram/Facebook](./api/beitraege-kanaele.md) ·
[deliveries](./api/deliveries.md) · [backzettel](./api/backzettel.md) · [rest](./api/rest.md) · [Spracheingabe](./api/sprache.md) ·
[abgleich](./api/abgleich.md) ·
[dienstplan](./api/dienstplan.md) · [recipes](./api/recipes.md) · [invoices](./api/invoices.md) · [Belege](./api/receipts.md)

**Apps:** [landing](./apps/landing.md) · [shop](./apps/shop.md) · [delivery](./apps/delivery.md) ·
[partybrezel](./apps/partybrezel.md) (Klick-Prototyp, nicht im Pilot) ·
[digitale-baeckerei](./apps/digitale-baeckerei.md) (3D-Laden, nicht im Pilot;
Plan und Phasen, App `apps/bakery-digitale-baeckerei`)

## Historical (pre-pilot, not maintained)

Kept for reference; they describe plans or code from before the pilot and may not match the
repo: `prd.md`, `ai-prd.md`, `deployment.md`, `pi-cicd-guide.md` (all superseded by the roadmap),
`ci-cd.md`, `monitoring.md`, `refactor.md`, `migration-guide.md`, `admin-migration-complete.md`,
`testing.md`, `testing-guide.md`, `github-pages-deployment.md`, `curl-api.md`,
`daily-production-data.md`, `production-websocket-integration.md`, `cash-management-*.md`,
`README-cash-management.md`, `api/cash-management.md`, `api/intern-orders.md`,
`testing/dashboard-integration.md`, `testing/lazy-loading-verification.md`, `leitfaden.md`,
`terminology.md`.
