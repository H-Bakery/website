/**
 * TASK-111 T2: `/api/sync/v1/*` auf der VM - Signatur vor Körper, signierte
 * Antworten, Abholen und Quittieren, Status-Push mit Abweichungen, Medien,
 * Löschfristen, keine Verbindung nach außen. Synthetische Daten.
 */
import * as http from 'http'
import * as net from 'net'
import { AddressInfo } from 'net'
import request from 'supertest'

import { Box, bereit, createVmTest, VmTest } from '../helpers/vmApp'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const sync = require('../../src/services/extern-sync.core')
// eslint-disable-next-line @typescript-eslint/no-var-requires
const crypto = require('crypto')

let t: VmTest
beforeEach(async () => {
  t = await createVmTest()
})
afterEach(async () => {
  await t.close()
})

const LEER = { karten: [] as unknown[] }
const zustand = { stempel: [], eingeloest: [], verlauf: [] }

async function kunde() {
  const res = await request(t.server).post('/api/extern/kunde/karte').send({})
  return res.body.data as {
    kartennummer: string
    geheimnis: string
    sitzung: { token: string }
  }
}
async function bestelle(token: string, id = 'abcdefghij') {
  const res = await request(t.server)
    .post('/api/extern/kunde/bestellungen')
    .set('Authorization', `Bearer ${token}`)
    .send({
      bestellId: id,
      positionen: [{ produktId: 'p-roggen', menge: 1 }],
      abholtag: '2027-03-03',
      abholzeit: '08:30',
      name: 'Erika Beispiel',
      telefon: '0681 000000',
      anmerkung: 'Hinterlegt',
    })
  expect(res.status).toBe(201)
}

describe('Anmeldung der Box (vor dem Körper)', () => {
  it('antwortet 401 ohne Grund bei fehlenden, falschen, alten und doppelten Kopfzeilen', async () => {
    const jetzt = Math.floor(t.clock.now.getTime() / 1000)
    const faelle: Array<
      () => Promise<{ status: number; body: any; signed: boolean }>
    > = [
      () =>
        request(t.server)
          .post('/api/sync/v1/hallo')
          .send({})
          .then((r) => ({ status: r.status, body: r.body, signed: false })),
      () => t.box.call('POST', '/api/sync/v1/hallo', {}, { zeit: jetzt - 400 }),
      () => t.box.call('POST', '/api/sync/v1/hallo', {}, { zeit: jetzt + 400 }),
      async () => {
        // Signatur eines fremden Schlüssels
        const fremd = new Box(
          () => t,
          crypto.generateKeyPairSync('ed25519').privateKey
        )
        return fremd.call('POST', '/api/sync/v1/hallo', {})
      },
    ]
    for (const fall of faelle) {
      const r = await fall()
      expect(r.status).toBe(401)
      expect(r.body).toEqual({
        success: false,
        error: 'unauthorized',
        message: expect.any(String),
      })
      // mit lesbarer Nonce ist auch das 401 signiert, ohne Kopfzeilen nicht
      expect(r.signed).toBe(fall !== faelle[0])
    }
    // Nonce doppelt: die zweite Anfrage mit derselben Nonce scheitert
    const nonce = crypto.randomBytes(16).toString('base64url')
    const erstes = await t.box.call('POST', '/api/sync/v1/hallo', {}, { nonce })
    expect(erstes.status).toBe(200)
    const doppelt = await t.box.call(
      'POST',
      '/api/sync/v1/hallo',
      {},
      { nonce }
    )
    expect(doppelt.status).toBe(401)
    expect(doppelt.signed).toBe(true)
    const h = await t.box.hallo()
    // gemeldet wird nur, was seit dem letzten hallo dazukam (4 Fälle vorher, 1 Doppel danach)
    expect(erstes.body.ereignisse.signatur_abgewiesen).toBe(4)
    expect(h.body.ereignisse.signatur_abgewiesen).toBe(1)
  })

  it('liest bei falscher Signatur keinen Körper (angekündigter Körper wird nie gesendet)', async () => {
    const server = http.createServer(t.app)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const port = (server.address() as AddressInfo).port
    try {
      const antwort = await new Promise<string>((resolve, reject) => {
        const socket = net.connect(port, '127.0.0.1')
        let data = ''
        socket.on('data', (c) => {
          data += c.toString()
          if (data.includes('\r\n\r\n')) {
            resolve(data)
            socket.destroy()
          }
        })
        socket.on('error', reject)
        // 1 MiB angekündigt, aber nichts gesendet: bei gelesenem Körper käme nie eine Antwort
        socket.write(
          'POST /api/sync/v1/snapshot/sortiment HTTP/1.1\r\nHost: x\r\n' +
            'Content-Type: application/json\r\nContent-Length: 1048000\r\n' +
            `X-Bakery-Zeit: ${Math.floor(t.clock.now.getTime() / 1000)}\r\n` +
            `X-Bakery-Nonce: ${'A'.repeat(22)}\r\nX-Bakery-Inhalt: ${'a'.repeat(
              64
            )}\r\n` +
            `X-Bakery-Signatur: ${'B'.repeat(86)}\r\n\r\n`
        )
      })
      expect(antwort.startsWith('HTTP/1.1 401')).toBe(true)
    } finally {
      await new Promise((r) => server.close(r))
    }
  })

  it('bremst falsche Signaturen je IP mit 429', async () => {
    const strikt = await createVmTest({
      limits: { signaturFehlerProMinute: 3 },
    })
    try {
      const status: number[] = []
      for (let i = 0; i < 5; i += 1) {
        const r = await request(strikt.server)
          .post('/api/sync/v1/hallo')
          .send({})
        status.push(r.status)
      }
      expect(status).toEqual([401, 401, 401, 429, 429])
    } finally {
      await strikt.close()
    }
  })

  it('nimmt box-neu.pub zusätzlich an (Schlüsselwechsel)', async () => {
    const neu = crypto.generateKeyPairSync('ed25519')
    const zwei = await createVmTest()
    await zwei.close()
    const k2 = await createVmTest({
      boxKeys: () => [t.boxPublic, neu.publicKey],
    })
    try {
      const mitNeu = new Box(() => k2, neu.privateKey)
      expect((await mitNeu.hallo()).status).toBe(200)
    } finally {
      await k2.close()
    }
  })
})

describe('Körper und Antworten', () => {
  it('antwortet 400, wenn X-Bakery-Inhalt nicht zum Körper passt', async () => {
    const r = await t.box.call(
      'POST',
      '/api/sync/v1/hallo',
      {},
      { inhalt: 'a'.repeat(64) }
    )
    expect(r.status).toBe(400)
    expect(r.signed).toBe(true)
  })

  it('antwortet 413 bei zu großem JSON-Körper (und signiert)', async () => {
    const gross = Buffer.alloc(sync.JSON_MAX_BYTES + 10, 0x20)
    const r = await t.box.call('POST', '/api/sync/v1/hallo', undefined, {
      raw: gross,
    })
    expect(r.status).toBe(413)
    expect(r.signed).toBe(true)
  })

  it('antwortet 400 bei zu langen Listen und kaputten Körpern', async () => {
    const r = await t.box.call('PUT', '/api/sync/v1/karten', {
      karten: new Array(sync.MAX_LISTE + 1).fill({}),
    })
    expect(r.status).toBe(400)
    const kaputt = await t.box.call('POST', '/api/sync/v1/hallo', undefined, {
      raw: Buffer.from('{nicht json'),
    })
    expect(kaputt.status).toBe(400)
    expect(kaputt.signed).toBe(true)
  })

  it('signiert jede Antwort mit der Instanz, auch Fehler und 404', async () => {
    await bereit(t)
    const hallo = await t.box.hallo()
    const antworten = [
      hallo,
      await t.box.call('GET', '/api/sync/v1/karten/neu'),
      await t.box.call('GET', '/api/sync/v1/stand?art=karten'),
      await t.box.call('GET', '/api/sync/v1/gibt-es-nicht'),
      await t.box.call('PUT', '/api/sync/v1/snapshot/gibtsnicht', {}),
    ]
    for (const a of antworten) {
      expect(a.signed).toBe(true)
      expect(a.instanz).toBe(hallo.instanz)
    }
    expect(antworten[3].status).toBe(404)
    expect(antworten[4].status).toBe(400)
  })

  it('hat eine stabile Instanz und liefert hallo nach dem Vertrag', async () => {
    const a = await t.box.hallo()
    const b = await t.box.hallo()
    expect(a.instanz).toBe(b.instanz)
    expect(a.body.instanz).toBe(a.instanz)
    expect(sync.pruefeNachricht('halloAntwort', a.body).ok).toBe(true)
    expect(a.body.vollabgleichNoetig).toBe(true)
    expect(a.body.versionen).toEqual({
      sortiment: null,
      zeiten: null,
      kundenkarte: null,
    })
  })

  it('weist Snapshots mit falscher Version ab und kennt die Version nach dem Einspielen', async () => {
    const falsch = await t.box.call('PUT', '/api/sync/v1/snapshot/sortiment', {
      version: 'a'.repeat(64),
      daten: { produkte: [] },
    })
    expect(falsch.status).toBe(400)
    await bereit(t)
    const h = await t.box.hallo()
    expect(h.body.versionen.sortiment).toMatch(/^[0-9a-f]{64}$/)
    expect(h.body.vollabgleichNoetig).toBe(true)
  })
})

describe('Karten und Bestellungen abholen', () => {
  it('liefert neue Karten und Bestellungen und löscht Name/Telefon nach der Quittung', async () => {
    await bereit(t)
    const k = await kunde()
    await bestelle(k.sitzung.token)

    const karten = await t.box.call('GET', '/api/sync/v1/karten/neu')
    const gepr = sync.pruefeKartenNeu(karten.body, {
      jetzt: t.clock.now.getTime(),
    })
    expect(gepr.value.karten).toHaveLength(1)
    expect(gepr.value.verworfen).toBe(0)
    expect(gepr.value.karten[0].kartennummer).toBe(k.kartennummer)

    const neu = await t.box.call('GET', '/api/sync/v1/bestellungen/neu')
    const b = sync.pruefeBestellungenNeu(neu.body)
    expect(b.value.verworfen).toBe(0)
    const eintrag = b.value.bestellungen[0]
    expect(eintrag.eingabe).toMatchObject({ name: 'Erika Beispiel' })
    expect(eintrag.kartennummer).toBe(k.kartennummer)

    // Hallo zeigt wartend
    const h = await t.box.hallo()
    expect(h.body.wartend).toEqual({ karten: 1, bestellungen: 1 })
    expect(h.body.aeltesteWartendeAm).toEqual(expect.any(String))

    const q = await t.box.call('POST', '/api/sync/v1/bestellungen/quittung', {
      quittungen: [
        {
          uid: eintrag.uid,
          kartennummer: eintrag.kartennummer,
          bestellId: eintrag.bestellId,
          ergebnis: 'eingang',
          reference: 'A-ZZZZ',
        },
      ],
    })
    expect(q.body).toEqual({ ok: true, anzahl: 1 })
    expect(
      (
        await t.box.call('POST', '/api/sync/v1/karten/neu/quittung', {
          kartennummern: [k.kartennummer],
        })
      ).body.anzahl
    ).toBe(1)

    // nichts mehr offen, und die Personendaten sind aus der Datenbank
    const leer = await t.box.call('GET', '/api/sync/v1/bestellungen/neu')
    expect(leer.body.bestellungen).toEqual([])
    const rows = await t.handle.ctx.models.VmBestellung.findAll()
    expect(rows).toHaveLength(1)
    expect(rows[0].eingabeJson).toBeNull()
    expect(rows[0].reference).toBe('A-ZZZZ')
    const roh = JSON.stringify(rows.map((r) => r.toJSON()))
    expect(roh).not.toContain('Erika')
    expect(roh).not.toContain('0681')
    expect(roh).not.toContain('Hinterlegt')
    // die Kundschaft sieht die geänderte Bestell-Nr.
    const liste = await request(t.server)
      .get('/api/extern/kunde/bestellungen')
      .set('Authorization', `Bearer ${k.sitzung.token}`)
    expect(liste.body.data[0].reference).toBe('A-ZZZZ')
  })

  it('markiert ungültige Eingaben als abgelehnt', async () => {
    await bereit(t)
    const k = await kunde()
    await bestelle(k.sitzung.token)
    const eintrag = (await t.box.call('GET', '/api/sync/v1/bestellungen/neu'))
      .body.bestellungen[0]
    await t.box.call('POST', '/api/sync/v1/bestellungen/quittung', {
      quittungen: [
        {
          uid: eintrag.uid,
          kartennummer: eintrag.kartennummer,
          bestellId: eintrag.bestellId,
          ergebnis: 'ungueltig',
          reference: null,
        },
      ],
    })
    const liste = await request(t.server)
      .get('/api/extern/kunde/bestellungen')
      .set('Authorization', `Bearer ${k.sitzung.token}`)
    expect(liste.body.data[0].status).toBe('abgelehnt')
  })

  it('quittiert nicht, wenn Kartennummer oder bestellId nicht zur uid passen', async () => {
    await bereit(t)
    const k = await kunde()
    await bestelle(k.sitzung.token)
    const eintrag = (await t.box.call('GET', '/api/sync/v1/bestellungen/neu'))
      .body.bestellungen[0]
    const q = await t.box.call('POST', '/api/sync/v1/bestellungen/quittung', {
      quittungen: [
        {
          uid: eintrag.uid,
          kartennummer: 'K7Q4M2',
          bestellId: eintrag.bestellId,
          ergebnis: 'eingang',
          reference: null,
        },
      ],
    })
    expect(q.body.anzahl).toBe(0)
    const noch = await t.box.call('GET', '/api/sync/v1/bestellungen/neu')
    expect(noch.body.bestellungen).toHaveLength(1)
  })
})

describe('Status-Push und Stand', () => {
  async function eingegangen() {
    await bereit(t)
    const k = await kunde()
    await bestelle(k.sitzung.token)
    const eintrag = (await t.box.call('GET', '/api/sync/v1/bestellungen/neu'))
      .body.bestellungen[0]
    const instanz = (await t.box.hallo()).instanz as string
    return { k, eintrag, instanz }
  }
  const statusZeile = (e: any, instanz: string, extra: object = {}) => {
    const z = {
      instanz,
      uid: e.uid,
      kartennummer: e.kartennummer,
      bestellId: e.bestellId,
      status: 'bestaetigt',
      rueckfrage: null,
      bestaetigt: {
        abholtag: '2027-03-03',
        abholzeit: '09:00',
        storniert: false,
      },
      reference: e.reference,
      ...extra,
    }
    return { ...z, version: sync.zeilenVersion(z) }
  }

  it('übernimmt den Status und zeigt ihn der Kundschaft', async () => {
    const { k, eintrag, instanz } = await eingegangen()
    const r = await t.box.call('PUT', '/api/sync/v1/bestellungen/status', {
      bestellungen: [statusZeile(eintrag, instanz)],
    })
    expect(r.body.ergebnisse).toEqual([
      { index: 0, uid: eintrag.uid, ergebnis: 'ok' },
    ])
    const liste = await request(t.server)
      .get('/api/extern/kunde/bestellungen')
      .set('Authorization', `Bearer ${k.sitzung.token}`)
    expect(liste.body.data[0].status).toBe('bestaetigt')
    const stand = await t.box.call('GET', '/api/sync/v1/stand?art=bestellungen')
    expect(stand.body.eintraege).toEqual([
      { uid: eintrag.uid, version: expect.stringMatching(/^[0-9a-f]{64}$/) },
    ])
    expect(
      sync.pruefeNachricht('standBestellungenAntwort', stand.body).ok
    ).toBe(true)
  })

  it('meldet abweichend bei fremder Instanz, falscher Karte oder bestellId, unbekannt bei fremder uid', async () => {
    const { eintrag, instanz } = await eingegangen()
    const fremd = 'Q'.repeat(22)
    const zeilen = [
      statusZeile(eintrag, fremd),
      statusZeile({ ...eintrag, kartennummer: 'K7Q4M2' }, instanz),
      statusZeile({ ...eintrag, bestellId: 'andereandere' }, instanz),
      statusZeile({ ...eintrag, uid: 'U'.repeat(22) }, instanz),
    ]
    const r = await t.box.call('PUT', '/api/sync/v1/bestellungen/status', {
      bestellungen: zeilen,
    })
    expect(r.body.ergebnisse.map((x: any) => x.ergebnis)).toEqual([
      'abweichend',
      'abweichend',
      'abweichend',
      'unbekannt',
    ])
    const row = await t.handle.ctx.models.VmBestellung.findOne()
    expect(row?.status).toBe('eingegangen')
  })

  it('beantwortet ungültige Zeilen einzeln und löscht auf Wunsch', async () => {
    const { eintrag, instanz } = await eingegangen()
    const kaputt = { ...statusZeile(eintrag, instanz), version: 'x' }
    const loesch = {
      instanz,
      uid: eintrag.uid,
      kartennummer: eintrag.kartennummer,
      bestellId: eintrag.bestellId,
      geloescht: true,
    }
    const r = await t.box.call('PUT', '/api/sync/v1/bestellungen/status', {
      bestellungen: [kaputt, loesch],
    })
    expect(r.body.ergebnisse.map((x: any) => x.ergebnis).sort()).toEqual([
      'geloescht',
      'ungueltig',
    ])
    expect(await t.handle.ctx.models.VmBestellung.count()).toBe(0)
  })

  it('register: legt an, bestätigt, meldet Abweichung und ersetzt nur auf Wunsch', async () => {
    const z = {
      kartennummer: 'Z7Q4M2',
      geheimnisHash: 'c'.repeat(64),
      qrSchluessel: 'D'.repeat(43),
      status: 'aktiv',
    }
    const call = (body: object) =>
      t.box.call('PUT', '/api/sync/v1/karten/register', body)
    const erg = async (b: object) => (await call(b)).body.ergebnisse[0].ergebnis
    expect((await t.box.hallo()).body.vollabgleichNoetig).toBe(true)
    expect(await erg({ karten: [z] })).toBe('angelegt')
    expect((await t.box.hallo()).body.vollabgleichNoetig).toBe(false)
    expect(await erg({ karten: [z] })).toBe('bestaetigt')
    const anders = { ...z, geheimnisHash: 'd'.repeat(64) }
    expect(await erg({ karten: [anders] })).toBe('abweichend')
    expect(await erg({ karten: [anders], ersetzen: true })).toBe('ersetzt')
    // eine Box-Karte meldet sich auch an
    const login = await request(t.server)
      .post('/api/extern/kunde/anmelden')
      .send({ kartennummer: z.kartennummer, geheimnis: 'unbekannt' })
    expect(login.status).toBe(401)
  })
})

describe('Medien', () => {
  const jpeg = (n: number) => {
    const b = Buffer.alloc(n, 7)
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]).copy(b)
    return b
  }
  const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex')

  async function hochladen(daten: Buffer) {
    const teilGr = sync.MEDIEN_TEIL_MAX_BYTES
    const teile = Math.ceil(daten.length / teilGr)
    const a = await t.box.call('POST', '/api/sync/v1/medien', {
      sha256: sha(daten),
      groesse: daten.length,
      mime: 'image/jpeg',
      teile,
      zweck: 'meta',
    })
    if (a.status !== 200 || a.body.url) return a
    for (let n = 0; n < teile; n += 1) {
      const r = await t.box.call(
        'PUT',
        `/api/sync/v1/medien/${a.body.id}/teil/${n}`,
        undefined,
        { raw: daten.subarray(n * teilGr, (n + 1) * teilGr) }
      )
      expect(r.status).toBe(200)
    }
    const f = await t.box.call(
      'POST',
      `/api/sync/v1/medien/${a.body.id}/fertig`
    )
    return { ...f, id: a.body.id as string }
  }

  it('lädt in Teilen hoch, gibt einen Link aus, der nach einer Stunde endet', async () => {
    const daten = jpeg(sync.MEDIEN_TEIL_MAX_BYTES + 1000)
    const f = await hochladen(daten)
    expect(f.status).toBe(200)
    expect(
      sync.pruefeMedienUrl(f.body.url, 'https://api.example.test').ok
    ).toBe(true)
    const pfad = new URL(f.body.url).pathname
    const res = await request(t.server)
      .get(pfad)
      .buffer(true)
      .parse((r, cb) => {
        const c: Buffer[] = []
        r.on('data', (x: Buffer) => c.push(x))
        r.on('end', () => cb(null, Buffer.concat(c)))
      })
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('image/jpeg')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(sha(res.body as Buffer)).toBe(sha(daten))
    expect(
      Object.keys(res.headers).some((h) => h.startsWith('access-control-'))
    ).toBe(false)
    // falscher Token und abgelaufener Link
    expect(
      (await request(t.server).get(`/api/extern/medien/${'x'.repeat(43)}`))
        .status
    ).toBe(404)
    t.advance(61 * 60_000)
    expect((await request(t.server).get(pfad)).status).toBe(404)
    await t.handle.aufraeumen()
    expect(await t.handle.ctx.models.VmMedium.count()).toBe(0)
  })

  it('setzt eine angefangene Datei fort (gleiche Kennung) und löscht idempotent', async () => {
    const daten = jpeg(5000)
    const body = {
      sha256: sha(daten),
      groesse: daten.length,
      mime: 'image/jpeg',
      teile: 1,
      zweck: 'meta',
    }
    const a = await t.box.call('POST', '/api/sync/v1/medien', body)
    const b = await t.box.call('POST', '/api/sync/v1/medien', body)
    expect(b.body.id).toBe(a.body.id)
    expect(
      (await t.box.call('DELETE', `/api/sync/v1/medien/${a.body.id}`)).status
    ).toBe(200)
    expect(
      (await t.box.call('DELETE', `/api/sync/v1/medien/${a.body.id}`)).status
    ).toBe(200)
    const r = await t.box.call(
      'PUT',
      `/api/sync/v1/medien/${a.body.id}/teil/0`,
      undefined,
      { raw: daten }
    )
    expect(r.status).toBe(404)
  })

  it('weist falsche Magic Bytes, falsche Hashes und falsche Teilgrößen ab', async () => {
    const schlecht = Buffer.alloc(3000, 1)
    const f = await hochladen(schlecht)
    expect(f.status).toBe(400)
    expect(await t.handle.ctx.models.VmMedium.count()).toBe(0)

    const gut = jpeg(3000)
    const a = await t.box.call('POST', '/api/sync/v1/medien', {
      sha256: sha(gut),
      groesse: gut.length,
      mime: 'image/jpeg',
      teile: 1,
      zweck: 'meta',
    })
    const zuLang = await t.box.call(
      'PUT',
      `/api/sync/v1/medien/${a.body.id}/teil/0`,
      undefined,
      { raw: Buffer.concat([gut, gut]) }
    )
    expect(zuLang.status).toBe(413)
    const hashFalsch = await t.box.call(
      'PUT',
      `/api/sync/v1/medien/${a.body.id}/teil/0`,
      undefined,
      { raw: gut, inhalt: 'a'.repeat(64) }
    )
    expect(hashFalsch.status).toBe(400)
    const fehlt = await t.box.call(
      'POST',
      `/api/sync/v1/medien/${a.body.id}/fertig`
    )
    expect(fehlt.status).toBe(409)
  })

  it('gibt 507, wenn die Medien die Obergrenze überschreiten', async () => {
    const t2 = await createVmTest()
    try {
      t2.handle.ctx.settings.medienMaxMb = 1
      const gross = jpeg(1024 * 1024 + 10)
      const r = await t2.box.call('POST', '/api/sync/v1/medien', {
        sha256: sha(gross),
        groesse: gross.length,
        mime: 'image/jpeg',
        teile: 1,
        zweck: 'meta',
      })
      expect(r.status).toBe(507)
    } finally {
      await t2.close()
    }
  })
})

describe('Löschfristen', () => {
  const tage = (n: number) => n * 86_400_000

  it('löscht nach den Fristen und nicht früher', async () => {
    await bereit(t)
    const k = await kunde()
    await bestelle(k.sitzung.token)
    const models = t.handle.ctx.models
    // 29 Tage: Karte ohne Quittung bleibt, 31 Tage: weg samt Bestellung und Sitzung
    t.advance(tage(29))
    await t.handle.aufraeumen()
    expect(await models.VmKarte.count()).toBe(1)
    expect(await models.VmBestellung.count()).toBe(0) // Abholtag + 3 Tage, nie abgeholt
    t.advance(tage(2))
    await t.handle.aufraeumen()
    expect(await models.VmKarte.count()).toBe(0)
    expect(await models.ExternSession.count()).toBe(0)
  })

  it('löscht quittierte Bestellungen nach 35 Tagen und alte Nonces', async () => {
    await bereit(t)
    const k = await kunde()
    await bestelle(k.sitzung.token)
    const e = (await t.box.call('GET', '/api/sync/v1/bestellungen/neu')).body
      .bestellungen[0]
    await t.box.call('POST', '/api/sync/v1/bestellungen/quittung', {
      quittungen: [
        {
          uid: e.uid,
          kartennummer: e.kartennummer,
          bestellId: e.bestellId,
          ergebnis: 'eingang',
          reference: null,
        },
      ],
    })
    await t.box.call('POST', '/api/sync/v1/karten/neu/quittung', {
      kartennummern: [k.kartennummer],
    })
    const models = t.handle.ctx.models
    expect(await models.VmNonce.count()).toBeGreaterThan(0)
    t.advance(tage(34))
    await t.handle.aufraeumen()
    expect(await models.VmBestellung.count()).toBe(1)
    expect(await models.VmNonce.count()).toBe(0)
    t.advance(tage(2))
    await t.handle.aufraeumen()
    expect(await models.VmBestellung.count()).toBe(0)
    // die quittierte Karte bleibt (sie ist das Konto der Kundschaft)
    expect(await models.VmKarte.count()).toBe(1)
  })
})

describe('Fristen genau', () => {
  const at = (iso: string) => {
    t.clock.now = new Date(iso)
  }

  it('löscht nie abgeholte Bestellungen erst nach dem 3. Tag nach dem Abholtag', async () => {
    await bereit(t)
    const k = await kunde()
    await bestelle(k.sitzung.token) // Abholtag 2027-03-03
    const models = t.handle.ctx.models
    at('2027-03-06T10:00:00Z') // Abholtag + 3 Tage: bleibt
    await t.handle.aufraeumen()
    expect(await models.VmBestellung.count()).toBe(1)
    at('2027-03-07T10:00:00Z') // Abholtag + 4 Tage: weg
    await t.handle.aufraeumen()
    expect(await models.VmBestellung.count()).toBe(0)
  })

  it('macht VACUUM nachts um 3 Uhr höchstens einmal in der Woche', async () => {
    const models = t.handle.ctx.models
    const lauf = async (iso: string) => {
      at(iso)
      return (await t.handle.aufraeumen()).vacuum
    }
    expect(await lauf('2027-03-03T12:00:00Z')).toBe(false) // 13 Uhr
    expect(await lauf('2027-03-04T02:30:00Z')).toBe(true) // 03:30 Berlin
    expect(await models.VmMeta.findByPk('vacuum_at')).not.toBeNull()
    expect(await lauf('2027-03-05T02:30:00Z')).toBe(false) // einen Tag später
    expect(await lauf('2027-03-11T02:30:00Z')).toBe(true) // eine Woche später
  })

  it('räumt Medien alle 5 Minuten auf: abgelaufene Datei ist schnell weg', async () => {
    const daten = Buffer.alloc(2000, 7)
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]).copy(daten)
    const sha = crypto.createHash('sha256').update(daten).digest('hex')
    const a = await t.box.call('POST', '/api/sync/v1/medien', {
      sha256: sha,
      groesse: daten.length,
      mime: 'image/jpeg',
      teile: 1,
      zweck: 'meta',
    })
    await t.box.call(
      'PUT',
      `/api/sync/v1/medien/${a.body.id}/teil/0`,
      undefined,
      { raw: daten }
    )
    await t.box.call('POST', `/api/sync/v1/medien/${a.body.id}/fertig`)
    t.advance(61 * 60_000)
    expect(await t.handle.medienAufraeumen()).toBeGreaterThan(0)
    expect(await t.handle.ctx.models.VmMedium.count()).toBe(0)
  })
})

describe('Gleichzeitigkeit (Datei-Datenbank)', () => {
  it('lässt eine Nonce nur einmal durch und hält die Grenze offener Bestellungen ein', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fs = require('fs')
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const os = require('os')
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const path = require('path')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-conc-'))
    const d = await createVmTest({ storage: path.join(dir, 'vm.db') })
    try {
      const nonce = crypto.randomBytes(16).toString('base64url')
      const antworten = await Promise.all(
        Array.from({ length: 8 }, () =>
          d.box.call('POST', '/api/sync/v1/hallo', {}, { nonce })
        )
      )
      expect(antworten.filter((r) => r.status === 200)).toHaveLength(1)
      expect(antworten.filter((r) => r.status === 401)).toHaveLength(7)

      await bereit(d)
      const res = await request(d.server)
        .post('/api/extern/kunde/karte')
        .send({})
      const token = res.body.data.sitzung.token as string
      const rs = await Promise.all(
        Array.from({ length: 6 }, (_, i) =>
          request(d.server)
            .post('/api/extern/kunde/bestellungen')
            .set('Authorization', `Bearer ${token}`)
            .send({
              bestellId: `parallel${i}xx`,
              positionen: [{ produktId: 'p-roggen', menge: 1 }],
              abholtag: '2027-03-03',
              abholzeit: '08:30',
              name: 'Erika Beispiel',
              telefon: '0681 000000',
            })
        )
      )
      expect(rs.filter((r) => r.status === 201)).toHaveLength(3)
      expect(rs.filter((r) => r.status === 409)).toHaveLength(3)
      expect(await d.handle.ctx.models.VmBestellung.count()).toBe(3)
    } finally {
      await d.close()
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('Fehler bei der Nonce', () => {
  it('antwortet signiert mit 503, wenn die Nonce nicht gespeichert werden kann (nicht 401)', async () => {
    const spy = jest
      .spyOn(t.handle.ctx.models.VmNonce, 'create')
      .mockRejectedValueOnce(new Error('disk full'))
    try {
      const r = await t.box.hallo()
      expect(r.status).toBe(503)
      expect(r.signed).toBe(true)
    } finally {
      spy.mockRestore()
    }
    expect((await t.box.hallo()).status).toBe(200)
  })
})

describe('keine Verbindung nach außen', () => {
  it('ruft während Anfragen, Sync und Aufräumen kein fetch, kein DNS und keine fremde Adresse', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('fetch')
    })
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const dns = require('dns')
    const dnsSpy = jest.spyOn(dns, 'lookup')
    const connect = jest.spyOn(net.Socket.prototype, 'connect')
    try {
      await bereit(t)
      const k = await kunde()
      await bestelle(k.sitzung.token)
      await t.box.call('GET', '/api/sync/v1/bestellungen/neu')
      await t.handle.aufraeumen()
      expect(fetchSpy).not.toHaveBeenCalled()
      const fremd = dnsSpy.mock.calls.filter(
        (c) => !['127.0.0.1', 'localhost', '::1'].includes(String(c[0]))
      )
      expect(fremd).toEqual([])
      for (const call of connect.mock.calls) {
        const arg = call[0] as
          | { host?: string; path?: string }
          | number
          | string
        const host = typeof arg === 'object' ? arg.host : undefined
        expect(
          host === undefined || ['127.0.0.1', 'localhost', '::1'].includes(host)
        ).toBe(true)
      }
    } finally {
      fetchSpy.mockRestore()
      dnsSpy.mockRestore()
      connect.mockRestore()
    }
  })
})
