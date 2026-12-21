/**
 * `/api/extern/*` - der öffentliche, schmale Zugang für Partner (TASK-106)
 * und später Kunden (TASK-105). Eigener Router, **keine** gemeinsame Sitzung,
 * kein Cookie und keine Rolle mit der Verwaltung (`docs/api/extern.md`).
 *
 *   GET  /oeffentlich/sortiment       Produkte + Preise (Positivliste), ohne Anmeldung
 *   GET  /oeffentlich/oeffnungszeiten Öffnungszeiten je Wochentag, ohne Anmeldung
 *   POST /auth/refresh                { refreshToken } -> { success, data: { token, refreshToken, expiresIn } }
 *   POST /auth/logout                 { refreshToken } -> beendet die Sitzung
 *   /<art>/…                          Router der Kontoart (`kinds`): erst `public`
 *                                     (Anmeldung, Einladung), dann hinter dem
 *                                     Token-Guard `private`
 *
 * Schalter `EXTERN_API=an` (Standard aus): aus = der ganze Pfad antwortet 404,
 * als gäbe es ihn nicht. Der Router hängt **vor** dem globalen Guard von
 * `app.ts`, prüft aber nur externe Tokens - ein Verwaltungs-Token gilt hier
 * nicht, ein externes nirgends sonst (Tests in beide Richtungen).
 *
 * Schutz: CORS nur für `EXTERN_CORS_ORIGINS`, Rate-Limit je IP und je Konto,
 * 32-kB-Körper, Fehler ohne interne Details, ein eigenes Zugriffsprotokoll
 * **ohne Query und ohne Körper** (keine Kundendaten in Logs).
 */
import cors from 'cors'
import express, { ErrorRequestHandler, RequestHandler, Router } from 'express'
import rateLimit, { ipKeyGenerator } from 'express-rate-limit'

import type { AuditPort } from '../auth/audit'
import { asyncHandler, bearerToken, loginRateLimit } from '../auth/middleware'
import type { ExternKind } from '../models/ExternSession'
import {
  createExternAuth,
  ExternAuthOptions,
  ExternAuthService,
  ExternKindHooks,
} from '../services/extern-auth.service'
import { boxDefaults } from '../utils/box-defaults'
import { sendError } from '../utils/http-error'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const publicCore = require('../services/extern-public.core')

const BODY_LIMIT = '32kb'

/** Eine Kontoart: ihre Prüfung und ihre Router. */
export interface ExternKindModule {
  hooks: ExternKindHooks
  /** Ohne Anmeldung (Login, Einladung einlösen). */
  public?: Router
  /** Hinter dem Token-Guard der Art. */
  private?: Router
}

export interface ExternRateLimitOptions {
  windowMs?: number
  /** Anfragen je IP und Fenster (Standard 240 je Minute). */
  ipMax?: number
  /** Anfragen je Konto und Fenster (Standard 240 je Minute). */
  accountMax?: number
}

export interface ExternOptions {
  /** Standard: `EXTERN_API === 'an'`. */
  enabled?: boolean
  /** Erlaubte Origins (Standard: `EXTERN_CORS_ORIGINS`, Komma-getrennt). */
  corsOrigins?: string[]
  rateLimit?: ExternRateLimitOptions
  /** Zugriffsprotokoll (Standard an; `app.ts` schaltet es mit `logRequests: false` ab). */
  accessLog?: boolean
  auth?: ExternAuthOptions
  /**
   * Die Kontoarten. Jede bekommt den Sitzungsdienst, um Sitzungen auszustellen
   * (Anmeldung) und zu beenden (Sperren).
   */
  kinds?: Partial<
    Record<
      ExternKind,
      (
        auth: ExternAuthService,
        helpers: { loginGate: ExternModule['loginGate'] }
      ) => ExternKindModule
    >
  >
  /**
   * Öffentlich abrufbare, signierte Medien-Links (`GET /api/extern/medien/<token>`,
   * z. B. für Instagram, TASK-102). Wird VOR dem Token-Guard und den Router der
   * Kontoarten eingehängt - das Token im Pfad ist die Berechtigung. Davor: nur
   * GET/HEAD, ein enges eigenes Rate-Limit je IP, und das Token landet nie im
   * Zugriffsprotokoll.
   */
  medien?: Router
  /** Anfragen je IP und Fenster für `/medien` (Standard 60 je Minute). */
  medienLimit?: number
  /** Produkte des freigegebenen hq-Standes (`app.ts` reicht den Katalog durch). */
  products?: () => unknown[]
  /**
   * Woher `/oeffentlich/*` seine Daten nimmt (TASK-111). Ohne Angabe: die Box
   * wie bisher (`products`, Öffnungszeiten aus `AppSetting`). Die VM liefert
   * hier ihre Snapshots; `null` heißt „noch nicht bereit“ (503 `nicht_bereit`).
   * Auch dann gilt die Positivliste noch einmal.
   */
  oeffentlich?: ExternOeffentlich
  /** Audit-Port (TASK-111). Ohne Angabe: `auth/audit` der Box. */
  audit?: AuditPort
  /**
   * `false`: der Router setzt **keine** `Access-Control-*`-Kopfzeilen (die VM:
   * CORS macht allein Caddy). Standard `true` (Box, `corsOrigins`).
   */
  cors?: boolean
  /** Nur Entwicklung: jede Origin erlauben (spiegelt die anfragende). Standard `false`. */
  corsAnyOrigin?: boolean
}

/** Nur Datum → `null` | `{ opens, closes }` (HH:MM); alles andere fällt weg. */
function publicAbholtage(
  raw: Record<string, unknown>
): Record<string, { opens: string; closes: string } | null> {
  const out: Record<string, { opens: string; closes: string } | null> = {}
  for (const [date, v] of Object.entries(raw)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    if (v === null) {
      out[date] = null
      continue
    }
    const t = v as { opens?: unknown; closes?: unknown }
    if (
      t &&
      typeof t.opens === 'string' &&
      typeof t.closes === 'string' &&
      /^\d{2}:\d{2}$/.test(t.opens) &&
      /^\d{2}:\d{2}$/.test(t.closes)
    ) {
      out[date] = { opens: t.opens, closes: t.closes }
    }
  }
  return out
}

export interface ExternOeffnungszeiten {
  zeiten: Record<string, unknown>
  quelle: string
  /**
   * Optional (nur die VM): je Datum (heute … +45) die Öffnungszeit samt
   * Bäckereikalender (Feiertage, Schließtage); `null` = geschlossen.
   */
  abholtage?: Record<string, unknown>
}

export interface ExternOeffentlich {
  sortiment(): unknown[] | null | Promise<unknown[] | null>
  oeffnungszeiten():
    | ExternOeffnungszeiten
    | null
    | Promise<ExternOeffnungszeiten | null>
}

export interface ExternModule {
  enabled: boolean
  router: Router
  auth: ExternAuthService
  /** Guard einer Kontoart - für Router, die `app.ts` selbst einhängt. */
  requireExtern: (kind: ExternKind) => RequestHandler
  /**
   * Bremse + Protokoll für Anmelde-Endpunkte aller Kontoarten (Baustein, den
   * jede Art vor ihren Login hängt): `usernameOf` liefert den Namen, den die
   * Anfrage versucht.
   */
  loginGate: (
    kind: ExternKind,
    usernameOf: (req: express.Request) => string,
    limits?: ExternLoginLimits
  ) => RequestHandler[]
}

export interface ExternLoginLimits {
  windowMs?: number
  /** Fehlversuche je IP + Name im Fenster (Standard 5 in 5 min). */
  perIpAccountMax?: number
  /**
   * Verzögerung je Fehlversuch eines Namens über alle IPs (Standard 250 ms
   * pro Fehlversuch im Fenster von 3 × windowMs). Sperrt NIE - sonst könnte
   * ein Fremder ein Konto dauerhaft aussperren.
   */
  accountDelayStepMs?: number
  /** Obergrenze dieser Verzögerung (Standard 3000 ms). */
  accountDelayMaxMs?: number
  /** Fehlversuche je IP über alle Namen (Standard 30 in 5 min). */
  perIpMax?: number
}

/**
 * Antwort 401 beim Anmelden = Fehlversuch. Protokoll `extern_login_failed`
 * (nur Kontoart, nie Namen) **aggregiert**: der erste Fehlversuch eines
 * Fensters schreibt sofort eine Zeile, weitere zählen nur und werden am Ende
 * des Fensters als eine Zeile mit `count` nachgetragen - ein Angreifer füllt
 * so nicht das Protokoll.
 */
const LOGIN_AUDIT_WINDOW_MS = 60 * 1000

/** Schreibt, ohne die Anfrage scheitern zu lassen (Fehler nur ins Log). */
function quietly(port: AuditPort): AuditPort {
  return (action, entity, entityId, data) =>
    port(action, entity, entityId, data).then(
      () => undefined,
      (error) => {
        console.error(`[ERROR] audit ${action} ${entity} failed`, error)
      }
    )
}

function createLoginAudit(auditQuiet: AuditPort) {
  const state = new Map<
    string,
    { pending: number; timer: ReturnType<typeof setTimeout> | null }
  >()
  const write = (kind: ExternKind, count: number) =>
    auditQuiet('extern_login_failed', `extern_${kind}`, null, { kind, count })
  return (kind: ExternKind): RequestHandler =>
    (_req, res, next) => {
      res.on('finish', () => {
        if (res.statusCode !== 401) return
        const current = state.get(kind)
        if (current) {
          current.pending += 1
          return
        }
        const fresh = {
          pending: 0,
          timer: null as ReturnType<typeof setTimeout> | null,
        }
        state.set(kind, fresh)
        void write(kind, 1)
        fresh.timer = setTimeout(() => {
          state.delete(kind)
          if (fresh.pending > 0) void write(kind, fresh.pending)
        }, LOGIN_AUDIT_WINDOW_MS)
        fresh.timer.unref()
      })
      next()
    }
}

export function externEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env['EXTERN_API'] ?? '').trim().toLowerCase() === 'an'
}

export function externCorsOrigins(
  env: NodeJS.ProcessEnv = process.env
): string[] {
  return (env['EXTERN_CORS_ORIGINS'] ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean)
}

function bodyOf(req: express.Request): Record<string, unknown> {
  return req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? (req.body as Record<string, unknown>)
    : {}
}

/** Pfad fürs Protokoll: das Token eines Medien-Links wird nie geschrieben. */
function loggedPath(req: express.Request): string {
  const full = `${req.baseUrl}${req.path}`
  return full.replace(/^(\/api\/extern\/medien\/).*$/i, '$1:token')
}

/** Zugriffsprotokoll: Methode, Pfad ohne Query, Status, Dauer - sonst nichts. */
const accessLog: RequestHandler = (req, res, next) => {
  const started = Date.now()
  res.on('finish', () => {
    const line = `[extern] ${req.method} ${loggedPath(req)} - ${
      res.statusCode
    } - ${Date.now() - started}ms`
    if (res.statusCode >= 500) console.error(line)
    else console.log(line)
  })
  next()
}

function limiter(
  windowMs: number,
  limit: number,
  keyOf: (req: express.Request) => string
): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: keyOf,
    handler: (_req, res) => {
      sendError(
        res,
        429,
        'too_many_requests',
        'Zu viele Anfragen. Bitte kurz warten und erneut versuchen.'
      )
    },
  })
}

/** Fehler ohne interne Details: bekannte Fälle mit Text, sonst allgemein. */
const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error)
    return
  }
  const type = (error as { type?: string } | null)?.type
  if (type === 'entity.too.large') {
    sendError(res, 413, 'payload_too_large', 'Die Anfrage ist zu groß.')
    return
  }
  if (type === 'entity.parse.failed' || type === 'encoding.unsupported') {
    sendError(res, 400, 'bad_request', 'Die Anfrage ist ungültig.')
    return
  }
  // Nur Name und Pfad: Meldungen von Datenbank und Parsern können Werte enthalten.
  console.error(
    `[extern] Fehler ${(error as Error | null)?.name ?? 'Error'} bei ${
      req.method
    } ${loggedPath(req)}`
  )
  sendError(res, 500, 'internal_error', 'Interner Serverfehler.')
}

export function createExternModule(options: ExternOptions = {}): ExternModule {
  const enabled = options.enabled ?? externEnabled()
  const router = Router()
  const auth = createExternAuth(options.auth)
  const auditPort: AuditPort = options.audit ?? boxDefaults().boxAudit
  const auditQuiet = quietly(auditPort)
  const loginAudit = createLoginAudit(auditQuiet)
  // Antworten sind standardmäßig nie cachebar; nur /oeffentlich/* setzt
  // weiter unten ein eigenes Cache-Control.
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  })
  const loginGate = (
    kind: ExternKind,
    usernameOf: (req: express.Request) => string,
    limits: ExternLoginLimits = {}
  ): RequestHandler[] => {
    const normalized = (req: express.Request) => {
      try {
        return `${kind}:${String(usernameOf(req) ?? '')
          .trim()
          .toLowerCase()
          .slice(0, 200)}`
      } catch {
        return `${kind}:`
      }
    }
    const windowMs = limits.windowMs ?? 5 * 60 * 1000
    // Nur Bremse, keine Sperre: ein Angreifer kann so den Namen verlangsamen
    // (höchstens accountDelayMaxMs), aber den echten Nutzer nicht aussperren.
    const accountFailures = new Map<
      string,
      { failures: number; resetAt: number }
    >()
    const accountDelay: RequestHandler = (req, res, next) => {
      const key = normalized(req)
      const now = Date.now()
      if (accountFailures.size > 5000) {
        for (const [k, v] of accountFailures)
          if (v.resetAt <= now) accountFailures.delete(k)
        if (accountFailures.size > 5000) accountFailures.clear()
      }
      let e = accountFailures.get(key)
      if (e && e.resetAt <= now) {
        accountFailures.delete(key)
        e = undefined
      }
      const delay = Math.min(
        limits.accountDelayMaxMs ?? 3000,
        (limits.accountDelayStepMs ?? 250) * (e?.failures ?? 0)
      )
      res.once('finish', () => {
        if (res.statusCode < 400 || res.statusCode >= 500) return
        if (res.statusCode === 429) return
        const at = Date.now()
        const cur = accountFailures.get(key)
        if (cur && cur.resetAt > at) {
          cur.failures += 1
          cur.resetAt = at + windowMs * 3
        } else {
          accountFailures.set(key, { failures: 1, resetAt: at + windowMs * 3 })
        }
      })
      if (delay <= 0) {
        next()
        return
      }
      const timer = setTimeout(() => {
        if (!res.destroyed && !res.writableEnded) next()
      }, delay)
      timer.unref?.()
      res.once('close', () => clearTimeout(timer))
    }
    const gate = (
      max: number,
      keyOf: ((req: express.Request) => string) | undefined,
      perIp: boolean,
      window = windowMs
    ) => loginRateLimit({ keyOf, perIp, max, windowMs: window })
    return [
      loginAudit(kind),
      // gestaffelt: je länger die Serie, desto länger die Sperre
      gate(limits.perIpMax ?? 30, undefined, true),
      accountDelay,
      gate(limits.perIpAccountMax ?? 5, normalized, true),
    ]
  }

  const kinds: Partial<Record<ExternKind, ExternKindModule>> = {}
  for (const [kind, factory] of Object.entries(options.kinds ?? {}) as Array<
    [
      ExternKind,
      (
        a: ExternAuthService,
        h: { loginGate: ExternModule['loginGate'] }
      ) => ExternKindModule
    ]
  >) {
    kinds[kind] = factory(auth, {
      loginGate: (k, usernameOf, limits) => loginGate(k, usernameOf, limits),
    })
    auth.registerKind(kind, kinds[kind].hooks)
  }

  const requireExtern = (kind: ExternKind): RequestHandler =>
    asyncHandler(async (req, res, next) => {
      const principal = await auth.verifyAccessToken(bearerToken(req))
      if (!principal || principal.kind !== kind) {
        sendError(res, 401, 'unauthorized', 'Bitte melden Sie sich an.')
        return
      }
      req.extern = principal
      next()
    })

  if (!enabled) {
    router.use((req, res) => {
      sendError(res, 404, 'not_found', 'Unbekannter Endpunkt.')
    })
    return { enabled, router, auth, requireExtern, loginGate }
  }

  const origins = options.corsOrigins ?? externCorsOrigins()
  const windowMs = options.rateLimit?.windowMs ?? 60 * 1000
  const ipMax = options.rateLimit?.ipMax ?? 240
  const accountMax = options.rateLimit?.accountMax ?? 240

  if (options.accessLog !== false) router.use(accessLog)
  if (options.cors !== false) {
    router.use(
      cors({
        origin: options.corsAnyOrigin
          ? true
          : origins.length > 0
          ? origins
          : false,
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
        allowedHeaders: ['Content-Type', 'Authorization'],
        maxAge: 600,
      })
    )
  }
  router.use(
    limiter(windowMs, ipMax, (req) => `ip:${ipKeyGenerator(req.ip ?? 'x')}`)
  )
  router.use(express.json({ limit: BODY_LIMIT }))

  // ------------------------------------------------------ Medien-Links
  if (options.medien) {
    router.use(
      '/medien',
      (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.setHeader('Allow', 'GET, HEAD')
          sendError(res, 405, 'method_not_allowed', 'Nicht erlaubt.')
          return
        }
        next()
      },
      limiter(
        windowMs,
        options.medienLimit ?? 60,
        (req) => `medien:${ipKeyGenerator(req.ip ?? 'x')}`
      ),
      options.medien
    )
  }

  // ------------------------------------------------------------ öffentlich
  const oeffentlich: ExternOeffentlich = options.oeffentlich ?? {
    sortiment: () => options.products?.() ?? [],
    oeffnungszeiten: () => boxDefaults().boxOeffnungszeiten(),
  }
  const nichtBereit = (res: express.Response) => {
    sendError(
      res,
      503,
      'nicht_bereit',
      'Das Sortiment ist gerade nicht verfügbar. Bitte später noch einmal versuchen.'
    )
  }

  router.get(
    '/oeffentlich/sortiment',
    asyncHandler(async (_req, res) => {
      const raw = await oeffentlich.sortiment()
      if (raw === null) {
        nichtBereit(res)
        return
      }
      const products = publicCore.publicAssortment(raw)
      res.setHeader('Cache-Control', 'public, max-age=60')
      res.json({ success: true, data: products, count: products.length })
    })
  )

  router.get(
    '/oeffentlich/oeffnungszeiten',
    asyncHandler(async (_req, res) => {
      const hours = await oeffentlich.oeffnungszeiten()
      if (hours === null) {
        nichtBereit(res)
        return
      }
      res.setHeader('Cache-Control', 'public, max-age=60')
      res.json({
        success: true,
        data: {
          zeiten: publicCore.publicOpeningHours(hours.zeiten),
          quelle: hours.quelle,
          ...(hours.abholtage
            ? { abholtage: publicAbholtage(hours.abholtage) }
            : {}),
        },
      })
    })
  )

  // ------------------------------------------------- Token erneuern/beenden
  const refreshLimit = limiter(
    windowMs,
    30,
    (req) => `refresh:${ipKeyGenerator(req.ip ?? 'x')}`
  )
  router.post(
    '/auth/refresh',
    refreshLimit,
    asyncHandler(async (req, res) => {
      const result = await auth.rotateRefreshToken(bodyOf(req)['refreshToken'])
      if (!('issued' in result)) {
        if (result.superseded) {
          sendError(
            res,
            409,
            'refresh_superseded',
            'Die Sitzung wurde gerade schon erneuert (anderes Fenster). Bitte das neue Token verwenden.'
          )
          return
        }
        if (result.reuse) {
          await auditQuiet(
            'extern_refresh_reuse',
            `extern_${result.kind}`,
            result.accountId,
            { kind: result.kind }
          )
        }
        sendError(
          res,
          401,
          'unauthorized',
          'Sitzung abgelaufen. Bitte melden Sie sich erneut an.'
        )
        return
      }
      res.json({ success: true, data: result.issued })
    })
  )

  router.post(
    '/auth/logout',
    asyncHandler(async (req, res) => {
      const session = await auth.findSessionByRefreshToken(
        bodyOf(req)['refreshToken']
      )
      if (session && !session.revokedAt) {
        await auth.revokeSession(session, 'logout')
        await auditPort(
          'extern_logout',
          `extern_${session.kind}`,
          session.accountId,
          { kind: session.kind }
        )
      }
      res.json({ success: true, message: 'Abgemeldet.' })
    })
  )

  // -------------------------------------------------------- Kontoarten
  const perAccount = limiter(windowMs, accountMax, (req) =>
    req.extern ? `acc:${req.extern.kind}:${req.extern.accountId}` : 'acc:?'
  )
  for (const [kind, module] of Object.entries(kinds) as Array<
    [ExternKind, ExternKindModule]
  >) {
    if (module.public) router.use(`/${kind}`, module.public)
    if (module.private) {
      router.use(`/${kind}`, requireExtern(kind), perAccount, module.private)
    }
  }

  router.use((req, res) => {
    sendError(res, 404, 'not_found', 'Unbekannter Endpunkt.')
  })
  router.use(errorHandler)
  return { enabled, router, auth, requireExtern, loginGate }
}

/**
 * Der eigene Express-Server für den Tunnel (`EXTERN_PORT`, nur 127.0.0.1):
 * kennt AUSSCHLIESSLICH den extern-Router - keine Verwaltungs-Route, keinen
 * globalen Guard, keine Sitzungen. Caddy filtert zusätzlich auf der rohen URI;
 * fällt dieser Filter, bleibt hier trotzdem nur `/api/extern/*` übrig, alles
 * andere ist ein 404 ohne Details.
 */
export function createExternApp(extern: ExternModule): express.Application {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', 'loopback')
  app.use('/api/extern', extern.router)
  app.use((_req, res) => {
    sendError(res, 404, 'not_found', 'Nicht gefunden.')
  })
  app.use(errorHandler)
  return app
}
