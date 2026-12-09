import { once } from 'events'
import { createServer } from 'http'
import { QueryTypes } from 'sequelize'
import request from 'supertest'
import { EmployeeTaxProfile } from '../../src/models'
import { bearer, createUser, login, sessionFor } from '../helpers/auth'
import { createTestApp, type TestApp } from '../helpers/createTestApp'

const base = '/api/dienstplan'
let api: TestApp
let server: ReturnType<typeof createServer>
let owner: Record<string, string>
let station: Record<string, string>
let staff: Record<string, string>
const client = () => request(server)

beforeAll(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined)
  api = await createTestApp({
    app: { logRequests: true, dienstplan: { today: () => '2027-01-16' } },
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
  const tablet = await client()
    .post('/api/auth/stations')
    .set(owner)
    .send({ name: 'Teststation' })
    .expect(201)
  const pin = await client()
    .post('/api/auth/pin')
    .set('X-Station-Token', tablet.body.data.token)
    .send({ userId: user.id, pin: '4242' })
    .expect(200)
  station = bearer(pin.body.data.token)
})

afterAll(async () => {
  if (server?.listening) await once(server.close(), 'close')
  await api?.close()
  jest.restoreAllMocks()
})

async function employee(fields: Record<string, unknown> = {}) {
  const { body } = await client()
    .post(`${base}/employees`)
    .set(owner)
    .send({
      displayName: 'Mia Test',
      area: 'backstube',
      entryDate: '2027-01-01',
      ...fields,
    })
    .expect(201)
  const id = body.data.id as number
  return { id, path: `${base}/employees/${id}/tax-profiles` }
}

it.each(['get', 'put', 'delete'] as const)(
  'schützt %s mit persönlicher Inhabersitzung',
  async (method) => {
    const path = `${base}/employees/1/tax-profiles${
      method === 'get' ? '' : '/2027-01-01'
    }`
    await client()[method](path).expect(401).expect('Cache-Control', 'no-store')
    const pin = await client()
      [method](path)
      .set(station)
      .expect(403)
      .expect('Cache-Control', 'no-store')
    expect(pin.body.error).toBe('personal_session_required')
    await client()
      [method](path)
      .set(staff)
      .expect(403)
      .expect('Cache-Control', 'no-store')
  }
)

it('legt Stände an, ersetzt fehlende Angaben durch null und auditiert nur den Vorgang', async () => {
  const { id, path } = await employee()
  const winter = {
    taxClass: 4,
    factor: 0.673,
    childAllowances: 1.5,
    churchTax: false,
    healthInsurance: 'gesetzlich',
    kvAdditionalRate: 2.07,
    pvChildless: false,
    pvChildrenUnder25: 2,
    rvExemptMinijob: true,
    minijobFlatTax: false,
    monthlyAllowanceCents: 1425,
    otherMinijobCents: 62800,
  }
  await client()
    .get(path)
    .set(owner)
    .expect(200)
    .expect('Cache-Control', 'no-store')
    .expect({ success: true, data: [] })
  await client()
    .put(`${path}/2027-12-01`)
    .set(owner)
    .send(winter)
    .expect(201)
    .expect('Cache-Control', 'no-store')
    .expect({
      success: true,
      data: { employeeId: id, validFrom: '2027-12-01', ...winter },
    })
  await client().put(`${path}/2027-01-01`).set(owner).send({}).expect(201)

  const list = await client().get(path).set(owner).expect(200)
  expect(
    list.body.data.map((row: { validFrom: string }) => row.validFrom)
  ).toEqual(['2027-01-01', '2027-12-01'])
  expect(list.body.data[1]).toEqual({
    employeeId: id,
    validFrom: '2027-12-01',
    ...winter,
  })
  for (const field of Object.keys(winter))
    expect(list.body.data[0][field]).toBeNull()

  const changed = {
    taxClass: 1,
    healthInsurance: 'privat',
    otherMinijobCents: 0,
  }
  const edited = await client()
    .put(`${path}/2027-12-01`)
    .set(owner)
    .send(changed)
    .expect(200)
  expect(edited.body.data).toMatchObject({
    ...changed,
    factor: null,
    churchTax: null,
    kvAdditionalRate: null,
  })
  await client().put(`${path}/2027-12-01`).set(owner).send(changed).expect(200)
  await client()
    .delete(`${path}/2027-12-01`)
    .set(owner)
    .expect(200)
    .expect('Cache-Control', 'no-store')
  await client().delete(`${path}/2027-12-01`).set(owner).expect(404)
  await client().delete(`${path}/2027-01-01`).set(owner).expect(200)
  await client().get(path).set(owner).expect({ success: true, data: [] })

  const logs = await api.sequelize.query<{ action: string; data: string }>(
    'SELECT action, data FROM audit_log WHERE entity = :entity AND entity_id = :id ORDER BY id',
    {
      type: QueryTypes.SELECT,
      replacements: { entity: 'employee_tax_profile', id: String(id) },
    }
  )
  expect(
    logs.map(({ action, data }) => ({ action, data: JSON.parse(data) }))
  ).toEqual([
    {
      action: 'create',
      data: {
        validFrom: '2027-12-01',
        message: 'Steuermerkmale ab 01.12.2027 angelegt',
      },
    },
    {
      action: 'create',
      data: {
        validFrom: '2027-01-01',
        message: 'Steuermerkmale ab 01.01.2027 angelegt',
      },
    },
    {
      action: 'update',
      data: {
        validFrom: '2027-12-01',
        message: 'Steuermerkmale ab 01.12.2027 geändert',
      },
    },
    {
      action: 'delete',
      data: {
        validFrom: '2027-12-01',
        message: 'Steuermerkmale ab 01.12.2027 gelöscht',
      },
    },
    {
      action: 'delete',
      data: {
        validFrom: '2027-01-01',
        message: 'Steuermerkmale ab 01.01.2027 gelöscht',
      },
    },
  ])
})

it('lässt bei zwei gleichzeitigen Anlegeanfragen nur einen Stand zu', async () => {
  const { id, path } = await employee()
  const url = `${path}/2027-01-01?neu=1`
  const inputs = [
    { taxClass: 4, factor: 0.673, churchTax: true },
    { taxClass: 1, otherMinijobCents: 52345 },
  ]
  const responses = await Promise.all(
    inputs.map((input) => client().put(url).set(owner).send(input))
  )
  expect(responses.map(({ status }) => status).sort()).toEqual([201, 409])
  const winner = responses.findIndex(({ status }) => status === 201)
  expect(responses[winner].body.data).toMatchObject(inputs[winner])
  expect(responses[1 - winner].body).toMatchObject({
    error: 'tax_profile_exists',
    message: expect.stringContaining(
      'Für dieses Datum gibt es bereits einen Stand'
    ),
  })
  expect(responses[1 - winner].headers['cache-control']).toBe('no-store')

  const { body } = await client().get(path).set(owner).expect(200)
  expect(body.data).toEqual([responses[winner].body.data])
  const logs = await api.sequelize.query<{ action: string }>(
    'SELECT action FROM audit_log WHERE entity = :entity AND entity_id = :id',
    {
      type: QueryTypes.SELECT,
      replacements: { entity: 'employee_tax_profile', id: String(id) },
    }
  )
  expect(logs).toEqual([{ action: 'create' }])

  await client().put(`${url}&neu=0`).set(owner).send({}).expect(400).expect({
    success: false,
    error: 'validation_failed',
    message:
      'Zum Anlegen eines neuen Stands muss der Parameter „neu“ den Wert 1 haben.',
  })
})

it('speichert beide Cent-Felder bis 10.000.000 Cent und lehnt höhere Beträge ab', async () => {
  const { path } = await employee()
  const url = `${path}/2027-01-01`
  const amounts = {
    monthlyAllowanceCents: 10_000_000,
    otherMinijobCents: 10_000_000,
  }
  await client().put(url).set(owner).send(amounts).expect(201)
  for (const field of Object.keys(amounts)) {
    const { body } = await client()
      .put(url)
      .set(owner)
      .send({ [field]: 10_000_001 })
      .expect(400)
    expect(body).toMatchObject({
      error: 'validation_failed',
      message: expect.stringContaining('zwischen 0 und 100.000 €'),
    })
  }
  const { body } = await client().get(path).set(owner).expect(200)
  expect(body.data).toMatchObject([amounts])
})

it('validiert Datumsgrenzen und Werte und schützt den Verlauf bei geändertem Austritt', async () => {
  const { id, path } = await employee({ exitDate: '2027-07-18' })
  for (const date of ['2026-12-31', '2027-07-19']) {
    const res = await client()
      .put(`${path}/${date}`)
      .set(owner)
      .send({})
      .expect(400)
    expect(res.body).toMatchObject({
      error: 'valid_from_outside_employment',
      message: expect.stringContaining('Beschäftigungszeit'),
    })
  }
  await client().put(`${path}/2027-02-29`).set(owner).send({}).expect(400)

  const invalidCases: Array<[Record<string, unknown>, string]> = [
    [{ taxClass: 0 }, 'Steuerklasse'],
    [{ taxClass: 7 }, 'Steuerklasse'],
    [{ taxClass: '4' }, 'Steuerklasse'],
    [{ taxClass: 3, factor: 0.5 }, 'Faktor'],
    [{ factor: 0.5 }, 'Faktor'],
    [{ taxClass: 4, factor: 0.0009 }, 'Faktor'],
    [{ taxClass: 4, factor: 1 }, 'Faktor'],
    [{ taxClass: 4, factor: 0.1111 }, 'Faktor'],
    [{ childAllowances: 10.5 }, 'Kinderfreibeträge'],
    [{ childAllowances: 0.25 }, 'Kinderfreibeträge'],
    [{ kvAdditionalRate: 5.01 }, 'Zusatzbeitrag'],
    [{ kvAdditionalRate: 2.071 }, 'Zusatzbeitrag'],
    [{ kvAdditionalRate: -0.01 }, 'Zusatzbeitrag'],
    [{ healthInsurance: 'freiwillig' }, 'krankenversichert'],
    [{ pvChildrenUnder25: 11 }, 'Kinder unter 25'],
    [{ pvChildrenUnder25: 1.5 }, 'Kinder unter 25'],
    [{ churchTax: 1 }, 'Kirchensteuerpflicht'],
    [{ pvChildless: 'nein' }, 'Kinderlosenzuschlag'],
    [{ rvExemptMinijob: 0 }, 'Rentenversicherung'],
    [{ minijobFlatTax: 'true' }, 'Pauschsteuer'],
    [{ monthlyAllowanceCents: -1 }, 'Monatsfreibetrag'],
    [{ otherMinijobCents: 1.5 }, 'anderen Minijob'],
    [{ taxId: 'nur Test' }, 'unbekanntes'],
  ]
  for (const [body, message] of invalidCases) {
    const res = await client()
      .put(`${path}/2027-01-01`)
      .set(owner)
      .send(body)
      .expect(400)
    expect(res.body).toMatchObject({
      error: 'validation_failed',
      message: expect.stringContaining(message),
    })
  }
  await client()
    .put(`${path}/2027-07-18`)
    .set(owner)
    .send({
      taxClass: 4,
      factor: 0.999,
      kvAdditionalRate: 5,
      childAllowances: 10,
      pvChildrenUnder25: 10,
      monthlyAllowanceCents: 0,
    })
    .expect(201)
  const edit = await client()
    .patch(`${base}/employees/${id}`)
    .set(owner)
    .send({ exitDate: '2027-07-17' })
    .expect(409)
  expect(edit.body.error).toBe('tax_profiles_outside_employment')
})

it('verwendet den Monatsstand für die Stundenprüfung und gibt die übrigen Merkmale nur im Verlauf aus', async () => {
  const { id, path } = await employee({
    employmentType: 'minijob',
    hourlyWageCents: 1600,
  })
  const { body: open } = await client()
    .get(`${base}/hours?month=2027-01`)
    .set(owner)
    .expect(200)
  expect(
    open.data.rows.find((row: { employeeId: number }) => row.employeeId === id)
      .month.minijob
  ).toMatchObject({
    otherMinijobCents: null,
    remainingCents: 63300,
  })
  await client()
    .put(`${path}/2027-01-18`)
    .set(owner)
    .send({ otherMinijobCents: 62800, taxClass: 4, factor: 0.633 })
    .expect(201)
  await client()
    .post(`${base}/shifts`)
    .set(owner)
    .send({
      employeeId: id,
      date: '2027-01-20',
      startTime: '07:00',
      endTime: '08:00',
    })
    .expect(201)

  for (const url of [
    `${base}/employees`,
    `${base}?from=2027-01-18&to=2027-01-24`,
  ]) {
    const response = await client().get(url).set(owner).expect(200)
    expect(JSON.stringify(response.body)).not.toMatch(
      /taxProfiles|taxClass|otherMinijobCents|0\.633/
    )
  }
  const profile = await client()
    .get(`${base}/employees/${id}`)
    .set(owner)
    .expect(200)
  const hours = await client()
    .get(`${base}/hours?month=2027-01`)
    .set(owner)
    .expect(200)
  const mini = profile.body.data.hours.month.minijob
  expect(mini).toMatchObject({
    status: 'over',
    plannedCostCents: 1600,
    otherMinijobCents: 62800,
    totalCents: 64400,
    overCents: 1100,
    remainingCents: 0,
  })
  expect(
    hours.body.data.rows.find(
      (row: { employeeId: number }) => row.employeeId === id
    ).month.minijob
  ).toEqual(mini)
  for (const response of [profile, hours]) {
    expect(JSON.stringify(response.body)).not.toMatch(
      /taxProfiles|taxClass|0\.633/
    )
  }
})

it('liefert die Jahresprognose aus Plan, Vertrag und saisonalen Merkmalen nur in persönlicher Inhabersitzung', async () => {
  const { id, path } = await employee({
    employmentType: 'minijob',
    hourlyWageCents: 1500,
    weeklyHours: 3,
  })
  for (const [validFrom, otherMinijobCents] of [
    ['2027-01-01', 0],
    ['2027-12-01', 60000],
  ] as const) {
    await client()
      .put(`${path}/${validFrom}`)
      .set(owner)
      .send({ otherMinijobCents })
      .expect(201)
  }
  await client()
    .post(`${base}/shifts`)
    .set(owner)
    .send({
      employeeId: id,
      date: '2027-12-02',
      startTime: '08:00',
      endTime: '10:00',
    })
    .expect(201)
  await client()
    .put(`${base}/employees/${id}/benefit-overrides/2027-12`)
    .set(owner)
    .send({ mealCents: 1200 })
    .expect(200)
  const profileUrl = `${base}/employees/${id}`
  const hoursUrl = `${base}/hours?month=2027-01&area=backstube`
  for (const url of [profileUrl, hoursUrl]) {
    await client().get(url).expect(401).expect('Cache-Control', 'no-store')
    for (const headers of [staff, station]) {
      await client()
        .get(url)
        .set(headers)
        .expect(403)
        .expect('Cache-Control', 'no-store')
    }
  }
  const profile = await client()
    .get(profileUrl)
    .set(owner)
    .expect(200)
    .expect('Cache-Control', 'no-store')
  const hours = await client()
    .get(hoursUrl)
    .set(owner)
    .expect(200)
    .expect('Cache-Control', 'no-store')
  const forecast = profile.body.data.hours.minijobYearForecast
  expect(forecast).toMatchObject({
    year: 2027,
    limitCents: 759600,
    totalCents: 280200,
    overLimit: false,
    monthsOver: 1,
    otherMinijobTotalCents: 60000,
  })
  expect(forecast.months[0]).toMatchObject({
    source: 'vertrag',
    earningsCents: 19500,
  })
  expect(forecast.months[11]).toMatchObject({
    source: 'plan',
    earningsCents: 65700,
    otherMinijobCents: 60000,
    status: 'over',
  })
  expect(
    hours.body.data.rows.find(
      (row: { employeeId: number }) => row.employeeId === id
    )
  ).toMatchObject({
    minijobYearForecast: forecast,
    month: { plannedMinutes: 0 },
  })

  for (const date of ['2027-12-03', '2027-12-07']) {
    await client()
      .post(`${base}/shifts`)
      .set(owner)
      .send({ employeeId: id, date, startTime: '08:00', endTime: '16:00' })
      .expect(201)
  }
  await client()
    .post(`${base}/absences`)
    .set(owner)
    .send({
      employeeId: id,
      type: 'urlaub',
      status: 'genehmigt',
      startDate: '2027-12-08',
      endDate: '2027-12-08',
    })
    .expect(201)
  const payrollUrl = `${base}/lohn/${id}?monat=2027-12`
  const paid = (await client().get(payrollUrl).set(owner).expect(200)).body.data
    .full
  expect(paid.hours.paidAbsenceMinutes).toBe(90)
  expect(paid.hours.overtimeMinutes).toBeGreaterThan(0)
  const paidProfile = await client().get(profileUrl).set(owner).expect(200)
  expect(
    paidProfile.body.data.hours.minijobYearForecast.months[11].earningsCents
  ).toBe(paid.checks.minijob.totalCents)

  await client()
    .put(`${base}/lohn/${id}/2027-12/ueberstunden`)
    .set(owner)
    .send({ mode: 'freizeit' })
    .expect(200)
  const credit = (await client().get(payrollUrl).set(owner).expect(200)).body
    .data.full
  expect(credit.checks.minijob.totalCents).toBeLessThan(
    paid.checks.minijob.totalCents
  )
  const [creditProfile, creditHours] = await Promise.all([
    client().get(profileUrl).set(owner).expect(200),
    client().get(hoursUrl).set(owner).expect(200),
  ])
  const creditForecast = creditProfile.body.data.hours.minijobYearForecast
  expect(creditForecast.months[11].earningsCents).toBe(
    credit.checks.minijob.totalCents
  )
  expect(
    creditHours.body.data.rows.find(
      (row: { employeeId: number }) => row.employeeId === id
    ).minijobYearForecast
  ).toEqual(creditForecast)
})

it('protokolliert keine Anfragen oder fehlerhaften JSON-Bodies der Merkmalsrouten', async () => {
  const { path } = await employee()
  const log = jest.mocked(console.log)
  const error = jest.spyOn(console, 'error').mockImplementation(() => undefined)
  log.mockClear()
  try {
    await client()
      .put(`${path}/2027-01-01`)
      .set(owner)
      .send({ taxClass: 4, factor: 0.537 })
      .expect(201)
    await client().get(path).set(owner).expect(200)
    await client()
      .put(`${path}/2027-01-01`)
      .set(owner)
      .type('json')
      .send('{"otherMinijobCents":42137,')
      .expect(400)
    await client().delete(`${path}/2027-01-01`).set(owner).expect(200)
    expect(log).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
    await client().get(`${base}/employees`).set(owner).expect(200)
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining(`GET ${base}/employees`)
    )
  } finally {
    error.mockRestore()
  }
})

it('entfernt die Merkmalswerte aus unerwarteten Datenbankfehlern', async () => {
  const { path } = await employee()
  const error = jest.spyOn(console, 'error').mockImplementation(() => undefined)
  const create = jest
    .spyOn(EmployeeTaxProfile, 'create')
    .mockRejectedValueOnce(new Error('Datenbankfehler mit Testwert 48173'))
  try {
    await client()
      .put(`${path}/2027-01-01`)
      .set(owner)
      .send({ otherMinijobCents: 48173 })
      .expect(500)
      .expect({
        success: false,
        error: 'internal_error',
        message: 'Interner Serverfehler.',
      })
    expect(error).toHaveBeenCalledTimes(1)
    expect(String(error.mock.calls[0][1])).toBe(
      'Error: Steuermerkmale konnten nicht verarbeitet werden.'
    )
    await client().get(path).set(owner).expect({ success: true, data: [] })
  } finally {
    create.mockRestore()
    error.mockRestore()
  }
})
