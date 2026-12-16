/**
 * TASK-104 `/api/extern` auf der echten API: Schalter (aus = 404), öffentliches
 * Sortiment und Öffnungszeiten, CORS, Rate-Limit, Fehlerformat, keine Daten in
 * Logs - und vor allem die **Trennung** von der Verwaltung in beide Richtungen.
 * Eine Test-Kontoart `partner` mit Konten im Speicher ersetzt die echte (TASK-106).
 */
import express, { Application, Router } from 'express'
import request from 'supertest'

import {
  AppSetting,
  AuditLog,
  ExternSession,
  getSequelize,
} from '../../src/models'
import type { ExternAuthService } from '../../src/services/extern-auth.service'
import { bearer, createUser, login, sessionFor } from '../helpers/auth'
import {
  createExternApp,
  createExternModule,
  ExternModule,
  ExternOptions,
} from '../../src/routes/extern.routes'
import { createTestApp, TestApp } from '../helpers/createTestApp'
import { makeProductsDir, removeTempDirs } from '../helpers/hqProducts'

const ORIGIN = 'https://pages.example.test'
const accounts = new Map<number, { active: boolean }>([
  [1, { active: true }],
  [2, { active: true }],
])
let extern: ExternAuthService

function partnerModule(auth: ExternAuthService, _helpers?: unknown) {
  extern = auth
  const open = Router()
  open.post('/login', async (req, res) => {
    const id = Number(req.body?.id)
    if (!accounts.get(id)?.active) {
      res.status(401).json({ success: false, error: 'invalid_credentials' })
      return
    }
    const issued = await getSequelize().transaction((t) =>
      auth.issueSession('partner', id, 'jest', t)
    )
    res.json({ success: true, data: issued })
  })
  const closed = Router()
  closed.get('/ping', (req, res) => {
    res.json({ success: true, data: { accountId: req.extern?.accountId } })
  })
  closed.get('/boom', () => {
    throw new Error('SELECT secret FROM kunden WHERE name = "Testmarkt Nord"')
  })
  closed.post('/echo', (_req, res) => {
    res.json({ success: true })
  })
  return {
    hooks: {
      isActive: async (id: number) => accounts.get(id)?.active ?? false,
    },
    public: open,
    private: closed,
  }
}

let api: TestApp

/**
 * Ein zweiter, schlanker Aufbau nur mit dem externen Router auf derselben
 * Datenbank - die Modelle sind Singletons, ein zweites `createTestApp` würde
 * die erste Verbindung schließen.
 */
function mini(options: ExternOptions): Application {
  const app = express()
  app.set('trust proxy', 'loopback')
  app.use('/api/extern', createExternModule(options).router)
  return app
}

async function partnerLogin(id: number) {
  const res = await request(api.app)
    .post('/api/extern/partner/login')
    .send({ id })
  expect(res.status).toBe(200)
  return res.body.data as {
    token: string
    refreshToken: string
    expiresIn: number
  }
}

beforeAll(async () => {
  const productsDir = makeProductsDir()
  api = await createTestApp({
    app: {
      hqProducts: { productsDir, writeDir: null },
      extern: {
        enabled: true,
        corsOrigins: [ORIGIN],
        kinds: { partner: partnerModule },
        rateLimit: { ipMax: 1000, accountMax: 1000 },
        accessLog: false,
      },
    },
  })
})
afterAll(async () => {
  await api.close()
  removeTempDirs()
})

describe('Schalter EXTERN_API', () => {
  it('ist ohne Einstellung aus: der ganze Pfad antwortet 404', async () => {
    const saved = process.env['EXTERN_API']
    delete process.env['EXTERN_API']
    try {
      const off = mini({ kinds: { partner: partnerModule } })
      for (const path of [
        '/api/extern/oeffentlich/sortiment',
        '/api/extern/oeffentlich/oeffnungszeiten',
        '/api/extern/partner/login',
        '/api/extern/irgendwas',
      ]) {
        const res = await request(off).get(path)
        expect(res.status).toBe(404)
        expect(res.body).toMatchObject({ success: false, error: 'not_found' })
      }
      expect(
        (await request(off).post('/api/extern/auth/refresh').send({})).status
      ).toBe(404)
      expect(
        (await request(off).post('/api/extern/partner/login').send({ id: 1 }))
          .status
      ).toBe(404)
    } finally {
      if (saved !== undefined) process.env['EXTERN_API'] = saved
    }
  })

  it('wird von EXTERN_API=an eingeschaltet, andere Werte lassen es aus', async () => {
    const saved = process.env['EXTERN_API']
    try {
      process.env['EXTERN_API'] = 'an'
      expect(
        (
          await request(mini({ accessLog: false })).get(
            '/api/extern/oeffentlich/oeffnungszeiten'
          )
        ).status
      ).toBe(200)
      for (const value of ['aus', '1', 'true', '']) {
        process.env['EXTERN_API'] = value
        expect(
          (
            await request(mini({})).get(
              '/api/extern/oeffentlich/oeffnungszeiten'
            )
          ).status
        ).toBe(404)
      }
    } finally {
      if (saved === undefined) delete process.env['EXTERN_API']
      else process.env['EXTERN_API'] = saved
    }
  })

  it('ist in der echten App ohne Einstellung aus (404 statt 401 des Guards)', async () => {
    // `api` ist eingeschaltet; die Standard-App wird über den Schalter geprüft
    const saved = process.env['EXTERN_API']
    delete process.env['EXTERN_API']
    try {
      const app = mini({})
      expect(
        (await request(app).get('/api/extern/oeffentlich/sortiment')).status
      ).toBe(404)
    } finally {
      if (saved !== undefined) process.env['EXTERN_API'] = saved
    }
  })
})

describe('öffentliche Daten', () => {
  it('Antworten sind standardmäßig no-store, nur /oeffentlich/* ist cachebar', async () => {
    const sorti = await request(api.app).get(
      '/api/extern/oeffentlich/sortiment'
    )
    expect(sorti.headers['cache-control']).toBe('public, max-age=60')
    const priv = await request(api.app).get('/api/extern/partner/nope')
    expect(priv.headers['cache-control']).toBe('no-store')
    const nf = await request(
      createExternApp(api.app.locals['extern'] as ExternModule)
    ).get('/api/extern/gibtsnicht')
    expect(nf.headers['cache-control']).toBe('no-store')
  })

  it('liefert das Sortiment nur mit öffentlichen Feldern, ohne Anmeldung', async () => {
    const res = await request(api.app).get('/api/extern/oeffentlich/sortiment')
    expect(res.status).toBe(200)
    expect(res.body.count).toBeGreaterThan(0)
    const first = res.body.data[0]
    expect(Object.keys(first).sort()).toEqual(
      [
        'allergens',
        'category',
        'description',
        'id',
        'image',
        'name',
        'price',
        'seasonal',
        'short_description',
        'vegan',
      ].sort()
    )
    expect(typeof first.price).toBe('number')
    expect(res.headers['cache-control']).toContain('max-age=60')
  })

  it('liefert Standard-Öffnungszeiten und die eingestellten', async () => {
    const standard = await request(api.app).get(
      '/api/extern/oeffentlich/oeffnungszeiten'
    )
    expect(standard.body.data.quelle).toBe('standard')
    expect(standard.body.data.zeiten['1']).toBeNull()
    expect(standard.body.data.zeiten['2']).toEqual({
      opens: '05:30',
      closes: '13:30',
    })

    await AppSetting.upsert({
      key: 'whatsapp_oeffnungszeiten',
      value: JSON.stringify({ 2: { opens: '06:00', closes: '12:00' } }),
    })
    const custom = await request(api.app).get(
      '/api/extern/oeffentlich/oeffnungszeiten'
    )
    expect(custom.body.data.quelle).toBe('eingestellt')
    expect(custom.body.data.zeiten['2']).toEqual({
      opens: '06:00',
      closes: '12:00',
    })
    expect(custom.body.data.zeiten['3']).toBeNull()
    await AppSetting.destroy({ where: { key: 'whatsapp_oeffnungszeiten' } })
  })
})

describe('CORS', () => {
  it('erlaubt nur die eigenen Pages-Origins', async () => {
    const ok = await request(api.app)
      .get('/api/extern/oeffentlich/sortiment')
      .set('Origin', ORIGIN)
    expect(ok.headers['access-control-allow-origin']).toBe(ORIGIN)
    const other = await request(api.app)
      .get('/api/extern/oeffentlich/sortiment')
      .set('Origin', 'https://fremd.example.test')
    expect(other.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('beantwortet den Preflight für die eigene Origin mit Bearer-Header', async () => {
    const res = await request(api.app)
      .options('/api/extern/partner/ping')
      .set('Origin', ORIGIN)
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'authorization,content-type')
    expect(res.status).toBe(204)
    expect(res.headers['access-control-allow-origin']).toBe(ORIGIN)
    expect(res.headers['access-control-allow-headers']).toMatch(
      /authorization/i
    )
  })

  it('lässt die Verwaltung ohne CORS-Freigabe für diese Origin', async () => {
    const res = await request(api.app).get('/api/auth/me').set('Origin', ORIGIN)
    expect(res.headers['access-control-allow-origin']).toBeUndefined()
  })
})

describe('Trennung von der Verwaltung', () => {
  it('ein Verwaltungs-Token gilt im externen Router nicht', async () => {
    const admin = await sessionFor(api.app, 'test.inhaber.extern', 'inhaber')
    const res = await request(api.app)
      .get('/api/extern/partner/ping')
      .set(bearer(admin))
    expect(res.status).toBe(401)
  })

  it('ein externes Token gilt in der Verwaltung nirgends', async () => {
    const { token } = await partnerLogin(1)
    for (const path of [
      '/api/auth/me',
      '/api/partners',
      '/api/preorders',
      '/api/invoices',
      '/api/users',
      '/api/products',
    ]) {
      const res = await request(api.app).get(path).set(bearer(token))
      expect(res.status).toBe(401)
    }
  })

  it('Refresh-Tokens sind nicht austauschbar', async () => {
    await createUser({ username: 'test.verkauf.extern', role: 'verkauf' })
    const adminSession = await login(api.app, 'test.verkauf.extern')
    const external = await partnerLogin(1)
    const wrongWay = await request(api.app)
      .post('/api/extern/auth/refresh')
      .send({ refreshToken: adminSession.refreshToken })
    expect(wrongWay.status).toBe(401)
    const otherWay = await request(api.app)
      .post('/api/auth/refresh')
      .send({ refreshToken: external.refreshToken })
    expect(otherWay.status).toBe(401)
    // beide Seiten funktionieren weiter
    expect(
      (
        await request(api.app)
          .post('/api/extern/auth/refresh')
          .send({ refreshToken: external.refreshToken })
      ).status
    ).toBe(200)
  })

  it('die Konten und Sitzungen liegen in eigenen Tabellen', async () => {
    const { token } = await partnerLogin(2)
    const principal = await extern.verifyAccessToken(token)
    expect(principal).toMatchObject({ kind: 'partner', accountId: 2 })
    expect(await ExternSession.count()).toBeGreaterThan(0)
  })

  it('ein selbst gebautes Token mit dem Verwaltungs-Geheimnis wird nicht angenommen', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const jwt = require('jsonwebtoken')
    const forged = jwt.sign(
      {
        sub: 'partner:1',
        kind: 'partner',
        sid: 1,
        typ: 'extern-access',
        aud: 'bakery-extern',
      },
      process.env['JWT_SECRET'] ??
        'dev-jwt-secret-do-not-use-in-production-minimum-32-chars',
      { expiresIn: 60 }
    )
    const res = await request(api.app)
      .get('/api/extern/partner/ping')
      .set(bearer(forged))
    expect(res.status).toBe(401)
  })
})

describe('Anmeldung und Token', () => {
  it('führt Token, Refresh-Rotation und Abmelden', async () => {
    const first = await partnerLogin(1)
    const ping = await request(api.app)
      .get('/api/extern/partner/ping')
      .set(bearer(first.token))
    expect(ping.status).toBe(200)
    expect(ping.body.data.accountId).toBe(1)
    expect(first.expiresIn).toBeLessThanOrEqual(15 * 60)

    const rotated = await request(api.app)
      .post('/api/extern/auth/refresh')
      .send({ refreshToken: first.refreshToken })
    expect(rotated.status).toBe(200)
    const second = rotated.body.data
    expect(second.refreshToken).not.toBe(first.refreshToken)

    // sofort noch einmal das alte: ein zweites Fenster (10 s) -> 409
    const parallel = await request(api.app)
      .post('/api/extern/auth/refresh')
      .send({ refreshToken: first.refreshToken })
    expect(parallel.status).toBe(409)
    expect(parallel.body.error).toBe('refresh_superseded')

    const out = await request(api.app)
      .post('/api/extern/auth/logout')
      .send({ refreshToken: second.refreshToken })
    expect(out.status).toBe(200)
    expect(
      (
        await request(api.app)
          .get('/api/extern/partner/ping')
          .set(bearer(second.token))
      ).status
    ).toBe(401)
  })

  it('beendet die Sitzung, wenn ein altes Refresh-Token nach der Schonfrist wiederkommt', async () => {
    let clock = Date.now()
    const timed = mini({
      enabled: true,
      accessLog: false,
      auth: { now: () => clock },
      kinds: { partner: partnerModule },
    })
    const login1 = await request(timed)
      .post('/api/extern/partner/login')
      .send({ id: 1 })
    const a = login1.body.data
    const b = (
      await request(timed)
        .post('/api/extern/auth/refresh')
        .send({ refreshToken: a.refreshToken })
    ).body.data
    clock += 60_000
    const reuse = await request(timed)
      .post('/api/extern/auth/refresh')
      .send({ refreshToken: a.refreshToken })
    expect(reuse.status).toBe(401)
    // die ganze Kette ist tot, auch der Nachfolger
    expect(
      (
        await request(timed)
          .post('/api/extern/auth/refresh')
          .send({ refreshToken: b.refreshToken })
      ).status
    ).toBe(401)
    const audit = await AuditLog.findAll({
      where: { action: 'extern_refresh_reuse' },
    })
    expect(audit.length).toBe(1)
  })

  it('Sperren wirkt sofort', async () => {
    accounts.set(3, { active: true })
    const { token, refreshToken } = await partnerLogin(3)
    expect(
      (
        await request(api.app)
          .get('/api/extern/partner/ping')
          .set(bearer(token))
      ).status
    ).toBe(200)
    accounts.get(3)!.active = false
    expect(
      (
        await request(api.app)
          .get('/api/extern/partner/ping')
          .set(bearer(token))
      ).status
    ).toBe(401)
    expect(
      (
        await request(api.app)
          .post('/api/extern/auth/refresh')
          .send({ refreshToken })
      ).status
    ).toBe(401)
  })

  it('verlangt ein Token und nimmt kein Token einer anderen Art', async () => {
    expect(
      (await request(api.app).get('/api/extern/partner/ping')).status
    ).toBe(401)
    expect(
      (
        await request(api.app)
          .get('/api/extern/partner/ping')
          .set({ Authorization: 'Bearer x.y.z' })
      ).status
    ).toBe(401)
    const { token } = await partnerLogin(1)
    // TASK-105: die Art `kunde` gibt es jetzt - ein Partner-Token öffnet sie nicht
    const kunde = await request(api.app)
      .get('/api/extern/kunde/karte')
      .set(bearer(token))
    expect(kunde.status).toBe(401)
  })
})

describe('Schutz', () => {
  it('antwortet Fehler ohne interne Details', async () => {
    const { token } = await partnerLogin(1)
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const res = await request(api.app)
        .get('/api/extern/partner/boom')
        .set(bearer(token))
      expect(res.status).toBe(500)
      expect(JSON.stringify(res.body)).not.toMatch(/SELECT|Testmarkt/)
      const logged = spy.mock.calls.flat().join(' ')
      expect(logged).not.toMatch(/SELECT|Testmarkt/)
    } finally {
      spy.mockRestore()
    }
  })

  it('begrenzt den Körper auf 32 kB und lehnt kaputtes JSON ab', async () => {
    const { token } = await partnerLogin(1)
    const big = await request(api.app)
      .post('/api/extern/partner/echo')
      .set(bearer(token))
      .send({ text: 'x'.repeat(40_000) })
    expect(big.status).toBe(413)
    expect(big.body.error).toBe('payload_too_large')
    const broken = await request(api.app)
      .post('/api/extern/partner/echo')
      .set(bearer(token))
      .set('Content-Type', 'application/json')
      .send('{"a":')
    expect(broken.status).toBe(400)
    expect(JSON.stringify(broken.body)).not.toMatch(/Unexpected|JSON\.parse/)
  })

  it('schreibt keine Query und keinen Körper ins Zugriffsprotokoll', async () => {
    const logging = mini({ enabled: true, accessLog: true })
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
    try {
      await request(logging).get(
        '/api/extern/oeffentlich/sortiment?name=Geheim&telefon=0123'
      )
      await new Promise((resolve) => setTimeout(resolve, 20))
      const logged = log.mock.calls.flat().join('\n')
      expect(logged).toContain('[extern] GET /api/extern/oeffentlich/sortiment')
      expect(logged).not.toMatch(/Geheim|0123|\?/)
    } finally {
      log.mockRestore()
    }
  })

  it('begrenzt Anfragen je IP (429)', async () => {
    const limited = mini({
      enabled: true,
      accessLog: false,
      kinds: { partner: partnerModule },
      rateLimit: { ipMax: 5, accountMax: 3, windowMs: 60_000 },
    })
    const statuses: number[] = []
    for (let i = 0; i < 7; i += 1) {
      statuses.push(
        (await request(limited).get('/api/extern/oeffentlich/oeffnungszeiten'))
          .status
      )
    }
    expect(statuses.slice(0, 5)).toEqual([200, 200, 200, 200, 200])
    expect(statuses.slice(5)).toEqual([429, 429])
    const body = (
      await request(limited).get('/api/extern/oeffentlich/oeffnungszeiten')
    ).body
    expect(body).toMatchObject({ success: false, error: 'too_many_requests' })
  })

  it('begrenzt je Konto, auch wenn die IP wechselt', async () => {
    const limited = mini({
      enabled: true,
      accessLog: false,
      kinds: { partner: partnerModule },
      rateLimit: { ipMax: 1000, accountMax: 3 },
    })
    const { token } = (
      await request(limited).post('/api/extern/partner/login').send({ id: 1 })
    ).body.data
    const codes: number[] = []
    for (let i = 0; i < 5; i += 1) {
      codes.push(
        (
          await request(limited)
            .get('/api/extern/partner/ping')
            .set(bearer(token))
            .set('X-Forwarded-For', `10.0.0.${i}`)
        ).status
      )
    }
    expect(codes).toEqual([200, 200, 200, 429, 429])
  })
})

/** Ein Partner-Login mit der gemeinsamen Anmelde-Bremse (TASK-104, Baustein). */
function gatedModule(limits: Parameters<ExternModule['loginGate']>[2]) {
  return (
    auth: ExternAuthService,
    helpers: { loginGate: ExternModule['loginGate'] }
  ) => {
    const base = partnerModule(auth)
    const open = Router()
    open.post(
      '/login',
      ...helpers.loginGate(
        'partner',
        (req) => String(req.body?.name ?? ''),
        limits
      ),
      async (req, res) => {
        const ok = req.body?.password === 'richtig'
        if (!ok) {
          res.status(401).json({ success: false, error: 'invalid_credentials' })
          return
        }
        res.json({ success: true })
      }
    )
    return { ...base, public: open }
  }
}

describe('Anmelde-Bremse und Protokoll (extern_login_failed)', () => {
  it('sperrt nach Fehlversuchen je IP + Name, protokolliert ohne den Namen', async () => {
    const app = mini({
      enabled: true,
      accessLog: false,
      kinds: {
        partner: gatedModule({
          perIpAccountMax: 3,
          accountDelayStepMs: 1,
          perIpMax: 50,
        }),
      },
    })
    const before = await AuditLog.count({
      where: { action: 'extern_login_failed' },
    })
    const post = (name: string, password: string, ip = '10.1.0.1') =>
      request(app)
        .post('/api/extern/partner/login')
        .set('X-Forwarded-For', ip)
        .send({ name, password })
    for (let i = 0; i < 3; i += 1) {
      expect((await post('Testmarkt.Nord', 'falsch')).status).toBe(401)
    }
    const locked = await post('Testmarkt.Nord', 'richtig')
    expect(locked.status).toBe(429)
    // andere Schreibweise desselben Namens: dieselbe Sperre
    expect((await post('  testmarkt.NORD ', 'richtig')).status).toBe(429)
    // anderer Name von derselben IP, und derselbe Name von einer anderen IP: frei
    expect((await post('sv.beispielstadt', 'richtig')).status).toBe(200)
    expect((await post('Testmarkt.Nord', 'richtig', '10.1.0.2')).status).toBe(
      200
    )

    await new Promise((r) => setTimeout(r, 100))
    const rows = await AuditLog.findAll({
      where: { action: 'extern_login_failed' },
      order: [['id', 'ASC']],
    })
    // aggregiert: der erste Fehlversuch schreibt sofort eine Zeile, die
    // weiteren zählen im selben Fenster nur mit (kein Protokoll-Fluten)
    expect(rows.length - before).toBe(1)
    expect(rows[rows.length - 1].data).toMatchObject({
      kind: 'partner',
      count: 1,
    })
    const last = rows[rows.length - 1]
    expect(last.entity).toBe('extern_partner')
    expect(last.userId).toBeNull()
    expect(JSON.stringify(last.data)).not.toMatch(/Testmarkt|falsch/i)
  })

  it('bremst einen Namen über alle IPs nur, sperrt ihn nie; eine IP über alle Namen wird gesperrt', async () => {
    const app = mini({
      enabled: true,
      accessLog: false,
      kinds: {
        // kleine Schritte: 12 Fehlversuche dauern so ~0,3 s statt ~1,3 s -
        // unter Last (voller Lauf) blieb sonst wenig Luft (Review #274)
        partner: gatedModule({
          perIpAccountMax: 50,
          accountDelayStepMs: 10,
          accountDelayMaxMs: 30,
          perIpMax: 6,
        }),
      },
    })
    const post = (name: string, ip: string, password = 'falsch') =>
      request(app)
        .post('/api/extern/partner/login')
        .set('X-Forwarded-For', ip)
        .send({ name, password })
    // Angriff auf das Konto aus vielen IPs
    for (let i = 0; i < 12; i += 1) {
      expect((await post('einkauf.beispiel', `10.2.0.${i}`)).status).toBe(401)
    }
    // echter Nutzer aus anderer IP kommt mit richtigem Passwort durch (die
    // Obergrenze der Verzögerung prüft der nächste Fall; hier nur grob, mit
    // viel Luft für einen ausgelasteten Testlauf)
    const t0 = Date.now()
    const ok = await post('einkauf.beispiel', '10.2.0.99', 'richtig')
    expect(ok.status).toBe(200)
    expect(Date.now() - t0).toBeLessThan(5000)
    // Passwort-Sprühen: viele Namen von einer IP
    const codes: number[] = []
    for (let i = 0; i < 8; i += 1)
      codes.push((await post(`konto${i}`, '10.2.1.1')).status)
    expect(codes.slice(0, 6)).toEqual([401, 401, 401, 401, 401, 401])
    expect(codes.slice(6)).toEqual([429, 429])
  }, 30_000)

  it('verzögert wiederholte Fehlversuche eines Namens, höchstens bis zur Obergrenze', async () => {
    const app = mini({
      enabled: true,
      accessLog: false,
      kinds: {
        partner: gatedModule({
          perIpAccountMax: 50,
          perIpMax: 50,
          accountDelayStepMs: 60,
          accountDelayMaxMs: 100,
        }),
      },
    })
    const post = (ip: string) =>
      request(app)
        .post('/api/extern/partner/login')
        .set('X-Forwarded-For', ip)
        .send({ name: 'sv.beispielstadt', password: 'falsch' })
    for (let i = 0; i < 4; i += 1) await post(`10.3.0.${i}`)
    const t0 = Date.now()
    await post('10.3.0.50')
    const took = Date.now() - t0
    expect(took).toBeGreaterThanOrEqual(90)
    expect(took).toBeLessThan(1500)
  })
})

describe('Eigener Listener nur für /api/extern (createExternApp)', () => {
  const BYPASS = [
    '/api/users/..%2fextern%2fx',
    '/health/../api/extern/x',
    '/api/auth/login;/../../extern/x',
    '//api/extern/x',
    '/api/extern%2fx',
    '/api/extern/../users',
    '/api/extern/%2e%2e/users',
  ]
  const ADMIN = [
    '/api/users',
    '/api/auth/me',
    '/api/partners',
    '/api/invoices',
    '/api/preorders',
    '/api/products',
    '/api/eingang/whatsapp',
    '/health',
    '/',
  ]

  it('kennt keine einzige Verwaltungs-Route - auch nicht mit Admin-Token', async () => {
    const app = createExternApp(api.app.locals['extern'] as ExternModule)
    const admin = await sessionFor(api.app, 'test.inhaber.listener', 'inhaber')
    for (const method of ['get', 'post', 'put', 'delete'] as const) {
      for (const path of [...ADMIN, ...BYPASS]) {
        const res = await request(app)[method](path).set(bearer(admin))
        expect(res.status).toBe(404)
        // keine Verwaltungsdaten, kein Spiegel des Pfads
        expect(JSON.stringify(res.body)).not.toMatch(
          /inhaber|username|partners/i
        )
        expect(JSON.stringify(res.body)).not.toContain('extern/x')
      }
    }
    // dagegen: der eigene Pfad läuft
    expect(
      (await request(app).get('/api/extern/oeffentlich/oeffnungszeiten')).status
    ).toBe(200)
  })

  it('antwortet auch bei Groß-/Kleinschreibung nur im extern-Router', async () => {
    const app = createExternApp(api.app.locals['extern'] as ExternModule)
    const admin = await sessionFor(api.app, 'test.inhaber.listener2', 'inhaber')
    const res = await request(app).get('/API/EXTERN/auth/me').set(bearer(admin))
    expect(res.status).toBe(404)
    expect(res.body.error).toBe('not_found')
  })

  it('der Haupt-Listener behandelt /API/EXTERN wie /api/extern (eigenes CORS)', async () => {
    const lower = await request(api.app)
      .get('/api/extern/oeffentlich/oeffnungszeiten')
      .set('Origin', ORIGIN)
    const upper = await request(api.app)
      .get('/API/EXTERN/oeffentlich/oeffnungszeiten')
      .set('Origin', ORIGIN)
    expect(upper.status).toBe(lower.status)
    expect(upper.headers['access-control-allow-origin']).toBe(ORIGIN)
    expect(lower.headers['access-control-allow-origin']).toBe(ORIGIN)
  })
})

describe('Fehlermeldungen und Erneuerung', () => {
  it('spiegelt bei 404 keinen Pfad zurück', async () => {
    const res = await request(api.app).get(
      '/api/extern/<script>alert(1)</script>'
    )
    expect(res.status).toBe(404)
    expect(res.body.message).toBe('Unbekannter Endpunkt.')
    expect(JSON.stringify(res.body)).not.toContain('script')
  })

  it('zwei gleichzeitige Erneuerungen: genau eine gewinnt, keine zweite Kette', async () => {
    const first = await partnerLogin(2)
    const [a, b] = await Promise.all([
      request(api.app)
        .post('/api/extern/auth/refresh')
        .send({ refreshToken: first.refreshToken }),
      request(api.app)
        .post('/api/extern/auth/refresh')
        .send({ refreshToken: first.refreshToken }),
    ])
    expect([a.status, b.status].sort()).toEqual([200, 409])
    const winner = a.status === 200 ? a : b
    // die Gewinner-Kette lebt weiter, die Sitzung wurde nicht als Missbrauch beendet
    const next = await request(api.app)
      .post('/api/extern/auth/refresh')
      .send({ refreshToken: winner.body.data.refreshToken })
    expect(next.status).toBe(200)
  })

  it('räumt abgelaufene Sitzungen weg (purgeExpired)', async () => {
    const { refreshToken } = await partnerLogin(1)
    const session = await ExternSession.findOne({ order: [['id', 'DESC']] })
    expect(session).not.toBeNull()
    session!.expiresAt = new Date(Date.now() - 40 * 24 * 3600 * 1000)
    await session!.save()
    const removed = await extern.purgeExpired()
    expect(removed).toBeGreaterThanOrEqual(1)
    expect(await ExternSession.findByPk(session!.id)).toBeNull()
    expect(refreshToken).toBeTruthy()
  })
})

describe('Medien-Links (/api/extern/medien/<token>)', () => {
  const medien = Router()
  medien.get('/:token', (req, res) => {
    res.json({ success: true, token: req.params['token'] })
  })
  const app = () =>
    mini({
      enabled: true,
      medien,
      medienLimit: 3,
      kinds: { partner: partnerModule },
    })
  const TOKEN = 'eyJtIjo3LCJlIjoxfQ_-9.AbC-d_E123'

  it('läuft ohne Anmeldung, nur GET/HEAD, auch über den extern-Listener', async () => {
    const a = app()
    expect(
      (await request(a).get(`/api/extern/medien/${TOKEN}`)).body.token
    ).toBe(TOKEN)
    expect((await request(a).head(`/api/extern/medien/${TOKEN}`)).status).toBe(
      200
    )
    for (const method of ['post', 'put', 'delete'] as const) {
      expect(
        (await request(a)[method](`/api/extern/medien/${TOKEN}`)).status
      ).toBe(405)
    }
    // derselbe Router am eigenen Listener (127.0.0.1:EXTERN_PORT)
    const listener = createExternApp(
      createExternModule({ enabled: true, medien, accessLog: false })
    )
    expect(
      (await request(listener).get(`/api/extern/medien/${TOKEN}`)).status
    ).toBe(200)
  })

  it('hat ein eigenes enges Limit je IP', async () => {
    const a = app()
    const codes: number[] = []
    for (let i = 0; i < 5; i += 1) {
      codes.push((await request(a).get(`/api/extern/medien/${TOKEN}`)).status)
    }
    expect(codes).toEqual([200, 200, 200, 429, 429])
  })

  it('schreibt das Token nie ins Zugriffsprotokoll', async () => {
    const lines: string[] = []
    const spy = jest.spyOn(console, 'log').mockImplementation((...a) => {
      lines.push(a.join(' '))
    })
    try {
      await request(app()).get(`/api/extern/medien/${TOKEN}`)
      await new Promise((r) => setTimeout(r, 50))
    } finally {
      spy.mockRestore()
    }
    expect(lines.some((l) => l.includes('/api/extern/medien/:token'))).toBe(
      true
    )
    expect(lines.join('\n')).not.toContain(TOKEN)
  })

  it('ohne die Option gibt es den Pfad nicht', async () => {
    const res = await request(mini({ enabled: true })).get(
      `/api/extern/medien/${TOKEN}`
    )
    expect(res.status).toBe(404)
  })
})
