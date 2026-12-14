/**
 * TASK-091: Beschäftigungsart „Inhaber (unbezahlt)“ (`mitinhaber`) über die
 * API - Anlegen, Wechsel per „gültig ab“, Stunden, Lohnschätzung,
 * Abrechnung, Stundenmeldung, Urlaubskonto und Szenario. Erfundene Namen.
 */
import { once } from 'events'
import { createServer } from 'http'
import request from 'supertest'
import {
  Employee,
  EmployeeContract,
  PayrollStatement,
  Shift,
} from '../../src/models'
import { bearer, createUser, login } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'

const base = '/api/dienstplan'
let api: TestApp
let server: ReturnType<typeof createServer>
let owner: Record<string, string>
let vera: Employee
let ines: { id: number }

const shift = (employeeId: number, date: string) => ({
  employeeId,
  date,
  startTime: '08:00',
  endTime: '16:00',
})

beforeAll(async () => {
  api = await createTestApp({ app: { dienstplan: { today: '2026-03-20' } } })
  server = createServer(api.app)
  await once(server.listen(0, '127.0.0.1'), 'listening')
  await createUser({ username: 'test.teilhaber', role: 'inhaber', pin: '4843' })
  owner = bearer((await login(api.app, 'test.teilhaber')).token)
  vera = await Employee.create({
    displayName: 'Vera Beispiel',
    area: 'verkauf',
    entryDate: '2026-01-01',
  })
  await EmployeeContract.create({
    employeeId: vera.id,
    validFrom: '2026-01-01',
    employmentType: 'teilzeit',
    employmentConfirmed: true,
    weeklyHours: 20,
    hourlyWageCents: 1600,
    mealBreakfast: true,
  })
})

afterAll(async () => {
  if (server?.listening) await once(server.close(), 'close')
  await api?.close()
})

it('legt eine Gesellschafterin ohne Lohn an und prüft die Beschäftigungsart', async () => {
  const bad = await request(server)
    .post(`${base}/employees`)
    .set(owner)
    .send({
      displayName: 'Ines Teilhaberin',
      area: 'backstube',
      employmentType: 'inhaber',
    })
    .expect(400)
  expect(bad.body.message).toMatch(
    /Beschäftigungsart muss eines von .*mitinhaber/
  )

  const created = await request(server)
    .post(`${base}/employees`)
    .set(owner)
    .send({
      displayName: 'Ines Teilhaberin',
      area: 'backstube',
      employmentType: 'mitinhaber',
      entryDate: '2026-01-01',
      // Ein mitgeschickter Lohn wird nicht gespeichert.
      hourlyWageCents: 1500,
    })
    .expect(201)
  ines = created.body.data
  expect(created.body.data).toMatchObject({
    employmentType: 'mitinhaber',
    hourlyWageCents: null,
    wageComparison: {
      hourlyRateCents: null,
      minimumWage: { status: 'unpaid' },
    },
  })
  expect(created.body.warnings).toBeUndefined()
  const contracts = await request(server)
    .get(`${base}/employees/${ines.id}/contracts`)
    .set(owner)
    .expect(200)
  expect(contracts.body.data).toEqual([
    expect.objectContaining({
      employmentType: 'mitinhaber',
      hourlyWageCents: null,
      wageMode: 'individuell',
      employmentConfirmed: false,
      benefitCents: null,
      meals: { breakfast: false, lunch: false, dinner: false },
      minimumWage: { status: 'unpaid', limitCents: null, warning: null },
    }),
  ])
})

it('wechselt eine Teilzeitkraft per „gültig ab“ zu „Inhaber (unbezahlt)“ und leert die Lohnfelder', async () => {
  const updated = await request(server)
    .patch(`${base}/employees/${vera.id}`)
    .set(owner)
    .send({ employmentType: 'mitinhaber', validFrom: '2026-02-16' })
    .expect(200)
  expect(updated.body.data.employmentType).toBe('mitinhaber')
  const contracts = await request(server)
    .get(`${base}/employees/${vera.id}/contracts`)
    .set(owner)
    .expect(200)
  expect(contracts.body.data).toMatchObject([
    {
      validFrom: '2026-01-01',
      employmentType: 'teilzeit',
      hourlyWageCents: 1600,
    },
    {
      validFrom: '2026-02-16',
      employmentType: 'mitinhaber',
      weeklyHours: 20,
      hourlyWageCents: null,
      employmentConfirmed: false,
      meals: { breakfast: false, lunch: false, dinner: false },
    },
  ])
  await Shift.bulkCreate([
    shift(vera.id, '2026-02-10'),
    shift(vera.id, '2026-02-20'),
    shift(vera.id, '2026-03-03'),
    shift(ines.id, '2026-02-10'),
    shift(ines.id, '2026-03-03'),
  ])
})

it('zeigt die Stunden, aber keinen Lohn und nichts Offenes', async () => {
  const res = await request(server)
    .get(`${base}/hours?month=2026-03`)
    .set(owner)
    .expect(200)
  const rows = res.body.data.rows as {
    employeeId: number
    unpaid?: boolean
    month: Record<string, any>
  }[]
  for (const id of [vera.id, ines.id]) {
    const row = rows.find((item) => item.employeeId === id)
    expect(row).toMatchObject({
      unpaid: true,
      month: {
        unpaid: true,
        plannedMinutes: 480,
        pay: { status: 'unpaid', amountCents: 0 },
        wageCost: { full: { status: 'unpaid', amountCents: 0 } },
        minimumWageWarnings: [],
      },
    })
  }
  expect(res.body.data.totals.month).toMatchObject({
    plannedMinutes: 960,
    missingWageCount: 0,
    wageCost: { full: { amountCents: 0, missingWageCount: 0 } },
  })
})

it('schätzt Lohn nur bis zum Wechsel und ab dann gar nicht mehr', async () => {
  const february = await request(server)
    .get(`${base}/lohn?monat=2026-02`)
    .set(owner)
    .expect(200)
  expect(
    february.body.data.rows.map((row: { employeeId: number }) => row.employeeId)
  ).toEqual([vera.id])
  expect(february.body.data.rows[0].full).toMatchObject({
    hours: { plannedMinutes: 480 },
    components: { base: 480 * (1600 / 60) },
  })

  const march = await request(server)
    .get(`${base}/lohn?monat=2026-03`)
    .set(owner)
    .expect(200)
  expect(march.body.data.rows).toEqual([])

  const detail = await request(server)
    .get(`${base}/lohn/${vera.id}?monat=2026-03`)
    .set(owner)
    .expect(200)
  expect(detail.body.data).toMatchObject({
    employeeId: vera.id,
    unpaid: true,
    full: { status: 'no-employment', grossCents: 0 },
  })

  const scenario = await request(server)
    .post(`${base}/lohn/szenario`)
    .set(owner)
    .send({
      month: '2026-03',
      employeeId: ines.id,
      changes: { contract: { weeklyHours: 10 } },
    })
    .expect(400)
  expect(scenario.body.message).toMatch(/Inhaber \(unbezahlt\)/)
})

it('führt Gesellschafter weder in der Abrechnung noch in der Stundenmeldung', async () => {
  const statements = await request(server)
    .get(`${base}/abrechnung?monat=2026-03`)
    .set(owner)
    .expect(200)
  expect(statements.body.data.employees).toEqual([])
  const february = await request(server)
    .get(`${base}/abrechnung?monat=2026-02`)
    .set(owner)
    .expect(200)
  expect(
    february.body.data.employees.map((row: { id: number }) => row.id)
  ).toEqual([vera.id])

  const rejected = await request(server)
    .put(`${base}/abrechnung/${ines.id}/2026-03`)
    .set(owner)
    .send({ grossCents: 100000, netCents: 80000, payoutCents: 80000 })
    .expect(409)
  expect(rejected.body).toMatchObject({
    error: 'unpaid_employee',
    message: 'Für Inhaber (unbezahlt) gibt es keine Lohnabrechnung.',
  })

  const report = await request(server)
    .get(`${base}/stundenmeldung?monat=2026-02`)
    .set(owner)
    .expect(200)
  expect(report.body.data.rows).toEqual([
    expect.objectContaining({
      employeeId: vera.id,
      minutes: expect.objectContaining({ base: 480 }),
    }),
  ])
  const march = await request(server)
    .get(`${base}/stundenmeldung?monat=2026-03`)
    .set(owner)
    .expect(200)
  expect(march.body.data.rows).toEqual([])
})

it('führt kein Urlaubskonto für Gesellschafter', async () => {
  const res = await request(server)
    .get(`${base}/balance?employeeId=${ines.id}&year=2026`)
    .set(owner)
    .expect(200)
  expect(res.body.data).toMatchObject({
    status: 'unpaid',
    entitlement: null,
    remainingDays: null,
  })
  const list = await request(server)
    .get(`${base}/balance?year=2026`)
    .set(owner)
    .expect(200)
  expect(
    list.body.data.find(
      (row: { employeeId: number }) => row.employeeId === vera.id
    )
  ).toMatchObject({ status: 'no-config', months: 1, fullYear: false })
})

it('lehnt „Inhaber (unbezahlt)“ im Szenario ab und lässt eine erfasste Abrechnung korrigierbar', async () => {
  const scenario = await request(server)
    .post(`${base}/lohn/szenario`)
    .set(owner)
    .send({
      month: '2026-02',
      employeeId: vera.id,
      changes: { contract: { employmentType: 'mitinhaber' } },
    })
    .expect(400)
  expect(scenario.body).toMatchObject({
    error: 'invalid_scenario',
    message: expect.stringMatching(/Inhaber \(unbezahlt\)/),
  })

  // Eine Abrechnung für März, erfasst bevor der Monat unbezahlt wurde.
  await PayrollStatement.create({
    employeeId: vera.id,
    month: '2026-03',
    grossCents: 50000,
    netCents: 40000,
    payoutCents: 40000,
    source: 'manuell',
  })
  const listed = await request(server)
    .get(`${base}/abrechnung?monat=2026-03`)
    .set(owner)
    .expect(200)
  expect(
    listed.body.data.employees.map((row: { id: number }) => row.id)
  ).toEqual([vera.id])
  await request(server)
    .put(`${base}/abrechnung/${vera.id}/2026-03`)
    .set(owner)
    .send({ grossCents: 0, netCents: 0, payoutCents: 0 })
    .expect(200)
})

it('rechnet nach dem Rückwechsel wieder Lohn und zeigt einen fehlenden Lohn als offen', async () => {
  await request(server)
    .post(`${base}/employees/${ines.id}/contracts`)
    .set(owner)
    .send({
      validFrom: '2026-03-16',
      employmentType: 'teilzeit',
      weeklyHours: 10,
    })
    .expect(201)
  const contracts = await request(server)
    .get(`${base}/employees/${ines.id}/contracts`)
    .set(owner)
    .expect(200)
  expect(contracts.body.data.at(-1)).toMatchObject({
    validFrom: '2026-03-16',
    employmentType: 'teilzeit',
    wageMode: 'individuell',
    hourlyWageCents: null,
  })
  await Shift.create(shift(ines.id, '2026-03-17'))
  const hours = await request(server)
    .get(`${base}/hours?month=2026-03`)
    .set(owner)
    .expect(200)
  const row = hours.body.data.rows.find(
    (item: { employeeId: number }) => item.employeeId === ines.id
  )
  expect(row.unpaid).toBeUndefined()
  expect(row.month.plannedMinutes).toBe(960)
  // Nur der bezahlte Teil fehlt beim Lohn - „Stundenlohn offen“, nie 0 €.
  expect(row.month.wageCost.full).toMatchObject({
    status: 'no-wage',
    plannedMinutes: 480,
    amountCents: null,
  })
  const statements = await request(server)
    .get(`${base}/abrechnung?monat=2026-03`)
    .set(owner)
    .expect(200)
  expect(
    statements.body.data.employees.map((item: { id: number }) => item.id)
  ).toContain(ines.id)
})

it('führt eine Gesellschafterin ohne Eintritt in keinem Vormonat und lehnt die Überstunden-Wahl ab', async () => {
  const created = await request(server)
    .post(`${base}/employees`)
    .set(owner)
    .send({
      displayName: 'Lea Gesellschafterin',
      area: 'verkauf',
      employmentType: 'mitinhaber',
    })
    .expect(201)
  const id = created.body.data.id as number
  for (const month of ['2026-01', '2026-02', '2026-03']) {
    const statements = await request(server)
      .get(`${base}/abrechnung?monat=${month}`)
      .set(owner)
      .expect(200)
    expect(
      statements.body.data.employees.map((row: { id: number }) => row.id)
    ).not.toContain(id)
  }
  const choice = await request(server)
    .put(`${base}/lohn/${id}/2026-02/ueberstunden`)
    .set(owner)
    .send({ mode: 'freizeit' })
    .expect(409)
  expect(choice.body).toMatchObject({
    error: 'unpaid_employee',
    message: expect.stringMatching(/Inhaber \(unbezahlt\)/),
  })
})
