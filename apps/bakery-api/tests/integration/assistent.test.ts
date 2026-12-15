/**
 * TASK-096 Assistent in der Verwaltung auf der echten API, gegen den
 * Mock-LLM-Server (`tools/e2e/mock-llm.js`) - nie ein echtes Modell.
 * Rollen (nur inhaber, persönliche Sitzung), Status, Chat als SSE (Werkzeug
 * → Antwort → Quellen → Vorschläge), Fehlerfälle, ein Lauf zugleich, keine
 * Inhalte im Log, deterministische Endpunkte. Synthetische Daten.
 */
import * as fs from 'fs'
import http from 'http'
import * as os from 'os'
import * as path from 'path'
import request from 'supertest'

import { ZAHLEN_HINWEIS } from '../../src/services/assistent.service'
import { LlmClient } from '../../src/services/llm'
import type { LlmConfig } from '../../src/services/llm'
import { bearer, createUser, login, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'
import { removeTempDirs, tempDir } from '../helpers/hqProducts'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { startMockLlm } = require('../../../../tools/e2e/mock-llm') as {
  startMockLlm: (o?: { port?: number; key?: string | null }) => Promise<{
    url: string
    port: number
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    requests: Array<{ authorization: string | null; body: Record<string, any> }>
    aborted: string[]
    close: () => Promise<void>
  }>
}
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { writeSyntheticHq } = require('../fixtures/hq-data.synthetic')

jest.setTimeout(30000)

const KEY = 'test-llm-key-nur-fuer-tests'
const TODAY = '2026-03-12' // Donnerstag; 11.03. hat Kassendaten, Montag 09.03. nicht

let api: TestApp
let server: http.Server
let mock: Awaited<ReturnType<typeof startMockLlm>>
let llmConfig: LlmConfig | null
let keyFile: string
let root: string
let owner: Record<string, string>
let ownerStation: Record<string, string>
const others: Record<string, Record<string, string>> = {}
const logs: string[] = []
let breakToday = false

const config = (): LlmConfig => ({
  baseUrl: mock.url,
  model: 'mock-modell',
  apiKeyFile: keyFile,
  timeoutMs: 8000,
  reasoningEffort: 'none',
})

beforeAll(async () => {
  mock = await startMockLlm({ key: KEY })
  keyFile = path.join(tempDir('llm-key-'), 'api-key')
  fs.writeFileSync(keyFile, `${KEY}\n`, { mode: 0o600 })
  llmConfig = config()
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bakery-assistent-hq-'))
  const hq = writeSyntheticHq(root)
  api = await createTestApp({
    app: {
      hq: { reportsDir: hq.reportsDir, financeDir: hq.financeDir },
      assistent: {
        llm: new LlmClient({ config: () => llmConfig }),
        today: () => {
          if (breakToday) throw new Error('kaputte Uhr')
          return TODAY
        },
        log: (line) => logs.push(line),
      },
    },
  })
  server = http.createServer(api.app)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const ownerUser = await createUser({
    username: 'test.inhaber',
    role: 'inhaber',
    pin: '4242',
  })
  owner = bearer((await login(api.app, 'test.inhaber')).token)
  for (const role of ['verkauf', 'backstube', 'fahrer'] as const) {
    others[role] = bearer(await sessionFor(api.app, `test.${role}`, role))
  }
  const station = await request(api.app)
    .post('/api/auth/stations')
    .set(owner)
    .send({ name: 'Laden-Tablet' })
  const pin = await request(api.app)
    .post('/api/auth/pin')
    .set('X-Station-Token', station.body.data.token)
    .send({ userId: ownerUser.id, pin: '4242' })
  ownerStation = bearer(pin.body.data.token)
})

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve))
  await mock.close()
  await api.close()
  removeTempDirs()
  fs.rmSync(root, { recursive: true, force: true })
})

beforeEach(() => {
  breakToday = false
  llmConfig = config()
  mock.requests.length = 0
  logs.length = 0
})

interface SseEvent {
  event: string
  data: Record<string, unknown>
}

function parseSse(text: string): SseEvent[] {
  return text
    .split('\n\n')
    .map((block) => block.trim())
    .filter((block) => block && !block.startsWith(':'))
    .map((block) => {
      const event = /^event: (.+)$/m.exec(block)?.[1] ?? ''
      const data = /^data: (.+)$/m.exec(block)?.[1] ?? '{}'
      return { event, data: JSON.parse(data) }
    })
}

async function ask(
  question: string,
  headers: Record<string, string> = owner
): Promise<{ status: number; events: SseEvent[]; body: string }> {
  const res = await request(server)
    .post('/api/assistent/chat')
    .set(headers)
    .send({ messages: [{ role: 'user', content: question }] })
    .buffer(true)
    .parse((r, cb) => {
      let data = ''
      r.setEncoding('utf8')
      r.on('data', (c) => (data += c))
      r.on('end', () => cb(null, data))
    })
  const body = typeof res.body === 'string' ? res.body : ''
  return {
    status: res.status,
    body,
    events: res.status === 200 ? parseSse(body) : [],
  }
}

const of = (events: SseEvent[], name: string) =>
  events.filter((e) => e.event === name)
const answerText = (events: SseEvent[]) =>
  of(events, 'text')
    .map((e) => e.data['delta'])
    .join('')

describe('Rollen', () => {
  const paths: Array<['get' | 'post', string]> = [
    ['get', '/api/assistent/status'],
    ['post', '/api/assistent/chat'],
    ['post', '/api/assistent/sprung'],
    ['get', '/api/assistent/zeitraum?zeitraum=gestern'],
    ['get', '/api/assistent/tagesuebersicht'],
    ['get', '/api/assistent/vergleich'],
  ]

  it.each(paths)('%s %s: ohne Anmeldung 401', async (method, url) => {
    expect((await request(server)[method](url)).status).toBe(401)
  })

  it.each(paths)('%s %s: nur inhaber (403 sonst)', async (method, url) => {
    for (const role of ['verkauf', 'backstube', 'fahrer']) {
      const res = await request(server)[method](url).set(others[role])
      expect(res.status).toBe(403)
    }
    // Inhaber am Stations-Tablet (PIN): keine persönliche Sitzung
    const res = await request(server)[method](url).set(ownerStation)
    expect(res.status).toBe(403)
    expect(mock.requests).toHaveLength(0)
  })
})

describe('Status', () => {
  it('meldet aktiv/erreichbar ohne Geheimnisse', async () => {
    const res = await request(server).get('/api/assistent/status').set(owner)
    expect(res.status).toBe(200)
    expect(res.body.data).toMatchObject({ aktiv: true, erreichbar: true })
    expect(res.body.data.zaehler).toMatchObject({ fragen: 0 })
    const text = JSON.stringify(res.body)
    expect(text).not.toContain(KEY)
    expect(text).not.toContain(mock.url)
    expect(text).not.toContain(keyFile)
  })

  it('ohne Konfiguration: aktiv false, Chat 404', async () => {
    llmConfig = null
    const status = await request(server).get('/api/assistent/status').set(owner)
    expect(status.body.data).toMatchObject({ aktiv: false, erreichbar: null })
    const chat = await ask('Wie war der Umsatz gestern?')
    expect(chat.status).toBe(404)
    expect(JSON.parse(chat.body || '{}')).toBeDefined()
  })
})

describe('Chat', () => {
  it('Werkzeug → Antwort → Quellen → Vorschläge, in dieser Reihenfolge', async () => {
    const { status, events } = await ask('Wie war der Umsatz gestern?')
    expect(status).toBe(200)
    const names = events.map((e) => e.event)
    expect(names[0]).toBe('status')
    expect(names.indexOf('text')).toBeGreaterThan(names.indexOf('status'))
    expect(names[names.length - 1]).toBe('ende')
    expect(of(events, 'status')[0].data['text']).toMatch(/Kassenabschl/)
    expect(answerText(events)).toContain('kasse')
    // der Mock bekommt das Ergebnis des Werkzeugs (Datum von der API aufgelöst)
    const toolMessage = mock.requests
      .flatMap((r) => r.body['messages'])
      .find((m: { role: string }) => m.role === 'tool')
    expect(toolMessage.content).toContain('2026-03-11')
    expect(toolMessage.content).toContain('umsatzText')
    expect(of(events, 'quellen')[0].data['items']).toEqual([
      expect.stringContaining('Kasse'),
    ])
    const items = of(events, 'vorschlaege')[0].data['items'] as Array<{
      url: string
      label: string
    }>
    expect(items[0].url).toBe(
      '/admin/reports/2026-03-11?assist=kasse-kennzahlen'
    )
    expect(items.length).toBeLessThanOrEqual(3)
  })

  it('schickt dem Modell weder Schlüssel in der Antwort noch Lohn oder Bank (Werkzeugliste)', async () => {
    await ask('Wie war der Umsatz gestern?')
    const tools = mock.requests[0].body['tools'] as Array<{
      function: { name: string }
    }>
    const names = tools.map((t) => t.function.name)
    expect(names).toEqual(
      expect.arrayContaining(['kasse', 'vergleich', 'tagesuebersicht'])
    )
    for (const name of names)
      expect(name).not.toMatch(/lohn|bank|finanz|steuer|user|passwort/i)
    expect(mock.requests[0].authorization).toBe(`Bearer ${KEY}`)
  })

  it('Vergleich: Differenz und Prozent kommen aus dem Code', async () => {
    const res = await request(server)
      .get(
        '/api/assistent/vergleich?metrik=umsatz&a_datum=2026-03-11&b_datum=2026-03-05'
      )
      .set(owner)
    expect(res.status).toBe(200)
    const d = res.body.data
    expect(d.a.von).toBe('2026-03-11')
    expect(d.b.von).toBe('2026-03-05')
    expect(d.a.status).toBe('ok')
    // 05.03. fehlt in den Kassendaten (Lücke) → kein Vergleich, kein erfundenes Plus
    expect(d.b.status).toBe('no-data')
    expect(d.differenz).toBeNull()
    expect(d.hinweis).toMatch(/kein Kassenbericht/)
  })

  it('Vergleich zweier vorhandener Tage rechnet in Cent', async () => {
    const res = await request(server)
      .get(
        '/api/assistent/vergleich?metrik=bons&a_datum=2026-03-11&b_datum=2026-03-10'
      )
      .set(owner)
    expect(res.status).toBe(200)
    const d = res.body.data
    expect(d.a.wert).not.toBeNull()
    expect(d.b.wert).not.toBeNull()
    expect(d.differenz).toBe(d.a.wert - d.b.wert)
  })

  it('unbekanntes Werkzeug, kaputte Argumente: Fehler an das Modell, Lauf geht weiter', async () => {
    const unknown = await ask('[mock:fremdes-tool] bitte')
    expect(unknown.status).toBe(200)
    const tool = mock.requests
      .flatMap((r) => r.body['messages'])
      .find((m: { role: string }) => m.role === 'tool')
    expect(tool.content).toMatch(/gibt es nicht/)
    expect(of(unknown.events, 'ende')).toHaveLength(1)

    mock.requests.length = 0
    const broken = await ask('[mock:kaputte-args] Umsatz')
    expect(broken.status).toBe(200)
    const tool2 = mock.requests
      .flatMap((r) => r.body['messages'])
      .find((m: { role: string }) => m.role === 'tool')
    expect(tool2.content).toMatch(/kein gültiges JSON/)
  })

  it('Schleife: nach fünf Runden Schluss mit freundlichem Hinweis', async () => {
    const { events } = await ask('[mock:schleife] Umsatz')
    expect(mock.requests.length).toBeLessThanOrEqual(5)
    const fehler = of(events, 'fehler')
    expect(fehler).toHaveLength(1)
    expect(fehler[0].data['code']).toBe('limit')
    expect(of(events, 'ende')).toHaveLength(1)
  })

  it('Modell nicht erreichbar: fehler-Ereignis auf Deutsch, kein Absturz', async () => {
    llmConfig = { ...config(), baseUrl: 'http://127.0.0.1:1/v1' }
    const { status, events } = await ask('Umsatz gestern')
    expect(status).toBe(200)
    const fehler = of(events, 'fehler')
    expect(fehler[0].data['code']).toBe('llm_unavailable')
    expect(String(fehler[0].data['message'])).toMatch(/Assistent/)
  })

  it('ohne Werkzeug: nur Text, keine Quellen, keine Vorschläge', async () => {
    const { events } = await ask('[mock:kein-tool] Hallo')
    expect(answerText(events)).toContain('kein Werkzeug')
    expect(of(events, 'quellen')).toHaveLength(0)
    expect(of(events, 'vorschlaege')).toHaveLength(0)
  })

  it('ungültiger Verlauf: 400 deutsch', async () => {
    const res = await request(server)
      .post('/api/assistent/chat')
      .set(owner)
      .send({ messages: [] })
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('invalid_body')
    expect(res.body.message).toMatch(/Frage/)
  })

  it('nur ein Lauf zugleich: die zweite Frage bekommt 409 „beschäftigt“', async () => {
    const first = ask('[mock:langsam] Umsatz gestern')
    // warten, bis der Lauf wirklich läuft
    for (let i = 0; i < 100 && mock.requests.length === 0; i += 1)
      await new Promise((r) => setTimeout(r, 20))
    const second = await ask('Umsatz gestern')
    expect(second.status).toBe(409)
    expect(JSON.parse(second.body).error).toBe('assistent_busy')
    const status = await request(server).get('/api/assistent/status').set(owner)
    expect(status.body.data.beschaeftigt).toBe(true)
    expect((await first).status).toBe(200)
    // danach wieder frei
    expect((await ask('Umsatz gestern')).status).toBe(200)
  })

  it('Log: eine Zeile je Lauf, ohne Frage, Antwort oder Schlüssel', async () => {
    await ask('Geheimfrage Zebra Umsatz gestern')
    expect(logs).toHaveLength(1)
    expect(logs[0]).not.toMatch(/Zebra|Geheimfrage|umsatzText/)
    expect(logs[0]).not.toContain(KEY)
    expect(logs[0]).toMatch(/kasse/)
  })

  it('Zähler und Sprung', async () => {
    const before = (
      await request(server).get('/api/assistent/status').set(owner)
    ).body.data.zaehler
    await ask('Umsatz gestern')
    const jump = await request(server).post('/api/assistent/sprung').set(owner)
    expect(jump.status).toBe(204)
    const after = (
      await request(server).get('/api/assistent/status').set(owner)
    ).body.data.zaehler
    expect(after.fragen).toBe(before.fragen + 1)
    expect(after.ok).toBe(before.ok + 1)
    expect(after.gesprungen).toBe(before.gesprungen + 1)
  })
})

describe('Text nur aus der letzten Runde, Zahlen-Wächter, Abbruch', () => {
  it('Text vor einem Werkzeugaufruf (geratene Zahl) erreicht den Nutzer nie', async () => {
    const { events } = await ask('[mock:vorab-text] Umsatz gestern')
    const text = answerText(events)
    expect(text).not.toContain('9999')
    expect(text).not.toContain('bestimmt')
    expect(text).toContain('Das Mock-Modell hat kasse gefragt')
    // das Modell hat den Vorab-Text in dieser Runde tatsächlich gesendet
    expect(mock.requests).toHaveLength(2)
  })

  it('belegte Zahlen: kein Hinweis', async () => {
    const { events } = await ask('Wie war der Umsatz gestern?')
    expect(of(events, 'hinweis')).toHaveLength(0)
  })

  it('nicht belegte Zahl: sichtbarer Hinweis, Antwort bleibt, Zähler und Log ohne Inhalt', async () => {
    const before = (
      await request(server).get('/api/assistent/status').set(owner)
    ).body.data.zaehler
    const { events } = await ask('[mock:zahl] Umsatz gestern')
    expect(answerText(events)).toContain('4711')
    const hint = of(events, 'hinweis')
    expect(hint).toHaveLength(1)
    expect(hint[0].data['text']).toBe(ZAHLEN_HINWEIS)
    expect(of(events, 'ende')).toHaveLength(1)
    expect(logs[0]).toMatch(/unbelegt=1/)
    expect(logs[0]).not.toContain('4711')
    const after = (
      await request(server).get('/api/assistent/status').set(owner)
    ).body.data.zaehler
    expect(after.zahlenhinweise).toBe(before.zahlenhinweise + 1)
  })

  it('abgerissener Strom (ohne Abschluss): bad_response statt einer „normalen“ Antwort', async () => {
    const { events } = await ask('[mock:abgerissen] [mock:kein-tool] Hallo')
    const fehler = of(events, 'fehler')
    expect(fehler).toHaveLength(1)
    expect(fehler[0].data['code']).toBe('bad_response')
  })

  it('Verbindung weg mitten im Lauf: Abbruch, Platz frei, Modellaufruf abgebrochen, Log „abgebrochen“', async () => {
    const abortedBefore = mock.aborted.length
    await new Promise<void>((resolve, reject) => {
      const port = (server.address() as { port: number }).port
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          method: 'POST',
          path: '/api/assistent/chat',
          headers: { ...owner, 'Content-Type': 'application/json' },
        },
        (res) => {
          expect(res.statusCode).toBe(200)
          // der Lauf läuft (Modell antwortet erst nach 5 s): jetzt trennen
          setTimeout(() => {
            req.destroy()
            resolve()
          }, 300)
        }
      )
      req.on('error', () => undefined)
      req.write(
        JSON.stringify({
          messages: [
            { role: 'user', content: '[mock:sehr-langsam] Umsatz gestern' },
          ],
        })
      )
      req.end()
      setTimeout(() => reject(new Error('keine Antwort')), 5000)
    })
    let busy = true
    for (let i = 0; i < 100 && busy; i += 1) {
      await new Promise((r) => setTimeout(r, 50))
      busy = (await request(server).get('/api/assistent/status').set(owner))
        .body.data.beschaeftigt
    }
    expect(busy).toBe(false)
    for (let i = 0; i < 40 && logs.length === 0; i += 1)
      await new Promise((r) => setTimeout(r, 50))
    expect(logs[0]).toMatch(/ausgang=abgebrochen/)
    for (let i = 0; i < 40 && mock.aborted.length === abortedBefore; i += 1)
      await new Promise((r) => setTimeout(r, 50))
    expect(mock.aborted.length).toBe(abortedBefore + 1)
    // und der Assistent antwortet danach wieder
    expect((await ask('Umsatz gestern')).status).toBe(200)
  })

  it('Fehler außerhalb der Schleife: fehler (internal) und ende, kein Absturz', async () => {
    breakToday = true
    const res = await request(server)
      .post('/api/assistent/chat')
      .set(owner)
      .send({ messages: [{ role: 'user', content: 'Hallo' }] })
      .buffer(true)
      .parse((r, cb) => {
        let data = ''
        r.setEncoding('utf8')
        r.on('data', (c) => (data += c))
        r.on('end', () => cb(null, data))
      })
    breakToday = false
    expect(res.status).toBe(200)
    const events = parseSse(res.body as unknown as string)
    expect(of(events, 'fehler')[0].data['code']).toBe('internal')
    expect(events[events.length - 1].event).toBe('ende')
  })

  it('Verlauf: zu lange Antwort des Assistenten wird gekürzt, zu lange Frage abgelehnt', async () => {
    const long = 'x'.repeat(5000)
    const ok = await request(server)
      .post('/api/assistent/chat')
      .set(owner)
      .send({
        messages: [
          { role: 'user', content: 'Hallo' },
          { role: 'assistant', content: long },
          { role: 'user', content: '[mock:kein-tool] Und?' },
        ],
      })
    expect(ok.status).toBe(200)
    const sent = mock.requests[mock.requests.length - 1].body['messages']
    expect(
      sent.find((m: { role: string }) => m.role === 'assistant').content.length
    ).toBeLessThanOrEqual(4000)
    const tooLong = await request(server)
      .post('/api/assistent/chat')
      .set(owner)
      .send({ messages: [{ role: 'user', content: long }] })
    expect(tooLong.status).toBe(400)
  })
})

describe('Deterministische Endpunkte', () => {
  it('zeitraum: Alias, Datum und Tag+Monat', async () => {
    const g = await request(server)
      .get('/api/assistent/zeitraum?zeitraum=gestern')
      .set(owner)
    expect(g.body.data).toMatchObject({ von: '2026-03-11', bis: '2026-03-11' })
    const lw = await request(server)
      .get('/api/assistent/zeitraum?zeitraum=letzte_woche')
      .set(owner)
    expect(lw.body.data).toMatchObject({ von: '2026-03-02', bis: '2026-03-08' })
    const tm = await request(server)
      .get('/api/assistent/zeitraum?tag_monat=24.12.')
      .set(owner)
    // das nächstliegende 24.12. (Heute ist der 12.03.2026)
    expect(tm.body.data.von).toBe('2025-12-24')
  })

  it('zeitraum: Unsinn und weit entfernte Daten werden abgelehnt', async () => {
    const bad = await request(server)
      .get('/api/assistent/zeitraum?zeitraum=irgendwann')
      .set(owner)
    expect(bad.status).toBe(400)
    expect(bad.body.message).toBeTruthy()
    const far = await request(server)
      .get('/api/assistent/zeitraum?datum=2024-01-05')
      .set(owner)
    expect(far.status).toBe(400)
  })

  it('tagesuebersicht: jeder Block mit eigenem Status, ohne Kundendaten', async () => {
    const res = await request(server)
      .get('/api/assistent/tagesuebersicht?zeitraum=gestern')
      .set(owner)
    expect(res.status).toBe(200)
    const d = res.body.data
    expect(d.datum).toBe('2026-03-11')
    expect(d.kasse.status).toBe('ok')
    expect(d.vorbestellungen).toBeDefined()
    expect(d.whatsappEingang).toBeDefined()
    expect(d.werIstDa).toBeUndefined()
    const text = JSON.stringify(d)
    expect(text).not.toMatch(/lohn|iban|passwor|telefon/i)
  })
})
