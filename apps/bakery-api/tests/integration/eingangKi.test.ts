/**
 * TASK-095 WhatsApp-Freitext mit lokaler KI auf der echten API: gegen den
 * Mock-LLM-Server (`tools/e2e/mock-llm.js`) - nie ein echtes Modell. Bestellung
 * → Eintrag `whatsapp-ki`, keine Bestellung → 204 ohne Spur, Modell weg → 503,
 * Datum/Uhrzeit nachgerechnet, Token-Grenze, Anonymisierung, keine automatische
 * Reaktion. Synthetischer Katalog, erfundene Kundschaft.
 */
import * as fs from 'fs'
import http from 'http'
import * as path from 'path'
import request from 'supertest'

import {
  AuditLog,
  InboxEntry,
  InboxKiCounter,
  InboxMessage,
  InboxOutbox,
} from '../../src/models'
import { LlmClient } from '../../src/services/llm'
import type { LlmConfig } from '../../src/services/llm'
import { anonymizePreorders } from '../../src/services/preorders-maintenance'
import { bearer, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'
import { makeProductsDir, removeTempDirs, tempDir } from '../helpers/hqProducts'

interface MockRequest {
  authorization: string | null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: Record<string, any>
}
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { startMockLlm } = require('../../../../tools/e2e/mock-llm') as {
  startMockLlm: (o?: { port?: number; key?: string | null }) => Promise<{
    url: string
    port: number
    requests: MockRequest[]
    close: () => Promise<void>
  }>
}

const TOKEN = 'test-eingang-token-0123456789abcdef'
const KEY = 'test-llm-key-nur-fuer-tests'
const DAY = 24 * 60 * 60 * 1000
// Mittwoch 2026-12-16, 09:02 in Berlin
const START = new Date('2026-12-16T08:02:00.000Z')

let clock = START
let api: TestApp
let server: http.Server
let mock: Awaited<ReturnType<typeof startMockLlm>>
let llmConfig: LlmConfig | null
let keyFile: string
const tokens: Record<string, Record<string, string>> = {}

function baseConfig(): LlmConfig {
  return {
    baseUrl: mock.url,
    model: 'mock-modell',
    apiKeyFile: keyFile,
    timeoutMs: 3000,
    reasoningEffort: 'none',
  }
}

/** Katalog mit „auch genannt“ im Frontmatter (hq-Feld `auch_genannt`). */
function catalogueDir(): string {
  const dir = makeProductsDir([
    '1-kornbrot-500g.md',
    '2-kornbrot-1000g.md',
    '13-musterweck.md',
    '33-musterbrezel.md',
  ])
  const weck = path.join(dir, '13-musterweck.md')
  fs.writeFileSync(
    weck,
    fs
      .readFileSync(weck, 'utf-8')
      .replace(
        /^available: true$/m,
        'available: true\nauch_genannt: [Wecke, Semmeln]'
      )
  )
  return dir
}

beforeAll(async () => {
  mock = await startMockLlm({ key: KEY })
  keyFile = path.join(tempDir('llm-key-'), 'api-key')
  fs.writeFileSync(keyFile, `${KEY}\n`, { mode: 0o600 })
  llmConfig = baseConfig()
  const productsDir = catalogueDir()
  api = await createTestApp({
    app: {
      hqProducts: { productsDir, writeDir: null },
      preorders: {
        productsDir,
        variantsForProduct: () => null,
        variantsMap: () => ({}),
        now: () => clock,
      },
      eingang: {
        token: TOKEN,
        antworten: () => true,
        shopName: 'Musterbäckerei',
        llm: new LlmClient({ config: () => llmConfig }),
      },
    },
  })
  server = http.createServer(api.app)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  for (const role of ['inhaber', 'verkauf'] as const) {
    tokens[role] = bearer(await sessionFor(api.app, `test.${role}`, role))
  }
})

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve))
  await mock.close()
  await api.close()
  removeTempDirs()
})

beforeEach(() => {
  clock = START
  mock.requests.length = 0
  llmConfig = baseConfig()
  delete process.env['LLM_MAX_PROMPT_TOKENS']
})

let counter = 0
function body(text: string, extra: Record<string, unknown> = {}) {
  counter += 1
  const chat = `49152000${String(counter).padStart(5, '0')}@s.whatsapp.net`
  const id = `3EB0KI${counter}`
  return {
    messageId: id,
    chatJid: chat,
    messageKey: { id, remoteJid: chat },
    from: '+4915200000000',
    pushName: 'Erika B.',
    text,
    receivedAt: clock.toISOString(),
    kontext: [],
    ...extra,
  }
}

const nachricht = (payload: Record<string, unknown>) =>
  request(server)
    .post('/api/eingang/whatsapp/nachricht')
    .set('Authorization', `Bearer ${TOKEN}`)
    .send(payload)

const get = (id: number, role = 'verkauf') =>
  request(server).get(`/api/eingang/${id}`).set(tokens[role])

const stats = (role = 'inhaber') =>
  request(server).get('/api/eingang/ki-statistik').set(tokens[role])

const jobsOf = (entryId: number) =>
  InboxOutbox.findAll({ where: { entryId }, order: [['id', 'ASC']] })

async function counterOf(kind: string): Promise<number> {
  const rows = await InboxKiCounter.findAll({ where: { kind } })
  return rows.reduce((sum, r) => sum + r.count, 0)
}

/** Neuer Eintrag aus einem Text; liefert die DTO. */
async function proposed(text: string, extra: Record<string, unknown> = {}) {
  const res = await nachricht(body(text, extra))
  expect(res.status).toBe(201)
  return (await get(res.body.data.entryId)).body.data
}

describe('Bestellung → Eintrag whatsapp-ki', () => {
  it('legt einen Vorschlag an: Produkt, Menge, Datum, wörtliche Uhrzeit, Name; Rohtext und Verlauf gespeichert', async () => {
    const payload = body(
      '2 Brezeln und 1 Kornbrot 1000g für Samstag um 9:30, ich bin Beispiel',
      {
        kontext: [
          { text: 'Hallo', receivedAt: '2026-12-16T08:00:00.000Z' },
          {
            text: 'Seid ihr morgen da?',
            receivedAt: '2026-12-16T08:01:00.000Z',
          },
        ],
      }
    )
    const res = await nachricht(payload)
    expect(res.status).toBe(201)
    const id = res.body.data.entryId as number

    const row = await InboxEntry.findByPk(id)
    expect(row).toMatchObject({
      source: 'whatsapp-ki',
      status: 'neu',
      rawText: payload.text,
      phone: '+4915200000000',
    })
    expect(row?.reference).toMatch(/^KI-[A-Z2-9]{4}$/)
    expect(JSON.parse(row?.kontext as string)).toHaveLength(2)

    const dto = (await get(id)).body.data
    expect(dto).toMatchObject({
      ki: true,
      attention: true,
      source: 'whatsapp-ki',
      kontext: [{ text: 'Hallo' }, { text: 'Seid ihr morgen da?' }],
    })
    expect(dto.order).toMatchObject({
      pickupDate: '2026-12-19',
      pickupTime: '09:30',
      name: 'Beispiel',
    })
    const items = dto.order.items as Array<{
      quantity: number
      match: { status: string; productId: string }
    }>
    expect(
      items.map((i) => [i.quantity, i.match.productId, i.match.status])
    ).toEqual(
      expect.arrayContaining([
        [2, 'musterbrezel', 'matched'],
        [1, 'kornbrot-1000g', 'matched'],
      ])
    )
    // der Audit-Eintrag kennt weder Text noch Namen noch Nummer
    const audit = await AuditLog.findOne({
      where: { entity: 'eingang', entityId: String(id), action: 'create' },
    })
    expect(JSON.stringify(audit?.toJSON())).not.toMatch(
      /Brezeln|Beispiel|4915200/
    )
  })

  it('sendet nur das Nötige an das Modell: Schlüssel aus der Datei, reasoning_effort none, Schema mit Katalog-IDs, keine Sitzungs-ID', async () => {
    await nachricht(body('2 Wecke für morgen'))
    expect(mock.requests).toHaveLength(1)
    const [sent] = mock.requests
    expect(sent.authorization).toBe(`Bearer ${KEY}`)
    expect(sent.body['model']).toBe('mock-modell')
    expect(sent.body['reasoning_effort']).toBe('none')
    expect(sent.body['temperature']).toBe(0)
    for (const forbidden of [
      'user',
      'session_id',
      'conversation_id',
      'conversation',
      'cache_prompt',
      'id_slot',
    ]) {
      expect(sent.body).not.toHaveProperty(forbidden)
    }
    expect(sent.body['response_format'].type).toBe('json_schema')
    const ids =
      sent.body['response_format'].json_schema.schema.properties.positionen
        .items.properties.produkt_id.enum
    expect([...ids].sort()).toEqual(
      [
        'kornbrot-1000g',
        'kornbrot-500g',
        'musterbrezel',
        'musterweck',
        'unbekannt',
      ].sort()
    )
    const system = sent.body['messages'][0].content as string
    expect(system).toContain('(Musterbäckerei)')
    expect(system).toContain(
      'musterweck | Musterweck | broetchen | Wecke, Semmeln'
    )
    const user = sent.body['messages'][1].content as string
    expect(user).toContain('Empfangen: Mittwoch, 2026-12-16 09:02 Uhr')
    expect(user).toContain('Kalender: Mi 2026-12-16; Do 2026-12-17;')
    expect(user).toContain('<<<\n2 Wecke für morgen\n>>>')
    expect(user).not.toContain('+4915200')
    expect(JSON.stringify(sent.body).length / 3).toBeLessThan(6000)
  })

  it('„auch genannt“ aus der hq-Datei: „Wecke“ ist der Musterweck', async () => {
    const dto = await proposed('3 Wecke für morgen, ich bin Beispiel')
    expect(dto.order.items[0]).toMatchObject({
      quantity: 3,
      match: { status: 'matched', productId: 'musterweck' },
    })
    expect(dto.order.pickupDate).toBe('2026-12-17')
  })

  it('legt keine automatische Reaktion an; nach dem Übernehmen kommt ✅ und der Bestätigungsdialog gilt', async () => {
    const res = await nachricht(
      body('2 Brezeln für morgen um 8 Uhr, ich bin Beispiel')
    )
    const id = res.body.data.entryId as number
    expect(await jobsOf(id)).toHaveLength(0)
    expect((await InboxEntry.findByPk(id))?.reaction).toBeNull()

    const save = await request(server)
      .post('/api/preorders')
      .set(tokens['verkauf'])
      .send({
        channel: 'whatsapp',
        customerName: 'Erika Beispielfrau',
        customerPhone: '+4915200000000',
        pickupDate: '2026-12-17',
        pickupTime: '08:00',
        items: [{ productId: 'musterbrezel', quantity: 2 }],
        inboxId: id,
      })
    expect(save.status).toBe(201)
    const jobs = await jobsOf(id)
    expect(jobs.map((j) => [j.art, j.emoji])).toEqual([['reaktion', '✅']])
    const dto = (await get(id)).body.data
    expect(dto.whatsapp).toMatchObject({ hasChat: true, canSend: true })
    const send = await request(server)
      .post(`/api/eingang/${id}/senden`)
      .set(tokens['verkauf'])
      .send({ kind: 'bestaetigung', text: 'Ihre Bestellung ist notiert.' })
    expect(send.status).toBe(201)
  })

  it('dieselbe messageId noch einmal: derselbe Eintrag, das Modell wird nicht noch einmal gefragt', async () => {
    const payload = body('2 Brezeln für morgen')
    const first = await nachricht(payload)
    expect(first.status).toBe(201)
    const again = await nachricht(payload)
    expect(again.status).toBe(201)
    expect(again.body.data.entryId).toBe(first.body.data.entryId)
    expect(mock.requests).toHaveLength(1)
    expect(
      await InboxEntry.count({ where: { messageId: payload.messageId } })
    ).toBe(1)
  })

  it('dieselbe KI-Nachricht dreimal: immer 201 mit demselben Eintrag, keine Folgenachricht, replyUnseenAt bleibt leer', async () => {
    const payload = body('2 Brezeln für morgen')
    const first = await nachricht(payload)
    expect(first.status).toBe(201)
    for (let i = 0; i < 2; i += 1) {
      const again = await nachricht(payload)
      expect(again.status).toBe(201)
      expect(again.body.data.entryId).toBe(first.body.data.entryId)
    }
    const id = first.body.data.entryId as number
    expect(await InboxMessage.count({ where: { entryId: id } })).toBe(0)
    expect(
      await InboxEntry.count({ where: { chatJid: payload.chatJid } })
    ).toBe(1)
    expect((await InboxEntry.findByPk(id))?.replyUnseenAt ?? null).toBeNull()
    expect(mock.requests).toHaveLength(1)
  })

  it('zwei Nachrichten gleichzeitig aus demselben neuen Chat: ein Eintrag, die zweite wird Folgenachricht', async () => {
    const first = body('2 Brezeln für morgen [mock:langsam]')
    const second = body('3 Brezeln für Samstag [mock:langsam]', {
      chatJid: first.chatJid,
      messageKey: { id: 'x', remoteJid: first.chatJid },
    })
    const [a, b] = await Promise.all([nachricht(first), nachricht(second)])
    expect(a.status).toBe(201)
    expect(b.status).toBe(201)
    expect(a.body.data.entryId).toBe(b.body.data.entryId)
    expect(await InboxEntry.count({ where: { chatJid: first.chatJid } })).toBe(
      1
    )
    expect(
      await InboxMessage.count({ where: { entryId: a.body.data.entryId } })
    ).toBe(1)
  })

  it('hat der Chat schon einen offenen Eintrag, gilt das Anhängen aus TASK-094 - ohne Modell', async () => {
    const first = body('2 Brezeln für morgen')
    const created = await nachricht(first)
    const id = created.body.data.entryId as number
    mock.requests.length = 0
    const follow = await nachricht(
      body('Doch lieber 3 Brezeln', { chatJid: first.chatJid })
    )
    expect(follow.status).toBe(201)
    expect(follow.body.data.entryId).toBe(id)
    expect(mock.requests).toHaveLength(0)
    expect(
      await InboxEntry.count({
        where: { source: 'whatsapp-ki', chatJid: first.chatJid },
      })
    ).toBe(1)
  })
})

describe('keine Bestellung / Modell nicht eingerichtet', () => {
  it('Frage statt Bestellung → 204, kein Eintrag, nur ein Zähler; weder im Log noch in der Datenbank steht der Text', async () => {
    const spies = (['log', 'info', 'warn', 'error'] as const).map((m) =>
      jest.spyOn(console, m).mockImplementation(() => undefined)
    )
    try {
      const before = await counterOf('keine_bestellung')
      const rows = await InboxEntry.count()
      const payload = body('Wie lange habt ihr heute offen, Frau Geheimname?')
      const res = await nachricht(payload)
      expect(res.status).toBe(204)
      expect(res.text).toBe('')
      expect(await InboxEntry.count()).toBe(rows)
      expect(
        await InboxEntry.count({ where: { messageId: payload.messageId } })
      ).toBe(0)
      const logged = spies
        .flatMap((s) => s.mock.calls)
        .map((c) => c.join(' '))
        .join('\n')
      expect(logged).not.toMatch(/Geheimname|offen|4915200|3EB0KI/)
      expect(logged).not.toContain(KEY)
      expect(logged).toMatch(/KI: ergebnis=keine_bestellung dauer_ms=\d+/)
      expect(await counterOf('keine_bestellung')).toBe(before + 1)
    } finally {
      spies.forEach((s) => s.mockRestore())
    }
  })

  it('nicht eingerichtet (LLM_BASE_URL leer) → 204 wie bisher, das Modell wird nie gefragt', async () => {
    llmConfig = null
    const res = await nachricht(body('2 Brezeln für morgen'))
    expect(res.status).toBe(204)
    expect(mock.requests).toHaveLength(0)
  })
})

describe('Modellfehler', () => {
  it('Modell antwortet mit 500 → 503 llm_unavailable, nichts gespeichert, gezählt', async () => {
    const payload = body('2 Brezeln [mock:ausfall]')
    const before = await counterOf('modellfehler')
    const res = await nachricht(payload)
    expect(res.status).toBe(503)
    expect(res.body).toMatchObject({
      success: false,
      error: 'llm_unavailable',
    })
    expect(res.body.message).toMatch(/Sprachmodell/)
    expect(
      await InboxEntry.count({ where: { messageId: payload.messageId } })
    ).toBe(0)
    expect(await counterOf('modellfehler')).toBe(before + 1)
  })

  it('Modell nicht erreichbar (Port zu) und Zeitüberschreitung → 503', async () => {
    llmConfig = { ...baseConfig(), baseUrl: 'http://127.0.0.1:1/v1' }
    expect((await nachricht(body('2 Brezeln'))).status).toBe(503)
    llmConfig = { ...baseConfig(), timeoutMs: 100 }
    const slow = await nachricht(body('2 Brezeln [mock:langsam]'))
    expect(slow.status).toBe(503)
    expect(slow.body.error).toBe('llm_unavailable')
  })

  it('HTTP 429 → 503 (später wieder), HTTP 400 und Antwort ohne Text → 204, gezählt, nichts gespeichert', async () => {
    const before = await counterOf('modellfehler')
    expect((await nachricht(body('2 Brezeln [mock:http429]'))).status).toBe(503)
    for (const marker of ['[mock:http400]', '[mock:leer]']) {
      const payload = body(`2 Brezeln ${marker}`)
      expect((await nachricht(payload)).status).toBe(204)
      expect(
        await InboxEntry.count({ where: { messageId: payload.messageId } })
      ).toBe(0)
    }
    expect(await counterOf('modellfehler')).toBe(before + 3)
  })

  it('Wiederholungen derselben messageId zählen nur einmal als Modellfehler', async () => {
    const payload = body('2 Brezeln [mock:ausfall]')
    const before = await counterOf('modellfehler')
    for (let i = 0; i < 3; i += 1) {
      expect((await nachricht(payload)).status).toBe(503)
    }
    expect(await counterOf('modellfehler')).toBe(before + 1)
  })

  it('zu viele gleichzeitige Anfragen: die Schlange ist begrenzt, der Überhang bekommt 503', async () => {
    llmConfig = { ...baseConfig(), timeoutMs: 20000 }
    const calls = Array.from({ length: 14 }, (_, i) =>
      nachricht(body(`2 Brezeln für morgen [mock:langsam] ${i}`))
    )
    const statuses = (await Promise.all(calls)).map((r) => r.status)
    expect(statuses.filter((s) => s === 503)).toHaveLength(2) // 2 laufen + 10 warten
    expect(statuses.filter((s) => s === 201)).toHaveLength(12)
  }, 30000)

  it('Schlüsseldatei fehlt → 503, ohne den Pfad zu nennen', async () => {
    llmConfig = { ...baseConfig(), apiKeyFile: '/gibt/es/nicht/key' }
    const res = await nachricht(body('2 Brezeln'))
    expect(res.status).toBe(503)
    expect(JSON.stringify(res.body)).not.toContain('/gibt/es')
  })

  it('kein JSON oder falsche Form → 204, gezählt, nichts gespeichert', async () => {
    const before = await counterOf('modellfehler')
    for (const marker of ['[mock:kaputt]', '[mock:schema]']) {
      const payload = body(`2 Brezeln ${marker}`)
      const res = await nachricht(payload)
      expect(res.status).toBe(204)
      expect(
        await InboxEntry.count({ where: { messageId: payload.messageId } })
      ).toBe(0)
    }
    expect(await counterOf('modellfehler')).toBe(before + 2)
  })

  it('eine Produkt-ID außerhalb des Katalogs wird nie geraten: Position unzugeordnet + Problem', async () => {
    const dto = await proposed('2 Brezeln [mock:fremde-id]')
    expect(dto.order.problems).toContain('unknown_product')
    expect(
      dto.order.items.filter(
        (i: { match: { status: string } }) => i.match.status === 'unmatched'
      )
    ).toHaveLength(1)
  })

  it('Ware, die es nicht gibt („Pizza“), bleibt „unbekannt“ mit Originaltext', async () => {
    const dto = await proposed('Ich möchte eine Pizza bestellen für morgen')
    expect(dto.order.items[0].match.status).toBe('unmatched')
    expect(dto.order.items[0].text).toMatch(/Pizza|Ich möchte/)
  })
})

describe('Datum und Uhrzeit werden nachgerechnet', () => {
  it('falsches Jahr des Modells („zum 24.“): nächster 24.12. ab Empfang; ≥ 7 Tage → Datum prüfen', async () => {
    const dto = await proposed('2 Brezeln zum 24., ich bin Beispiel')
    // der Mock antwortet absichtlich mit dem Vorjahr
    expect(mock.requests.at(-1)).toBeDefined()
    expect(dto.order.pickupDate).toBe('2026-12-24')
    expect(dto.order.problems).toContain('date_check')
  })

  it('ein Datum in der Nähe bekommt kein „Datum prüfen“', async () => {
    const dto = await proposed('2 Brezeln für Samstag')
    expect(dto.order.pickupDate).toBe('2026-12-19')
    expect(dto.order.problems).not.toContain('date_check')
  })

  it('das Jahr des Modells zählt nicht', async () => {
    const dto = await proposed('2 Brezeln [mock:datum=2031-12-18]')
    expect(dto.order.pickupDate).toBe('2026-12-18')
  })

  it('Datum in der Vergangenheit → Problem, kein Datum', async () => {
    const dto = await proposed('2 Brezeln [mock:datum=2026-12-14]')
    expect(dto.order.pickupDate).toBeNull()
    expect(dto.order.problems).toContain('date_past')
  })

  it('Ruhetag → Problem (das Datum bleibt, die Verkäuferin entscheidet)', async () => {
    // 2026-12-21 ist ein Montag (Ruhetag der Bäckerei)
    const dto = await proposed('2 Brezeln [mock:datum=2026-12-21]')
    expect(dto.order.pickupDate).toBe('2026-12-21')
    expect(dto.order.problems).toContain('rest_day')
  })

  it('Uhrzeit nur, wenn sie wörtlich im Text steht: „kurz vor 12“ → keine Uhrzeit + Hinweis', async () => {
    const dto = await proposed('2 Brezeln für morgen, kurz vor 12')
    expect(dto.order.pickupTime).toBeNull()
    expect(dto.order.problems).toContain('time_unconfirmed')
    const literal = await proposed('2 Brezeln für morgen um 8 Uhr')
    expect(literal.order.pickupTime).toBe('08:00')
  })

  it.each([
    'Ich brauche 2 Brezeln in zwei Wochen',
    'Bitte 2 Brezeln nächste Woche',
    'Bitte 2 Brezeln für die kommende Woche',
    'Bitte 2 Brezeln für übernächste Woche',
    'Bitte 2 Brezeln nach einer Woche',
  ])('relative Woche („%s“) → immer „Datum prüfen“', async (text) => {
    const dto = await proposed(`${text} [mock:datum=2026-12-18]`)
    expect(dto.order.problems).toContain('date_check')
  })

  it('Hinweise des Modells („unsicher“) stehen am Eintrag', async () => {
    const dto = await proposed('2 Brezeln [mock:unsicher=Menge geraten]')
    expect(dto.order.hints).toEqual(['Menge geraten'])
  })
})

describe('Token-Grenze', () => {
  it('über der Grenze: Verlauf zuerst weg; passt es gar nicht → 204 zu_lang (gezählt), nichts ans Modell', async () => {
    const kontext = Array.from({ length: 5 }, (_, i) => ({
      text: `Frühere Nachricht ${i} `.repeat(30),
      receivedAt: `2026-12-16T08:0${i}:00.000Z`,
    }))
    const first = await nachricht(body('2 Brezeln für morgen', { kontext }))
    expect(first.status).toBe(201)
    const fullTokens = JSON.stringify(mock.requests[0].body).length / 3

    process.env['LLM_MAX_PROMPT_TOKENS'] = String(Math.floor(fullTokens - 400))
    mock.requests.length = 0
    const second = await nachricht(body('2 Brezeln für morgen', { kontext }))
    expect(second.status).toBe(201)
    const userMessage = mock.requests[0].body['messages'][1].content as string
    expect((userMessage.match(/^- \(/gm) ?? []).length).toBeLessThan(5)
    const row = await InboxEntry.findByPk(second.body.data.entryId)
    expect(JSON.parse(row?.kontext as string).length).toBeLessThan(5)

    process.env['LLM_MAX_PROMPT_TOKENS'] = '500'
    mock.requests.length = 0
    const before = await counterOf('zu_lang')
    const payload = body('2 Brezeln für morgen')
    const third = await nachricht(payload)
    expect(third.status).toBe(204)
    expect(mock.requests).toHaveLength(0)
    expect(await counterOf('zu_lang')).toBe(before + 1)
    expect(
      await InboxEntry.count({ where: { messageId: payload.messageId } })
    ).toBe(0)
  })

  it('LLM_MAX_PROMPT_TOKENS hebt die Grenze nie über 6000', async () => {
    process.env['LLM_MAX_PROMPT_TOKENS'] = '20000'
    await nachricht(body('2 Brezeln für morgen'))
    expect(JSON.stringify(mock.requests[0].body).length / 3).toBeLessThan(6000)
  })
})

describe('Verwaltung: verwerfen, Zähler, Anonymisierung', () => {
  it('„Kein Bestellwunsch“ verwirft mit Grund; ein falscher Grund ist 400', async () => {
    const res = await nachricht(body('2 Brezeln für morgen'))
    const id = res.body.data.entryId as number
    const bad = await request(server)
      .post(`/api/eingang/${id}/verwerfen`)
      .set(tokens['verkauf'])
      .send({ grund: 'egal' })
    expect(bad.status).toBe(400)
    expect(bad.body.error).toBe('invalid_reason')
    const ok = await request(server)
      .post(`/api/eingang/${id}/verwerfen`)
      .set(tokens['verkauf'])
      .send({ grund: 'kein_bestellwunsch' })
    expect(ok.status).toBe(200)
    expect(ok.body.data).toMatchObject({
      status: 'verworfen',
      handledReason: 'kein_bestellwunsch',
    })
  })

  it('Zähler: nur der Inhaber, ohne Inhalte', async () => {
    expect((await stats('verkauf')).status).toBe(403)
    const res = await stats()
    expect(res.status).toBe(200)
    const data = res.body.data
    expect(data).toMatchObject({ aktiv: true, tage: 30 })
    for (const key of [
      'vorgeschlagen',
      'uebernommen',
      'verworfen',
      'keinBestellwunsch',
      'offen',
      'modellfehler',
      'zuLang',
      'keineBestellung',
    ]) {
      expect(typeof data[key]).toBe('number')
    }
    expect(data.vorgeschlagen).toBe(
      data.uebernommen + data.verworfen + data.offen
    )
    expect(data.uebernommen).toBeGreaterThanOrEqual(1)
    expect(data.keinBestellwunsch).toBeGreaterThanOrEqual(1)
    expect(data.modellfehler).toBeGreaterThanOrEqual(3)
    expect(data.zuLang).toBeGreaterThanOrEqual(1)
    expect(JSON.stringify(res.body)).not.toMatch(/Brezel|Beispiel/)
    llmConfig = null
    expect((await stats()).body.data.aktiv).toBe(false)
  })

  it('die nächtliche Anonymisierung löscht Rohtext, Verlauf, Vorschlag und Nummer; der Grund bleibt', async () => {
    const res = await nachricht(
      body('2 Brezeln für morgen, ich bin Beispiel', {
        kontext: [
          { text: 'Hallo Geheim', receivedAt: '2026-12-16T08:00:00.000Z' },
        ],
      })
    )
    const id = res.body.data.entryId as number
    await request(server)
      .post(`/api/eingang/${id}/verwerfen`)
      .set(tokens['verkauf'])
      .send({ grund: 'kein_bestellwunsch' })
    const report = await anonymizePreorders({
      now: new Date(Date.now() + 15 * DAY),
      today: '2026-12-16',
    })
    expect(report.inboxEntries.map((e) => e.id)).toContain(id)
    const row = await InboxEntry.findByPk(id)
    expect(row).toMatchObject({
      rawText: '',
      kontext: null,
      parsed: null,
      phone: null,
      pushName: null,
      chatJid: null,
      messageKey: null,
      handledReason: 'kein_bestellwunsch',
      source: 'whatsapp-ki',
    })
    expect(row?.anonymizedAt).not.toBeNull()
    const dto = (await get(id)).body.data
    expect(dto.kontext).toBeNull()
    expect(JSON.stringify(dto)).not.toMatch(/Geheim|Brezeln/)
  })

  it('ein offener KI-Vorschlag verliert seine Daten nach 30 Tagen und gilt als verworfen', async () => {
    const res = await nachricht(body('2 Brezeln für morgen'))
    const id = res.body.data.entryId as number
    await anonymizePreorders({
      now: new Date(Date.now() + 31 * DAY),
      today: '2026-12-16',
    })
    const row = await InboxEntry.findByPk(id)
    expect(row).toMatchObject({
      status: 'verworfen',
      rawText: '',
      kontext: null,
    })
  })
})
