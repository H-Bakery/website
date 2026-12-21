/**
 * TASK-111 T2: die öffentliche API der VM (`createVmApp`) - dieselben Fälle wie
 * auf der Box (Sortiment, Zeiten, Karte, Anmeldung, Bestellung), nur gegen die
 * VM-Datenbank und Snapshots. Dazu: Partner 503, keine CORS-Kopfzeilen,
 * „nicht bereit“, „heute nicht online“, Grenzen. Synthetische Daten.
 */
import request from 'supertest'

import { bereit, createVmTest, VmTest } from '../helpers/vmApp'

let t: VmTest

beforeEach(async () => {
  t = await createVmTest()
})
afterEach(async () => {
  await t.close()
})

const auth = (token: string) => ({ Authorization: `Bearer ${token}` })

/** Neue Sitzung (die Uhr lief weiter, das Zugangstoken gilt nur 15 Minuten). */
async function neuAnmelden(karte: { kartennummer: string; geheimnis: string }) {
  const res = await request(t.server)
    .post('/api/extern/kunde/anmelden')
    .send({ kartennummer: karte.kartennummer, geheimnis: karte.geheimnis })
  expect(res.status).toBe(200)
  return res.body.data.sitzung.token as string
}

async function neueKarte() {
  const res = await request(t.server).post('/api/extern/kunde/karte').send({})
  expect(res.status).toBe(201)
  return res.body.data as {
    kartennummer: string
    geheimnis: string
    qrSchluessel: string
    sitzung: { token: string; refreshToken: string }
  }
}

const bestellung = (over: Record<string, unknown> = {}) => ({
  bestellId: 'abcdefghij',
  positionen: [{ produktId: 'p-roggen', menge: 2 }],
  abholtag: '2027-03-03',
  abholzeit: '08:30',
  name: 'Erika Beispiel',
  telefon: '0681 000000',
  anmerkung: 'Bitte geschnitten',
  ...over,
})

describe('öffentliche Lese-Endpunkte', () => {
  it('antworten 503 nicht_bereit, bis die Box Snapshots geschickt hat', async () => {
    for (const p of ['sortiment', 'oeffnungszeiten']) {
      const res = await request(t.server).get(`/api/extern/oeffentlich/${p}`)
      expect(res.status).toBe(503)
      expect(res.body).toMatchObject({ success: false, error: 'nicht_bereit' })
    }
  })

  it('liefern danach Sortiment und Zeiten aus den Snapshots (Positivliste)', async () => {
    await bereit(t)
    const s = await request(t.server).get('/api/extern/oeffentlich/sortiment')
    expect(s.status).toBe(200)
    expect(s.body.data.map((p: { id: string }) => p.id)).toEqual([
      'p-roggen',
      'p-broetchen',
    ])
    const z = await request(t.server).get(
      '/api/extern/oeffentlich/oeffnungszeiten'
    )
    expect(z.status).toBe(200)
    expect(z.body.data.zeiten['1']).toBeNull()
    expect(z.body.data.zeiten['2']).toEqual({ opens: '06:00', closes: '13:00' })
  })

  it('liefern in den Öffnungszeiten zusätzlich abholtage (Kalender, geschlossene Tage = null)', async () => {
    await bereit(t)
    const z = await request(t.server).get(
      '/api/extern/oeffentlich/oeffnungszeiten'
    )
    const { abholtage } = z.body.data
    const daten = Object.keys(abholtage)
    expect(daten.length).toBeGreaterThanOrEqual(14)
    expect(daten.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))).toBe(true)
    // Montag zu (wie im Snapshot), sonst die Zeit des Tages
    const montag = daten.find(
      (d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 1
    )
    expect(abholtage[montag as string]).toBeNull()
    const dienstag = daten.find(
      (d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 2
    )
    expect(abholtage[dienstag as string]).toEqual({
      opens: '06:00',
      closes: '13:00',
    })
    // die Wochentabelle bleibt unverändert (ältere Clients)
    expect(z.body.data.zeiten['1']).toBeNull()
  })

  it('lassen abholtage weg, wenn der gespeicherte Snapshot keins hat, und verwerfen kaputte Einträge', async () => {
    await bereit(t)
    const models = t.handle.ctx.models
    const row = await models.VmSnapshot.findByPk('zeiten')
    const daten = JSON.parse((row as { datenJson: string }).datenJson)
    const schreibe = (abholtage: unknown) =>
      models.VmSnapshot.update(
        { datenJson: JSON.stringify({ ...daten, abholtage }) },
        { where: { art: 'zeiten' } }
      )
    const hole = async () =>
      (await request(t.server).get('/api/extern/oeffentlich/oeffnungszeiten'))
        .body.data

    await models.VmSnapshot.update(
      {
        datenJson: JSON.stringify({
          zeiten: daten.zeiten,
          quelle: daten.quelle,
        }),
      },
      { where: { art: 'zeiten' } }
    )
    const ohne = await hole()
    expect(ohne).not.toHaveProperty('abholtage')
    expect(ohne.zeiten['2']).toEqual({ opens: '06:00', closes: '13:00' })

    await schreibe({
      '2027-03-02': { opens: '06:00', closes: '13:00' },
      '2027-03-03': null,
      '2027-03-04': { opens: 'früh', closes: '13:00' },
      '2027-03-05': { opens: '06:00' },
      '2027-03-06': 'offen',
      'kein-datum': { opens: '06:00', closes: '13:00' },
    })
    expect((await hole()).abholtage).toEqual({
      '2027-03-02': { opens: '06:00', closes: '13:00' },
      '2027-03-03': null,
    })
  })

  it('setzen keine CORS-Kopfzeilen (das macht Caddy)', async () => {
    await bereit(t)
    const res = await request(t.server)
      .get('/api/extern/oeffentlich/sortiment')
      .set('Origin', 'https://app.example.test')
    expect(res.status).toBe(200)
    const namen = Object.keys(res.headers).filter((h) =>
      h.startsWith('access-control-')
    )
    expect(namen).toEqual([])
    const pre = await request(t.server)
      .options('/api/extern/oeffentlich/sortiment')
      .set('Origin', 'https://app.example.test')
      .set('Access-Control-Request-Method', 'GET')
    expect(
      Object.keys(pre.headers).some((h) => h.startsWith('access-control-'))
    ).toBe(false)
  })

  it('nutzen bei den ausdrücklichen Entwicklungs-Origins CORS', async () => {
    const dev = await createVmTest({ devCors: ['https://dev.example.test'] })
    try {
      const res = await request(dev.server)
        .get('/api/extern/oeffentlich/sortiment')
        .set('Origin', 'https://dev.example.test')
      expect(res.headers['access-control-allow-origin']).toBe(
        'https://dev.example.test'
      )
    } finally {
      await dev.close()
    }
  })

  it('antworten 404 für Unbekanntes und liefern /gesund', async () => {
    expect((await request(t.server).get('/api/extern/nichts')).status).toBe(404)
    expect((await request(t.server).get('/irgendwas')).status).toBe(404)
    const g = await request(t.server).get('/gesund')
    expect(g.body).toMatchObject({ ok: true })
  })
})

describe('Partnerportal', () => {
  it('antwortet auf jeden Pfad 503 noch_nicht_verfuegbar', async () => {
    for (const [m, p] of [
      ['get', '/api/extern/partner/x'],
      ['post', '/api/extern/partner/login'],
      ['get', '/api/extern/partner/rechnungen'],
    ] as const) {
      const res = await request(t.server)[m](p)
      expect(res.status).toBe(503)
      expect(res.body.error).toBe('noch_nicht_verfuegbar')
    }
  })
})

describe('Kundenkarte', () => {
  it('legt eine Karte an (Nummer ohne Z), meldet an und zeigt den Stand', async () => {
    await bereit(t)
    const karte = await neueKarte()
    expect(karte.kartennummer).toMatch(/^[A-Z0-9]{6}$/)
    expect(karte.kartennummer.startsWith('Z')).toBe(false)
    const stand = await request(t.server)
      .get('/api/extern/kunde/karte')
      .set(auth(karte.sitzung.token))
    expect(stand.status).toBe(200)
    expect(stand.body.data.qrSchluessel).toBe(karte.qrSchluessel)

    const login = await request(t.server)
      .post('/api/extern/kunde/anmelden')
      .send({ kartennummer: karte.kartennummer, geheimnis: karte.geheimnis })
    expect(login.status).toBe(200)
    expect(login.body.data.sitzung.token).toEqual(expect.any(String))

    const falsch = await request(t.server)
      .post('/api/extern/kunde/anmelden')
      .send({ kartennummer: karte.kartennummer, geheimnis: 'falsch' })
    expect(falsch.status).toBe(401)
  })

  it('zeigt ohne Snapshot der Kundenkarte 503 nicht_bereit', async () => {
    const karte = await neueKarte()
    const stand = await request(t.server)
      .get('/api/extern/kunde/karte')
      .set(auth(karte.sitzung.token))
    expect(stand.status).toBe(503)
    expect(stand.body.error).toBe('nicht_bereit')
  })

  it('ohne Anmeldung gibt es nichts', async () => {
    expect(
      (await request(t.server).get('/api/extern/kunde/karte')).status
    ).toBe(401)
    expect(
      (await request(t.server).get('/api/extern/kunde/bestellungen')).status
    ).toBe(401)
  })

  it('beendet alle Sitzungen, wenn die Box die Karte sperrt', async () => {
    await bereit(t)
    const karte = await neueKarte()
    const sync = require('../../src/services/extern-sync.core')
    const zeile = {
      kartennummer: karte.kartennummer,
      status: 'gesperrt',
      zustand: { stempel: [], eingeloest: [], verlauf: [] },
    }
    const r = await t.box.call('PUT', '/api/sync/v1/karten', {
      karten: [{ ...zeile, version: sync.zeilenVersion(zeile) }],
    })
    expect(r.body.ergebnisse).toEqual([
      { index: 0, kartennummer: karte.kartennummer, ergebnis: 'ok' },
    ])
    const stand = await request(t.server)
      .get('/api/extern/kunde/karte')
      .set(auth(karte.sitzung.token))
    expect(stand.status).toBe(401)
    const login = await request(t.server)
      .post('/api/extern/kunde/anmelden')
      .send({ kartennummer: karte.kartennummer, geheimnis: karte.geheimnis })
    expect(login.status).toBe(401)
  })
})

describe('Bestellung', () => {
  async function bestellen(token: string, body: unknown) {
    return request(t.server)
      .post('/api/extern/kunde/bestellungen')
      .set(auth(token))
      .send(body as object)
  }

  it('nimmt eine Bestellung für morgen an, wiederholt sie ohne Doppel und zeigt sie', async () => {
    await bereit(t)
    const karte = await neueKarte()
    const a = await bestellen(karte.sitzung.token, bestellung())
    expect(a.status).toBe(201)
    expect(a.body.data.reference).toMatch(/^A-[A-Z0-9]{4}$/)
    const b = await bestellen(karte.sitzung.token, bestellung())
    expect(b.status).toBe(200)
    expect(b.body.data.reference).toBe(a.body.data.reference)
    const liste = await request(t.server)
      .get('/api/extern/kunde/bestellungen')
      .set(auth(karte.sitzung.token))
    expect(liste.body.data).toHaveLength(1)
    // Name, Telefon und Anmerkung zeigt die Liste der Kundschaft nicht an
    expect(JSON.stringify(liste.body)).not.toContain('Erika')
    expect(JSON.stringify(liste.body)).not.toContain('0681')
  })

  it('lehnt Unbekanntes und Geschlossenes mit 400 ab', async () => {
    await bereit(t)
    const karte = await neueKarte()
    const x = await bestellen(
      karte.sitzung.token,
      bestellung({ positionen: [{ produktId: 'gibt-es-nicht', menge: 1 }] })
    )
    expect(x.status).toBe(400)
    expect(x.body.error).toBe('invalid_body')
    // Montag, 08.03., ist Ruhetag
    const montag = await bestellen(
      karte.sitzung.token,
      bestellung({ bestellId: 'montagmontag', abholtag: '2027-03-08' })
    )
    expect(montag.status).toBe(400)
  })

  it('braucht für heute ein hallo der Box in den letzten 15 Minuten', async () => {
    await bereit(t)
    const karte = await neueKarte()
    const heute = bestellung({
      bestellId: 'heuteheute1',
      abholtag: '2027-03-02',
      abholzeit: '12:00',
    })
    expect((await bestellen(karte.sitzung.token, heute)).status).toBe(201)
    t.advance(16 * 60_000)
    const token = await neuAnmelden(karte)
    const spaeter = await bestellen(
      token,
      bestellung({
        bestellId: 'heuteheute2',
        abholtag: '2027-03-02',
        abholzeit: '12:30',
      })
    )
    expect(spaeter.status).toBe(409)
    expect(spaeter.body.error).toBe('heute_nicht_online')
    // für morgen geht es weiter
    expect(
      (await bestellen(token, bestellung({ bestellId: 'morgenmorgen' }))).status
    ).toBe(201)
    const h = await t.box.hallo()
    expect(h.body.ereignisse.heute_nicht_online).toBe(1)
  })

  it('antwortet 503 nicht_bereit bei zu altem Sortiment', async () => {
    await bereit(t)
    const karte = await neueKarte()
    t.advance(8 * 86_400_000)
    const res = await bestellen(
      await neuAnmelden(karte),
      bestellung({ abholtag: '2027-03-10' })
    )
    expect(res.status).toBe(503)
    expect(res.body.error).toBe('nicht_bereit')
  })

  it('nimmt bei ruhigem Sortiment weiter an, solange die Box ihr hallo schickt, und weist nach 7 Tagen ohne hallo ab', async () => {
    await bereit(t)
    const karte = await neueKarte()
    // 8 Tage lang meldet sich die Box täglich, schickt aber kein neues Sortiment
    for (let tag = 0; tag < 8; tag += 1) {
      t.advance(86_400_000)
      expect((await t.box.hallo()).status).toBe(200)
    }
    const ok = await bestellen(
      await neuAnmelden(karte),
      bestellung({ abholtag: '2027-03-11' })
    )
    expect(ok.status).toBe(201)
    // ohne hallo wird das Sortiment nach 7 Tagen zu alt
    t.advance(8 * 86_400_000)
    const alt = await bestellen(
      await neuAnmelden(karte),
      bestellung({ bestellId: 'zweitezweite', abholtag: '2027-03-19' })
    )
    expect(alt.status).toBe(503)
    expect(alt.body.error).toBe('nicht_bereit')
  })

  it('begrenzt offene Bestellungen je Karte (3) und gesamt (30)', async () => {
    await bereit(t)
    const karte = await neueKarte()
    for (let i = 0; i < 3; i += 1) {
      const r = await bestellen(
        karte.sitzung.token,
        bestellung({ bestellId: `bestellung${i}0` })
      )
      expect(r.status).toBe(201)
    }
    const vier = await bestellen(
      karte.sitzung.token,
      bestellung({ bestellId: 'bestellung40' })
    )
    expect(vier.status).toBe(409)
    expect(vier.body.error).toBe('zu_viele_offen')
    for (let k = 0; k < 10; k += 1) {
      const andere = await neueKarte()
      for (let i = 0; i < 3; i += 1) {
        const r = await bestellen(
          andere.sitzung.token,
          bestellung({ bestellId: `karte${k}best${i}x` })
        )
        if (r.status === 429) {
          expect(r.body.error).toBe('eingang_voll')
          const h = await t.box.hallo()
          expect(h.body.ereignisse.eingang_voll).toBeGreaterThan(0)
          return
        }
        expect(r.status).toBe(201)
      }
    }
    throw new Error('eingang_voll wurde nie erreicht')
  })
})
