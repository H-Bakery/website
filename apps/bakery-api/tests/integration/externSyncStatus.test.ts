/**
 * TASK-111 T3b: `GET /api/extern-sync/status` und `POST /api/extern-sync/jetzt`
 * für die Verwaltung. Ohne `EXTERN_SYNC=an` bleibt alles still; mit ihm sehen
 * verkauf nur den Hinweis, der Inhaber auch Zähler, Alarme und Ereignisse -
 * nie Kartennummern oder Kundentexte. Synthetische Daten.
 */
import request from 'supertest'

import {
  leererZustand,
  speichereZustand,
} from '../../src/services/extern-sync/zustand'
import { AppSetting } from '../../src/models'
import { bearer, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'

jest.setTimeout(30_000)

const NOW = new Date('2027-03-02T12:00:00.000Z')
let api: TestApp
let aktiv = false
let laeuft = true
const tokens: Record<string, Record<string, string>> = {}

beforeAll(async () => {
  api = await createTestApp({
    app: {
      externSyncStatus: {
        now: () => NOW,
        aktiv: () => aktiv,
        laeuft: () => laeuft,
      },
    },
  })
  for (const role of ['inhaber', 'verkauf', 'backstube'] as const) {
    tokens[role] = bearer(await sessionFor(api.app, `test.${role}`, role))
  }
})
afterAll(() => api.close())
beforeEach(async () => {
  aktiv = true
  laeuft = true
  await AppSetting.destroy({ where: { key: 'extern_sync_status' } })
})

const get = (who: string) =>
  request(api.app).get('/api/extern-sync/status').set(tokens[who])
const minuten = (n: number) =>
  new Date(NOW.getTime() - n * 60_000).toISOString()

describe('GET /api/extern-sync/status', () => {
  it('ohne EXTERN_SYNC=an: aus, nichts zu zeigen', async () => {
    aktiv = false
    const res = await get('verkauf')
    expect(res.status).toBe(200)
    expect(res.body.data).toEqual({
      aktiv: false,
      laeuft: false,
      gestoert: false,
      letzterErfolg: null,
      hinweis: null,
    })
  })

  it('frischer Erfolg: nicht gestört, kein Hinweis', async () => {
    await speichereZustand({
      ...leererZustand(),
      letzterErfolg: minuten(2),
    })
    const res = await get('verkauf')
    expect(res.body.data).toMatchObject({
      aktiv: true,
      laeuft: true,
      gestoert: false,
      hinweis: null,
    })
  })

  it('letzter Erfolg älter als 10 Minuten: gestört, Hinweis mit Uhrzeit', async () => {
    await speichereZustand({
      ...leererZustand(),
      letzterErfolg: minuten(30),
    })
    const res = await get('verkauf')
    expect(res.body.data.gestoert).toBe(true)
    // 11:30 UTC = 12:30 Berlin
    expect(res.body.data.hinweis).toBe(
      'Online-Bestellungen kommen gerade nicht an (letzter Abgleich 12:30).'
    )
  })

  it('nie gelungen und letzter Lauf fehlgeschlagen: gestört; noch kein Lauf: ruhig', async () => {
    expect((await get('verkauf')).body.data.gestoert).toBe(false)
    await speichereZustand({
      ...leererZustand(),
      letzterFehler: { code: 'netz', text: 'Satz', at: minuten(1) },
    })
    const res = await get('verkauf')
    expect(res.body.data.gestoert).toBe(true)
    expect(res.body.data.hinweis).toContain('noch kein Abgleich gelungen')
  })

  it('Dienst nicht gestartet (z. B. falsche Einstellung): gestört', async () => {
    laeuft = false
    const res = await get('verkauf')
    expect(res.body.data.gestoert).toBe(true)
    expect(res.body.data.hinweis).toContain('nicht gestartet')
  })

  it('verkauf sieht nur das Nötigste, der Inhaber Zähler und Alarme - keine Kartennummern', async () => {
    await speichereZustand({
      ...leererZustand(),
      letzterErfolg: minuten(1),
      alarme: [
        { code: 'a', text: 'Aktiver Alarm.', bis: minuten(-60) },
        { code: 'b', text: 'Abgelaufener Alarm.', bis: minuten(5) },
      ],
      hallo: {
        wartend: { karten: 1, bestellungen: 2 },
        aeltesteWartendeAm: minuten(3),
        freierPlatzMb: 4000,
        medien: { anzahl: 0, belegtMb: 0 },
        zeit: minuten(1),
      },
      snapshots: {
        sortiment: { version: 'v'.repeat(64), gesendetAm: minuten(1) },
      },
      kartenKonflikte: [
        { nummer: 'ABCDEF', seit: minuten(9), gesehen: minuten(9) },
      ],
    })
    const verkauf = (await get('verkauf')).body.data
    expect(Object.keys(verkauf).sort()).toEqual([
      'aktiv',
      'gestoert',
      'hinweis',
      'laeuft',
      'letzterErfolg',
    ])
    const inhaber = (await get('inhaber')).body.data
    expect(inhaber.alarme).toEqual([{ code: 'a', text: 'Aktiver Alarm.' }])
    expect(inhaber.wartend).toEqual({ karten: 1, bestellungen: 2 })
    expect(inhaber.kartenKonflikte).toBe(1)
    expect(inhaber.snapshots).toEqual({
      sortiment: { gesendetAm: minuten(1) },
    })
    expect(JSON.stringify(inhaber)).not.toContain('ABCDEF')
  })

  it('Backstube und ohne Sitzung: 403 bzw. 401', async () => {
    expect((await get('backstube')).status).toBe(403)
    expect((await request(api.app).get('/api/extern-sync/status')).status).toBe(
      401
    )
  })
})

describe('POST /api/extern-sync/jetzt', () => {
  it('nur der Inhaber; ausgeschaltet: 409; eingeschaltet, aber nicht gestartet: gestartet=false', async () => {
    const post = (who: string) =>
      request(api.app).post('/api/extern-sync/jetzt').set(tokens[who])
    expect((await post('verkauf')).status).toBe(403)
    aktiv = false
    expect((await post('inhaber')).status).toBe(409)
    aktiv = true
    const res = await post('inhaber')
    expect(res.status).toBe(200)
    expect(res.body.data).toEqual({ gestartet: false, ok: false, fehler: null })
  })
})
