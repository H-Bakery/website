/**
 * TASK-073: reading the Zeiterfassung (contract v1, 1.0.0) against a mocked
 * Zeiterfassung (stubbed `fetch`, no real Pi): paging with cursor, abort and
 * resume, the error codes, version checks, `no-config`, the routes
 * `/api/dienstplan/zeiterfassung/status`, `/api/dienstplan/ist` and (TASK-090)
 * `/api/dienstplan/zeiterfassung/anwesend` incl. the refill of breaks, and that
 * the token never shows up in a log line, an answer or the audit log.
 * Fixtures: the copied contract vectors + synthetic additions; invented
 * people only.
 */
/* eslint-disable @typescript-eslint/no-var-requires */
import { once } from 'events'
import { createServer } from 'http'
import { QueryTypes } from 'sequelize'
import request from 'supertest'

import {
  ZeiterfassungSync,
  ZeiterfassungSyncOptions,
} from '../../src/services/zeiterfassung-sync.service'
import { bearer, createUser, login, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'

const {
  COVERAGE,
  loadVectors,
  page,
  session,
  SYNTHETIC,
} = require('../fixtures/zeiterfassung-v1')
/* eslint-enable @typescript-eslint/no-var-requires */

jest.setTimeout(30000)

const vectors = loadVectors()
const TOKEN = `ze_int_${'Zt3st'.repeat(8)}abc`
const URL_BASE = 'http://zeiterfassung.test:8080/api/integration/v1'
const NOW = new Date('2026-12-05T09:00:00Z')

type Answer =
  | { status: number; body: unknown }
  | { throw: 'network' }
  | { hang: true }
type Handler = (path: string, query: URLSearchParams) => Answer

interface Call {
  url: string
  path: string
  query: URLSearchParams
  authorization: string | null
}

let api: TestApp
let server: ReturnType<typeof createServer>
let owner: Record<string, string>
let ownerStation: Record<string, string>
const tokens: Record<string, Record<string, string>> = {}
let current: ZeiterfassungSync
let calls: Call[] = []
let handler: Handler
const logLines: string[] = []

/** The router talks to whatever sync the test set up last. */
const delegate = {
  status: () => current.status(),
  istMonth: (month: string) => current.istMonth(month),
  presence: () => current.presence(),
} as unknown as ZeiterfassungSync

const log = {
  info: (...a: unknown[]) => logLines.push(a.map(String).join(' ')),
  warn: (...a: unknown[]) => logLines.push(a.map(String).join(' ')),
}

const fakeFetch = jest.fn(
  async (input: unknown, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input))
    const path = url.pathname.replace('/api/integration/v1', '')
    const headers = (init?.headers ?? {}) as Record<string, string>
    calls.push({
      url: String(input),
      path,
      query: url.searchParams,
      authorization: headers['Authorization'] ?? null,
    })
    const answer = handler(path, url.searchParams)
    if ('throw' in answer) throw new TypeError('fetch failed')
    if ('hang' in answer) {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError'))
        )
      })
    }
    return new Response(JSON.stringify(answer.body), {
      status: answer.status,
      headers: { 'Content-Type': 'application/json' },
    })
  }
)

function sync(options: Partial<ZeiterfassungSyncOptions> = {}) {
  current = new ZeiterfassungSync({
    url: URL_BASE,
    token: TOKEN,
    fetch: fakeFetch as unknown as typeof fetch,
    now: () => NOW,
    log,
    timeoutMs: 200,
    ...options,
  })
  return current
}

const ok = (body: unknown): Answer => ({ status: 200, body })
const health = (): Answer => vectors['01-health'].response
const vector = (name: string): Answer => vectors[name].response

/** health + time-entries per `since` (`''` = first call). */
function serve(pages: Record<string, Answer>, healthAnswer = health()) {
  handler = (path, query) => {
    if (path === '/health') return healthAnswer
    if (path === '/time-entries') {
      const answer = pages[query.get('since') ?? '']
      if (answer) return answer
      return vector('04-time-entries-invalid-cursor')
    }
    return {
      status: 404,
      body: { success: false, error: 'not_found', message: 'x' },
    }
  }
}

async function rows(): Promise<Record<string, unknown>[]> {
  return api.sequelize.query('SELECT * FROM ze_work_sessions ORDER BY id', {
    type: QueryTypes.SELECT,
  })
}

async function state(): Promise<Record<string, unknown>> {
  const [row] = await api.sequelize.query<Record<string, unknown>>(
    'SELECT * FROM ze_sync_state WHERE id = 1',
    { type: QueryTypes.SELECT }
  )
  return row
}

const timeEntryCalls = () => calls.filter((c) => c.path === '/time-entries')

/** Second page after vector 02 (`since=c_Mg`): synthetic sessions. */
const PAGE_2 = page([session(), SYNTHETIC.overnight, SYNTHETIC.unmatched], {
  nextCursor: 'c_NDQ',
  hasMore: false,
})

beforeAll(async () => {
  api = await createTestApp({
    app: { dienstplan: { zeiterfassung: delegate, log: () => undefined } },
  })
  server = createServer(api.app)
  await once(server.listen(0, '127.0.0.1'), 'listening')
  const ownerUser = await createUser({
    username: 'test.inhaber',
    role: 'inhaber',
    pin: '4242',
  })
  owner = bearer((await login(api.app, 'test.inhaber')).token)
  for (const role of ['verkauf', 'backstube', 'fahrer'] as const) {
    tokens[role] = bearer(await sessionFor(api.app, `test.${role}`, role))
  }
  const station = await request(server)
    .post('/api/auth/stations')
    .set(owner)
    .send({ name: 'Laden-Tablet' })
  const pin = await request(server)
    .post('/api/auth/pin')
    .set('X-Station-Token', station.body.data.token)
    .send({ userId: ownerUser.id, pin: '4242' })
  ownerStation = bearer(pin.body.data.token)
  // Vera Beispiel is employee 7 (personRef "bakery-employee:7"), invented.
  await api.sequelize.query(
    `INSERT INTO employees (id, display_name, area, active, created_at, updated_at)
     VALUES (7, 'Vera Beispiel', 'backstube', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
  )
})

afterAll(async () => {
  if (server?.listening) await once(server.close(), 'close')
  await api.close()
})

beforeEach(async () => {
  calls = []
  logLines.length = 0
  fakeFetch.mockClear()
  await api.sequelize.query('DELETE FROM ze_work_sessions')
  await api.sequelize.query('DELETE FROM ze_sync_state')
  sync()
})

describe('ohne Konfiguration', () => {
  it('no-config: kein Netzwerkabruf, Ist no-data statt 0', async () => {
    const s = sync({ url: null, token: null })
    s.start()
    expect(await s.syncOnce()).toMatchObject({ ok: false, error: null })
    s.stop()
    expect(fakeFetch).not.toHaveBeenCalled()
    expect(logLines).toEqual([expect.stringContaining('nicht eingerichtet')])

    const status = await request(server)
      .get('/api/dienstplan/zeiterfassung/status')
      .set(owner)
    expect(status.status).toBe(200)
    expect(status.body.data).toMatchObject({
      status: 'no-config',
      error: null,
      lastSuccessAt: null,
      coverage: null,
      unmatchedPersons: { count: 0, personIds: [] },
    })
    const ist = await request(server)
      .get('/api/dienstplan/ist?monat=2026-11')
      .set(owner)
    expect(ist.status).toBe(200)
    expect(ist.body.data).toMatchObject({
      month: '2026-11',
      status: 'no-data',
      reason: 'no-config',
      employees: null,
    })
  })

  it('nur URL oder ungültiger Token → error bad_config, kein Request', async () => {
    for (const options of [
      { token: null },
      { token: 'falsch' },
      { url: 'ftp://zeit' },
    ]) {
      const s = sync(options)
      s.start()
      await s.syncOnce()
      s.stop()
      const res = await request(server)
        .get('/api/dienstplan/zeiterfassung/status')
        .set(owner)
      expect(res.body.data).toMatchObject({
        status: 'error',
        error: 'bad_config',
      })
    }
    expect(fakeFetch).not.toHaveBeenCalled()
  })
})

describe('Abruf', () => {
  it('folgt hasMore/nextCursor, speichert Seite, Cursor und coverage', async () => {
    serve({
      '': vector('02-time-entries-first-page'),
      c_Mg: ok(PAGE_2),
    })
    expect(await current.syncOnce()).toEqual({
      ok: true,
      error: null,
      pages: 2,
      sessions: 5,
    })
    expect(calls.map((c) => c.path)).toEqual([
      '/health',
      '/time-entries',
      '/time-entries',
    ])
    expect(calls[0].authorization).toBeNull()
    for (const c of timeEntryCalls()) {
      expect(c.authorization).toBe(`Bearer ${TOKEN}`)
      expect(c.query.get('limit')).toBe('500')
      expect(c.query.has('from')).toBe(false)
    }
    expect(timeEntryCalls()[0].query.has('since')).toBe(false)
    expect(timeEntryCalls()[1].query.get('since')).toBe('c_Mg')
    expect(await state()).toMatchObject({
      cursor: 'c_NDQ',
      coverage_from: COVERAGE.from,
      coverage_to: COVERAGE.to,
      last_error: null,
      last_success_at: NOW.toISOString(),
    })
    const stored = await rows()
    expect(stored).toHaveLength(5)
    const overnight = stored.find((r) => r['id'] === 'ws_syn_3')
    expect(overnight).toMatchObject({
      work_date: '2026-11-29',
      employee_id: 7,
      warning_codes: '["PAUSE_ZU_KURZ"]',
    })

    // The next round starts at the stored cursor.
    calls = []
    serve({ c_NDQ: ok(page([], { nextCursor: 'c_NDQ' })) })
    expect(await current.syncOnce()).toMatchObject({ ok: true, pages: 1 })
    expect(timeEntryCalls()[0].query.get('since')).toBe('c_NDQ')
    // /health only once per process
    expect(calls.map((c) => c.path)).toEqual(['/time-entries'])
  })

  it('Abbruch nach Seite 1: Cursor bleibt, die nächste Runde setzt dort fort, keine Doppel', async () => {
    serve({
      '': vector('02-time-entries-first-page'),
      c_Mg: { throw: 'network' },
    })
    expect(await current.syncOnce()).toMatchObject({
      ok: false,
      error: 'network',
      pages: 1,
    })
    expect(await state()).toMatchObject({
      cursor: 'c_Mg',
      last_error: 'network',
      last_success_at: null,
      failing_since: NOW.toISOString(),
    })
    expect(await rows()).toHaveLength(2)

    calls = []
    serve({ '': vector('02-time-entries-first-page'), c_Mg: ok(PAGE_2) })
    expect(await current.syncOnce()).toMatchObject({ ok: true, pages: 1 })
    expect(timeEntryCalls()[0].query.get('since')).toBe('c_Mg')
    expect(await rows()).toHaveLength(5)
    expect(await state()).toMatchObject({
      cursor: 'c_NDQ',
      last_error: null,
      failing_since: null,
    })
  })

  it('invalid_cursor (400): Cursor verwerfen, von vorn lesen, keine Doppel', async () => {
    serve({ '': vector('02-time-entries-first-page'), c_Mg: ok(PAGE_2) })
    await current.syncOnce()
    expect(await rows()).toHaveLength(5)

    calls = []
    // The Zeiterfassung was restored: it no longer knows c_NDQ.
    serve({ '': ok(PAGE_2) })
    expect(await current.syncOnce()).toMatchObject({ ok: true, error: null })
    expect(timeEntryCalls().map((c) => c.query.get('since'))).toEqual([
      'c_NDQ',
      null,
    ])
    expect(await rows()).toHaveLength(5)
    expect(await state()).toMatchObject({ cursor: 'c_NDQ', last_error: null })
  })

  it('invalid_cursor auch nach dem Neustart → error, kein Endlos-Neustart', async () => {
    serve({ '': ok(PAGE_2) })
    await current.syncOnce()
    calls = []
    serve({}) // every call answers invalid_cursor
    expect(await current.syncOnce()).toMatchObject({
      ok: false,
      error: 'invalid_cursor',
    })
    expect(timeEntryCalls()).toHaveLength(2)
  })

  it('bad_request (400): error, Cursor bleibt, kein Neustart', async () => {
    serve({ '': ok(PAGE_2) })
    await current.syncOnce()
    calls = []
    serve({ c_NDQ: { status: 400, body: SYNTHETIC.errors.bad_request } })
    expect(await current.syncOnce()).toMatchObject({ error: 'bad_request' })
    expect(timeEntryCalls()).toHaveLength(1)
    expect(await state()).toMatchObject({
      cursor: 'c_NDQ',
      last_error: 'bad_request',
    })
    expect(await rows()).toHaveLength(3)
  })

  it.each([
    ['unauthorized', vector('12-unauthorized')],
    ['unauthorized', vector('13-wrong-token')],
    ['forbidden', vector('14-forbidden-scope')],
    ['forbidden', vector('15-forbidden-network')],
    ['rate_limited', { status: 429, body: SYNTHETIC.errors.rate_limited }],
    ['internal', { status: 500, body: SYNTHETIC.errors.internal }],
    ['internal', { status: 502, body: 'Bad Gateway' }],
    ['timeout', { hang: true }],
    ['network', { throw: 'network' }],
  ] as [string, Answer][])(
    '%s: Status error, Daten und Cursor bleiben',
    async (code, answer) => {
      serve({ '': ok(PAGE_2) })
      await current.syncOnce()
      serve({ c_NDQ: answer })
      expect(await current.syncOnce()).toMatchObject({ ok: false, error: code })
      expect(await state()).toMatchObject({
        cursor: 'c_NDQ',
        last_error: code,
        last_success_at: NOW.toISOString(),
      })
      expect(await rows()).toHaveLength(3)
      const res = await request(server)
        .get('/api/dienstplan/zeiterfassung/status')
        .set(owner)
      expect(res.body.data).toMatchObject({
        status: 'error',
        error: code,
        message: expect.any(String),
        lastSuccessAt: NOW.toISOString(),
      })
      // The other side's German text is never passed on.
      const theirs = (answer as { body?: { message?: string } }).body?.message
      if (theirs) expect(JSON.stringify(res.body)).not.toContain(theirs)
    }
  )

  it('fremde Hauptversion (zeiterfassung-zeiten/v2): nichts übernommen', async () => {
    serve({
      '': ok(page([session()], { schema: 'zeiterfassung-zeiten/v2' })),
    })
    expect(await current.syncOnce()).toMatchObject({
      error: 'unsupported_version',
    })
    expect(await rows()).toHaveLength(0)
    expect(await state()).toMatchObject({ cursor: null })
    const res = await request(server)
      .get('/api/dienstplan/zeiterfassung/status')
      .set(owner)
    expect(res.body.data.message).toBe('Unbekannte Version der Zeiterfassung.')
  })

  it('/health mit Vertrag 2.x: abgelehnt, keine Zeiten abgerufen', async () => {
    const body = vectors['01-health'].response.body
    serve(
      { '': ok(PAGE_2) },
      ok({ ...body, data: { ...body.data, contract: '2.0.0' } })
    )
    expect(await current.syncOnce()).toMatchObject({
      error: 'unsupported_version',
    })
    expect(timeEntryCalls()).toHaveLength(0)
  })

  it('ungültiger Eintrag in einer Seite: ganze Seite verworfen', async () => {
    serve({
      '': ok(page([session(), session({ id: 'ws_x', status: 'pausiert' })])),
    })
    expect(await current.syncOnce()).toMatchObject({
      error: 'invalid_response',
    })
    expect(await rows()).toHaveLength(0)
  })

  it('Revision 2 ersetzt, deleted entfernt (Grabstein), alte Revision holt nichts zurück', async () => {
    serve({
      '': ok(
        page([session(), SYNTHETIC.deletedRev1], {
          nextCursor: 'c_1',
          hasMore: true,
        })
      ),
      c_1: ok(
        page([SYNTHETIC.revision2, SYNTHETIC.deleted], { nextCursor: 'c_2' })
      ),
    })
    await current.syncOnce()
    serve({
      c_2: ok(page([session(), SYNTHETIC.deletedRev1], { nextCursor: 'c_3' })),
    })
    await current.syncOnce()
    const stored = await rows()
    expect(stored.map((r) => [r['id'], r['revision'], r['deleted']])).toEqual([
      ['ws_syn_1', 2, 0],
      ['ws_syn_2', 2, 1],
    ])
    expect(stored[0]).toMatchObject({ net_minutes: 510, corrected: 1 })
    const ist = await request(server)
      .get('/api/dienstplan/ist?monat=2026-12')
      .set(owner)
    const ids = ist.body.data.employees.flatMap(
      (e: { days: { sessions: { id: string }[] }[] }) =>
        e.days.flatMap((d) => d.sessions.map((s) => s.id))
    )
    expect(ids).toEqual(['ws_syn_1'])
  })

  it('löscht Sitzungen, die älter als zwei Jahre sind', async () => {
    serve({
      '': ok(
        page([
          session(),
          session({
            id: 'ws_alt',
            workDate: '2024-11-30',
            startAt: '2024-11-30T03:00:00+01:00',
            endAt: '2024-11-30T11:30:00+01:00',
          }),
        ])
      ),
    })
    await current.syncOnce()
    expect((await rows()).map((r) => r['id'])).toEqual(['ws_syn_1'])
  })

  it('eine laufende Runde wird nicht verdoppelt', async () => {
    serve({ '': ok(PAGE_2) })
    const [a, b] = await Promise.all([current.syncOnce(), current.syncOnce()])
    expect(a).toBe(b)
    expect(timeEntryCalls()).toHaveLength(1)
  })
})

describe('Pausen (TASK-090)', () => {
  it('speichert die Pausen je Sitzung als JSON', async () => {
    serve({ '': ok(PAGE_2) })
    await current.syncOnce()
    const stored = await rows()
    expect(stored.find((r) => r['id'] === 'ws_syn_1')?.['breaks']).toBe(
      JSON.stringify([
        {
          startAt: '2026-12-03T07:00:00+01:00',
          endAt: '2026-12-03T07:30:00+01:00',
        },
      ])
    )
    expect(stored.find((r) => r['id'] === 'ws_syn_3')?.['breaks']).toBe('[]')
  })

  it('Nachfüllen: Lesestand zurückgesetzt, dieselbe Revision füllt fehlende Pausen, Grabsteine bleiben', async () => {
    serve({
      '': ok(page([session(), SYNTHETIC.deleted], { nextCursor: 'c_1' })),
    })
    await current.syncOnce()
    // Stand vor TASK-090: keine Pausen gespeichert; die Migration setzt den
    // Lesestand zurück.
    await api.sequelize.query('UPDATE ze_work_sessions SET breaks = NULL')
    await api.sequelize.query('UPDATE ze_sync_state SET cursor = NULL')
    calls = []
    serve({
      '': ok(page([session(), SYNTHETIC.deletedRev1], { nextCursor: 'c_1' })),
    })
    expect(await current.syncOnce()).toMatchObject({ ok: true })
    expect(timeEntryCalls()[0].query.has('since')).toBe(false)
    const stored = await rows()
    expect(
      stored.map((r) => [r['id'], r['revision'], r['deleted'], r['breaks']])
    ).toEqual([
      [
        'ws_syn_1',
        1,
        0,
        JSON.stringify([
          {
            startAt: '2026-12-03T07:00:00+01:00',
            endAt: '2026-12-03T07:30:00+01:00',
          },
        ]),
      ],
      ['ws_syn_2', 2, 1, null],
    ])
    expect(await state()).toMatchObject({ cursor: 'c_1' })
  })
})

describe('GET /api/dienstplan/zeiterfassung/anwesend', () => {
  // 10:00 Berliner Zeit; Abruf jede Minute wie auf der Box
  let clock = NOW
  const POLL_MS = 60_000
  const anwesend = () =>
    request(server).get('/api/dienstplan/zeiterfassung/anwesend').set(owner)

  const LIVE = page(
    [
      SYNTHETIC.running,
      session({
        id: 'ws_syn_pause',
        personId: 'p_syn_lena',
        personRef: 'bakery-employee:7',
        workDate: '2026-12-05',
        startAt: '2026-12-05T05:02:00+01:00',
        endAt: null,
        status: 'laufend',
        breaks: [
          {
            startAt: '2026-12-05T07:00:00+01:00',
            endAt: '2026-12-05T07:15:00+01:00',
          },
          { startAt: '2026-12-05T09:30:00+01:00', endAt: null },
        ],
        breakMinutes: 15,
        netMinutes: null,
      }),
      session({
        id: 'ws_syn_lang',
        personId: 'p_syn_nachtx7k2',
        personRef: null,
        workDate: '2026-12-04',
        startAt: '2026-12-04T19:30:00+01:00',
        endAt: null,
        status: 'laufend',
        breaks: [],
        breakMinutes: 0,
        netMinutes: null,
      }),
      session(),
    ],
    { nextCursor: 'c_live' }
  )

  beforeEach(() => {
    clock = NOW
    sync({ now: () => clock, pollMs: POLL_MS })
  })

  it('ohne Konfiguration: no-config, niemand, nichts gelesen', async () => {
    sync({ url: null, token: null, now: () => clock, pollMs: POLL_MS })
    const res = await anwesend()
    expect(res.status).toBe(200)
    expect(res.body.data).toEqual({
      status: 'no-config',
      error: null,
      message: null,
      stand: null,
      ageMinutes: null,
      stale: false,
      staleAt: null,
      pollMs: POLL_MS,
      now: NOW.toISOString(),
      thresholdMinutes: 720,
      people: [],
      unreadable: 0,
    })
    expect(calls).toHaveLength(0)
  })

  it('kaputte Konfiguration: error bad_config, die Lesekopie bleibt mit Stand sichtbar', async () => {
    serve({ '': ok(LIVE) })
    await current.syncOnce()
    clock = new Date(NOW.getTime() + 10 * POLL_MS)
    sync({ url: URL_BASE, token: 'kaputt', now: () => clock, pollMs: POLL_MS })
    const res = await anwesend()
    expect(res.body.data).toMatchObject({
      status: 'error',
      error: 'bad_config',
      stand: NOW.toISOString(),
      ageMinutes: 10,
      stale: true,
    })
    expect(res.body.data.people).toHaveLength(3)
  })

  it('vor dem ersten Abruf: pending, niemand', async () => {
    const res = await anwesend()
    expect(res.body.data).toMatchObject({
      status: 'pending',
      stand: null,
      stale: false,
      people: [],
    })
  })

  it('offene Sitzungen: anwesend, in Pause, Gehen vergessen?, ohne Zuordnung gekürzt', async () => {
    serve({ '': ok(LIVE) })
    await current.syncOnce()
    const res = await anwesend()
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.body.data).toMatchObject({
      status: 'ok',
      stand: NOW.toISOString(),
      ageMinutes: 0,
      stale: false,
      staleAt: new Date(NOW.getTime() + 3 * POLL_MS).toISOString(),
    })
    expect(res.body.data.people).toEqual([
      {
        sessionId: 'ws_syn_lang',
        employeeId: null,
        name: 'ohne Zuordnung',
        personKurz: '…x7k2',
        state: 'anwesend',
        since: '2026-12-04T19:30:00+01:00',
        startAt: '2026-12-04T19:30:00+01:00',
        breakSince: null,
        workedMinutes: 870,
        breakMinutes: 0,
        openMinutes: 870,
        breaksUnknown: false,
        forgotten: true,
      },
      expect.objectContaining({
        sessionId: 'ws_syn_4',
        name: 'Vera Beispiel',
        state: 'anwesend',
        since: '2026-12-05T03:00:00+01:00',
        workedMinutes: 420,
        forgotten: false,
      }),
      expect.objectContaining({
        sessionId: 'ws_syn_pause',
        employeeId: 7,
        state: 'in_pause',
        since: '2026-12-05T09:30:00+01:00',
        breakSince: '2026-12-05T09:30:00+01:00',
        workedMinutes: 298 - 15 - 30,
        breakMinutes: 45,
      }),
    ])
    expect(JSON.stringify(res.body)).not.toContain('p_syn_nachtx7k2')
  })

  it('stale nach mehr als 3 Abrufintervallen; Fehler zeigt den deutschen Text und den letzten Stand', async () => {
    serve({ '': ok(LIVE) })
    await current.syncOnce()
    clock = new Date(NOW.getTime() + 3 * POLL_MS)
    expect((await anwesend()).body.data).toMatchObject({
      stale: false,
      ageMinutes: 3,
    })
    clock = new Date(NOW.getTime() + 4 * POLL_MS)
    handler = () => ({ throw: 'network' })
    await current.syncOnce()
    const res = await anwesend()
    expect(res.body.data).toMatchObject({
      status: 'error',
      error: 'network',
      message: 'Die Zeiterfassung ist nicht erreichbar.',
      stand: NOW.toISOString(),
      ageMinutes: 4,
      stale: true,
      now: clock.toISOString(),
    })
    // Die Lesekopie bleibt sichtbar - mit dem Hinweis „veraltet“.
    expect(res.body.data.people).toHaveLength(3)
  })
})

describe('GET /api/dienstplan/ist', () => {
  it('Monat außerhalb von coverage → no-data, nie 0', async () => {
    serve({ '': ok(PAGE_2) })
    await current.syncOnce()
    const res = await request(server)
      .get('/api/dienstplan/ist?monat=2026-10')
      .set(owner)
    expect(res.status).toBe(200)
    expect(res.body.data).toMatchObject({
      status: 'no-data',
      reason: 'outside-coverage',
      employees: null,
      coverage: COVERAGE,
    })
  })

  it('coverage: null der Zeiterfassung → no-data', async () => {
    serve({ '': ok(SYNTHETIC.emptyNoCoverage) })
    expect(await current.syncOnce()).toMatchObject({ ok: true })
    const res = await request(server)
      .get('/api/dienstplan/ist?monat=2026-12')
      .set(owner)
    expect(res.body.data).toMatchObject({
      status: 'no-data',
      reason: 'no-coverage',
      employees: null,
    })
  })

  it('vor dem ersten erfolgreichen Abruf → no-data', async () => {
    serve({ '': { throw: 'network' } })
    await current.syncOnce()
    const res = await request(server)
      .get('/api/dienstplan/ist?monat=2026-12')
      .set(owner)
    expect(res.body.data).toMatchObject({
      status: 'no-data',
      reason: 'not-synced',
      sync: { status: 'error', error: 'network' },
    })
  })

  it('Sitzungen je Mitarbeiter und Tag; Personen ohne Zuordnung nur in unmatchedPersons', async () => {
    serve({
      '': ok(
        page([
          session(),
          SYNTHETIC.running,
          SYNTHETIC.unmatched,
          SYNTHETIC.unknownEmployee,
        ])
      ),
    })
    await current.syncOnce()
    const res = await request(server)
      .get('/api/dienstplan/ist?monat=2026-12')
      .set(owner)
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    const data = res.body.data
    expect(data).toMatchObject({
      status: 'teilweise',
      covered: { from: '2026-12-01', to: '2026-12-05' },
      unmatchedPersons: { count: 2, personIds: ['p_syn_fremd', 'p_syn_max'] },
      sync: { status: 'ok', error: null },
    })
    expect(data.employees).toEqual([
      {
        employeeId: 7,
        days: [
          {
            date: '2026-12-03',
            sessions: [
              expect.objectContaining({
                id: 'ws_syn_1',
                breakMinutes: 30,
                netMinutes: 480,
                corrected: false,
                running: false,
                warnings: [],
              }),
            ],
          },
          {
            date: '2026-12-05',
            sessions: [
              expect.objectContaining({ running: true, netMinutes: null }),
            ],
          },
        ],
      },
    ])
    const status = await request(server)
      .get('/api/dienstplan/zeiterfassung/status')
      .set(owner)
    expect(status.body.data.unmatchedPersons).toEqual({
      count: 2,
      personIds: ['p_syn_fremd', 'p_syn_max'],
    })
    // No names of the other side, no token.
    expect(JSON.stringify(res.body)).not.toMatch(/Max|Muster/)
  })

  it.each(['', '2026-13', '2026-1', 'November'])(
    'monat=%p → 400 validation_failed',
    async (month) => {
      const res = await request(server)
        .get(`/api/dienstplan/ist?monat=${month}`)
        .set(owner)
      expect(res.status).toBe(400)
      expect(res.body).toMatchObject({
        success: false,
        error: 'validation_failed',
        message: 'Monat im Format JJJJ-MM angeben.',
      })
    }
  )
})

describe('Zugriff: nur Inhaber mit persönlicher Sitzung', () => {
  const PATHS = [
    '/api/dienstplan/zeiterfassung/status',
    '/api/dienstplan/zeiterfassung/anwesend',
    '/api/dienstplan/ist?monat=2026-12',
  ]
  it.each(PATHS)('%s ohne Anmeldung: 401', async (p) => {
    expect((await request(server).get(p)).status).toBe(401)
  })
  it.each(
    PATHS.flatMap((p) =>
      ['verkauf', 'backstube', 'fahrer'].map((role) => [p, role])
    )
  )('%s als %s: 403', async (p, role) => {
    expect((await request(server).get(p).set(tokens[role])).status).toBe(403)
  })
  it.each(PATHS)('%s an der PIN-Station: 403', async (p) => {
    const res = await request(server).get(p).set(ownerStation)
    expect(res.status).toBe(403)
    expect(res.body.error).toBe('personal_session_required')
  })
})

describe('Token', () => {
  it('steht in keiner Log-Zeile, keiner Antwort und keinem Audit-Eintrag', async () => {
    const consoleLines: string[] = []
    const spies = (['log', 'info', 'warn', 'error'] as const).map((m) =>
      jest.spyOn(console, m).mockImplementation((...a: unknown[]) => {
        consoleLines.push(a.map(String).join(' '))
      })
    )
    try {
      const s = sync({ log: undefined })
      serve({
        '': vector('02-time-entries-first-page'),
        c_Mg: vector('12-unauthorized'),
      })
      s.start()
      await s.idle()
      await s.syncOnce()
      s.stop()
      const bodies = [
        await request(server)
          .get('/api/dienstplan/zeiterfassung/status')
          .set(owner),
        await request(server)
          .get('/api/dienstplan/ist?monat=2026-11')
          .set(owner),
      ].map((r) => r.text)
      const audit = await api.sequelize.query('SELECT * FROM audit_log', {
        type: QueryTypes.SELECT,
      })
      const dbState = JSON.stringify(await state())
      expect(consoleLines.join('\n')).toContain(
        'Abruf fehlgeschlagen (unauthorized)'
      )
      for (const text of [
        ...consoleLines,
        ...logLines,
        ...bodies,
        JSON.stringify(audit),
        dbState,
        JSON.stringify(s),
      ]) {
        expect(text).not.toContain(TOKEN)
        expect(text).not.toContain(TOKEN.slice(7))
      }
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })
})
