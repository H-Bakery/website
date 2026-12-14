/**
 * TASK-093 WhatsApp-Eingang auf der echten API: Empfänger-Endpunkt (Token,
 * Idempotenz, 422 ohne Speicherung, Duplikate), Liste/Verwerfen/Übernehmen,
 * `POST /api/preorders` mit `inboxId`, Rollen, Audit ohne Personendaten und die
 * Anonymisierung. Synthetischer Katalog, erfundene Kundschaft und Nummern.
 */
import request from 'supertest'

import { AuditLog, InboxEntry, Preorder } from '../../src/models'
import { anonymizePreorders } from '../../src/services/preorders-maintenance'
import { bearer, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'
import { makeProductsDir, removeTempDirs } from '../helpers/hqProducts'

const TOKEN = 'test-eingang-token-0123456789abcdef'
const NOW = new Date('2026-11-12T09:00:00.000Z') // Donnerstag
const SATURDAY = '2026-11-21'

let api: TestApp
const tokens: Record<string, Record<string, string>> = {}

const variantsForProduct = (id: string) =>
  id === 'mustersemmel'
    ? { itemId: 'semmel-gefuellt', variants: ['nuss', 'schoko'] }
    : null
const variantsMap = () => ({ mustersemmel: ['nuss', 'schoko'] })

beforeAll(async () => {
  const productsDir = makeProductsDir()
  api = await createTestApp({
    app: {
      hqProducts: { productsDir, writeDir: null },
      preorders: {
        productsDir,
        variantsForProduct,
        variantsMap,
        now: () => NOW,
      },
      eingang: { token: TOKEN },
    },
  })
  for (const role of ['inhaber', 'verkauf', 'backstube', 'fahrer'] as const) {
    tokens[role] = bearer(await sessionFor(api.app, `test.${role}`, role))
  }
})

afterAll(async () => {
  await api.close()
  removeTempDirs()
})

let counter = 0
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
/** Drei Zeichen aus dem Alphabet der Bestell-Nr. (ohne 0, 1, I, O). */
const code = (n: number) =>
  [n >> 10, n >> 5, n].map((v) => ALPHABET[v % 32]).join('')
/** Eine Warenkorb-Nachricht im festen Format (erfundene Kundschaft). */
function message(
  extra: {
    reference?: string
    items?: string[]
    name?: string
    day?: string
  } = {}
) {
  counter += 1
  const reference = extra.reference ?? `W-T${code(counter)}`
  return {
    reference,
    text: [
      'Hallo, ich möchte vorbestellen:',
      '',
      ...(extra.items ?? ['2× Kornbrot 500g', '3× Musterweck']),
      '',
      `Abholung: Samstag, ${extra.day ?? '21.11.2026'}, 09:30 Uhr`,
      'Abholort: Laden',
      `Name: ${extra.name ?? 'Erika Beispielfrau'}`,
      'Anmerkung: bitte geschnitten',
      '',
      'Summe ca. 6,70 € (bezahlt wird bei Abholung)',
      `Bestell-Nr. ${reference}`,
    ].join('\n'),
  }
}

function body(
  msg: { text: string },
  extra: Record<string, unknown> = {}
): Record<string, unknown> {
  counter += 1
  return {
    messageId: `3EB0SYNTHETIC${counter}`,
    from: '+4915100000000',
    pushName: 'Erika B.',
    text: msg.text,
    receivedAt: '2026-11-12T08:55:00.000Z',
    ...extra,
  }
}

const ingest = (payload: unknown, auth: string | null = `Bearer ${TOKEN}`) => {
  const req = request(api.app).post('/api/eingang/whatsapp')
  return (auth ? req.set('Authorization', auth) : req).send(payload as object)
}

describe('POST /api/eingang/whatsapp - Token', () => {
  it('ohne Authorization-Kopf: 401', async () => {
    const res = await ingest(body(message()), null)
    expect(res.status).toBe(401)
    expect(res.body).toMatchObject({ success: false, error: 'unauthorized' })
  })

  it('mit falschem Token (auch gleich lang, auch Präfix): 401', async () => {
    for (const wrong of [
      'x'.repeat(TOKEN.length),
      TOKEN.slice(0, -1),
      `${TOKEN}x`,
      '',
    ]) {
      const res = await ingest(body(message()), `Bearer ${wrong}`)
      expect(res.status).toBe(401)
    }
    expect(await InboxEntry.count()).toBe(0)
  })

  it('ein Sitzungs-Token reicht nicht, das Eingangs-Token ersetzt keine Sitzung', async () => {
    expect(
      (await ingest(body(message()), tokens['inhaber']['Authorization'])).status
    ).toBe(401)
    await request(api.app)
      .get('/api/eingang')
      .set('Authorization', `Bearer ${TOKEN}`)
      .expect(401)
  })

  it('ohne eingerichtetes Token: 503 not_configured', async () => {
    const off = await createTestAppWithToken('')
    const res = await request(off.app)
      .post('/api/eingang/whatsapp')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send(body(message()))
    expect(res.status).toBe(503)
    expect(res.body).toMatchObject({ success: false, error: 'not_configured' })
  })
})

describe('POST /api/eingang/whatsapp - zu kurzes Token', () => {
  it('Token unter 32 Zeichen gilt als nicht eingerichtet: 503, Warnung ohne das Token', async () => {
    const short = 'zu-kurz-0123456789'
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const off = await createTestAppWithToken(short)
      for (let i = 0; i < 2; i += 1) {
        const res = await request(off.app)
          .post('/api/eingang/whatsapp')
          .set('Authorization', `Bearer ${short}`)
          .send(body(message()))
        expect(res.status).toBe(503)
        expect(res.body).toMatchObject({ error: 'not_configured' })
      }
      expect(warn).toHaveBeenCalledTimes(1)
      expect(JSON.stringify(warn.mock.calls)).not.toContain(short)
      expect(JSON.stringify(warn.mock.calls)).toContain('32')
    } finally {
      warn.mockRestore()
    }
  })
})

describe('POST /api/eingang/whatsapp - annehmen', () => {
  it('legt einen Eintrag an: 201 { id, status: neu }', async () => {
    const res = await ingest(body(message({ reference: 'W-AAAA' })))
    expect(res.status).toBe(201)
    expect(res.body).toEqual({
      success: true,
      data: { id: expect.any(Number), status: 'neu' },
    })
    const row = await InboxEntry.findByPk(res.body.data.id)
    expect(row).toMatchObject({
      source: 'whatsapp',
      reference: 'W-AAAA',
      phone: '+4915100000000',
      pushName: 'Erika B.',
      status: 'neu',
      preorderId: null,
    })
    expect(row?.rawText).toContain('Bestell-Nr. W-AAAA')
  })

  it('dieselbe messageId noch einmal: 200 mit demselben Eintrag, kein zweiter', async () => {
    const payload = body(message({ reference: 'W-BBBB' }))
    const first = await ingest(payload)
    const again = await ingest(payload)
    expect(first.status).toBe(201)
    expect(again.status).toBe(200)
    expect(again.body.data).toEqual(first.body.data)
    expect(await InboxEntry.count({ where: { reference: 'W-BBBB' } })).toBe(1)
  })

  it('dieselbe Bestell-Nr. von derselben Nummer (neue Nachricht): Duplikat, 200, nur ein Eintrag', async () => {
    const msg = message({ reference: 'W-CCCC' })
    const first = await ingest(body(msg))
    const dup = await ingest(body(msg))
    expect(dup.status).toBe(200)
    expect(dup.body.data.id).toBe(first.body.data.id)
    expect(await InboxEntry.count({ where: { reference: 'W-CCCC' } })).toBe(1)
    // eine andere Nummer mit derselben Nr. ist ein eigener Eintrag
    const other = await ingest(body(msg, { from: '+4915100000001' }))
    expect(other.status).toBe(201)
    expect(await InboxEntry.count({ where: { reference: 'W-CCCC' } })).toBe(2)
  })

  it('Kopfzeile + Bestell-Nr., Rest unlesbar: gespeichert und zur Prüfung markiert (kein 422)', async () => {
    const res = await ingest(
      body({
        text: '> *Hallo, ich möchte vorbestellen*\nirgendwas Wirres\nAbholung: demnächst\nBestellnr w-zzz9 Danke!',
      })
    )
    expect(res.status).toBe(201)
    const entry = await request(api.app)
      .get(`/api/eingang/${res.body.data.id}`)
      .set(tokens['verkauf'])
    expect(entry.body.data).toMatchObject({
      reference: 'W-ZZZ9',
      attention: true,
      order: { pickupDate: null },
    })
  })

  it('nimmt `from: null` und fehlenden pushName an', async () => {
    const payload = body(message({ reference: 'W-DDDD' }), { from: null })
    delete payload['pushName']
    const res = await ingest(payload)
    expect(res.status).toBe(201)
    expect(await InboxEntry.findByPk(res.body.data.id)).toMatchObject({
      phone: null,
      pushName: null,
    })
  })

  it('Gruß oder Zitat vor der Kopfzeile: gespeichert, zur Prüfung markiert (kein 422)', async () => {
    for (const prefix of ['Guten Tag!\n', '> Antwort auf eure Frage\n\n']) {
      const msg = message()
      const res = await ingest(
        body({ text: prefix + msg.text }, { messageId: `GREET${counter}` })
      )
      expect(res.status).toBe(201)
      const stored = await request(api.app)
        .get(`/api/eingang/${res.body.data.id}`)
        .set(tokens['verkauf'])
      expect(stored.body.data).toMatchObject({
        reference: msg.reference,
        attention: true,
        order: { items: expect.any(Array) },
      })
      expect(stored.body.data.order.items).toHaveLength(2)
      expect(stored.body.data.order.unparsed.length).toBe(1)
    }
  })

  it('ohne Absendernummer: gleiche Bestell-Nr. in einer neuen Nachricht ist kein „Zwilling“', async () => {
    const msg = message()
    const first = await ingest(body(msg, { from: null }))
    const second = await ingest(body(msg, { from: null }))
    expect(first.status).toBe(201)
    expect(second.status).toBe(201)
    expect(second.body.data.id).not.toBe(first.body.data.id)
  })

  it('Datenbankfehler beim Anlegen: 500 ohne Kundendaten im Log', async () => {
    const msg = message({ name: 'Zora Geheimname' })
    const payload = body(msg, { from: '+4915100000042', pushName: 'Zora G.' })
    const secret = new Error('SQLITE_ERROR: boom') as Error & {
      sql?: string
      parameters?: unknown
      original?: unknown
    }
    secret.name = 'SequelizeDatabaseError'
    secret.sql = 'INSERT INTO eingang_entries (raw_text, phone) VALUES (?, ?)'
    secret.parameters = [msg.text, '+4915100000042', 'Zora G.']
    secret.original = { code: 'SQLITE_ERROR' }
    const create = jest
      .spyOn(InboxEntry, 'create')
      .mockRejectedValueOnce(secret)
    const error = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined)
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const before = await InboxEntry.count()
      const res = await ingest(payload)
      expect(res.status).toBe(500)
      expect(res.body).toMatchObject({
        success: false,
        error: 'internal_error',
      })
      expect(await InboxEntry.count()).toBe(before)
      const logged = JSON.stringify([
        error.mock.calls,
        log.mock.calls,
        warn.mock.calls,
      ])
      expect(error).toHaveBeenCalled()
      expect(logged).toContain('SequelizeDatabaseError')
      for (const forbidden of [
        'Zora',
        '+4915100000042',
        'Beispielfrau',
        'Weck',
        'INSERT',
        msg.reference,
      ]) {
        expect(logged).not.toContain(forbidden)
      }
      expect(JSON.stringify(res.body)).not.toContain('Zora')
    } finally {
      create.mockRestore()
      error.mockRestore()
      log.mockRestore()
      warn.mockRestore()
    }
  })

  it('kein Warenkorb-Format: 422 not_an_order und NICHTS gespeichert', async () => {
    const before = await InboxEntry.count()
    const auditBefore = await AuditLog.count({ where: { entity: 'eingang' } })
    for (const text of [
      '2 Weck für Samstag, danke',
      'Hallo, ich möchte vorbestellen:\n2× Musterweck',
      message().text.replace(/Bestell-Nr\. .*/, ''),
    ]) {
      const res = await ingest(body({ text }))
      expect(res.status).toBe(422)
      expect(res.body).toMatchObject({ success: false, error: 'not_an_order' })
    }
    expect(await InboxEntry.count()).toBe(before)
    expect(await AuditLog.count({ where: { entity: 'eingang' } })).toBe(
      auditBefore
    )
    // auch der Text taucht nirgends auf
    const dump = JSON.stringify(
      await AuditLog.findAll({ where: { entity: 'eingang' } })
    )
    expect(dump).not.toContain('Weck für Samstag')
  })

  it.each([
    ['kein Objekt', 'text'],
    ['ohne messageId', { text: 'x', receivedAt: '2026-11-12T08:00:00Z' }],
    [
      'messageId keine Zeichenkette',
      { messageId: 5, text: 'x', receivedAt: '2026-11-12T08:00:00Z' },
    ],
    [
      'ohne text',
      { messageId: 'abc', from: null, receivedAt: '2026-11-12T08:00:00Z' },
    ],
    [
      'receivedAt unlesbar',
      { messageId: 'abc', from: null, text: 'x', receivedAt: 'gestern' },
    ],
    [
      'from keine Nummer',
      {
        messageId: 'abc',
        from: 'Erika',
        text: 'x',
        receivedAt: '2026-11-12T08:00:00Z',
      },
    ],
    [
      'pushName kein Text',
      {
        messageId: 'abc',
        from: null,
        pushName: 7,
        text: 'x',
        receivedAt: '2026-11-12T08:00:00Z',
      },
    ],
  ])('fehlerhafter Body (%s): 400 invalid_body', async (_label, payload) => {
    const res = await ingest(payload)
    expect(res.status).toBe(400)
    expect(res.body).toMatchObject({ success: false, error: 'invalid_body' })
    expect(typeof res.body.message).toBe('string')
  })

  it('kaputtes JSON: 400', async () => {
    const res = await request(api.app)
      .post('/api/eingang/whatsapp')
      .set('Authorization', `Bearer ${TOKEN}`)
      .set('Content-Type', 'application/json')
      .send('{"messageId": ')
    expect(res.status).toBe(400)
  })

  it('Text über 8 KB: 413, nichts gespeichert', async () => {
    const before = await InboxEntry.count()
    const big = message().text + '\n' + 'ä'.repeat(5000)
    const res = await ingest(body({ text: big }))
    expect(res.status).toBe(413)
    expect(res.body).toMatchObject({
      success: false,
      error: 'payload_too_large',
    })
    expect(await InboxEntry.count()).toBe(before)
  })

  it('schreibt ein Audit ohne Name, Nummer und Text', async () => {
    const res = await ingest(
      body(message({ reference: 'W-EEEE', name: 'Zacharias Beispielmann' }))
    )
    const rows = await AuditLog.findAll({
      where: { entity: 'eingang', entityId: String(res.body.data.id) },
    })
    expect(rows).toHaveLength(1)
    const dump = JSON.stringify(rows)
    expect(dump).toContain('W-EEEE')
    for (const secret of [
      'Zacharias',
      '4915100000000',
      'Beispielmann',
      'Kornbrot',
    ]) {
      expect(dump).not.toContain(secret)
    }
  })

  it('legt keine Vorbestellung an und verändert keine Summe', async () => {
    const before = await Preorder.count()
    await ingest(body(message()))
    expect(await Preorder.count()).toBe(before)
    const sums = await request(api.app)
      .get(`/api/preorders/sums?date=${SATURDAY}`)
      .set(tokens['verkauf'])
    expect(sums.body.data.preorderCount).toBe(
      (await Preorder.count({ where: { pickupDate: SATURDAY } })) || 0
    )
  })
})

describe('Eingang lesen, verwerfen, übernehmen', () => {
  const list = (status?: string, role = 'verkauf') =>
    request(api.app)
      .get(`/api/eingang${status ? `?status=${status}` : ''}`)
      .set(tokens[role])

  it('Liste und Einzelabruf mit Abgleich gegen den Katalog', async () => {
    const created = await ingest(
      body(
        message({
          reference: 'W-FFFF',
          items: [
            '2× Kornbrot 500g',
            '1× Mustersemmel – Nuss',
            '1× Mustersemmel',
            '4× Unbekanntes Gebäck',
          ],
        })
      )
    )
    const res = await request(api.app)
      .get(`/api/eingang/${created.body.data.id}`)
      .set(tokens['verkauf'])
      .expect(200)
    const entry = res.body.data
    expect(entry).toMatchObject({
      reference: 'W-FFFF',
      status: 'neu',
      phone: '+4915100000000',
      attention: true,
      order: {
        pickupDate: SATURDAY,
        pickupTime: '09:30',
        name: 'Erika Beispielfrau',
        note: 'bitte geschnitten',
        estimate: 6.7,
      },
    })
    expect(entry.order.items.map((i: any) => i.match)).toEqual([
      expect.objectContaining({
        status: 'matched',
        productId: 'kornbrot-500g',
        variant: '',
      }),
      expect.objectContaining({
        status: 'matched',
        productId: 'mustersemmel',
        variant: 'nuss',
      }),
      expect.objectContaining({
        status: 'variant_open',
        productId: 'mustersemmel',
      }),
      { status: 'unmatched', reason: 'unknown' },
    ])
    const listed = await list('neu').expect(200)
    expect(listed.body.count).toBe(listed.body.data.length)
    expect(
      listed.body.data.some((e: { id: number }) => e.id === entry.id)
    ).toBe(true)
  })

  it('Rollen: verkauf und inhaber lesen, backstube und fahrer nicht; ohne Sitzung 401', async () => {
    expect((await list('neu', 'verkauf')).status).toBe(200)
    expect((await list('neu', 'inhaber')).status).toBe(200)
    expect((await list('neu', 'backstube')).status).toBe(403)
    expect((await list('neu', 'fahrer')).status).toBe(403)
    await request(api.app).get('/api/eingang').expect(401)
    const created = await ingest(body(message()))
    const id = created.body.data.id
    for (const role of ['backstube', 'fahrer']) {
      await request(api.app)
        .post(`/api/eingang/${id}/verwerfen`)
        .set(tokens[role])
        .expect(403)
      await request(api.app)
        .get(`/api/eingang/${id}`)
        .set(tokens[role])
        .expect(403)
    }
  })

  it('ungültiger Status und unbekannte Nummer', async () => {
    expect((await list('egal')).status).toBe(400)
    await request(api.app)
      .get('/api/eingang/999999')
      .set(tokens['verkauf'])
      .expect(404)
    await request(api.app)
      .get('/api/eingang/abc')
      .set(tokens['verkauf'])
      .expect(404)
  })

  it('Verwerfen: neu → verworfen, weg aus „neu“, wiederholbar, mit Audit', async () => {
    const created = await ingest(body(message({ reference: 'W-GGGG' })))
    const id = created.body.data.id
    const res = await request(api.app)
      .post(`/api/eingang/${id}/verwerfen`)
      .set(tokens['verkauf'])
      .expect(200)
    expect(res.body.data).toMatchObject({
      status: 'verworfen',
      handledBy: expect.any(Number),
    })
    await request(api.app)
      .post(`/api/eingang/${id}/verwerfen`)
      .set(tokens['verkauf'])
      .expect(200)
    const open = await list('neu')
    expect(open.body.data.map((e: { id: number }) => e.id)).not.toContain(id)
    const audit = await AuditLog.findAll({
      where: { entity: 'eingang', entityId: String(id), action: 'discard' },
    })
    expect(audit).toHaveLength(1)
  })

  async function save(extra: Record<string, unknown>, role = 'verkauf') {
    return request(api.app)
      .post('/api/preorders')
      .set(tokens[role])
      .send({
        channel: 'whatsapp',
        customerName: 'Erika Beispielfrau',
        customerPhone: '+4915100000000',
        pickupDate: SATURDAY,
        pickupTime: '09:30',
        items: [{ productId: 'kornbrot-500g', quantity: 2 }],
        ...extra,
      })
  }

  it('Speichern mit inboxId: genau eine Vorbestellung, Eintrag uebernommen + preorderId, Audit', async () => {
    const created = await ingest(body(message({ reference: 'W-HHHH' })))
    const id = created.body.data.id
    const preordersBefore = await Preorder.count()
    const saved = await save({ inboxId: id })
    expect(saved.status).toBe(201)
    expect(await Preorder.count()).toBe(preordersBefore + 1)
    const entry = await request(api.app)
      .get(`/api/eingang/${id}`)
      .set(tokens['verkauf'])
    expect(entry.body.data).toMatchObject({
      status: 'uebernommen',
      preorderId: saved.body.data.id,
    })
    const open = await list('neu')
    expect(open.body.data.map((e: { id: number }) => e.id)).not.toContain(id)
    const rows = await AuditLog.findAll({
      where: { entity: 'eingang', entityId: String(id), action: 'adopt' },
    })
    expect(rows).toHaveLength(1)
    expect(JSON.stringify(rows)).not.toContain('Beispielfrau')
  })

  it('ein zweites Speichern desselben Eintrags (neue requestId) ist 409 und legt nichts an', async () => {
    const created = await ingest(body(message({ reference: 'W-YYYY' })))
    const id = created.body.data.id
    expect(
      (await save({ inboxId: id, requestId: 'req-eingang-0001' })).status
    ).toBe(201)
    const before = await Preorder.count()
    const again = await save({ inboxId: id, requestId: 'req-eingang-0002' })
    expect(again.status).toBe(409)
    expect(again.body).toMatchObject({
      success: false,
      error: 'inbox_already_handled',
    })
    expect(await Preorder.count()).toBe(before)
  })

  it('Wiederholen mit derselben requestId liefert die Bestellung (200), nicht mehr', async () => {
    const created = await ingest(body(message({ reference: 'W-JJJJ' })))
    const id = created.body.data.id
    const first = await save({ inboxId: id, requestId: 'req-eingang-0003' })
    const before = await Preorder.count()
    const retry = await save({ inboxId: id, requestId: 'req-eingang-0003' })
    expect(first.status).toBe(201)
    expect(retry.status).toBe(200)
    expect(retry.body.data.id).toBe(first.body.data.id)
    expect(await Preorder.count()).toBe(before)
  })

  it('verworfener oder unbekannter Eintrag: kein Speichern', async () => {
    const created = await ingest(body(message({ reference: 'W-KKKK' })))
    const id = created.body.data.id
    await request(api.app)
      .post(`/api/eingang/${id}/verwerfen`)
      .set(tokens['verkauf'])
      .expect(200)
    const before = await Preorder.count()
    expect((await save({ inboxId: id })).status).toBe(409)
    const unknown = await save({ inboxId: 987654 })
    expect(unknown.status).toBe(404)
    expect(unknown.body.error).toBe('inbox_not_found')
    expect((await save({ inboxId: 'x' })).body.error).toBe('invalid_inbox_id')
    expect((await save({ inboxId: 0 })).status).toBe(400)
    expect(await Preorder.count()).toBe(before)
  })

  it('ein Fehler beim Speichern lässt den Eintrag offen (eine Transaktion)', async () => {
    const created = await ingest(body(message({ reference: 'W-LLLL' })))
    const id = created.body.data.id
    const bad = await save({
      inboxId: id,
      items: [{ productId: 'gibt-es-nicht', quantity: 1 }],
    })
    expect(bad.status).toBe(400)
    expect((await InboxEntry.findByPk(id))?.status).toBe('neu')
  })

  it('POST /:id/uebernommen: setzt uebernommen + preorderId, wiederholbar, sonst 409', async () => {
    const created = await ingest(body(message({ reference: 'W-MMMM' })))
    const id = created.body.data.id
    const preorder = await save({})
    const pid = preorder.body.data.id
    const res = await request(api.app)
      .post(`/api/eingang/${id}/uebernommen`)
      .set(tokens['verkauf'])
      .send({ preorderId: pid })
    expect(res.status).toBe(200)
    expect(res.body.data).toMatchObject({
      status: 'uebernommen',
      preorderId: pid,
    })
    await request(api.app)
      .post(`/api/eingang/${id}/uebernommen`)
      .set(tokens['verkauf'])
      .send({ preorderId: pid })
      .expect(200)
    const other = await save({})
    await request(api.app)
      .post(`/api/eingang/${id}/uebernommen`)
      .set(tokens['verkauf'])
      .send({ preorderId: other.body.data.id })
      .expect(409)
    await request(api.app)
      .post(`/api/eingang/${id}/verwerfen`)
      .set(tokens['verkauf'])
      .expect(409)
    // ungültig / unbekannt
    const fresh = await ingest(body(message({ reference: 'W-NNNN' })))
    for (const [payload, status] of [
      [{}, 400],
      [{ preorderId: 'x' }, 400],
      [{ preorderId: 999999 }, 404],
    ] as const) {
      await request(api.app)
        .post(`/api/eingang/${fresh.body.data.id}/uebernommen`)
        .set(tokens['verkauf'])
        .send(payload)
        .expect(status)
    }
  })

  it('ein offener Eintrag zählt in keiner Vorbestell-Auswertung', async () => {
    const day = '2026-11-28'
    const sumsBefore = await request(api.app)
      .get(`/api/preorders/sums?date=${day}`)
      .set(tokens['verkauf'])
    await ingest(body(message({ reference: 'W-ZZZZ', day: '28.11.2026' })))
    const sumsAfter = await request(api.app)
      .get(`/api/preorders/sums?date=${day}`)
      .set(tokens['verkauf'])
    expect(sumsAfter.body).toEqual(sumsBefore.body)
    const listed = await request(api.app)
      .get(`/api/preorders?date=${day}`)
      .set(tokens['verkauf'])
    expect(listed.body.data).toEqual([])
  })
})

describe('Anonymisierung', () => {
  const DAY = 24 * 60 * 60 * 1000

  it('erledigte Einträge nach 14 Tagen, offene nach 30 - mit dem nächtlichen Lauf', async () => {
    const done = (await ingest(body(message({ reference: 'W-PPPP' })))).body
      .data.id
    const open = (await ingest(body(message({ reference: 'W-QQQQ' })))).body
      .data.id
    const recent = (await ingest(body(message({ reference: 'W-RRRR' })))).body
      .data.id
    await request(api.app)
      .post(`/api/eingang/${done}/verwerfen`)
      .set(tokens['verkauf'])
      .expect(200)
    const now = new Date()

    // 13 Tage nach Erledigung / 29 Tage nach Eingang: noch nichts
    let report = await anonymizePreorders({
      now: new Date(now.getTime() + 13 * DAY),
      today: '2026-11-12',
    })
    expect(
      report.inboxEntries.filter((e) => [done, open].includes(e.id))
    ).toEqual([])
    // 15 Tage: der erledigte
    report = await anonymizePreorders({
      now: new Date(now.getTime() + 15 * DAY),
      today: '2026-11-12',
    })
    expect(report.inboxEntries.map((e) => e.id)).toContain(done)
    expect(report.inboxEntries.map((e) => e.id)).not.toContain(open)
    const row = await InboxEntry.findByPk(done)
    expect(row).toMatchObject({
      rawText: '',
      phone: null,
      pushName: null,
      parsed: null,
      status: 'verworfen',
      reference: 'W-PPPP',
    })
    expect(row?.anonymizedAt).not.toBeNull()
    // 31 Tage: auch die offenen; sie gelten danach als verworfen
    report = await anonymizePreorders({
      now: new Date(now.getTime() + 31 * DAY),
      today: '2026-11-12',
    })
    expect(report.inboxEntries.map((e) => e.id)).toEqual(
      expect.arrayContaining([open, recent])
    )
    const expired = await InboxEntry.findByPk(open)
    expect(expired).toMatchObject({
      status: 'verworfen',
      rawText: '',
      phone: null,
    })
    expect(await InboxEntry.findByPk(recent)).toMatchObject({
      status: 'verworfen',
      parsed: null,
    })
    // ein zweiter Lauf findet nichts mehr, die Einträge sind weg aus „neu“
    report = await anonymizePreorders({
      now: new Date(now.getTime() + 32 * DAY),
      today: '2026-11-12',
    })
    expect(report.inboxEntries).toEqual([])
    const asked = await request(api.app)
      .get(`/api/eingang/${open}`)
      .set(tokens['verkauf'])
    expect(asked.body.data).toMatchObject({
      order: null,
      phone: null,
      rawText: '',
      attention: false,
    })
    // Audit enthält keine Personendaten
    const dump = JSON.stringify(
      await AuditLog.findAll({ where: { entity: 'eingang' } })
    )
    expect(dump).not.toContain('Beispielfrau')
  })

  it('eine später erneut zugestellte Nachricht (gleiche messageId) legt nichts Neues an', async () => {
    const payload = body(message({ reference: 'W-SSSS' }))
    const first = await ingest(payload)
    const now = new Date()
    await anonymizePreorders({
      now: new Date(now.getTime() + 40 * DAY),
      today: '2026-11-12',
    })
    const before = await InboxEntry.count()
    const again = await ingest(payload)
    expect(again.status).toBe(200)
    expect(again.body.data.id).toBe(first.body.data.id)
    expect(await InboxEntry.count()).toBe(before)
  })
})

/** Eine zweite App mit eigenem Token (leer = nicht eingerichtet). */
async function createTestAppWithToken(token: string) {
  // Die Modelle sind Singletons (siehe createTestApp): nur ein zweites
  // Express-App-Objekt auf derselben Datenbank, kein zweiter Testlauf.
  const { createApp } = await import('../../src/app')
  return {
    app: createApp({
      logRequests: false,
      sequelize: api.sequelize,
      eingang: { token },
      hq: { log: { log() {}, warn() {}, error() {} } },
    }),
  }
}
