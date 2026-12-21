# Kunden-App und Partnerportal - Gerüst (TASK-104)

Zwei statische Next.js-Apps auf GitHub Pages, gemeinsame Bausteine in einer Lib. Die Daten kommen
von der öffentlichen API auf der VM ([api/extern.md](../api/extern.md)), nie von der Box.

| Projekt                     | Pfad auf der Seite | Port (dev) | Inhalt                                                                                                       |
| --------------------------- | ------------------ | ---------- | ------------------------------------------------------------------------------------------------------------ |
| `apps/bakery-app`           | `/app/`            | 4224       | Kunden-App (TASK-105): Karte, Gutscheine, Vorbestellen ([domains/kundenkarte.md](../domains/kundenkarte.md)) |
| `apps/bakery-partner`       | `/partner/`        | 4225       | Partnerportal „Bäckerei Heusser Partner“, [domains/partnerportal.md](../domains/partnerportal.md)            |
| `libs/shared/extern-client` | -                  | -          | Client, Design-Tokens, PWA, Zustände (`@bakery/shared/extern-client`)                                        |

## Bauen und lokal ausprobieren

Die Apps sprechen die **VM-App** an (`apps/bakery-api/src/vm`, `nx run bakery-api:serve-vm`, Port
5010), nicht die Box-API. Lokal läuft dazu eine Box, die mit der VM abgleicht; das ganze Zusammenspiel
steht in [development.md](../development.md#box-vm-und-kunden-app-zusammen).

```bash
npx nx run bakery-api:serve-vm         # VM-App, Port 5010, Temp-Datenbank, CORS an (kein Caddy davor)
NEXT_PUBLIC_EXTERN_API_URL=http://127.0.0.1:5010 npx nx serve bakery-partner   # http://localhost:4225
# Export für die Seite (Unterpfad + API-Adresse zur Bauzeit):
EXTERN_BASE_PATH=/partner NEXT_PUBLIC_EXTERN_API_URL=https://api.xn--bckerei-heusser-0kb.de npx nx build bakery-partner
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
npx nx run bakery-api:serve-vm
KUNDENAPP_START=an npx nx serve bakery-app   # API: lokale VM 127.0.0.1:5010, wenn NEXT_PUBLIC_EXTERN_API_URL fehlt   # http://localhost:4224
```

Ohne `KUNDENAPP_START=an` zeigt jede Seite das Banner „Vorschau – die App ist noch nicht in Betrieb.“. Die App
ist bis zum Start der Kundschaft (Schritte des Inhabers in TASK-111) nicht freigegeben.
Bestellen, „bestätigt“ und die Theke gibt es erst, wenn eine Box mit der VM abgleicht; eine Ende-zu-Ende-
Suite dafür liegt in `apps-e2e/`.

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
