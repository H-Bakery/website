import { once } from 'events'
import { createServer } from 'http'
import request from 'supertest'
import { AuditLog, Employee } from '../../src/models'
import { bearer, createUser, login, sessionFor } from '../helpers/auth'
import { createTestApp, type TestApp } from '../helpers/createTestApp'

const BASE = '/api/dienstplan'
const TODAY = '2026-11-15'
const personPath = (id: number) => `${BASE}/employees/${id}/trainings`
let api: TestApp
let server: ReturnType<typeof createServer>
let owner: Record<string, string>
let clerk: Record<string, string>
let ownerAtStation: Record<string, string>
let ownerId: number
let vera: number
let max: number
let former: number
let office: number

beforeAll(async () => {
  api = await createTestApp({ app: { dienstplan: { today: TODAY } } })
  server = createServer(api.app)
  await once(server.listen(0, '127.0.0.1'), 'listening')
  const user = await createUser({
    username: 'test.inhaber',
    role: 'inhaber',
    pin: '4242',
  })
  ownerId = user.id
  owner = bearer((await login(api.app, 'test.inhaber')).token)
  clerk = bearer(await sessionFor(api.app, 'test.verkauf', 'verkauf'))
  const station = await request(server)
    .post('/api/auth/stations')
    .set(owner)
    .send({ name: 'Teststation' })
    .expect(201)
  const pin = await request(server)
    .post('/api/auth/pin')
    .set('X-Station-Token', station.body.data.token)
    .send({ userId: user.id, pin: '4242' })
    .expect(200)
  ownerAtStation = bearer(pin.body.data.token)
  vera = (
    await Employee.create({
      displayName: 'Vera Beispiel',
      area: 'verkauf',
      entryDate: '2025-01-10',
    })
  ).id
  max = (
    await Employee.create({ displayName: 'Max Muster', area: 'backstube' })
  ).id
  former = (
    await Employee.create({
      displayName: 'Lina Probe',
      area: 'verkauf',
      active: false,
    })
  ).id
  office = (await Employee.create({ displayName: 'Toni Test', area: 'buero' }))
    .id
})

afterAll(async () => {
  if (server?.listening) await once(server.close(), 'close')
  await api?.close()
})

it.each([
  ['get', () => `${BASE}/trainings`],
  ['get', () => personPath(vera)],
  ['post', () => personPath(vera)],
  ['delete', () => `${personPath(vera)}/1`],
] as const)(
  'schützt %s vor anderen Rollen und PIN-Sitzungen',
  async (method, path) => {
    await request(server)[method](path()).expect(401)
    for (const [headers, error] of [
      [clerk, 'forbidden'],
      [ownerAtStation, 'personal_session_required'],
    ] as const) {
      const res = await request(server)[method](path()).set(headers).expect(403)
      expect(res.body).toMatchObject({ error, message: expect.any(String) })
    }
  }
)

const VALID = { kind: 'hygieneschulung', date: TODAY }

it.each([
  [{ kind: 'probe' }, 'invalid_training_kind'],
  [{ date: '2026-11-16' }, 'training_date_in_future'],
  [{ date: '2026-02-29' }, 'validation_failed'],
  [{ date: '15.11.2026' }, 'validation_failed'],
  [{ title: 'Probe' }, 'training_title_not_allowed'],
  [{ title: null }, 'training_title_not_allowed'],
  [{ kind: 'sonstige' }, 'validation_failed'],
  [{ kind: 'sonstige', title: '   ' }, 'validation_failed'],
  [{ kind: 'sonstige', title: 'a'.repeat(121) }, 'validation_failed'],
] as const)('lehnt ungültige Einträge ab (%j)', async (input, error) => {
  const res = await request(server)
    .post(personPath(vera))
    .set(owner)
    .send({ ...VALID, ...input })
    .expect(400)
  expect(res.body).toMatchObject({ error, message: expect.any(String) })
})

it.each(['get', 'post', 'delete'] as const)(
  'liefert für %s auf unbekannte Personen 404',
  async (method) => {
    const base = personPath(9999)
    const res = await request(server)
      [method](method === 'delete' ? `${base}/1` : base)
      .set(owner)
      .send(VALID)
      .expect(404)
    expect(res.body).toMatchObject({
      error: 'employee_not_found',
      message: expect.any(String),
    })
  }
)

it('erfasst Einträge, berechnet den Status, listet alle Aktiven und löscht nur eigene Einträge mit Audit', async () => {
  const first = { kind: 'ifsg_erstbelehrung', date: '2024-09-10' }
  const followup = { kind: 'ifsg_belehrung', date: '2025-01-10' }
  const other = {
    kind: 'sonstige',
    date: TODAY,
    title: '  Probeunterweisung  ',
  }
  for (const body of [first, followup, VALID]) {
    await request(server)
      .post(personPath(vera))
      .set(owner)
      .send(body)
      .expect(201)
  }
  const posted = await request(server)
    .post(personPath(office))
    .set(owner)
    .send(other)
    .expect(201)
  const entry = posted.body.data
  expect(entry).toMatchObject({
    employeeId: office,
    title: 'Probeunterweisung',
    kind: other.kind,
    date: TODAY,
    createdAt: expect.any(String),
  })
  const profile = await request(server)
    .get(personPath(vera))
    .set(owner)
    .expect('Cache-Control', 'no-store')
    .expect(200)
  expect(profile.body.data).toMatchObject({
    today: TODAY,
    obligations: [
      {
        kind: 'ifsg_belehrung',
        last: followup.date,
        due: '2027-01-10',
        state: 'bald',
      },
      { kind: 'hygieneschulung', last: TODAY, due: '2027-11-15', state: 'ok' },
    ],
    warnings: [
      { code: 'ifsg_certificate_too_old', message: expect.any(String) },
    ],
    alert: 'bald',
  })
  expect(
    profile.body.data.trainings.map(({ kind }: { kind: string }) => kind)
  ).toEqual(['hygieneschulung', followup.kind, first.kind])
  expect(profile.body.data.trainings[0].title).toBeNull()

  const overview = await request(server)
    .get(`${BASE}/trainings`)
    .set(owner)
    .expect(200)
  expect(overview.body.data.today).toBe(TODAY)
  expect(overview.body.data.employees).toEqual([
    expect.objectContaining({
      id: vera,
      displayName: 'Vera Beispiel',
      alert: 'bald',
    }),
    expect.objectContaining({ id: max, alert: 'offen' }),
    expect.objectContaining({
      id: office,
      required: false,
      obligations: [],
      alert: null,
      trainings: [entry],
    }),
  ])
  const historic = await request(server)
    .get(personPath(former))
    .set(owner)
    .expect(200)
  expect(historic.body.data.trainings).toEqual([])

  const wrongPerson = await request(server)
    .delete(`${personPath(vera)}/${entry.id}`)
    .set(owner)
    .expect(404)
  expect(wrongPerson.body).toMatchObject({
    error: 'training_not_found',
    message: expect.any(String),
  })
  await request(server)
    .delete(`${personPath(office)}/${'9'.repeat(400)}`)
    .set(owner)
    .expect(404)
  const deleted = await request(server)
    .delete(`${personPath(office)}/${entry.id}`)
    .set(owner)
    .expect(200)
  expect(deleted.body.data).toEqual({ id: entry.id, deleted: true })
  await request(server)
    .delete(`${personPath(office)}/${entry.id}`)
    .set(owner)
    .expect(404)
  const after = await request(server)
    .get(personPath(office))
    .set(owner)
    .expect(200)
  expect(after.body.data.trainings).toEqual([])

  const events = await AuditLog.findAll({
    where: { entity: 'employee_training' },
    order: [['id', 'ASC']],
  })
  expect(events).toHaveLength(5)
  expect(events.every(({ userId }) => userId === ownerId)).toBe(true)
  expect(events.map(({ action, data }) => ({ action, data }))).toEqual([
    ...[first, followup, VALID, other].map(({ kind, date }) => ({
      action: 'create',
      data: { kind, date, message: 'Schulung erfasst' },
    })),
    {
      action: 'delete',
      data: { kind: other.kind, date: TODAY, message: 'Schulung gelöscht' },
    },
  ])
})
