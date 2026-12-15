/**
 * Assistent in der Verwaltung (TASK-096) - `/api/assistent`.
 *
 * Nur die Rolle `inhaber` mit persönlicher Sitzung (alle Pfade, 403 sonst).
 *
 *   GET  /status            { aktiv, erreichbar, beschaeftigt, zaehler }  (ohne Geheimnisse)
 *   POST /chat              { messages: [{ role, content }] } → Server-Sent Events:
 *                           status | text | quellen | vorschlaege | fehler | ende
 *                           404 `assistent_aus` (kein Modell eingerichtet), 409
 *                           `assistent_busy` (läuft schon eine Frage), 429
 *                           `rate_limited`, 400 `invalid_body`
 *   POST /sprung            zählt einen angeklickten Sprungknopf (204)
 *
 * Deterministische Endpunkte (hier rechnet der Code, nie das Modell; sie
 * laufen auch ohne Modell):
 *   GET  /zeitraum?zeitraum=|datum=|tag_monat=             Alias → von/bis
 *   GET  /tagesuebersicht?zeitraum=|datum=|tag_monat=      ein Tag aus allen Quellen
 *   GET  /vergleich?metrik=&a_…=&b_…=|b_verschiebung=      Differenz und Prozent
 *
 * Die Werkzeuge des Modells lesen **nur** vorhandene GET-Endpunkte, im Loopback
 * mit dem Token des Nutzers - es gilt dieselbe Rollenprüfung wie im Browser.
 */
import { Request, Response, Router } from 'express'

import { requirePersonalSession, requireRole } from '../auth/middleware'
import {
  AssistentEvent,
  AssistentService,
  ERROR_TEXTS,
  validateHistory,
} from '../services/assistent.service'
import {
  createToolbox,
  DataResponse,
  DataSource,
  isAllowedPath,
  METRIKEN,
  tagesuebersicht,
  verschiebe,
  vergleichBerechnen,
} from '../services/assistent-tools'
import { LlmClient } from '../services/llm'
import { sendError } from '../utils/http-error'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const zeitraumCore = require('../services/assistent-zeitraum.core')

export interface AssistentRouterOptions {
  /** Das Modell (Tests: Mock); sonst die Umgebung `LLM_*`. */
  llm?: LlmClient
  /** Heute als JJJJ-MM-TT (Berlin), Tests setzen es fest. */
  today?: string | (() => string)
  /** Basis der Loopback-Aufrufe (Tests); sonst `127.0.0.1:<Port dieser Anfrage>`. */
  baseUrl?: string
  /** Eine Zeile je Lauf, ohne Inhalt; Tests fangen sie ab. */
  log?: (line: string) => void
}

export interface AssistentRouter {
  router: Router
  service: AssistentService
}

const LOOPBACK_TIMEOUT_MS = 15_000
const MAX_BODY_CHARS = 2_000_000
const HEARTBEAT_MS = 10_000

function berlinToday(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(
    new Date()
  )
}

function todayFn(option: AssistentRouterOptions['today']): () => string {
  if (typeof option === 'function') return option
  if (typeof option === 'string') return () => option
  return berlinToday
}

/** Liest die API im Loopback mit dem Token des Nutzers. */
export function loopbackData(req: Request, baseUrl?: string): DataSource {
  const port = req.socket?.localPort
  const base = baseUrl ?? `http://127.0.0.1:${port}`
  const authorization = req.headers.authorization ?? ''
  return {
    async get(path, signal): Promise<DataResponse> {
      // Letzte Sperre, auch wenn ein Werkzeug je einen falschen Pfad bauen würde.
      if (!isAllowedPath(path)) return { status: 403, body: null }
      const timeout = AbortSignal.timeout(LOOPBACK_TIMEOUT_MS)
      const response = await fetch(`${base}${path}`, {
        method: 'GET',
        headers: { Authorization: authorization, Accept: 'application/json' },
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      })
      const text = await response.text()
      if (text.length > MAX_BODY_CHARS) return { status: 502, body: null }
      let body: unknown = null
      try {
        body = JSON.parse(text)
      } catch {
        body = null
      }
      return { status: response.status, body }
    },
  }
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function timeSpec(query: Record<string, unknown>, prefix = '') {
  return {
    zeitraum: str(query[`${prefix}zeitraum`]),
    datum: str(query[`${prefix}datum`]),
    tag_monat: str(query[`${prefix}tag_monat`]),
  }
}

export function createAssistentRouter(
  options: AssistentRouterOptions = {}
): AssistentRouter {
  const llm = options.llm ?? new LlmClient()
  const today = todayFn(options.today)
  const service = new AssistentService({ llm, today, log: options.log })
  const router = Router()

  router.use(requireRole('inhaber'), requirePersonalSession)

  router.get('/status', async (_req, res) => {
    const aktiv = service.configured()
    const erreichbar = aktiv ? await service.reachable() : null
    res.json({
      success: true,
      data: {
        aktiv,
        erreichbar,
        beschaeftigt: service.isBusy(),
        zaehler: service.counters(),
      },
    })
  })

  router.post('/sprung', (_req, res) => {
    service.countJump()
    res.status(204).end()
  })

  // --- deterministische Endpunkte -----------------------------------------

  router.get('/zeitraum', (req, res) => {
    const result = zeitraumCore.resolveZeitraum(
      timeSpec(req.query as Record<string, unknown>),
      today()
    )
    if (!result.ok) {
      sendError(res, 400, `invalid_${result.reason}`, result.message)
      return
    }
    res.json({ success: true, data: { ...result, ok: undefined } })
  })

  router.get('/tagesuebersicht', async (req, res, next) => {
    try {
      const spec = timeSpec(req.query as Record<string, unknown>)
      const result = zeitraumCore.resolveZeitraum(
        spec.zeitraum || spec.datum || spec.tag_monat
          ? spec
          : { zeitraum: 'heute' },
        today()
      )
      if (!result.ok || result.tage !== 1) {
        sendError(
          res,
          400,
          'invalid_zeitraum',
          result.ok ? 'Bitte genau einen Tag angeben.' : result.message
        )
        return
      }
      const data = await tagesuebersicht(
        { data: loopbackData(req, options.baseUrl), today: today() },
        result.von
      )
      res.json({ success: true, data })
    } catch (error) {
      next(error)
    }
  })

  router.get('/vergleich', async (req, res, next) => {
    try {
      const query = req.query as Record<string, unknown>
      const metrik = str(query['metrik'])
      if (!metrik || !(METRIKEN as readonly string[]).includes(metrik)) {
        sendError(
          res,
          400,
          'invalid_metrik',
          `Bitte "metrik" angeben: ${METRIKEN.join(', ')}.`
        )
        return
      }
      const a = zeitraumCore.resolveZeitraum(timeSpec(query, 'a_'), today())
      if (!a.ok) {
        sendError(res, 400, `invalid_a_${a.reason}`, `a: ${a.message}`)
        return
      }
      const shift = str(query['b_verschiebung'])
      let b: { von: string; bis: string; beschreibung: string } | null = null
      if (shift) {
        const moved = verschiebe(a, shift)
        if (!moved) {
          sendError(
            res,
            400,
            'invalid_verschiebung',
            'b: unbekannte Verschiebung.'
          )
          return
        }
        b = {
          ...moved,
          beschreibung: zeitraumCore.describe
            ? zeitraumCore.describe(moved.von, moved.bis)
            : `${zeitraumCore.germanDate(
                moved.von
              )} bis ${zeitraumCore.germanDate(moved.bis)}`,
        }
      } else {
        const r = zeitraumCore.resolveZeitraum(timeSpec(query, 'b_'), today())
        if (!r.ok) {
          sendError(res, 400, `invalid_b_${r.reason}`, `b: ${r.message}`)
          return
        }
        b = r
      }
      const out = await vergleichBerechnen(
        { data: loopbackData(req, options.baseUrl), today: today() },
        metrik as (typeof METRIKEN)[number],
        a,
        b
      )
      if (!out.ok) {
        sendError(
          res,
          502,
          'upstream',
          'Die Daten konnten nicht gelesen werden.'
        )
        return
      }
      res.json({ success: true, data: out.ergebnis })
    } catch (error) {
      next(error)
    }
  })

  // --- Chat (SSE) -----------------------------------------------------------

  router.post('/chat', async (req: Request, res: Response) => {
    if (!service.configured()) {
      sendError(
        res,
        404,
        'assistent_aus',
        'Der Assistent ist nicht eingerichtet.'
      )
      return
    }
    const checked = validateHistory(
      (req.body as { messages?: unknown })?.messages
    )
    if (!checked.messages) {
      sendError(
        res,
        400,
        'invalid_body',
        checked.message ?? 'Ungültige Anfrage.'
      )
      return
    }
    if (service.isBusy()) {
      sendError(
        res,
        409,
        'assistent_busy',
        'Der Assistent beantwortet gerade eine andere Frage. Bitte versuche es in einem Moment noch einmal.'
      )
      return
    }
    const userId = req.user?.id ?? 0
    if (!service.allowQuestion(userId)) {
      sendError(
        res,
        429,
        'rate_limited',
        'Das waren zu viele Fragen in kurzer Zeit. Bitte warte ein wenig.'
      )
      return
    }
    if (!service.tryAcquire()) {
      // zwischen Prüfung und Reservierung gibt es keinen await - nur zur Sicherheit
      sendError(
        res,
        409,
        'assistent_busy',
        'Der Assistent ist gerade beschäftigt.'
      )
      return
    }

    const controller = new AbortController()
    res.on('close', () => {
      if (!res.writableFinished) controller.abort()
    })
    res.status(200)
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store, no-transform')
    res.setHeader('Connection', 'keep-alive')
    // Caddy/nginx: nicht zwischenspeichern, sonst kommt der Strom erst am Ende.
    res.setHeader('X-Accel-Buffering', 'no')
    res.flushHeaders()
    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(': ping\n\n')
    }, HEARTBEAT_MS)

    const emit = (event: AssistentEvent) => {
      if (res.writableEnded || res.destroyed) return
      const { type, ...payload } = event
      res.write(`event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`)
    }

    try {
      await service.run({
        userId,
        history: checked.messages,
        toolbox: createToolbox({
          data: loopbackData(req, options.baseUrl),
          today: today(),
        }),
        signal: controller.signal,
        emit,
      })
      emit({ type: 'ende' })
    } catch {
      // `service.run` wirft nicht; das hier fängt alles andere (Werkzeugkasten …),
      // damit nie eine unbehandelte Ablehnung entsteht und der Strom sauber endet.
      emit({ type: 'fehler', code: 'internal', message: ERROR_TEXTS.internal })
      emit({ type: 'ende' })
    } finally {
      clearInterval(heartbeat)
      service.release()
      if (!res.writableEnded) res.end()
    }
  })

  return { router, service }
}
