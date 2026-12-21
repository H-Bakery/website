/**
 * Baut den geteilten extern-Router für die VM (TASK-111): Sitzungen in der
 * VM-Datenbank, Audit als Ereigniszähler, Kontoart `kunde` gegen den
 * `KundeStore` der VM, Medien-Links, `partner` → 503, CORS nur für die
 * Entwicklung.
 */
import { Router } from 'express'

import { createExternKunde } from '../routes/extern-kunde.routes'
import {
  createExternModule,
  ExternKindModule,
  ExternModule,
} from '../routes/extern.routes'
import { sendError } from '../utils/http-error'
import { VmContext, vmAudit } from './context'
import { createKundeStore } from './kunde.store'
import type { VmMedien } from './medien'

export interface VmExternOptions {
  jwtSecret: string
  medien: VmMedien
  devCors: string[] | true | null
  accessLog?: boolean
  limits?: {
    registerPerHour?: number
    loginPer15Min?: number
    ordersPerHour?: number
    ordersPerHourIp?: number
    ipMax?: number
    accountMax?: number
  }
}

/** Stufe 3 (Design §12): bis dahin antwortet das Partnerportal überall 503. */
function partnerNochNicht(): ExternKindModule {
  const router = Router()
  router.use((_req, res) => {
    sendError(
      res,
      503,
      'noch_nicht_verfuegbar',
      'Das Partnerportal ist hier noch nicht verfügbar.'
    )
  })
  return { hooks: { isActive: async () => false }, public: router }
}

/** Liest einen JSON-Snapshot der VM (`null`: noch keiner da). */
async function snapshot<T>(
  ctx: VmContext,
  art: 'sortiment' | 'zeiten'
): Promise<T | null> {
  const row = await ctx.models.VmSnapshot.findByPk(art)
  if (!row) return null
  try {
    return JSON.parse(row.datenJson) as T
  } catch {
    return null
  }
}

export function createExtern(
  ctx: VmContext,
  options: VmExternOptions
): ExternModule {
  const kunde = createExternKunde({
    store: (auth) => createKundeStore(ctx, auth),
    limits: options.limits,
  })
  return createExternModule({
    enabled: true,
    accessLog: options.accessLog,
    cors: options.devCors !== null,
    corsAnyOrigin: options.devCors === true,
    corsOrigins:
      options.devCors === true || options.devCors === null
        ? []
        : options.devCors,
    rateLimit: {
      ipMax: options.limits?.ipMax,
      accountMax: options.limits?.accountMax,
    },
    audit: vmAudit(ctx.ereignisse),
    auth: {
      secret: options.jwtSecret,
      now: () => ctx.now().getTime(),
      sequelize: () => ctx.sequelize,
      models: ctx.models,
    },
    medien: options.medien.router(),
    oeffentlich: {
      sortiment: async () => {
        const s = await snapshot<{ produkte: unknown[] }>(ctx, 'sortiment')
        if (!s) ctx.ereignisse.zaehle('nicht_bereit')
        return s ? s.produkte : null
      },
      oeffnungszeiten: async () => {
        const z = await snapshot<{
          zeiten: Record<string, unknown>
          quelle: string
          abholtage?: Record<string, unknown>
        }>(ctx, 'zeiten')
        if (!z) ctx.ereignisse.zaehle('nicht_bereit')
        return z
          ? { zeiten: z.zeiten, quelle: z.quelle, abholtage: z.abholtage }
          : null
      },
    },
    kinds: { kunde, partner: partnerNochNicht },
  })
}
