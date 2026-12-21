/**
 * TASK-111 T3b: die Fälle der Box-Tests von `kunde`/`oeffentlich` (früher
 * `kundenApp.test.ts`), die T2 noch nicht in `vmApp.test.ts` hat - gegen die
 * VM (`createVmApp`), mit denselben Erwartungen: Anmeldung (falsche Angaben),
 * Trennung der Sitzungen, „die App kann nicht buchen“, Stand ohne
 * Kassen-Hinweise, ungültige Bestellungen (Feld je Fehler), fremde Karten
 * sehen keine fremden Bestellungen. Synthetische Daten.
 */
import { createHmac } from 'crypto'
import request from 'supertest'

import { bereit, createVmTest, VmTest } from '../helpers/vmApp'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const core = require('../../src/services/kundenkarte.core')

let t: VmTest

beforeEach(async () => {
  t = await createVmTest()
  await bereit(t)
})
afterEach(async () => {
  await t.close()
})

const auth = (token: string) => ({ Authorization: `Bearer ${token}` })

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
  bestellId: `test${Math.random().toString(36).slice(2, 12)}`,
  positionen: [{ produktId: 'p-roggen', menge: 2 }],
  abholtag: '2027-03-03',
  abholzeit: '08:30',
  name: 'Erika Beispielfrau',
  telefon: '+49 151 00000000',
  anmerkung: 'bitte geschnitten',
  ...over,
})

describe('Karte ohne Registrierung', () => {
  it('der Stand trägt den QR-Schlüssel der Karte, nie Hinweise der Theke oder das Geheimnis', async () => {
    const karte = await neueKarte()
    expect(karte.kartennummer).toMatch(/^[A-Z2-9]{6}$/)
    expect(karte.geheimnis.length).toBeGreaterThanOrEqual(40)
    // Das Geheimnis liegt in der VM-Datenbank nur als SHA-256
    const row = await t.handle.ctx.models.VmKarte.findOne({
      where: { kartenNummer: karte.kartennummer },
    })
    expect(row?.get('geheimnisHash')).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(row)).not.toContain(karte.geheimnis)
    const stand = await request(t.server)
      .get('/api/extern/kunde/karte')
      .set(auth(karte.sitzung.token))
    expect(stand.status).toBe(200)
    expect(stand.body.data).toMatchObject({
      qrSchluessel: karte.qrSchluessel,
      karten: [
        expect.objectContaining({ regelId: 1, stand: 0, stempelZiel: 5 }),
      ],
    })
    const text = JSON.stringify(stand.body)
    expect(text).not.toMatch(/kassenHinweis|stempelHinweis/)
    expect(text).not.toContain(karte.geheimnis)
    // der Schlüssel passt zu einem gültigen Prüfcode
    expect(core.currentCode(karte.qrSchluessel, Date.now())).toMatch(/^\d{6}$/)
  })

  it('anmelden: falsches Geheimnis, Nummer allein oder ein Prüfcode als Geheimnis → 401', async () => {
    const karte = await neueKarte()
    const ok = await request(t.server)
      .post('/api/extern/kunde/anmelden')
      .send({ kartennummer: karte.kartennummer, geheimnis: karte.geheimnis })
    expect(ok.status).toBe(200)
    expect(ok.body.data.qrSchluessel).toBe(karte.qrSchluessel)
    for (const body of [
      { kartennummer: karte.kartennummer, geheimnis: 'x'.repeat(43) },
      { kartennummer: karte.kartennummer },
      {
        kartennummer: karte.kartennummer,
        geheimnis: core.currentCode(karte.qrSchluessel, Date.now()),
      },
      { geheimnis: karte.geheimnis },
    ]) {
      const res = await request(t.server)
        .post('/api/extern/kunde/anmelden')
        .send(body)
      expect(res.status).toBe(401)
    }
  })

  it('die Sitzung einer Karte öffnet nichts anderes: weder den Abgleich noch den Partnerbereich; ein fremd signiertes Token nirgends', async () => {
    const karte = await neueKarte()
    for (const [m, p] of [
      ['post', '/api/sync/v1/hallo'],
      ['get', '/api/extern/partner/rechnungen'],
    ] as const) {
      const res = await request(t.server)
        [m](p)
        .set(auth(karte.sitzung.token))
        .send({})
      expect([401, 503]).toContain(res.status)
      if (p.includes('/sync/')) expect(res.status).toBe(401)
    }
    // ein Token, das mit einem anderen Geheimnis (z. B. dem der Box-Verwaltung) signiert ist
    const kopf = Buffer.from(
      JSON.stringify({ alg: 'HS256', typ: 'JWT' })
    ).toString('base64url')
    const nutz = Buffer.from(
      JSON.stringify({
        sub: '1',
        kind: 'kunde',
        exp: Math.floor(Date.now() / 1000) + 600,
      })
    ).toString('base64url')
    const sig = createHmac('sha256', 'ein-anderes-geheimnis')
      .update(`${kopf}.${nutz}`)
      .digest('base64url')
    const fremd = await request(t.server)
      .get('/api/extern/kunde/karte')
      .set(auth(`${kopf}.${nutz}.${sig}`))
    expect(fremd.status).toBe(401)
  })

  it('die App kann nicht selbst buchen (kein Endpunkt)', async () => {
    const karte = await neueKarte()
    for (const path of ['stempel', 'praemie', 'gutschein', 'scan']) {
      const res = await request(t.server)
        .post(`/api/extern/kunde/${path}`)
        .set(auth(karte.sitzung.token))
        .send({ regelId: 1, anzahl: 1 })
      expect(res.status).toBe(404)
    }
    // und der Stand hat sich nicht bewegt
    const stand = await request(t.server)
      .get('/api/extern/kunde/karte')
      .set(auth(karte.sitzung.token))
    expect(stand.body.data.karten[0].stand).toBe(0)
  })
})

describe('Bestellung der Kundschaft', () => {
  async function bestellen(token: string, body: unknown) {
    return request(t.server)
      .post('/api/extern/kunde/bestellungen')
      .set(auth(token))
      .send(body as object)
  }

  it('ungültig: unbekannter Artikel, zu viel, Ruhetag, Vergangenheit, zu weit, Zeit, ohne Telefon, Kennung - mit Feld', async () => {
    const karte = await neueKarte()
    for (const [extra, field] of [
      [
        { positionen: [{ produktId: 'gibt-es-nicht', menge: 1 }] },
        'positionen',
      ],
      [{ positionen: [{ produktId: 'p-roggen', menge: 99 }] }, 'positionen'],
      [{ abholtag: '2027-03-08' }, 'abholtag'], // Montag, Ruhetag
      [{ abholtag: '2027-03-01' }, 'abholtag'], // gestern
      [{ abholtag: '2027-04-30' }, 'abholtag'], // zu weit
      [{ abholzeit: '03:00' }, 'abholzeit'],
      [{ telefon: '' }, 'telefon'],
      [{ bestellId: 'x' }, 'bestellId'],
    ] as const) {
      const res = await bestellen(karte.sitzung.token, bestellung(extra))
      expect([res.status, res.body.field]).toEqual([400, field])
    }
    const liste = await request(t.server)
      .get('/api/extern/kunde/bestellungen')
      .set(auth(karte.sitzung.token))
    expect(liste.body.data).toEqual([])
  })

  it('eine andere Karte sieht die Bestellung nicht', async () => {
    const a = await neueKarte()
    const b = await neueKarte()
    expect((await bestellen(a.sitzung.token, bestellung())).status).toBe(201)
    const res = await request(t.server)
      .get('/api/extern/kunde/bestellungen')
      .set(auth(b.sitzung.token))
    expect(res.status).toBe(200)
    expect(res.body.data).toEqual([])
  })

  it('dieselbe Kennung einer anderen Karte ist eine eigene Bestellung, nie die fremde', async () => {
    const a = await neueKarte()
    const b = await neueKarte()
    const gleich = bestellung({ bestellId: 'gleichegleiche' })
    const ra = await bestellen(a.sitzung.token, gleich)
    const rb = await bestellen(b.sitzung.token, gleich)
    expect(ra.status).toBe(201)
    expect(rb.status).toBe(201)
    expect(rb.body.data.reference).not.toBe(ra.body.data.reference)
  })
})
