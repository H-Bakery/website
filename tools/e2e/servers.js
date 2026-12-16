/**
 * Die `webServer`-Einträge der Playwright-Suiten (Shop, Management, Landing,
 * Fahrer-App, Digitale Bäckerei) - an einer Stelle, damit CI und lokaler Lauf dieselben Server
 * bekommen.
 *
 * Welche API: immer die **echte API** (`realApiServer()`, das esbuild-Bundle
 * über `tools/e2e/real-api.js`) mit frischer SQLite-Datenbank im
 * Temp-Verzeichnis und dem E2E-Inhaber aus `BOOTSTRAP_ADMIN_*` (`E2E_ADMIN`).
 * Den Mock-Server `simple-server.js` gibt es seit B12 nicht mehr.
 *
 * - **Management** (seit F4): App und API lesen dasselbe synthetische `hq`
 *   (`prepareE2eHq()`: Produkte plus erfundene Kassenberichte und Finanzen).
 *   Die App reicht `/api/*` über `src/proxy.ts` an `API_URL` weiter.
 * - **Shop** (seit B12, `shopApiServer()`): dieselbe API mit
 *   `PUBLIC_CATALOGUE=1` - `GET /api/products` ohne Sitzung - und der
 *   Shop-Origin in `CORS_ORIGIN`, weil der Browser die API direkt fragt.
 *   Einen öffentlichen Bestellweg hat die echte API nicht (Owner-Entscheidung
 *   offen); die Kasse prüft ihren Erfolgsweg gegen einen im Browser
 *   nachgestellten Bestell-Endpunkt (`apps/bakery-shop-e2e/src/support/shop.ts`).
 * - **Fahrer-App** (`apps/bakery-delivery-e2e`, nicht in CI): wie der Shop mit
 *   dem Origin der App in `CORS_ORIGIN` (`deliveryApiServer()`).
 * - **Digitale Bäckerei** (`apps/bakery-digitale-baeckerei-e2e`): keine API,
 *   nur der statische Export mit dem synthetischen Mini-Modell
 *   (`digitaleBaeckereiApp()`).
 *
 * Zwei Betriebsarten:
 *
 * - **Entwicklung** (Standard): `nx serve <app>` und laufende Server werden
 *   wiederverwendet (`reuseExistingServer`). Startet Playwright die Server
 *   selbst, lesen App und API aus derselben Quelle: Verwaltung aus dem
 *   Fixture-Katalog mit Backzettel-Konfiguration, Shop und Fahrer-App aus
 *   `productsDir()`. Das API-Bundle wird vor dem Start neu gebaut.
 * - **Gebaut** (`CI=true` oder `E2E_BUILT=1`): die Suite startet ihre Server
 *   selbst - `next start` auf dem Build in `dist/apps/<app>` (bzw. der
 *   statische Export der Landing), die API auf dem synthetischen
 *   Produktverzeichnis `tools/e2e/hq-products`. Das ist der Lauf, den
 *   `.github/workflows/ci.yml` fährt; er braucht weder das private `hq` noch
 *   eine vorhandene Datenbank.
 *
 * Die Ports kommen aus `BASE_URL` / `API_URL`, damit mehrere Läufe nebeneinander
 * Platz haben.
 */

const fs = require('fs')
const os = require('os')
const path = require('path')

const ROOT = path.resolve(__dirname, '..', '..')

/** Synthetische Produkt-Markdowns - siehe tools/e2e/README.md. */
const FIXTURE_PRODUCTS_DIR = path.join(ROOT, 'tools', 'e2e', 'hq-products')

/** Läuft die Suite gegen die gebaute App statt gegen `nx serve`? */
function usesBuiltApp() {
  return process.env.E2E_BUILT === '1' || Boolean(process.env.CI)
}

/**
 * Das Produktverzeichnis, das App *und* API bekommen, wenn Playwright sie
 * startet. Beide müssen dieselben Dateien lesen - der Dashboard-Zähler, die
 * Produktliste und die Shop-Kasse vergleichen die Oberfläche mit
 * `GET /api/products`. Ein Server, der nur das Fixture sieht, während der
 * andere `hq` liest, lässt die Suite mit „56 statt 103“ umfallen.
 *
 * - Gebaut: immer das Fixture - so ist die App gebaut worden (ci.yml, README).
 * - Entwicklung: `HQ_PRODUCTS_DIR` aus der Umgebung, sonst das `hq` neben dem
 *   Repo (der Standard der App-Loader), sonst das Fixture.
 */
function productsDir() {
  if (usesBuiltApp()) return FIXTURE_PRODUCTS_DIR
  if (process.env.HQ_PRODUCTS_DIR) return process.env.HQ_PRODUCTS_DIR
  const hq = path.join(ROOT, '..', 'hq', 'products')
  return fs.existsSync(hq) ? hq : FIXTURE_PRODUCTS_DIR
}

/**
 * Anmeldedaten des Inhabers, den die echte API in der E2E-Instanz beim Start
 * anlegt (`BOOTSTRAP_ADMIN_*`, nur außerhalb von Produktion). Synthetisch.
 */
/** Token des WhatsApp-Eingangs (TASK-093) - nur für die E2E-API, erfunden. */
const E2E_EINGANG_TOKEN =
  process.env.E2E_EINGANG_TOKEN || 'e2e-eingang-token-nur-fuer-tests-0123456789'
// TASK-101: Token des Marketing-Agenten (nur diese Testinstanz)
const E2E_AGENT_TOKEN =
  process.env.E2E_AGENT_TOKEN || 'e2e-agent-token-nur-fuer-tests-0123456789ab'

const E2E_ADMIN = {
  username: process.env.E2E_ADMIN_USER || 'e2e.inhaber',
  password: process.env.E2E_ADMIN_PASSWORD || 'e2e-Passwort-nur-fuer-Tests',
}

/**
 * Synthetisches `hq` für die Verwaltungs-Suite gegen die echte API (F4):
 * eine Kopie des Produktkatalogs plus Kassenberichte, Finanzen und Tagesziel
 * aus `apps/bakery-api/tests/fixtures/hq-data.synthetic.js` - erfunden.
 * Verwaltung (Server-Komponenten: Dashboard-Kasse, Berichtsarchiv,
 * Partner-Katalog) und API bekommen **dieselben** Verzeichnisse. Die Kopie
 * der Produkte schützt das Fixture im Repo, falls ein Test speichert. Mit
 * `backzettelFixture` gehören der synthetische Katalog und die Sorten zusammen.
 *
 * Liegt je API-Port fest im Temp-Verzeichnis. Geschrieben wird nur im
 * Hauptprozess von Playwright: jeder Test-Worker lädt die Konfiguration noch
 * einmal (`TEST_WORKER_INDEX` gesetzt) und bekäme sonst beim gleichzeitigen
 * Löschen und Kopieren `ENOTEMPTY` - Worker brauchen nur die Pfade.
 */
function prepareE2eHq(apiURL, { backzettelFixture = false } = {}) {
  const root = path.join(os.tmpdir(), `bakery-e2e-hq-${portOf(apiURL)}`)
  const products = path.join(root, 'products')
  const config = path.join(root, 'config')
  const data = path.join(root, 'data')
  const recipes = path.join(data, 'recipes')
  const env = {
    ...(backzettelFixture && {
      HQ_DIR: root,
      HQ_BACKZETTEL_CONFIG: path.join(config, 'backzettel.yaml'),
    }),
    HQ_PRODUCTS_DIR: products,
    HQ_REPORTS_DIR: path.join(data, 'reports'),
    HQ_FINANCE_DIR: path.join(data, 'finance'),
    // Rezepte: erfundene Dateien je Formatvariante (tools/e2e/hq-recipes).
    // Ohne HQ_WRITE_DIR schreibt die API direkt in diese Kopie.
    HQ_RECIPES_DIR: recipes,
  }
  if (process.env.TEST_WORKER_INDEX !== undefined) return env

  fs.rmSync(products, { recursive: true, force: true })
  fs.mkdirSync(products, { recursive: true })
  fs.cpSync(
    backzettelFixture ? FIXTURE_PRODUCTS_DIR : productsDir(),
    products,
    {
      recursive: true,
    }
  )
  if (backzettelFixture) {
    fs.mkdirSync(config, { recursive: true })
    fs.copyFileSync(
      path.join(__dirname, 'backzettel.yaml'),
      env.HQ_BACKZETTEL_CONFIG
    )
  }
  fs.rmSync(recipes, { recursive: true, force: true })
  fs.mkdirSync(recipes, { recursive: true })
  fs.cpSync(path.join(__dirname, 'hq-recipes'), recipes, { recursive: true })
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { writeSyntheticHq } = require(path.join(
    ROOT,
    'apps/bakery-api/tests/fixtures/hq-data.synthetic.js'
  ))
  const written = writeSyntheticHq(data)
  if (
    written.reportsDir !== env.HQ_REPORTS_DIR ||
    written.financeDir !== env.HQ_FINANCE_DIR
  ) {
    throw new Error('hq-data.synthetic.js schreibt an unerwartete Pfade')
  }
  return env
}

/**
 * TASK-095: das Mock-Sprachmodell (`tools/e2e/mock-llm.js`) für die
 * Verwaltungs-Suite - kein echtes Modell, nur erfundene Texte. Der Port liegt
 * 99 über dem der API (5000 → 5099).
 */
const E2E_LLM_KEY = 'e2e-llm-key-nur-fuer-tests'

function llmPortFor(apiURL) {
  return portOf(apiURL) + 99
}

/** Umgebung für die API: Modell = der Mock, Schlüssel aus einer Datei. */
function llmEnv(apiURL) {
  const dir = path.join(os.tmpdir(), `bakery-e2e-llm-${portOf(apiURL)}`)
  const keyFile = path.join(dir, 'api-key')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(keyFile, `${E2E_LLM_KEY}\n`, { mode: 0o600 })
  return {
    LLM_BASE_URL: `http://127.0.0.1:${llmPortFor(apiURL)}/v1`,
    LLM_MODEL: 'mock-modell',
    LLM_API_KEY_FILE: keyFile,
    LLM_TIMEOUT_MS: '10000',
    SHOP_NAME: 'Musterbäckerei',
  }
}

function mockLlmServer(apiURL) {
  const port = llmPortFor(apiURL)
  return {
    command: `node tools/e2e/mock-llm.js --port ${port} --key ${E2E_LLM_KEY}`,
    url: `http://127.0.0.1:${port}/health`,
    reuseExistingServer: reuseExistingServer(),
    cwd: ROOT,
    timeout: 30_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
  }
}

/**
 * Die echte API (F4): `tools/e2e/real-api.js` startet das esbuild-Bundle mit
 * frischer Datenbank und dem E2E-Inhaber. In Entwicklung wird das Bundle vor
 * jedem Start neu gebaut (sonst testete man ein altes), gebaut/CI nur, wenn
 * es fehlt - der CI-Job baut es vorher mit `nx run bakery-api:bundle`.
 *
 * @param {string} apiURL
 * @param {Record<string, string>} hqEnv  aus `prepareE2eHq()`
 * @param {Record<string, string>} [extraEnv]  z. B. `PUBLIC_CATALOGUE`, `CORS_ORIGIN`
 */
function realApiServer(apiURL, hqEnv, extraEnv = {}) {
  return {
    command: 'node tools/e2e/real-api.js',
    url: `${apiURL}/health`,
    env: {
      // Suiten ohne Backzettel-Fixture laufen weiter mit no-config.
      HQ_BACKZETTEL_CONFIG: path.join(os.tmpdir(), 'bakery-e2e-keine.yaml'),
      ...hqEnv,
      PORT: String(portOf(apiURL)),
      BOOTSTRAP_ADMIN_USER: E2E_ADMIN.username,
      BOOTSTRAP_ADMIN_PASSWORD: E2E_ADMIN.password,
      WHATSAPP_EINGANG_TOKEN: E2E_EINGANG_TOKEN,
      MARKETING_AGENT_TOKEN: E2E_AGENT_TOKEN,
      // Veröffentlichungslauf jede Sekunde statt jede Minute (Test-Adapter)
      BEITRAEGE_JOB_MS: '1000',
      // TASK-094: Reaktionen und Texte entstehen (die Suite spielt den Empfänger)
      WHATSAPP_ANTWORTEN: 'an',
      E2E_API_BUILD: usesBuiltApp() ? '' : '1',
      ...extraEnv,
    },
    reuseExistingServer: reuseExistingServer(),
    cwd: ROOT,
    timeout: 120_000,
    // Ohne diese Angabe beendet Playwright den Server mit SIGKILL, und
    // real-api.js kann seine Temp-Datenbank nicht mehr löschen.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
  }
}

/** Sollen laufende Server übernommen werden? In CI nie - dort ist alles frisch. */
function reuseExistingServer() {
  return !process.env.CI
}

function portOf(url) {
  const parsed = new URL(url)
  if (parsed.port) return Number(parsed.port)
  return parsed.protocol === 'https:' ? 443 : 80
}

/**
 * Die echte API für den Shop (B12): öffentlicher Katalog (`PUBLIC_CATALOGUE`)
 * und der Shop-Origin in `CORS_ORIGIN` - der Shop fragt `GET /api/products`
 * aus dem Browser, ohne Anmeldung. Produkte aus `productsDir()` (über
 * `prepareE2eHq()`), wie bei der Verwaltung.
 *
 * @param {string} apiURL
 * @param {string} baseURL  wo der Shop läuft
 */
function shopApiServer(apiURL, baseURL) {
  return realApiServer(apiURL, prepareE2eHq(apiURL), {
    PUBLIC_CATALOGUE: '1',
    CORS_ORIGIN: new URL(baseURL).origin,
  })
}

/**
 * Die echte API für die Fahrer-App (B8/B12): Anmeldung als E2E-Inhaber, der
 * Origin der App in `CORS_ORIGIN`.
 *
 * @param {string} apiURL
 * @param {string} baseURL  wo die Fahrer-App läuft
 */
function deliveryApiServer(apiURL, baseURL) {
  return realApiServer(apiURL, prepareE2eHq(apiURL), {
    CORS_ORIGIN: new URL(baseURL).origin,
  })
}

/**
 * Eine Next-App: `next start` auf dem Build oder `nx serve` im Dev-Modus.
 *
 * @param {string} project  Nx-Projektname, z. B. `bakery-shop`
 * @param {string} baseURL  wo die App erreichbar sein soll
 * @param {Record<string, string>} [env]  zusätzliche Umgebung (z. B. `HQ_PRODUCTS_DIR`)
 */
function nextApp(project, baseURL, env = {}) {
  const port = portOf(baseURL)
  const built = usesBuiltApp()
  const appDir = process.env.E2E_APP_DIR || `dist/apps/${project}`
  return {
    command: built
      ? `npx next start ${appDir} -p ${port}`
      : `npx nx serve ${project} --port=${port}`,
    url: baseURL,
    env: built ? { ...env, NODE_ENV: 'production' } : env,
    reuseExistingServer: reuseExistingServer(),
    cwd: ROOT,
    /* Der Dev-Server kompiliert beim ersten Aufruf; geben wir ihm Zeit. */
    timeout: 180_000,
  }
}

/**
 * Die Landing: statischer Export (`apps/bakery-landing/out`) hinter
 * `tools/e2e/serve-static.js` - oder der Dev-Server.
 */
function landingApp(baseURL) {
  const port = portOf(baseURL)
  const built = usesBuiltApp()
  const outDir = process.env.E2E_APP_DIR || 'apps/bakery-landing/out'
  return {
    command: built
      ? `node tools/e2e/serve-static.js ${outDir} --port ${port}`
      : `npx nx serve bakery-landing --port=${port}`,
    env: {
      HQ_PRODUCTS_DIR: FIXTURE_PRODUCTS_DIR,
      NEXT_PUBLIC_WHATSAPP_NUMBER: '15550100000',
    },
    url: baseURL,
    reuseExistingServer: reuseExistingServer(),
    cwd: ROOT,
    timeout: 180_000,
  }
}

/**
 * Digitale Bäckerei (3D-Laden): der statische Export unter dem Unterpfad
 * `/digitale-baeckerei`, gebaut mit dem synthetischen Mini-Modell
 * (`DIGITALE_BAECKEREI_FIXTURE=1`). Keine API. Bauen (nur lokal), prüfen, dass
 * wirklich das Fixture im Export liegt, und ausliefern macht
 * `apps/bakery-digitale-baeckerei-e2e/serve-fixture.js` - auch in der
 * Entwicklung der Export, nie `nx serve`: Der Dev-Server läse das echte
 * Modell, und das darf in keiner Spur und keinem Screenshot der Suite landen.
 */
function digitaleBaeckereiApp(baseURL) {
  const port = portOf(baseURL)
  return {
    command: `node apps/bakery-digitale-baeckerei-e2e/serve-fixture.js --port ${port}`,
    url: `${baseURL}/digitale-baeckerei/`,
    reuseExistingServer: reuseExistingServer(),
    cwd: ROOT,
    // Lokal baut der Server erst (next build), das dauert.
    timeout: 300_000,
  }
}

module.exports = {
  E2E_ADMIN,
  E2E_EINGANG_TOKEN,
  E2E_AGENT_TOKEN,
  FIXTURE_PRODUCTS_DIR,
  ROOT,
  deliveryApiServer,
  digitaleBaeckereiApp,
  landingApp,
  llmEnv,
  mockLlmServer,
  nextApp,
  prepareE2eHq,
  productsDir,
  realApiServer,
  shopApiServer,
  usesBuiltApp,
}
