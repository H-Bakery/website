/**
 * Beiträge (TASK-101) - Entwürfe für Social-Media-Kanäle, Freigabe durch
 * Menschen, Uploads aus der Backstube.
 *
 * Für den Marketing-Agenten (`/api/beitraege/agent`, vor dem Sitzungs-Guard):
 * `Authorization: Bearer <MARKETING_AGENT_TOKEN>`, kein Benutzer. Ohne Token
 * (oder unter 32 Zeichen) antwortet jeder Pfad 503 `not_configured`. Caddy
 * antwortet von außen 404; der Agent läuft auf derselben Box (Loopback).
 *   GET  /kontext             Tageskontext (Sortiment, Backzettel, Öffnungszeiten, Aktionen)
 *   GET  /anlaesse            offene Anlässe (neue Uploads, Ausverkauf-Meldungen)
 *   GET  /entwuerfe           eigene Entwürfe der letzten 14 Tage
 *   POST /entwuerfe           Entwurf anlegen { art, texte, kanaele?, medien?, geplantFuer?, anlassId?, titel? }
 *   GET  /medien/:id          Mediendatei
 * Der Agent kann **nichts freigeben, ändern oder verwerfen**: dafür gibt es
 * hier keinen Pfad.
 *
 * Hinter der Anmeldung (`/api/beitraege`):
 *   GET  /?ansicht=heute|geplant|erledigt   verkauf, backstube
 *   GET  /einstellungen                     verkauf, backstube   (inkl. `darfFreigeben`)
 *   PUT  /einstellungen                     nur inhaber
 *   GET  /anlaesse                          verkauf, backstube
 *   POST /medien?art=&notiz=                Rohdaten (JPEG/PNG/WebP/MP4/MOV), verkauf, backstube
 *   GET  /medien/:id                        verkauf, backstube
 *   POST /ausverkauf                        nur verkauf (und inhaber)
 *   GET  /:id                               verkauf, backstube
 *   PATCH /:id                              Text/Zeit/Kanäle ändern - Freigabe-Rollen
 *   POST /:id/geteilt { kanal }             „von Hand geteilt“ (z. B. WhatsApp-Status) - Freigabe-Rollen
 *   POST /:id/freigeben | /zurueckziehen | /verwerfen | /erneut   - Freigabe-Rollen
 * Fehler immer über `sendError` (`error` + deutsche `message`).
 */
import * as fs from 'fs'

import express, { NextFunction, Request, Response, Router } from 'express'

import { asyncHandler, bearerToken, requireRole } from '../auth/middleware'
import { BeitraegeService } from '../services/beitraege.service'
import { isFailure } from '../services/preorders.service'
import type { Result } from '../services/preorders.service'
import { sendError } from '../utils/http-error'
import { MIN_TOKEN_LENGTH, tokenMatches } from './eingang.routes'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const core = require('../services/beitraege.core')

const READ_ROLES = ['verkauf', 'backstube'] as const

export interface BeitraegeRouterOptions {
  /** Token des Agenten. Ohne Angabe: `MARKETING_AGENT_TOKEN` (bei jeder Anfrage neu gelesen). */
  token?: string | null
}

export interface BeitraegeRouters {
  /** `/api/beitraege/agent` - vor dem Sitzungs-Guard einhängen. */
  agent: Router
  /** Rest unter `/api/beitraege` - hinter dem Guard einhängen. */
  api: Router
  service: BeitraegeService
}

function fail(res: Response, result: Result<unknown>): boolean {
  if (!isFailure(result)) return false
  sendError(res, result.status, result.error, result.message, result.extra)
  return true
}

let warnedShortToken = false

function configuredToken(options: BeitraegeRouterOptions): string | null {
  const raw =
    'token' in options ? options.token : process.env['MARKETING_AGENT_TOKEN']
  const token = typeof raw === 'string' ? raw.trim() : ''
  if (token === '') return null
  if (token.length < MIN_TOKEN_LENGTH) {
    if (!warnedShortToken) {
      warnedShortToken = true
      console.warn(
        `[WARN] [beitraege] MARKETING_AGENT_TOKEN ist kürzer als ${MIN_TOKEN_LENGTH} Zeichen und wird nicht verwendet - die Agent-Schnittstelle bleibt aus.`
      )
    }
    return null
  }
  return token
}

/** Bis 100 MB roh; Bilder prüft der Dienst auf 15 MB. */
const rawMedia = express.raw({
  type: Object.keys(core.MEDIEN_TYPEN),
  limit: core.LIMITS.videoBytes + 1024,
  inflate: false,
})

function sendFile(
  res: Response,
  file: { path: string; mime: string; size: number }
) {
  res.setHeader('Content-Type', file.mime)
  res.setHeader('Content-Length', String(file.size))
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Disposition', 'inline')
  res.setHeader('Cache-Control', 'private, max-age=3600')
  const stream = fs.createReadStream(file.path)
  stream.on('error', () => {
    if (!res.headersSent) {
      sendError(res, 404, 'not_found', 'Die Datei des Mediums fehlt.')
    } else {
      res.destroy()
    }
  })
  stream.pipe(res)
}

export function createBeitraegeRouters(
  service: BeitraegeService,
  options: BeitraegeRouterOptions = {}
): BeitraegeRouters {
  // ---------------------------------------------------------------- Agent
  const agent = Router()
  const requireAgent = (req: Request, res: Response, next: NextFunction) => {
    const expected = configuredToken(options)
    if (!expected) {
      sendError(
        res,
        503,
        'not_configured',
        'Die Agent-Schnittstelle ist nicht eingerichtet (MARKETING_AGENT_TOKEN fehlt oder ist zu kurz).'
      )
      return
    }
    const given = bearerToken(req)
    if (!given || !tokenMatches(given, expected)) {
      sendError(res, 401, 'unauthorized', 'Das Token ist ungültig.')
      return
    }
    next()
  }
  agent.use(requireAgent)
  agent.get(
    '/kontext',
    asyncHandler(async (_req, res) => {
      const result = await service.dayContext()
      if (fail(res, result) || !result.ok) return
      res.json({ success: true, data: result.data })
    })
  )
  agent.get(
    '/anlaesse',
    asyncHandler(async (_req, res) => {
      const result = await service.openOccasions()
      if (fail(res, result) || !result.ok) return
      res.json({ success: true, data: result.data, count: result.data.length })
    })
  )
  agent.get(
    '/entwuerfe',
    asyncHandler(async (_req, res) => {
      const result = await service.agentDrafts()
      if (fail(res, result) || !result.ok) return
      res.json({ success: true, data: result.data, count: result.data.length })
    })
  )
  agent.post(
    '/entwuerfe',
    asyncHandler(async (req, res) => {
      const result = await service.createDraft(req.body)
      if (fail(res, result) || !result.ok) return
      res.status(201).json({ success: true, data: result.data })
    })
  )
  agent.get(
    '/medien/:id',
    asyncHandler(async (req, res) => {
      const result = await service.mediumFile(req.params['id'])
      if (fail(res, result) || !result.ok) return
      sendFile(res, result.data)
    })
  )

  // Alles andere unter /agent gibt es nicht (404, nicht der Sitzungs-Guard).
  agent.use((_req, res) => {
    sendError(res, 404, 'not_found', 'Unbekannter Endpunkt.')
  })

  // ------------------------------------------------------------ Verwaltung
  const api = Router()
  api.get(
    '/',
    requireRole(...READ_ROLES),
    asyncHandler(async (req, res) => {
      const result = await service.list(req.query['ansicht'])
      if (fail(res, result) || !result.ok) return
      res.json({ success: true, data: result.data, count: result.data.length })
    })
  )
  api.get(
    '/einstellungen',
    requireRole(...READ_ROLES),
    asyncHandler(async (req, res) => {
      const result = await service.settings(req.user?.role ?? '')
      if (fail(res, result) || !result.ok) return
      res.json({ success: true, data: result.data })
    })
  )
  api.put(
    '/einstellungen',
    requireRole('inhaber'),
    asyncHandler(async (req, res) => {
      const result = await service.saveSettings(req.body, req)
      if (fail(res, result) || !result.ok) return
      res.json({ success: true, data: result.data })
    })
  )
  api.get(
    '/anlaesse',
    requireRole(...READ_ROLES),
    asyncHandler(async (_req, res) => {
      const result = await service.openOccasions()
      if (fail(res, result) || !result.ok) return
      res.json({ success: true, data: result.data, count: result.data.length })
    })
  )
  api.post(
    '/medien',
    // erst die Rolle, dann der (große) Rumpf
    requireRole(...READ_ROLES),
    rawMedia,
    asyncHandler(async (req, res) => {
      const result = await service.uploadMedium(
        req.body,
        { art: req.query['art'], notiz: req.query['notiz'] },
        req
      )
      if (fail(res, result) || !result.ok) return
      res.status(201).json({ success: true, data: result.data })
    })
  )
  api.get(
    '/medien/:id',
    requireRole(...READ_ROLES),
    asyncHandler(async (req, res) => {
      const result = await service.mediumFile(req.params['id'])
      if (fail(res, result) || !result.ok) return
      sendFile(res, result.data)
    })
  )
  api.post(
    '/ausverkauf',
    requireRole('verkauf'),
    asyncHandler(async (req, res) => {
      const result = await service.reportSoldOut(req.body, req)
      if (fail(res, result) || !result.ok) return
      res.status(201).json({ success: true, data: result.data })
    })
  )
  api.get(
    '/:id',
    requireRole(...READ_ROLES),
    asyncHandler(async (req, res) => {
      const result = await service.get(req.params['id'])
      if (fail(res, result) || !result.ok) return
      res.json({ success: true, data: result.data })
    })
  )
  api.patch(
    '/:id',
    requireRole(...READ_ROLES),
    asyncHandler(async (req, res) => {
      const result = await service.update(req.params['id'], req.body, req)
      if (fail(res, result) || !result.ok) return
      res.json({ success: true, data: result.data })
    })
  )
  api.post(
    '/:id/geteilt',
    requireRole(...READ_ROLES),
    asyncHandler(async (req, res) => {
      const result = await service.markShared(
        req.params['id'],
        req.body?.kanal,
        req
      )
      if (fail(res, result) || !result.ok) return
      res.json({ success: true, data: result.data })
    })
  )
  for (const action of [
    'freigeben',
    'zurueckziehen',
    'verwerfen',
    'erneut',
  ] as const) {
    api.post(
      `/:id/${action}`,
      requireRole(...READ_ROLES),
      asyncHandler(async (req, res) => {
        const result = await service.act(req.params['id'], action, req)
        if (fail(res, result) || !result.ok) return
        res.json({ success: true, data: result.data })
      })
    )
  }
  return { agent, api, service }
}
