import { once } from 'events'
import { createServer } from 'http'
import { QueryTypes } from 'sequelize'
import request from 'supertest'
import { ZeiterfassungSync } from '../../src/services/zeiterfassung-sync.service'
import { bearer, createUser, login, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { loadVectors, page, session } = require('../fixtures/zeiterfassung-v1')
const vectors = loadVectors()
const token = `ze_int_${'a'.repeat(43)}`
const month = '2026-11'
const path = '/api/dienstplan/lohn'
const coverage = { from: '2026-11-02', to: '2026-11-15' }

function vector(name: string) {
  return structuredClone(vectors[name].response.body)
}

function closed(healthScope = false) {
  const status = vector('05-month-status-closed')
  const summary = vector(
    healthScope ? '07-month-summary-health-scope' : '06-month-summary-closed'
  )
  // Die Platzhalter des Vertrags stehen hier für verschiedene Personen.
  for (const payload of [status, summary]) {
    payload.coverage.from = '2026-11-01'
    payload.data.persons[1].personId = 'p_mia_test'
    payload.data.persons[2].personId = 'p_bernd_muster'
  }
  summary.data.persons[1].personRef = 'bakery-employee:8'
  summary.data.persons[1].minutes = null
  status.data.persons[1].personRef = 'bakery-employee:8'
  return { status, summary }
}

let feeds = closed()
let unavailable = false
let hanging: boolean | string = false
let badResponse = false
let extraSessions: ReturnType<typeof session>[] = []
let sync: ZeiterfassungSync
const fetchZe = jest.fn(async (input: unknown, init?: RequestInit) => {
  const endpoint = new URL(String(input)).pathname.split('/').at(-1)
  if (endpoint === 'health') return Response.json(vector('01-health'))
  if (endpoint === 'time-entries') {
    return Response.json(
      page(
        [
          ...extraSessions,
          session({
            workDate: '2026-11-09',
            startAt: '2026-11-09T22:00:00+01:00',
            endAt: '2026-11-10T02:00:00+01:00',
            netMinutes: 235,
            warnings: ['PAUSE_ZU_KURZ'],
          }),
          session({
            id: 'ws_mia_test',
            personRef: 'bakery-employee:8',
            personId: 'p_mia_test',
            workDate: '2026-11-09',
            startAt: '2026-11-09T08:00:00+01:00',
            endAt: '2026-11-09T10:00:00+01:00',
            netMinutes: 120,
            warnings: ['PAUSE_ZU_KURZ'],
          }),
          session({
            id: 'ws_spaet_test',
            workDate: '2026-11-16',
            startAt: '2026-11-16T08:00:00+01:00',
            endAt: '2026-11-16T10:00:00+01:00',
            netMinutes: 120,
          }),
        ],
        { coverage: feeds.status.coverage }
      )
    )
  }
  if (unavailable) throw new TypeError('Synthetischer Verbindungsfehler')
  if (hanging === true || hanging === endpoint) {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () =>
        reject(new DOMException('aborted', 'AbortError'))
      )
    })
  }
  if (badResponse)
    return Response.json(vector('10-month-malformed'), { status: 400 })
  return Response.json(endpoint === 'status' ? feeds.status : feeds.summary)
})

function newSync(configured = true) {
  return new ZeiterfassungSync({
    url: configured ? 'http://zeiterfassung.test' : null,
    token: configured ? token : null,
    now: () => new Date('2026-12-05T11:00:00Z'),
    timeoutMs: 200,
    fetch: fetchZe as unknown as typeof fetch,
    log: { info: () => undefined, warn: () => undefined },
  })
}

let api: TestApp
let server: ReturnType<typeof createServer>
let owner: Record<string, string>
let staff: Record<string, string>
let pinOwner: Record<string, string>

beforeAll(async () => {
  api = await createTestApp({
    app: {
      dienstplan: { today: () => '2026-12-05', log: () => undefined },
      zeiterfassung: {
        monthEnvelopes: (key: string) => sync.monthEnvelopes(key),
        istMonth: (key: string) => sync.istMonth(key),
      } as ZeiterfassungSync,
    },
  })
  server = createServer(api.app)
  await once(server.listen(0, '127.0.0.1'), 'listening')
  const user = await createUser({
    username: 'test.inhaber',
    role: 'inhaber',
    pin: '4242',
  })
  owner = bearer((await login(api.app, 'test.inhaber')).token)
  staff = bearer(await sessionFor(api.app, 'test.verkauf', 'verkauf'))
  const station = await request(server)
    .post('/api/auth/stations')
    .set(owner)
    .send({ name: 'Teststation' })
  const pin = await request(server)
    .post('/api/auth/pin')
    .set('X-Station-Token', station.body.data.token)
    .send({ userId: user.id, pin: '4242' })
  pinOwner = bearer(pin.body.data.token)
  await api.sequelize.query(
    `INSERT INTO employees (id, display_name, area, active, created_at, updated_at)
      VALUES (7, 'Vera Beispiel', 'backstube', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
             (8, 'Mia Test', 'verkauf', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
  )
  await api.sequelize.query(
    `INSERT INTO employee_contracts (employee_id, valid_from, employment_type,
       weekly_hours, wage_mode, hourly_wage_cents, created_at, updated_at)
       VALUES (7, '2026-11-01', 'teilzeit', 24, 'individuell', 1600,
               CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
  )
  await request(server)
    .post('/api/dienstplan/shifts')
    .set(owner)
    .send({
      employeeId: 7,
      date: '2026-11-09',
      startTime: '22:00',
      endTime: '02:00',
      breakMinutes: 0,
    })
    .expect(201)
})

afterAll(async () => {
  if (server?.listening) await once(server.close(), 'close')
  await api.close()
})

beforeEach(async () => {
  feeds = closed()
  unavailable = false
  hanging = false
  badResponse = false
  extraSessions = []
  sync = newSync()
  fetchZe.mockClear()
  await api.sequelize.query('DELETE FROM ze_month_snapshots')
  await api.sequelize.query('DELETE FROM ze_work_sessions')
  await api.sequelize.query('DELETE FROM ze_sync_state')
  await api.sequelize.query(
    "DELETE FROM audit_log WHERE entity = 'ze_month_snapshot'"
  )
})

const payroll = (key = month, person?: number) =>
  request(server)
    .get(person ? `${path}/${person}` : path)
    .query({ monat: key })
    .set(owner)

const snapshots = () =>
  api.sequelize.query<{ close_hash: string; payload: string }>(
    'SELECT close_hash, payload FROM ze_month_snapshots ORDER BY rowid',
    { type: QueryTypes.SELECT }
  )

describe('Ist-Monat in der Lohnschätzung', () => {
  it('schützt beide Routen und liefert no-store auch bei Eingabefehlern', async () => {
    await request(server)
      .get(path)
      .query({ monat: month })
      .expect(401)
      .expect('Cache-Control', 'no-store')
    await request(server)
      .get(path)
      .query({ monat: month })
      .set(staff)
      .expect(403)
    await request(server)
      .get(`${path}/7`)
      .query({ monat: month })
      .set(pinOwner)
      .expect(403)
    const malformed = await payroll('2027-13')
      .expect(400)
      .expect('Cache-Control', 'no-store')
    expect(malformed.body).toMatchObject({
      error: 'invalid_period',
      message: expect.any(String),
    })
    expect(fetchZe).not.toHaveBeenCalled()
  })

  it('übernimmt einen Abschluss einmal, verwendet die Kopie bei Ausfall und auditiert eine neue Prüfsumme', async () => {
    const [list, detail] = await Promise.all([
      payroll().expect(200).expect('Cache-Control', 'no-store'),
      payroll(month, 7).expect(200),
    ])
    expect(list.body.data).toMatchObject({
      istMonth: { status: 'abgeschlossen', origin: 'live', changedAt: null },
      unmatchedPersons: { count: 1, personIds: ['p_bernd_muster'] },
      rows: expect.arrayContaining([
        expect.objectContaining({
          employeeId: 7,
          source: 'ist',
          comparison: {
            plan: expect.anything(),
            ist: expect.objectContaining({ workedMinutes: 9405 }),
            monthBoundaryShift: false,
            deltaGrossCents: expect.any(Number),
          },
        }),
        expect.objectContaining({
          employeeId: 8,
          source: 'plan',
          ist: expect.objectContaining({ status: 'no-data', minutes: null }),
        }),
      ]),
    })
    expect(detail.body.data.full.hours.workedMinutes).toBe(9405)
    expect(await snapshots()).toHaveLength(1)
    expect(fetchZe).toHaveBeenCalledTimes(2)
    for (const [, init] of fetchZe.mock.calls) {
      expect(init).toMatchObject({
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      })
    }

    unavailable = true
    const offline = await payroll(month, 7).expect(200)
    expect(offline.body.data).toMatchObject({
      source: 'ist',
      istMonth: { origin: 'snapshot', error: 'network' },
      full: detail.body.data.full,
    })

    unavailable = false
    const hash = `sha256:${'cd'.repeat(32)}`
    feeds.status.data.closeHash = hash
    feeds.status.data.closedAt = '2026-12-05T11:30:00+01:00'
    feeds.summary.data.closeHash = hash
    feeds.summary.data.persons[0].minutes.worked += 30
    const revised = await payroll(month, 7).expect(200)
    expect(revised.body.data).toMatchObject({
      istMonth: {
        status: 'abgeschlossen',
        changedAt: '2026-12-05T11:30:00+01:00',
      },
      comparison: { ist: { workedMinutes: 9435 } },
    })
    expect(await snapshots()).toHaveLength(2)
    await payroll().expect(200)
    const records = await api.sequelize.query<{
      entity_id: string
      data: string
    }>(
      "SELECT entity_id, data FROM audit_log WHERE entity = 'ze_month_snapshot'",
      { type: QueryTypes.SELECT }
    )
    expect(
      records.map((row) => ({ id: row.entity_id, data: JSON.parse(row.data) }))
    ).toEqual([
      { id: month, data: { message: 'Ist-Stand 11/2026 neu übernommen' } },
    ])
  })

  it('zeigt einen Abschluss ab Monatsmitte als vorläufige Teilsumme und schätzt den Lohn nach Plan', async () => {
    const from = '2026-11-15'
    feeds.status.coverage.from = from
    feeds.summary.coverage.from = from
    const response = await payroll(month, 7).expect(200)
    expect(response.body.data).toMatchObject({
      source: 'plan',
      istMonth: { status: 'abgeschlossen' },
      ist: { status: 'vorläufig', partialPeriod: true },
      comparison: {
        plan: { workedMinutes: 240, grossCents: expect.any(Number) },
        ist: { workedMinutes: 9405, grossCents: null },
        deltaGrossCents: null,
      },
    })
    expect(response.body.data.full.hours).not.toHaveProperty('workedMinutes')
    expect(response.body.data.full).not.toHaveProperty('zeiterfassungControl')
  })

  it.each([
    ['2026-10-31', '2026-11-01T05:00:00+01:00', true],
    ['2026-11-30', '2026-12-01T05:00:00+01:00', true],
    ['2026-11-30', '2026-12-01T00:00:00+01:00', false],
  ])(
    'wertet eine erfasste Sitzung ab %s bis %s für beide Lohn-Endpunkte aus',
    async (workDate, endAt, crosses) => {
      if (workDate < feeds.status.coverage.from) {
        feeds.status.coverage.from = workDate
        feeds.summary.coverage.from = workDate
      }
      extraSessions = [
        session({
          id: 'ws_monatswechsel_test',
          workDate,
          startAt: `${workDate}T23:00:00+01:00`,
          endAt,
          netMinutes: crosses ? 360 : 60,
        }),
      ]
      expect(await sync.syncOnce()).toMatchObject({ ok: true })

      const list = await payroll().expect(200)
      const detail = await payroll(month, 7).expect(200)
      const row = list.body.data.rows.find(({ employeeId }) => employeeId === 7)
      for (const person of [row, detail.body.data]) {
        expect(person).toMatchObject({
          source: crosses ? 'plan' : 'ist',
          comparison: {
            monthBoundaryShift: crosses,
            ist: {
              workedMinutes: 9405,
              grossCents: crosses ? null : expect.any(Number),
            },
            deltaGrossCents: crosses ? null : expect.any(Number),
          },
        })
      }
    }
  )

  it('zeigt für eine Person ohne Monatssumme keine Ist-Sitzungen im Tagesvergleich', async () => {
    expect(await sync.syncOnce()).toMatchObject({ ok: true })
    expect(await sync.istMonth(month)).toMatchObject({
      employees: expect.arrayContaining([
        expect.objectContaining({
          employeeId: 8,
          days: expect.arrayContaining([
            expect.objectContaining({
              date: '2026-11-09',
              sessions: expect.any(Array),
            }),
          ]),
        }),
      ]),
    })
    const response = await payroll(month, 8).expect(200)
    expect(response.body.data).toMatchObject({
      source: 'plan',
      ist: { status: 'no-data', minutes: null },
      days: expect.arrayContaining([
        {
          date: '2026-11-09',
          planShifts: [],
          status: 'no-data',
          istMinutes: null,
          hasWarnings: false,
        },
      ]),
    })
  })

  it('zeigt offene Tage und Warnungen neben Plan und lässt Ist hinter der Monatsabdeckung leer', async () => {
    expect(await sync.syncOnce()).toMatchObject({ ok: true })
    for (const payload of [feeds.status, feeds.summary]) {
      payload.coverage = coverage
      payload.data.status = 'offen'
      payload.data.closeHash = null
    }
    feeds.status.data.closedAt = null
    feeds.status.data.persons[0].openSessions = 2
    Object.assign(feeds.summary.data.persons[0].minutes, {
      worked: null,
      balanceDelta: null,
      openDays: 3,
    })
    const response = await payroll(month, 7).expect(200)
    expect(response.body.data).toMatchObject({
      source: 'plan',
      istMonth: { status: 'offen', coverage },
      ist: {
        status: 'offen',
        minutes: { worked: null, openDays: 3 },
        openSessions: 2,
        daysWithWarnings: 1,
      },
      days: expect.arrayContaining([
        {
          date: '2026-11-09',
          planShifts: [{ time: '22:00-02:00 (+1)', minutes: 240 }],
          status: 'ok',
          istMinutes: 235,
          hasWarnings: true,
        },
        {
          date: '2026-11-16',
          planShifts: [],
          status: 'no-data',
          istMinutes: null,
          hasWarnings: false,
        },
      ]),
    })
    expect(await snapshots()).toEqual([])
  })

  it('nutzt nach bestätigter Wiederöffnung auch bei einem Ausfall den Plan', async () => {
    await payroll().expect(200)
    feeds.status.data = {
      ...feeds.status.data,
      status: 'offen',
      closeHash: null,
      closedAt: null,
    }
    feeds.summary.data = {
      ...feeds.summary.data,
      status: 'offen',
      closeHash: null,
    }
    expect((await payroll(month, 7).expect(200)).body.data.source).toBe('plan')
    unavailable = true
    const response = await payroll(month, 7).expect(200)
    expect(response.body.data).toMatchObject({
      source: 'plan',
      istMonth: { status: 'no-data', error: 'network' },
    })
  })

  it.each(['2026-09', '2027-03'])(
    'liefert für einen gültigen Monat ohne Daten Plan (%s)',
    async (key) => {
      const status = vector('08-month-before-go-live')
      const summary = vector('09-month-future-summary')
      status.data.month = key
      summary.data.month = key
      feeds = { status, summary }
      const response = await payroll(key, 7).expect(200)
      expect(response.body.data).toMatchObject({
        source: 'plan',
        istMonth: { status: 'no-data' },
        ist: { minutes: null },
        comparison: { ist: { workedMinutes: null }, deltaGrossCents: null },
      })
    }
  )

  it.each(['offen', 'abgeschlossen', 'no-data'])(
    'sperrt den Schnappschuss bei geändertem Status %s trotz Timeout der Monatssumme',
    async (status) => {
      expect((await payroll(month, 7).expect(200)).body.data.source).toBe('ist')
      feeds.status.data = {
        ...feeds.status.data,
        status,
        closeHash:
          status === 'abgeschlossen' ? `sha256:${'cd'.repeat(32)}` : null,
        closedAt:
          status === 'abgeschlossen' ? '2026-12-05T11:30:00+01:00' : null,
        persons: status === 'no-data' ? [] : feeds.status.data.persons,
      }
      hanging = 'summary'
      const live = await payroll(month, 7).expect(200)
      expect(live.body.data).toMatchObject({
        source: 'plan',
        istMonth: { status, origin: 'live', error: 'timeout' },
        comparison: { ist: { workedMinutes: null } },
      })

      unavailable = true
      const offline = await payroll(month, 7).expect(200)
      expect(offline.body.data).toMatchObject({
        source: 'plan',
        istMonth: { origin: null, error: 'network' },
      })
      expect(JSON.parse((await snapshots())[0].payload)).toMatchObject({
        invalidated: true,
      })
    }
  )

  it.each(['offen', 'abgeschlossen', 'no-data'])(
    'sperrt den Schnappschuss bei Monatssumme %s trotz Timeout des Statusabrufs',
    async (status) => {
      expect((await payroll(month, 7).expect(200)).body.data.source).toBe('ist')
      feeds.summary.data = {
        ...feeds.summary.data,
        status,
        closeHash:
          status === 'abgeschlossen' ? `sha256:${'cd'.repeat(32)}` : null,
        persons: status === 'no-data' ? [] : feeds.summary.data.persons,
      }
      hanging = 'status'
      const live = await payroll(month, 7).expect(200)
      expect(live.body.data).toMatchObject({
        source: 'plan',
        istMonth: { status, origin: 'live', error: 'timeout' },
        comparison: { ist: { workedMinutes: null } },
      })

      unavailable = true
      const offline = await payroll(month, 7).expect(200)
      expect(offline.body.data).toMatchObject({
        source: 'plan',
        istMonth: { origin: null, error: 'network' },
      })
      expect(JSON.parse((await snapshots())[0].payload)).toMatchObject({
        invalidated: true,
      })
    }
  )

  it('sperrt bei zwei gültigen widersprüchlichen Antworten den gespeicherten Stand', async () => {
    await payroll(month, 7).expect(200)
    feeds.summary.data = {
      ...feeds.summary.data,
      status: 'offen',
      closeHash: null,
    }
    const live = await payroll(month, 7).expect(200)
    expect(live.body.data).toMatchObject({
      source: 'plan',
      istMonth: { error: 'invalid_response' },
    })
    unavailable = true
    expect((await payroll(month, 7).expect(200)).body.data.source).toBe('plan')
  })

  it.each(['status', 'summary'])(
    'verwendet den Schnappschuss bei Timeout von %s und bestätigter gleicher Prüfsumme',
    async (endpoint) => {
      await payroll(month, 7).expect(200)
      hanging = endpoint
      const response = await payroll(month, 7).expect(200)
      expect(response.body.data).toMatchObject({
        source: 'ist',
        istMonth: { origin: 'snapshot', error: 'timeout' },
      })
    }
  )

  it.each([true, false])(
    'löscht abgelaufene Schnappschüsse beim Lesen ohne erfolgreichen Abruf (eingerichtet: %s)',
    async (configured) => {
      const insert = `INSERT INTO ze_month_snapshots(month, close_hash, payload, fetched_at)
        VALUES (:key, 'synthetisch', '{}', '2024-12-05T10:00:00Z')`
      await api.sequelize.query(insert, { replacements: { key: '2024-11' } })
      await api.sequelize.query(insert, { replacements: { key: '2024-12' } })
      sync = newSync(configured)
      unavailable = true
      await payroll(month, 7).expect(200)
      expect(
        await api.sequelize.query('SELECT month FROM ze_month_snapshots', {
          type: QueryTypes.SELECT,
        })
      ).toEqual([{ month: '2024-12' }])
    }
  )

  it('löscht ohne ZE-Konfiguration täglich abgelaufene Schnappschüsse ohne Lohnabruf', async () => {
    const insert = `INSERT INTO ze_month_snapshots(month, close_hash, payload, fetched_at)
      VALUES (:key, 'synthetisch', '{}', '2025-01-05T10:00:00Z')`
    await api.sequelize.query(insert, { replacements: { key: '2024-12' } })
    await api.sequelize.query(insert, { replacements: { key: '2025-01' } })
    sync = new ZeiterfassungSync({
      fetch: fetchZe as unknown as typeof fetch,
      log: { info: () => undefined, warn: () => undefined },
    })
    jest.useFakeTimers({ now: new Date('2026-12-31T12:00:00Z') })
    try {
      sync.start()
      expect(await snapshots()).toHaveLength(2)
      jest.advanceTimersByTime(24 * 60 * 60 * 1000)
      await sync.idle()
      expect(
        await api.sequelize.query('SELECT month FROM ze_month_snapshots', {
          type: QueryTypes.SELECT,
        })
      ).toEqual([{ month: '2025-01' }])
      expect(fetchZe).not.toHaveBeenCalled()
    } finally {
      sync.stop()
      jest.useRealTimers()
    }
  })

  it('lehnt beide unbekannten Hauptversionen ab, selbst mit einem gespeicherten Stand', async () => {
    await payroll().expect(200)
    for (const endpoint of ['status', 'summary']) {
      const current = feeds[endpoint as keyof typeof feeds]
      const schema = current.schema
      current.schema = schema.replace('/v1', '/v2')
      const response = await payroll(month, 7).expect(200)
      expect(response.body.data).toMatchObject({
        source: 'plan',
        istMonth: {
          message: 'Unbekannte Version der Zeiterfassung.',
          error: 'unsupported_version',
        },
        ist: { minutes: null },
      })
      current.schema = schema
    }
    expect(await snapshots()).toHaveLength(1)
  })

  it('liefert Plan bei Fehlerhülle, kaputter Antwort, Zeitüberschreitung und fehlender Einrichtung', async () => {
    badResponse = true
    const bad = await payroll(month, 7).expect(200)
    expect(bad.body.data).toMatchObject({
      source: 'plan',
      istMonth: { error: 'bad_request' },
    })
    badResponse = false
    feeds.summary.data.persons[0].minutes.worked = 'kaputt'
    const invalid = await payroll(month, 7).expect(200)
    expect(invalid.body.data).toMatchObject({
      source: 'plan',
      istMonth: { error: 'invalid_response' },
    })
    hanging = true
    const timeout = await payroll(month, 7).expect(200)
    expect(timeout.body.data).toMatchObject({
      source: 'plan',
      istMonth: { error: 'timeout' },
    })
    sync = newSync(false)
    fetchZe.mockClear()
    const unconfigured = await payroll(month, 7).expect(200)
    expect(unconfigured.body.data).toMatchObject({
      source: 'plan',
      istMonth: { status: 'no-data' },
      ist: { minutes: null },
    })
    expect(fetchZe).not.toHaveBeenCalled()
  })

  it('verwirft separate Krankheitsminuten und den daraus ableitbaren Saldo vor dem Speichern', async () => {
    feeds = closed(true)
    feeds.summary.data.persons[0].minutes.absence.krank = 73
    feeds.summary.data.persons[0].minutes.absence.unbekannt = 54
    feeds.summary.data.persons[0].minutes.buckets.unbekannt = 31
    const response = await payroll(month, 7).expect(200)
    expect(response.body.data).toMatchObject({
      istMonth: { excessiveScope: true },
      ist: {
        minutes: {
          absence: { urlaub: 960, feiertag: 0, sonstiges_bezahlt: 0 },
        },
      },
      full: { grossCents: null },
    })
    expect(response.text).not.toMatch(/"krank"|"unbekannt"/)
    const [row] = await snapshots()
    expect(row.payload).not.toMatch(/"krank"|"unbekannt"/)
    expect(JSON.parse(row.payload)).toMatchObject({
      coverage: feeds.summary.coverage,
      excessiveScope: true,
      persons: expect.arrayContaining([
        expect.objectContaining({
          personRef: 'bakery-employee:7',
          minutes: expect.objectContaining({ balanceDelta: null }),
        }),
      ]),
    })
    unavailable = true
    const offline = await payroll(month, 7).expect(200)
    expect(offline.body.data).toMatchObject({
      source: 'ist',
      istMonth: { origin: 'snapshot', excessiveScope: true },
      full: { grossCents: null },
    })
    expect(offline.text).not.toMatch(/"krank"|"unbekannt"/)
  })
})

describe('Szenario mit der Basis des Lohn-Details', () => {
  const postScenario = (contract?: Record<string, unknown>) =>
    request(server)
      .post(`${path}/szenario`)
      .set(owner)
      .send({ month, employeeId: 7, changes: contract ? { contract } : {} })
      .expect(200)
      .expect('Cache-Control', 'no-store')

  it.each([false, 'summary'] as const)(
    'sperrt bei Wiederöffnung im Szenario den alten Schnappschuss für beide Routen (Timeout: %s)',
    async (timeout) => {
      expect((await payroll(month, 7).expect(200)).body.data.source).toBe('ist')
      const saved = await snapshots()
      expect(saved).toHaveLength(1)
      feeds.status.data = {
        ...feeds.status.data,
        status: 'offen',
        closeHash: null,
        closedAt: null,
      }
      feeds.summary.data = {
        ...feeds.summary.data,
        status: 'offen',
        closeHash: null,
      }
      hanging = timeout

      const query = jest.spyOn(api.sequelize, 'query')
      try {
        const reopened = (await postScenario()).body.data.row
        expect(reopened.baseSource).toBe('plan')
        unavailable = true
        expect((await postScenario()).body.data.row).toEqual(reopened)
        expect(query).toHaveBeenCalled()
        for (const [sql] of query.mock.calls) {
          expect(sql).not.toMatch(
            /\b(?:INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP)\s/i
          )
        }
        expect(await snapshots()).toEqual(saved)
      } finally {
        query.mockRestore()
      }

      const offline = (await payroll(month, 7).expect(200)).body.data
      expect(offline).toMatchObject({
        source: 'plan',
        istMonth: { status: 'no-data', error: 'network' },
      })

      // Ein erneut bestätigter Abschluss kann denselben Hash tragen.
      feeds = closed()
      hanging = false
      unavailable = false
      expect((await payroll(month, 7).expect(200)).body.data.source).toBe('ist')
      unavailable = true
      expect((await postScenario()).body.data.row.baseSource).toBe('ist')
    }
  )

  it('vergleicht mit dem abgeschlossenen Ist und liest Live-Daten und Schnappschüsse schreibfrei', async () => {
    await request(server)
      .put('/api/dienstplan/employees/7/tax-profiles/2026-11-01')
      .set(owner)
      .send({
        taxClass: 1,
        childAllowances: 0,
        churchTax: false,
        healthInsurance: 'gesetzlich',
        pvChildless: true,
      })
      .expect(201)

    const query = jest.spyOn(api.sequelize, 'query')
    const expectOnlyReads = () => {
      expect(query).toHaveBeenCalled()
      for (const [sql] of query.mock.calls) {
        expect(sql).not.toMatch(
          /\b(?:INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP)\s/i
        )
      }
    }
    try {
      const live = (await postScenario()).body.data.row
      expectOnlyReads()
      expect(await snapshots()).toEqual([])

      const {
        body: { data: detail },
      } = await payroll(month, 7).expect(200)
      expect(detail.source).toBe('ist')
      expect(detail.full.grossCents).not.toBe(detail.comparison.plan.grossCents)
      expect(live).toMatchObject({
        baseSource: 'ist',
        baseMinutes: detail.full.hours.workedMinutes,
        scenarioMinutes: detail.full.hours.workedMinutes,
      })
      for (const field of [
        'grossCents',
        'netCents',
        'payoutCents',
        'employerTotalCents',
      ]) {
        expect(detail.full[field]).toEqual(expect.any(Number))
        expect(live.comparison.month.base[field].value).toBe(detail.full[field])
        expect(live.comparison.month.delta[field].value).toBe(0)
      }

      query.mockClear()
      const newRate = (await postScenario({ hourlyWageCents: 1700 })).body.data
        .row
      const newHours = (await postScenario({ weeklyHours: 30 })).body.data.row
      expect(newRate.scenarioMinutes).toBe(live.baseMinutes)
      expect(newRate.comparison.month.delta.grossCents.value).toBeGreaterThan(0)
      expect(newHours).toMatchObject({
        baseSource: 'ist',
        baseMinutes: live.baseMinutes,
        modelWork: true,
        hasPlan: true,
        scenarioMinutes: 7200,
      })
      expect(newHours.comparison.month.base).toEqual(live.comparison.month.base)
      unavailable = true
      expect((await postScenario()).body.data.row).toEqual(live)
      expectOnlyReads()
      expect(await snapshots()).toHaveLength(1)
    } finally {
      query.mockRestore()
    }
  })

  it('verwendet bei einem nur teilweise abgedeckten Abschluss dieselbe Planbasis wie das Detail', async () => {
    feeds.status.coverage.to = coverage.to
    feeds.summary.coverage.to = coverage.to
    const detail = (await payroll(month, 7).expect(200)).body.data
    const actual = (await postScenario()).body.data.row
    expect(detail.source).toBe('plan')
    expect(actual).toMatchObject({
      baseSource: 'plan',
      baseMinutes: detail.full.hours.plannedMinutes,
      comparison: {
        month: {
          base: { grossCents: { value: detail.full.grossCents } },
          delta: { grossCents: { value: 0 } },
        },
      },
    })
  })
})
