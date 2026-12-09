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
})

it('liefert Monatswerte und CSV, bestätigt die Vorschau und erkennt Änderungen mit Audit ohne Werte', async () => {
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
  const confirmReport = (checksum: string) =>
    request(server)
      .put(confirm)
      .set(owner)
      .send({ checksum })
      .expect('Cache-Control', 'no-store')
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
