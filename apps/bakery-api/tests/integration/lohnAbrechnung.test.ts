import { once } from 'events'
import { createServer } from 'http'
import { QueryTypes } from 'sequelize'
import request from 'supertest'
import { Employee, EmployeeContract, PayrollStatement } from '../../src/models'
import { statementsForMonths } from '../../src/services/lohn-abrechnung.service'
import { bearer, createUser, login, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'

const base = '/api/dienstplan/abrechnung'
const month = '2027-01'
const overview = `${base}?monat=${month}`
const sample = { grossCents: 160000, netCents: 135000, payoutCents: 130000 }

let api: TestApp
let server: ReturnType<typeof createServer>
let owner: Record<string, string>
let station: Record<string, string>
const roles = ['verkauf', 'backstube', 'fahrer', 'backstubenleiter'] as const
const otherRoles = new Map<string, Record<string, string>>()
let vera: Employee
let bernd: Employee
let mia: Employee
let theo: Employee
let veraPath: string

beforeAll(async () => {
  api = await createTestApp()
  server = createServer(api.app)
  await once(server.listen(0, '127.0.0.1'), 'listening')

  const user = await createUser({
    username: 'test.abrechnung',
    role: 'inhaber',
    pin: '4842',
  })
  owner = bearer((await login(api.app, 'test.abrechnung')).token)
  const tablet = await request(server)
    .post('/api/auth/stations')
    .set(owner)
    .send({ name: 'Teststation' })
    .expect(201)
  const pin = await request(server)
    .post('/api/auth/pin')
    .set('X-Station-Token', tablet.body.data.token)
    .send({ userId: user.id, pin: '4842' })
    .expect(200)
  station = bearer(pin.body.data.token)
  for (const role of roles) {
    otherRoles.set(
      role,
      bearer(await sessionFor(api.app, `test.${role}`, role))
    )
  }

  const employees = await Employee.bulkCreate([
    { displayName: 'Vera Beispiel', area: 'buero', entryDate: '2027-01-31' },
    {
      displayName: 'Bernd Muster',
      area: 'buero',
      active: false,
      exitDate: '2027-01-01',
    },
    { displayName: 'Mia Test', area: 'buero', entryDate: '2027-02-01' },
    {
      displayName: 'Theo Probe',
      area: 'buero',
      active: false,
      exitDate: '2026-12-31',
    },
  ])
  vera = employees[0]
  bernd = employees[1]
  mia = employees[2]
  theo = employees[3]
  await EmployeeContract.bulkCreate([
    { employeeId: vera.id, validFrom: '2027-01-31', employmentType: 'minijob' },
    {
      employeeId: vera.id,
      validFrom: '2027-02-01',
      employmentType: 'teilzeit',
    },
  ])
  await PayrollStatement.create({
    employeeId: mia.id,
    month,
    source: 'csv',
    hoursHundredths: 201,
    grossCents: 0,
  })
  await PayrollStatement.bulkCreate([
    { employeeId: vera.id, month: '2027-02', source: 'pdf' },
    { employeeId: theo.id, month: '2026-12', source: 'pdf' },
  ])
  veraPath = `${base}/${vera.id}/${month}`
}, 30000)

afterAll(async () => {
  if (server?.listening) await once(server.close(), 'close')
  await api?.close()
})

it('liefert alle Beschäftigten des Monats und frühere Importzeilen mit Lücken', async () => {
  const { body } = await request(server)
    .get(overview)
    .set(owner)
    .expect('Cache-Control', 'no-store')
    .expect(200)
  expect(body.data).toMatchObject({
    month,
    employees: [
      {
        id: bernd.id,
        displayName: 'Bernd Muster',
        statement: null,
        checks: [],
      },
      {
        id: mia.id,
        statement: {
          hours: 2.01,
          grossCents: 0,
          netCents: null,
          source: 'csv',
        },
        checks: [],
        checkStatuses: {
          netto: 'nicht-pruefbar',
          auszahlung: 'nicht-pruefbar',
          arbeitgeber: 'nicht-pruefbar',
        },
      },
      { id: vera.id, employmentType: 'minijob', statement: null, checks: [] },
    ],
    months: [
      { month, count: 1 },
      { month: '2027-02', count: 1 },
    ],
    audit: [],
  })
  expect(await statementsForMonths(['2027-01', '2027-02'])).toEqual([
    expect.objectContaining({
      employeeId: mia.id,
      month,
      hours: 2.01,
      grossCents: 0,
      source: 'csv',
    }),
    expect.objectContaining({
      employeeId: vera.id,
      month: '2027-02',
      hours: null,
      grossCents: null,
      source: 'pdf',
    }),
  ])
  expect(await statementsForMonths([])).toEqual([])
})

it('erfasst mit Hinweisen, ersetzt den ganzen Monat, löscht und protokolliert nur Person und Monat', async () => {
  const create = await request(server)
    .put(veraPath)
    .set(owner)
    .send({
      ...sample,
      hours: 127.35,
      mealBenefitCents: 2345,
      benefitCents: 2500,
      deductionsCents: -123,
      lohnsteuerCents: 21000,
      source: 'pdf',
    })
    .expect('Cache-Control', 'no-store')
    .expect(200)
  const first = create.body.data.statement
  expect(first).toMatchObject({
    ...sample,
    employeeId: vera.id,
    month,
    hours: 127.35,
    source: 'manuell',
    mealBenefitCents: 2345,
    benefitCents: 2500,
    deductionsCents: -123,
    kvAnCents: null,
    enteredAt: expect.any(String),
    updatedAt: expect.any(String),
  })
  // Netto liegt unter Brutto − Lohnsteuer: die leeren Posten (KiSt, SV-AN)
  // könnten das erklären - nicht prüfbar statt einer erfundenen Abweichung.
  expect(create.body.data.checkStatuses.netto).toBe('nicht-pruefbar')
  expect(create.body.data.checkMissing.netto).toEqual(
    expect.arrayContaining(['kirchensteuerCents', 'kvAnCents'])
  )
  expect(create.body.data.checks).toEqual([
    expect.objectContaining({
      code: 'auszahlung',
      differenceCents: -278,
      missing: [],
    }),
  ])
  expect(create.body.data.audit.message).toBe('Abrechnung 01/2027 erfasst')

  const replacement = {
    grossCents: 136000,
    netCents: 136000,
    payoutCents: 136000,
  }
  const update = await request(server)
    .put(veraPath)
    .set(owner)
    .send(replacement)
    .expect(200)
  expect(update.body.data).toMatchObject({
    statement: {
      ...replacement,
      id: first.id,
      hours: null,
      deductionsCents: null,
      lohnsteuerCents: null,
      mealBenefitCents: null,
      benefitCents: null,
      enteredAt: first.enteredAt,
    },
    checks: [],
    audit: { message: 'Abrechnung 01/2027 geändert' },
  })

  const retry = await request(server)
    .put(veraPath)
    .set(owner)
    .send(replacement)
    .expect(200)
  expect(retry.body.data).toEqual({ ...update.body.data, audit: null })

  const saved = await request(server).get(overview).set(owner).expect(200)
  expect(saved.body.data.months[0]).toEqual({ month, count: 2 })
  expect(
    saved.body.data.employees.find(({ id }: { id: number }) => id === vera.id)
      .statement
  ).toEqual(update.body.data.statement)

  const removed = await request(server)
    .delete(veraPath)
    .set(owner)
    .expect('Cache-Control', 'no-store')
    .expect(200)
  expect(removed.body.data).toMatchObject({
    stillEmployedInMonth: true,
    audit: { message: 'Abrechnung 01/2027 gelöscht' },
  })
  await request(server).delete(veraPath).set(owner).expect(404)
  const after = await request(server).get(overview).set(owner).expect(200)
  expect(
    after.body.data.audit.map(({ message }: { message: string }) => message)
  ).toEqual([
    'Abrechnung 01/2027 gelöscht',
    'Abrechnung 01/2027 geändert',
    'Abrechnung 01/2027 erfasst',
  ])
  expect(after.body.data.months[0]).toEqual({ month, count: 1 })

  const entries = await api.sequelize.query<{ action: string; data: string }>(
    "SELECT action, data FROM audit_log WHERE entity = 'payroll_statement' ORDER BY id",
    { type: QueryTypes.SELECT }
  )
  expect(
    entries.map((entry) => ({ ...entry, data: JSON.parse(entry.data) }))
  ).toEqual(
    ['create', 'update', 'delete'].map((action) => ({
      action,
      data: { employeeId: vera.id, month },
    }))
  )
})

it('validiert Monat und Pflichtwerte und meldet unbekannte Personen', async () => {
  const invalid = await request(server)
    .put(veraPath)
    .set(owner)
    .send({
      source: 'csv',
      hours: 2.123,
      deductionsCents: -10000001,
    })
    .expect('Cache-Control', 'no-store')
    .expect(400)
  expect(invalid.body).toMatchObject({
    error: 'validation_failed',
    message: expect.any(String),
    fieldErrors: {
      grossCents: expect.any(String),
      netCents: expect.any(String),
      payoutCents: expect.any(String),
      hours: expect.any(String),
      deductionsCents: expect.any(String),
    },
  })

  await request(server).get(base).set(owner).expect(400)
  await request(server).get(`${base}?monat=2027-13`).set(owner).expect(400)
  await request(server).get(`${overview}&monat=${month}`).set(owner).expect(400)
  await request(server)
    .put(`${base}/${vera.id}/2027-13`)
    .set(owner)
    .send(sample)
    .expect(400)
  await request(server)
    .delete(`${base}/${vera.id}/2027-13`)
    .set(owner)
    .expect(400)
  await request(server)
    .put(`${base}/99999/${month}`)
    .set(owner)
    .send(sample)
    .expect(404)
})

it.each(['ohne Sitzung', 'PIN-Station', ...roles])(
  'schützt alle drei Routen für %s',
  async (session) => {
    const auth =
      session === 'PIN-Station' ? station : otherRoles.get(session) ?? {}
    const status = session === 'ohne Sitzung' ? 401 : 403
    await request(server)
      .get(overview)
      .set(auth)
      .expect('Cache-Control', 'no-store')
      .expect(status)
    await request(server).put(veraPath).set(auth).send(sample).expect(status)
    await request(server).delete(veraPath).set(auth).expect(status)
  }
)

it('entfernt eine Person außerhalb ihres Beschäftigungsmonats aus der Erfassungsliste', async () => {
  const { body } = await request(server)
    .delete(`${base}/${mia.id}/${month}`)
    .set(owner)
    .expect(200)
  expect(body.data.stillEmployedInMonth).toBe(false)
  const after = await request(server).get(overview).set(owner).expect(200)
  expect(after.body.data.employees.map(({ id }: { id: number }) => id)).toEqual(
    [bernd.id, vera.id]
  )
  expect(after.body.data.months).toEqual([{ month: '2027-02', count: 1 }])
  expect(after.body.data.audit[0]).toMatchObject({
    employeeName: 'Mia Test',
    message: 'Abrechnung 01/2027 gelöscht',
  })
})

it('serialisiert gleichzeitige Erfassungen auf dieselbe Zeile', async () => {
  const path = `${base}/${bernd.id}/${month}`
  const [a, b] = await Promise.all([
    request(server).put(path).set(owner).send(sample).expect(200),
    request(server)
      .put(path)
      .set(owner)
      .send({ ...sample, hours: 4.12 })
      .expect(200),
  ])
  expect(a.body.data.statement.id).toBe(b.body.data.statement.id)
  expect([a.body.data.audit.message, b.body.data.audit.message].sort()).toEqual(
    ['Abrechnung 01/2027 erfasst', 'Abrechnung 01/2027 geändert']
  )
})
