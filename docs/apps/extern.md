# Kunden-App und Partnerportal - Gerüst (TASK-104)

Zwei statische Next.js-Apps auf GitHub Pages, gemeinsame Bausteine in einer Lib. Die Daten kommen
von der schmalen öffentlichen API ([api/extern.md](../api/extern.md)).

| Projekt                     | Pfad auf der Seite | Port (dev) | Inhalt                                                                                                       |
| --------------------------- | ------------------ | ---------- | ------------------------------------------------------------------------------------------------------------ |
| `apps/bakery-app`           | `/app/`            | 4224       | Kunden-App (TASK-105): Karte, Gutscheine, Vorbestellen ([domains/kundenkarte.md](../domains/kundenkarte.md)) |
| `apps/bakery-partner`       | `/partner/`        | 4225       | Partnerportal „Bäckerei Heusser Partner“ (TASK-106)                                                          |
| `libs/shared/extern-client` | -                  | -          | Client, Design-Tokens, PWA, Zustände (`@bakery/shared/extern-client`)                                        |

## Bauen und lokal ausprobieren

```bash
# API mit eingeschaltetem Zugang (Entwicklung): EXTERN_API=an EXTERN_CORS_ORIGINS=http://localhost:4225 npx nx serve bakery-api
npx nx serve bakery-partner            # http://localhost:4225, API: NEXT_PUBLIC_EXTERN_API_URL, sonst http://localhost:5000
# Export für die Seite (Unterpfad + API-Adresse zur Bauzeit):
EXTERN_BASE_PATH=/partner NEXT_PUBLIC_EXTERN_API_URL=https://api.example.test npx nx build bakery-partner
```

- `EXTERN_BASE_PATH` (`/app`, `/partner`): Unterpfad des Exports; `NEXT_PUBLIC_EXTERN_API_URL`: die API
  (im Workflow aus der Repository-Variable `EXTERN_API_URL`).
- `nx run <app>:pwa` schreibt Manifest, Service Worker, Offline-Seite und Symbol nach `public/`
  (git-ignoriert, `tools/extern/write-pwa.mjs`, Quelle `pwa.core.js`); `build` und `serve` rufen es auf.
- Der Pages-Workflow (`.github/workflows/deploy-to-github-pages.yml`) baut beide Apps und hängt sie
  unter `/app/` und `/partner/` in den Export der Landingpage ein; `robots.txt` und `<meta robots>`
  halten sie aus Suchmaschinen.

## Kunden-App (TASK-105)

Eine Seite mit Navigation über `#/karte`, `#/gutscheine`, `#/bestellen`, `#/bestellungen`, `#/mehr`
(statischer Export, offline-fest). Aussehen nach `docs/design/kunden-und-partner` (Schriften der
Webseite, Stempelkarte aus Tütenpapier, Himbeere nur für Rabatte) in `src/styles/kunde.ts`; die
Lib-Tokens nutzt sie nicht. Die Karte liegt im `localStorage` (`bakery-kunde-karte`); den Prüfcode
rechnet `kundenkarte.core.js` im Browser.

```bash
EXTERN_API=an EXTERN_CORS_ORIGINS=http://localhost:4224 npx nx serve bakery-api
NEXT_PUBLIC_EXTERN_API_URL=http://localhost:5000 npx nx serve bakery-app   # http://localhost:4224
```

## Die Lib

- `createExternClient({ baseUrl, kind })`: Bearer-Token, Erneuerung kurz vor Ablauf und nach 401
  (ein Flug), 409/401 → Sitzung beendet, Anmeldung. Tab duplizieren: jeder Tab hat eine Kennung (`bakery-extern-<art>-tab`, Herzschlag im `localStorage`-Verzeichnis `bakery-extern-tabs-<art>`, nur Kennungen); ein kopierter Tab erkennt sich als Duplikat, verwirft das geerbte Refresh-Token und zeigt die Anmeldung - das Original bleibt angemeldet. Das Zugriffs-Token liegt nur im Arbeitsspeicher, das Refresh-Token in `sessionStorage` (`bakery-extern-<art>`; nicht `localStorage`, weil `/app` und `/partner` eine Origin teilen - Tab zu = abgemeldet, Neuladen behält die Sitzung),
  deutsche Fehlertexte, `ApiError { status, code, message }`.
- **Design-Tokens** an einer Stelle: `src/tokens.ts` (Farben, Schrift, Abstände, Radien, Layout aus
  `brand-identity.md`) und `src/styles.ts` (Grundstile nur über `var(--…)`). Ein Redesign beginnt dort;
  die Apps haben keine eigenen Farben.
- `ExternShell` (Kopf, Navigation, Offline-Hinweis), `useAsync` + `StateView` (lädt / Fehler mit
  „Erneut versuchen“ / leer / Inhalt), `registerServiceWorker`, `useOnline`.
- Der Service Worker cached nur die Hülle der App (nie `/api/`, nie Nicht-GET) und zeigt offline die
  zuletzt gesehene Seite bzw. `offline.html`.
