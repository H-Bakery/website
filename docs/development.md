# Development

How to install, run, test and build this monorepo. Domain rules live in [`docs/domains/`](./domains/),
API internals in [`docs/api/`](./api/), the pilot plan in [`roadmap.md`](./roadmap.md), box operation
in [`runbook.md`](./runbook.md).

## Workspace

This repo (`website/`) is one of two sibling checkouts:

```
bakery/
├── website/   this repo (public) – all application code, Nx monorepo
└── hq/        private content repo – products, recipes, Backzettel config, cash reports, finance
```

`git` runs inside one of the two, never from `bakery/`. All `npm` / `npx nx` commands run from
`website/`. The apps read `hq` at build or run time; see [hq paths](#hq-paths).

Prerequisites: Node ≥ 20.9 locally (the box runs Node 22 LTS). `.npmrc` sets
`legacy-peer-deps=true`, so install with plain `npm ci`. A husky `pre-commit` hook runs
`lint-staged` (prettier + `eslint --fix`).

## Run

| What                    | Command                          | Port |
| ----------------------- | -------------------------------- | ---- |
| Landing page            | `npm run dev:landing`            | 3000 |
| Shop                    | `npm run serve:shop`             | 4200 |
| Management (Verwaltung) | `npm run serve:management`       | 4201 |
| Fahrer-App (delivery)   | `npm run serve:delivery`         | 4300 |
| TypeScript API          | `npm run serve:api`              | 5000 |
| Partybrezel-Prototyp    | `npm run dev:partybrezel`        | 4221 |
| Digitale Bäckerei (3D)  | `npm run dev:digitale-baeckerei` | 4222 |

The Digitale Bäckerei needs its 3D model and product data, neither of which is in this repo: `dev:` /
`build:digitale-baeckerei` first run four Nx targets. `sync-model` downloads the model of every room
in `apps/bakery-digitale-baeckerei/model.lock.json` (today one: the shop, `twin.glb`; public, at its
pinned commit, sha256-checked), strips the price
cards baked into the model (`scripts/glb-bereinigen.js`), checks the result against the lock's second
checksum (`ausgeliefert`), writes it to the git-ignored `public/model/` and derives
`public/data/belegung.json` (per room: which product sits on which slot) from it.
`sync-rauminfos` reads the info points of those rooms from
`<hq>/config/digitale-baeckerei/raeume/<raum>.yaml` (`HQ_DIGITALE_BAECKEREI_DIR`, else next to
`HQ_PRODUCTS_DIR`) into `public/data/rauminfos.json`; no file means no info points, never an error.
`sync-products` reads `hq/products/*.md` (`HQ_PRODUCTS_DIR`, else `../hq/products`) through
`libs/shared/hq-products` and writes `public/data/products.snapshot.json` **without prices** and only
for the products the model shows; it aborts when there is no hq - there are no mock products.
`sync-produkte-3d` copies the per-product 3D models for the close-up ("In 3D ansehen") at the commit
pinned in `produkte-3d.lock.json` from the local-only data repo `../produkte-3d` (`PRODUKTE_3D_DIR`;
set it when you build in a worktree; the deploy points it at the export `hq/produkte-3d`) into the git-ignored `public/produkte-3d/`; without that repo it
writes an empty index and the app simply offers no close-up. Without hq (or offline), set
`DIGITALE_BAECKEREI_FIXTURE=1`: all targets then use the synthetic mini model, snapshot and product
model from `src/test/fixtures/` and download nothing - and only then the app has a second, invented
room ("Testbackstube") to test switching rooms. `npm run serve:digitale-baeckerei` serves the static export
on 4232, `npm run test:unit:digitale-baeckerei` runs its jest specs (no network, synthetic data).
Subpath build: `DIGITALE_BAECKEREI_BASE_PATH=/digitale-baeckerei`. See
[apps/digitale-baeckerei.md](./apps/digitale-baeckerei.md) and the app's `CLAUDE.md`.

`npm run test:e2e:digitale-baeckerei` runs its Playwright suite (`apps/bakery-digitale-baeckerei-e2e`,
Chromium with SwiftShader, projects `phone` 390×844 and `desktop` 1440×900) against the static export
under `/digitale-baeckerei` on port 4236. The suite's server (`serve-fixture.js`) builds with
`DIGITALE_BAECKEREI_FIXTURE=1` - the synthetic mini model and product snapshot from
`apps/bakery-digitale-baeckerei/src/test/fixtures/` (see the README there) - and refuses to start
unless the export holds exactly that model (as `sync-model` serves it: price cards stripped) and that
snapshot, byte for byte. With `E2E_BUILT=1` (or
in CI) it serves the export that is already built; `BASE_URL=http://localhost:<port>` moves the port.
One gap, local only: a server that already runs on that port is reused without the check (in CI
nothing is reused), so don't point the suite at a server you started on a real build. `nx build` of
this app is never cached (`"cache": false`): its output depends on the fixture flag, the base path,
the git-ignored `public/` and hq, none of which Nx can hash.

Ports come from each app's `project.json`. There is one API: since B12 the mock server
(`serve:api:simple`) is deleted, and management, shop and Fahrer-App all talk to the TypeScript
API. The shop needs `PUBLIC_CATALOGUE=1` on the API (anonymous `GET /api/products`); shop and
Fahrer-App call the API directly, so their origins must be in `CORS_ORIGIN` (4200 and 4300 are in
the default list).

**The whole system at once** (real API + management in full and pilot mode + Fahrer-App + shop,
synthetic or real hq data): the `setup-dev` skill in `.claude/skills/setup-dev/` (`up.sh` with
synthetic seed data from any ref, `real.sh` with the real hq and a persistent DB). Prefer it over
starting servers by hand.

### Real API

`npm run serve:api` bundles the API with esbuild (`apps/bakery-api/build.mjs` →
`dist/apps/bakery-api/bundle/main.js` + `cli.js`), opens SQLite at `DB_PATH` (default
`./data/bakery.db`, gitignored; absolute and required in production), runs the migrations and
listens. `npm run build:api` bundles only. There is no default account: in development
`BOOTSTRAP_ADMIN_USER` / `BOOTSTRAP_ADMIN_PASSWORD` create an Inhaber at start; otherwise use the
CLI (after `build:api`):

```bash
CREATE_USER_PASSWORD=… npm run api:create-user -- --username anna --display-name "Anna" --role verkauf
npm run api:import-partners -- --file apps/bakery-api/data/partner-store.json --dry-run
npm run api:import-deliveries -- --file apps/bakery-api/data/delivery-store.json --dry-run
```

The two imports move the old mock server's JSON stores into SQLite (idempotent); see
[`api/partners.md`](./api/partners.md) and [`api/deliveries.md`](./api/deliveries.md).

More in [`api/overview.md`](./api/overview.md).

### Box, VM und Kunden-App zusammen

Die Kunden-App spricht die öffentliche **VM-App** an, nicht die Box (Design:
[konzepte/oeffentlicher-server-vm.md](./konzepte/oeffentlicher-server-vm.md) §10). Lokal sind das drei
Prozesse, die sich über Ed25519-Schlüssel und `http://127.0.0.1` abgleichen:

```bash
# 1. VM (Port 5010): Temp-Ordner mit Datenbank, Medien und frisch erzeugten Schlüsseln, CORS an
VM_DEV_DIR=/tmp/bakery-vm-dev npx nx run bakery-api:serve-vm        # (BOX_STILL_MIN=1 für Versuche mit „Box still“)

# 2. Box-API mit Abgleich (Port 5000): die Schlüssel liegen in $VM_DEV_DIR
EXTERN_SYNC=an EXTERN_VM_URL=http://127.0.0.1:5010 EXTERN_VM_UNSICHER_LOKAL=1 \
EXTERN_BASIS_URL=http://127.0.0.1:5010 \
EXTERN_SYNC_KEY_FILE=/tmp/bakery-vm-dev/box-sync.key EXTERN_VM_PUBKEY_FILE=/tmp/bakery-vm-dev/vm-sync.pub \
BOOTSTRAP_ADMIN_USER=inhaber BOOTSTRAP_ADMIN_PASSWORD=… npm run serve:api

# 3. Kunden-App (Port 4224) gegen die VM
KUNDENAPP_START=an npx nx serve bakery-app
```

Die Entwicklung der Kunden-App zeigt ohne `NEXT_PUBLIC_EXTERN_API_URL` auf die lokale VM
`http://127.0.0.1:5010` (`next.config.js`, die Content-Security-Policy folgt derselben Adresse); ein
Produktions-Build braucht die Adresse ausdrücklich.

- `EXTERN_VM_UNSICHER_LOKAL=1` erlaubt `http://127.0.0.1` für den Abgleich; mit `NODE_ENV=production`
  verweigert die Box den Start. Der Takt ist eine Minute (`EXTERN_SYNC_INTERVALL_S`, 15 bis 3600);
  in der Verwaltung stößt „Jetzt abgleichen“ (`POST /api/extern-sync/jetzt`, Inhaber) einen Lauf an.
- Der Abgleich braucht die Öffnungszeiten und das Sortiment der Box, damit die VM Bestellungen
  annimmt; vorher antwortet sie `503 nicht_bereit`. Montag ist Ruhetag (`closed_weekdays` in
  `HQ_FINANCE_DIR/config/targets.json`); die VM lehnt geschlossene Tage mit 400 ab.

**Automatisch:** `npx nx e2e apps-e2e` (Playwright, nur Chromium) baut die Bundles (`bakery-api:bundle`,
enthält `main.js` und `vm.js`) und die PWA-Dateien, startet Box, VM und Kunden-App selbst
(`apps-e2e/src/support/stack.ts`: Temp-Datenbanken, Schlüssel zur Laufzeit erzeugt und nie
eingecheckt, freie Ports, synthetischer Katalog `tools/e2e/hq-products`) und räumt danach auf. Läuft in etwa
1,5 Minuten.

- **A:** Karte anlegen → für den nächsten offenen Tag bestellen → Abgleich → Eintrag im Eingang der Box →
  „Übernehmen“ (Vorbestellung mit `inboxId` speichern) → Abgleich → die App zeigt „Bestätigt“.
- **B:** Box gestoppt. Nach gut einer Minute Stille (`BOX_STILL_MIN=1`, der kleinste erlaubte Wert; das ist
  die einzige echte Wartezeit) antwortet die VM für heute `409 heute_nicht_online` mit dem deutschen Text,
  für morgen nimmt sie an; nach dem Neustart der Box kommt der Eintrag an. Ist „heute“ nicht
  bestellbar (zu spät am Tag, Feiertag), überspringt die Suite diesen Teil.
- Abgleiche löst die Suite selbst aus (`/api/extern-sync/jetzt`), gewartet wird mit Fristen. In CI läuft
  der Job `test-e2e-extern`. `next dev` ändert dabei `apps/bakery-app/next-env.d.ts`; die Suite stellt es
  wieder her.

### hq paths

| Env var                | Default                                 | Used by                                |
| ---------------------- | --------------------------------------- | -------------------------------------- |
| `HQ_DIR`               | `<website>/../hq`                       | real API (base for the rest)           |
| `HQ_PRODUCTS_DIR`      | `<website>/../hq/products`              | landing, management, API               |
| `HQ_REPORTS_DIR`       | `<website>/../hq/data/reports`          | reports, analytics, Tagesziel          |
| `HQ_FINANCE_DIR`       | `<website>/../hq/data/finance`          | finance, Tagesziel config              |
| `HQ_BACKZETTEL_CONFIG` | `${HQ_DIR}/config/backzettel.yaml`      | Backzettel                             |
| `HQ_RECIPES_DIR`       | `${HQ_DIR}/data/recipes`                | recipes (`/api/recipes`)               |
| `HQ_WRITE_DIR`         | – (dev: write straight to the read dir) | real API write-back (box: `app/edits`) |

A missing `hq` is not an error: reports/finance answer `status: 'no-data'`, the landing page falls
back to bundled JSON in `src/mocks/products/` and logs `HQ products directory not found`. If a
product edit "doesn't show up", look for that log before suspecting a cache.

## Nx

Project names often differ from directory names - check with `npx nx show projects`. The shared
libs are `ui`, `contexts`, `test-utils`, `data-mocks` (unprefixed) next to `shared-types`,
`shared-utils`, `shared-data-access`. Import across projects only via the `@bakery/*` aliases in
`tsconfig.base.json`.

## Test

```bash
npx nx test <project>                 # one project, e.g. npx nx test bakery-management
npx nx test <project> -- -t "name"    # one test case
npm run test:unit                     # all projects
NX_DAEMON=false npx nx run-many --target=test --all   # what the known-issues numbers come from
npx jest -c apps/bakery-api/jest.config.js apps/bakery-api/tests/unit/<file>.test.js   # API core
npm run test:e2e:management           # Playwright (…:shop, …:landing, …:delivery, …:digitale-baeckerei)
npm run lint:all  |  npm run format:check  |  npm run type-check
```

- `apps/bakery-api/jest.config.js` has three projects: `js` (`tests/**/*.test.js`), `ts`
  (`src/**/*.spec.ts`, `tests/**/*.test.ts`, ts-jest, transpile-only) and `contract-later` (the
  contract suites in `tests/contract/` once more with the clock shifted to 2028). The contract
  suites compare the API with answers recorded from the deleted mock server
  (`tests/contract/recorded/`). See `apps/bakery-api/tests/README.md`.
- jest passes specs that have type errors - run `npm run type-check` before merging.
- E2E suites and the synthetic product catalogue: [`testing/e2e.md`](./testing/e2e.md).
- Tests use **synthetic fixtures only** - the repo is public.
- Failing suites that are known: [`known-issues.md`](./known-issues.md).

## Build

```bash
npx nx build <project>
NX_ISOLATE_PLUGINS=false NODE_ENV=production npx nx build bakery-management   # Next apps, see below
npm run affected:build | affected:test | affected:lint
npm run clean            # nx reset + rm dist tmp coverage .nx
```

**Next apps need `NX_ISOLATE_PLUGINS=false` and `NODE_ENV=production`** (ci.yml sets both). With
plugins in-process, `@nx/vite/plugin` calls Vite's `resolveConfig()` on a cold graph cache, which
sets `NODE_ENV=development` inside the Nx process; `next build` inherits it and dies in prerender
with `Cannot read properties of null (reading 'useState')`. With isolated plugins, `withNx()`'s
nested project graph crashes the IPC layer (`Could not create project graph`). A warm
`.nx/workspace-data` hides both - after `npm run clean` you need the variables. TypeScript errors
printed inside `##[group]` blocks of _succeeded_ tasks (vite's dts plugin) are not the cause.

`NEXT_PUBLIC_*` variables are baked in at `next build`, not read at `next start`.

### Landing page (static export → GitHub Pages)

```bash
rm -rf apps/bakery-landing/.next      # a stale dev cache breaks the export
NODE_ENV=production npx nx build-static-standalone bakery-landing   # → apps/bakery-landing/out/
```

`build-static-standalone` runs `generate-sitemap.js`, then `next build` with
`NX_STANDALONE_BUILD=1`, bypassing the Nx graph; the Pages workflow does the same, and the
`build` target of `bakery-landing` is the same export. `npm run build:landing:standalone` is the
plain `next build` without the sitemap. `<Html> should not be imported outside of pages/_document`
or `Cannot find module for page` = stale `.next`.

### API type-check

`npx nx run bakery-api:typecheck` (`tsc --noEmit` over `tsconfig.bundle.json` and
`tsconfig.spec.json`; `nx build bakery-api` depends on it). `tsconfig.app.json` is not what the
build checks - `tsc -p` on it reports a spurious error.

## CI

`.github/workflows/ci.yml` filters by changed paths, then runs `format:check`, `lint:affected`,
`type-check` and tests (`test-unit` in three shards, four `test-e2e-*` jobs, aggregate
`ci-status`). E2E runs against the built apps plus an API on a synthetic catalogue
(`tools/e2e/`), so no private `hq` is needed. The 3D app is built with `DIGITALE_BAECKEREI_FIXTURE=1`
in both the `build` matrix and `test-e2e-digitale-baeckerei` (there for the sub-path
`/digitale-baeckerei`) - synthetic mini model and snapshot, no download of the real model, no hq.
Before the `build` job uploads this app's export as an artifact, it compares model and snapshot in
`out/` with the fixture files, byte for byte (`exportFehler` in the fixtures' `fixture-info.js`, the
same check as the e2e server; the model is compared with the stripped fixture).

- **Coverage thresholds and `--shard` don't mix**: a shard runs a third of the tests but measures
  all sources. The configs with thresholds drop them when `JEST_SHARDED=true` (set by the shard
  step); Codecov merges the uploads, and a full `npm run test:coverage` is what is judged.
- `deploy-to-github-pages.yml` publishes the landing export on every push to `main`, with the Digitale Bäckerei under
  `/digitale-baeckerei/`. That job reads `hq/products` through a read-only deploy key (environment
  `pages-deploy`, secret `HQ_DEPLOY_KEY`) and fails early without it; steps, guards and the owner
  instructions are in [apps/digitale-baeckerei.md](./apps/digitale-baeckerei.md#deploy).
  `deploy-old.yml` (Vercel + Cloud Run) is manual-only and has no configured secrets - unused.
- `invoice-conformance.yml` („Rechnungen (ZUGFeRD-Konformität)“) runs when the invoice code, its
  fonts, fixtures or the lockfile change (and on demand): the invoice unit tests with the XSD check
  mandatory (`REQUIRE_XMLLINT=1`), then the Mustang validator (veraPDF for PDF/A-3b + the EN 16931
  Schematron) on the synthetic sample invoices. That is the only place where PDF/A and Schematron
  are verified - neither the Mac nor the box has Java. See [api/invoices.md](./api/invoices.md#verification).

## Task tracking

Dev tasks: markdown with YAML frontmatter in `.mc/tasks/{todo,done}/` (MissionControl). The `mc`
CLI is **not installed** - edit the files directly. The pilot plan and its task list live only in
[`roadmap.md`](./roadmap.md).
