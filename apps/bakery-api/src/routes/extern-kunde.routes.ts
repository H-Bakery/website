/**
 * Kunden-App (TASK-105): die Kontoart `kunde` unter `/api/extern/kunde`,
 * gegen den Port `KundeStore` (TASK-111 §1.2). Die einzige Umsetzung ist
 * `vm/kunde.store.ts`; die Box hat die Kontoart nicht mehr (T3b).
 *
 *   POST /karte                neue Karte ohne Registrierung → 201
 *                              { kartennummer, geheimnis, qrSchluessel, sitzung }
 *                              (10 je Stunde und IP)
 *   POST /anmelden             { kartennummer, geheimnis } → neue Sitzung
 *   GET  /karte                Stand: Stempelkarten, Gutscheine, Verlauf, QR-Schlüssel
 *   GET  /bestellungen         eigene Bestellungen mit Status
 *   POST /bestellungen         Vorbestellung; 10 je Stunde und Karte, 20 je Stunde
 *                              und IP, höchstens 3 offene je Karte (409) und 30
 *                              offene insgesamt (429)
 *   Buchen kann die App **nicht** - dafür gibt es hier keinen Endpunkt.
 *
 * früher der `kind`-Teil von `kunden-app.routes.ts` (seit T3b gelöscht); Theke/Inhaber
 * liegen in `kundenkarten.routes.ts`.
 * Die Routen (Bremsen, Antwortformen, Fehlertexte) stehen nur hier; was
 * gespeichert wird, entscheidet der Store. Diese Datei kennt weder Modelle
 * noch Dienste der Box.
 */
import { Request, Response, Router } from 'express'
import rateLimit, { ipKeyGenerator } from 'express-rate-limit'

import { asyncHandler } from '../auth/middleware'
import type {
  ExternAuthService,
  IssuedExternSession,
} from '../services/extern-auth.service'
import { sendError } from '../utils/http-error'
import { isFailure } from '../utils/result'
import type { Result } from '../utils/result'
import type { ExternKindModule } from './extern.routes'

/** Die Ansicht einer Karte (`composeStand` plus Nummer und QR-Schlüssel). */
export interface KundenStandDto {
  kartennummer: string
  qrSchluessel: string
  karten: unknown[]
  gutscheine: unknown[]
  verlauf: unknown[]
  stand: string
}

/** Eine Bestellung, wie die App sie sieht. */
export interface AppOrderDto {
  id: number
  reference: string
  status: 'eingegangen' | 'rueckfrage' | 'bestaetigt' | 'abgelehnt'
  eingegangenAm: string
  positionen: Array<{ name: string; menge: number }>
  abholtag: string | null
  abholzeit: string | null
  summe: number | null
  rueckfrage: string | null
  bestaetigt: {
    abholtag: string
    abholzeit: string | null
    storniert: boolean
  } | null
}

/**
 * Speicher der Kontoart `kunde` (Design §1.2). Der Store setzt die Sitzung
 * mit dem übergebenen `ExternAuthService` selbst (Transaktion, Anmeldung).
 */
export interface KundeStore {
  register(): Promise<
    Result<{
      kartennummer: string
      geheimnis: string
      qrSchluessel: string
      sitzung: IssuedExternSession
    }>
  >
  login(body: unknown): Promise<
    Result<{
      kartennummer: string
      qrSchluessel: string
      sitzung: IssuedExternSession
    }>
  >
  stand(kartenId: number): Promise<Result<KundenStandDto>>
  bestellungen(kartenId: number): Promise<AppOrderDto[]>
  /** Prüft selbst mit `validateAppOrder`. */
  bestellen(
    kartenId: number,
    body: unknown
  ): Promise<Result<{ id: number; reference: string; created: boolean }>>
  isActive(kartenId: number): Promise<boolean>
}

export interface ExternKundeOptions {
  /** Der Store, gebaut mit dem Sitzungsdienst der Kontoart. */
  store: (auth: ExternAuthService) => KundeStore
  /** Limits (Tests). */
  limits?: {
    registerPerHour?: number
    loginPer15Min?: number
    ordersPerHour?: number
    ordersPerHourIp?: number
  }
}

function send<T>(res: Response, result: Result<T>, status?: number): void {
  if (isFailure(result)) {
    sendError(res, result.status, result.error, result.message, result.extra)
    return
  }
  res.status(status ?? result.status).json({ success: true, data: result.data })
}

function limiter(
  windowMs: number,
  limit: number,
  keyOf: (req: Request) => string,
  message: string
) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: keyOf,
    handler: (_req, res) => {
      sendError(res, 429, 'too_many_requests', message)
    },
  })
}

const ipKey = (prefix: string) => (req: Request) =>
  `${prefix}:${ipKeyGenerator(req.ip ?? 'x')}`

/** Fabrik für `createExternModule({ kinds: { kunde: … } })`. */
export function createExternKunde(options: ExternKundeOptions) {
  const limits = options.limits ?? {}
  return (auth: ExternAuthService): ExternKindModule => {
    const store = options.store(auth)
    const open = Router()
    open.post(
      '/karte',
      limiter(
        60 * 60 * 1000,
        limits.registerPerHour ?? 10,
        ipKey('kunde-karte'),
        'Zu viele neue Karten von diesem Anschluss. Bitte später noch einmal.'
      ),
      asyncHandler(async (_req, res) => {
        send(res, await store.register())
      })
    )
    open.post(
      '/anmelden',
      limiter(
        15 * 60 * 1000,
        limits.loginPer15Min ?? 20,
        ipKey('kunde-anmelden'),
        'Zu viele Versuche. Bitte in einer Viertelstunde noch einmal.'
      ),
      asyncHandler(async (req, res) => {
        send(res, await store.login(req.body))
      })
    )

    const closed = Router()
    closed.get(
      '/karte',
      asyncHandler(async (req, res) => {
        send(res, await store.stand(req.extern!.accountId))
      })
    )
    closed.get(
      '/bestellungen',
      asyncHandler(async (req, res) => {
        const data = await store.bestellungen(req.extern!.accountId)
        res.json({ success: true, data, count: data.length })
      })
    )
    closed.post(
      '/bestellungen',
      limiter(
        60 * 60 * 1000,
        limits.ordersPerHourIp ?? 20,
        ipKey('kunde-bestellung-ip'),
        'Zu viele Bestellungen von diesem Anschluss. Bitte rufen Sie uns an.'
      ),
      limiter(
        60 * 60 * 1000,
        limits.ordersPerHour ?? 10,
        (req) => `kunde-bestellung:${req.extern?.accountId ?? '?'}`,
        'Zu viele Bestellungen in kurzer Zeit. Bitte rufen Sie uns an.'
      ),
      asyncHandler(async (req, res) => {
        send(res, await store.bestellen(req.extern!.accountId, req.body))
      })
    )
    return {
      hooks: { isActive: (id) => store.isActive(id) },
      public: open,
      private: closed,
    }
  }
}
