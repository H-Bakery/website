import { once } from 'events'
import { createServer } from 'http'
import { QueryTypes } from 'sequelize'
import request from 'supertest'
import {
  AuditLog,
  Employee,
  EmployeeBenefitOverride,
  EmployeeContract,
  OvertimeChoice,
  PayrollStatement,
  Shift,
  WageRate,
} from '../../src/models'
import { bearer, createUser, login, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'

const base = '/api/dienstplan/lohn'
const month = '2026-02'
const overview = `${base}?monat=${month}`
let api: TestApp
let server: ReturnType<typeof createServer>
let owner: Record<string, string>
let station: Record<string, string>
let other: Record<string, string>
let vera: Employee
let bernd: Employee
let inactive: Employee

const detail = (id: number) => `${base}/${id}?monat=${month}`
const choice = (id: number) => `${base}/${id}/${month}/ueberstunden`

beforeAll(async () => {
  api = await createTestApp({ app: { dienstplan: { today: '2026-02-15' } } })
  server = createServer(api.app)
  await once(server.listen(0, '127.0.0.1'), 'listening')
  const user = await createUser({
    username: 'test.monatslohn',
    role: 'inhaber',
    pin: '4842',
  })
  owner = bearer((await login(api.app, 'test.monatslohn')).token)
  other = bearer(await sessionFor(api.app, 'test.lohn.verkauf', 'verkauf'))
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
  ;[vera, bernd, inactive] = await Employee.bulkCreate([
    { displayName: 'Vera Beispiel', area: 'buero', entryDate: '2026-01-01' },
    { displayName: 'Bernd Muster', area: 'backstube', entryDate: '2026-01-01' },
    {
      displayName: 'Mia Test',
      area: 'buero',
      entryDate: '2026-01-01',
      exitDate: '2026-01-31',
      active: false,
    },
  ])
  await EmployeeContract.bulkCreate([
    {
      employeeId: vera.id,
      validFrom: '2026-01-01',
      employmentType: 'teilzeit',
      employmentConfirmed: true,
      weeklyHours: 1.5,
      hourlyWageCents: 1600,
      mealBreakfast: true,
    },
    {
      employeeId: bernd.id,
      validFrom: '2026-01-01',
      employmentType: 'minijob',
      weeklyHours: 6,
      hourlyWageCents: 1800,
    },
    {
      employeeId: inactive.id,
      validFrom: '2026-01-01',
      employmentType: 'teilzeit',
      weeklyHours: 6,
      hourlyWageCents: 1800,
    },
  ])
  await Shift.bulkCreate([
    {
      employeeId: vera.id,
      date: '2026-01-31',
      startTime: '22:00',
      endTime: '02:00',
    },
    {
      employeeId: vera.id,
      date: '2026-02-03',
      startTime: '08:00',
      endTime: '16:00',
    },
    {
      employeeId: bernd.id,
      date: '2026-02-18',
      startTime: '08:00',
      endTime: '16:00',
    },
  ])
  await EmployeeBenefitOverride.create({
    employeeId: vera.id,
    month,
    mealCents: 1250,
    benefitCents: null,
  })
  await request(server)
    .put(`/api/dienstplan/employees/${vera.id}/tax-profiles/2026-02-20`)
    .set(owner)
    .send({
      taxClass: 4,
      factor: 0.875,
      childAllowances: 0.5,
      churchTax: false,
      kvAdditionalRate: 2.45,
      healthInsurance: 'gesetzlich',
      pvChildless: true,
    })
    .expect(201)
}, 30000)

afterAll(async () => {
  if (server?.listening) await once(server.close(), 'close')
  await api?.close()
})

it('erfordert Anmeldung und persönliche Inhabersitzung für alle drei Routen', async () => {
  const calls = [
    () => request(server).get(overview),
    () => request(server).get(detail(vera.id)),
    () => request(server).put(choice(vera.id)).send({ mode: 'freizeit' }),
  ]
  for (const call of calls) {
    await call().expect('Cache-Control', 'no-store').expect(401)
    await call().set(other).expect('Cache-Control', 'no-store').expect(403)
    await call().set(station).expect('Cache-Control', 'no-store').expect(403)
  }
})

it('liefert vor dem ersten Vertragsstand Sachbezug offen und zählt die belegte Monatsabweichung', async () => {
  const person = await Employee.create({
    displayName: 'Noa Probe',
    area: 'fahrer',
    entryDate: null,
  })
  await EmployeeContract.create({
    employeeId: person.id,
    validFrom: '2026-03-01',
    employmentType: 'minijob',
    weeklyHours: 6,
    hourlyWageCents: 1600,
  })
  await EmployeeBenefitOverride.create({
    employeeId: person.id,
    month,
    mealCents: 1200,
    benefitCents: null,
  })
  const {
    body: { data },
  } = await request(server)
    .get(`${overview}&area=fahrer`)
    .set(owner)
    .expect('Cache-Control', 'no-store')
    .expect(200)
  expect(data.rows).toHaveLength(1)
  expect(data.rows[0]).toMatchObject({
    employeeId: person.id,
    full: {
      missing: expect.arrayContaining(['benefit-contract']),
      components: { mealBenefit: 1200, benefit: null, benefitsTotal: null },
    },
  })
  for (const totals of [data.totals.full, data.totals.toDate]) {
    expect(totals.components.benefitsTotal).toEqual({
      value: 1200,
      minimum: true,
      openCount: 1,
    })
  }
})

it('filtert Personen und Summen wie Stunden, lädt den Vortag, Monatsabweichung und Monatsendmerkmal', async () => {
  const {
    body: { data },
  } = await request(server)
    .get(overview)
    .set(owner)
    .expect('Cache-Control', 'no-store')
    .expect(200)
  const hours = await request(server)
    .get(`/api/dienstplan/hours?month=${month}`)
    .set(owner)
    .expect(200)
  expect(
    data.rows.map((row: { employeeId: number }) => row.employeeId)
  ).toEqual(
    hours.body.data.employees.map((person: { id: number }) => person.id)
  )

  const response = await request(server)
    .get(`${overview}&area=buero`)
    .set(owner)
    .expect('Cache-Control', 'no-store')
    .expect(200)
  const individual = await request(server)
    .get(detail(vera.id))
    .set(owner)
    .expect('Cache-Control', 'no-store')
    .expect(200)
  const [row] = response.body.data.rows
  expect(response.body.data.rows).toHaveLength(1)
  expect(individual.body.data).toMatchObject(row)
  expect(individual.body.data.statement).toBeNull()
  expect(individual.body.data.full).toMatchObject({
    contracts: [
      {
        from: '2026-02-01',
        to: '2026-02-28',
        validFrom: '2026-01-01',
        employmentType: 'teilzeit',
        weeklyHours: 1.5,
      },
    ],
    parameters: { year: 2026, wageTax: 'Lohnsteuer nach PAP 2026' },
    payoutDeductions: {
      otherOmission: 'Sonstige Abzüge nicht berücksichtigt.',
    },
  })
  expect(row.full).not.toHaveProperty('contracts')
  expect(JSON.stringify(individual.body.data)).not.toMatch(
    /taxClass|childAllowances|kvAdditionalRate|papInput|otherMinijobCents/
  )
  expect(row).toMatchObject({
    employeeId: vera.id,
    estimated: true,
    phase: 'current',
    asOf: '2026-02-15',
    full: {
      status: 'ok',
      hourlyRateCents: 1600,
      hourlyRateDate: '2026-02-28',
      hours: { plannedMinutes: 600, overtimeMinutes: 240 },
      components: {
        base: 9600,
        overtime: 6400,
        mealBenefit: 1250,
        benefitsTotal: 1250,
      },
      grossCents: 17250,
    },
    toDate: {
      status: 'ok',
      hourlyRateDate: '2026-02-15',
      hours: { plannedMinutes: 600 },
    },
  })
  expect(response.body.data.totals.full.grossCents).toEqual({
    value: 17250,
    minimum: false,
    openCount: 0,
  })
  expect(response.body.data.totals.full).toMatchObject({
    components: {
      benefitsTotal: { value: 1250, minimum: false, openCount: 0 },
    },
    employerContributionsCents: {
      value: row.full.employerContributionsCents,
      minimum: false,
      openCount: 0,
    },
  })
  expect(JSON.stringify(data)).not.toMatch(
    /taxClass|childAllowances|kvAdditionalRate|papInput|otherMinijobCents/
  )
  expect(
    (await request(server).get(detail(inactive.id)).set(owner).expect(200)).body
      .data.full.status
  ).toBe('no-employment')
})

it('liefert nur die Abrechnung der Person und des Monats, mit offenen Beträgen', async () => {
  const own = await PayrollStatement.create({
    employeeId: vera.id,
    month,
    source: 'manuell',
    grossCents: 21000,
    netCents: 19500,
    payoutCents: 19000,
    employerTotalCents: 4500,
  })
  const other = await PayrollStatement.create({
    employeeId: bernd.id,
    month,
    source: 'csv',
    grossCents: 17000,
    kvAgCents: 1800,
  })
  try {
    const fetch = async (url: string) =>
      (
        await request(server)
          .get(url)
          .set(owner)
          .expect('Cache-Control', 'no-store')
          .expect(200)
      ).body.data.statement
    expect(await fetch(detail(vera.id))).toEqual({
      grossCents: 21000,
      netCents: 19500,
      payoutCents: 19000,
      employerTotalCents: 25500,
    })
    expect(await fetch(detail(bernd.id))).toEqual({
      grossCents: 17000,
      netCents: null,
      payoutCents: null,
      employerTotalCents: null,
    })
    expect(await fetch(`${base}/${vera.id}?monat=2026-03`)).toBeNull()
  } finally {
    await other.destroy()
    await own.destroy()
  }
})

it('validiert Monat und Auswahl und hält den Lohn-Namensraum für weitere Routen frei', async () => {
  for (const query of [
    '',
    '?monat=2026-13',
    '?monat=2026-2',
    '?monat=2026-02%0A',
    '?monat=2026-02&monat=2026-03',
  ]) {
    const { body } = await request(server)
      .get(base + query)
      .set(owner)
      .expect('Cache-Control', 'no-store')
      .expect(400)
    expect(body).toMatchObject({
      error: 'invalid_period',
      message: expect.stringContaining('JJJJ-MM'),
    })
  }
  await request(server).get(`${overview}&area=anders`).set(owner).expect(400)
  await request(server)
    .get(`${base}/${vera.id}?monat=2027-13`)
    .set(owner)
    .expect(400)
  const { body } = await request(server)
    .get(detail(99999))
    .set(owner)
    .expect('Cache-Control', 'no-store')
    .expect(404)
  expect(body.error).toBe('employee_not_found')
  for (const route of ['rechner', 'szenario']) {
    const res = await request(server)
      .get(`${base}/${route}`)
      .set(owner)
      .expect(404)
    expect(res.body.error).toBe('not_found')
  }
  await request(server)
    .put(choice(99999))
    .set(owner)
    .send({ mode: 'freizeit' })
    .expect(404)
  await request(server)
    .put(`${base}/${vera.id}/2026-13/ueberstunden`)
    .set(owner)
    .send({ mode: 'freizeit' })
    .expect(400)
  const invalid = await request(server)
    .put(choice(vera.id))
    .set(owner)
    .send({ mode: 'unbekannt' })
    .expect(400)
  expect(invalid.body.error).toBe('invalid_overtime_mode')
})

it('speichert nur die Abweichung, berechnet Guthaben und protokolliert nur Monat und Auswahltext', async () => {
  const put = (mode: string) =>
    request(server)
      .put(choice(vera.id))
      .set(owner)
      .send({ mode })
      .expect('Cache-Control', 'no-store')
      .expect(200)
  await put('auszahlung')
  for (const response of await Promise.all([
    put('freizeit'),
    put('freizeit'),
  ])) {
    expect(response.body.data).toEqual({
      employeeId: vera.id,
      month,
      mode: 'freizeit',
    })
  }
  expect(await OvertimeChoice.count()).toBe(1)
  let response = await request(server)
    .get(detail(vera.id))
    .set(owner)
    .expect(200)
  expect(response.body.data.full).toMatchObject({
    grossCents: 10850,
    overtimeMode: 'freizeit',
    overtimeCreditMinutes: 240,
    components: { overtime: 0 },
  })
  await put('auszahlung')
  await put('auszahlung')
  expect(await OvertimeChoice.count()).toBe(0)
  response = await request(server).get(detail(vera.id)).set(owner).expect(200)
  expect(response.body.data.full.components.overtime).toBe(6400)
  const events = await api.sequelize.query<{ data: string }>(
    "SELECT data FROM audit_log WHERE entity = 'overtime_choice' ORDER BY id",
    { type: QueryTypes.SELECT }
  )
  expect(events.map(({ data }) => JSON.parse(data))).toEqual([
    { message: 'Überstunden 02/2026: Freizeitausgleich' },
    { message: 'Überstunden 02/2026: Auszahlung' },
  ])
})

it('akzeptiert Midijob in den Vertragsstammdaten', async () => {
  const { body } = await request(server)
    .post('/api/dienstplan/employees')
    .set(owner)
    .send({
      displayName: 'Theo Probe',
      area: 'buero',
      entryDate: '2026-02-01',
      employmentType: 'midijob',
      weeklyHours: 24,
      hourlyWageCents: 1600,
      employmentConfirmed: true,
    })
    .expect(201)
  const row = await request(server)
    .get(detail(body.data.id))
    .set(owner)
    .expect(200)
  expect(row.body.data.full.employment).toBe('midijob')
})

describe('POST /api/dienstplan/lohn/rechner', () => {
  const calculator = `${base}/rechner`
  const input = {
    direction: 'net-to-gross',
    month,
    targetNetCents: 53000,
  }

  it('übernimmt ab dem Deaktivierungsmonat ohne Austritt keine Merkmale oder bestätigte Art', async () => {
    const employee = await Employee.create({
      displayName: 'Theo Beispiel',
      area: 'buero',
      entryDate: '2026-01-01',
      active: false,
    })
    await EmployeeContract.create({
      employeeId: employee.id,
      validFrom: '2026-01-01',
      employmentType: 'minijob',
      employmentConfirmed: true,
    })
    await request(server)
      .put(`/api/dienstplan/employees/${employee.id}/tax-profiles/2026-01-01`)
      .set(owner)
      .send({ rvExemptMinijob: true })
      .expect(201)
    const calculate = (month: string) =>
      request(server)
        .post(calculator)
        .set(owner)
        .send({ ...input, month, employeeId: employee.id })
        .expect(200)
    const expectOpenExit = ({
      body: { data },
    }: Awaited<ReturnType<typeof calculate>>) => {
      expect(data.person).toMatchObject({
        confirmedEmploymentType: null,
        profileDate: null,
        message: expect.stringContaining('Austrittsdatum fehlt'),
      })
      expect(data.rows).toHaveLength(3)
      for (const row of data.rows) {
        expect(row).toMatchObject({
          status: 'no-exit',
          message: expect.stringContaining('Austrittsdatum'),
          netCents: null,
          payoutCents: null,
        })
      }
    }

    expectOpenExit(await calculate('2026-01'))
    await AuditLog.create({
      action: 'deactivate',
      entity: 'employee',
      entityId: String(employee.id),
      userId: null,
      createdAt: new Date('2026-02-12T10:00:00Z'),
    })
    const january = await calculate('2026-01')
    expect(january.body.data.person).toMatchObject({
      confirmedEmploymentType: 'minijob',
      profileDate: '2026-01-01',
    })
    expect(january.body.data.rows[0]).toMatchObject({
      status: 'ok',
      netCents: 53000,
    })
    expectOpenExit(await calculate('2026-02'))
    expectOpenExit(await calculate('2026-03'))
  })

  it('erfordert eine persönliche Inhabersitzung und liefert deutsche Validierungsfehler', async () => {
    const call = () => request(server).post(calculator).send(input)
    await call().expect('Cache-Control', 'no-store').expect(401)
    await call().set(other).expect('Cache-Control', 'no-store').expect(403)
    await call().set(station).expect('Cache-Control', 'no-store').expect(403)
    const malformed = await request(server)
      .post(calculator)
      .set(owner)
      .type('json')
      .send('{"assumption":')
      .expect(400)
    expect(malformed.body).toMatchObject({
      error: 'invalid_json',
      message: 'Die Anfrage enthält kein gültiges JSON.',
    })
    for (const [invalid, label] of [
      [{ month: '2026-13' }, 'Monat'],
      [{ targetNetCents: 333.67 }, 'Wunsch-Netto'],
      [{ employeeId: vera.id, assumption: {} }, 'Person oder eigene Annahmen'],
      [{ assumption: { taxClass: 9 } }, 'Steuerklasse'],
      [{ weeklyHours: 8, surcharges: { weeklyHours: 9 } }, 'Nachtstunden'],
    ] as const) {
      const response = await request(server)
        .post(calculator)
        .set(owner)
        .send({ ...input, ...invalid })
        .expect('Cache-Control', 'no-store')
        .expect(400)
      expect(response.body).toMatchObject({
        error: expect.any(String),
        message: expect.stringContaining(label),
      })
    }
  })

  it('liest die Merkmale und bestätigte Art am Monatsende und führt keine Datenbank-Schreibzugriffe aus', async () => {
    await EmployeeContract.create({
      employeeId: vera.id,
      validFrom: '2026-03-01',
      employmentType: 'midijob',
      employmentConfirmed: true,
      weeklyHours: 24,
    })
    await request(server)
      .put(`/api/dienstplan/employees/${vera.id}/tax-profiles/2026-03-01`)
      .set(owner)
      .send({ taxClass: 6 })
      .expect(201)
    const query = jest.spyOn(api.sequelize, 'query')
    try {
      const feb = await request(server)
        .post(calculator)
        .set(owner)
        .send({ ...input, employeeId: vera.id })
        .expect('Cache-Control', 'no-store')
        .expect(200)
      expect(feb.body.data).toMatchObject({
        month,
        estimated: true,
        assumptions: { source: 'employee', profile: null },
        person: {
          name: 'Vera Beispiel',
          confirmedEmploymentType: 'teilzeit',
          profileDate: '2026-02-20',
        },
      })
      expect(feb.body.data.rows[1]).toMatchObject({
        status: 'ok',
        netCents: expect.any(Number),
      })
      const march = await request(server)
        .post(calculator)
        .set(owner)
        .send({ ...input, employeeId: vera.id, month: '2026-03' })
        .expect(200)
      expect(march.body.data.person).toMatchObject({
        confirmedEmploymentType: 'midijob',
        profileDate: '2026-03-01',
      })
      expect(march.body.data.rows[1]).toMatchObject({
        netCents: null,
        status: 'open',
      })
      const assumed = await request(server)
        .post(calculator)
        .set(owner)
        .send({
          month,
          direction: 'gross-to-net',
          grossCents: 45029,
          benefitCents: 2200,
          assumption: { taxClass: 1, rvExemptMinijob: true },
        })
        .expect(200)
      expect(assumed.body.data).toMatchObject({
        person: null,
        assumptions: {
          source: 'assumption',
          profile: { taxClass: 1, rvExemptMinijob: true },
        },
        rows: [
          { employment: 'minijob', netCents: 47229, payoutCents: 45029 },
          { employment: 'midijob', status: 'unreachable' },
          { employment: 'versicherungspflichtig', status: 'unreachable' },
        ],
      })
      const open = await request(server)
        .post(calculator)
        .set(owner)
        .send({ ...input, assumption: { taxClass: null } })
        .expect(200)
      expect(open.body.data.assumptions.source).toBe('open')
      expect(open.body.data.rows[0]).toMatchObject({
        status: 'no-tax-profile',
        netCents: null,
      })
      expect(query).toHaveBeenCalled()
      for (const [sql] of query.mock.calls) {
        expect(sql).not.toMatch(
          /\b(?:INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP)\s/i
        )
      }
    } finally {
      query.mockRestore()
    }
  })
})

describe('Lohnszenario', () => {
  const path = `${base}/szenario`

  it('erfordert eine persönliche Inhabersitzung und prüft Monat und Änderungen', async () => {
    const send = () => request(server).post(path)
    await send().expect('Cache-Control', 'no-store').expect(401)
    await send().set(other).expect('Cache-Control', 'no-store').expect(403)
    await send().set(station).expect('Cache-Control', 'no-store').expect(403)

    for (const body of [
      { month: 'Februar', employeeId: vera.id, changes: {} },
      {
        month,
        employeeId: vera.id,
        changes: { contract: { weeklyHours: -1 } },
      },
      { month, employeeId: vera.id, changes: { taxProfile: { taxClass: 7 } } },
      {
        month,
        employeeId: vera.id,
        changes: { contract: { surchargeProfileId: 9999 } },
      },
      { month, changes: { baseRate: { hourlyCents: 1600, deltaCents: 50 } } },
    ]) {
      const bad = await send()
        .set(owner)
        .send(body)
        .expect('Cache-Control', 'no-store')
        .expect(400)
      expect(bad.body).toMatchObject({
        error: expect.any(String),
        message: expect.stringMatching(/[a-z]/i),
      })
    }
  })

  it('vergleicht mit der vorhandenen Lohnschätzung und führt keine Schreibzugriffe aus', async () => {
    const plan = await request(server)
      .get(detail(vera.id))
      .set(owner)
      .expect(200)
    const query = jest.spyOn(api.sequelize, 'query')
    try {
      const result = await request(server)
        .post(path)
        .set(owner)
        .send({
          month,
          employeeId: vera.id,
          changes: { contract: { weeklyHours: 6.5 } },
        })
        .expect('Cache-Control', 'no-store')
        .expect(200)
      expect(result.body.data).toMatchObject({
        scope: 'person',
        month,
        row: {
          employeeId: vera.id,
          baseMinutes: plan.body.data.full.hours.plannedMinutes,
          scenarioMinutes: 1560,
          canAdopt: true,
          comparison: {
            month: {
              base: { grossCents: { value: plan.body.data.full.grossCents } },
            },
          },
        },
      })
      const identical = await request(server)
        .post(path)
        .set(owner)
        .send({ month, employeeId: vera.id, changes: {} })
        .expect(200)
      expect(identical.body.data.row.comparison.month.delta).toMatchObject({
        grossCents: { value: 0 },
        netCents: { value: 0 },
        payoutCents: { value: 0 },
        employerTotalCents: { value: 0 },
      })
      expect(query).toHaveBeenCalled()
      for (const [sql] of query.mock.calls) {
        expect(sql).not.toMatch(
          /\b(?:INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP)\s/i
        )
      }
    } finally {
      query.mockRestore()
    }
  })

  it('validiert eine Gutschein-Teiländerung gegen den Stand am letzten Beschäftigungstag', async () => {
    const person = await Employee.create({
      displayName: 'Lina Probe',
      area: 'buero',
      entryDate: '2026-02-01',
      exitDate: '2026-02-20',
    })
    await EmployeeContract.bulkCreate([
      {
        employeeId: person.id,
        validFrom: '2026-02-01',
        employmentType: 'teilzeit',
        hourlyWageCents: 1600,
        weeklyHours: 20,
      },
      {
        employeeId: person.id,
        validFrom: '2026-02-10',
        employmentType: 'teilzeit',
        hourlyWageCents: 1600,
        weeklyHours: 20,
        benefitCents: 2000,
        benefitKind: 'gutschein',
        benefitConfirmed: true,
      },
      {
        employeeId: person.id,
        validFrom: '2026-02-21',
        employmentType: 'teilzeit',
        hourlyWageCents: 1600,
        weeklyHours: 20,
      },
    ])
    await Shift.create({
      employeeId: person.id,
      date: '2026-02-03',
      startTime: '08:00',
      endTime: '16:00',
    })
    const post = (employeeId: number) =>
      request(server)
        .post(path)
        .set(owner)
        .send({
          month,
          employeeId,
          changes: { contract: { benefitCents: 3500 } },
        })
    const response = await post(person.id).expect(200)
    expect(response.body.data.row.comparison.month).toMatchObject({
      base: { grossCents: { value: 14800 } },
      scenario: { grossCents: { value: 16300 } },
      delta: { grossCents: { value: 1500 } },
    })
    expect(response.body.data.row.messages).toEqual(
      expect.arrayContaining([expect.stringContaining('Steuerfreiheit offen')])
    )
    const invalid = await post(bernd.id).expect(400)
    expect(invalid.body).toMatchObject({
      error: 'invalid_benefit',
      message: expect.stringContaining('Sachbezugsart'),
    })
  })

  it('erfasst auch ausgeschiedene Personen mit Grundlohn-Stand im Monat ohne Schicht', async () => {
    const person = await Employee.create({
      displayName: 'Theo Probe',
      area: 'buero',
      entryDate: '2026-02-01',
      exitDate: '2026-02-15',
      active: false,
    })
    await EmployeeContract.create({
      employeeId: person.id,
      validFrom: '2026-02-01',
      employmentType: 'teilzeit',
      weeklyHours: 20,
      wageMode: 'grundlohn',
    })
    await WageRate.create({ validFrom: '2026-02-01', hourlyCents: 1600 })
    const response = await request(server)
      .post(path)
      .set(owner)
      .send({ month, changes: { baseRate: { deltaCents: 50 } } })
      .expect(200)
    expect(response.body.data).toMatchObject({
      scope: 'grundlohn',
      rows: [{ employeeId: person.id, hasPlan: false, canAdopt: false }],
      comparison: { month: { delta: { grossCents: { value: 0 } } } },
    })
    expect(response.body.data.rows).toHaveLength(1)
  })
})
