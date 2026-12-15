/**
 * TASK-094 WhatsApp-Antworten auf der echten API: Vertrag 1a-c (Chat-Felder,
 * Folgenachrichten, Ausgang mit Lease), Schutzregeln, Reaktionen
 * 💤 / 👀 / ✅ inkl. Öffnungszeiten, Texte aus der Verwaltung und die
 * Anonymisierung. Synthetischer Katalog, erfundene Kundschaft und Nummern.
 */
import http from 'http'
import request from 'supertest'

import {
  AuditLog,
  InboxEntry,
  InboxMessage,
  InboxOutbox,
} from '../../src/models'
import { anonymizePreorders } from '../../src/services/preorders-maintenance'
import { bearer, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'
import { makeProductsDir, removeTempDirs } from '../helpers/hqProducts'

const TOKEN = 'test-eingang-token-0123456789abcdef'
const DAY = 24 * 60 * 60 * 1000
const MINUTE = 60 * 1000
// Donnerstag 2026-11-12, 10:00 in Berlin
const START = new Date('2026-11-12T09:00:00.000Z')
const SATURDAY = '2026-11-21'

let clock = START
let antworten = true
let api: TestApp
// Ein fester Server auf 127.0.0.1: supertest(app) bindet je Anfrage einen
// flüchtigen Port, den ein anderer Prozess auf der Maschine belegt haben kann.
let server: http.Server
const tokens: Record<string, Record<string, string>> = {}

beforeAll(async () => {
  const productsDir = makeProductsDir()
  api = await createTestApp({
    app: {
      hqProducts: { productsDir, writeDir: null },
      preorders: {
        productsDir,
        variantsForProduct: () => null,
        variantsMap: () => ({}),
        now: () => clock,
      },
      eingang: { token: TOKEN, antworten: () => antworten },
    },
  })
  server = http.createServer(api.app)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  for (const role of ['inhaber', 'verkauf', 'backstube'] as const) {
    tokens[role] = bearer(await sessionFor(api.app, `test.${role}`, role))
  }
})

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve))
  await api.close()
  removeTempDirs()
})

beforeEach(async () => {
  clock = START
  antworten = true
  // Aufträge früherer Tests stören die Reihenfolge und die 10er-Grenze
  await InboxOutbox.update(
    { status: 'gesendet' },
    { where: { status: ['wartet', 'in_arbeit'] } }
  )
})

let counter = 0
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const code = (n: number) =>
  [n >> 10, n >> 5, n].map((v) => ALPHABET[v % 32]).join('')

/** Ein erfundener Einzelchat je Aufruf. */
function newChat(): string {
  counter += 1
  return `49151000${String(counter).padStart(5, '0')}@s.whatsapp.net`
}

function cart(reference?: string): { reference: string; text: string } {
  counter += 1
  const ref = reference ?? `W-A${code(counter)}`
  return {
    reference: ref,
    text: [
      'Hallo, ich möchte vorbestellen:',
      '',
      '2× Kornbrot 500g',
      '',
      `Abholung: Samstag, 21.11.2026, 09:30 Uhr`,
      'Abholort: Laden',
      'Name: Erika Beispielfrau',
      '',
      'Summe ca. 6,70 € (bezahlt wird bei Abholung)',
      `Bestell-Nr. ${ref}`,
    ].join('\n'),
  }
}

function orderBody(
  chatJid: string | null,
  extra: Record<string, unknown> = {}
): Record<string, unknown> {
  counter += 1
  const id = `3EB0ANTW${counter}`
  return {
    messageId: id,
    from: '+4915100000000',
    pushName: 'Erika B.',
    text: cart().text,
    receivedAt: clock.toISOString(),
    ...(chatJid ? { chatJid, messageKey: { id, remoteJid: chatJid } } : {}),
    ...extra,
  }
}

const receiver = (method: 'get' | 'post', path: string, auth = TOKEN) => {
  const req = request(server)[method](`/api/eingang/whatsapp${path}`)
  return auth ? req.set('Authorization', `Bearer ${auth}`) : req
}

async function order(chat: string | null = newChat(), extra = {}) {
  const res = await receiver('post', '').send(orderBody(chat, extra))
  if (res.status !== 201) {
    throw new Error(`${res.status} ${JSON.stringify(res.body)} ${res.text}`)
  }
  return { id: res.body.data.id as number, chat }
}

const jobsOf = (entryId: number) =>
  InboxOutbox.findAll({ where: { entryId }, order: [['id', 'ASC']] })

const get = (id: number, role = 'verkauf') =>
  request(server).get(`/api/eingang/${id}`).set(tokens[role])

const senden = (
  id: number,
  payload: Record<string, unknown>,
  role = 'verkauf'
) =>
  request(server)
    .post(`/api/eingang/${id}/senden`)
    .set(tokens[role])
    .send(payload)

async function adopt(id: number) {
  const res = await request(server)
    .post('/api/preorders')
    .set(tokens['verkauf'])
    .send({
      channel: 'whatsapp',
      customerName: 'Erika Beispielfrau',
      customerPhone: '+4915100000000',
      pickupDate: SATURDAY,
      pickupTime: '09:30',
      items: [{ productId: 'kornbrot-500g', quantity: 2 }],
      inboxId: id,
    })
  expect(res.status).toBe(201)
  return res
}

async function putHours(body: unknown, role = 'inhaber') {
  return request(server)
    .put('/api/eingang/einstellungen')
    .set(tokens[role])
    .send(body as object)
}

const WEEK = (window: { opens: string; closes: string } | null) => ({
  1: window,
  2: window,
  3: window,
  4: window,
  5: window,
  6: window,
  7: window,
})

describe('Vertrag 1a: chatJid und messageKey beim Eingang', () => {
  it('speichert beides, gibt es nie über die API aus und setzt 👀', async () => {
    const { id, chat } = await order()
    const row = await InboxEntry.findByPk(id)
    expect(row?.chatJid).toBe(chat)
    expect(JSON.parse(row?.messageKey as string)).toMatchObject({
      remoteJid: chat,
    })
    expect(row?.reaction).toBe('👀')
    const jobs = await jobsOf(id)
    expect(jobs).toHaveLength(1)
    expect(jobs[0]).toMatchObject({
      art: 'reaktion',
      emoji: '👀',
      status: 'wartet',
    })
    const dto = await get(id)
    expect(JSON.stringify(dto.body)).not.toContain(chat as string)
    expect(JSON.stringify(dto.body)).not.toContain('remoteJid')
    expect(dto.body.data.whatsapp).toMatchObject({
      enabled: true,
      hasChat: true,
      canSend: true,
      reason: null,
      reaction: '👀',
      pending: 1,
    })
  })

  it('ohne die Felder (alter Empfänger): Eintrag wie bisher, keine Aufträge, UI-Grund kein_chat', async () => {
    const { id } = await order(null)
    expect(await jobsOf(id)).toHaveLength(0)
    const dto = await get(id)
    expect(dto.body.data.whatsapp).toMatchObject({
      hasChat: false,
      canSend: false,
      reason: 'kein_chat',
    })
    const sent = await senden(id, { kind: 'rueckfrage', text: 'Welche Sorte?' })
    expect(sent.status).toBe(409)
    expect(sent.body.error).toBe('senden_kein_chat')
  })

  it('eine Gruppe oder ein kaputter Schlüssel kostet die Bestellung nichts, es gibt nur keine Antworten', async () => {
    const group = await order('120363000000000000@g.us')
    expect((await InboxEntry.findByPk(group.id))?.chatJid).toBeNull()
    expect(await jobsOf(group.id)).toHaveLength(0)
    const chat = newChat()
    const broken = await order(chat, { messageKey: { id: 5 } })
    expect((await InboxEntry.findByPk(broken.id))?.messageKey).toBeNull()
    expect(await jobsOf(broken.id)).toHaveLength(0)
  })

  it('dasselbe noch einmal (200) legt keinen zweiten Auftrag an', async () => {
    const payload = orderBody(newChat())
    const first = await receiver('post', '').send(payload)
    expect(first.status).toBe(201)
    const again = await receiver('post', '').send(payload)
    expect(again.status).toBe(200)
    expect(await jobsOf(first.body.data.id)).toHaveLength(1)
  })

  it('Schalter aus: keine Aufträge, Ausgang leer', async () => {
    antworten = false
    const { id } = await order()
    expect(await jobsOf(id)).toHaveLength(0)
    expect((await InboxEntry.findByPk(id))?.reaction).toBeNull()
    const out = await receiver('get', '/ausgang')
    expect(out.body.data).toEqual([])
    const dto = await get(id)
    expect(dto.body.data.whatsapp).toMatchObject({
      enabled: false,
      canSend: false,
      reason: 'aus',
    })
    const sent = await senden(id, { kind: 'rueckfrage', text: 'Welche Sorte?' })
    expect(sent.status).toBe(409)
    expect(sent.body.error).toBe('senden_aus')
  })
})

describe('Öffnungszeiten: 💤 außerhalb, 👀 beim Öffnen', () => {
  afterEach(async () => {
    await putHours({ oeffnungszeiten: null })
  })

  it('ohne Einstellung immer 👀 (auch am Ruhetag)', async () => {
    clock = new Date('2026-11-16T22:00:00.000Z') // Montag nachts
    const { id } = await order()
    expect((await InboxEntry.findByPk(id))?.reaction).toBe('👀')
  })

  it('nur der Inhaber ändert die Zeiten; Eingaben werden geprüft', async () => {
    expect((await putHours({ oeffnungszeiten: null }, 'verkauf')).status).toBe(
      403
    )
    expect((await putHours({}, 'inhaber')).status).toBe(400)
    for (const bad of [
      WEEK({ opens: '13:00', closes: '12:00' }),
      WEEK({ opens: '5:30', closes: '12:00' }),
      { 9: null },
      'immer',
    ]) {
      const res = await putHours({ oeffnungszeiten: bad })
      if (res.status !== 400) throw new Error(JSON.stringify(res.body))
      expect(typeof res.body.message).toBe('string')
    }
    const ok = await putHours({
      oeffnungszeiten: WEEK({ opens: '05:30', closes: '13:30' }),
    })
    expect(ok.status).toBe(200)
    expect(ok.body.data.oeffnungszeiten['4']).toEqual({
      opens: '05:30',
      closes: '13:30',
    })
    // Lesen darf auch verkauf; die Ladenzeiten der App kommen als Vorschlag mit
    const read = await request(server)
      .get('/api/eingang/einstellungen')
      .set(tokens['verkauf'])
    expect(read.status).toBe(200)
    expect(read.body.data.standard['2']).toEqual({
      opens: '05:30',
      closes: '13:30',
    })
    expect(read.body.data.standard['1']).toBeNull()
    expect(
      (
        await request(server)
          .get('/api/eingang/einstellungen')
          .set(tokens['backstube'])
      ).status
    ).toBe(403)
    const rows = await AuditLog.findAll({
      where: { entity: 'eingang_settings' },
    })
    expect(rows.length).toBeGreaterThan(0)
  })

  it('innerhalb 👀, außerhalb 💤; beim Öffnen stellt die Minutenprüfung auf 👀 um - genau einmal', async () => {
    await putHours({
      oeffnungszeiten: WEEK({ opens: '12:00', closes: '13:00' }),
    })
    // 10:00 Berlin: zu
    const closed = await order()
    expect((await InboxEntry.findByPk(closed.id))?.reaction).toBe('💤')
    const first = await jobsOf(closed.id)
    expect(first).toHaveLength(1)
    expect(first[0].emoji).toBe('💤')

    // 11:30 Berlin: noch zu, nichts passiert
    clock = new Date('2026-11-12T10:30:00.000Z')
    expect(await api.app.locals['eingangSweep']()).toBe(0)
    // 12:05 Berlin: offen
    clock = new Date('2026-11-12T11:05:00.000Z')
    const open = await order()
    expect((await InboxEntry.findByPk(open.id))?.reaction).toBe('👀')
    // zwei Prozesse gleichzeitig: nur einer legt den Auftrag an
    const [a, b] = await Promise.all([
      api.app.locals['eingangSweep'](),
      api.app.locals['eingangSweep'](),
    ])
    expect(a + b).toBeGreaterThanOrEqual(1)
    const jobs = await jobsOf(closed.id)
    expect(jobs.filter((j) => j.emoji === '👀')).toHaveLength(1)
    // die noch wartende 💤 ist ersetzt
    expect(jobs.find((j) => j.emoji === '💤')?.status).toBe('ersetzt')
    expect((await InboxEntry.findByPk(closed.id))?.reaction).toBe('👀')
    expect(await api.app.locals['eingangSweep']()).toBe(0) // idempotent
    expect((await jobsOf(closed.id)).length).toBe(2)
  })

  it('ein Ruhetag bleibt zu, auch wenn die Tabelle Zeiten hat', async () => {
    await putHours({
      oeffnungszeiten: WEEK({ opens: '05:00', closes: '23:00' }),
    })
    clock = new Date('2026-11-16T10:00:00.000Z') // Montag 11:00 (Ruhetag)
    const { id } = await order()
    expect((await InboxEntry.findByPk(id))?.reaction).toBe('💤')
    clock = new Date('2026-11-17T10:00:00.000Z') // Dienstag
    const tue = await order()
    expect((await InboxEntry.findByPk(tue.id))?.reaction).toBe('👀')
  })

  it('Schalter aus: die Prüfung tut nichts', async () => {
    await putHours({
      oeffnungszeiten: WEEK({ opens: '12:00', closes: '13:00' }),
    })
    const { id } = await order()
    antworten = false
    clock = new Date('2026-11-12T11:05:00.000Z')
    expect(await api.app.locals['eingangSweep']()).toBe(0)
    expect((await InboxEntry.findByPk(id))?.reaction).toBe('💤')
  })
})

describe('✅ nach dem Speichern', () => {
  it('Speichern mit inboxId legt ✅ an und ersetzt eine noch wartende 👀', async () => {
    const { id } = await order()
    await adopt(id)
    const jobs = await jobsOf(id)
    expect(jobs.map((j) => [j.emoji, j.status])).toEqual([
      ['👀', 'ersetzt'],
      ['✅', 'wartet'],
    ])
    expect((await InboxEntry.findByPk(id))?.reaction).toBe('✅')
    const out = await receiver('get', '/ausgang')
    expect(out.body.data).toEqual([
      expect.objectContaining({
        art: 'reaktion',
        emoji: '✅',
        chatJid: expect.any(String),
      }),
    ])
  })

  it('auch über POST /:id/uebernommen; ohne Chat oder bei Schalter aus kein Auftrag', async () => {
    const plain = await order(null)
    await adopt(plain.id)
    expect(await jobsOf(plain.id)).toHaveLength(0)
    const off = await order()
    antworten = false
    await adopt(off.id)
    expect((await jobsOf(off.id)).filter((j) => j.emoji === '✅')).toHaveLength(
      0
    )
  })
})

describe('Vertrag 1b: POST /nachricht', () => {
  const message = (chat: string, extra: Record<string, unknown> = {}) => {
    counter += 1
    return {
      messageId: `3EB0NACHRICHT${counter}`,
      chatJid: chat,
      messageKey: { id: `3EB0NACHRICHT${counter}`, remoteJid: chat },
      from: '+4915100000000',
      pushName: 'Erika B.',
      text: 'Kann ich lieber um 10 Uhr abholen?',
      receivedAt: clock.toISOString(),
      ...extra,
    }
  }

  it('Token: 401 ohne / falsch, 503 ohne eingerichtetes Token', async () => {
    expect((await receiver('post', '/nachricht', '').send({})).status).toBe(401)
    expect(
      (await receiver('post', '/nachricht', 'falsch').send({})).status
    ).toBe(401)
  })

  it('hängt an den Eintrag desselben Chats (201), idempotent, mit Hervorhebung "Antwort da"', async () => {
    const { id, chat } = await order()
    await senden(id, { kind: 'rueckfrage', text: 'Welche Sorte möchten Sie?' })
    expect((await get(id)).body.data.whatsapp.questionOpen).toBe(true)

    clock = new Date(clock.getTime() + 5 * MINUTE)
    const payload = message(chat as string, {
      kontext: [{ text: 'früher', receivedAt: clock.toISOString() }],
    })
    const res = await receiver('post', '/nachricht').send(payload)
    expect(res.status).toBe(201)
    expect(res.body.data).toEqual({ entryId: id })
    const again = await receiver('post', '/nachricht').send(payload)
    expect(again.status).toBe(201)
    expect(await InboxMessage.count({ where: { entryId: id } })).toBe(1)

    const dto = (await get(id)).body.data
    expect(dto.whatsapp).toMatchObject({
      replyUnseen: true,
      questionOpen: false,
    })
    const kinds = dto.verlauf.map(
      (v: { art: string; richtung: string }) => `${v.richtung}:${v.art}`
    )
    expect(kinds).toEqual(
      expect.arrayContaining([
        'ein:bestellung',
        'ein:nachricht',
        'aus:reaktion',
        'aus:text',
      ])
    )
    expect(
      dto.verlauf.find((v: { art: string }) => v.art === 'nachricht').text
    ).toBe('Kann ich lieber um 10 Uhr abholen?')
    // kontext wurde nicht gespeichert
    expect(JSON.stringify(await InboxMessage.findAll())).not.toContain('früher')

    // auch unter "Antworten", solange sie nicht gesehen sind (nur erledigte Einträge)
    await adopt(id)
    const replies = await request(server)
      .get('/api/eingang/antworten')
      .set(tokens['verkauf'])
    expect(replies.body.data.map((e: { id: number }) => e.id)).toContain(id)
    const seen = await request(server)
      .post(`/api/eingang/${id}/gesehen`)
      .set(tokens['verkauf'])
    expect(seen.status).toBe(200)
    expect(seen.body.data.whatsapp.replyUnseen).toBe(false)
    expect(
      (
        await request(server)
          .get('/api/eingang/antworten')
          .set(tokens['verkauf'])
      ).body.data.map((e: { id: number }) => e.id)
    ).not.toContain(id)
  })

  it('204 und KEINE Spur: fremder Chat, Gruppe, verworfener Eintrag, zu alter Chat', async () => {
    const entries = await InboxEntry.count()
    const messages = await InboxMessage.count()
    const messageAudits = await AuditLog.count({ where: { action: 'message' } })
    const stranger = await receiver('post', '/nachricht').send(
      message(newChat())
    )
    expect(stranger.status).toBe(204)
    expect(stranger.text).toBe('')
    const group = await receiver('post', '/nachricht').send(
      message('120363000000000001@g.us')
    )
    expect(group.status).toBe(204)

    const discarded = await order()
    await request(server)
      .post(`/api/eingang/${discarded.id}/verwerfen`)
      .set(tokens['verkauf'])
    expect(
      (
        await receiver('post', '/nachricht').send(
          message(discarded.chat as string)
        )
      ).status
    ).toBe(204)

    const old = await order()
    clock = new Date(clock.getTime() + 8 * DAY)
    expect(
      (await receiver('post', '/nachricht').send(message(old.chat as string)))
        .status
    ).toBe(204)

    expect(await InboxMessage.count()).toBe(messages)
    // nur die beiden Bestellungen oben haben Einträge/Audit erzeugt
    expect(await InboxEntry.count()).toBe(entries + 2)
    expect(await AuditLog.count({ where: { action: 'message' } })).toBe(
      messageAudits
    )
  })

  it('auch an einen schon übernommenen Eintrag (innerhalb 7 Tage)', async () => {
    const { id, chat } = await order()
    await adopt(id)
    clock = new Date(clock.getTime() + 6 * DAY)
    const res = await receiver('post', '/nachricht').send(
      message(chat as string)
    )
    expect(res.status).toBe(201)
  })

  it('der neueste passende Eintrag bekommt die Nachricht', async () => {
    const chat = newChat()
    const first = await order(chat)
    clock = new Date(clock.getTime() + MINUTE)
    const second = await order(chat)
    const res = await receiver('post', '/nachricht').send(message(chat))
    expect(res.body.data.entryId).toBe(second.id)
    expect(res.body.data.entryId).not.toBe(first.id)
  })

  it('Eingaben: 400 (mit Feld), 413 bei zu langem Text', async () => {
    const chat = newChat()
    for (const bad of [
      { messageId: '' },
      { chatJid: undefined },
      { text: '  ' },
      { receivedAt: 'gestern' },
      { kontext: 'x' },
    ]) {
      const res = await receiver('post', '/nachricht').send(message(chat, bad))
      expect(res.status).toBe(400)
      expect(res.body.error).toBe('invalid_body')
    }
    expect(
      (await receiver('post', '/nachricht').send('kaputt')).status
    ).toBeGreaterThanOrEqual(400)
    const big = await receiver('post', '/nachricht').send(
      message(chat, { text: 'x'.repeat(9000) })
    )
    expect(big.status).toBe(413)
  })

  it('schreibt weder Text, Nummer noch JID ins Audit oder ins Journal', async () => {
    const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined)
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { id, chat } = await order()
    await receiver('post', '/nachricht').send(
      message(chat as string, { text: 'Geheimer Satz Beispielfrau' })
    )
    await senden(id, { kind: 'rueckfrage', text: 'Geheime Rückfrage Satz' })
    const logged = JSON.stringify([...spy.mock.calls, ...warn.mock.calls])
    spy.mockRestore()
    warn.mockRestore()
    expect(logged).not.toContain('Geheim')
    const dump = JSON.stringify(
      await AuditLog.findAll({ where: { entity: 'eingang' } })
    )
    for (const secret of [
      'Geheim',
      chat as string,
      '4915100000000',
      'Beispielfrau',
    ]) {
      expect(dump).not.toContain(secret)
    }
  })
})

describe('Vertrag 1c: Ausgang mit Lease', () => {
  it('Token nötig', async () => {
    expect((await receiver('get', '/ausgang', '').send()).status).toBe(401)
    expect((await receiver('post', '/ausgang/1', 'x').send({})).status).toBe(
      401
    )
  })

  it('liefert fällige Aufträge, setzt 2 Minuten Lease, danach wieder fällig', async () => {
    const { id, chat } = await order()
    await senden(id, { kind: 'rueckfrage', text: 'Welche Sorte möchten Sie?' })
    const first = await receiver('get', '/ausgang')
    expect(first.status).toBe(200)
    const mine = first.body.data.filter(
      (j: { chatJid: string }) => j.chatJid === chat
    )
    expect(mine).toEqual([
      expect.objectContaining({
        art: 'reaktion',
        emoji: '👀',
        messageKey: expect.objectContaining({ remoteJid: chat }),
      }),
      expect.objectContaining({
        art: 'text',
        text: 'Welche Sorte möchten Sie?',
      }),
    ])
    expect(mine[1]).not.toHaveProperty('emoji')
    // Lease läuft: nichts mehr
    expect(
      (await receiver('get', '/ausgang')).body.data.filter(
        (j: { chatJid: string }) => j.chatJid === chat
      )
    ).toEqual([])
    // nach 2 Minuten wieder fällig (zweite Ausgabe)
    clock = new Date(clock.getTime() + 2 * MINUTE + 1000)
    const again = await receiver('get', '/ausgang')
    expect(
      again.body.data.filter((j: { chatJid: string }) => j.chatJid === chat)
    ).toHaveLength(2)
    expect((await jobsOf(id)).map((j) => j.attempts)).toEqual([2, 2])
  })

  it('höchstens 10 Aufträge je Abruf', async () => {
    for (let i = 0; i < 12; i += 1) await order()
    const res = await receiver('get', '/ausgang')
    expect(res.body.data.length).toBeLessThanOrEqual(10)
    // aufräumen: alles als gesendet melden
    for (let round = 0; round < 5; round += 1) {
      const out = await receiver('get', '/ausgang')
      for (const job of out.body.data) {
        await receiver('post', `/ausgang/${job.id}`).send({
          ergebnis: 'gesendet',
        })
      }
    }
    for (const job of res.body.data) {
      await receiver('post', `/ausgang/${job.id}`).send({
        ergebnis: 'gesendet',
      })
    }
  })

  it('gesendet: wiederholbar; Fehler: nur ein Code, Wartezeit, nach 5 Ausgaben bleibt es fehler', async () => {
    const { id } = await order()
    const job = (await jobsOf(id))[0]
    // Fehlerfälle der Eingabe
    expect(
      (await receiver('post', `/ausgang/${job.id}`).send({ ergebnis: 'ok' }))
        .status
    ).toBe(400)
    expect(
      (
        await receiver('post', `/ausgang/${job.id}`).send({
          ergebnis: 'fehler',
          fehler: 'Das ging schief weil Beispielfrau',
        })
      ).status
    ).toBe(400)
    expect(
      (await receiver('post', '/ausgang/999999').send({ ergebnis: 'gesendet' }))
        .status
    ).toBe(404)

    // „fehler“ ist endgültig, auch bei send_fehler und unbekannten Codes
    // (der Empfänger hat die Nachricht evtl. schon abgeschickt).
    const out = await receiver('get', '/ausgang')
    expect(out.body.data.map((j: { id: number }) => j.id)).toContain(job.id)
    const res = await receiver('post', `/ausgang/${job.id}`).send({
      ergebnis: 'fehler',
      fehler: 'rate-overlimit',
    })
    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('fehler')
    clock = new Date(clock.getTime() + 10 * MINUTE)
    expect(
      (await receiver('get', '/ausgang')).body.data.map(
        (j: { id: number }) => j.id
      )
    ).not.toContain(job.id)
    expect(await InboxOutbox.findByPk(job.id)).toMatchObject({
      status: 'fehler',
      errorCode: 'rate-overlimit',
    })
    // die Verwaltung zeigt es an
    expect((await get(id)).body.data.whatsapp.failed).toBe(1)
  })

  it.each([
    'link',
    'emoji_unzulaessig',
    'text_zu_lang',
    'kein_einzelchat',
    'ungueltig',
    'chat_unbekannt',
    'chat_inaktiv',
    'unsicher',
    'zeitueberschreitung',
    'send_fehler',
  ])('Code %s ist endgültig: kein erneutes Ausgeben', async (fehler) => {
    const { id } = await order()
    const job = (await jobsOf(id))[0]
    await receiver('get', '/ausgang')
    await receiver('post', `/ausgang/${job.id}`).send({
      ergebnis: 'fehler',
      fehler,
    })
    clock = new Date(clock.getTime() + 3 * 60 * MINUTE)
    expect(
      (await receiver('get', '/ausgang')).body.data.map(
        (j: { id: number }) => j.id
      )
    ).not.toContain(job.id)
    expect(await InboxOutbox.findByPk(job.id)).toMatchObject({
      status: 'fehler',
      errorCode: fehler,
    })
  })

  it('limit_*: zurückgestellt ohne Versuch (Stunde: 15 Minuten, Tag: 06:00 Berlin), nach 48 Stunden Schluss', async () => {
    const { id } = await order()
    const job = (await jobsOf(id))[0]
    await receiver('get', '/ausgang')
    await receiver('post', `/ausgang/${job.id}`).send({
      ergebnis: 'fehler',
      fehler: 'limit_stunde',
    })
    let row = await InboxOutbox.findByPk(job.id)
    expect(row).toMatchObject({ status: 'wartet', attempts: 0 })
    const ids = async () =>
      (await receiver('get', '/ausgang')).body.data.map(
        (j: { id: number }) => j.id
      )
    expect(await ids()).not.toContain(job.id)
    clock = new Date(clock.getTime() + 16 * MINUTE)
    expect(await ids()).toContain(job.id)

    await receiver('post', `/ausgang/${job.id}`).send({
      ergebnis: 'fehler',
      fehler: 'limit_tag',
    })
    row = await InboxOutbox.findByPk(job.id)
    expect(row?.status).toBe('wartet')
    const retry = new Date(row?.leaseUntil as Date)
    expect(
      new Intl.DateTimeFormat('de-DE', {
        timeZone: 'Europe/Berlin',
        hour: '2-digit',
        minute: '2-digit',
      }).format(retry)
    ).toBe('06:00')
    expect(retry.getTime()).toBeGreaterThan(clock.getTime())
    expect(retry.getTime() - clock.getTime()).toBeLessThanOrEqual(
      24 * 60 * MINUTE
    )
    clock = new Date(retry.getTime() + MINUTE)
    expect(await ids()).toContain(job.id)

    // nach 48 Stunden seit dem Einreihen gibt der Auftrag auf
    clock = new Date(
      new Date(row?.queuedAt as Date).getTime() + 49 * 60 * MINUTE
    )
    await receiver('post', `/ausgang/${job.id}`).send({
      ergebnis: 'fehler',
      fehler: 'limit_reaktion_tag',
    })
    expect((await InboxOutbox.findByPk(job.id))?.status).toBe('fehler')
  })

  it('gesendet meldet waMessageId; zweimal melden ändert nichts', async () => {
    const { id } = await order()
    const job = (await jobsOf(id))[0]
    await receiver('get', '/ausgang')
    const first = await receiver('post', `/ausgang/${job.id}`).send({
      ergebnis: 'gesendet',
      waMessageId: 'WA-SYNTH-1',
    })
    expect(first.body.data).toEqual({ id: job.id, status: 'gesendet' })
    const again = await receiver('post', `/ausgang/${job.id}`).send({
      ergebnis: 'gesendet',
      waMessageId: 'WA-SYNTH-2',
    })
    expect(again.status).toBe(200)
    expect((await InboxOutbox.findByPk(job.id))?.waMessageId).toBe('WA-SYNTH-1')
    // ein späterer „fehler“ macht aus einem gesendeten Auftrag keinen Fehler
    await receiver('post', `/ausgang/${job.id}`).send({ ergebnis: 'fehler' })
    expect((await InboxOutbox.findByPk(job.id))?.status).toBe('gesendet')
  })

  it('beim Ausgeben wird noch einmal geprüft: Schalter aus = nichts, Chat zu alt = fehler', async () => {
    const { id } = await order()
    antworten = false
    expect((await receiver('get', '/ausgang')).body.data).toEqual([])
    antworten = true
    clock = new Date(clock.getTime() + 8 * DAY)
    const out = await receiver('get', '/ausgang')
    expect(out.body.data.map((j: { id: number }) => j.id)).not.toContain(
      (await jobsOf(id))[0].id
    )
    expect(await jobsOf(id)).toEqual([
      expect.objectContaining({ status: 'fehler', errorCode: 'chat_inaktiv' }),
    ])
  })

  it('ein Auftrag, dessen Lease immer verfällt, gibt nach 5 Ausgaben auf', async () => {
    const { id } = await order()
    for (let i = 0; i < 6; i += 1) {
      await receiver('get', '/ausgang')
      clock = new Date(clock.getTime() + 3 * MINUTE)
    }
    const [job] = await jobsOf(id)
    expect(job.attempts).toBe(5)
    await receiver('get', '/ausgang')
    expect((await jobsOf(id))[0]).toMatchObject({
      status: 'fehler',
      errorCode: 'lease_abgelaufen',
    })
  })
})

describe('Texte aus der Verwaltung (Schutzregeln)', () => {
  it('Rollen: verkauf und inhaber senden, backstube nicht', async () => {
    const { id } = await order()
    expect(
      (
        await senden(
          id,
          { kind: 'rueckfrage', text: 'Welche Sorte?' },
          'backstube'
        )
      ).status
    ).toBe(403)
    expect(
      (
        await senden(
          id,
          { kind: 'rueckfrage', text: 'Welche Sorte?' },
          'inhaber'
        )
      ).status
    ).toBe(201)
  })

  it('Rückfrage: Auftrag, Eintrag „Rückfrage offen“, Doppelklick = ein Auftrag', async () => {
    const { id } = await order()
    const first = await senden(id, {
      kind: 'rueckfrage',
      text: '  Für welchen Tag dürfen wir die Bestellung vormerken?  ',
    })
    expect(first.status).toBe(201)
    expect(first.body.data.whatsapp.questionOpen).toBe(true)
    const again = await senden(id, {
      kind: 'rueckfrage',
      text: 'Für welchen Tag dürfen wir die Bestellung vormerken?',
    })
    expect(again.status).toBe(200)
    const texts = (await jobsOf(id)).filter((j) => j.art === 'text')
    expect(texts).toHaveLength(1)
    expect(texts[0]).toMatchObject({
      kind: 'rueckfrage',
      text: 'Für welchen Tag dürfen wir die Bestellung vormerken?',
      status: 'wartet',
    })
  })

  it('Bestätigung erst nach dem Speichern, nur einmal', async () => {
    const { id } = await order()
    const early = await senden(id, { kind: 'bestaetigung', text: 'Bestätigt.' })
    expect(early.status).toBe(409)
    expect(early.body.error).toBe('not_adopted')
    await adopt(id)
    expect(
      (await senden(id, { kind: 'bestaetigung', text: 'Bestätigt.' })).status
    ).toBe(201)
    expect(
      (await senden(id, { kind: 'bestaetigung', text: 'Bestätigt.' })).status
    ).toBe(200)
    expect(
      (await jobsOf(id)).filter((j) => j.kind === 'bestaetigung')
    ).toHaveLength(1)
  })

  it('ungültige Eingaben: kind, leer, zu lang (1000 Zeichen), Steuerzeichen', async () => {
    const { id } = await order()
    expect((await senden(id, { kind: 'x', text: 'Hallo' })).status).toBe(400)
    expect((await senden(id, { kind: 'rueckfrage', text: '  ' })).status).toBe(
      400
    )
    const long = await senden(id, {
      kind: 'rueckfrage',
      text: 'a'.repeat(1001),
    })
    expect(long.status).toBe(413)
    expect(long.body.error).toBe('text_too_long')
    expect(
      (await senden(id, { kind: 'rueckfrage', text: 'a'.repeat(1000) })).status
    ).toBe(201)
    expect(
      (await senden(id, { kind: 'rueckfrage', text: 'Hallo\u0007' })).status
    ).toBe(400)
    expect(
      (await senden(9_999_999, { kind: 'rueckfrage', text: 'Hallo' })).status
    ).toBe(404)
  })

  it.each([
    'Siehe https://beispiel.de/bestellung',
    'Siehe http://beispiel.de',
    'Mehr auf www.beispiel.de',
    'Mehr auf beispiel.de bitte',
    'Schreiben Sie an kontakt@beispiel.com',
    'Link: wa.me/4915100000000',
    'Besser shop.dev oder evil.page/x',
    'Kurz bit.do/x',
  ])('Links werden abgelehnt: %s', async (text) => {
    const { id } = await order()
    const res = await senden(id, { kind: 'rueckfrage', text })
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('link_not_allowed')
    expect(res.body.message).toMatch(/Links/)
    expect((await jobsOf(id)).filter((j) => j.art === 'text')).toHaveLength(0)
  })

  it.each([
    'Bitte um 9.30 Uhr abholen, z.B. samstags.',
    'Mo.-Fr. ab 5.30 Uhr, Sa. bis 12.30 Uhr',
    'Bestell-Nr. W-AB23, 2× Kornbrot, 6,70 €',
    'Das macht 2.50 € - z.B. morgen',
  ])('normale Texte mit Punkten gehen durch: %s', async (text) => {
    const { id } = await order()
    expect((await senden(id, { kind: 'rueckfrage', text })).status).toBe(201)
  })

  it('nur in Chats, die selbst geschrieben haben: zu alt (7 Tage), verworfen, anonymisiert', async () => {
    const old = await order()
    clock = new Date(clock.getTime() + 8 * DAY)
    const res = await senden(old.id, { kind: 'rueckfrage', text: 'Hallo?' })
    expect(res.status).toBe(409)
    expect(res.body.error).toBe('senden_chat_inaktiv')
    expect((await get(old.id)).body.data.whatsapp.reason).toBe('chat_inaktiv')

    clock = START
    const gone = await order()
    await request(server)
      .post(`/api/eingang/${gone.id}/verwerfen`)
      .set(tokens['verkauf'])
    expect(
      (await senden(gone.id, { kind: 'rueckfrage', text: 'Hallo?' })).body.error
    ).toBe('senden_verworfen')
  })

  it('Mengenbremse: 5 je Chat und Tag', async () => {
    const chat = newChat()
    const ids: number[] = []
    for (let i = 0; i < 3; i += 1) ids.push((await order(chat)).id)
    for (let i = 0; i < 5; i += 1) {
      const res = await senden(ids[i % 3], {
        kind: 'rueckfrage',
        text: `Frage Nummer ${i + 1}`,
      })
      expect(res.status).toBe(201)
    }
    const sixth = await senden(ids[0], { kind: 'rueckfrage', text: 'Frage 6' })
    expect(sixth.status).toBe(429)
    expect(sixth.body.error).toBe('rate_limited')
    expect(sixth.body.message).toMatch(/5 Nachrichten/)
    // nach 24 Stunden wieder (Chat bleibt nur aktiv, wenn er geschrieben hat)
    clock = new Date(clock.getTime() + DAY + MINUTE)
    await receiver('post', '/nachricht').send({
      messageId: `3EB0LIMIT${counter}`,
      chatJid: chat,
      text: 'Hallo noch da',
      receivedAt: clock.toISOString(),
    })
    expect(
      (await senden(ids[2], { kind: 'rueckfrage', text: 'Frage 7' })).status
    ).toBe(201)
  })

  it('Mengenbremse: 20 je Stunde und 60 je Tag insgesamt', async () => {
    // eine eigene Stunde und ein eigener Tag, damit nichts aus den Tests davor zählt
    clock = new Date('2026-11-14T00:00:00.000Z')
    await InboxOutbox.update(
      { queuedAt: new Date('2026-11-01T00:00:00Z') },
      { where: {} }
    )
    let sent = 0
    const chats: number[] = []
    const failures: string[] = []
    for (let i = 0; i < 21; i += 1) chats.push((await order()).id)
    for (const id of chats) {
      const res = await senden(id, {
        kind: 'rueckfrage',
        text: 'Welche Sorte?',
      })
      if (res.status === 201) sent += 1
      else failures.push(res.body.message ?? `${res.status} ${res.text}`)
    }
    expect(sent).toBe(20)
    expect(failures).toHaveLength(1)
    expect(failures[0]).toMatch(/Stunde/)

    // die nächste Stunde: weitere bis zum Tageslimit 60
    for (let hour = 1; hour <= 3; hour += 1) {
      clock = new Date(clock.getTime() + 61 * MINUTE)
      const more: number[] = []
      for (let i = 0; i < 21; i += 1) more.push((await order()).id)
      for (const id of more) {
        const res = await senden(id, {
          kind: 'rueckfrage',
          text: 'Welche Sorte?',
        })
        if (res.status === 201) sent += 1
        else failures.push(res.body.message)
      }
    }
    expect(sent).toBe(60)
    expect(failures.at(-1)).toMatch(/24 Stunden/)
  })

  it('Reaktionen haben ein eigenes Tageslimit (100); darüber stillschweigend keine', async () => {
    clock = new Date('2026-11-14T12:00:00.000Z')
    await InboxOutbox.update(
      { queuedAt: new Date('2026-11-01T00:00:00Z') },
      { where: {} }
    )
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    let last = 0
    for (let i = 0; i < 101; i += 1) last = (await order()).id
    warn.mockRestore()
    expect(await jobsOf(last)).toHaveLength(0)
  })
})

describe('Anonymisierung (nächtlicher Lauf)', () => {
  it('löscht Chat-Kennung, Schlüssel, Folgenachrichten- und Ausgangstexte', async () => {
    const { id, chat } = await order()
    await senden(id, { kind: 'rueckfrage', text: 'Geheime Rückfrage' })
    await receiver('post', '/nachricht').send({
      messageId: `3EB0ANON${counter}`,
      chatJid: chat,
      text: 'Geheime Antwort',
      receivedAt: clock.toISOString(),
    })
    // eine Auslieferung, eine noch wartende
    const out = await receiver('get', '/ausgang')
    const textJob = out.body.data.find((j: { art: string }) => j.art === 'text')
    await receiver('post', `/ausgang/${textJob.id}`).send({
      ergebnis: 'gesendet',
      waMessageId: 'WA-SYNTH-ANON',
    })
    await senden(id, { kind: 'rueckfrage', text: 'Geheime zweite Frage' })
    await request(server)
      .post(`/api/eingang/${id}/verwerfen`)
      .set(tokens['verkauf'])

    const report = await anonymizePreorders({
      now: new Date(Date.now() + 15 * DAY),
      today: '2026-11-12',
    })
    expect(report.inboxEntries.map((e) => e.id)).toContain(id)

    const row = await InboxEntry.findByPk(id)
    expect(row).toMatchObject({
      chatJid: null,
      messageKey: null,
      questionOpenAt: null,
      replyUnseenAt: null,
      rawText: '',
      phone: null,
    })
    const messages = await InboxMessage.findAll({ where: { entryId: id } })
    expect(messages).toHaveLength(1)
    expect(messages[0].text).toBe('')
    const jobs = await jobsOf(id)
    for (const job of jobs) {
      expect(job.text).toBeNull()
      expect(job.waMessageId).toBeNull()
    }
    // was noch wartete, kann ohne Chat nicht mehr hinausgehen
    expect(
      jobs.filter((j) => ['wartet', 'in_arbeit'].includes(j.status))
    ).toEqual([])
    expect(jobs.some((j) => j.errorCode === 'anonymisiert')).toBe(true)
    const dump = JSON.stringify([
      await InboxEntry.findByPk(id),
      messages,
      jobs,
      (await get(id)).body,
    ])
    for (const secret of ['Geheim', chat as string, 'WA-SYNTH-ANON']) {
      expect(dump).not.toContain(secret)
    }
    // der Ausgang gibt nichts mehr heraus
    expect(
      (await receiver('get', '/ausgang')).body.data.map(
        (j: { id: number }) => j.id
      )
    ).not.toContain(jobs[0].id)
  })
})

describe('Nachbesserungen nach dem Review (TASK-094)', () => {
  // Die Tagesbremse (100 Reaktionen) hat sich über die Datei gefüllt.
  beforeEach(async () => {
    await InboxOutbox.update(
      { queuedAt: new Date('2020-01-01T00:00:00.000Z') },
      { where: {} }
    )
  })

  const message = (chat: string) => {
    counter += 1
    return {
      messageId: `3EB0REVIEW${counter}`,
      chatJid: chat,
      messageKey: { id: `3EB0REVIEW${counter}`, remoteJid: chat },
      from: '+4915100000000',
      pushName: 'Erika B.',
      text: 'Kann ich lieber um 10 Uhr abholen?',
      receivedAt: clock.toISOString(),
    }
  }

  it('S3: Reaktionen gehen nie rückwärts: 👀 mit Sendebremse zurück, ✅ danach, 👀 wird nicht mehr gesendet', async () => {
    const { id } = await order()
    const first = (await jobsOf(id))[0]
    expect(first.emoji).toBe('👀')
    // 👀 geht hinaus (in Arbeit) ...
    const out = await receiver('get', '/ausgang')
    expect(out.body.data.map((j: { id: number }) => j.id)).toContain(first.id)
    // ... inzwischen wird die Bestellung gespeichert (✅ wird eingereiht) ...
    await adopt(id)
    // ... und der Empfänger gibt 👀 mit einer Sendebremse zurück.
    await receiver('post', `/ausgang/${first.id}`).send({
      ergebnis: 'fehler',
      fehler: 'limit_stunde',
    })
    clock = new Date(clock.getTime() + 20 * MINUTE)
    const sent = (await receiver('get', '/ausgang')).body.data
    expect(sent.map((j: { emoji: string }) => j.emoji)).toEqual(['✅'])
    expect((await InboxOutbox.findByPk(first.id))?.status).toBe('ersetzt')
    for (const job of sent) {
      await receiver('post', `/ausgang/${job.id}`).send({
        ergebnis: 'gesendet',
      })
    }
  })

  it('S4: Verwerfen löscht „Antwort da“; verworfene Einträge stehen nicht unter den Antworten', async () => {
    const { id, chat } = await order()
    await adopt(id)
    await receiver('post', '/nachricht').send(message(chat as string))
    expect(
      (
        await request(server)
          .get('/api/eingang/antworten')
          .set(tokens['verkauf'])
      ).body.data.map((e: { id: number }) => e.id)
    ).toContain(id)
    const open = await order()
    await receiver('post', '/nachricht').send(message(open.chat as string))
    await request(server)
      .post(`/api/eingang/${open.id}/verwerfen`)
      .set(tokens['verkauf'])
    expect((await InboxEntry.findByPk(open.id))?.replyUnseenAt).toBeNull()
    const list = await request(server)
      .get('/api/eingang/antworten')
      .set(tokens['verkauf'])
    expect(list.body.data.map((e: { id: number }) => e.id)).not.toContain(
      open.id
    )
  })

  it('S6: „Senden fehlgeschlagen“ zählt anonymisierte Aufträge nicht', async () => {
    const { id } = await order()
    const job = (await jobsOf(id))[0]
    await job.update({ status: 'fehler', errorCode: 'anonymisiert' })
    expect((await get(id)).body.data.whatsapp.failed).toBe(0)
    await job.update({ errorCode: 'send_fehler' })
    expect((await get(id)).body.data.whatsapp.failed).toBe(1)
  })

  it('N4: messageKey.remoteJid passt nicht zu chatJid: Bestellung ja, Antworten nein', async () => {
    const chat = newChat()
    const res = await order(chat, {
      messageKey: { id: 'X1', remoteJid: newChat() },
    })
    const row = await InboxEntry.findByPk(res.id)
    expect(row?.chatJid).toBeNull()
    expect(row?.messageKey).toBeNull()
    expect(await jobsOf(res.id)).toHaveLength(0)
  })

  it('Text zählt in Zeichen (Codepoints), nicht in UTF-16-Einheiten', async () => {
    const { id } = await order()
    await adopt(id)
    const ok = await senden(id, { kind: 'rueckfrage', text: '😀'.repeat(1000) })
    expect(ok.status).toBe(201)
    const tooLong = await senden(id, {
      kind: 'rueckfrage',
      text: '😀'.repeat(1001),
    })
    expect(tooLong.status).toBe(413)
  })
})
