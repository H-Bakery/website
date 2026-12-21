/**
 * Express app for the pilot API - no `listen`, no DB setup.
 *
 * `server.ts` opens the database, migrates, initialises the models and then
 * calls `createApp()`; integration tests (B1) do the same with `:memory:`
 * and drive the result through supertest.
 *
 * Mounted (roadmap §4): health, auth, users, partners (B6), the hq read-only
 * data (B4: reports, analytics, finance, targets), products (B5), preorders
 * (B7), the Backzettel (Z3), the delivery tours (B8), Rest am Abend (M4),
 * the Dienstplan (TASK-042), the recipes and the invoices (ZUGFeRD).
 * The other pilot domains get their mount points below as their tasks land.
 *
 * Every `/api` route needs a session (D5, B3) except the public auth
 * endpoints and health. That is structural, not an allow-list: the public
 * routers are mounted first, then the global guard, then everything else. A
 * router mounted below the guard is protected automatically - mount new
 * domains there and use `requireRole(...)` for role checks.
 */
import * as path from 'path'

import express, { Application, RequestHandler } from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { Sequelize } from 'sequelize'

import { AuthServiceOptions, createAuthService } from './auth/auth.service'
import {
  AssistentRouterOptions,
  createAssistentRouter,
} from './routes/assistent.routes'
import { STATION_TOKEN_HEADER, requireAuth } from './auth/middleware'
import { loggerMiddleware } from './middleware/logger.middleware'
import {
  createHealthRouter,
  createPublicAuthRouter,
  createSessionAuthRouter,
  createUsersRouter,
  createPartnerRouter,
} from './routes'
import { createHqDataRouter, HqDataOptions } from './routes/hq-data.routes'
import { AuthRouterOptions } from './routes/auth.routes'
import { createHqProductsRouters } from './routes/hq-products.routes'
import { HqProductsOptions } from './services/hq-products.service'
import { createPreorderRouters } from './routes/preorders.routes'
import {
  createEingangRouters,
  EingangRouterOptions,
} from './routes/eingang.routes'
import { EingangService } from './services/eingang.service'
import {
  BeitraegeRouterOptions,
  createBeitraegeRouters,
} from './routes/beitraege.routes'
import {
  BeitraegeOptions,
  BeitraegeService,
} from './services/beitraege.service'
import { createPriceListRouter } from './routes/price-list.routes'
import { PreordersOptions } from './services/preorders.service'
import { createDeliveryToursRouter } from './routes/delivery-tours.routes'
import {
  DeliveryToursOptions,
  DeliveryToursService,
} from './services/delivery-tours.service'
import {
  BackzettelRouterOptions,
  createBackzettel,
} from './routes/backzettel.routes'
import { createHqSyncRouter } from './routes/hq-sync.routes'
import {
  createInvoicesRouter,
  InvoicesRouterOptions,
} from './routes/invoices.routes'
import { createExternModule, ExternOptions } from './routes/extern.routes'
import type { InvoicesService } from './services/invoices.service'
import { createPartnerPortal } from './routes/partner-portal.routes'
import {
  createKundenkarten,
  KundenkartenOptions,
} from './routes/kundenkarten.routes'
import {
  createExternSyncRouter,
  ExternSyncRouterOptions,
} from './routes/extern-sync.routes'
import {
  externSyncJetzt,
  startExternSync,
  stopExternSync,
} from './services/extern-sync'
import type { ExternSyncDeps } from './services/extern-sync'
import { loadExternSyncConfig } from './config/env'
import { createRecipesRouter } from './routes/recipes.routes'
import { createProductInfoRouter } from './routes/product-info.routes'
import { RecipesOptions } from './services/recipes.service'
import { createRestRouter } from './routes/rest.routes'
import { createSpracheRouter } from './routes/sprache.routes'
import {
  createRestService,
  RestOptions,
} from './services/rest-am-abend.service'
import { VoiceOptions } from './services/sprache.service'
import { createAbgleichService } from './services/abgleich.service'
import { createKennzahlenRouter } from './routes/kennzahlen.routes'
import { createKassenpflegeRouter } from './routes/kassenpflege.routes'
import {
  createKassenpflegeService,
  type KassenpflegeOptions,
} from './services/kassenpflege.service'
import { createKennzahlenWocheService } from './services/kennzahlen-woche.service'
import { DienstplanService } from './services/dienstplan.service'
import { WochenplanService } from './services/wochenplan.service'
import { createWochenplanRouter } from './routes/wochenplan.routes'
// eslint-disable-next-line @typescript-eslint/no-var-requires
const vacationCore = require('./services/vacation.core')
// eslint-disable-next-line @typescript-eslint/no-var-requires
const openingHoursTable = require('./services/opening-hours.core')
import {
  createAbgleichRouter,
  AbgleichRouterOptions,
} from './routes/abgleich.routes'
import {
  createDienstplanRouter,
  DienstplanRouterOptions,
} from './routes/dienstplan.routes'
import { BACKZETTEL_CONFIG_REL } from './services/backzettel-config-write'
import { HqEditsSync } from './services/hq-edits-sync.service'
import { HqSnapshotWriter } from './services/hq-snapshots.service'
import { ZeiterfassungSync } from './services/zeiterfassung-sync.service'
import { createReceiptsRoutes } from './routes/receipts.routes'
import type { ReceiptsOptions } from './services/receipts.service'
import { createErrorHandler, notFoundHandler } from './utils/http-error'

export interface CreateAppOptions {
  /** Used by the health check only; models are initialised by the caller. */
  sequelize?: Sequelize
  /** Allowed CORS origins. Default: none (same-origin through the proxy). */
  corsOrigins?: string[]
  /** Log every request (default true; tests turn it off). */
  logRequests?: boolean
  /** Request body limit for JSON (default 200 kB). */
  jsonLimit?: string
  /** JWT secret and clock (default `JWT_SECRET`, `Date.now`). */
  auth?: AuthServiceOptions & AuthRouterOptions
  /**
   * Express `trust proxy` (default `'loopback'`: on the box Caddy forwards
   * from 127.0.0.1, so `req.ip` - and the login rate limit - see the client).
   */
  trustProxy?: boolean | number | string
  /**
   * hq read-only data (B4): `reportsDir`, `financeDir` (default
   * `HQ_REPORTS_DIR` / `HQ_FINANCE_DIR`), `today` and `log` for tests.
   */
  hq?: HqDataOptions
  /**
   * hq products (B5): read clone and write worktree. Default
   * `HQ_PRODUCTS_DIR` / `HQ_WRITE_DIR` (unset = write to the read dir, dev).
   */
  hqProducts?: HqProductsOptions
  /**
   * Preorders (B7): hq read clone for price snapshots (default: the
   * `hqProducts.productsDir`, else `HQ_PRODUCTS_DIR` …), the Backzettel
   * variants hook and the clock.
   */
  preorders?: PreordersOptions
  /**
   * Where the Backzettel master data lives (Z3). Default: `HQ_BACKZETTEL_CONFIG`,
   * `HQ_DIR`, `HQ_PRODUCTS_DIR`, else `<cwd>/../hq`.
   */
  backzettel?: BackzettelRouterOptions
  /**
   * B5b + Z9: the hq write-back (rolling PR of `app/edits`) and the snapshot
   * writer (`data/production/**` on `main`). `server.ts` builds them from the
   * environment and starts their retry timers; without them both are
   * disabled (`/api/hq-sync/status` says so) and product saves only commit
   * locally (B5).
   */
  hqSync?: { edits?: HqEditsSync; snapshots?: HqSnapshotWriter }
  /**
   * Delivery tours (B8): address search / routing (`geo`, default Nominatim +
   * OSRM via `delivery-geo.core.js`; tests pass an offline stub), the
   * 2.5 s read budget and the 5-min negative cache.
   */
  deliveries?: Omit<DeliveryToursOptions, 'preorders'>
  /**
   * B12: `GET /api/products` (approved hq catalogue, read-only) without a
   * session, for the customer shop (`PUBLIC_CATALOGUE=1`). Default false: the
   * route then sits below the global guard like everything else (D5).
   */
  publicCatalogue?: boolean
  /**
   * „Rest am Abend“ (M4, after the pilot): clock and reports dir for tests.
   * Default: `hq.reportsDir` / `hq.today`, the Backzettel's master data.
   */
  rest?: RestOptions
  voice?: VoiceOptions
  /**
   * „Abgleich Produktion ↔ Kasse“ (inhaber): clock and reports dir for
   * tests. Default: `hq.reportsDir` / `hq.today`.
   */
  abgleich?: AbgleichRouterOptions
  /**
   * Kassenpflege-Liste (TASK-098, inhaber): Skript aus hq. Default: `hqDir` des
   * Backzettels; Tests setzen `run`.
   */
  kassenpflege?: KassenpflegeOptions
  /**
   * Dienstplan (TASK-042, in the pilot for the owner): clock and finance dir (Ruhetage
   * from `config/targets.json`) for tests. Default: `hq.financeDir`.
   */
  dienstplan?: DienstplanRouterOptions
  /**
   * TASK-073: read copy of the standalone Zeiterfassung. `server.ts` builds it
   * from `ZEITERFASSUNG_URL`/`_TOKEN` and starts its timer; without it the
   * Dienstplan answers `no-config` / `no-data`.
   */
  zeiterfassung?: ZeiterfassungSync
  /**
   * Recipes (`hq/data/recipes`): read clone, write worktree and whether
   * deleting is switched on. Default: `HQ_RECIPES_DIR`, else `data/recipes`
   * next to the Backzettel master data; written like the products.
   */
  recipes?: RecipesOptions
  /**
   * Ausgangsrechnungen: Verkäufer samt Bankverbindung (default: Impressum +
   * `INVOICE_IBAN` …) und die Uhr, für Tests.
   */
  invoices?: Omit<InvoicesRouterOptions, 'preorders'>
  receipts?: ReceiptsOptions
  /**
   * WhatsApp-Eingang (TASK-093): Token des Empfängers. Default
   * `WHATSAPP_EINGANG_TOKEN`; ohne Token antwortet der Endpunkt 503.
   */
  eingang?: EingangRouterOptions
  /** Assistent in der Verwaltung (TASK-096): Modell, Datum, Basis-URL, Log (Tests). */
  assistent?: AssistentRouterOptions
  /**
   * Öffentlicher Zugang für Partner und Kunden (TASK-104, `/api/extern`).
   * Standard: Schalter `EXTERN_API`, Origins `EXTERN_CORS_ORIGINS`; ohne
   * `EXTERN_API=an` antwortet der ganze Pfad 404.
   */
  extern?: ExternOptions
  /**
   * Beiträge (TASK-101): Token des Marketing-Agenten (Standard
   * `MARKETING_AGENT_TOKEN`; ohne Token antwortet die Schnittstelle 503),
   * Medienverzeichnis (`MEDIEN_DIR`), Adapter und Uhr (Tests).
   */
  beitraege?: BeitraegeRouterOptions & BeitraegeOptions
  /** Kundenkarte an der Theke (TASK-105): Uhr, Geheimnis und Limits (Tests). */
  kundenkarten?: KundenkartenOptions
  /**
   * Abgleich mit der öffentlichen VM (TASK-111): Konfiguration und
   * Abhängigkeiten (Tests); Standard `loadExternSyncConfig()`. Gestartet wird er
   * von `server.ts` über `app.locals.externSyncStart` (nur mit `EXTERN_SYNC=an`).
   */
  externSync?: Partial<Omit<ExternSyncDeps, 'eingang' | 'products'>>
  /** Status-Schnittstelle des Abgleichs: Uhr und Schalter (Tests). */
  externSyncStatus?: ExternSyncRouterOptions
}

export function createApp(options: CreateAppOptions = {}): Application {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', options.trustProxy ?? 'loopback')

  const auth = createAuthService(options.auth)

  // `/api/extern` (TASK-104) hat eigenes CORS, eigenen Körper-Parser und ein
  // eigenes Zugriffsprotokoll - die Verwaltung teilt nichts davon mit ihm.
  const notExtern =
    (handler: RequestHandler): RequestHandler =>
    (req, res, next) =>
      /^\/api\/extern(\/|$)/i.test(req.path) ? next() : handler(req, res, next)

  app.use(helmet())
  app.use(
    notExtern(
      cors({
        origin: options.corsOrigins ?? false,
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
        allowedHeaders: ['Content-Type', 'Authorization', STATION_TOKEN_HEADER],
      })
    )
  )
  // W4 verification round 2: API answers carry names, phone numbers and
  // money. Without this, Chrome kept them in its disk cache on the shared
  // shop tablet after "Abmelden". A route may still override it.
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  })
  app.use(notExtern(express.json({ limit: options.jsonLimit ?? '200kb' })))
  if (options.logRequests !== false) {
    app.use(notExtern(loggerMiddleware))
  }

  // --- No session required (D5) -------------------------------------------
  const health = createHealthRouter({ sequelize: options.sequelize })
  app.use('/health', health)
  app.use('/api/health', health)
  // login, refresh, pin, station/users
  app.use(
    '/api/auth',
    createPublicAuthRouter(auth, { rateLimit: options.auth?.rateLimit })
  )

  // hq products (B5) and the write-back (B5b/Z9) are built here, before the
  // guard, so that the shop catalogue can be mounted publicly (B12).
  // B5b/Z9: write-back to hq; disabled unless server.ts passes configured ones
  const edits =
    options.hqSync?.edits ??
    new HqEditsSync({
      writeDir: options.hqProducts?.writeDir ?? null,
      token: null,
    })
  const snapshots =
    options.hqSync?.snapshots ?? new HqSnapshotWriter({ snapshotDir: null })
  // B5: hq markdown; reads any session, writes inhaber (HQ_WRITE_DIR commit,
  // then B5b pushes it); "wartet auf Freigabe" is measured against origin/main
  const hqProducts = createHqProductsRouters({
    approvedFiles: () => edits.approvedProductFiles(),
    afterCommit: () => edits.notifyCommitted(),
    ...options.hqProducts,
  })
  edits.onWorktreeChanged(() => hqProducts.service.invalidate())
  // B12: the shop's catalogue without a session, only if switched on
  // (PUBLIC_CATALOGUE). GET only - anything else falls through to the guard.
  if (options.publicCatalogue) app.use('/api/products', hqProducts.products)

  // B7: preorders. Built here (mounted below the guard) because the WhatsApp
  // inbox shares their catalogue and Sorten.
  const preorders = createPreorderRouters({
    productsDir: hqProducts.service.productsDir,
    ...options.preorders,
  })
  // TASK-093: der Empfänger auf der Box legt WhatsApp-Bestellungen ab - mit
  // eigenem Token statt Sitzung, nur dieser eine Pfad (POST). Der Rest von
  // `/api/eingang` hängt unten hinter dem Guard. Bis zum „Übernehmen“
  // (`POST /api/preorders` mit `inboxId`) zählt ein Eintrag nirgends.
  const eingang = createEingangRouters(
    new EingangService(
      {
        products: () => preorders.service.catalogueProducts(),
        variants: () => preorders.service.variantsByProduct().products,
        now: () => preorders.service.now(),
        llmProducts: () => preorders.service.catalogueForLlm(),
      },
      {
        // TASK-094: Schalter WHATSAPP_ANTWORTEN (Standard aus); Tests setzen ihn
        antworten: options.eingang?.antworten,
        // TASK-095: lokales Sprachmodell (Tests: Mock); sonst die Umgebung LLM_*
        llm: options.eingang?.llm,
        shopName: options.eingang?.shopName,
      }
    ),
    options.eingang
  )
  app.use('/api/eingang/whatsapp', eingang.ingest)
  // TASK-101: Beiträge. Der Marketing-Agent auf der Box hat ein eigenes Token
  // (kein Benutzer), nur unter `/api/beitraege/agent`; er kann nichts freigeben.
  const beitraege = createBeitraegeRouters(
    new BeitraegeService(
      {
        products: () => preorders.service.catalogueForLlm(),
        now: () => preorders.service.now(),
      },
      options.beitraege
    ),
    options.beitraege
  )
  app.use('/api/beitraege/agent', beitraege.agent)
  // TASK-104: der öffentliche Zugang für Partner/Kunden - vor dem Guard, weil er
  // keine Verwaltungssitzung kennt, und mit eigenen Tokens. Schalter aus = 404.
  // TASK-105/111: Kunden-App - Karten, Anmeldung und Bestellungen liegen auf der
  // VM (`src/vm`). Die Box baut den Kartendienst für Theke und Inhaber selbst
  // (ohne Sitzungsdienst); unten hängt er hinter dem Guard (`/api/kundenkarten`).
  const kundenkarten = createKundenkarten({
    // Unbekannte Karte an der Theke: sofort Karten abholen; Sperren: abgleichen.
    kartenHolen: () => externSyncJetzt('scan'),
    abgleichAnstossen: () => externSyncJetzt('bedarf'),
    ...options.kundenkarten,
  })
  // TASK-106: Partnerportal - die Kontoart `partner`; der Verwaltungs-Teil hängt
  // weiter unten hinter dem Guard (`/api/geschaeftskunden`). Rechnungs-PDF kommt
  // vom Rechnungsdienst (erst unten gebaut, daher der späte Zugriff).
  let invoicePdf: (
    id: number,
    variant?: 'original' | 'storniert'
  ) => ReturnType<InvoicesService['pdf']> = () => {
    throw new Error('Rechnungsdienst noch nicht bereit')
  }
  const portal = createPartnerPortal({
    preorders: preorders.service,
    catalogue: () => hqProducts.service.read.list() as unknown[],
    invoicePdf: (id, variant) => invoicePdf(id, variant),
    appUrl: process.env['PARTNER_APP_URL'],
  })
  const extern = createExternModule({
    products: () => hqProducts.service.read.list() as unknown[],
    accessLog: options.logRequests !== false,
    ...options.extern,
    kinds: {
      partner: portal.kind,
      ...options.extern?.kinds,
    },
  })
  app.locals['extern'] = extern
  app.use('/api/extern', extern.router)

  // --- Global guard: everything below needs a session (401) ---------------
  app.use('/api', requireAuth(auth))

  // TASK-111: nach „Übernehmen“, „Rückfrage“ oder „Verwerfen“ den Abgleich
  // gleich anstoßen (die Kundschaft sieht den Stand in Sekunden, nicht erst im
  // nächsten Takt). Fire and forget; ohne laufenden Abgleich ein No-op, und
  // `jetzt()` fasst gleichzeitige Anstöße zusammen.
  app.use((req, res, next) => {
    if (
      req.method === 'POST' &&
      (/^\/api\/eingang\/\d+\/(verwerfen|uebernommen|app-rueckfrage)\/?$/.test(
        req.path
      ) ||
        (/^\/api\/preorders\/?$/.test(req.path) &&
          req.body &&
          typeof req.body === 'object' &&
          'inboxId' in req.body))
    ) {
      res.on('finish', () => {
        if (res.statusCode < 300) {
          void externSyncJetzt('eingang').catch(() => undefined)
        }
      })
    }
    next()
  })

  app.use('/api/auth', createSessionAuthRouter(auth)) // me, logout, stations
  app.use('/api/users', createUsersRouter(auth)) // inhaber only

  // --- Pilot domains -------------------------------------------------------
  // B6: reads any session, visits inhaber/verkauf/fahrer, master data
  // inhaber; products of a visit come from the same hq catalogue (read clone)
  app.use(
    '/api/partners',
    createPartnerRouter({ productsDir: hqProducts.service.productsDir })
  )
  // B4: /api/reports, /api/analytics (inhaber), /api/finance/* incl. targets
  // (inhaber, personal session) - the route modules behind the B3 guards.
  // Absolute paths, so mounted at the root.
  const receipts = createReceiptsRoutes({
    financeDir: options.hq?.financeDir,
    log: options.hq?.log,
    ...options.receipts,
  })
  app.use(receipts.router)
  app.locals['receiptsService'] = receipts.service
  app.use(createHqDataRouter(options.hq))
  if (!options.publicCatalogue) app.use('/api/products', hqProducts.products)
  app.use('/api/hq-products', hqProducts.hqProducts)
  // Preisliste (Export der Produktseite): Ladenliste inhaber/verkauf,
  // Partnerliste inhaber - aus dem freigegebenen Katalog.
  app.use(
    '/api/price-list',
    createPriceListRouter({ productsDir: hqProducts.service.productsDir })
  )
  // B7: /api/preorders (+ /api/deliveries alias, shop POST /api/orders);
  // roles per route in routes/preorders.routes.ts
  app.use('/api/preorders', preorders.preorders)
  app.use('/api/deliveries', preorders.deliveries)
  app.use('/api/orders', preorders.orders)
  app.use('/api/eingang', eingang.inbox)
  app.use('/api/beitraege', beitraege.api)
  // TASK-105: Theke („Kundenkarte scannen“, verkauf) und Inhaber-Verwaltung
  app.use('/api/kundenkarten', kundenkarten.router)
  // TASK-111: Stand des Abgleichs mit der öffentlichen VM (Kachel, Hinweis „Heute“)
  app.use('/api/extern-sync', createExternSyncRouter(options.externSyncStatus))
  // TASK-096: Assistent (nur inhaber, persönliche Sitzung); liest nur GET über Loopback
  app.use(
    '/api/assistent',
    createAssistentRouter({
      llm: options.eingang?.llm,
      ...options.assistent,
    }).router
  )
  // B8: tours, stops, drivers, depot on the same prefix (no path overlap
  // with the alias: /pickup-points*, /preorders*). The Sammelstelle stop
  // reads its handover list from the preorders; an address change of a
  // pickup point moves into its stops (same transaction).
  const deliveries = new DeliveryToursService({
    preorders: preorders.service,
    ...options.deliveries,
  })
  app.use('/api/deliveries', createDeliveryToursRouter(deliveries))
  preorders.service.onPickupPointChanged((before, after, { transaction }) =>
    deliveries.pickupPointChanged(before, after, transaction)
  )
  // Tests: wait for address searches that outlived their 2.5 s budget.
  app.locals['deliveriesIdle'] = () => deliveries.idle()
  // Z3; Z9 writes the confirmed day to hq data/production/backzettel/;
  // Z4 writes Grundmengen like the products (write worktree, B5b PR) and
  // reads the cash reports for the reference column
  const backzettel = createBackzettel({
    write: {
      writeDir: hqProducts.service.writeDir,
      writeBranch: hqProducts.service.writeBranch,
      production: hqProducts.service.production,
      afterCommit: () => edits.notifyCommitted(),
      approvedFile: (rel) => edits.approvedTextFile(rel),
    },
    reference: {
      reportsDir: options.hq?.reportsDir,
      today: options.hq?.today,
      log: options.hq?.log?.warn,
    },
    ...(snapshots.enabled
      ? {
          onConfirmed: (day, { role }) =>
            snapshots.backzettelConfirmed(day, role),
          onReopened: (date, { role }) =>
            snapshots.backzettelReopened(date, role),
        }
      : {}),
    ...options.backzettel,
  })
  app.use('/api/backzettel', backzettel.router)
  // M4 „Rest am Abend“: counts at closing (verkauf), evaluation (inhaber);
  // „gebacken“ comes from the Backzettel service, sold from the cash reports.
  // The daily rest goes to hq data/production/rest/ like the Z9 snapshots.
  const rest = createRestService(backzettel.source, backzettel.service, {
    reportsDir: options.hq?.reportsDir,
    today: options.hq?.today,
    log: options.hq?.log?.warn,
    ...(snapshots.enabled
      ? {
          onCounted: (view: unknown) => snapshots.restCounted(view),
        }
      : {}),
    ...options.rest,
  })
  app.use('/api/rest', createRestRouter(rest))
  app.use(
    '/api/sprache',
    createSpracheRouter(rest, backzettel.source.paths.hqDir, options.voice)
  )
  // „Abgleich Produktion ↔ Kasse“ (inhaber): gebacken − CAP − verkauft −
  // Rest per bake day and item - the same sources as Rest am Abend.
  const abgleich = createAbgleichService(
    backzettel.source,
    backzettel.service,
    {
      reportsDir: options.hq?.reportsDir,
      today: options.hq?.today,
      log: options.hq?.log?.warn,
      ...options.abgleich,
    }
  )
  app.use('/api/abgleich', createAbgleichRouter(abgleich))
  // Eine Instanz: Verwaltung (/api/kassenpflege) und Montagsplan teilen sich
  // Zwischenspeicher und Skriptlauf.
  const kassenpflege = createKassenpflegeService({
    hqDir: backzettel.source.paths.hqDir,
    log: options.hq?.log?.warn,
    ...options.kassenpflege,
  })
  app.use('/api/kassenpflege', createKassenpflegeRouter(kassenpflege))
  const dienstplanConfig = {
    financeDir: options.hq?.financeDir,
    log: options.hq?.log?.warn,
    ...options.dienstplan,
  }
  const kennzahlenWoche = createKennzahlenWocheService(
    backzettel.source,
    rest,
    abgleich,
    new DienstplanService(dienstplanConfig),
    { today: options.hq?.today, log: options.hq?.log?.warn }
  )
  app.use('/api/kennzahlen', createKennzahlenRouter(kennzahlenWoche))
  // Z14: closed days of the calendar (kalender.yaml) block the pickup date.
  preorders.service.useCalendar(() => {
    const loaded = backzettel.source.load()
    return loaded.ok ? loaded.config : null
  })
  // W4: deltas of a confirmed Backzettel day are recorded on the preorder
  // write path (same transaction), not by reading the day.
  preorders.service.onWrite((dates, context) =>
    backzettel.service.recordPreorderDeltas(dates, context)
  )
  // One-shot catch-up for server.ts (after listen) - preorders written while
  // no master data could be loaded, or by the CLI import.
  app.locals['reconcileBackzettelDeltas'] = (reconcile?: { from?: string }) =>
    backzettel.service.reconcileConfirmedDays(reconcile)
  // TASK-094: Öffnungszeiten der WhatsApp-Reaktionen (💤 / 👀) beachten die
  // Ruhetage und Feiertage aus dem Bäckereikalender (wie Dienstplan).
  const eingangDays = new DienstplanService({
    ...dienstplanConfig,
    calendar: () => {
      const loaded = backzettel.source.load()
      return loaded.ok ? loaded.config.calendar : null
    },
  })
  eingang.service.useDayClosed(
    (date) =>
      vacationCore.dayInfo(
        date,
        eingangDays.closedWeekdays().weekdays,
        eingangDays.calendarData()
      ).closed as boolean
  )
  // `server.ts` ruft das jede Minute auf (💤 → 👀, sobald geöffnet ist).
  app.locals['eingangSweep'] = () => eingang.service.sweepOpening()
  // TASK-101: Tageskontext des Marketing-Agenten - Backzettel (nur Namen),
  // Öffnungszeiten wie bei den WhatsApp-Reaktionen (Einstellung des Inhabers,
  // sonst die Ladenzeiten) samt Ruhetagen und Feiertagen.
  beitraege.service.useSources({
    backzettel: async (date) => {
      const list: any = await backzettel.service.getBakeList(date)
      if (!list || list.status !== 'ok') return null
      const names: string[] = []
      for (const section of list.sections ?? []) {
        for (const line of section.lines ?? []) {
          const name = String(line.name ?? '').trim()
          if (name && !names.includes(name)) names.push(name)
        }
      }
      return names
    },
    oeffnungszeiten: async (date) => {
      const closed = vacationCore.dayInfo(
        date,
        eingangDays.closedWeekdays().weekdays,
        eingangDays.calendarData()
      ).closed as boolean
      if (closed) return { geschlossen: true }
      const weekday = new Date(`${date}T12:00:00Z`).getUTCDay() || 7
      const custom = await eingang.service.openingHours()
      const hours = custom
        ? custom[String(weekday)]
        : openingHoursTable.openingHoursForWeekday(weekday)
      return hours
        ? { geschlossen: false, opens: hours.opens, closes: hours.closes }
        : { geschlossen: true }
    },
  })
  // TASK-111: der Abgleich mit der VM. `server.ts` startet ihn nach dem Hören und
  // hält ihn beim Herunterfahren an; ohne `EXTERN_SYNC=an` startet nichts.
  app.locals['externSyncStart'] = () =>
    startExternSync({
      config: loadExternSyncConfig(),
      eingang: eingang.service,
      products: () => hqProducts.service.read.list() as unknown[],
      ...options.externSync,
    })
  app.locals['externSyncStop'] = () => stopExternSync()
  // `server.ts` ruft das regelmäßig auf: fällige freigegebene Beiträge → Adapter.
  app.locals['beitraegeJob'] = () => beitraege.service.publishDue()
  app.locals['beitraegeLease'] = () => beitraege.service.resetStaleClaims()
  app.locals['beitraegeStartup'] = () => {
    beitraege.service.checkMedienDir()
  }
  // Tests: wait for the background catch-ups a GET started.
  app.locals['backzettelIdle'] = () => backzettel.service.idle()
  // TASK-042 Dienstplan: employees, shifts, absences, vacation balance;
  // inhaber from a personal session only (staff data)
  app.use(
    '/api/dienstplan',
    createDienstplanRouter({
      // Z14: same calendar (kalender.yaml) as Backzettel and Rest am Abend
      calendar: () => {
        const loaded = backzettel.source.load()
        return loaded.ok ? loaded.config.calendar : null
      },
      zeiterfassung: options.zeiterfassung,
      ...dienstplanConfig,
    })
  )
  // TASK-097 Wochenplan: Anna (Bot-Konto, Rolle verkauf) liest ihn für den
  // Montagsplan; Namen nur für den Inhaber-Teil.
  app.use(
    '/api/wochenplan',
    createWochenplanRouter(
      new WochenplanService(
        new DienstplanService({
          ...dienstplanConfig,
          calendar: () => {
            const loaded = backzettel.source.load()
            return loaded.ok ? loaded.config.calendar : null
          },
        }),
        kennzahlenWoche,
        kassenpflege,
        options.hq?.log?.warn
      )
    )
  )
  // Rezepte: reads inhaber/backstubenleiter/backstube, writes
  // inhaber/backstubenleiter; hq markdown, written like the products (B5/B5b).
  // A recipe the Backzettel master data point at (approved or pending) is
  // never deleted or moved.
  const backzettelWriteConfig = hqProducts.service.writeDir
    ? path.join(hqProducts.service.writeDir, BACKZETTEL_CONFIG_REL)
    : null
  const recipes = createRecipesRouter({
    recipesDir:
      process.env['HQ_RECIPES_DIR'] ||
      path.join(backzettel.source.paths.hqDir, 'data', 'recipes'),
    writeDir: hqProducts.service.writeDir,
    writeBranch: hqProducts.service.writeBranch,
    production: hqProducts.service.production,
    approvedFiles: () => edits.approvedRecipeFiles(),
    afterCommit: () => edits.notifyCommitted(),
    backzettelConfigPaths: () =>
      backzettelWriteConfig
        ? [backzettel.source.paths.configPath, backzettelWriteConfig]
        : [backzettel.source.paths.configPath],
    ...options.recipes,
  })
  app.use('/api/recipes', recipes.router)
  app.use(
    '/api/products',
    createProductInfoRouter(hqProducts.service.productsDir, recipes.service)
  )
  // Ausgangsrechnungen (ZUGFeRD/Factur-X), inhaber only; ein Entwurf kann
  // aus einer Vorbestellung vorbelegt werden
  const invoices = createInvoicesRouter({
    preorders: preorders.service,
    ...options.invoices,
  })
  invoicePdf = (id, variant) => invoices.service.pdf(id, variant)
  app.use('/api/invoices', invoices.router)
  // TASK-106: Geschäftskunden, Einladungen, Eingang der Portal-Bestellungen
  app.use('/api/geschaeftskunden', portal.admin)
  // B5b/Z9 status + retry, inhaber only
  app.use('/api/hq-sync', createHqSyncRouter({ edits, snapshots }))

  app.use(notFoundHandler)
  app.use(createErrorHandler())

  return app
}
