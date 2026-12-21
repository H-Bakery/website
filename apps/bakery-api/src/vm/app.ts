/**
 * `createVmApp()`: die öffentliche App auf der VM (TASK-111).
 *
 *   /api/extern/*     der geteilte Router (`routes/extern.routes.ts`) mit der
 *                     Kontoart `kunde` gegen die VM-Datenbank; `partner` → 503
 *   /api/sync/v1/*    was die Box aufruft (`sync.routes.ts`), nur mit Signatur
 *   /gesund           `{ ok, version }`, von außen nicht erreichbar (Caddy)
 *
 * **Die VM ruft nie nach außen.** Kein `fetch`, kein `http.request`; ein Test
 * überwacht das. Sie kennt keine Modelle, Dienste oder Konfiguration der Box
 * (der Build prüft das an der Liste der Quelldateien in `vm.js`).
 *
 * CORS macht allein Caddy: die App setzt **keine** `Access-Control-*`-Kopfzeilen
 * (außer mit `devCors`, nur Entwicklung ohne Caddy).
 *
 * Die Datenbank muss migriert sein (`runVmMigrations`, `vm.js --migrieren`).
 * Das Ergebnis ist eine Express-App; `app.locals['vm']` hält `VmHandle`.
 */
import { KeyObject } from 'crypto'
import express, { Application, ErrorRequestHandler, Router } from 'express'
import type { Sequelize } from 'sequelize'

import { createExtern } from './extern'
import { aufraeumen, AufraeumenErgebnis } from './aufraeumen'
import { createContext, VmContext, VmSettings } from './context'
import { initVmModels } from './db/models'
import { VmMedien } from './medien'
import { createSyncRouter } from './sync.routes'
import { sendError } from '../utils/http-error'

export interface VmAppOptions {
  /** Migrierte VM-Datenbank (`openVmDatabase` + `runVmMigrations`). */
  sequelize: Sequelize
  /** JWT-Geheimnis der VM (Text, mindestens 32 Zeichen). */
  jwtSecret: string
  /** Öffentliche Schlüssel der Box (`box.pub`, ggf. `box-neu.pub`). */
  boxKeys: () => KeyObject[]
  /** Privater Schlüssel der VM. */
  vmKey: KeyObject
  settings: VmSettings
  now?: () => Date
  /** Nur Entwicklung (kein Caddy davor): erlaubte Origins oder `true` (jede). */
  devCors?: string[] | true | null
  /** Zugriffsprotokoll `[extern] …` und `[sync] …` (Standard an). */
  accessLog?: boolean
  version?: string
  /** Limits (Tests). */
  limits?: {
    registerPerHour?: number
    loginPer15Min?: number
    ordersPerHour?: number
    ordersPerHourIp?: number
    ipMax?: number
    accountMax?: number
    signaturFehlerProMinute?: number
  }
}

export interface VmHandle {
  ctx: VmContext
  /** Ein Aufräumlauf (Löschfristen, §7). */
  aufraeumen: () => Promise<AufraeumenErgebnis>
  /** Nur die Medien (abgelaufene Links und Dateien), alle 5 Minuten. */
  medienAufraeumen: () => Promise<number>
}

export function createVmApp(options: VmAppOptions): Application {
  const models = initVmModels(options.sequelize)
  const ctx = createContext({
    sequelize: options.sequelize,
    models,
    settings: options.settings,
    now: options.now,
  })
  const medien = new VmMedien(ctx)
  const extern = createExtern(ctx, {
    jwtSecret: options.jwtSecret,
    medien,
    devCors: options.devCors ?? null,
    accessLog: options.accessLog,
    limits: options.limits,
  })
  const sync = createSyncRouter({
    ctx,
    auth: extern.auth,
    medien,
    boxKeys: options.boxKeys,
    vmKey: options.vmKey,
    signaturFehlerProMinute: options.limits?.signaturFehlerProMinute,
    log: options.accessLog === false ? () => undefined : undefined,
  })

  const app = express()
  app.disable('x-powered-by')
  app.set('etag', false)
  app.set('trust proxy', 'loopback')

  app.get('/gesund', async (_req, res) => {
    try {
      await options.sequelize.query('SELECT 1')
      await ctx.instanz()
      res.setHeader('Cache-Control', 'no-store')
      res.json({ ok: true, version: options.version ?? 'dev' })
    } catch {
      res.status(503).json({ ok: false })
    }
  })
  app.use('/api/extern', extern.router)
  app.use('/api/sync/v1', sync as Router)
  app.use((_req, res) => {
    sendError(res, 404, 'not_found', 'Nicht gefunden.')
  })
  const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
    if (res.headersSent) {
      next(error)
      return
    }
    console.error(
      `[vm] Fehler ${(error as Error | null)?.name ?? 'Error'} bei ${
        req.method
      }`
    )
    sendError(res, 500, 'internal_error', 'Interner Serverfehler.')
  }
  app.use(errorHandler)

  const handle: VmHandle = {
    ctx,
    aufraeumen: () => aufraeumen(ctx, { auth: extern.auth, medien }),
    medienAufraeumen: () => medien.aufraeumen(),
  }
  app.locals['vm'] = handle
  return app
}
