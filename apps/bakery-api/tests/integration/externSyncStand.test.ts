/**
 * TASK-111 T1: `composeStand` (auf der VM) ergibt für Buchungen, die an der
 * Theke der Box entstanden sind, den erwarteten Stand der App. Die Box rechnet
 * `zustandAusBuchungen` aus der Datenbank, die VM-Seite `composeStand` aus
 * Snapshot + Zustand. (Bis T3b verglich der Test mit `KundenkarteService.stand()`
 * der Box; der Dienst ist weg, die Erwartungen stehen jetzt fest im Test.)
 * Synthetische Daten.
 */
import { randomBytes } from 'crypto'
import request from 'supertest'

import {
  KundenBuchung,
  KundenGutschein,
  KundenScanFehler,
  KundenStempelregel,
  ExternKunde,
} from '../../src/models'
import { bearer, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'
import { makeProductsDir, removeTempDirs } from '../helpers/hqProducts'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const core = require('../../src/services/kundenkarte.core')
// eslint-disable-next-line @typescript-eslint/no-var-requires
const sync = require('../../src/services/extern-sync.core')
// eslint-disable-next-line @typescript-eslint/no-var-requires
const waCore = require('../../src/services/whatsapp-antworten.core')

jest.setTimeout(30_000)

let api: TestApp
let offsetMs = 0
const clock = () => new Date(Date.now() + offsetMs)
const tokens: Record<string, Record<string, string>> = {}
const today = () => waCore.berlinParts(clock()).date as string

beforeAll(async () => {
  const productsDir = makeProductsDir()
  api = await createTestApp({
    app: {
      hqProducts: { productsDir, writeDir: null },
      preorders: { productsDir },
      extern: {
        enabled: true,
        corsOrigins: [],
        rateLimit: { windowMs: 60_000, ipMax: 10_000, accountMax: 10_000 },
        accessLog: false,
      },
      kundenkarten: { now: clock },
    },
  })
  for (const role of ['inhaber', 'verkauf'] as const) {
    tokens[role] = bearer(await sessionFor(api.app, `test.${role}`, role))
  }
})

afterAll(async () => {
  await api.close()
  removeTempDirs()
})

beforeEach(async () => {
  await KundenScanFehler.destroy({ where: {} })
})

const post = (path: string, who: string, body: Record<string, unknown>) =>
  request(api.app).post(path).set(tokens[who]).send(body)

async function neueKarte() {
  const kartennummer = core.cardNumberFromBytes(randomBytes(6)) as string
  const qrSchluessel = randomBytes(32).toString('base64url')
  await ExternKunde.create({
    kartenNummer: kartennummer,
    geheimnisHash: 'x'.repeat(64),
    status: 'aktiv',
    qrSchluessel,
  })
  return { kartennummer, qrSchluessel }
}

async function scan(karte: { kartennummer: string; qrSchluessel: string }) {
  const qr = core.buildQrPayload(
    karte.kartennummer,
    core.currentCode(karte.qrSchluessel, Date.now() + offsetMs),
    undefined
  )
  const res = await post('/api/kundenkarten/scan', 'verkauf', { qr })
  expect(res.status).toBe(200)
  return res.body.data.scanToken as string
}

/** Was die Box an die VM schickt: Snapshot `kundenkarte` + Zustand der Karte. */
async function vmSicht(kundeId: number) {
  const regeln = await KundenStempelregel.findAll({
    where: { aktiv: true },
    order: [['id', 'ASC']],
  })
  const gutscheineAktiv = await KundenGutschein.findAll({
    where: { aktiv: true },
    order: [['id', 'ASC']],
  })
  const snapshot = {
    regeln: regeln.map((r) => ({
      id: r.id,
      name: r.name,
      beschreibung: r.beschreibung ?? null,
      stempelZiel: r.stempelZiel,
      tageslimit: r.tageslimit,
      praemie: r.praemie,
    })),
    gutscheine: gutscheineAktiv.map((g) => ({
      id: g.id,
      titel: g.titel,
      wert: g.wert,
      bedingung: g.bedingung ?? null,
      gueltigVon: g.gueltigVon ?? null,
      gueltigBis: g.gueltigBis,
    })),
  }
  const buchungen = await KundenBuchung.findAll({
    where: { kundeId },
    order: [['id', 'DESC']],
  })
  // Die Box nimmt für den Zustand die aktiven, nicht abgelaufenen Gutscheine
  // (wie früher `stand()`), die VM filtert den Snapshot nach `heute`.
  const gueltige = gutscheineAktiv.filter((g) => g.gueltigBis >= today())
  const zustand = core.zustandAusBuchungen(
    regeln,
    gueltige,
    buchungen.map((b) => b.get({ plain: true }))
  )
  return { snapshot, zustand }
}

describe('composeStand gleicht dem Stand der Box', () => {
  it('Stempel, Prämie, Gutschein (eingelöst, abgelaufen, inaktiv), Storno, inaktive Regel', async () => {
    const regel = async (extra: Record<string, unknown>) =>
      (
        await post('/api/kundenkarten/regeln', 'inhaber', {
          name: 'Brotkarte',
          stempelZiel: 3,
          tageslimit: 3,
          praemie: '1 Brot gratis',
          beschreibung: 'Jedes Brot zählt.',
          aktiv: true,
          ...extra,
        })
      ).body.data.id as number
    const gutschein = async (extra: Record<string, unknown>) =>
      (
        await post('/api/kundenkarten/gutscheine', 'inhaber', {
          titel: 'Frühlingsgruß',
          wert: '10 %',
          bedingung: 'Nur Brötchen',
          gueltigVon: core.addDays(today(), -1),
          gueltigBis: core.addDays(today(), 7),
          aktiv: true,
          ...extra,
        })
      ).body.data.id as number

    const r1 = await regel({})
    await regel({ name: 'Alte Karte', aktiv: false })
    const r3 = await regel({
      name: 'Kaffeekarte',
      stempelZiel: 5,
      beschreibung: '',
    })
    const g1 = await gutschein({})
    await gutschein({
      titel: 'Spätsommer',
      gueltigBis: core.addDays(today(), 2),
    })
    await gutschein({ titel: 'Ruhend', aktiv: false })

    const karte = await neueKarte()
    const kunde = await ExternKunde.findOne({
      where: { kartenNummer: karte.kartennummer },
    })

    const stempel = async (regelId: number, anzahl: number) =>
      post('/api/kundenkarten/stempel', 'verkauf', {
        scanToken: await scan(karte),
        regelId,
        anzahl,
      })
    expect((await stempel(r1, 2)).status).toBe(201)
    const zuStorno = await stempel(r1, 1)
    expect(zuStorno.status).toBe(201)
    expect((await stempel(r3, 1)).status).toBe(201)
    await post(
      `/api/kundenkarten/buchungen/${zuStorno.body.data.buchung.id}/rueckgaengig`,
      'verkauf',
      {}
    ).expect(200)
    expect((await stempel(r1, 1)).status).toBe(201)
    const praemie = await post('/api/kundenkarten/praemie', 'verkauf', {
      scanToken: await scan(karte),
      regelId: r1,
    })
    expect(praemie.status).toBe(201)
    const einl = await post('/api/kundenkarten/gutschein', 'verkauf', {
      scanToken: await scan(karte),
      gutscheinId: g1,
    })
    expect(einl.status).toBe(201)

    const check = async () => {
      const { snapshot, zustand } = await vmSicht(kunde!.id)
      // Zustand und Snapshot gehen durch den Vertrag (so kommen sie auf der VM an)
      const snapPruef = sync.pruefeSnapshot('kundenkarte', {
        version: sync.version(snapshot),
        daten: snapshot,
      })
      expect(snapPruef.ok).toBe(true)
      const zeile = {
        kartennummer: karte.kartennummer,
        status: 'aktiv',
        zustand,
      }
      expect(
        sync.pruefeKartenAnfrage({
          karten: [{ ...zeile, version: sync.zeilenVersion(zeile) }],
        }).ok
      ).toBe(true)
      const vm = core.composeStand(snapPruef.value.daten, zustand, today(), {
        erstelltAt: kunde!.createdAt,
      })
      expect(typeof vm.stand).toBe('string')
      delete vm.stand
      // Kassen- und Stempelhinweise gehen nie an die Kundschaft
      expect(JSON.stringify(vm)).not.toMatch(/kassenHinweis|stempelHinweis/)
      expect(vm.karten.length).toBe(2) // inaktive Regel fehlt
      return vm
    }

    const a = await check()
    // Von Hand aus den Buchungen: Brotkarte 2 + 1 (storniert, zählt nicht) + 1 = 3,
    // Prämie −3 → 0; Kaffeekarte 1. Verlauf neueste zuerst, ohne die Stornierte.
    const am = expect.any(String)
    expect(a).toEqual({
      karten: [
        {
          regelId: r1,
          name: 'Brotkarte',
          beschreibung: 'Jedes Brot zählt.',
          stempelZiel: 3,
          tageslimit: 3,
          praemie: '1 Brot gratis',
          stand: 0,
          praemieBereit: false,
        },
        {
          regelId: r3,
          name: 'Kaffeekarte',
          beschreibung: null,
          stempelZiel: 5,
          tageslimit: 3,
          praemie: '1 Brot gratis',
          stand: 1,
          praemieBereit: false,
        },
      ],
      gutscheine: [
        {
          // „Spätsommer“ (läuft in 2 Tagen ab) ist noch gültig und offen
          id: g1 + 1,
          titel: 'Spätsommer',
          wert: '10 %',
          bedingung: 'Nur Brötchen',
          gueltigVon: core.addDays(today(), -1),
          gueltigBis: core.addDays(today(), 2),
          eingeloestAm: null,
        },
        {
          id: g1,
          titel: 'Frühlingsgruß',
          wert: '10 %',
          bedingung: 'Nur Brötchen',
          gueltigVon: core.addDays(today(), -1),
          gueltigBis: core.addDays(today(), 7),
          eingeloestAm: today(),
        },
      ],
      verlauf: [
        {
          art: 'gutschein',
          anzahl: 0,
          am,
          text: 'Gutschein eingelöst: Frühlingsgruß',
        },
        {
          art: 'praemie',
          anzahl: -3,
          am,
          text: 'Prämie eingelöst (Brotkarte)',
        },
        { art: 'stempel', anzahl: 1, am, text: '1 Stempel' },
        { art: 'stempel', anzahl: 1, am, text: '1 Stempel' },
        { art: 'stempel', anzahl: 2, am, text: '2 Stempel' },
      ],
    })

    // zwei Tage später: der kurze Gutschein ist abgelaufen
    offsetMs = 3 * 86400_000
    const b = await check()
    expect(b.gutscheine.map((g: { id: number }) => g.id)).toEqual([g1])
    expect(b.verlauf).toHaveLength(5)
  })

  it('der Verlauf zeigt höchstens die letzten 10 Buchungen, neueste zuerst', async () => {
    const regel = (
      await post('/api/kundenkarten/regeln', 'inhaber', {
        name: 'Viele Stempel',
        stempelZiel: 20,
        tageslimit: 10,
        praemie: '1 Brot gratis',
        aktiv: true,
      })
    ).body.data.id as number
    const karte = await neueKarte()
    const kunde = await ExternKunde.findOne({
      where: { kartenNummer: karte.kartennummer },
    })
    for (let i = 1; i <= 12; i += 1) {
      await KundenBuchung.create({
        kundeId: kunde!.id,
        art: 'stempel',
        regelId: regel,
        anzahl: i,
        userId: null,
      })
    }
    const { snapshot, zustand } = await vmSicht(kunde!.id)
    const vm = core.composeStand(snapshot, zustand, today(), {
      erstelltAt: kunde!.createdAt,
    })
    expect(vm.verlauf).toHaveLength(10)
    expect(vm.verlauf.map((v: { anzahl: number }) => v.anzahl)).toEqual([
      12, 11, 10, 9, 8, 7, 6, 5, 4, 3,
    ])
    expect(vm.verlauf[0].text).toBe('12 Stempel')
  })
})
