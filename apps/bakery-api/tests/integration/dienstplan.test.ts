/**
 * TASK-042 Dienstplan on the real API: access (inhaber, personal session
 * only), employees (no delete, deactivate), entitlements per year, shift
 * templates, shifts (every area, over midnight since TASK-075, no overlap
 * across the date boundary), absences (inside
 * the employment, warnings on shift overlap), the balance and the calendar
 * aggregate. Invented people only.
 */
import { once } from 'events'
import * as fs from 'fs'
import { createServer } from 'http'
import * as os from 'os'
import * as path from 'path'
import request from 'supertest'
import { QueryTypes } from 'sequelize'

import { AuditLog, Employee, Shift, ShiftBatch } from '../../src/models'
import { bearer, createUser, login, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'

jest.setTimeout(30000)

const TODAY = '2026-11-08' // a Sunday
let today = TODAY

let root: string
let api: TestApp
let server: ReturnType<typeof createServer>
let owner: Record<string, string>
let ownerStation: Record<string, string>
const tokens: Record<string, Record<string, string>> = {}
/** Z14: the bakery calendar the app hands to the Dienstplan (`null` = none). */
let calendar: unknown = null
let calendarThrows = false

function writeTargets(content: unknown): void {
  const dir = path.join(root, 'config')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'targets.json'),
    typeof content === 'string' ? content : JSON.stringify(content)
  )
}

const as = () => ({
  get: (url: string) => request(server).get(url).set(owner),
  post: (url: string, body: unknown) =>
    request(server)
      .post(url)
      .set(owner)
      .send(body as object),
  patch: (url: string, body: unknown) =>
    request(server)
      .patch(url)
      .set(owner)
      .send(body as object),
  put: (url: string, body: unknown) =>
    request(server)
      .put(url)
      .set(owner)
      .send(body as object),
  delete: (url: string) => request(server).delete(url).set(owner),
})

async function employee(body: Record<string, unknown>): Promise<number> {
  const res = await as().post('/api/dienstplan/employees', body)
  expect(res.status).toBe(201)
  return res.body.data.id
}

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bakery-dienstplan-'))
  writeTargets({ closed_weekdays: [1] })
  api = await createTestApp({
    app: {
      dienstplan: {
        today: () => today,
        financeDir: root,
        log: () => undefined,
        calendar: () => {
          if (calendarThrows) throw new Error('Kalender kaputt')
          return calendar
        },
      },
    },
  })
  // Keep the loopback server open for the suite so requests reuse one port.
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
  expect(station.status).toBe(201)
  const pin = await request(server)
    .post('/api/auth/pin')
    .set('X-Station-Token', station.body.data.token)
    .send({ userId: ownerUser.id, pin: '4242' })
  expect(pin.status).toBe(200)
  ownerStation = bearer(pin.body.data.token)
})

afterAll(async () => {
  if (server?.listening) await once(server.close(), 'close')
  await api.close()
  fs.rmSync(root, { recursive: true, force: true })
})

const PATHS = [
  '/api/dienstplan?from=2026-11-09&to=2026-11-15',
  '/api/dienstplan/employees',
  '/api/dienstplan/shift-templates',
  '/api/dienstplan/shifts?from=2026-11-09&to=2026-11-15',
  '/api/dienstplan/shift-batches',
  '/api/dienstplan/absences?from=2026-11-09&to=2026-11-15',
  '/api/dienstplan/balance?year=2026',
  '/api/dienstplan/hours?week=2026-11-09',
  // TASK-073: read copy of the Zeiterfassung (not configured here)
  '/api/dienstplan/zeiterfassung/status',
  '/api/dienstplan/ist?monat=2026-11',
]

describe('access: inhaber with a personal session only', () => {
  it.each(PATHS)('%s without a session: 401', async (p) => {
    const res = await request(server).get(p)
    expect(res.status).toBe(401)
    expect(res.body).toMatchObject({ error: 'unauthorized' })
  })

  it.each(
    PATHS.flatMap((p) =>
      ['verkauf', 'backstube', 'fahrer'].map((role) => [p, role])
    )
  )('%s as %s: 403', async (p, role) => {
    const res = await request(server).get(p).set(tokens[role])
    expect(res.status).toBe(403)
    expect(res.body).toMatchObject({
      success: false,
      error: 'forbidden',
      message: expect.any(String),
    })
  })

  it('writes as verkauf: 403', async () => {
    const res = await request(server)
      .post('/api/dienstplan/employees')
      .set(tokens['verkauf'])
      .send({ displayName: 'Max Muster', area: 'verkauf' })
    expect(res.status).toBe(403)
  })

  it.each(PATHS)(
    '%s as inhaber at a PIN station: 403 personal_session_required',
    async (p) => {
      const res = await request(server).get(p).set(ownerStation)
      expect(res.status).toBe(403)
      expect(res.body).toMatchObject({
        error: 'personal_session_required',
        message: expect.any(String),
      })
    }
  )

  it.each(PATHS)('%s as inhaber: 200', async (p) => {
    const res = await request(server).get(p).set(owner)
    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
  })
})

describe('employees', () => {
  it('creates, validates and lists Verkauf first', async () => {
    const backstube = await employee({
      displayName: 'Bruno Beispiel',
      area: 'backstube',
      employmentType: 'vollzeit',
      weeklyHours: 40,
    })
    const verkauf = await employee({
      displayName: 'Anna Probe',
      area: 'verkauf',
      color: '#aa5500',
      note: 'nur vormittags',
    })
    const list = await as().get('/api/dienstplan/employees')
    const ids = list.body.data.map((e: { id: number }) => e.id)
    expect(ids.indexOf(verkauf)).toBeLessThan(ids.indexOf(backstube))
    expect(
      list.body.data.find((e: { id: number }) => e.id === backstube)
    ).toMatchObject({
      weeklyHours: 40,
      employmentType: 'vollzeit',
      active: true,
    })

    for (const body of [
      {},
      { displayName: 'Ohne Bereich' },
      { displayName: 'X', area: 'kasse' },
      { displayName: 'X', area: 'verkauf', color: 'rot' },
      { displayName: 'X', area: 'verkauf', weeklyHours: 99 },
      { displayName: 'X', area: 'verkauf', employmentType: 'praktikum' },
      {
        displayName: 'X',
        area: 'verkauf',
        entryDate: '2026-05-01',
        exitDate: '2026-04-30',
      },
      { displayName: 'X\u0007', area: 'verkauf' },
    ]) {
      const res = await as().post('/api/dienstplan/employees', body)
      expect(res.status).toBe(400)
      expect(res.body).toMatchObject({
        success: false,
        error: expect.any(String),
        message: expect.any(String),
      })
    }
  })

  it('links a login once, deactivates instead of deleting, audits without notes', async () => {
    const user = await createUser({ username: 'test.link', role: 'verkauf' })
    const id = await employee({
      displayName: 'Lena Link',
      area: 'verkauf',
      userId: user.id,
      note: 'geheime Notiz',
    })
    const again = await as().post('/api/dienstplan/employees', {
      displayName: 'Lena Doppelt',
      area: 'verkauf',
      userId: user.id,
    })
    expect(again.status).toBe(409)
    expect(again.body.error).toBe('user_linked')
    const unknownUser = await as().post('/api/dienstplan/employees', {
      displayName: 'Lena Fremd',
      area: 'verkauf',
      userId: 99999,
    })
    expect(unknownUser.status).toBe(400)

    const del = await as().delete(`/api/dienstplan/employees/${id}`)
    expect(del.status).toBe(404)

    const off = await as().patch(`/api/dienstplan/employees/${id}`, {
      active: false,
      note: 'andere Notiz',
    })
    expect(off.status).toBe(200)
    expect(off.body.data).toMatchObject({ active: false, note: 'andere Notiz' })

    const rows = await AuditLog.findAll({
      where: { entity: 'employee', entityId: String(id) },
      order: [['id', 'ASC']],
    })
    expect(rows.map((r) => r.action)).toEqual(['create', 'deactivate'])
    const dump = JSON.stringify(rows.map((r) => r.data))
    expect(dump).not.toContain('Notiz')
    expect(dump).not.toContain('Lena')
    expect(rows[1].data).toMatchObject({
      active: { from: true, to: false },
      noteChanged: true,
    })
  })

  it('404 for an unknown employee', async () => {
    expect((await as().get('/api/dienstplan/employees/99999')).status).toBe(404)
    expect((await as().get('/api/dienstplan/employees/abc')).status).toBe(404)
    const res = await as().patch('/api/dienstplan/employees/99999', {
      active: false,
    })
    expect(res.status).toBe(404)
    expect(res.body.error).toBe('employee_not_found')
  })
})

describe('entitlements and balance', () => {
  it('no entitlement: no-config with remaining null; then pro-rata on entry', async () => {
    const id = await employee({
      displayName: 'Erika Beispiel',
      area: 'verkauf',
      entryDate: '2026-07-01',
    })
    const none = await as().get(
      `/api/dienstplan/balance?year=2026&employeeId=${id}`
    )
    expect(none.status).toBe(200)
    expect(none.body.data).toMatchObject({
      employeeId: id,
      status: 'no-config',
      remainingDays: null,
      entitlementDays: null,
    })

    const put = await as().put(
      `/api/dienstplan/employees/${id}/entitlements/2026`,
      { entitlementDays: 24, carryoverDays: null }
    )
    expect(put.status).toBe(200)
    expect(put.body.data).toEqual({
      employeeId: id,
      year: 2026,
      entitlementDays: 24,
      carryoverDays: null,
    })
    const samePut = await as().put(
      `/api/dienstplan/employees/${id}/entitlements/2026`,
      { entitlementDays: 24 }
    )
    expect(samePut.status).toBe(200)
    expect(samePut.body.data.entitlementDays).toBe(24)
    const entitlementAudit = await AuditLog.findAll({
      where: { entity: 'vacation_entitlement', entityId: `${id}/2026` },
    })
    expect(entitlementAudit.map((a) => a.action)).toEqual(['create'])
    const bad = await as().put(
      `/api/dienstplan/employees/${id}/entitlements/2026`,
      { entitlementDays: -1 }
    )
    expect(bad.status).toBe(400)
    const badYear = await as().put(
      `/api/dienstplan/employees/${id}/entitlements/26`,
      { entitlementDays: 20 }
    )
    expect(badYear.status).toBe(400)

    // Di 2026-07-07 … So 2026-07-12 = 6 days, approved
    const absence = await as().post('/api/dienstplan/absences', {
      employeeId: id,
      type: 'urlaub',
      status: 'genehmigt',
      startDate: '2026-07-07',
      endDate: '2026-07-12',
    })
    expect(absence.status).toBe(201)
    expect(absence.body.data.days).toBe(6)

    const profile = await as().get(`/api/dienstplan/employees/${id}?year=2026`)
    expect(profile.status).toBe(200)
    expect(profile.body.data.balance).toMatchObject({
      status: 'ok',
      entitlementDays: 24,
      entitlement: 12,
      months: 6,
      approvedDays: 6,
      remainingDays: 6,
    })
    expect(profile.body.data.entitlements).toHaveLength(1)
    expect(profile.body.data.absences).toHaveLength(1)
    expect(profile.body.data.closedWeekdays).toEqual({
      weekdays: [1],
      source: 'config',
    })

    const all = await as().get('/api/dienstplan/balance?year=2026')
    expect(
      all.body.data.find((b: { employeeId: number }) => b.employeeId === id)
    ).toMatchObject({ displayName: 'Erika Beispiel', status: 'ok' })
    // not employed in 2025: left out of the list
    const y2025 = await as().get('/api/dienstplan/balance?year=2025')
    expect(
      y2025.body.data.some((b: { employeeId: number }) => b.employeeId === id)
    ).toBe(false)
  })
})

describe('shift templates', () => {
  it('CRUD with time checks', async () => {
    const created = await as().post('/api/dienstplan/shift-templates', {
      name: 'Früh',
      startTime: '06:00',
      endTime: '12:00',
      breakMinutes: 15,
    })
    expect(created.status).toBe(201)
    const id = created.body.data.id
    // TASK-075: end before start = ends the next day - a night template
    // is fine; start equal to end is not a shift.
    const night = await as().post('/api/dienstplan/shift-templates', {
      name: 'Nacht',
      startTime: '22:00',
      endTime: '02:00',
    })
    expect(night.status).toBe(201)
    expect(
      (
        await as().delete(
          `/api/dienstplan/shift-templates/${night.body.data.id}`
        )
      ).status
    ).toBe(200)
    const bad = await as().post('/api/dienstplan/shift-templates', {
      name: 'Leer',
      startTime: '22:00',
      endTime: '22:00',
    })
    expect(bad.status).toBe(400)
    expect(bad.body.error).toBe('same_start_end')
    const changed = await as().patch(`/api/dienstplan/shift-templates/${id}`, {
      endTime: '12:30',
    })
    expect(changed.body.data).toMatchObject({
      name: 'Früh',
      startTime: '06:00',
      endTime: '12:30',
      breakMinutes: 15,
    })
    const same = await as().patch(`/api/dienstplan/shift-templates/${id}`, {
      name: 'Früh',
      endTime: '12:30',
    })
    expect(same.status).toBe(200)
    const templateAudit = await AuditLog.findAll({
      where: { entity: 'shift_template', entityId: String(id) },
    })
    expect(templateAudit.map((a) => a.action)).toEqual(['create', 'update'])
    expect(
      (await as().delete(`/api/dienstplan/shift-templates/${id}`)).status
    ).toBe(200)
    expect(
      (await as().delete(`/api/dienstplan/shift-templates/${id}`)).status
    ).toBe(404)
  })
})

describe('shifts', () => {
  let verkauf: number
  let backstube: number
  let templateId: number

  beforeAll(async () => {
    verkauf = await employee({
      displayName: 'Max Muster',
      area: 'verkauf',
      exitDate: '2026-12-31',
    })
    backstube = await employee({
      displayName: 'Paula Probe',
      area: 'backstube',
    })
    templateId = (
      await as().post('/api/dienstplan/shift-templates', {
        name: 'Spät',
        startTime: '12:00',
        endTime: '18:00',
        breakMinutes: 30,
      })
    ).body.data.id
  })

  it('creates a shift from a template, in every area (since 2026-11-08)', async () => {
    const res = await as().post('/api/dienstplan/shifts', {
      employeeId: verkauf,
      date: '2026-11-10',
      templateId,
    })
    expect(res.status).toBe(201)
    expect(res.body.data).toMatchObject({
      employeeId: verkauf,
      date: '2026-11-10',
      startTime: '12:00',
      endTime: '18:00',
      breakMinutes: 30,
      minutes: 330,
    })
    expect(res.body.warnings).toEqual([])

    const other = await as().post('/api/dienstplan/shifts', {
      employeeId: backstube,
      date: '2026-11-10',
      startTime: '04:00',
      endTime: '10:00',
    })
    // Backstube gets shifts too (owner decision 2026-11-08)
    expect(other.status).toBe(201)
    expect(other.body.data).toMatchObject({
      employeeId: backstube,
      minutes: 360,
    })
  })

  it('rejects start equal to end, overlaps and days outside the employment', async () => {
    // Over midnight is allowed since TASK-075 (own describe block below);
    // start equal to end is not a shift.
    const empty = await as().post('/api/dienstplan/shifts', {
      employeeId: verkauf,
      date: '2026-11-11',
      startTime: '20:00',
      endTime: '20:00',
    })
    expect(empty.status).toBe(400)
    expect(empty.body.error).toBe('same_start_end')

    const overlap = await as().post('/api/dienstplan/shifts', {
      employeeId: verkauf,
      date: '2026-11-10',
      startTime: '06:00',
      endTime: '12:30',
    })
    expect(overlap.status).toBe(409)
    expect(overlap.body.error).toBe('shift_overlap')

    const adjacent = await as().post('/api/dienstplan/shifts', {
      employeeId: verkauf,
      date: '2026-11-10',
      startTime: '06:00',
      endTime: '12:00',
    })
    expect(adjacent.status).toBe(201)

    const after = await as().post('/api/dienstplan/shifts', {
      employeeId: verkauf,
      date: '2027-01-05',
      startTime: '06:00',
      endTime: '12:00',
    })
    expect(after.status).toBe(400)
    expect(after.body.error).toBe('outside_employment')
  })

  it('speichert eine Schicht mit zu kurzer Pause und liefert den Hinweis beim Schreiben und Lesen', async () => {
    const date = '2030-11-18'
    const { body: created } = await as()
      .post('/api/dienstplan/shifts', {
        employeeId: backstube,
        date,
        startTime: '06:00',
        endTime: '14:00',
      })
      .expect(201)
    const warning = {
      code: 'break_too_short',
      message: expect.stringMatching(
        /mindestens 30 min Pause.*Geplant: 0 min\./
      ),
      workMinutes: 480,
      breakMinutes: 0,
      requiredMinutes: 30,
    }
    expect(created.data.breakWarning).toEqual(warning)
    expect(created.warnings).toEqual([
      expect.objectContaining({ code: 'closed_day' }),
      warning,
    ])

    const calendarPath = `/api/dienstplan?from=${date}&to=${date}`
    const shiftPath = `/api/dienstplan/shifts/${created.data.id}`
    const savedShift = async () => {
      const { body } = await as().get(calendarPath).expect(200)
      return body.data.shifts.find(
        (shift: { id: number }) => shift.id === created.data.id
      )
    }
    expect(await savedShift()).toMatchObject({ breakWarning: warning })

    const { body: noted } = await as()
      .patch(shiftPath, { note: 'Vertretung' })
      .expect(200)
    expect(noted.data.breakWarning).toEqual(warning)
    expect(noted.warnings).toEqual([warning])

    const { body: unchanged } = await as()
      .patch(shiftPath, { note: 'Vertretung' })
      .expect(200)
    expect(unchanged.data.breakWarning).toEqual(warning)
    expect(unchanged.warnings).toEqual([warning])

    const { body: corrected } = await as()
      .patch(shiftPath, { breakMinutes: 30 })
      .expect(200)
    expect(corrected.data.breakWarning).toBeNull()
    expect(corrected.warnings).toEqual([
      expect.objectContaining({ code: 'closed_day' }),
    ])
    expect(await savedShift()).toMatchObject({ breakWarning: null })
  })

  it('warns on a closed day and on an absence, edits and deletes', async () => {
    const monday = await as().post('/api/dienstplan/shifts', {
      employeeId: verkauf,
      date: '2026-11-16',
      startTime: '06:00',
      endTime: '12:00',
    })
    expect(monday.status).toBe(201)
    expect(monday.body.warnings).toEqual([
      expect.objectContaining({ code: 'closed_day' }),
    ])

    const absence = await as().post('/api/dienstplan/absences', {
      employeeId: verkauf,
      type: 'frei',
      startDate: '2026-11-17',
    })
    expect(absence.status).toBe(201)
    const shift = await as().post('/api/dienstplan/shifts', {
      employeeId: verkauf,
      date: '2026-11-17',
      startTime: '06:00',
      endTime: '12:00',
      note: 'Vertretung',
    })
    expect(shift.status).toBe(201)
    expect(shift.body.warnings).toEqual([
      expect.objectContaining({ code: 'absence_overlap' }),
    ])

    const moved = await as().patch(
      `/api/dienstplan/shifts/${shift.body.data.id}`,
      { date: '2026-11-18' }
    )
    expect(moved.status).toBe(200)
    expect(moved.body.data).toMatchObject({
      date: '2026-11-18',
      startTime: '06:00',
      note: 'Vertretung',
    })
    expect(moved.body.warnings).toEqual([])

    const shiftAudits = async () =>
      AuditLog.count({
        where: { entity: 'shift', entityId: String(shift.body.data.id) },
      })
    const auditsBefore = await shiftAudits()
    const same = await as().patch(
      `/api/dienstplan/shifts/${shift.body.data.id}`,
      { date: '2026-11-18', startTime: '06:00', note: 'Vertretung' }
    )
    expect(same.status).toBe(200)
    expect(same.body.data).toMatchObject({ date: '2026-11-18' })
    expect(await shiftAudits()).toBe(auditsBefore)

    expect(
      (await as().delete(`/api/dienstplan/shifts/${shift.body.data.id}`)).status
    ).toBe(200)
    expect(
      (await as().delete(`/api/dienstplan/shifts/${shift.body.data.id}`)).status
    ).toBe(404)

    const list = await as().get(
      `/api/dienstplan/shifts?from=2026-11-09&to=2026-11-22&employeeId=${verkauf}`
    )
    expect(list.body.data.map((s: { date: string }) => s.date)).toEqual([
      '2026-11-10',
      '2026-11-10',
      '2026-11-16',
    ])
    const audit = await AuditLog.findAll({ where: { entity: 'shift' } })
    expect(JSON.stringify(audit.map((a) => a.data))).not.toContain('Vertretung')
  })

  it('a deactivated person cannot be planned; an area change keeps the shifts', async () => {
    const change = await as().patch(`/api/dienstplan/employees/${verkauf}`, {
      area: 'buero',
    })
    expect(change.status).toBe(200)
    expect(change.body.data.area).toBe('buero')
    const back = await as().patch(`/api/dienstplan/employees/${verkauf}`, {
      area: 'verkauf',
    })
    expect(back.status).toBe(200)

    const exitEarly = await as().patch(`/api/dienstplan/employees/${verkauf}`, {
      exitDate: '2026-11-12',
    })
    expect(exitEarly.status).toBe(409)
    expect(exitEarly.body.error).toBe('entries_outside_employment')

    const off = await as().patch(`/api/dienstplan/employees/${verkauf}`, {
      active: false,
    })
    expect(off.status).toBe(409)
    expect(off.body).toMatchObject({
      error: 'has_shifts',
      message: expect.stringContaining('deaktivieren'),
    })
    const still = await as().get(`/api/dienstplan/employees/${verkauf}`)
    expect(still.body.data.employee.active).toBe(true)

    const temp = await employee({ displayName: 'Tim Test', area: 'verkauf' })
    await as().patch(`/api/dienstplan/employees/${temp}`, { active: false })
    const res = await as().post('/api/dienstplan/shifts', {
      employeeId: temp,
      date: '2026-11-12',
      startTime: '06:00',
      endTime: '12:00',
    })
    expect(res.status).toBe(409)
    expect(res.body.error).toBe('employee_inactive')
  })

  it('validates the range of list queries', async () => {
    for (const q of [
      '',
      '?from=2026-11-10',
      '?from=2026-11-10&to=2026-11-01',
      '?from=2026-01-01&to=2027-06-01',
      '?from=2026-02-30&to=2026-03-01',
    ]) {
      const res = await as().get(`/api/dienstplan/shifts${q}`)
      expect(res.status).toBe(400)
      expect(res.body.error).toBe('invalid_range')
    }
  })
})

describe('absences', () => {
  let id: number

  beforeAll(async () => {
    id = await employee({
      displayName: 'Frida Fahrer',
      area: 'fahrer',
      entryDate: '2026-01-01',
    })
  })

  it('validates type, half day and employment period', async () => {
    const base = { employeeId: id, startDate: '2026-11-11' }
    for (const [body, code] of [
      [{ ...base, type: 'krank' }, 'validation_failed'],
      [{ ...base, type: 'urlaub', status: 'beantragt' }, 'validation_failed'],
      [
        { ...base, type: 'urlaub', endDate: '2026-11-12', halfDay: true },
        'half_day_range',
      ],
      [{ ...base, type: 'urlaub', endDate: '2026-11-10' }, 'invalid_range'],
      [
        { employeeId: id, type: 'urlaub', startDate: '2025-12-30' },
        'outside_employment',
      ],
    ] as const) {
      const res = await as().post('/api/dienstplan/absences', body)
      expect(res.status).toBe(400)
      expect(res.body.error).toBe(code)
    }
    const unknown = await as().post('/api/dienstplan/absences', {
      ...base,
      employeeId: 99999,
      type: 'urlaub',
    })
    expect(unknown.status).toBe(404)
  })

  it('half day on 24.12. counts 0.5; overlapping absences are refused', async () => {
    const half = await as().post('/api/dienstplan/absences', {
      employeeId: id,
      type: 'urlaub',
      status: 'genehmigt',
      startDate: '2026-12-24',
      halfDay: true,
    })
    expect(half.status).toBe(201)
    expect(half.body.data).toMatchObject({
      startDate: '2026-12-24',
      endDate: '2026-12-24',
      halfDay: true,
      days: 0.5,
      status: 'genehmigt',
    })
    const clash = await as().post('/api/dienstplan/absences', {
      employeeId: id,
      type: 'frei',
      startDate: '2026-12-22',
      endDate: '2026-12-27',
    })
    expect(clash.status).toBe(409)
    expect(clash.body.error).toBe('absence_overlap')

    const planned = await as().post('/api/dienstplan/absences', {
      employeeId: id,
      type: 'urlaub',
      startDate: '2026-12-29',
      endDate: '2027-01-02',
    })
    expect(planned.status).toBe(201)
    expect(planned.body.data.status).toBe('geplant')
    // 29, 30 = 2; 31 = 0.5; 01.01. = 0; 02.01. = 1
    expect(planned.body.data.days).toBe(3.5)

    const approved = await as().patch(
      `/api/dienstplan/absences/${planned.body.data.id}`,
      { status: 'genehmigt' }
    )
    expect(approved.status).toBe(200)
    expect(approved.body.data.status).toBe('genehmigt')
    const again = await as().patch(
      `/api/dienstplan/absences/${planned.body.data.id}`,
      { status: 'genehmigt', endDate: '2027-01-02' }
    )
    expect(again.status).toBe(200)
    expect(again.body.data.days).toBe(3.5)
    const plannedAudit = await AuditLog.findAll({
      where: { entity: 'absence', entityId: String(planned.body.data.id) },
    })
    expect(plannedAudit.map((a) => a.action)).toEqual(['create', 'update'])

    const list = await as().get(
      `/api/dienstplan/absences?from=2027-01-01&to=2027-01-31&employeeId=${id}`
    )
    expect(list.body.data).toHaveLength(1)

    const del = await as().delete(
      `/api/dienstplan/absences/${half.body.data.id}`
    )
    expect(del.status).toBe(200)
    const audit = await AuditLog.findAll({
      where: { entity: 'absence', entityId: String(half.body.data.id) },
      order: [['id', 'ASC']],
    })
    expect(audit.map((a) => a.action)).toEqual(['create', 'delete'])
  })

  it('profile shows the share of an absence inside the shown year', async () => {
    // left over from the test above: Urlaub 29.12.2026-02.01.2027, approved
    const y2026 = await as().get(`/api/dienstplan/employees/${id}?year=2026`)
    expect(y2026.status).toBe(200)
    const across = y2026.body.data.absences.find(
      (a: { endDate: string }) => a.endDate === '2027-01-02'
    )
    // whole range 3.5; in 2026: 29., 30. = 2 + 31.12. = 0.5
    expect(across).toMatchObject({ days: 3.5, daysInYear: 2.5 })
    expect(y2026.body.data.balance.approvedDays).toBe(2.5)

    const y2027 = await as().get(`/api/dienstplan/employees/${id}?year=2027`)
    expect(y2027.body.data.absences).toEqual([
      expect.objectContaining({ days: 3.5, daysInYear: 1 }),
    ])
  })

  it('warns when the absence covers shifts', async () => {
    const seller = await employee({
      displayName: 'Sina Schicht',
      area: 'verkauf',
    })
    await as().post('/api/dienstplan/shifts', {
      employeeId: seller,
      date: '2026-11-19',
      startTime: '06:00',
      endTime: '12:00',
    })
    const res = await as().post('/api/dienstplan/absences', {
      employeeId: seller,
      type: 'urlaub',
      startDate: '2026-11-18',
      endDate: '2026-11-20',
    })
    expect(res.status).toBe(201)
    expect(res.body.warnings).toEqual([
      expect.objectContaining({
        code: 'shift_overlap',
        message: expect.stringContaining('19.11.2026'),
      }),
    ])
  })
})

describe('calendar aggregate', () => {
  it('returns employees, shifts, absences and days with holidays, Ruhetag, weights and Verkauf besetzt', async () => {
    const res = await as().get('/api/dienstplan?from=2026-11-16&to=2026-11-22')
    expect(res.status).toBe(200)
    const data = res.body.data
    expect(data).toMatchObject({
      from: '2026-11-16',
      to: '2026-11-22',
      today: TODAY,
      closedWeekdays: { weekdays: [1], source: 'config' },
    })
    expect(data.days).toHaveLength(7)
    expect(data.days[0]).toMatchObject({
      date: '2026-11-16',
      weekday: 1,
      restDay: true,
      closed: true,
      weight: 0,
      holidayName: null,
    })
    // Max Muster has a shift on Monday the 16th (closed day, still counted)
    expect(data.days[0].verkaufBesetzt).toBe(1)
    // Sina Schicht's shift on the 19th is covered by her vacation
    const thu = data.days.find((d: { date: string }) => d.date === '2026-11-19')
    expect(thu.verkaufBesetzt).toBe(0)
    expect(data.shifts.length).toBeGreaterThan(0)
    expect(data.absences.length).toBeGreaterThan(0)
    expect(data.employees[0].area).toBe('verkauf')
    // inactive people without entries in the range are left out
    expect(
      data.employees.some(
        (e: { displayName: string }) => e.displayName === 'Tim Test'
      )
    ).toBe(false)
  })

  it('names holidays and halves 24.12.', async () => {
    const res = await as().get('/api/dienstplan?from=2026-12-24&to=2026-12-26')
    expect(
      res.body.data.days.map((d: Record<string, unknown>) => [
        d.date,
        d.holidayName,
        d.weight,
      ])
    ).toEqual([
      ['2026-12-24', null, 0.5],
      ['2026-12-25', '1. Weihnachtstag', 0],
      ['2026-12-26', '2. Weihnachtstag', 0],
    ])
  })

  it('delivers opening hours, the Verkauf Besetzung and planned vs. target hours', async () => {
    const lena = await employee({
      displayName: 'Lena Laden',
      entryDate: '2026-11-01',
      area: 'verkauf',
      weeklyHours: 30,
    })
    const kai = await employee({ displayName: 'Kai Kasse', area: 'verkauf' })
    const bruno = await employee({
      displayName: 'Bruno Brot',
      area: 'backstube',
    })
    for (const body of [
      // Tue 01.12.: Lena 05:30-10:00, Kai 10:00-13:00, Bruno (Backstube)
      {
        employeeId: lena,
        date: '2026-12-01',
        startTime: '05:30',
        endTime: '10:00',
        breakMinutes: 30,
      },
      {
        employeeId: kai,
        date: '2026-12-01',
        startTime: '10:00',
        endTime: '13:00',
      },
      {
        employeeId: bruno,
        date: '2026-12-01',
        startTime: '03:00',
        endTime: '09:00',
      },
      // in today's week (02.11.-08.11.)
      {
        employeeId: lena,
        date: '2026-11-07',
        startTime: '06:00',
        endTime: '12:00',
      },
    ]) {
      const res = await as().post('/api/dienstplan/shifts', body)
      expect(res.status).toBe(201)
    }
    const vacation = await as().post('/api/dienstplan/absences', {
      employeeId: lena,
      type: 'urlaub',
      startDate: '2026-12-03',
    })
    expect(vacation.status).toBe(201)

    const res = await as().get('/api/dienstplan?from=2026-11-30&to=2026-12-06')
    expect(res.status).toBe(200)
    const { days, hours } = res.body.data
    const day = (date: string) =>
      days.find((d: { date: string }) => d.date === date)
    expect(day('2026-11-30')).toMatchObject({
      closed: true,
      openingHours: null,
      besetzung: null,
    })
    expect(day('2026-12-01')).toMatchObject({
      openingHours: { opens: '05:30', closes: '13:30' },
      verkaufBesetzt: 2,
      besetzung: {
        opens: '05:30',
        closes: '13:30',
        segments: [
          { from: '05:30', to: '10:00', employeeIds: [lena] },
          { from: '10:00', to: '13:00', employeeIds: [kai] },
          { from: '13:00', to: '13:30', employeeIds: [] },
        ],
        gaps: [{ from: '13:00', to: '13:30' }],
        breakCover: [
          {
            employeeId: lena,
            breakMinutes: 30,
            window: { from: '05:30', to: '09:30' },
            covered: false,
            coveredBy: [],
            outsideOpeningHours: false,
          },
        ],
        covered: false,
      },
    })
    expect(day('2026-12-05').openingHours).toEqual({
      opens: '05:30',
      closes: '12:30',
    })
    expect(day('2026-12-06')).toMatchObject({
      openingHours: { opens: '08:00', closes: '11:00' },
      besetzung: { gaps: [{ from: '08:00', to: '11:00' }], covered: false },
    })

    const of = (id: number) =>
      hours.find((h: { employeeId: number }) => h.employeeId === id)
    expect(hours).toHaveLength(res.body.data.employees.length)
    // 30 h / 6 open weekdays = 5 h a day; Thursday is vacation
    expect(of(lena)).toEqual({
      employeeId: lena,
      from: '2026-11-30',
      to: '2026-12-06',
      weeklyHours: 30,
      plannedMinutes: 240,
      shiftCount: 1,
      targetMinutes: 1500,
      diffMinutes: -1260,
      targetDays: 5,
      creditedDays: 1,
      status: 'ok',
    })
    expect(of(bruno)).toMatchObject({
      plannedMinutes: 360,
      targetMinutes: null,
      diffMinutes: null,
      status: 'no-target',
    })

    const profile = await as().get(`/api/dienstplan/employees/${lena}`)
    expect(profile.status).toBe(200)
    expect(profile.body.data.hours.week).toMatchObject({
      from: '2026-11-02',
      to: '2026-11-08',
      plannedMinutes: 360,
      targetMinutes: 1800,
      diffMinutes: -1440,
    })
    // the current month counts through today (Sun 08.11.: open days
    // 03.-08. = 6 × 300 min) ...
    expect(profile.body.data.hours.month).toMatchObject({
      phase: 'current',
      asOf: TODAY,
      from: '2026-11-01',
      to: TODAY,
      plannedMinutes: 360,
      targetMinutes: 1800,
    })
    // ... next to the whole November: 24 open days (5 Mondays, Allerheiligen
    // on a Sunday)
    expect(profile.body.data.hours.month.full).toMatchObject({
      from: '2026-11-01',
      to: '2026-11-30',
      plannedMinutes: 360,
      targetMinutes: 7200,
    })
  })

  it('falls back to Monday when the finance config has no Ruhetage', async () => {
    writeTargets('kein json')
    const broken = await as().get(
      '/api/dienstplan?from=2026-11-16&to=2026-11-17'
    )
    expect(broken.body.data.closedWeekdays).toEqual({
      weekdays: [1],
      source: 'default',
    })
    writeTargets({ closed_weekdays: [2] })
    const tuesday = await as().get(
      '/api/dienstplan?from=2026-11-16&to=2026-11-17'
    )
    expect(
      tuesday.body.data.days.map((d: { closed: boolean }) => d.closed)
    ).toEqual([false, true])
    writeTargets({ closed_weekdays: [1] })
  })
})

describe('bakery calendar (Z14)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const kalender = require('../../src/services/kalender.core')
  /* eslint-enable @typescript-eslint/no-var-requires */
  const RANGE = '/api/dienstplan?from=2026-11-18&to=2026-11-23'

  const synthetic = () =>
    kalender.normalizeKalender({
      version: 1,
      bundesland: 'saarland',
      feiertage: {
        2026: kalender
          .holidaysSaarland(2026)
          .map((h: { date: string; name: string }) => ({
            datum: h.date,
            name: h.name,
          })),
      },
      tage: [
        { datum: '2026-11-18', typ: 'geschlossen', notiz: 'Inventur' },
        {
          datum: '2026-11-23',
          typ: 'sonderoeffnung',
          wie: 6,
          notiz: 'Testmarkt',
        },
      ],
    })

  afterEach(() => {
    calendar = null
    calendarThrows = false
  })

  it('no calendar: days as before (open day, Ruhetag)', async () => {
    const res = await as().get(RANGE)
    expect(res.status).toBe(200)
    expect(res.body.data.days[0]).toMatchObject({
      closed: false,
      kind: 'normal',
      kindLabel: null,
      calendar: 'missing',
    })
    expect(res.body.data.days[5]).toMatchObject({
      closed: true,
      restDay: true,
      kind: 'ruhetag',
    })
  })

  it('days[] carry the day kind of the calendar; a shift on a closing day warns with the reason', async () => {
    calendar = synthetic()
    const res = await as().get(RANGE)
    expect(res.status).toBe(200)
    expect(res.body.data.days[0]).toMatchObject({
      date: '2026-11-18',
      closed: true,
      restDay: false,
      kind: 'geschlossen',
      kindLabel: 'Geschlossen',
      kindDetail: 'Inventur',
      openingHours: null,
      weight: 1,
      calendar: 'ok',
    })
    expect(res.body.data.days[5]).toMatchObject({
      date: '2026-11-23',
      closed: false,
      restDay: true,
      kind: 'sonderoeffnung',
      openingHours: { opens: '05:30', closes: '12:30' },
      weight: 0,
    })

    const id = await employee({ displayName: 'Kira Kalender', area: 'buero' })
    const shift = (date: string) =>
      as().post('/api/dienstplan/shifts', {
        employeeId: id,
        date,
        startTime: '06:00',
        endTime: '12:00',
      })
    const closed = await shift('2026-11-18')
    expect(closed.status).toBe(201)
    expect(closed.body.warnings).toEqual([
      {
        code: 'closed_day',
        message: 'Am 18.11.2026 ist der Laden geschlossen (Inventur).',
      },
    ])
    // Sonderöffnung on the Ruhetag: open, no warning
    const open = await shift('2026-11-23')
    expect(open.status).toBe(201)
    expect(open.body.warnings).toEqual([])
  })

  it('a calendar source that throws never breaks the Dienstplan', async () => {
    calendarThrows = true
    const res = await as().get(RANGE)
    expect(res.status).toBe(200)
    expect(res.body.data.days[0]).toMatchObject({
      closed: false,
      calendar: 'missing',
    })
  })
})

describe('Stundenlohn und geschätzte Überstundenbezahlung', () => {
  it('stores the hourly wage in cents, validates it and audits without the amount', async () => {
    const id = await employee({ displayName: 'Paula Lohn', area: 'buero' })
    const created = await as().get(`/api/dienstplan/employees/${id}`)
    // new and old rows: not entered = null ("Stundenlohn offen"), never 0
    expect(created.body.data.employee.hourlyWageCents).toBeNull()
    for (const hourlyWageCents of [0, -1, 12.5, 100000, '13,90', true]) {
      const res = await as().patch(`/api/dienstplan/employees/${id}`, {
        hourlyWageCents,
      })
      expect(res.status).toBe(400)
      expect(res.body).toMatchObject({
        error: 'validation_failed',
        message: expect.stringContaining('Stundenlohn'),
      })
    }
    const set = await as().patch(`/api/dienstplan/employees/${id}`, {
      correction: true,
      hourlyWageCents: 1390,
    })
    expect(set.status).toBe(200)
    expect(set.body.data.hourlyWageCents).toBe(1390)
    // the same value again changes nothing (no audit row)
    await as().patch(`/api/dienstplan/employees/${id}`, {
      hourlyWageCents: 1390,
    })
    const cleared = await as().patch(`/api/dienstplan/employees/${id}`, {
      correction: true,
      hourlyWageCents: null,
    })
    expect(cleared.body.data.hourlyWageCents).toBeNull()

    const rows = await AuditLog.findAll({
      where: { entity: 'employee_contract', entityId: String(id) },
      order: [['id', 'ASC']],
    })
    expect(rows.map((r) => r.action)).toEqual(['create', 'update', 'update'])
    expect(rows.map((r) => r.data)).toEqual(Array(3).fill({ validFrom: TODAY }))
    expect(JSON.stringify(rows.map((r) => r.data))).not.toContain('1390')
  })

  it('GET /hours: week and the month of its Thursday, estimate and totals', async () => {
    const paid = await employee({
      displayName: 'Olga Ueber',
      area: 'buero',
      weeklyHours: 6,
      hourlyWageCents: 1500,
    })
    const unpaid = await employee({
      displayName: 'Otto Offen',
      area: 'buero',
      weeklyHours: 6,
    })
    // KW 13/2027: Mo 29.03. … So 04.04., Donnerstag 01.04. → April
    for (const body of [
      {
        employeeId: paid,
        date: '2027-03-30',
        startTime: '06:00',
        endTime: '14:00',
      },
      {
        employeeId: unpaid,
        date: '2027-03-31',
        startTime: '06:00',
        endTime: '13:00',
      },
    ]) {
      expect((await as().post('/api/dienstplan/shifts', body)).status).toBe(201)
    }
    const res = await as().get(
      '/api/dienstplan/hours?week=2027-04-01&area=buero'
    )
    expect(res.status).toBe(200)
    const data = res.body.data
    expect(data).toMatchObject({
      today: TODAY,
      area: 'buero',
      periods: {
        week: { from: '2027-03-29', to: '2027-04-04' },
        month: { from: '2027-04-01', to: '2027-04-30' },
      },
    })
    expect(
      data.employees.every((e: { area: string }) => e.area === 'buero')
    ).toBe(true)
    expect(data.rows).toHaveLength(data.employees.length)
    const row = (id: number) =>
      data.rows.find((r: { employeeId: number }) => r.employeeId === id)
    // 6 h/Woche, 6 Öffnungstage: Soll 6 h; Olga plant 8 h → +2 h × 15,00 €
    expect(row(paid)).toMatchObject({
      hourlyWageCents: 1500,
      week: {
        plannedMinutes: 480,
        targetMinutes: 360,
        diffMinutes: 120,
        pay: { status: 'ok', overtimeMinutes: 120, amountCents: 3000 },
      },
      // the March shift does not count for April; April is still ahead
      // (today 08.11.2026): planned vs. target only, no overtime yet
      month: { phase: 'future', plannedMinutes: 0, pay: { status: 'future' } },
    })
    expect(row(unpaid)).toMatchObject({
      hourlyWageCents: null,
      week: {
        diffMinutes: 60,
        pay: { status: 'no-wage', overtimeMinutes: 60, amountCents: null },
      },
    })
    expect(data.totals.week).toMatchObject({
      plannedMinutes: 900,
      amountCents: 3000,
      estimatedCount: 1,
      missingWageCount: 1,
    })
    expect(data.totals.month).toMatchObject({
      phase: 'future',
      plannedMinutes: 0,
      overtimeMinutes: null,
      amountCents: null,
      missingWageCount: 0,
      wageCost: { toDate: null, full: { amountCents: 0, missingWageCount: 0 } },
    })

    const march = await as().get(
      '/api/dienstplan/hours?month=2027-03&area=buero'
    )
    expect(march.status).toBe(200)
    expect(march.body.data.periods).toEqual({
      week: null,
      month: { from: '2027-03-01', to: '2027-03-31' },
    })
    const olga = march.body.data.rows.find(
      (r: { employeeId: number }) => r.employeeId === paid
    )
    expect(olga.month).toMatchObject({ plannedMinutes: 480 })
    expect(olga).not.toHaveProperty('week')

    // all areas by default
    const all = await as().get('/api/dienstplan/hours?week=2027-03-29')
    expect(all.body.data.area).toBe('alle')
    expect(
      all.body.data.employees.some((e: { area: string }) => e.area !== 'buero')
    ).toBe(true)
  })

  it('GET /hours validates the period and the area', async () => {
    for (const [query, code] of [
      ['', 'invalid_period'],
      ['?week=2026-13-01', 'invalid_period'],
      ['?week=1999-12-31', 'invalid_period'],
      ['?month=2026-1', 'invalid_period'],
      ['?month=2026-11-01', 'invalid_period'],
      ['?week=2026-11-09&month=2026-11', 'invalid_period'],
      ['?week=2026-11-09&area=kasse', 'invalid_area'],
    ]) {
      const res = await as().get(`/api/dienstplan/hours${query}`)
      expect(res.status).toBe(400)
      expect(res.body).toMatchObject({
        error: code,
        message: expect.any(String),
      })
    }
  })

  it('the profile carries the estimate for the current week and month', async () => {
    const id = await employee({
      displayName: 'Pia Profil',
      entryDate: '2026-11-01',
      area: 'buero',
      weeklyHours: 6,
      hourlyWageCents: 2000,
    })
    // today's week 02.11.-08.11.2026: Soll 6 h, Plan 7 h
    expect(
      (
        await as().post('/api/dienstplan/shifts', {
          employeeId: id,
          date: '2026-11-03',
          startTime: '06:00',
          endTime: '13:00',
        })
      ).status
    ).toBe(201)
    const profile = await as().get(`/api/dienstplan/employees/${id}`)
    expect(profile.body.data.employee.hourlyWageCents).toBe(2000)
    expect(profile.body.data.hours.week).toMatchObject({
      diffMinutes: 60,
      pay: { status: 'ok', overtimeMinutes: 60, amountCents: 2000 },
    })
    // the month through today (03.-08.11.: Soll 6 h) has the same +1 h
    expect(profile.body.data.hours.month).toMatchObject({
      phase: 'current',
      diffMinutes: 60,
      pay: { status: 'ok', overtimeMinutes: 60, amountCents: 2000 },
      wageCost: {
        toDate: { status: 'ok', plannedMinutes: 420, amountCents: 14000 },
        full: { status: 'ok', plannedMinutes: 420, amountCents: 14000 },
      },
      minijob: null,
    })
  })

  it('GET /hours: current month through today, net overtime, wage costs and the Minijob limit', async () => {
    const profile = await as()
      .post('/api/dienstplan/surcharge-profiles', {
        name: 'Fahrdienst Muster',
        rules: [
          {
            kind: 'nacht',
            fromTime: '20:00',
            toTime: '06:00',
            percent: 25,
            validFrom: '2026-11-01',
          },
        ],
      })
      .expect(201)
    const mona = await employee({
      displayName: 'Mona Mini',
      entryDate: '2026-11-01',
      area: 'fahrer',
      employmentType: 'minijob',
      weeklyHours: 6,
      hourlyWageCents: 1500,
      surchargeProfileId: profile.body.data.id,
    })
    const max = await employee({
      displayName: 'Max Minus',
      entryDate: '2026-11-01',
      area: 'fahrer',
      employmentType: 'teilzeit',
      weeklyHours: 6,
    })
    const shift = (employeeId: number, date: string, endTime: string) =>
      as().post('/api/dienstplan/shifts', {
        employeeId,
        date,
        startTime: '06:00',
        endTime,
      })
    // Mona: 8 h before today, 41 h in November → 615 € > 603 €
    for (const [date, end] of [
      ['2026-11-03', '14:00'],
      ['2026-11-17', '14:00'],
      ['2026-11-18', '14:00'],
      ['2026-11-24', '14:00'],
      ['2026-11-25', '15:00'],
    ]) {
      expect((await shift(mona, date, end)).status).toBe(201)
    }
    // Max: 2 h before today, no wage
    expect((await shift(max, '2026-11-04', '08:00')).status).toBe(201)

    const res = await as().get(
      '/api/dienstplan/hours?month=2026-11&area=fahrer'
    )
    expect(res.status).toBe(200)
    const data = res.body.data
    const row = (id: number) =>
      data.rows.find((r: { employeeId: number }) => r.employeeId === id)
    // through Sun 08.11.: Soll 6 open days × 60 min = 6 h
    expect(row(mona).month).toMatchObject({
      phase: 'current',
      asOf: TODAY,
      to: TODAY,
      plannedMinutes: 480,
      targetMinutes: 360,
      diffMinutes: 120,
      pay: { status: 'ok', overtimeMinutes: 120, amountCents: 3000 },
      full: { to: '2026-11-30', plannedMinutes: 2460, targetMinutes: 1440 },
      wageCost: {
        toDate: { amountCents: 12000 },
        full: { amountCents: 61500 },
      },
      minijob: {
        status: 'over',
        limitCents: 60300,
        plannedCostCents: 61500,
        overCents: 1200,
      },
    })
    expect(row(max).month).toMatchObject({
      diffMinutes: 120 - 360,
      pay: { status: 'no-overtime', amountCents: 0 },
      wageCost: {
        toDate: { status: 'no-wage', amountCents: null },
        full: { status: 'no-wage', amountCents: null },
      },
      minijob: null,
    })
    expect(data.totals.month).toMatchObject({
      phase: 'current',
      asOf: TODAY,
      overtimeMinutes: 120,
      amountCents: 3000,
      wageCost: {
        toDate: { amountCents: 12000, missingWageCount: 1 },
        full: { amountCents: 61500, missingWageCount: 1 },
      },
      minijob: { count: 1, overCount: 1, openCount: 0, limitCents: 60300 },
    })

    // a past month counts whole: through today = the whole month
    const october = await as().get(
      '/api/dienstplan/hours?month=2026-10&area=fahrer'
    )
    expect(october.body.data.totals.month).toMatchObject({
      phase: 'past',
      asOf: null,
    })
    const monaOct = october.body.data.rows.find(
      (r: { employeeId: number }) => r.employeeId === mona
    )
    expect(monaOct.month).toMatchObject({
      phase: 'past',
      from: '2026-10-01',
      to: '2026-10-31',
    })
    expect(monaOct.month.full).toMatchObject({ to: '2026-10-31' })
  })
})

describe('Vertragsstände', () => {
  const employees = '/api/dienstplan/employees'
  const contractPath = (id: number) => `${employees}/${id}/contracts`
  const error = (code: string) => ({
    success: false,
    error: code,
    message: expect.any(String),
  })

  afterEach(() => {
    today = TODAY
  })

  it('liefert in GET /hours die Vertragsänderung im gezeigten Monat', async () => {
    const id = await employee({
      displayName: 'Vera',
      area: 'verkauf',
      entryDate: '2026-10-01',
      weeklyHours: 20,
      hourlyWageCents: 1500,
      employmentType: 'teilzeit',
    })
    const url = '/api/dienstplan/hours?month=2026-11'
    const before = await as().get(url).expect(200)
    expect(
      before.body.data.rows.find(
        (row: { employeeId: number }) => row.employeeId === id
      ).month.contractChange
    ).toBeNull()
    await as()
      .post(contractPath(id), {
        validFrom: '2026-11-15',
        weeklyHours: 25,
        hourlyWageCents: 1650,
        employmentType: 'teilzeit',
      })
      .expect(201)
    const after = await as().get(url).expect(200)
    expect(after.body.data.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          employeeId: id,
          month: expect.objectContaining({
            contractChange: {
              hours: true,
              wage: true,
              type: false,
              dates: ['2026-11-15'],
            },
            pay: expect.objectContaining({ wageChangedInMonth: true }),
          }),
        }),
      ])
    )
  })

  it('schützt alle Vertragsrouten vor Verkauf und PIN-Sitzungen', async () => {
    for (const [headers, code] of [
      [tokens['verkauf'], 'forbidden'],
      [ownerStation, 'personal_session_required'],
    ] as const) {
      const client = request(server)
      const url = contractPath(1)
      for (const call of [
        client.get(url),
        client.post(url),
        client.patch(`${url}/1`),
        client.delete(`${url}/1`),
      ]) {
        const response = await call
          .set(headers)
          .expect(403)
          .expect('Cache-Control', 'no-store')
        expect(response.body).toMatchObject(error(code))
      }
    }
  })

  it('legt den ersten Stand zum Eintritt oder zum Box-Datum an und liest ihn erst ab Gültigkeit', async () => {
    const terms = {
      employmentType: 'teilzeit',
      weeklyHours: 20,
      hourlyWageCents: 1825,
    }
    const vera = await employee({
      displayName: 'Vera',
      area: 'buero',
      ...terms,
    })
    const first = await as()
      .get(contractPath(vera))
      .expect(200)
      .expect('Cache-Control', 'no-store')
    expect(first.body.data).toEqual([
      {
        id: expect.any(Number),
        employeeId: vera,
        ...terms,
        validFrom: TODAY,
        validTo: null,
        current: true,
        wageMode: 'individuell',
        responsibilityLevelId: null,
        surchargeProfileId: null,
        minimumWage: { status: 'ok', limitCents: 1390, warning: null },
        employmentConfirmed: false,
        meals: { breakfast: false, lunch: false, dinner: false },
        benefitCents: null,
        benefitKind: null,
        benefitConfirmed: false,
        benefitWarnings: [],
      },
    ])
    const updated = {
      employmentType: 'minijob',
      weeklyHours: 12,
      hourlyWageCents: 2025,
    }
    const validFrom = '2026-11-15'
    const future = await as()
      .post(contractPath(vera), {
        validFrom,
        ...updated,
        employmentConfirmed: true,
      })
      .expect(201)
      .expect('Cache-Control', 'no-store')
    expect(future.body.data).toMatchObject({
      validFrom,
      current: false,
      ...updated,
    })
    const mirror = async () => {
      const [rows] = await api.sequelize.query(
        'SELECT weekly_hours AS weeklyHours, employment_type AS employmentType, hourly_wage_cents AS hourlyWageCents FROM employees WHERE id = ?',
        { replacements: [vera] }
      )
      return rows
    }
    const readPaths = async (expected: Record<string, unknown>) => {
      const list = await as().get(employees).expect(200)
      expect(
        list.body.data.find((e: { id: number }) => e.id === vera)
      ).toMatchObject(expected)
      const profile = await as().get(`${employees}/${vera}`).expect(200)
      expect(profile.body.data.employee).toMatchObject(expected)
      const calendar = await as()
        .get('/api/dienstplan?from=2026-11-15&to=2026-11-16')
        .expect(200)
      expect(
        calendar.body.data.employees.find((e: { id: number }) => e.id === vera)
      ).toMatchObject(expected)
      const hours = await as()
        .get('/api/dienstplan/hours?month=2026-11')
        .expect(200)
      expect(
        hours.body.data.employees.find((e: { id: number }) => e.id === vera)
      ).toMatchObject(expected)
      expect(
        hours.body.data.rows.find(
          (row: { employeeId: number }) => row.employeeId === vera
        ).hourlyWageCents
      ).toBe(expected['hourlyWageCents'])
    }
    await readPaths({ ...terms, contractValidFrom: TODAY })
    expect(await mirror()).toEqual([terms])
    today = validFrom
    await readPaths({ ...updated, contractValidFrom: validFrom })
    expect(await mirror()).toEqual([terms])
    const timeline = await as().get(contractPath(vera)).expect(200)
    expect(timeline.body.data).toMatchObject([
      { validFrom: TODAY, validTo: '2026-11-14', current: false },
      { validFrom, validTo: null, current: true, employmentConfirmed: true },
    ])
    await as()
      .patch(`${contractPath(vera)}/${future.body.data.id}`, {
        weeklyHours: 14,
      })
      .expect(200)
    expect(await mirror()).toEqual([{ ...updated, weeklyHours: 14 }])

    const theo = await as()
      .post(employees, {
        displayName: 'Theo',
        area: 'buero',
        entryDate: '2026-11-16',
        ...terms,
      })
      .expect(201)
    expect(theo.body.data).toMatchObject({
      contractValidFrom: null,
      employmentType: null,
      weeklyHours: null,
      hourlyWageCents: null,
    })
    expect(
      (await as().get(contractPath(theo.body.data.id)).expect(200)).body.data
    ).toMatchObject([{ ...terms, validFrom: '2026-11-16', current: false }])
  })

  it('bearbeitet und löscht Stände, meldet Lücken und protokolliert nur Person und Datum', async () => {
    const bernd = await employee({
      displayName: 'Bernd',
      area: 'buero',
      entryDate: '2026-11-01',
      exitDate: '2026-12-01',
      employmentType: 'teilzeit',
      weeklyHours: 20,
      hourlyWageCents: 1743,
    })
    const url = contractPath(bernd)
    const {
      body: {
        data: [first],
      },
    } = await as().get(url).expect(200)
    expect(
      (await as().delete(`${url}/${first.id}`).expect(409)).body
    ).toMatchObject(error('last_contract'))
    await as()
      .post('/api/dienstplan/shifts', {
        employeeId: bernd,
        date: '2026-11-04',
        startTime: '06:00',
        endTime: '09:00',
      })
      .expect(201)
    const next = await as()
      .post(url, {
        validFrom: '2026-11-20',
        employmentType: 'minijob',
        weeklyHours: 8,
        hourlyWageCents: 1867,
      })
      .expect(201)
    const second = `${url}/${next.body.data.id}`

    for (const fields of [
      { validFrom: '2026-02-30' },
      { employmentType: 'ungültig' },
      { weeklyHours: 61 },
      { hourlyWageCents: 0 },
      { employmentConfirmed: 'ja' },
    ]) {
      const response = await as()
        .post(url, { validFrom: '2026-11-21', ...fields })
        .expect(400)
      expect(response.body).toMatchObject(error('validation_failed'))
    }
    expect(
      (await as().post(url, { validFrom: '2026-12-02' }).expect(400)).body
    ).toMatchObject(error('valid_from_outside_employment'))
    expect(
      (await as().patch(second, { validFrom: '2026-10-31' }).expect(400)).body
    ).toMatchObject(error('valid_from_outside_employment'))
    expect(
      (await as().post(url, { validFrom: '2026-11-20' }).expect(409)).body
    ).toMatchObject(error('contract_exists'))
    expect(
      (await as().patch(second, { validFrom: first.validFrom }).expect(409))
        .body
    ).toMatchObject(error('contract_exists'))

    const missingEmployee = contractPath(999999)
    expect((await as().get(missingEmployee).expect(404)).body).toMatchObject(
      error('employee_not_found')
    )
    expect(
      (await as().post(missingEmployee, { validFrom: TODAY }).expect(404)).body
    ).toMatchObject(error('employee_not_found'))
    const mia = await employee({ displayName: 'Mia', area: 'buero' })
    const wrongEmployee = `${contractPath(mia)}/${first.id}`
    expect(
      (await as().patch(wrongEmployee, { weeklyHours: 9 }).expect(404)).body
    ).toMatchObject(error('contract_not_found'))
    expect((await as().delete(wrongEmployee).expect(404)).body).toMatchObject(
      error('contract_not_found')
    )

    const warning = {
      code: 'shifts_before_first_contract',
      message: expect.any(String),
    }
    const moved = await as()
      .patch(`${url}/${first.id}`, {
        validFrom: '2026-11-06',
        hourlyWageCents: 1757,
      })
      .expect(200)
    expect(moved.body.warnings).toEqual([warning])
    expect(moved.body.data).toMatchObject({
      validFrom: '2026-11-06',
      validTo: '2026-11-19',
      current: true,
    })
    const month = (
      await as().get('/api/dienstplan/hours?month=2026-11').expect(200)
    ).body.data.rows.find(
      (row: { employeeId: number }) => row.employeeId === bernd
    ).month
    expect(month).toMatchObject({
      status: 'no-target',
      targetMinutes: null,
      wageCost: { full: { status: 'no-wage', amountCents: null } },
    })
    const deleted = await as()
      .delete(`${url}/${first.id}`)
      .expect(200)
      .expect('Cache-Control', 'no-store')
    expect(deleted.body).toMatchObject({
      data: { id: first.id, deleted: true },
      warnings: [warning],
    })
    expect(
      (await as().get(`${employees}/${bernd}`).expect(200)).body.data.employee
    ).toMatchObject({
      contractValidFrom: null,
      weeklyHours: null,
      hourlyWageCents: null,
    })

    const auditRows = await AuditLog.findAll({
      where: { entityId: String(bernd), entity: 'employee_contract' },
      order: [['id', 'ASC']],
    })
    expect(auditRows.map((row) => [row.action, row.data])).toEqual([
      ['create', { validFrom: '2026-11-01' }],
      ['create', { validFrom: '2026-11-20' }],
      ['update', { validFrom: '2026-11-06' }],
      ['delete', { validFrom: '2026-11-06' }],
    ])
    const creation = await AuditLog.findOne({
      where: { entityId: String(bernd), entity: 'employee' },
    })
    expect(creation?.data).toEqual({
      nameChanged: true,
      area: 'buero',
      entryDate: '2026-11-01',
      exitDate: '2026-12-01',
    })
  })

  it('behält alte Stunden bei datierter Änderung und korrigiert den gültigen Stand direkt', async () => {
    const mia = await employee({
      displayName: 'Mia',
      area: 'buero',
      entryDate: '2026-10-01',
      employmentType: 'teilzeit',
      weeklyHours: 20,
      hourlyWageCents: 1752,
    })
    const url = `${employees}/${mia}`
    const contractUrl = contractPath(mia)
    const month = async () =>
      (
        await as().get('/api/dienstplan/hours?month=2026-10').expect(200)
      ).body.data.rows.find(
        (row: { employeeId: number }) => row.employeeId === mia
      ).month
    const october = await month()
    await as()
      .patch(url, {
        hourlyWageCents: 1752,
        employmentType: 'teilzeit',
        weeklyHours: '20.00',
        note: 'Test',
      })
      .expect(200)
    expect((await as().get(contractUrl).expect(200)).body.data).toHaveLength(1)
    expect(
      (await as().patch(url, { weeklyHours: 25 }).expect(400)).body
    ).toMatchObject(error('valid_from_required'))
    const validFrom = '2026-11-01'
    expect(
      (await as().patch(url, { weeklyHours: 25, validFrom }).expect(200)).body
        .data
    ).toMatchObject({ weeklyHours: 25, contractValidFrom: validFrom })
    expect((await month()).targetMinutes).toBe(october.targetMinutes)
    expect((await month()).wageCost).toEqual(october.wageCost)

    await as()
      .post(contractUrl, {
        validFrom: '2026-12-01',
        weeklyHours: 31,
        hourlyWageCents: 2055,
      })
      .expect(201)
    await as().patch(url, { weeklyHours: 26, validFrom }).expect(200)
    await as().patch(url, { weeklyHours: 27, correction: true }).expect(200)
    await as()
      .patch(url, {
        hourlyWageCents: 1893,
        validFrom: '2026-10-15',
        weeklyHours: 27,
      })
      .expect(200)
    expect((await as().get(contractUrl).expect(200)).body.data).toMatchObject([
      {
        validFrom: '2026-10-01',
        weeklyHours: 20,
        hourlyWageCents: 1752,
        current: false,
      },
      {
        validFrom: '2026-10-15',
        weeklyHours: 27,
        hourlyWageCents: 1893,
        current: false,
      },
      { validFrom, weeklyHours: 27, hourlyWageCents: 1752, current: true },
      {
        validFrom: '2026-12-01',
        weeklyHours: 31,
        hourlyWageCents: 2055,
        current: false,
      },
    ])
  })

  it('vergleicht eine datierte Änderung mit dem künftigen Stand am angegebenen Datum', async () => {
    const id = await employee({
      displayName: 'Ada',
      area: 'buero',
      weeklyHours: 20,
    })
    const future = '2026-12-01'
    await as()
      .post(contractPath(id), { validFrom: future, weeklyHours: 25 })
      .expect(201)
    await as()
      .patch(`${employees}/${id}`, { validFrom: future, weeklyHours: 20 })
      .expect(200)
    expect(
      (await as().get(contractPath(id)).expect(200)).body.data
    ).toMatchObject([
      { validFrom: TODAY, weeklyHours: 20, current: true },
      { validFrom: future, weeklyHours: 20, current: false },
    ])
  })

  it('legt einen früheren Stand mit offenen Werten ohne Vorlage an', async () => {
    const id = await employee({
      displayName: 'Enno',
      area: 'buero',
      employmentType: 'teilzeit',
      hourlyWageCents: 1825,
    })
    const validFrom = '2026-11-01'
    await as()
      .patch(`${employees}/${id}`, { validFrom, weeklyHours: null })
      .expect(200)
    expect(
      (await as().get(contractPath(id)).expect(200)).body.data
    ).toMatchObject([
      {
        validFrom,
        employmentType: null,
        hourlyWageCents: null,
        weeklyHours: null,
        employmentConfirmed: false,
        wageMode: 'individuell',
      },
      { validFrom: TODAY, employmentType: 'teilzeit', hourlyWageCents: 1825 },
    ])
  })

  it.each([
    ['datierte Änderung', { validFrom: '2026-12-01' }, '2026-12-01'],
    ['Korrektur', { correction: true }, TODAY],
  ] as const)(
    'prüft die Bestätigung beim Personen-PATCH (%s)',
    async (_label, edit, date) => {
      const id = await employee({
        displayName: 'Ida',
        area: 'buero',
        employmentType: 'teilzeit',
      })
      const url = `${employees}/${id}`
      const contracts = contractPath(id)
      await as()
        .patch(url, { correction: true, employmentConfirmed: true })
        .expect(200)
      const readEdited = async () =>
        (await as().get(contracts).expect(200)).body.data.find(
          (contract: { validFrom: string }) => contract.validFrom === date
        )
      expect(
        (
          await as()
            .patch(url, {
              ...edit,
              employmentType: null,
              employmentConfirmed: true,
            })
            .expect(400)
        ).body
      ).toMatchObject({
        error: 'validation_failed',
        message: 'Eine offene Beschäftigungsart kann nicht bestätigt werden.',
      })
      await as()
        .patch(url, { ...edit, employmentType: 'minijob' })
        .expect(200)
      expect(await readEdited()).toMatchObject({
        employmentType: 'minijob',
        employmentConfirmed: false,
      })
      await as()
        .patch(url, {
          ...edit,
          employmentType: 'teilzeit',
          employmentConfirmed: true,
        })
        .expect(200)
      expect(await readEdited()).toMatchObject({
        employmentType: 'teilzeit',
        employmentConfirmed: true,
      })
    }
  )

  it('prüft die Bestätigung beim Anlegen und Bearbeiten von Vertragsständen', async () => {
    const id = await employee({ displayName: 'Ole', area: 'buero' })
    const url = contractPath(id)
    const validFrom = '2026-12-01'
    const invalidConfirmation = {
      error: 'validation_failed',
      message: 'Eine offene Beschäftigungsart kann nicht bestätigt werden.',
    }
    expect(
      (
        await as()
          .post(url, { validFrom, employmentConfirmed: true })
          .expect(400)
      ).body
    ).toMatchObject(invalidConfirmation)
    const created = (
      await as()
        .post(url, {
          validFrom,
          employmentType: 'minijob',
          employmentConfirmed: true,
        })
        .expect(201)
    ).body.data
    expect(created.employmentConfirmed).toBe(true)
    const contract = `${url}/${created.id}`
    expect(
      (
        await as()
          .patch(contract, { employmentType: null, employmentConfirmed: true })
          .expect(400)
      ).body
    ).toMatchObject(invalidConfirmation)
    expect(
      (await as().patch(contract, { employmentType: 'teilzeit' }).expect(200))
        .body.data
    ).toMatchObject({ employmentType: 'teilzeit', employmentConfirmed: false })
    expect(
      (
        await as()
          .post(url, { validFrom: '2026-12-02', employmentType: 'minijob' })
          .expect(201)
      ).body.data
    ).toMatchObject({ employmentType: 'minijob', employmentConfirmed: false })
  })

  it('verschiebt beim späteren Eintritt den ersten Stand und lehnt widersprüchliche Daten ab', async () => {
    const theo = await employee({
      displayName: 'Theo',
      area: 'buero',
      entryDate: '2026-11-01',
      weeklyHours: 18,
    })
    const url = `${employees}/${theo}`
    const contracts = contractPath(theo)
    await as()
      .post(contracts, { validFrom: '2026-11-20', weeklyHours: 19 })
      .expect(201)
    await as().patch(url, { entryDate: '2026-11-05' }).expect(200)
    for (const entryDate of ['2026-11-20', '2026-11-21']) {
      expect(
        (await as().patch(url, { entryDate }).expect(409)).body
      ).toMatchObject(error('contract_conflict'))
    }
    expect(
      (await as().patch(url, { exitDate: '2026-11-19' }).expect(409)).body
    ).toMatchObject(error('contracts_after_exit'))
    expect((await as().get(contracts).expect(200)).body.data).toMatchObject([
      { validFrom: '2026-11-05', weeklyHours: 18, current: true },
      { validFrom: '2026-11-20', weeklyHours: 19, current: false },
    ])
    // Ein früherer Eintritt nimmt den ersten Stand mit, der am alten
    // Eintritt begann - sonst wären die neuen Tage ohne Stand („offen“).
    await as().patch(url, { entryDate: '2026-10-20' }).expect(200)
    expect((await as().get(contracts).expect(200)).body.data).toMatchObject([
      { validFrom: '2026-10-20', weeklyHours: 18 },
      { validFrom: '2026-11-20', weeklyHours: 19 },
    ])
  })

  it('prüft den neuen Austritt nach dem Vorziehen des ersten Vertragsstands', async () => {
    const id = await employee({
      displayName: 'Nele',
      area: 'buero',
      entryDate: '2026-11-10',
      weeklyHours: 18,
    })
    const dates = { entryDate: '2026-11-01', exitDate: '2026-11-07' }
    expect(
      (await as().patch(`${employees}/${id}`, dates).expect(200)).body.data
    ).toMatchObject(dates)
    expect(
      (await as().get(contractPath(id)).expect(200)).body.data
    ).toMatchObject([{ validFrom: dates.entryDate, weeklyHours: 18 }])
  })
})

describe('Schichten über Mitternacht (TASK-075)', () => {
  // March 2027: the night 27./28.03. is the switch to summer time - the
  // Dienstplan counts wall-clock minutes (23:00-05:00 = 6 h, always).
  let baker: number
  let seller: number

  beforeAll(async () => {
    baker = await employee({
      displayName: 'Nina Nacht',
      area: 'backstube',
      entryDate: '2027-01-01',
      exitDate: '2027-03-31',
      weeklyHours: 30,
      hourlyWageCents: 1500,
    })
    seller = await employee({
      displayName: 'Vera Früh',
      area: 'verkauf',
      entryDate: '2027-01-01',
    })
  })

  const shift = (body: Record<string, unknown>) =>
    as().post('/api/dienstplan/shifts', { employeeId: baker, ...body })

  it('stores 22:00-06:00 as ending the next day and counts 8 h', async () => {
    const res = await shift({
      date: '2027-03-02',
      startTime: '22:00',
      endTime: '06:00',
    })
    expect(res.status).toBe(201)
    expect(res.body.data).toMatchObject({
      date: '2027-03-02',
      startTime: '22:00',
      endTime: '06:00',
      minutes: 480,
      endsNextDay: true,
      endDate: '2027-03-03',
      breakWarning: {
        code: 'break_too_short',
        workMinutes: 480,
        breakMinutes: 0,
        requiredMinutes: 30,
      },
    })
    expect(res.body.warnings).toEqual([res.body.data.breakWarning])
  })

  it('detects an overlap across the date boundary in both directions', async () => {
    const next = await shift({
      date: '2027-03-03',
      startTime: '05:00',
      endTime: '11:00',
    })
    expect(next.status).toBe(409)
    expect(next.body).toMatchObject({
      error: 'shift_overlap',
      message: expect.stringContaining(
        '02.03.2027 schon eine Schicht 22:00-06:00 (+1)'
      ),
    })
    // touching at 06:00 is no overlap
    expect(
      (
        await shift({
          date: '2027-03-03',
          startTime: '06:00',
          endTime: '11:00',
        })
      ).status
    ).toBe(201)
    // a new night shift that runs into an existing morning shift
    expect(
      (
        await shift({
          date: '2027-03-05',
          startTime: '04:00',
          endTime: '10:00',
        })
      ).status
    ).toBe(201)
    const into = await shift({
      date: '2027-03-04',
      startTime: '23:00',
      endTime: '05:00',
    })
    expect(into.status).toBe(409)
    expect(into.body.error).toBe('shift_overlap')
  })

  it('rejects a night shift that ends after the exit date', async () => {
    const late = await shift({
      date: '2027-03-31',
      startTime: '22:00',
      endTime: '06:00',
    })
    expect(late.status).toBe(400)
    expect(late.body.error).toBe('outside_employment')
    // ending at 00:00 is midnight of the start day - still inside
    const midnight = await shift({
      date: '2027-03-31',
      startTime: '18:00',
      endTime: '00:00',
    })
    expect(midnight.status).toBe(201)
    expect(midnight.body.data).toMatchObject({
      minutes: 360,
      endsNextDay: true,
      endDate: '2027-04-01',
    })
    // moving the exit date before a night shift's end is refused - a person
    // whose only shift starts on the new exit date and ends after it
    const leaving = await employee({
      displayName: 'Lena Letzte',
      area: 'backstube',
      entryDate: '2027-01-01',
      exitDate: '2027-03-31',
    })
    expect(
      (
        await as().post('/api/dienstplan/shifts', {
          employeeId: leaving,
          date: '2027-03-30',
          startTime: '23:00',
          endTime: '05:00',
        })
      ).status
    ).toBe(201)
    expect(
      (
        await as().patch(`/api/dienstplan/employees/${leaving}`, {
          exitDate: '2027-03-30',
        })
      ).body.error
    ).toBe('entries_outside_employment')
    expect(
      (
        await as().patch(`/api/dienstplan/employees/${leaving}`, {
          exitDate: '2027-03-31',
        })
      ).status
    ).toBe(200)
  })

  it('a night shift still running today is upcoming: profile and deactivation', async () => {
    const id = await employee({
      displayName: 'Rita Rund',
      area: 'backstube',
      entryDate: '2027-01-01',
    })
    expect(
      (
        await as().post('/api/dienstplan/shifts', {
          employeeId: id,
          date: '2027-03-15',
          startTime: '22:00',
          endTime: '06:00',
        })
      ).status
    ).toBe(201)
    today = '2027-03-16'
    try {
      const profile = await as().get(`/api/dienstplan/employees/${id}`)
      expect(profile.body.data.upcomingShifts).toEqual([
        expect.objectContaining({ date: '2027-03-15', endsNextDay: true }),
      ])
      const off = await as().patch(`/api/dienstplan/employees/${id}`, {
        active: false,
      })
      expect(off.status).toBe(409)
      expect(off.body.error).toBe('has_shifts')
    } finally {
      today = TODAY
    }
  })

  it('warns about the closed day the night shift mostly falls on', async () => {
    // So 23:00-05:00 belongs to the Monday (Ruhetag) ...
    const sunday = await shift({
      date: '2027-03-07',
      startTime: '23:00',
      endTime: '05:00',
    })
    expect(sunday.status).toBe(201)
    expect(sunday.body.warnings).toEqual([
      expect.objectContaining({
        code: 'closed_day',
        message: 'Der 08.03.2027 ist Ruhetag.',
      }),
    ])
    // ... Mo 23:00-05:00 to the open Tuesday: no warning
    const monday = await shift({
      date: '2027-03-08',
      startTime: '23:00',
      endTime: '05:00',
    })
    expect(monday.status).toBe(201)
    expect(monday.body.warnings).toEqual([])
  })

  it('warns about an absence on the day the shift ends', async () => {
    const absence = await as().post('/api/dienstplan/absences', {
      employeeId: baker,
      type: 'frei',
      startDate: '2027-03-11',
    })
    expect(absence.status).toBe(201)
    const res = await shift({
      date: '2027-03-10',
      startTime: '23:00',
      endTime: '05:00',
    })
    expect(res.status).toBe(201)
    expect(res.body.warnings).toEqual([
      expect.objectContaining({
        code: 'absence_overlap',
        message: expect.stringContaining('am 11.03.2027'),
      }),
    ])
    // and the other way round: an absence on the next day lists the shift
    const later = await as().post('/api/dienstplan/absences', {
      employeeId: baker,
      type: 'frei',
      startDate: '2027-03-09',
    })
    expect(later.status).toBe(201)
    expect(later.body.warnings).toEqual([
      expect.objectContaining({
        code: 'shift_overlap',
        message: expect.stringContaining(
          'Schichten: 09.03.2027 (Schicht vom 08.03.2027, 23:00-05:00 (+1)).'
        ),
      }),
    ])
  })

  it('counts each minute on its calendar day in the calendar and the hours', async () => {
    // Fri 23:45 - Sat 05:00: 15 min Friday, 300 min Saturday
    expect(
      (
        await shift({
          date: '2027-03-12',
          startTime: '23:45',
          endTime: '05:00',
        })
      ).status
    ).toBe(201)
    const week = await as().get('/api/dienstplan?from=2027-03-13&to=2027-03-14')
    expect(week.status).toBe(200)
    // shown on its start day only ...
    expect(
      week.body.data.shifts.filter(
        (s: { employeeId: number }) => s.employeeId === baker
      )
    ).toEqual([])
    // ... but its minutes after midnight count on Saturday
    expect(
      week.body.data.hours.find(
        (h: { employeeId: number }) => h.employeeId === baker
      )
    ).toMatchObject({ plannedMinutes: 300, shiftCount: 1 })
    const friday = await as().get(
      '/api/dienstplan?from=2027-03-12&to=2027-03-12'
    )
    expect(
      friday.body.data.hours.find(
        (h: { employeeId: number }) => h.employeeId === baker
      )
    ).toMatchObject({ plannedMinutes: 15, shiftCount: 1 })
  })

  it('splits a shift at the month boundary (hours and wage cost)', async () => {
    // a person with only this shift: 28.02. 22:00 - 01.03. 06:00, 30 min
    // break in the middle (01:45-02:15) → 120 min February, 330 min March
    const id = await employee({
      displayName: 'Mona Monat',
      area: 'backstube',
      entryDate: '2027-01-01',
      weeklyHours: 30,
      hourlyWageCents: 1500,
    })
    expect(
      (
        await as().post('/api/dienstplan/shifts', {
          employeeId: id,
          date: '2027-02-28',
          startTime: '22:00',
          endTime: '06:00',
          breakMinutes: 30,
        })
      ).status
    ).toBe(201)
    const month = async (m: string) =>
      (await as().get(`/api/dienstplan/hours?month=${m}`)).body.data.rows.find(
        (r: { employeeId: number }) => r.employeeId === id
      ).month
    const feb = await month('2027-02')
    const march = await month('2027-03')
    expect(feb.full).toMatchObject({ plannedMinutes: 120, shiftCount: 1 })
    expect(feb.wageCost.full.amountCents).toBe(3000)
    expect(march.full).toMatchObject({ plannedMinutes: 330, shiftCount: 1 })
    expect(march.wageCost.full.amountCents).toBe(8250)
  })

  it('counts wall-clock minutes over the switch to summer time', async () => {
    // Sa 27.03.2027 23:00 - So 28.03. 05:00: real 5 h, counted 6 h
    const res = await shift({
      date: '2027-03-27',
      startTime: '23:00',
      endTime: '05:00',
    })
    expect(res.status).toBe(201)
    expect(res.body.data.minutes).toBe(360)
  })

  it('covers the Verkauf only with the part on each day', async () => {
    // Fr 19.03. 22:00 - Sa 20.03. 06:00 in the Verkauf: Saturday opens 05:30
    expect(
      (
        await as().post('/api/dienstplan/shifts', {
          employeeId: seller,
          date: '2027-03-19',
          startTime: '22:00',
          endTime: '06:00',
        })
      ).status
    ).toBe(201)
    const res = await as().get('/api/dienstplan?from=2027-03-20&to=2027-03-20')
    const [saturday] = res.body.data.days
    expect(saturday.verkaufBesetzt).toBe(1)
    expect(saturday.besetzung.segments[0]).toEqual({
      from: '05:30',
      to: '06:00',
      employeeIds: [seller],
    })
    expect(saturday.besetzung.breakCover).toEqual([
      {
        employeeId: seller,
        breakMinutes: 30,
        window: { from: '23:30', to: '04:00 (+1)' },
        covered: true,
        coveredBy: [],
        outsideOpeningHours: true,
      },
    ])
    expect(res.body.data.shifts).toEqual([])
    const fri = await as().get('/api/dienstplan?from=2027-03-19&to=2027-03-19')
    // Friday closes 13:30 - the evening part lies outside the opening hours
    expect(fri.body.data.days[0].besetzung.covered).toBe(false)
    expect(fri.body.data.days[0].besetzung.breakCover).toEqual([])
    expect(fri.body.data.days[0].besetzung.segments).toEqual([
      { from: '05:30', to: '13:30', employeeIds: [] },
    ])
  })

  it('liefert ausgeschiedene Vertretungen vom Vortag nur als Namensreferenz', async () => {
    const displayName = 'Bernd Beispiel'
    const area = 'verkauf'
    const monday = '2026-10-19'
    const sellerId = await employee({
      displayName: 'Vera Beispiel',
      area,
      entryDate: monday,
    })
    const substituteId = await employee({
      displayName,
      area,
      entryDate: monday,
    })
    // Der Montag ist offen, seine Öffnungszeiten sind unbekannt. Die Pause
    // um 23:30 braucht deshalb eine Vertretung und erscheint am Dienstag.
    writeTargets({ closed_weekdays: [] })
    try {
      await as()
        .post('/api/dienstplan/shifts', {
          employeeId: sellerId,
          date: monday,
          startTime: '17:30',
          endTime: '06:00',
          breakMinutes: 30,
        })
        .expect(201)
      await as()
        .post('/api/dienstplan/shifts', {
          employeeId: substituteId,
          date: monday,
          startTime: '23:30',
          endTime: '00:00',
        })
        .expect(201)
      await as()
        .patch(`/api/dienstplan/employees/${substituteId}`, {
          active: false,
          exitDate: monday,
        })
        .expect(200)
      const {
        body: { data },
      } = await as()
        .get('/api/dienstplan?from=2026-10-20&to=2026-10-20')
        .expect(200)
      expect(data.days[0].besetzung.breakCover).toEqual([
        {
          employeeId: sellerId,
          breakMinutes: 30,
          window: { from: '23:30', to: '23:30' },
          covered: true,
          coveredBy: [
            { employeeId: substituteId, from: '23:30', to: '00:00 (+1)' },
          ],
          outsideOpeningHours: false,
        },
      ])
      const employeeIds = data.employees.map((e: { id: number }) => e.id)
      const hoursIds = data.hours.map(
        (h: { employeeId: number }) => h.employeeId
      )
      expect(employeeIds).toContain(sellerId)
      expect(employeeIds).not.toContain(substituteId)
      expect(hoursIds).toEqual(employeeIds)
      expect(data.shifts).toEqual([])
      expect(data.substitutes).toEqual([
        { id: substituteId, displayName, area },
      ])
    } finally {
      writeTargets({ closed_weekdays: [1] })
    }
  })
})

describe('Grundlohn und Verantwortungsstufen', () => {
  const base = '/api/dienstplan'
  const wages = `${base}/wage-rates`
  const levels = `${base}/responsibility-levels`

  afterEach(() => {
    today = TODAY
  })

  it.each([
    ['get', wages],
    ['post', wages],
    ['patch', `${wages}/1`],
    ['delete', `${wages}/1`],
    ['get', levels],
    ['post', levels],
    ['patch', `${levels}/1`],
    ['delete', `${levels}/1`],
    ['post', `${levels}/1/rates`],
    ['patch', `${levels}/1/rates/1`],
    ['delete', `${levels}/1/rates/1`],
  ] as const)('schützt %s %s auch an der PIN-Station', async (method, url) => {
    await request(server)
      [method](url)
      .expect(401)
      .expect('Cache-Control', 'no-store')
    await request(server)[method](url).set(tokens['verkauf']).expect(403)
    const pin = await request(server)[method](url).set(ownerStation).expect(403)
    expect(pin.body).toMatchObject({
      error: 'personal_session_required',
      message: expect.any(String),
    })
  })

  it('verwaltet Grundlohn und Stufen mit Verlauf, offenen Löhnen, Mindestlohn-Hinweisen und Audit ohne Werte', async () => {
    today = '2027-08-14'
    expect(
      (await as().get(wages).expect(200).expect('Cache-Control', 'no-store'))
        .body.data
    ).toEqual([])
    expect(
      (await as().get(levels).expect(200).expect('Cache-Control', 'no-store'))
        .body.data
    ).toEqual([])
    const invalid = async (result: PromiseLike<{ body: unknown }>) =>
      expect((await result).body).toMatchObject({
        error: expect.any(String),
        message: expect.any(String),
      })

    await invalid(
      as()
        .post(wages, { validFrom: '2027-02-30', hourlyCents: 1500 })
        .expect(400)
    )
    await invalid(
      as()
        .post(wages, { validFrom: '2027-01-01', hourlyCents: 14.5 })
        .expect(400)
    )
    const low = await as()
      .post(wages, { validFrom: '2027-01-01', hourlyCents: 1400 })
      .expect(201)
    expect(low.body.warnings).toEqual([
      {
        code: 'below_minimum_wage',
        message: expect.stringContaining('14,60 €'),
      },
    ])
    const level = await as().post(levels, { name: 'Stufe Muster' }).expect(201)
    const levelPath = `${levels}/${level.body.data.id}`
    const ratePath = `${levelPath}/rates`
    await invalid(as().post(levels, { name: '  ' }).expect(400))
    await invalid(
      as()
        .post(ratePath, {
          validFrom: '2027-01-01',
          centsPerHour: 100,
          centsPerMonth: 10000,
        })
        .expect(400)
    )
    await invalid(as().post(ratePath, { validFrom: '2027-01-01' }).expect(400))
    const january = await as()
      .post(ratePath, { validFrom: '2027-01-01', centsPerHour: 100 })
      .expect(201)
    const july = await as()
      .post(ratePath, { validFrom: '2027-07-01', centsPerHour: 200 })
      .expect(201)
    await invalid(
      as()
        .post(ratePath, { validFrom: '2027-07-01', centsPerHour: 300 })
        .expect(400)
    )
    await as()
      .patch(`${ratePath}/${july.body.data.id}`, { centsPerHour: 125 })
      .expect(200)
    await as().patch(levelPath, { name: 'Leitung Muster' }).expect(200)
    expect((await as().get(levels).expect(200)).body.data).toEqual([
      expect.objectContaining({
        name: 'Leitung Muster',
        versions: [
          expect.objectContaining({ centsPerHour: 100, centsPerMonth: null }),
          expect.objectContaining({ centsPerHour: 125, centsPerMonth: null }),
        ],
      }),
    ])

    const bernd = await employee({
      displayName: 'Bernd Muster',
      area: 'buero',
      entryDate: '2027-01-01',
      weeklyHours: 0,
    })
    const contracts = `${base}/employees/${bernd}/contracts`
    const current = (await as().get(contracts).expect(200)).body.data[0]
    await invalid(
      as()
        .patch(`${contracts}/${current.id}`, { wageMode: 'falsch' })
        .expect(400)
    )
    await invalid(
      as()
        .patch(`${contracts}/${current.id}`, { responsibilityLevelId: 54321 })
        .expect(400)
    )
    const changed = await as()
      .patch(`${contracts}/${current.id}`, {
        wage_mode: 'grundlohn',
        responsibility_level_id: level.body.data.id,
        hourly_wage_cents: 'irrelevant',
      })
      .expect(200)
    expect(changed.body.data).toMatchObject({
      hourlyWageCents: null,
      wageMode: 'grundlohn',
      responsibilityLevelId: level.body.data.id,
    })
    expect(changed.body.warnings[0].code).toBe('below_minimum_wage')
    expect((await as().delete(levelPath).expect(409)).body).toMatchObject({
      error: 'responsibility_level_in_use',
      message: expect.stringContaining('Vertragsstand'),
    })
    await as()
      .patch(`${wages}/${low.body.data.id}`, { hourlyCents: 1500 })
      .expect(200)
    const later = await as()
      .post(wages, { validFrom: '2027-07-01', hourlyCents: 1550 })
      .expect(201)
    await invalid(
      as()
        .post(wages, { validFrom: '2027-07-01', hourlyCents: 1510 })
        .expect(400)
    )
    const vera = await employee({
      displayName: 'Vera Beispiel',
      area: 'buero',
      entryDate: '2027-01-01',
      hourlyWageCents: 1600,
    })
    const veraContracts = `${base}/employees/${vera}/contracts`
    const future = await as()
      .post(veraContracts, { validFrom: '2028-01-01', hourlyWageCents: 1234 })
      .expect(201)
    expect(future.body).not.toHaveProperty('warnings')
    expect(future.body.data.minimumWage.status).toBe('no-config')

    const comparisons = (await as().get(`${base}/employees`).expect(200)).body
      .data
    expect(
      comparisons.find((e: { id: number }) => e.id === bernd).wageComparison
    ).toMatchObject({
      hourlyRateCents: 1675,
      differenceCents: 125,
      wageMode: 'grundlohn',
      responsibilityLevelId: level.body.data.id,
    })
    expect(
      comparisons.find((e: { id: number }) => e.id === vera).wageComparison
    ).toMatchObject({
      hourlyRateCents: 1600,
      differenceCents: 50,
      wageMode: 'individuell',
    })
    await as()
      .post(`${base}/shifts`, {
        employeeId: bernd,
        date: '2027-06-30',
        startTime: '22:00',
        endTime: '01:00',
      })
      .expect(201)
    const month = async (key: string) =>
      (
        await as().get(`${base}/hours?month=${key}`).expect(200)
      ).body.data.rows.find(
        (row: { employeeId: number }) => row.employeeId === bernd
      ).month
    expect((await month('2027-06')).wageCost.full.amountCents).toBe(3200)
    expect((await month('2027-07')).wageCost.full.amountCents).toBe(1675)
    expect((await month('2027-07')).pay.hourlyWageCents).toBe(1675)

    const disposable = await as()
      .post(levels, { name: 'Muster auf Zeit' })
      .expect(201)
    const disposablePath = `${levels}/${disposable.body.data.id}`
    const monthly = await as()
      .post(`${disposablePath}/rates`, {
        validFrom: '2027-06-01',
        centsPerMonth: 10000,
      })
      .expect(201)
    const mia = await employee({
      displayName: 'Mia Test',
      area: 'buero',
      entryDate: '2027-06-16',
      wageMode: 'grundlohn',
      responsibilityLevelId: disposable.body.data.id,
    })
    const june = (
      await as().get(`${base}/hours?month=2027-06`).expect(200)
    ).body.data.rows.find(
      (row: { employeeId: number }) => row.employeeId === mia
    ).month
    expect(june.wageCost.full).toMatchObject({
      monthlyAllowanceCents: 5000,
      amountCents: 5000,
    })
    const miaContracts = `${base}/employees/${mia}/contracts`
    const miaStand = (await as().get(miaContracts).expect(200)).body.data[0]
    await as()
      .patch(`${miaContracts}/${miaStand.id}`, { responsibilityLevelId: null })
      .expect(200)
    await as()
      .delete(`${disposablePath}/rates/${monthly.body.data.id}`)
      .expect(200)
    await as().delete(disposablePath).expect(200)

    await as().delete(`${wages}/${later.body.data.id}`).expect(200)
    await as().delete(`${wages}/${low.body.data.id}`).expect(200)
    expect((await month('2027-07')).wageCost.full).toMatchObject({
      status: 'no-wage',
      amountCents: null,
    })
    await as().delete(`${ratePath}/${january.body.data.id}`).expect(200)

    const logs = await api.sequelize.query<{
      entity: string
      action: string
      data: string | null
    }>(
      `SELECT entity, action, data FROM audit_log
       WHERE entity IN ('wage_rate', 'responsibility_level', 'responsibility_level_rate')
          OR (entity = 'employee_contract' AND entity_id = :bernd)
       ORDER BY id`,
      { replacements: { bernd: String(bernd) }, type: QueryTypes.SELECT }
    )
    for (const entity of [
      'wage_rate',
      'responsibility_level',
      'responsibility_level_rate',
    ]) {
      expect(
        logs.filter((log) => log.entity === entity).map((log) => log.action)
      ).toEqual(expect.arrayContaining(['create', 'update', 'delete']))
    }
    expect(
      logs.filter((log) => log.entity === 'employee_contract')
    ).toHaveLength(2)
    for (const log of logs) {
      expect(log.data === null ? null : JSON.parse(log.data)).toEqual(
        log.entity === 'responsibility_level'
          ? null
          : { validFrom: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }
      )
    }
  })
  it('zählt die anteilige Monatszulage nach Austritt ohne Schichten oder Abwesenheiten in der Übersicht', async () => {
    today = '2027-06-20'
    const level = await as()
      .post(levels, { name: 'Monatszulage Beispiel' })
      .expect(201)
    const levelId = level.body.data.id
    await as()
      .post(`${levels}/${levelId}/rates`, {
        validFrom: '2027-06-01',
        centsPerMonth: 10000,
      })
      .expect(201)
    const overviewPath = `${base}/hours?month=2027-06&area=buero`
    const baseline = (await as().get(overviewPath).expect(200)).body.data
    const input = {
      displayName: 'Nora Beispiel',
      area: 'buero',
      entryDate: '2027-06-01',
      hourlyWageCents: 1600,
      responsibilityLevelId: levelId,
    }
    await as()
      .post(`${base}/employees`, { ...input, active: false })
      .expect(400)
      .expect(({ body }) => expect(body.error).toBe('exit_date_required'))
    const id = await employee(input)
    const employeePath = `${base}/employees/${id}`
    await as()
      .patch(employeePath, { active: false })
      .expect(400)
      .expect(({ body }) => expect(body.error).toBe('exit_date_required'))
    await as().patch(employeePath, { exitDate: '2027-06-15' }).expect(200)
    const before = (await as().get(overviewPath).expect(200)).body.data

    await as().patch(employeePath, { active: false }).expect(200)
    const profile = (await as().get(employeePath).expect(200)).body.data
    const june = (await as().get(overviewPath).expect(200)).body.data
    const row = june.rows.find(
      (row: { employeeId: number }) => row.employeeId === id
    )
    expect(row.month.wageCost).toEqual(profile.hours.month.wageCost)
    expect(row.month.wageCost.full).toMatchObject({
      plannedMinutes: 0,
      monthlyAllowanceCents: 5000,
      amountCents: 5000,
    })
    expect(june.totals.month.wageCost).toEqual(before.totals.month.wageCost)
    expect(june.totals.month.wageCost.full.amountCents).toBeGreaterThanOrEqual(
      5000
    )

    const july = (
      await as().get(`${base}/hours?month=2027-07&area=buero`).expect(200)
    ).body.data
    expect(july.rows).not.toContainEqual(
      expect.objectContaining({ employeeId: id })
    )
  })

  it.each([true, false])(
    'hält die Monatszulage bei fehlendem Austritt offen (Audit-Zeitpunkt: %s)',
    async (withAudit) => {
      today = '2027-07-12'
      const level = await as()
        .post(levels, { name: `Altbestand ${withAudit ? 'Probe' : 'Muster'}` })
        .expect(201)
      const levelId = level.body.data.id
      await as()
        .post(`${levels}/${levelId}/rates`, {
          validFrom: '2027-06-01',
          centsPerMonth: 10000,
        })
        .expect(201)
      const id = await employee({
        displayName: 'Jana Test',
        area: 'buero',
        entryDate: '2027-06-01',
        hourlyWageCents: 1600,
        responsibilityLevelId: levelId,
        employmentType: 'minijob',
      })
      await Employee.update({ active: false }, { where: { id } })
      if (withAudit) {
        // In Berlin ist bei diesem Audit-Zeitpunkt bereits der 1. Juni.
        await AuditLog.create({
          entity: 'employee',
          action: 'deactivate',
          entityId: String(id),
          userId: null,
          createdAt: new Date('2027-05-31T22:30:00Z'),
        })
      }

      const getMonth = async (month: string) => {
        const overview = (
          await as().get(`${base}/hours?month=${month}&area=buero`).expect(200)
        ).body.data
        return {
          row: overview.rows.find(
            (row: { employeeId: number }) => row.employeeId === id
          ).month,
          total: overview.totals.month.wageCost.full,
        }
      }
      const june = await getMonth('2027-06')
      expect(june.row.wageCost.full.monthlyAllowanceCents).toBe(
        withAudit ? 10000 : null
      )

      const profile = (await as().get(`${base}/employees/${id}`).expect(200))
        .body.data
      const july = await getMonth('2027-07')
      expect(july.row.wageCost).toEqual(profile.hours.month.wageCost)
      expect(july.row.wageCost.full).toMatchObject({
        monthlyAllowanceCents: null,
        amountCents: null,
        status: 'no-wage',
      })
      expect(july.row.minijob).toMatchObject({
        status: 'no-exit',
        plannedCostCents: null,
      })
      expect(july.total.missingWageCount).toBeGreaterThanOrEqual(1)
    }
  )
})

describe('Wochenmuster und Schichtläufe', () => {
  const shiftsPath = '/api/dienstplan/shifts'
  const repeatPath = `${shiftsPath}/repeat`
  const batchesPath = '/api/dienstplan/shift-batches'
  const input = (employeeId: number) => ({
    from: '2027-02-02',
    to: '2027-02-24',
    pattern: [
      { employeeId, weekdays: [2], startTime: '22:00', endTime: '06:00' },
    ],
  })

  it('schützt Anlegen und Rückgängig vor anderen Rollen und vor PIN-Sitzungen', async () => {
    for (const [headers, error] of [
      ...Object.values(tokens).map((token) => [token, 'forbidden'] as const),
      [ownerStation, 'personal_session_required'] as const,
    ]) {
      for (const res of [
        await request(server).post(repeatPath).set(headers).send(input(1)),
        await request(server).delete(`${batchesPath}/1`).set(headers),
      ]) {
        expect(res.status).toBe(403)
        expect(res.body).toMatchObject({ error, message: expect.any(String) })
      }
    }
  })

  it('begrenzt Startdaten auf 26 Wochen und validiert Zeiten sowie Musterkonflikte', async () => {
    const employeeId = await employee({
      displayName: 'Bernd Beispiel',
      area: 'backstube',
    })
    const body = input(employeeId)
    for (const [payload, error, message] of [
      [{ ...body, to: '2027-08-03' }, 'invalid_range', /26 Wochen/],
      [
        { ...body, pattern: [{ ...body.pattern[0], endTime: '22:00' }] },
        'same_start_end',
        /Beginn und Ende/,
      ],
      [
        { ...body, pattern: [{ ...body.pattern[0], breakMinutes: 480 }] },
        'invalid_break',
        /Pause/,
      ],
      [
        {
          ...body,
          pattern: [
            ...body.pattern,
            { employeeId, weekdays: [3], startTime: '04:00', endTime: '10:00' },
          ],
        },
        'repeat_pattern_overlap',
        /Zeile 1.*Zeile 2/,
      ],
    ] as const) {
      const res = await as().post(repeatPath, { ...payload, dryRun: true })
      expect(res.status).toBe(400)
      expect(res.body).toMatchObject({
        error,
        message: expect.stringMatching(message),
      })
    }
    const exact = await as().post(repeatPath, {
      ...body,
      to: '2027-08-02',
      dryRun: true,
    })
    expect(exact.status).toBe(200)
  })

  it('zeigt Nachtschichten samt Pausenhinweis, rechnet neu und macht nur unveränderte Schichten rückgängig', async () => {
    const employeeId = await employee({
      displayName: 'Vera Beispiel',
      area: 'backstube',
    })
    const body = { ...input(employeeId), to: '2027-03-03' }
    const counts = async () =>
      Promise.all([Shift.count(), ShiftBatch.count(), AuditLog.count()])
    const before = await counts()
    const preview = await as().post(repeatPath, { ...body, dryRun: true })
    expect(preview.status).toBe(200)
    expect(await counts()).toEqual(before)
    expect(preview.body.data.batchId).toBeNull()
    expect(preview.body.data.create).toMatchObject([
      { date: '2027-02-02', endsNextDay: true, endDate: '2027-02-03' },
      { date: '2027-02-09', endsNextDay: true, endDate: '2027-02-10' },
      { date: '2027-02-16', endsNextDay: true, endDate: '2027-02-17' },
      { date: '2027-02-23', endsNextDay: true, endDate: '2027-02-24' },
      { date: '2027-03-02', endsNextDay: true, endDate: '2027-03-03' },
    ])
    const conflict = await as().post(shiftsPath, {
      employeeId,
      date: '2027-02-24',
      startTime: '04:00',
      endTime: '12:00',
    })
    expect(conflict.status).toBe(201)
    const saved = await as().post(repeatPath, body)
    expect(saved.status).toBe(201)
    const { batchId, create, conflicts } = saved.body.data
    expect(conflicts).toMatchObject([
      {
        date: '2027-02-23',
        existingShiftId: conflict.body.data.id,
        existingShiftDate: '2027-02-24',
      },
    ])
    expect(create).toHaveLength(4)
    expect(create[0].breakWarning).toEqual(conflict.body.data.breakWarning)
    for (const shift of create) {
      const expected = preview.body.data.create.find(
        (entry: { date: string }) => entry.date === shift.date
      )
      expect(shift).toMatchObject(expected)
    }
    expect(await ShiftBatch.findByPk(batchId)).toMatchObject({
      createdBy: expect.any(Number),
      shiftCount: 4,
    })

    const noChange = create[0]
    const edited = create[1]
    const moved = create[2]
    const movedDate = '2027-03-16'
    expect(
      (
        await as().patch(`${shiftsPath}/${noChange.id}`, {
          date: noChange.date,
        })
      ).status
    ).toBe(200)
    // Eine Änderung zurück auf die ursprünglichen Werte bleibt geschützt.
    expect(
      (await as().patch(`${shiftsPath}/${edited.id}`, { note: 'Testnotiz' }))
        .status
    ).toBe(200)
    expect(
      (await as().patch(`${shiftsPath}/${edited.id}`, { note: null })).status
    ).toBe(200)
    expect(
      (await as().patch(`${shiftsPath}/${moved.id}`, { date: movedDate }))
        .status
    ).toBe(200)
    expect((await as().delete(`${shiftsPath}/${create[3].id}`)).status).toBe(
      200
    )

    const list = await as().get(batchesPath)
    expect(list.body.data[0]).toEqual({
      id: batchId,
      from: body.from,
      to: body.to,
      count: 4,
      remainingCount: 3,
      undone: false,
    })
    const undo = await as().delete(`${batchesPath}/${batchId}`)
    expect(undo.status).toBe(200)
    expect(undo.body.data).toMatchObject({
      id: batchId,
      deletedCount: 1,
      kept: [
        { id: edited.id, displayName: 'Vera Beispiel', date: edited.date },
        { id: moved.id, displayName: 'Vera Beispiel', date: movedDate },
      ],
    })
    expect(await Shift.findByPk(noChange.id)).toBeNull()
    expect(await Shift.findByPk(edited.id)).not.toBeNull()
    expect(await Shift.findByPk(moved.id)).toMatchObject({ date: movedDate })
    expect(await Shift.findByPk(conflict.body.data.id)).not.toBeNull()
    expect((await as().get(batchesPath)).body.data[0]).toMatchObject({
      id: batchId,
      remainingCount: 2,
      undone: true,
    })
    expect(
      (await as().delete(`${batchesPath}/${batchId}`)).body.data
    ).toMatchObject({
      id: batchId,
      deletedCount: 0,
      kept: [{ id: edited.id }, { id: moved.id }],
    })
    const audits = await AuditLog.findAll({
      where: { entity: 'shift_batch', entityId: String(batchId) },
      order: [['id', 'ASC']],
    })
    expect(audits.map((entry) => entry.data)).toEqual([
      {
        count: 4,
        from: body.from,
        to: body.to,
        message:
          'Wochenmuster übernommen: 4 Schichten, Zeitraum 2027-02-02 bis 2027-03-03',
      },
      { count: 1, message: 'Wiederholung rückgängig: 1 Schichten' },
    ])
  })

  it('prüft bei Nachtschichten am letzten Startdatum auch Konflikte und Urlaub am Folgetag', async () => {
    const vera = await employee({
      displayName: 'Vera Probe',
      area: 'backstube',
    })
    const max = await employee({
      displayName: 'Max Beispiel',
      area: 'backstube',
    })
    const body = {
      from: '2027-02-03',
      to: '2027-02-16',
      pattern: [input(vera).pattern[0], input(max).pattern[0]],
    }
    const nextDay = '2027-02-17'
    const preview = await as().post(repeatPath, { ...body, dryRun: true })
    expect(preview.status).toBe(200)
    expect(
      preview.body.data.create.filter(
        (shift: { date: string }) => shift.date === body.to
      )
    ).toMatchObject([
      { employeeId: vera, date: body.to, endsNextDay: true, endDate: nextDay },
      { employeeId: max, date: body.to, endsNextDay: true, endDate: nextDay },
    ])
    const existing = await as().post(shiftsPath, {
      employeeId: vera,
      date: nextDay,
      startTime: '04:00',
      endTime: '10:00',
    })
    expect(existing.status).toBe(201)
    const absence = await as().post('/api/dienstplan/absences', {
      employeeId: max,
      startDate: nextDay,
      type: 'urlaub',
      status: 'genehmigt',
    })
    expect(absence.status).toBe(201)

    const saved = await as().post(repeatPath, body)
    expect(saved.status).toBe(201)
    expect(saved.body.data.create).toMatchObject([
      { employeeId: vera, date: '2027-02-09', endDate: '2027-02-10' },
      { employeeId: max, date: '2027-02-09', endDate: '2027-02-10' },
    ])
    expect(saved.body.data.conflicts).toMatchObject([
      {
        employeeId: vera,
        date: body.to,
        existingShiftDate: nextDay,
        existingShiftId: existing.body.data.id,
      },
    ])
    expect(saved.body.data.skipped).toMatchObject([
      {
        employeeId: max,
        date: body.to,
        reason: 'abwesend',
        reasonDate: nextDay,
      },
    ])
    for (const employeeId of [vera, max]) {
      const lastDay = await as().get(
        `${shiftsPath}?from=${body.to}&to=${body.to}&employeeId=${employeeId}`
      )
      expect(lastDay.status).toBe(200)
      expect(lastDay.body.data).toEqual([])
    }
  })

  it('rollt bereits geschriebene Schichten und den Lauf bei einem Fehler zurück', async () => {
    const employeeId = await employee({
      displayName: 'Nina Beispiel',
      area: 'backstube',
    })
    const beforeBatches = await ShiftBatch.count()
    const writeAudit = jest
      .spyOn(AuditLog, 'create')
      .mockRejectedValueOnce(new Error('Audit-Testfehler'))
    const logError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined)
    try {
      const res = await as().post(repeatPath, input(employeeId))
      expect(res.status).toBe(500)
      expect(res.body).toMatchObject({
        error: expect.any(String),
        message: expect.any(String),
      })
      expect(writeAudit).toHaveBeenCalledTimes(1)
      expect(await Shift.count({ where: { employeeId } })).toBe(0)
      expect(await ShiftBatch.count()).toBe(beforeBatches)
    } finally {
      writeAudit.mockRestore()
      logError.mockRestore()
    }
  })

  it('übernimmt die Quellwoche nach Startdatum und filtert nach Personen und Bereich', async () => {
    const vera = await employee({
      displayName: 'Vera Muster',
      area: 'backstube',
    })
    const bernd = await employee({
      displayName: 'Bernd Probe',
      area: 'backstube',
    })
    const max = await employee({ displayName: 'Max Muster', area: 'verkauf' })
    for (const shift of [
      {
        employeeId: vera,
        date: '2027-01-31',
        startTime: '23:00',
        endTime: '05:00',
      },
      {
        employeeId: vera,
        date: '2027-02-01',
        startTime: '23:00',
        endTime: '05:00',
      },
      {
        employeeId: vera,
        date: '2027-02-06',
        startTime: '00:00',
        endTime: '08:00',
      },
      {
        employeeId: bernd,
        date: '2027-02-03',
        startTime: '04:00',
        endTime: '08:00',
      },
      {
        employeeId: max,
        date: '2027-02-04',
        startTime: '09:00',
        endTime: '13:00',
      },
      {
        employeeId: vera,
        date: '2027-02-08',
        startTime: '07:00',
        endTime: '13:00',
      },
    ]) {
      expect(
        (
          await as().post(shiftsPath, {
            ...shift,
            note: 'Erfundene Quellnotiz',
          })
        ).status
      ).toBe(201)
    }
    const res = await as().post(repeatPath, {
      sourceWeek: '2027-02-05',
      from: '2027-02-15',
      to: '2027-02-21',
      area: 'backstube',
      employeeIds: [vera, max],
    })
    expect(res.status).toBe(201)
    expect(res.body.data.create).toMatchObject([
      {
        employeeId: vera,
        date: '2027-02-15',
        startTime: '23:00',
        endDate: '2027-02-16',
        note: null,
      },
      { employeeId: vera, date: '2027-02-20', startTime: '00:00', note: null },
    ])
    expect(res.body.data.skipped).toEqual([])
    expect(res.body.data.conflicts).toEqual([])
  })

  it('schreibt bei gleichzeitiger Übernahme jede Schicht höchstens einmal', async () => {
    const employeeId = await employee({
      displayName: 'Mia Beispiel',
      area: 'backstube',
    })
    const body = { ...input(employeeId), to: '2027-02-02' }
    const results = await Promise.all([
      as().post(repeatPath, body),
      as().post(repeatPath, body),
    ])
    expect(results.map((res) => res.status).sort()).toEqual([200, 201])
    const second = results.find((res) => res.status === 200)
    expect(second?.body.data).toMatchObject({
      batchId: null,
      create: [],
      conflicts: [{ date: '2027-02-02', existingShiftId: expect.any(Number) }],
    })
    expect(await Shift.count({ where: { employeeId } })).toBe(1)
  })
})

describe('Zuschlagsprofile und Monatsprognose (TASK-059)', () => {
  const base = '/api/dienstplan'
  const profiles = `${base}/surcharge-profiles`
  const night = {
    kind: 'nacht',
    fromTime: '20:00',
    toTime: '06:00',
    percent: 25,
    validFrom: '2027-01-01',
  }

  it('schützt Profil- und Stundenrouten mit einer persönlichen Inhaber-Sitzung', async () => {
    for (const [url, method] of [
      [profiles, 'get'],
      [`${profiles}/proposal`, 'get'],
      [`${profiles}/1`, 'get'],
      [profiles, 'post'],
      [`${profiles}/1`, 'patch'],
      [`${profiles}/1`, 'delete'],
      [`${base}/hours?month=2027-01`, 'get'],
    ] as const) {
      await request(server)[method](url).expect(401)
      await request(server)[method](url).set(tokens.backstube).expect(403)
      await request(server)[method](url).set(ownerStation).expect(403)
    }
    const proposal = await as()
      .get(`${profiles}/proposal?validFrom=2027-01-01`)
      .expect(200)
    expect(proposal.headers['cache-control']).toBe('no-store')
    expect(proposal.body.data).toMatchObject({
      status: 'ok',
      rules: expect.arrayContaining([
        expect.objectContaining(night),
        expect.objectContaining({
          kind: 'nacht_0_4',
          percent: 40,
          requiresStartBeforeMidnight: true,
        }),
        expect.objectContaining({ kind: 'sonntag', percent: 50 }),
        expect.objectContaining({ kind: 'feiertag', percent: 125 }),
        expect.objectContaining({ kind: 'feiertag_hoch', percent: 150 }),
      ]),
    })
    expect(
      (await as().get(`${profiles}/proposal?validFrom=2028-01-01`).expect(200))
        .body.data
    ).toMatchObject({ status: 'no-config', rules: null })
  })

  it('validiert Eingaben, führt Regelstände fort, schützt Vertragsverweise und auditiert ohne Werte', async () => {
    const name = 'Testprofil Nacht'
    for (const rule of [
      { ...night, kind: 'anderer' },
      { ...night, fromTime: '24:00' },
      { ...night, toTime: '6:00' },
      { ...night, percent: 25.123 },
      { ...night, percent: -1 },
      { ...night, percent: '25' },
      { ...night, validFrom: '2027-02-31' },
      { ...night, requiresStartBeforeMidnight: 'ja' },
    ]) {
      const bad = await as()
        .post(profiles, { name, rules: [rule] })
        .expect(400)
      expect(bad.body).toMatchObject({
        error: 'validation_failed',
        message: expect.any(String),
      })
    }
    await as().post(profiles, { name, rules: [] }).expect(400)
    await as()
      .post(profiles, { name, rules: [night, night] })
      .expect(400)
    const created = await as()
      .post(profiles, { name, rules: [night] })
      .expect(201)
    const profileId = created.body.data.id
    const path = `${profiles}/${profileId}`
    expect(created.body.data).toMatchObject({
      name,
      rules: [expect.objectContaining(night)],
    })
    await as()
      .post(profiles, { name, rules: [night] })
      .expect(400)
    const listed = await as().get(profiles).expect(200)
    expect(listed.headers['cache-control']).toBe('no-store')
    expect(listed.body.data).toContainEqual(created.body.data)

    const bernd = await employee({
      displayName: 'Bernd Muster',
      area: 'backstube',
      entryDate: '2027-01-01',
      weeklyHours: 20,
      hourlyWageCents: 1500,
    })
    const contracts = `${base}/employees/${bernd}/contracts`
    const [first] = (await as().get(contracts).expect(200)).body.data
    await as()
      .patch(`${contracts}/${first.id}`, { surcharge_profile_id: 999999 })
      .expect(400)
    const assigned = await as()
      .patch(`${contracts}/${first.id}`, { surcharge_profile_id: profileId })
      .expect(200)
    expect(assigned.body.data.surchargeProfileId).toBe(profileId)
    await as()
      .delete(path)
      .expect(409)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          error: 'surcharge_profile_in_use',
          message: expect.stringContaining('Vertragsstand'),
        })
      })

    for (const date of ['2027-01-09', '2027-02-06']) {
      await as()
        .post(`${base}/shifts`, {
          employeeId: bernd,
          date,
          startTime: '02:00',
          endTime: '10:00',
          breakMinutes: 30,
        })
        .expect(201)
    }
    const readMonth = async (month: string) => {
      const response = await as()
        .get(`${base}/hours?month=${month}`)
        .expect(200)
      expect(response.headers['cache-control']).toBe('no-store')
      return response.body.data.rows.find(
        (row: { employeeId: number }) => row.employeeId === bernd
      ).month.surcharges
    }
    const january = await readMonth('2027-01')
    expect(january).toMatchObject({
      projected: true,
      minutes: { estg_night_25: 225, arbzg_night: 180 },
      ruleMinutes: { nacht: 225 },
      contractualCents: 1406,
      taxFreeCents: 1406,
      svFreeCents: 1406,
      taxableCents: 0,
      svLiableCents: 0,
    })
    await as()
      .patch(path, { rules: [{ ...night, percent: 30 }] })
      .expect(400)
    await as()
      .patch(path, {
        rules: [{ ...night, percent: 30, validFrom: '2027-02-01' }],
      })
      .expect(200)
    expect(
      (await as().get(path).expect(200)).body.data.rules.map(
        ({ validFrom, percent }: { validFrom: string; percent: number }) => [
          validFrom,
          percent,
        ]
      )
    ).toEqual([
      ['2027-01-01', 25],
      ['2027-02-01', 30],
    ])
    expect(await readMonth('2027-01')).toEqual(january)
    expect(await readMonth('2027-02')).toMatchObject({
      contractualCents: 1688,
      taxFreeCents: 1406,
      svFreeCents: 1406,
      taxableCents: 281,
      svLiableCents: 281,
    })

    const next = await as()
      .post(contracts, {
        validFrom: '2027-03-01',
        surchargeProfileId: null,
        weeklyHours: 20,
        hourlyWageCents: 1500,
      })
      .expect(201)
    expect(next.body.data.surchargeProfileId).toBeNull()
    await as().delete(path).expect(409) // auch der alte Vertragsstand schützt das Profil
    await as()
      .patch(`${contracts}/${first.id}`, { surchargeProfileId: null })
      .expect(200)
    await as().delete(path).expect(200)
    await as().get(path).expect(404)
    const events = await api.sequelize.query<{
      action: string
      data: string | null
    }>(
      `SELECT action, data FROM audit_log
       WHERE entity = 'surcharge_profile' AND entity_id = :id ORDER BY id`,
      { replacements: { id: String(profileId) }, type: QueryTypes.SELECT }
    )
    expect(
      events.map((event) => ({
        ...event,
        data: event.data && JSON.parse(event.data),
      }))
    ).toEqual([
      { action: 'create', data: {} },
      { action: 'update', data: {} },
      { action: 'delete', data: {} },
    ])
  })

  it('prüft den Minijob einschließlich beitragspflichtiger Zuschläge nur für Tage mit Minijob-Vertrag', async () => {
    const id = await employee({
      displayName: 'Vera Beispiel',
      area: 'backstube',
      entryDate: '2027-01-01',
      employmentType: 'minijob',
      hourlyWageCents: 1500,
    })
    for (const date of ['02', '04', '06', '08', '10', '12', '14']) {
      await as()
        .post(`${base}/shifts`, {
          employeeId: id,
          date: `2027-01-${date}`,
          startTime: '00:00',
          endTime: '06:00',
        })
        .expect(201)
    }
    const overview = async () => {
      const { body } = await as()
        .get(`${base}/hours?month=2027-01&area=backstube`)
        .expect(200)
      return {
        month: body.data.rows.find(
          (row: { employeeId: number }) => row.employeeId === id
        ).month,
        minijobs: body.data.totals.month.minijob,
      }
    }
    // Ohne Zuschlagsprofil wird kein Zuschlag gezahlt: die Prüfung bleibt möglich.
    const unprofiled = await overview()
    expect(unprofiled.month.minijob).toMatchObject({
      status: 'ok',
      limitCents: 63300,
      plannedCostCents: 63000,
      overCents: null,
    })

    const created = await as()
      .post(profiles, {
        name: 'Nacht Muster Minijob',
        rules: [{ ...night, fromTime: '00:00', toTime: '05:00', percent: 30 }],
      })
      .expect(201)
    const surchargeProfileId = created.body.data.id
    const contracts = `${base}/employees/${id}/contracts`
    const [first] = (await as().get(contracts).expect(200)).body.data
    await as()
      .patch(`${contracts}/${first.id}`, { surchargeProfileId })
      .expect(200)
    const over = await overview()
    expect(over.month).toMatchObject({
      wageCost: { full: { amountCents: 63000 } },
      surcharges: { svFreeCents: 13125, svLiableCents: 2625 },
      minijob: {
        status: 'over',
        limitCents: 63300,
        plannedCostCents: 65625,
        overCents: 2325,
      },
    })
    expect(over.minijobs).toMatchObject({
      overCount: unprofiled.minijobs.overCount + 1,
      openCount: unprofiled.minijobs.openCount,
    })

    const regular = await as()
      .post(contracts, {
        validFrom: '2027-01-20',
        employmentType: 'teilzeit',
        hourlyWageCents: 1500,
      })
      .expect(201)
    await as()
      .post(`${base}/shifts`, {
        employeeId: id,
        date: '2027-01-21',
        startTime: '02:00',
        endTime: '06:00',
      })
      .expect(201)
    const mixedOpen = (await overview()).month
    expect(mixedOpen.surcharges.svLiableCents).toBeNull()
    expect(mixedOpen.minijob).toEqual(over.month.minijob)

    await as()
      .patch(`${contracts}/${regular.body.data.id}`, { surchargeProfileId })
      .expect(200)
    const mixed = (await overview()).month
    expect(mixed.surcharges.svLiableCents).toBe(2850)
    expect(mixed.minijob).toEqual(over.month.minijob)

    const previousToday = today
    try {
      today = '2027-01-31'
      const { body } = await as().get(`${base}/employees/${id}`).expect(200)
      expect(body.data.hours.month.minijob).toEqual(mixed.minijob)
    } finally {
      today = previousToday
    }
  })

  it('zählt nur geplante Arbeit von Beschäftigten und warnt bei ArbZG-Nachtarbeit ohne Profil', async () => {
    const mia = await employee({
      displayName: 'Mia Test',
      area: 'backstube',
      entryDate: '2027-01-01',
    })
    const work = { date: '2027-05-07', startTime: '22:00', endTime: '01:00' }
    await as()
      .post(`${base}/shifts`, { ...work, employeeId: 999999 })
      .expect(404)
    await as()
      .post(`${base}/shifts`, { ...work, employeeId: mia })
      .expect(201)
    await as()
      .post(`${base}/absences`, {
        employeeId: mia,
        type: 'urlaub',
        startDate: '2027-05-02',
        endDate: '2027-05-02',
      })
      .expect(201)
    const { body } = await as().get(`${base}/hours?month=2027-05`).expect(200)
    expect(
      body.data.rows.map((row: { employeeId: number }) => row.employeeId)
    ).not.toContain(999999)
    const row = body.data.rows.find(
      (entry: { employeeId: number }) => entry.employeeId === mia
    )
    expect(row.month.surcharges).toMatchObject({
      minutes: {
        arbzg_night: 180,
        estg_night_25: 120,
        estg_night_40: 60,
        estg_sunday_50: 0,
        estg_holiday_150: 0,
      },
      contractualCents: null,
      warnings: [
        {
          code: 'night_work_without_profile',
          message:
            'Ausgleich für Nachtarbeit geregelt? Zuschlag oder freie Tage (§ 6 Abs. 5 ArbZG)',
        },
      ],
    })
  })
})

describe('Sachbezug je Vertragsstand', () => {
  const base = '/api/dienstplan'
  const january = '2027-01'
  const hoursPath = `${base}/hours?month=${january}`
  const overridesPath = (id: number, month = january) =>
    `${base}/employees/${id}/benefit-overrides/${month}`

  it('schützt Monatsabweichungen und Stunden mit der persönlichen Inhaber-Sitzung', async () => {
    for (const [headers, status, code] of [
      [{}, 401, 'unauthorized'],
      [tokens['verkauf'], 403, 'forbidden'],
      [ownerStation, 403, 'personal_session_required'],
    ] as const) {
      const client = request(server)
      for (const call of [
        client.get(hoursPath),
        client.put(overridesPath(1)).send({ mealCents: 0 }),
        client.delete(overridesPath(1)),
      ]) {
        const response = await call
          .set(headers)
          .expect(status)
          .expect('Cache-Control', 'no-store')
        expect(response.body).toMatchObject({
          error: code,
          message: expect.any(String),
        })
      }
    }
  })

  it('speichert Vertragswerte, warnt bei Gehaltsumwandlung und hält Werte aus dem Audit', async () => {
    const id = await employee({
      displayName: 'Bernd Muster',
      area: 'buero',
      entryDate: '2027-01-01',
      employmentType: 'minijob',
      hourlyWageCents: 1725,
    })
    const contracts = `${base}/employees/${id}/contracts`
    const initial = (await as().get(contracts).expect(200)).body.data[0]
    for (const fields of [
      { meals: { breakfast: 'ja' } },
      { meals: { supper: true } },
      { benefitCents: -1 },
      { benefitCents: 100.5 },
      { benefitCents: '5000' },
      { benefitCents: 5000 },
      { benefitKind: 'gutschein' },
      { benefitConfirmed: true },
      { benefitCents: 5000, benefitKind: 'unbekannt' },
      { benefitConfirmed: 'ja' },
    ]) {
      const response = await as()
        .post(contracts, { validFrom: '2027-01-16', ...fields })
        .expect(400)
      expect(response.body).toMatchObject({
        error: expect.any(String),
        message: expect.any(String),
      })
    }
    const created = await as()
      .post(contracts, {
        validFrom: '2027-01-16',
        employmentType: 'minijob',
        hourlyWageCents: 1590,
        meals: { breakfast: true },
        benefit_cents: 5000,
        benefit_kind: 'gutschein',
        benefit_confirmed: true,
      })
      .expect(201)
      .expect('Cache-Control', 'no-store')
    const warning = {
      code: 'salary_conversion',
      message: 'Gehaltsumwandlung - der Gutschein wäre steuerpflichtig',
    }
    expect(created.body).toMatchObject({
      data: {
        meals: { breakfast: true, lunch: false, dinner: false },
        benefitCents: 5000,
        benefitConfirmed: true,
        benefitKind: 'gutschein',
        benefitWarnings: [warning],
      },
      warnings: [warning],
    })
    const changed = await as()
      .patch(`${contracts}/${created.body.data.id}`, {
        meals: { dinner: true },
        benefitCents: 4965,
      })
      .expect(200)
    expect(changed.body.data).toMatchObject({
      meals: { breakfast: true, lunch: false, dinner: true },
      benefitCents: 4965,
      benefitConfirmed: false,
    })
    await as()
      .patch(`${base}/employees/${id}`, {
        validFrom: '2027-02-01',
        weeklyHours: 9,
      })
      .expect(200)
    const carried = (await as().get(contracts).expect(200)).body.data.find(
      (stand: { validFrom: string }) => stand.validFrom === '2027-02-01'
    )
    expect(carried).toMatchObject({
      weeklyHours: 9,
      meals: { breakfast: true, lunch: false, dinner: true },
      benefitCents: 4965,
      benefitKind: 'gutschein',
      benefitConfirmed: false,
    })
    const cleared = await as()
      .patch(`${contracts}/${created.body.data.id}`, {
        meals: null,
        benefitCents: null,
      })
      .expect(200)
    expect(cleared.body.data).toMatchObject({
      meals: initial.meals,
      benefitCents: null,
      benefitConfirmed: false,
      benefitKind: null,
    })
    const events = await api.sequelize.query<{ action: string; data: string }>(
      `SELECT action, data FROM audit_log WHERE entity = 'employee_contract' AND entity_id = :id ORDER BY id`,
      { replacements: { id: String(id) }, type: QueryTypes.SELECT }
    )
    expect(
      events.map(({ action, data }) => [action, JSON.parse(data)])
    ).toEqual([
      ['create', { validFrom: '2027-01-01' }],
      ['create', { validFrom: '2027-01-16' }],
      ['update', { validFrom: '2027-01-16' }],
      ['create', { validFrom: '2027-02-01' }],
      ['update', { validFrom: '2027-01-16' }],
    ])
  })

  it('liefert beide Gutscheinvarianten mit den Beiträgen für die Monatsabrechnung', async () => {
    const id = await employee({
      displayName: 'Mia Test',
      area: 'buero',
      entryDate: '2027-01-01',
      employmentType: 'minijob',
      benefitCents: 4800,
      benefitKind: 'gutschein',
    })
    const { body } = await as().get(hoursPath).expect(200)
    const { month } = body.data.rows.find(
      (row: { employeeId: number }) => row.employeeId === id
    )
    expect(month.benefits.benefit).toMatchObject({
      status: 'open',
      variants: {
        ifFree: {
          grossCents: 4800,
          taxableCents: 0,
          svLiableCents: 0,
          minijobCents: 0,
          payoutDeductionCents: 4800,
        },
        ifTaxable: {
          grossCents: 4800,
          taxableCents: 4800,
          svLiableCents: 4800,
          minijobCents: 4800,
          payoutDeductionCents: 4800,
        },
      },
    })
    expect(month.minijob).toMatchObject({
      status: 'open-benefit',
      variants: {
        ifFree: { plannedCostCents: 0 },
        ifTaxable: { plannedCostCents: 4800 },
      },
    })
  })

  it('verwendet Monatsabweichungen vor Vertragswerten, lädt sie ins Profil und protokolliert nur den Monat', async () => {
    const id = await employee({
      displayName: 'Vera Beispiel',
      area: 'buero',
      entryDate: '2027-01-01',
      employmentType: 'minijob',
      hourlyWageCents: 1625,
      meals: { breakfast: true },
      benefitCents: 5000,
      benefitKind: 'gutschein',
      benefitConfirmed: true,
    })
    const readMonth = async (month = january) =>
      (
        await as()
          .get(`${base}/hours?month=${month}`)
          .expect(200)
          .expect('Cache-Control', 'no-store')
      ).body.data.rows.find(
        (row: { employeeId: number }) => row.employeeId === id
      ).month
    expect(await readMonth()).toMatchObject({
      benefits: {
        meal: { amountCents: 7300 },
        benefit: { amountCents: 5000, status: 'free' },
      },
      benefitOverride: null,
      minijob: { status: 'ok', plannedCostCents: 7300 },
    })
    const url = overridesPath(id)
    for (const [endpoint, body] of [
      [overridesPath(id, '2027-13'), { mealCents: 0 }],
      [url, {}],
      [url, { mealCents: -1 }],
      [url, { benefitCents: 5000.5 }],
    ] as const) {
      const response = await as().put(endpoint, body).expect(400)
      expect(response.body).toMatchObject({
        error: expect.any(String),
        message: expect.any(String),
      })
    }
    await as().put(overridesPath(999999), { mealCents: 0 }).expect(404)
    await as()
      .put(url, { mealCents: 0, benefitCents: 5001 })
      .expect(200)
      .expect('Cache-Control', 'no-store')
    expect(await readMonth()).toMatchObject({
      benefits: {
        meal: { amountCents: 0 },
        benefit: {
          amountCents: 5001,
          status: 'taxable',
          warnings: [{ code: 'benefit_limit_exceeded' }],
        },
      },
      benefitOverride: { mealCents: 0, benefitCents: 5001 },
      minijob: { status: 'ok', plannedCostCents: 5001 },
    })
    // Dieselbe PUT-Anfrage ist wiederholbar; danach ersetzt ein Feld die gesamte Abweichung.
    await as().put(url, { mealCents: 0, benefitCents: 5001 }).expect(200)
    await as().put(url, { mealCents: 435 }).expect(200)
    expect(await readMonth()).toMatchObject({
      benefits: {
        meal: { amountCents: 435 },
        benefit: { amountCents: 5000, status: 'free' },
      },
      benefitOverride: { mealCents: 435, benefitCents: null },
    })
    const previousToday = today
    try {
      today = '2027-01-17'
      const profile = await as().get(`${base}/employees/${id}`).expect(200)
      expect(profile.body.data.hours.month.benefitOverride).toEqual({
        mealCents: 435,
        benefitCents: null,
      })
    } finally {
      today = previousToday
    }
    expect(await readMonth('2028-01')).toMatchObject({
      benefits: {
        meal: { status: 'no-config', amountCents: null },
        benefit: { status: 'no-config', amountCents: 5000 },
      },
      benefitOverride: null,
    })
    await as().delete(url).expect(200)
    await as().delete(url).expect(200)
    expect(await readMonth()).toMatchObject({
      benefits: { meal: { amountCents: 7300 } },
      benefitOverride: null,
    })
    const events = await api.sequelize.query<{ action: string; data: string }>(
      `SELECT action, data FROM audit_log WHERE entity = 'employee_benefit_override' AND entity_id = :id ORDER BY id`,
      { replacements: { id: String(id) }, type: QueryTypes.SELECT }
    )
    expect(
      events.map(({ action, data }) => [action, JSON.parse(data)])
    ).toEqual([
      ['create', { month: january }],
      ['update', { month: january }],
      ['delete', { month: january }],
    ])
  })
})
