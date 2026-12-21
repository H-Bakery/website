/**
 * TASK-111 T3a: der Abgleich der Box mit der VM auf der echten Box-API
 * (Migrationen, Modelle, Eingang, Vorbestellungen) gegen eine Attrappe der VM
 * nach dem Vertrag (`tests/helpers/fakeVmSync.ts`). Synthetische Daten.
 */
import { mkdtempSync, readFileSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import request from 'supertest'

import { loadExternSyncConfig } from '../../src/config/env'
import {
  AppSetting,
  AuditLog,
  ExternKunde,
  ExternSyncGesendet,
  KundenScanFehler,
  User,
  InboxEntry,
  KundenBuchung,
  getSequelize,
} from '../../src/models'
import {
  anonymizeInboxEntries,
  EingangService,
} from '../../src/services/eingang.service'
import {
  ExternSync,
  startExternSync,
  stopExternSync,
  externSyncJetzt,
} from '../../src/services/extern-sync'
import {
  leererZustand,
  speichereZustand,
} from '../../src/services/extern-sync/zustand'
import { bearer, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'
import { FakeVm } from '../helpers/fakeVmSync'
import { makeProductsDir, removeTempDirs } from '../helpers/hqProducts'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const core = require('../../src/services/kundenkarte.core')
// eslint-disable-next-line @typescript-eslint/no-var-requires
const waCore = require('../../src/services/whatsapp-antworten.core')

jest.setTimeout(30_000)

const PRODUKTE = [
  {
    id: 'kornbrot-500g',
    name: 'Musterkornbrot 500 g',
    category: 'Brot',
    price: 4.5,
    short_description: 'Kurz',
    description: 'Lang',
    allergens: ['Gluten'],
    vegan: true,
    seasonal: false,
    image: null,
    available: true,
  },
  {
    id: 'musterweck',
    name: 'Musterweck',
    category: 'Kleingebäck',
    price: 0.8,
    short_description: '',
    description: '',
    allergens: null,
    vegan: null,
    seasonal: false,
    image: null,
    available: true,
  },
]

let api: TestApp
let vm: FakeVm
let sync: ExternSync
let eingang: EingangService
let stateDir: string
const tokens: Record<string, Record<string, string>> = {}
const getUserId = async (name: string) =>
  (await User.findOne({ where: { username: name } }))!.id
const today = () => waCore.berlinParts(new Date()).date as string

function configFuer(v: FakeVm, extra: Record<string, string> = {}) {
  const d = v.dateien()
  return loadExternSyncConfig({
    EXTERN_SYNC: 'an',
    EXTERN_VM_URL: 'https://vm.example.test',
    EXTERN_BASIS_URL: 'https://vm.example.test',
    EXTERN_SYNC_KEY_FILE: d.keyFile,
    EXTERN_VM_PUBKEY_FILE: d.vmPubFile,
    EXTERN_VM_PUBKEY_NEU_FILE: d.vmPubNeuFile,
    EXTERN_SYNC_STATE_DIR: stateDir,
    ...extra,
  })
}

function neuerSync(v: FakeVm = vm): ExternSync {
  return new ExternSync({
    config: configFuer(v),
    eingang,
    products: () => PRODUKTE,
    fetch: v.fetch as unknown as typeof fetch,
  })
}

function pickupDay(): string {
  for (let i = 2; i < 10; i += 1) {
    const day = core.addDays(today(), i) as string
    const wd = new Date(`${day}T12:00:00Z`).getUTCDay()
    if (wd >= 2 && wd <= 5) return day
  }
  throw new Error('kein Tag')
}

const eingabe = (extra: Record<string, unknown> = {}) => ({
  positionen: [
    { produktId: 'kornbrot-500g', menge: 2 },
    { produktId: 'musterweck', menge: 3 },
  ],
  abholtag: pickupDay(),
  abholzeit: '09:00',
  name: 'Erika Beispielfrau',
  telefon: '+49 151 00000000',
  anmerkung: 'bitte geschnitten',
  ...extra,
})

beforeAll(async () => {
  const productsDir = makeProductsDir()
  api = await createTestApp({
    app: {
      hqProducts: { productsDir, writeDir: null },
      preorders: { productsDir },
    },
  })
  for (const role of ['inhaber', 'verkauf'] as const) {
    tokens[role] = bearer(await sessionFor(api.app, `test.${role}`, role))
  }
  eingang = new EingangService({
    products: () => PRODUKTE.map((p) => ({ id: p.id, name: p.name })),
    variants: () => ({}),
    now: () => new Date(),
  })
})

afterAll(async () => {
  stopExternSync()
  await api.close()
  removeTempDirs()
})

beforeEach(async () => {
  stateDir = mkdtempSync(join(tmpdir(), 'extern-sync-state-'))
  vm = new FakeVm()
  sync = neuerSync()
  await InboxEntry.destroy({ where: {} })
  await KundenBuchung.destroy({ where: {} })
  await ExternKunde.destroy({ where: {} })
  await ExternSyncGesendet.destroy({ where: {} })
  await AppSetting.destroy({ where: { key: 'extern_sync_status' } })
  await AuditLog.destroy({ where: {} })
})

const anzahl = (pfad: string, methode?: string) =>
  vm.requests.filter(
    (r) => r.pfad.endsWith(pfad) && (!methode || r.methode === methode)
  ).length

describe('ausgeschaltet', () => {
  it('EXTERN_SYNC aus: kein Start, keine einzige Anfrage', async () => {
    const fetchSpy = jest.fn()
    const handle = startExternSync({
      config: loadExternSyncConfig({}),
      eingang,
      products: () => PRODUKTE,
      fetch: fetchSpy as unknown as typeof fetch,
      log: { info: jest.fn(), warn: jest.fn() },
    })
    expect(handle).toBeNull()
    expect(await externSyncJetzt()).toEqual({
      gestartet: false,
      ergebnis: null,
    })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('EXTERN_SYNC an, aber EXTERN_BASIS_URL fehlt: startet nicht, Warnung ohne Werte', () => {
    const warn = jest.fn()
    const d = vm.dateien()
    const handle = startExternSync({
      config: loadExternSyncConfig({
        EXTERN_SYNC: 'an',
        EXTERN_VM_URL: 'https://vm.example.test',
        EXTERN_SYNC_KEY_FILE: d.keyFile,
        EXTERN_VM_PUBKEY_FILE: d.vmPubFile,
      }),
      eingang,
      products: () => PRODUKTE,
      fetch: jest.fn() as unknown as typeof fetch,
      log: { info: jest.fn(), warn },
    })
    expect(handle).toBeNull()
    expect(String(warn.mock.calls[0][0])).toContain('EXTERN_BASIS_URL')
    expect(String(warn.mock.calls[0][0])).not.toContain('vm.example.test')
  })

  it('unlesbare Schlüssel: startet nicht', () => {
    const warn = jest.fn()
    const handle = startExternSync({
      config: loadExternSyncConfig({
        EXTERN_SYNC: 'an',
        EXTERN_VM_URL: 'https://vm.example.test',
        EXTERN_BASIS_URL: 'https://vm.example.test',
        EXTERN_SYNC_KEY_FILE: '/nicht/da/key',
      }),
      eingang,
      products: () => PRODUKTE,
      fetch: jest.fn() as unknown as typeof fetch,
      log: { info: jest.fn(), warn },
    })
    expect(handle).toBeNull()
    expect(String(warn.mock.calls[0][0])).not.toContain('/nicht/da')
  })
})

describe('Abgleich', () => {
  it('Karte abholen, Snapshots, Bestellung → Eingang → Rückfrage → Übernehmen → Status', async () => {
    const karte = vm.neueKarte()
    const bestellung = vm.bestelle(karte.kartennummer, eingabe())
    const r1 = await sync.jetzt()
    expect(r1).toMatchObject({ ok: true, fehler: null })

    // Karte mit dem Schlüssel der VM, quittiert, Zustand hochgeschickt
    const kunde = await ExternKunde.findOne({
      where: { kartenNummer: karte.kartennummer },
    })
    expect(kunde).toMatchObject({
      geheimnisHash: karte.geheimnisHash,
      qrSchluessel: karte.qrSchluessel,
      status: 'aktiv',
    })
    expect(vm.karten[0].quittiert).toBe(true)
    expect(vm.stand.has(karte.kartennummer)).toBe(true)
    // Snapshots
    expect(Object.keys(vm.snapshots).sort()).toEqual([
      'kundenkarte',
      'sortiment',
      'zeiten',
    ])
    const zeiten = vm.snapshots['zeiten'].daten as {
      abholtage: Record<string, unknown>
    }
    expect(Object.keys(zeiten.abholtage)).toHaveLength(46)
    // Bestellung im Eingang, nicht in Vorbestellungen
    const entry = await InboxEntry.findOne({ where: { source: 'app' } })
    expect(entry).toMatchObject({
      status: 'neu',
      externKundeId: kunde!.id,
      vmBestellung: `${vm.instanz}:${bestellung.uid}`,
      reference: bestellung.reference,
    })
    expect(vm.bestellungen[0]).toMatchObject({
      quittiert: true,
      ergebnis: 'eingang',
    })
    // Status „eingegangen“ ging schon hoch
    expect(vm.status.get(bestellung.uid)).toMatchObject({
      status: 'eingegangen',
      kartennummer: karte.kartennummer,
      bestellId: bestellung.bestellId,
      instanz: vm.instanz,
    })

    // Rückfrage → Status rueckfrage mit Text
    await request(api.app)
      .post(`/api/eingang/${entry!.id}/app-rueckfrage`)
      .set(tokens['verkauf'])
      .send({ text: 'Statt Musterweck lieber Mustersemmel?' })
      .expect(200)
    await sync.jetzt()
    expect(vm.status.get(bestellung.uid)).toMatchObject({
      status: 'rueckfrage',
      rueckfrage: 'Statt Musterweck lieber Mustersemmel?',
    })

    // Übernehmen (Vorbestellung speichern) → bestätigt mit Termin
    await request(api.app)
      .post('/api/preorders')
      .set(tokens['verkauf'])
      .send({
        channel: 'shop',
        customerName: 'Erika Beispielfrau',
        customerPhone: '+4915100000000',
        pickupDate: (bestellung.eingabe as { abholtag: string }).abholtag,
        pickupTime: '09:30',
        items: [{ productId: 'kornbrot-500g', quantity: 2 }],
        inboxId: entry!.id,
      })
      .expect(201)
    await sync.jetzt()
    expect(vm.status.get(bestellung.uid)).toMatchObject({
      status: 'bestaetigt',
      rueckfrage: null,
      bestaetigt: {
        abholtag: (bestellung.eingabe as { abholtag: string }).abholtag,
        abholzeit: '09:30',
        storniert: false,
      },
    })

    // unverändert: kein weiterer Status-Push
    const vorher = vm.requests.filter((r) =>
      r.pfad.endsWith('/bestellungen/status')
    ).length
    await sync.jetzt()
    expect(
      vm.requests.filter((r) => r.pfad.endsWith('/bestellungen/status')).length
    ).toBe(vorher)

    // health.sh-Dateien
    expect(existsSync(join(stateDir, 'extern-sync.ok'))).toBe(true)
    expect(existsSync(join(stateDir, 'extern-sync.fehler'))).toBe(false)
  })

  it('Verwerfen → „abgelehnt“', async () => {
    const karte = vm.neueKarte()
    const b = vm.bestelle(karte.kartennummer, eingabe())
    await sync.jetzt()
    const entry = await InboxEntry.findOne({ where: { source: 'app' } })
    await request(api.app)
      .post(`/api/eingang/${entry!.id}/verwerfen`)
      .set(tokens['verkauf'])
      .send({})
      .expect(200)
    await sync.jetzt()
    expect(vm.status.get(b.uid)).toMatchObject({ status: 'abgelehnt' })
  })

  it('verlorene Quittung: derselbe Eintrag, nie ein zweiter', async () => {
    const karte = vm.neueKarte()
    vm.bestelle(karte.kartennummer, eingabe())
    vm.quittungVerlieren = true
    await sync.jetzt()
    expect(vm.bestellungen[0].quittiert).toBe(false)
    expect(await InboxEntry.count({ where: { source: 'app' } })).toBe(1)
    await sync.jetzt()
    expect(vm.bestellungen[0].quittiert).toBe(true)
    expect(await InboxEntry.count({ where: { source: 'app' } })).toBe(1)
  })

  it('hart ungültig: kein Eintrag, Quittung „ungueltig“; weich: Eintrag mit Problem', async () => {
    const karte = vm.neueKarte()
    const hart = vm.bestelle(karte.kartennummer, eingabe({ telefon: '' }))
    const weich = vm.bestelle(
      karte.kartennummer,
      eingabe({ positionen: [{ produktId: 'gibt-es-nicht', menge: 1 }] })
    )
    const kaputt = vm.bestelle(karte.kartennummer, null)
    await sync.jetzt()
    expect(vm.bestellungen.find((b) => b.uid === hart.uid)).toMatchObject({
      quittiert: true,
      ergebnis: 'ungueltig',
    })
    expect(vm.bestellungen.find((b) => b.uid === kaputt.uid)).toMatchObject({
      ergebnis: 'ungueltig',
    })
    const entries = await InboxEntry.findAll({ where: { source: 'app' } })
    expect(entries).toHaveLength(1)
    expect(entries[0].vmBestellung).toBe(`${vm.instanz}:${weich.uid}`)
    const parsed = JSON.parse(entries[0].parsed as string)
    expect(parsed.problems).toContain('produkt_unbekannt')
    expect(parsed.items[0].name).toBe(
      'Artikel gibt-es-nicht (nicht im Sortiment)'
    )
    // der Eintrag zählt in der Verwaltung als „prüfen“
    const dto = (
      await request(api.app)
        .get(`/api/eingang/${entries[0].id}`)
        .set(tokens['verkauf'])
    ).body.data
    expect(dto.attention).toBe(true)
    // Audit ohne Personendaten
    const rows = await AuditLog.findAll({ where: { entity: 'eingang' } })
    expect(JSON.stringify(rows)).not.toMatch(/Beispielfrau|0000000/)
  })

  it('Steuerzeichen im Namen werden in der Betriebsart eingang entfernt', async () => {
    const karte = vm.neueKarte()
    vm.bestelle(
      karte.kartennummer,
      eingabe({ name: 'Erika\u202E Muster\u200B' })
    )
    await sync.jetzt()
    const entry = await InboxEntry.findOne({ where: { source: 'app' } })
    expect(JSON.parse(entry!.parsed as string).name).toBe('Erika Muster')
  })

  it('falsche Antwortsignatur: nichts wird übernommen', async () => {
    const karte = vm.neueKarte()
    vm.bestelle(karte.kartennummer, eingabe())
    vm.falscheSignatur = true
    const r = await sync.jetzt()
    expect(r).toMatchObject({ ok: false, fehler: 'antwort_signatur' })
    expect(await ExternKunde.count()).toBe(0)
    expect(await InboxEntry.count()).toBe(0)
    expect(
      readFileSync(join(stateDir, 'extern-sync.fehler'), 'utf8')
    ).toContain('nicht richtig signiert')
    expect(existsSync(join(stateDir, 'extern-sync.ok'))).toBe(false)
    // nur hallo ging hinaus, sonst nichts
    expect(vm.requests.map((x) => x.pfad.replace(/^.*v1/, ''))).toEqual([
      '/hallo',
    ])
  })

  it('Antwort einer anderen Instanz mitten im Lauf bricht den Lauf ab', async () => {
    // erste Anfrage (hallo) bestimmt die Instanz; danach wechselt sie
    let n = 0
    const original = vm.fetch
    const wechselnd = async (...args: Parameters<typeof original>) => {
      n += 1
      if (n === 2) vm.instanz = 'W'.repeat(22)
      return original(...args)
    }
    const s = new ExternSync({
      config: configFuer(vm),
      eingang,
      products: () => PRODUKTE,
      fetch: wechselnd as unknown as typeof fetch,
    })
    const r = await s.jetzt()
    expect(r).toMatchObject({ ok: false, fehler: 'instanz' })
  })

  it('Instanzwechsel: keine alten Status, Karten werden neu registriert, Hinweis', async () => {
    const karte = vm.neueKarte()
    const alt = vm.bestelle(karte.kartennummer, eingabe())
    await sync.jetzt()
    const entryAlt = await InboxEntry.findOne({ where: { source: 'app' } })
    expect(vm.status.has(alt.uid)).toBe(true)
    const instanzAlt = vm.instanz
    // Die VM-Datenbank ist neu (Neuaufbau): neue Instanz, leer
    vm.zuruecksetzen()
    vm.bodies = []
    expect(vm.instanz).not.toBe(instanzAlt)
    // Rückfrage auf der Box an der **alten** Bestellung
    await request(api.app)
      .post(`/api/eingang/${entryAlt!.id}/app-rueckfrage`)
      .set(tokens['verkauf'])
      .send({ text: 'Alte Rückfrage' })
      .expect(200)
    // Eine neue Bestellung auf der neuen VM (gleiche Karte nach dem Register)
    await sync.jetzt()
    // Karte wurde der neuen VM bekannt gemacht (Box-Karte im Register)
    expect(vm.boxKarten.has(karte.kartennummer)).toBe(true)
    expect(vm.boxKarten.get(karte.kartennummer)).toMatchObject({
      qrSchluessel: karte.qrSchluessel,
    })
    // nichts von der alten Bestellung ging an die neue Instanz
    expect(vm.status.size).toBe(0)
    expect(
      vm.bodies
        .filter((b) => b.pfad.endsWith('/bestellungen/status'))
        .some(() => true)
    ).toBe(false)
    // die gemerkten Status der alten Instanz sind weg, die Karte gilt als gesendet
    expect(
      await ExternSyncGesendet.count({ where: { instanz: instanzAlt } })
    ).toBe(0)
    expect(vm.stand.has(karte.kartennummer)).toBe(true)
    // Audit + Hinweis
    expect(
      await AuditLog.count({ where: { action: 'extern_vm_instanz' } })
    ).toBe(2)
    expect(
      readFileSync(join(stateDir, 'extern-sync.fehler'), 'utf8')
    ).toContain('neu aufgesetzt')
    // Neue Bestellung der neuen Instanz: bekommt **nur** ihren eigenen Status
    const neu = vm.bestelle(karte.kartennummer, eingabe(), {
      bestellId: alt.bestellId, // dieselbe App-Kennung wie die alte
    })
    await sync.jetzt()
    expect(vm.status.has(alt.uid)).toBe(false)
    expect(vm.status.get(neu.uid)).toMatchObject({
      instanz: vm.instanz,
      status: 'rueckfrage', // gleiche Karte + bestellId = dieselbe Bestellung der App
      rueckfrage: 'Alte Rückfrage',
    })
    expect(await InboxEntry.count({ where: { source: 'app' } })).toBe(1)
    const e = await InboxEntry.findOne({ where: { source: 'app' } })
    expect(e!.vmBestellung).toBe(`${vm.instanz}:${neu.uid}`)
  })

  it('Register höchstens einmal je Stunde', async () => {
    vm.neueKarte()
    await sync.jetzt()
    vm.vollabgleichNoetig = true
    vm.boxKarten.clear()
    await sync.jetzt()
    expect(anzahl('/karten/register', 'PUT')).toBe(1)
    vm.vollabgleichNoetig = true
    await sync.jetzt()
    expect(anzahl('/karten/register', 'PUT')).toBe(1)
    const fehler = readFileSync(join(stateDir, 'extern-sync.fehler'), 'utf8')
    expect(fehler).toContain('höchstens einmal je Stunde')
  })

  it('Konflikt: gleiche Nummer, anderer Hash - nicht übernommen, nicht quittiert, Bestellungen und Stände ruhen', async () => {
    const karte = vm.neueKarte()
    const b = vm.bestelle(karte.kartennummer, eingabe())
    await ExternKunde.create({
      kartenNummer: karte.kartennummer,
      geheimnisHash: 'a'.repeat(64),
      qrSchluessel: 'b'.repeat(43),
      status: 'aktiv',
    })
    await sync.jetzt()
    const k = await ExternKunde.findOne({
      where: { kartenNummer: karte.kartennummer },
    })
    expect(k!.geheimnisHash).toBe('a'.repeat(64))
    // nicht quittiert: die VM bietet die Karte weiter an, ein Mensch muss klären
    expect(vm.karten[0].quittiert).toBe(false)
    expect((await sync.status()).kartenKonflikte.map((k) => k.nummer)).toEqual([
      karte.kartennummer,
    ])
    // Bestellung dieser Nummer: nichts im Eingang, nicht quittiert
    expect(await InboxEntry.count()).toBe(0)
    expect(vm.bestellungen[0].quittiert).toBe(false)
    // kein Stand für die Karte
    expect(vm.stand.has(karte.kartennummer)).toBe(false)
    const rows = await AuditLog.findAll({
      where: { action: 'extern_sync_konflikt' },
    })
    expect(rows.length).toBeGreaterThan(0)
    expect(JSON.stringify(rows)).not.toContain(karte.kartennummer)
    const text = readFileSync(join(stateDir, 'extern-sync.fehler'), 'utf8')
    expect(text).toContain('Nummer, die es hier schon gibt')
    expect(text).not.toContain(karte.kartennummer)
    // jeder weitere Lauf legt kein neues Audit an
    const vorher = rows.length
    await sync.jetzt()
    expect(
      await AuditLog.count({ where: { action: 'extern_sync_konflikt' } })
    ).toBe(vorher)
    // geklärt (Hash gleich): Konflikt weg, Bestellung kommt an, Stand geht hoch
    await k!.update({ geheimnisHash: karte.geheimnisHash })
    await sync.jetzt()
    expect((await sync.status()).kartenKonflikte).toEqual([])
    expect(vm.karten[0].quittiert).toBe(true)
    await sync.jetzt()
    expect(await InboxEntry.count()).toBe(1)
    expect(vm.bestellungen.find((x) => x.uid === b.uid)!.quittiert).toBe(true)
    expect(vm.stand.has(karte.kartennummer)).toBe(true)
  })

  it('Karten mit Z… und kaputte Zeilen von der VM werden verworfen', async () => {
    vm.neueKarte('ZABCDE')
    vm.karten.push({
      kartennummer: 'x',
      geheimnisHash: 'nope',
      qrSchluessel: 'y',
      erstelltAm: new Date().toISOString(),
      quittiert: false,
    })
    const gut = vm.neueKarte()
    await sync.jetzt()
    expect(await ExternKunde.count()).toBe(1)
    expect(
      await ExternKunde.findOne({ where: { kartenNummer: gut.kartennummer } })
    ).not.toBeNull()
  })

  it('Deckel Karten: höchstens 500 je Lauf, Meldung ohne Werte', async () => {
    for (let i = 0; i < 520; i += 1) vm.neueKarte()
    // Nummern müssen eindeutig sein
    const nummern = new Set(vm.karten.map((k) => k.kartennummer))
    vm.karten = vm.karten.filter(
      (k, i, a) => a.findIndex((x) => x.kartennummer === k.kartennummer) === i
    )
    expect(nummern.size).toBe(vm.karten.length)
    await sync.jetzt()
    expect(await ExternKunde.count()).toBe(Math.min(500, vm.karten.length))
    if (vm.karten.length > 500) {
      expect(
        readFileSync(join(stateDir, 'extern-sync.fehler'), 'utf8')
      ).toContain('Ungewöhnlich viele neue Karten')
    }
  })

  it('Deckel Bestellungen: ab 100 offenen App-Einträgen wird nichts mehr abgeholt', async () => {
    const karte = vm.neueKarte()
    await sync.jetzt()
    const kunde = (await ExternKunde.findOne({
      where: { kartenNummer: karte.kartennummer },
    }))!
    for (let i = 0; i < 100; i += 1) {
      await InboxEntry.create({
        source: 'app',
        messageId: `app:${kunde.id}:fill-${i}-xxxx`,
        reference: `A-F${String(i).padStart(3, '2')}`,
        status: 'neu',
        receivedAt: new Date(),
        externKundeId: kunde.id,
      })
    }
    vm.bestelle(karte.kartennummer, eingabe())
    const vorher = anzahl('/bestellungen/neu', 'GET')
    await sync.jetzt()
    expect(anzahl('/bestellungen/neu', 'GET')).toBe(vorher)
    expect(vm.bestellungen[0].quittiert).toBe(false)
    expect(
      readFileSync(join(stateDir, 'extern-sync.fehler'), 'utf8')
    ).toContain('Ungewöhnlich viele offene Bestellungen')
  })

  it('unbekannte Karte: Bestellung wartet (nicht quittiert), danach klappt sie', async () => {
    const bestellung = vm.bestelle('K7Q4M2', eingabe())
    await sync.jetzt()
    expect(await InboxEntry.count()).toBe(0)
    expect(vm.bestellungen[0].quittiert).toBe(false)
    expect(
      readFileSync(join(stateDir, 'extern-sync.fehler'), 'utf8')
    ).toContain('Karte hier unbekannt')
    vm.karten.push({
      kartennummer: 'K7Q4M2',
      geheimnisHash: 'c'.repeat(64),
      qrSchluessel: 'd'.repeat(43),
      erstelltAm: new Date().toISOString(),
      quittiert: false,
    })
    await sync.jetzt()
    expect(await InboxEntry.count()).toBe(1)
    expect(vm.bestellungen[0].quittiert).toBe(true)
    expect(bestellung.uid).toBeTruthy()
  })

  it('Sperren der Karte geht als „gesperrt“ hoch', async () => {
    const karte = vm.neueKarte()
    await sync.jetzt()
    await ExternKunde.update(
      { status: 'gesperrt' },
      { where: { kartenNummer: karte.kartennummer } }
    )
    await sync.jetzt()
    expect(vm.stand.get(karte.kartennummer)!.status).toBe('gesperrt')
  })

  it('Rückfrage mit Link wird schon bei der Eingabe abgelehnt', async () => {
    const karte = vm.neueKarte()
    vm.bestelle(karte.kartennummer, eingabe())
    await sync.jetzt()
    const entry = await InboxEntry.findOne({ where: { source: 'app' } })
    for (const text of [
      'Siehe https://example.org',
      'Siehe example.org/x',
      'a\u202Eb',
    ]) {
      const res = await request(api.app)
        .post(`/api/eingang/${entry!.id}/app-rueckfrage`)
        .set(tokens['verkauf'])
        .send({ text })
      expect(res.status).toBe(400)
    }
  })

  it('eine alte Rückfrage mit Link wird nicht gesendet, die anderen Zeilen gehen durch', async () => {
    const karte = vm.neueKarte()
    const a = vm.bestelle(karte.kartennummer, eingabe())
    const b = vm.bestelle(karte.kartennummer, eingabe())
    await sync.jetzt()
    const entryA = await InboxEntry.findOne({
      where: { vmBestellung: `${vm.instanz}:${a.uid}` },
    })
    // direkt in die Datenbank (wie vor der Prüfung): Link in der Rückfrage
    await entryA!.update({ appRueckfrage: 'Rufen Sie an: http://example.org' })
    const entryB = await InboxEntry.findOne({
      where: { vmBestellung: `${vm.instanz}:${b.uid}` },
    })
    await entryB!.update({ appRueckfrage: 'Passt 10 Uhr?' })
    await sync.jetzt()
    expect(vm.status.get(a.uid)).toMatchObject({ status: 'eingegangen' })
    expect(vm.status.get(b.uid)).toMatchObject({
      status: 'rueckfrage',
      rueckfrage: 'Passt 10 Uhr?',
    })
    expect(
      readFileSync(join(stateDir, 'extern-sync.fehler'), 'utf8')
    ).toContain('Bestellstände konnten nicht')
  })

  it('Anonymisierung löscht den Eintrag auf der VM', async () => {
    const karte = vm.neueKarte()
    const b = vm.bestelle(karte.kartennummer, eingabe())
    await sync.jetzt()
    expect(vm.status.has(b.uid)).toBe(true)
    // Rückfrage und Verbindung zur Karte stehen vor der Anonymisierung noch da
    const eintrag = await InboxEntry.findOne({ where: { source: 'app' } })
    await request(api.app)
      .post(`/api/eingang/${eintrag!.id}/app-rueckfrage`)
      .set(tokens['verkauf'])
      .send({ text: 'Rückfrage' })
      .expect(200)
    expect(await InboxEntry.findByPk(eintrag!.id)).toMatchObject({
      appRueckfrage: 'Rückfrage',
      externKundeId: expect.any(Number),
    })
    await getSequelize().transaction((transaction) =>
      anonymizeInboxEntries(transaction, {
        now: new Date(Date.now() + 40 * 86_400_000),
      })
    )
    await sync.jetzt()
    expect(vm.status.has(b.uid)).toBe(false)
    // Box-Seite: Rückfrage, Verbindung zur Karte und Telefon sind weg
    expect(await InboxEntry.findByPk(eintrag!.id)).toMatchObject({
      appRueckfrage: null,
      externKundeId: null,
      phone: null,
    })
    expect(vm.bestellungen.find((x) => x.uid === b.uid)).toBeUndefined()
    expect(
      await ExternSyncGesendet.count({
        where: { instanz: vm.instanz, art: 'bestellung' },
      })
    ).toBe(0)
  })

  it('Status mit falscher Kennung (abweichend) wird nicht ewig wiederholt', async () => {
    const karte = vm.neueKarte()
    const b = vm.bestelle(karte.kartennummer, eingabe())
    await sync.jetzt()
    // Die VM kennt die Bestellung unter anderen Angaben
    b.bestellId = 'anderer-wert-xyz'
    vm.status.clear()
    const entry = await InboxEntry.findOne({ where: { source: 'app' } })
    await entry!.update({ appRueckfrage: 'Neu?' })
    await sync.jetzt()
    expect(vm.status.size).toBe(0)
    expect(
      readFileSync(join(stateDir, 'extern-sync.fehler'), 'utf8')
    ).toContain('unter anderen Angaben')
    const n = anzahl('/bestellungen/status', 'PUT')
    await sync.jetzt()
    expect(anzahl('/bestellungen/status', 'PUT')).toBe(n)
  })

  it('Ereignisse der VM landen im Zustand und (eingang_voll) im Audit', async () => {
    vm.ereignisse.eingang_voll = 2
    vm.ereignisse.heute_nicht_online = 1
    await sync.jetzt()
    const status = await sync.status()
    expect(status.ereignisse.at(-1)).toMatchObject({
      eingang_voll: 2,
      heute_nicht_online: 1,
    })
    expect(
      await AuditLog.count({ where: { action: 'app_eingang_voll' } })
    ).toBe(1)
  })

  it('Uhrabweichung ab 60 s wird gemeldet', async () => {
    vm.uhrVersatzS = 120
    await sync.jetzt()
    expect(
      readFileSync(join(stateDir, 'extern-sync.fehler'), 'utf8')
    ).toContain('Uhren')
  })

  it('Snapshots: unveränderte Version wird nicht noch einmal gesendet; leerer Katalog leert die VM nie', async () => {
    await sync.jetzt()
    const n = anzahl('/snapshot/sortiment', 'PUT')
    await sync.jetzt()
    expect(anzahl('/snapshot/sortiment', 'PUT')).toBe(n)
    const leer = new ExternSync({
      config: configFuer(vm),
      eingang,
      products: () => [],
      fetch: vm.fetch as unknown as typeof fetch,
    })
    vm.snapshots = {}
    await leer.jetzt()
    expect(vm.snapshots['sortiment']).toBeUndefined()
    expect(vm.snapshots['zeiten']).toBeDefined()
  })

  it('kaputter Artikel im Sortiment fällt weg, der Rest geht durch', async () => {
    const s = new ExternSync({
      config: configFuer(vm),
      eingang,
      products: () => [
        ...PRODUKTE,
        { ...PRODUKTE[0], id: 'kaputt', name: 'Zeile\u0085Umbruch' },
      ],
      fetch: vm.fetch as unknown as typeof fetch,
    })
    await s.jetzt()
    const daten = vm.snapshots['sortiment'].daten as {
      produkte: Array<{ id: string }>
    }
    expect(daten.produkte.map((p) => p.id)).toEqual([
      'kornbrot-500g',
      'musterweck',
    ])
    expect(
      readFileSync(join(stateDir, 'extern-sync.fehler'), 'utf8')
    ).toContain('1 Artikel konnten nicht')
  })

  it('Kartenstand = zustandAusBuchungen (Stempel, Verlauf), Version stabil', async () => {
    const karte = vm.neueKarte()
    await sync.jetzt()
    const kunde = (await ExternKunde.findOne({
      where: { kartenNummer: karte.kartennummer },
    }))!
    const { KundenStempelregel } = await import('../../src/models')
    const regel = await KundenStempelregel.create({
      name: 'Brotkarte',
      stempelZiel: 3,
      tageslimit: 2,
      praemie: 'Ein Laib Brot',
    })
    await KundenBuchung.create({
      kundeId: kunde.id,
      art: 'stempel',
      regelId: regel.id,
      anzahl: 2,
    })
    await sync.jetzt()
    const stand = vm.stand.get(karte.kartennummer)!.zustand as {
      stempel: Array<{ regelId: number; stand: number }>
      verlauf: Array<{ text: string }>
    }
    expect(stand.stempel).toEqual([{ regelId: regel.id, stand: 2 }])
    expect(stand.verlauf[0].text).toBe('2 Stempel')
    const n = anzahl('/karten', 'PUT')
    await sync.jetzt()
    expect(anzahl('/karten', 'PUT')).toBe(n)
    await KundenStempelregel.destroy({ where: {} })
  })

  it('nächtlicher Vollabgleich schickt, was die VM anders kennt', async () => {
    const karte = vm.neueKarte()
    const parts = waCore.berlinParts(new Date()) as { date: string }
    karte.erstelltAm = new Date(`${parts.date}T03:00:00`).toISOString()
    const um = (hhmm: string) => () => new Date(`${parts.date}T${hhmm}:00`)
    const bauen = (now: () => Date) => {
      vm.uhr = () => now().getTime()
      return new ExternSync({
        config: configFuer(vm),
        eingang,
        products: () => PRODUKTE,
        fetch: vm.fetch as unknown as typeof fetch,
        now,
      })
    }
    await bauen(um('03:10')).jetzt()
    expect(anzahl('/stand', 'GET')).toBe(0)
    // Die VM hat den Stand verloren (nur der Stand, nicht die Karte)
    vm.stand.clear()
    const lauf = await bauen(um('03:20')).jetzt()
    expect(lauf).toMatchObject({ ok: true })
    expect(vm.stand.has(karte.kartennummer)).toBe(true)
    expect(anzahl('/stand', 'GET')).toBe(2)
    // einmal je Tag
    await bauen(um('03:25')).jetzt()
    expect(anzahl('/stand', 'GET')).toBe(2)
  })

  it('jetzt() während eines Laufs: genau ein Folgelauf, scan höchstens alle 10 s', async () => {
    vm.neueKarte()
    const a = sync.jetzt('bedarf')
    const b = sync.jetzt('bedarf')
    const c = sync.jetzt('bedarf')
    await Promise.all([a, b, c])
    expect(anzahl('/hallo', 'POST')).toBeLessThanOrEqual(2)
    const n = anzahl('/hallo', 'POST')
    await sync.jetzt('scan')
    expect(anzahl('/hallo', 'POST')).toBe(n)
  })

  describe('Review T3b (Theke, Herunterfahren, Anstoß)', () => {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const haengt = (() =>
      new Promise<Response>(() => undefined)) as unknown as typeof fetch
    const thekeQr = (k: { kartennummer: string; qrSchluessel: string }) =>
      core.buildQrPayload(
        k.kartennummer,
        core.currentCode(k.qrSchluessel, Date.now()),
        undefined
      ) as string
    const scanQr = (qr: string) =>
      request(api.app)
        .post('/api/kundenkarten/scan')
        .set(tokens['verkauf'])
        .send({ qr })
    const frischeKarte = () => ({
      kartennummer: core.cardNumberFromBytes(
        require('crypto').randomBytes(6)
      ) as string,
      qrSchluessel: require('crypto').randomBytes(32).toString('base64url'),
    })

    afterEach(async () => {
      await stopExternSync()
      await KundenScanFehler.destroy({ where: {} })
    })

    it('Karte im Nummernkonflikt: 409 karte_konflikt, kein Fehlversuch', async () => {
      const k = frischeKarte()
      await ExternKunde.create({
        kartenNummer: k.kartennummer,
        geheimnisHash: 'x'.repeat(64),
        status: 'aktiv',
        qrSchluessel: k.qrSchluessel,
      })
      await speichereZustand({
        ...leererZustand(),
        kartenKonflikte: [
          {
            nummer: k.kartennummer,
            seit: new Date().toISOString(),
            gesehen: new Date().toISOString(),
          },
        ],
      })
      const vorher = await KundenScanFehler.count()
      const res = await scanQr(thekeQr(k))
      expect(res.status).toBe(409)
      expect(res.body.error).toBe('karte_konflikt')
      expect(res.body.message).toMatch(/den Inhaber informieren/)
      expect(await KundenScanFehler.count()).toBe(vorher)
      // ohne Konflikt geht derselbe Scan durch
      await AppSetting.destroy({ where: { key: 'extern_sync_status' } })
      expect((await scanQr(thekeQr(k))).status).toBe(200)
    })

    it('Scan einer unbekannten Karte hängt nicht, wenn die VM nicht antwortet (höchstens ~3 s)', async () => {
      startExternSync({
        config: configFuer(vm),
        eingang,
        products: () => PRODUKTE,
        fetch: haengt,
      })
      const t0 = Date.now()
      const res = await scanQr(thekeQr(frischeKarte()))
      const dauer = Date.now() - t0
      expect(res.status).toBe(404)
      expect(dauer).toBeGreaterThanOrEqual(2500)
      expect(dauer).toBeLessThan(5000)
    })

    it('Scan holt nicht ab, wenn der letzte Lauf fehlschlug oder die Theke gesperrt ist', async () => {
      startExternSync({
        config: configFuer(vm),
        eingang,
        products: () => PRODUKTE,
        fetch: haengt,
      })
      // letzter Lauf fehlgeschlagen (Fehler jünger als der Erfolg)
      await speichereZustand({
        ...leererZustand(),
        letzterErfolg: new Date(Date.now() - 600_000).toISOString(),
        letzterFehler: {
          code: 'netz',
          text: 'x',
          at: new Date().toISOString(),
        },
      })
      let t0 = Date.now()
      expect((await scanQr(thekeQr(frischeKarte()))).status).toBe(404)
      expect(Date.now() - t0).toBeLessThan(1500)
      // Theke gesperrt (10 Fehlversuche): 429 sofort, ohne Abholen
      await AppSetting.destroy({ where: { key: 'extern_sync_status' } })
      for (let i = 0; i < 10; i += 1)
        await scanQr(thekeQr(frischeKarte())).catch(() => undefined)
      await KundenScanFehler.update(
        { userId: await getUserId('test.verkauf') },
        { where: {} }
      )
      t0 = Date.now()
      const res = await scanQr(thekeQr(frischeKarte()))
      expect(res.status).toBe(429)
      expect(Date.now() - t0).toBeLessThan(1500)
    })

    it('stop() hält auch den ersten Lauf nach dem Start an; idle() wartet auf einen laufenden Lauf, höchstens bis zur Frist', async () => {
      let aufrufe = 0
      const zaehlend = (async (...a: Parameters<typeof fetch>) => {
        aufrufe += 1
        return vm.fetch(...(a as Parameters<typeof vm.fetch>))
      }) as unknown as typeof fetch
      const s1 = new ExternSync({
        config: configFuer(vm),
        eingang,
        products: () => PRODUKTE,
        fetch: zaehlend,
      })
      s1.start()
      s1.stop()
      await sleep(2300)
      expect(aufrufe).toBe(0)
      // läuft ein Lauf, wartet idle() darauf
      let frei: (() => void) | null = null
      const langsam = (async (...a: Parameters<typeof fetch>) => {
        await new Promise<void>((r) => {
          frei = r
          setTimeout(r, 400)
        })
        return vm.fetch(...(a as Parameters<typeof vm.fetch>))
      }) as unknown as typeof fetch
      const s2 = new ExternSync({
        config: configFuer(vm),
        eingang,
        products: () => PRODUKTE,
        fetch: langsam,
      })
      const lauf = s2.jetzt()
      let fertig = false
      void lauf.then(() => (fertig = true))
      await s2.idle(5000)
      expect(fertig).toBe(true)
      expect(frei).not.toBeNull()
      // ein hängender Lauf hält idle() nur bis zur Frist auf
      const s3 = new ExternSync({
        config: configFuer(vm),
        eingang,
        products: () => PRODUKTE,
        fetch: haengt,
      })
      void s3.jetzt()
      const t0 = Date.now()
      await s3.idle(300)
      expect(Date.now() - t0).toBeLessThan(1500)
      // nach stop() startet kein neuer Lauf mehr
      s3.stop()
      expect((await s3.jetzt()).ok).toBe(false)
    })

    it('Rückfrage, Verwerfen und Übernehmen stoßen den Abgleich sofort an (ohne den 60-s-Takt)', async () => {
      startExternSync({
        config: configFuer(vm),
        eingang,
        products: () => PRODUKTE,
        fetch: vm.fetch as unknown as typeof fetch,
      })
      const warte = async (bis: () => boolean) => {
        for (let i = 0; i < 40 && !bis(); i += 1) await sleep(50)
      }
      const a = vm.neueKarte()
      const ba = vm.bestelle(a.kartennummer, eingabe())
      await externSyncJetzt()
      const e1 = await InboxEntry.findOne({
        where: { vmBestellung: `${vm.instanz}:${ba.uid}` },
      })
      expect(e1).not.toBeNull()
      await request(api.app)
        .post(`/api/eingang/${e1!.id}/app-rueckfrage`)
        .set(tokens['verkauf'])
        .send({ text: 'Passt Mittwoch?' })
        .expect(200)
      await warte(() => vm.status.get(ba.uid)?.['status'] === 'rueckfrage')
      expect(vm.status.get(ba.uid)).toMatchObject({ status: 'rueckfrage' })
      await request(api.app)
        .post(`/api/eingang/${e1!.id}/verwerfen`)
        .set(tokens['verkauf'])
        .send({})
        .expect(200)
      await warte(() => vm.status.get(ba.uid)?.['status'] === 'abgelehnt')
      expect(vm.status.get(ba.uid)).toMatchObject({ status: 'abgelehnt' })
      // Übernehmen über „Vorbestellung speichern“
      const bb = vm.bestelle(a.kartennummer, eingabe())
      await externSyncJetzt()
      const e2 = await InboxEntry.findOne({
        where: { vmBestellung: `${vm.instanz}:${bb.uid}` },
      })
      await request(api.app)
        .post('/api/preorders')
        .set(tokens['verkauf'])
        .send({
          channel: 'shop',
          customerName: 'Erika Beispielfrau',
          customerPhone: '+4915100000000',
          pickupDate: (bb.eingabe as { abholtag: string }).abholtag,
          pickupTime: '09:30',
          items: [{ productId: 'kornbrot-500g', quantity: 2 }],
          inboxId: e2!.id,
        })
        .expect(201)
      await warte(() => vm.status.get(bb.uid)?.['status'] === 'bestaetigt')
      expect(vm.status.get(bb.uid)).toMatchObject({ status: 'bestaetigt' })
    })
  })

  describe('Review T3a', () => {
    const fehlerText = () =>
      existsSync(join(stateDir, 'extern-sync.fehler'))
        ? readFileSync(join(stateDir, 'extern-sync.fehler'), 'utf8')
        : ''

    it('Tagesdeckel 2000: wird immer gemeldet, auch wenn die VM „wartend: 0“ lügt; nichts wird abgeholt', async () => {
      await speichereZustand({
        ...leererZustand(),
        kartenHeute: { tag: today(), anzahl: 2000 },
      })
      vm.neueKarte()
      vm.wartendLuegt = true
      await sync.jetzt()
      expect(anzahl('/karten/neu', 'GET')).toBe(0)
      expect(await ExternKunde.count()).toBe(0)
      expect(fehlerText()).toContain('Ungewöhnlich viele neue Karten')
      // Meldung ohne Werte
      expect(fehlerText()).not.toMatch(/2000|\d{4}/)
    })

    it('Laufdeckel 500 gilt über beide Aufrufe (auch den aus den Bestellungen) und wird bei voller Seite gemeldet - trotz „wartend: 0“', async () => {
      const nummern = new Set<string>()
      while (nummern.size < 520) nummern.add(vm.neueKarte().kartennummer)
      vm.karten = vm.karten.filter(
        (k, i, a) => a.findIndex((x) => x.kartennummer === k.kartennummer) === i
      )
      vm.wartendLuegt = true
      // eine Bestellung für eine Karte jenseits des Deckels löst den zweiten Aufruf aus
      vm.bestelle(vm.karten[vm.karten.length - 1].kartennummer, eingabe())
      await sync.jetzt()
      expect(await ExternKunde.count()).toBe(500)
      expect(await InboxEntry.count()).toBe(0)
      expect(fehlerText()).toContain('Ungewöhnlich viele neue Karten')
      const stand = await sync.status()
      expect(stand.kartenHeute.anzahl).toBe(500)
    })

    it('Laufdeckel ohne volle letzte Seite: keine Meldung', async () => {
      vm.neueKarte()
      vm.neueKarte()
      await sync.jetzt()
      expect(fehlerText()).not.toContain('Ungewöhnlich viele neue Karten')
    })

    it('Tageszähler wird gleich nach der Seite gespeichert (auch wenn der Lauf danach abbricht)', async () => {
      vm.neueKarte()
      vm.neueKarte()
      vm.fehlerPfad = '/karten/neu/quittung'
      const r = await sync.jetzt()
      expect(r.ok).toBe(false)
      expect((await sync.status()).kartenHeute.anzahl).toBe(2)
    })

    it('createdAt der VM wird auf die letzten 30 Tage begrenzt', async () => {
      const karte = vm.neueKarte()
      karte.erstelltAm = new Date(Date.now() - 20 * 86_400_000).toISOString()
      const frisch = vm.neueKarte()
      frisch.erstelltAm = new Date(Date.now() + 3_600_000).toISOString()
      await sync.jetzt()
      const k = await ExternKunde.findOne({
        where: { kartenNummer: karte.kartennummer },
      })
      expect(Date.now() - (k!.createdAt as Date).getTime()).toBeLessThan(
        21 * 86_400_000
      )
      const f = await ExternKunde.findOne({
        where: { kartenNummer: frisch.kartennummer },
      })
      if (f)
        expect((f.createdAt as Date).getTime()).toBeLessThanOrEqual(Date.now())
    })

    it('nach einem Instanzwechsel kommt das Register vor der Kartenabholung', async () => {
      vm.neueKarte()
      await sync.jetzt()
      vm.zuruecksetzen()
      vm.neueKarte()
      vm.requests = []
      await sync.jetzt()
      const pfade = vm.requests.map((r) => r.pfad.replace(/^.*v1/, ''))
      expect(pfade.indexOf('/karten/register')).toBeGreaterThan(-1)
      expect(pfade.indexOf('/karten/register')).toBeLessThan(
        pfade.indexOf('/karten/neu')
      )
    })

    it('Snapshots gehen mindestens alle 24 h noch einmal, auch unverändert', async () => {
      await sync.jetzt()
      const n = anzahl('/snapshot/sortiment', 'PUT')
      let jetzt = Date.now()
      const spaeter = new ExternSync({
        config: configFuer(vm),
        eingang,
        products: () => PRODUKTE,
        fetch: vm.fetch as unknown as typeof fetch,
        now: () => new Date(jetzt),
      })
      vm.uhr = () => jetzt
      jetzt += 23 * 3_600_000
      await spaeter.jetzt()
      expect(anzahl('/snapshot/sortiment', 'PUT')).toBe(n)
      jetzt += 2 * 3_600_000
      vm.uhr = () => jetzt
      await spaeter.jetzt()
      expect(anzahl('/snapshot/sortiment', 'PUT')).toBe(n + 1)
      vm.uhr = () => Date.now()
    })

    it('eine signierte, aber unlesbare Antwort auf PUT /karten lässt letzterLaufAb stehen', async () => {
      vm.neueKarte()
      await sync.jetzt()
      const vorher = (await sync.status()).letzterLaufAb
      expect(vorher).not.toBeNull()
      vm.kartenAntwortKaputt = true
      await ExternKunde.update({ status: 'gesperrt' }, { where: {} })
      await sync.jetzt()
      expect((await sync.status()).letzterLaufAb).toBe(vorher)
      expect(fehlerText()).toContain('Kartenstände war nicht lesbar')
      // danach geht es normal weiter und der Stand kommt an
      vm.kartenAntwortKaputt = false
      await sync.jetzt()
      expect((await sync.status()).letzterLaufAb).not.toBe(vorher)
      expect([...vm.stand.values()][0].status).toBe('gesperrt')
    })

    it('Instanz mit „_“: Einträge einer ähnlichen alten Instanz zählen nicht (kein LIKE)', async () => {
      vm.instanz = 'AAAAAAAAAAAAAAAAAAAAXA'
      const karte = vm.neueKarte()
      vm.bestelle(karte.kartennummer, eingabe())
      await sync.jetzt()
      expect(await InboxEntry.count()).toBe(1)
      const alt = vm.requests.filter((r) => r.pfad.endsWith('/status')).length
      vm.zuruecksetzen()
      vm.instanz = 'AAAAAAAAAAAAAAAAAAAA_A'
      await sync.jetzt()
      // der alte Eintrag gehört der alten Instanz: kein Status, keine Meldung
      expect(vm.status.size).toBe(0)
      expect(fehlerText()).not.toContain('Bestellstände konnten nicht')
      expect(alt).toBeGreaterThanOrEqual(0)
    })
  })

  describe('Konflikte frieren keine Karte ein (Re-Review T3a)', () => {
    const fehlerText = () =>
      existsSync(join(stateDir, 'extern-sync.fehler'))
        ? readFileSync(join(stateDir, 'extern-sync.fehler'), 'utf8')
        : ''
    const eintrag = (nummer: string, gesehenVorTagen = 0) => ({
      nummer,
      seit: new Date(Date.now() - 20 * 86_400_000).toISOString(),
      gesehen: new Date(
        Date.now() - gesehenVorTagen * 86_400_000
      ).toISOString(),
    })
    const konfliktKarte = async (nummer: string) => {
      const k = vm.neueKarte(nummer)
      await ExternKunde.create({
        kartenNummer: nummer,
        geheimnisHash: 'a'.repeat(64),
        qrSchluessel: 'b'.repeat(43),
        status: 'aktiv',
      })
      return k
    }

    it('eine neue Nummer ist nie im Konflikt: der Eintrag fällt beim Anlegen weg', async () => {
      const karte = vm.neueKarte()
      await speichereZustand({
        ...leererZustand(),
        instanz: vm.instanz,
        kartenKonflikte: [eintrag(karte.kartennummer)],
      })
      await sync.jetzt()
      expect(await ExternKunde.count()).toBe(1)
      expect((await sync.status()).kartenKonflikte).toEqual([])
    })

    it('ein Instanzwechsel leert die Konfliktliste', async () => {
      const k = await konfliktKarte('K7Q4M2')
      await sync.jetzt()
      expect((await sync.status()).kartenKonflikte).toHaveLength(1)
      vm.zuruecksetzen()
      vm.karten = []
      await sync.jetzt()
      expect((await sync.status()).kartenKonflikte).toEqual([])
      expect(k.kartennummer).toBe('K7Q4M2')
    })

    it('ohne Angebot der VM verfällt ein Eintrag nach 7 Tagen, ein jüngerer bleibt', async () => {
      await speichereZustand({
        ...leererZustand(),
        instanz: vm.instanz,
        kartenKonflikte: [eintrag('K7Q4M2', 8), eintrag('K7Q4M3', 3)],
      })
      await sync.jetzt()
      expect(
        (await sync.status()).kartenKonflikte.map((k) => k.nummer)
      ).toEqual(['K7Q4M3'])
    })

    it('ein erneutes Angebot der VM hält den Eintrag am Leben', async () => {
      await konfliktKarte('K7Q4M2')
      await speichereZustand({
        ...leererZustand(),
        instanz: vm.instanz,
        kartenKonflikte: [eintrag('K7Q4M2', 6)],
      })
      await sync.jetzt()
      const [e] = (await sync.status()).kartenKonflikte
      expect(Date.now() - Date.parse(e.gesehen)).toBeLessThan(60_000)
    })

    it('Konflikte am Anfang der Warteschlange halten neue Karten nicht auf', async () => {
      await konfliktKarte('K7Q4M2')
      await konfliktKarte('K7Q4M3')
      const neu = vm.neueKarte()
      await sync.jetzt()
      expect(
        await ExternKunde.findOne({ where: { kartenNummer: neu.kartennummer } })
      ).not.toBeNull()
      expect(
        vm.karten.find((k) => k.kartennummer === neu.kartennummer)!.quittiert
      ).toBe(true)
      expect((await sync.status()).kartenKonflikte).toHaveLength(2)
      expect(fehlerText()).not.toContain('angehalten')
    })

    it('eine Seite nur aus Konflikten hält die Abholung an und meldet es einmal', async () => {
      await konfliktKarte('K7Q4M2')
      vm.requests = []
      await sync.jetzt()
      expect(fehlerText()).toContain('Abholung ist angehalten')
      expect(
        vm.requests.filter(
          (r) => r.pfad.endsWith('/karten/neu') && r.methode === 'GET'
        )
      ).toHaveLength(1)
    })

    it('über dem Limit (1000) wird nicht verknüpft: Bestellungen und Stände ruhen ganz', async () => {
      const vieleKonflikte = Array.from({ length: 1000 }, (_, i) =>
        eintrag(`X${String(i).padStart(5, '0')}`)
      )
      await speichereZustand({
        ...leererZustand(),
        instanz: vm.instanz,
        kartenKonflikte: vieleKonflikte,
      })
      const gute = vm.neueKarte()
      await sync.jetzt()
      // die gute Karte ist da, danach ruht alles
      await konfliktKarte('K7Q4M2')
      const b = vm.bestelle(gute.kartennummer, eingabe())
      await sync.jetzt()
      const stand = await sync.status()
      expect(stand.kartenKonflikte).toHaveLength(1000)
      expect(stand.kartenKonflikteUeberlauf).not.toBeNull()
      expect(await InboxEntry.count()).toBe(0)
      expect(vm.bestellungen.find((x) => x.uid === b.uid)!.quittiert).toBe(
        false
      )
      expect(fehlerText()).toContain('Sehr viele Karten')
      // der Überlauf verfällt nicht von allein vor 7 Tagen; ein Instanzwechsel löst ihn
      vm.zuruecksetzen()
      vm.karten = []
      await sync.jetzt()
      expect((await sync.status()).kartenKonflikteUeberlauf).toBeNull()
    })
  })
})
