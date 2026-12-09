import { once } from 'node:events'
import { createServer } from 'node:http'
import { QueryTypes } from 'sequelize'
import request from 'supertest'
import { bearer, createUser, login, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'

const base = '/api/dienstplan'
const month = '2027-01'
const json = `${base}/stundenmeldung?monat=${month}`
const csv = `${base}/stundenmeldung.csv?monat=${month}`
const confirm = `${base}/stundenmeldung/${month}/bestaetigung`

const post = (url: string, value: Record<string, unknown>) =>
  request(server).post(`${base}${url}`).set(owner).send(value).expect(201)
const patch = (url: string, value: Record<string, unknown>) =>
  request(server).patch(`${base}${url}`).set(owner).send(value).expect(200)
const get = async (url = json) =>
  (
    await request(server)
      .get(url)
      .set(owner)
      .expect(200)
      .expect('Cache-Control', 'no-store')
  ).body.data
const confirmReport = (checksum: string, targetMonth = month) =>
  request(server)
    .put(`${base}/stundenmeldung/${targetMonth}/bestaetigung`)
    .set(owner)
    .send({ checksum })
    .expect('Cache-Control', 'no-store')

let api: TestApp
let server: ReturnType<typeof createServer>
let owner: Record<string, string>
let seller: Record<string, string>
let station: Record<string, string>
let atStation: Record<string, string>
let ownerId: number

beforeAll(async () => {
  api = await createTestApp({
    app: { dienstplan: { today: '2027-02-01', financeDir: __dirname } },
  })
  server = createServer(api.app)
  await once(server.listen(0, '127.0.0.1'), 'listening')
  const user = await createUser({
    username: 'test.inhaber',
    displayName: 'Vera Beispiel',
    role: 'inhaber',
    pin: '4242',
  })
  ownerId = user.id
  owner = bearer((await login(api.app, user.username)).token)
  seller = bearer(await sessionFor(api.app, 'test.verkauf', 'verkauf'))
  const tablet = await request(server)
    .post('/api/auth/stations')
    .set(owner)
    .send({ name: 'Teststation' })
    .expect(201)
  station = { 'X-Station-Token': tablet.body.data.token }
  const pin = await request(server)
    .post('/api/auth/pin')
    .set(station)
    .send({ userId: ownerId, pin: '4242' })
    .expect(200)
  atStation = bearer(pin.body.data.token)
})

afterAll(async () => {
  if (server?.listening) await once(server.close(), 'close')
  await api.close()
})

it('erlaubt JSON, CSV und Bestätigung nur dem persönlich angemeldeten Inhaber', async () => {
  for (const [headers, status, code] of [
    [{}, 401, 'unauthorized'],
    [station, 401, 'unauthorized'],
    [seller, 403, 'forbidden'],
    [atStation, 403, 'personal_session_required'],
  ] as const) {
    for (const call of [
      request(server).get(json),
      request(server).get(csv),
      request(server).put(confirm),
    ]) {
      const result = await call
        .set(headers)
        .expect(status)
        .expect('Cache-Control', 'no-store')
      expect(result.body).toMatchObject({
        error: code,
        message: expect.any(String),
      })
    }
  }
})

it('meldet ungültige oder fehlende Monate und Prüfsummen auf Deutsch', async () => {
  for (const call of [
    request(server).get(`${base}/stundenmeldung`),
    request(server).get(`${base}/stundenmeldung?monat=2027-01&monat=2027-02`),
    request(server).get(`${base}/stundenmeldung.csv?monat=2027-13`),
    request(server).put(`${base}/stundenmeldung/2027-1/bestaetigung`),
  ]) {
    const { body } = await call
      .set(owner)
      .expect(400)
      .expect('Cache-Control', 'no-store')
    expect(body).toMatchObject({
      error: 'invalid_month',
      message: expect.stringContaining('JJJJ-MM'),
    })
  }
  await request(server)
    .put(confirm)
    .set(owner)
    .send({ checksum: 'Test' })
    .expect(400)
  await request(server)
    .get(csv)
    .query({ pruefsumme: 'Test' })
    .set(owner)
    .expect(400)
})

it('liefert Monatswerte und CSV, bestätigt die Vorschau und erkennt Änderungen mit Audit ohne Werte', async () => {
  const worked = (
    await post('/employees', {
      displayName: '=Bernd; "Muster"',
      area: 'backstube',
      entryDate: '2026-12-01',
    })
  ).body.data.id
  const withoutShifts = (
    await post('/employees', {
      displayName: 'Mia Test',
      area: 'verkauf',
      entryDate: '2027-01-01',
    })
  ).body.data.id
  await post('/employees', {
    displayName: 'Nina Beispiel',
    area: 'buero',
    entryDate: '2027-02-01',
  })
  await createUser({ username: 'gesellschafter.test', role: 'inhaber' })

  const profile = (
    await post('/surcharge-profiles', {
      name: 'Nachtfenster Test',
      rules: [
        {
          kind: 'nacht',
          fromTime: '22:00',
          toTime: '05:00',
          percent: 25,
          validFrom: '2027-01-01',
        },
      ],
    })
  ).body.data.id
  await post(`/employees/${worked}/contracts`, {
    validFrom: '2027-01-01',
    surchargeProfileId: profile,
    meals: { breakfast: true },
  })
  const {
    body: { data: shift },
  } = await post('/shifts', {
    employeeId: worked,
    date: '2027-01-09',
    startTime: '02:00',
    endTime: '10:00',
    breakMinutes: 30,
  })
  await post('/shifts', {
    employeeId: worked,
    date: '2027-01-31',
    startTime: '22:00',
    endTime: '06:00',
  })
  await post('/absences', {
    employeeId: withoutShifts,
    type: 'abwesend',
    startDate: '2027-01-09',
    endDate: '2027-01-09',
  })

  const preview = await get()
  expect(preview).toMatchObject({
    month,
    source: 'plan',
    status: 'open',
    confirmation: null,
  })
  expect(preview.rows).toHaveLength(2)
  expect(preview.rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        employeeId: worked,
        breakfast: true,
        nightWindows: [[1320, 300]],
        hours: expect.objectContaining({
          base: 9.5,
          estg_night_25: 5,
          estg_sunday_50: 2,
        }),
      }),
      expect.objectContaining({
        employeeId: withoutShifts,
        hours: null,
        absentDays: 1,
      }),
    ])
  )
  const next = await get(`${base}/stundenmeldung?monat=2027-02`)
  expect(next.rows).toContainEqual(
    expect.objectContaining({
      employeeId: worked,
      hours: expect.objectContaining({
        base: 6,
        estg_night_40: 4,
        estg_sunday_50: 4,
      }),
    })
  )

  const file = await request(server)
    .get(csv)
    .query({ pruefsumme: preview.checksum })
    .set(owner)
    .expect(200)
    .expect('Cache-Control', 'no-store')
    .expect(
      'Content-Disposition',
      'attachment; filename="stundenmeldung-2027-01.csv"'
    )
    .expect('Content-Type', /text\/csv; charset=utf-8/)
  expect(file.text.split('\r\n')).toEqual([
    '\uFEFFBeschäftigte Person;Grundstunden;Nachtstunden 25 %;Nachtstunden 40 % (0–4 Uhr bei Beginn vor Mitternacht);Sonntagsstunden 50 %;Feiertagsstunden 125 %;Feiertagsstunden 150 %;Sachbezug Frühstück;Urlaubstage;„Abwesend“-Tage',
    expect.stringContaining(
      '"\'=Bernd; ""Muster""";9,50;5,00;0,00;2,00;0,00;0,00;ja;0,00;0,00'
    ),
    'Mia Test;keine Schichten geplant;–;–;–;–;–;nein;0,00;1,00',
    '',
  ])

  const {
    body: { data: confirmed },
  } = await confirmReport(preview.checksum).expect(200)
  expect(confirmed).toMatchObject({
    status: 'confirmed',
    confirmation: {
      confirmedAt: expect.any(String),
      confirmedBy: ownerId,
      displayName: 'Vera Beispiel',
    },
  })
  expect((await confirmReport(preview.checksum).expect(200)).body.data).toEqual(
    confirmed
  )
  expect(await get()).toEqual(confirmed)

  await patch(`/shifts/${shift.id}`, { endTime: '11:00' })
  const changed = await get()
  expect(changed).toMatchObject({
    status: 'changed',
    confirmation: confirmed.confirmation,
  })
  expect(changed.checksum).not.toBe(preview.checksum)
  expect(
    changed.rows.find(
      (row: { employeeId: number }) => row.employeeId === worked
    ).hours.base
  ).toBe(10.5)
  await confirmReport(preview.checksum).expect(409)
  const staleCsv = await request(server)
    .get(csv)
    .query({ pruefsumme: confirmed.checksum })
    .set(owner)
    .expect(409)
    .expect('Cache-Control', 'no-store')
  expect(staleCsv.headers['content-disposition']).toBeUndefined()
  expect(staleCsv.body).toMatchObject({
    error: 'stundenmeldung_changed',
    message: expect.stringContaining('Bitte prüfe die aktuelle Fassung'),
  })
  const currentCsv = await request(server)
    .get(csv)
    .query({ pruefsumme: changed.checksum })
    .set(owner)
    .expect(200)
  expect(currentCsv.text).toContain(';10,50;')
  expect((await request(server).get(csv).set(owner).expect(200)).text).toBe(
    currentCsv.text
  )
  expect(
    (await confirmReport(changed.checksum).expect(200)).body.data.status
  ).toBe('confirmed')
  expect(
    await api.sequelize.query(
      'SELECT month, confirmed_by, checksum FROM hours_reports',
      { type: QueryTypes.SELECT }
    )
  ).toEqual([{ month, confirmed_by: ownerId, checksum: changed.checksum }])

  const audits = await api.sequelize.query<{ data: string }>(
    "SELECT data FROM audit_log WHERE entity = 'hours_report' ORDER BY id",
    { type: QueryTypes.SELECT }
  )
  expect(audits.map((row) => JSON.parse(row.data))).toEqual([
    { message: 'Stundenmeldung 01/2027 bestätigt' },
    { message: 'Stundenmeldung 01/2027 bestätigt' },
  ])
})

it('entwertet die Bestätigung bei gleichen Monatssummen und berücksichtigt beide Monate einer Nachtschicht', async () => {
  const {
    body: { data: employee },
  } = await post('/employees', {
    displayName: 'Nina Muster',
    area: 'backstube',
    entryDate: '2028-07-01',
  })
  const {
    body: { data: daytimeShift },
  } = await post('/shifts', {
    employeeId: employee.id,
    date: '2028-07-26',
    startTime: '09:00',
    endTime: '13:00',
  })
  const {
    body: { data: nightShift },
  } = await post('/shifts', {
    employeeId: employee.id,
    date: '2028-07-31',
    startTime: '22:00',
    endTime: '06:00',
  })
  const july = '2028-07'
  const august = '2028-08'
  const read = (targetMonth: string) =>
    get(`${base}/stundenmeldung?monat=${targetMonth}`)
  const before = await read(july)
  const next = await read(august)
  await confirmReport(before.checksum, july).expect(200)
  await confirmReport(next.checksum, august).expect(200)

  await patch(`/shifts/${daytimeShift.id}`, {
    startTime: '10:00',
    endTime: '14:00',
  })
  const changed = await read(july)
  expect(changed.rows).toEqual(before.rows)
  expect(changed.status).toBe('changed')
  expect((await read(august)).status).toBe('confirmed')

  await confirmReport(changed.checksum, july).expect(200)
  await patch(`/shifts/${nightShift.id}`, { endTime: '07:00' })
  const after = await read(july)
  expect(after.rows).toEqual(before.rows)
  expect(after.status).toBe('changed')
  expect((await read(august)).status).toBe('changed')
})

it('behält beschäftigte Monate ohne Schichten nach einer späteren Deaktivierung bei', async () => {
  const {
    body: { data: employee },
  } = await post('/employees', {
    displayName: 'Ina Test',
    area: 'verkauf',
    entryDate: '2029-01-01',
  })
  const read = (targetMonth: string) =>
    get(`${base}/stundenmeldung?monat=${targetMonth}`)
  const before = await read('2029-01')
  await confirmReport(before.checksum, '2029-01').expect(200)
  await patch(`/employees/${employee.id}`, { active: false })
  await api.sequelize.query(
    "UPDATE audit_log SET created_at = :date WHERE entity = 'employee' AND entity_id = :id AND action = 'deactivate'",
    {
      replacements: {
        date: '2029-03-15 10:00:00.000 +00:00',
        id: String(employee.id),
      },
    }
  )
  const january = await read('2029-01')
  expect(january.status).toBe('confirmed')
  expect(january.rows).toEqual(before.rows)
  const row = expect.objectContaining({
    employeeId: employee.id,
    hours: null,
    cells: expect.arrayContaining(['keine Schichten geplant']),
  })
  expect(january.rows).toContainEqual(row)
  expect((await read('2029-03')).rows).toContainEqual(row)
  expect((await read('2029-04')).rows).not.toContainEqual(row)
})
