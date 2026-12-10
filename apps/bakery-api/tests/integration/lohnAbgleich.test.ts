import { once } from 'events'
import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises'
import { createServer } from 'http'
import { tmpdir } from 'os'
import { join } from 'path'
import request from 'supertest'
import { AuditLog, Employee, EmployeeContract, Shift } from '../../src/models'
import { bearer, createUser, login, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const {
  buildSyntheticPayrollMonths,
} = require('../fixtures/finance-transactions.synthetic')
// eslint-disable-next-line @typescript-eslint/no-var-requires
const {
  buildSyntheticSummary,
} = require('../fixtures/finance-summary.synthetic')

const base = '/api/dienstplan/lohn/abgleich'
const month = '2026-01'
const overview = `${base}?monat=${month}`
const payment = (id: string) => `${base}/payment-assignments/071000000000${id}`
let api: TestApp
let server: ReturnType<typeof createServer>
let financeDir: string
let owner: Record<string, string>
let station: Record<string, string>
let other: Record<string, string>
let vera: Employee
let mia: Employee

const files = buildSyntheticPayrollMonths()
const bankPeriod = { from: '2026-01-01', to: '2026-09-30' }

const writeSummary = (period: typeof bankPeriod) =>
  writeFile(
    join(financeDir, 'finance-summary.json'),
    JSON.stringify({ ...buildSyntheticSummary(), period })
  )

beforeAll(async () => {
  financeDir = await mkdtemp(join(tmpdir(), 'lohn-abgleich-'))
  await mkdir(join(financeDir, 'transactions'))
  await Promise.all(
    Object.entries(files).map(([month, file]) =>
      writeFile(
        join(financeDir, 'transactions', `${month}.json`),
        JSON.stringify(file)
      )
    )
  )
  await writeSummary(bankPeriod)
  api = await createTestApp({
    app: { hq: { financeDir }, dienstplan: { today: '2026-10-12' } },
  })
  server = createServer(api.app)
  await once(server.listen(0, '127.0.0.1'), 'listening')
  const user = await createUser({
    username: 'test.abgleich',
    role: 'inhaber',
    pin: '4842',
  })
  owner = bearer((await login(api.app, 'test.abgleich')).token)
  other = bearer(await sessionFor(api.app, 'test.abgleich.verkauf', 'verkauf'))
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
  ;[vera, mia] = await Employee.bulkCreate([
    { displayName: 'Vera Beispiel', area: 'buero', entryDate: '2026-01-01' },
    { displayName: 'Mia Test', area: 'buero', entryDate: '2026-01-01' },
    { displayName: 'Bernd Muster', area: 'backstube', entryDate: '2026-01-01' },
  ])
  await EmployeeContract.create({
    employeeId: mia.id,
    validFrom: '2026-01-01',
    employmentType: 'minijob',
    weeklyHours: 6,
    hourlyWageCents: 1600,
  })
  await Shift.create({
    employeeId: mia.id,
    date: '2026-01-31',
    startTime: '22:00',
    endTime: '02:00',
  })
  await request(server)
    .put(`/api/dienstplan/abrechnung/${vera.id}/${month}`)
    .set(owner)
    .send({ grossCents: 123451, netCents: 105000, payoutCents: 102401 })
    .expect(200)
}, 30000)

afterAll(async () => {
  if (server?.listening) await once(server.close(), 'close')
  await api?.close()
  if (financeDir) await rm(financeDir, { recursive: true, force: true })
})

it('liefert alle Abgleichrouten nur in einer persönlichen Inhabersitzung und mit no-store', async () => {
  const calls = [
    () => request(server).get(overview),
    () => request(server).get(`${base}?jahr=2026`),
    () => request(server).put(`${base}/payee-links`).send({}),
    () => request(server).put(payment('0001')).send({}),
    () => request(server).delete(payment('0001')),
    () => request(server).put(`${base}/bar/${vera.id}/${month}`).send({}),
    () => request(server).delete(`${base}/bar/${vera.id}/${month}`),
    () =>
      request(server)
        .put(`${base}/geklaert/person/${month}/${vera.id}`)
        .send({}),
    () => request(server).delete(`${base}/geklaert/sv/${month}`),
    () => request(server).put(`${base}/lohnsteuer-zeitraum/2026`).send({}),
  ]
  for (const call of calls) {
    await call().expect('Cache-Control', 'no-store').expect(401)
    await call().set(other).expect('Cache-Control', 'no-store').expect(403)
    await call().set(station).expect('Cache-Control', 'no-store').expect(403)
  }
})

it('validiert Zeitraum, Person, ID, Datum, Betrag und Vermerk auf der API', async () => {
  const cases: [PromiseLike<request.Response>, string][] = [
    [request(server).get(base).set(owner).expect(400), 'invalid_period'],
    [
      request(server).get(`${overview}&jahr=2026`).set(owner).expect(400),
      'invalid_period',
    ],
    [
      request(server).get(`${base}?jahr=2200`).set(owner).expect(400),
      'invalid_period',
    ],
    [
      request(server).get(`${base}?monat=2026-13`).set(owner).expect(400),
      'invalid_period',
    ],
    [
      request(server)
        .put(`${base}/payee-links`)
        .set(owner)
        .send({ employeeId: '1' })
        .expect(400),
      'invalid_employee',
    ],
    [
      request(server)
        .put(`${base}/payment-assignments/ungueltig`)
        .set(owner)
        .send({})
        .expect(400),
      'invalid_transaction_id',
    ],
    [
      request(server)
        .put(payment('0002'))
        .set(owner)
        .send({ employeeId: vera.id, month })
        .expect(404),
      'wage_payment_not_found',
    ],
    [
      request(server)
        .put(`${base}/bar/${vera.id}/${month}`)
        .set(owner)
        .send({ amountCents: 0 })
        .expect(400),
      'invalid_amount',
    ],
    [
      request(server)
        .put(`${base}/bar/${vera.id}/${month}`)
        .set(owner)
        .send({ amountCents: 121, paidOn: '2026-02-31' })
        .expect(400),
      'invalid_date',
    ],
    [
      request(server)
        .put(`${base}/geklaert/person/${month}/${vera.id}`)
        .set(owner)
        .send({ note: 'x'.repeat(301) })
        .expect(400),
      'invalid_note',
    ],
    [
      request(server)
        .put(`${base}/geklaert/lohnsteuer/2026-02`)
        .set(owner)
        .send({})
        .expect(400),
      'invalid_period',
    ],
    [
      request(server)
        .put(`${base}/lohnsteuer-zeitraum/2026`)
        .set(owner)
        .send({ frequency: 'wöchentlich' })
        .expect(400),
      'invalid_tax_period',
    ],
  ]
  for (const [result, code] of cases) {
    const { body } = await result
    expect(body).toMatchObject({ error: code, message: expect.any(String) })
  }
})

it('wertet einen Bankexport bis zum 2. trotz Folgemonatsdatei als unvollständig', async () => {
  const path = join(financeDir, 'transactions', '2026-02.json')
  const february = files['2026-02']
  try {
    await writeSummary({ ...bankPeriod, to: '2026-02-02' })
    await writeFile(path, JSON.stringify({ ...february, transactions: [] }))
    const { body } = await request(server).get(overview).set(owner).expect(200)
    expect(body.data.bankStatus).toBe('partial-bank-data')
    expect(body.data.unassigned).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: '0710000000000001', amountCents: 61000 }),
      ])
    )
    expect(body.data.sv.actualCents).toBe(30000)
  } finally {
    await writeSummary(bankPeriod)
    await writeFile(path, JSON.stringify(february))
  }
})

it('liest Finanzdateien, bestätigt Zuordnungen, ändert und löscht Einträge mit wertfreiem Audit', async () => {
  const read = () =>
    request(server)
      .get(overview)
      .set(owner)
      .expect('Cache-Control', 'no-store')
      .expect(200)
  const initial = (await read()).body.data
  expect(initial.unassigned.map(({ id }: { id: string }) => id)).toEqual([
    '0710000000000001',
    '0710000000000007',
    '0710000000000009',
  ])
  expect(initial.unassigned[0]).toMatchObject({
    counterparty: 'Beispiel Vera',
    purposeMonth: '2026-02',
    suggestedEmployeeId: vera.id,
  })
  expect(initial.unassigned[0]).not.toHaveProperty('counterparty_iban')
  expect(initial.unassigned[0]).not.toHaveProperty('purpose')
  expect(initial.sv).toMatchObject({ actualCents: 30000, refundsCents: 2701 })
  expect(initial.tax).toMatchObject({
    frequency: 'vierteljaehrlich',
    actualCents: 12000,
  })
  expect(
    initial.rows.find(
      ({ employeeId }: { employeeId: number }) => employeeId === mia.id
    )
  ).toMatchObject({
    plannedMinutes: 120,
    actualCents: null,
    bankDifference: null,
  })

  await request(server)
    .put(`${base}/payee-links`)
    .set(owner)
    .send({ transactionId: '0710000000000001', employeeId: vera.id })
    .expect(200)
  await request(server)
    .put(payment('0015'))
    .set(owner)
    .send({ employeeId: vera.id, month })
    .expect(200)
  const cash = `${base}/bar/${mia.id}/${month}`
  const cashValues = {
    amountCents: 35703,
    paidOn: '2026-02-03',
    note: 'Anderes Testkonto',
  }
  const firstWrites = await Promise.all(
    [0, 1].map(() =>
      request(server).put(cash).set(owner).send(cashValues).expect(200)
    )
  )
  expect(firstWrites.map(({ body }) => body.data.changed).sort()).toEqual([
    false,
    true,
  ])
  const cleared = `${base}/geklaert/person/${month}/${vera.id}`
  await request(server)
    .put(cleared)
    .set(owner)
    .send({ note: 'Korrektur geprüft' })
    .expect(200)
  await request(server)
    .put(`${base}/geklaert/lohnsteuer/${month}`)
    .set(owner)
    .send({ note: 'Quartal geprüft' })
    .expect(200)

  const data = (await read()).body.data
  const byId = (id: number) =>
    data.rows.find(
      ({ employeeId }: { employeeId: number }) => employeeId === id
    )
  expect(byId(vera.id)).toMatchObject({
    transferredCents: 102401,
    statementCents: 102401,
    bankDifference: { cents: 0, flagged: false },
    cleared: { note: 'Korrektur geprüft' },
  })
  expect(byId(mia.id)).toMatchObject({
    actualCents: 35703,
    cash: cashValues,
    bankDifference: null,
  })
  expect(data.tax.cleared.note).toBe('Quartal geprüft')
  await request(server)
    .put(`${base}/lohnsteuer-zeitraum/2026`)
    .set(owner)
    .send({ frequency: 'monatlich' })
    .expect(200)
  expect((await read()).body.data.tax).toMatchObject({
    cleared: null,
    frequency: 'monatlich',
    dueOn: '2026-02-10',
  })

  const annual = await request(server)
    .get(`${base}?jahr=2026`)
    .set(owner)
    .expect(200)
  expect(annual.body.data.bg).toMatchObject({ actualCents: 17300 })
  expect(annual.body.data.payouts.actual).toMatchObject({ cents: 138104 })
  await request(server).delete(cash).set(owner).expect(200)
  await request(server).delete(cleared).set(owner).expect(200)
  await request(server).delete(payment('0015')).set(owner).expect(200)
  expect((await read()).body.data.rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        employeeId: vera.id,
        transferredCents: 100000,
        cleared: null,
      }),
      expect.objectContaining({
        employeeId: mia.id,
        cashCents: null,
        hints: expect.arrayContaining(['no-payment']),
      }),
    ])
  )

  const log = await AuditLog.findAll({
    where: {
      entity: [
        'cash_payout',
        'payee_link',
        'payment_assignment',
        'payroll_reconciliation',
        'payroll_tax_period',
      ],
    },
    order: [['id', 'ASC']],
  })
  expect(
    log.map(({ entity, action, data }) => ({ entity, action, data }))
  ).toEqual([
    { entity: 'payee_link', action: 'create', data: { employeeId: vera.id } },
    {
      entity: 'payment_assignment',
      action: 'create',
      data: { employeeId: vera.id, month },
    },
    {
      entity: 'cash_payout',
      action: 'create',
      data: { employeeId: mia.id, month },
    },
    {
      entity: 'payroll_reconciliation',
      action: 'create',
      data: { scope: 'person', period: month },
    },
    {
      entity: 'payroll_reconciliation',
      action: 'create',
      data: { scope: 'lohnsteuer', period: month },
    },
    { entity: 'payroll_tax_period', action: 'create', data: { year: 2026 } },
    {
      entity: 'cash_payout',
      action: 'delete',
      data: { employeeId: mia.id, month },
    },
    {
      entity: 'payroll_reconciliation',
      action: 'delete',
      data: { scope: 'person', period: month },
    },
    { entity: 'payment_assignment', action: 'delete', data: {} },
  ])
})
