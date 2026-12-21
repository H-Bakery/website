/**
 * TASK-111 T3b: Box und **echte** VM (`createVmApp`) zusammen. Eine Karte wird
 * bei der VM angelegt, die Theke der Box scannt sie mit dem `qr_schluessel`
 * (unbekannte Karte → sofort abholen), bucht, und der Stand erscheint nach dem
 * Abgleich in der App. Sperrt der Inhaber die Karte auf der Box, endet nach dem
 * Abgleich jede Sitzung auf der VM. Der Abgleich läuft über echtes HTTP auf
 * 127.0.0.1 (Entwicklungs-Schalter), signiert wie im Betrieb. Synthetische Daten.
 */
import type { KeyObject } from 'crypto'
import { mkdtempSync, writeFileSync } from 'fs'
import type { AddressInfo } from 'net'
import { tmpdir } from 'os'
import { join } from 'path'
import request from 'supertest'

import { loadExternSyncConfig } from '../../src/config/env'
import {
  AppSetting,
  ExternKunde,
  ExternSyncGesendet,
  KundenBuchung,
} from '../../src/models'
import { EingangService } from '../../src/services/eingang.service'
import { ExternSync } from '../../src/services/extern-sync'
import { bearer, sessionFor } from '../helpers/auth'
import { createTestApp, TestApp } from '../helpers/createTestApp'
import { makeProductsDir, removeTempDirs } from '../helpers/hqProducts'
import { createVmTest, VmTest } from '../helpers/vmApp'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const core = require('../../src/services/kundenkarte.core')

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
]

let api: TestApp
let vm: VmTest
let sync: ExternSync
let boxKey: KeyObject
const tokens: Record<string, Record<string, string>> = {}
const auth = (token: string) => ({ Authorization: `Bearer ${token}` })

function config(vmUrl: string, vmPub: KeyObject) {
  const dir = mkdtempSync(join(tmpdir(), 'extern-sync-vm-'))
  const keyFile = join(dir, 'extern-sync.key')
  const vmPubFile = join(dir, 'extern-vm.pub')
  writeFileSync(
    keyFile,
    boxKey.export({ type: 'pkcs8', format: 'pem' }) as string,
    { mode: 0o600 }
  )
  writeFileSync(
    vmPubFile,
    vmPub.export({ type: 'spki', format: 'pem' }) as string
  )
  return loadExternSyncConfig({
    EXTERN_SYNC: 'an',
    EXTERN_VM_URL: vmUrl,
    EXTERN_BASIS_URL: vmUrl,
    EXTERN_VM_UNSICHER_LOKAL: '1',
    EXTERN_SYNC_KEY_FILE: keyFile,
    EXTERN_VM_PUBKEY_FILE: vmPubFile,
    EXTERN_VM_PUBKEY_NEU_FILE: join(dir, 'gibt-es-nicht.pub'),
    EXTERN_SYNC_STATE_DIR: dir,
  })
}

beforeAll(async () => {
  const productsDir = makeProductsDir()
  api = await createTestApp({
    app: {
      hqProducts: { productsDir, writeDir: null },
      preorders: { productsDir },
      // dieselbe Verdrahtung wie `app.ts`, nur auf den Abgleich dieses Tests
      kundenkarten: {
        kartenHolen: () => sync.jetzt('scan'),
        abgleichAnstossen: () => sync.jetzt('bedarf'),
      },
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
  // Die VM mit echter Uhr (der Abgleich läuft in Echtzeit); die Box signiert
  // mit dem Schlüssel, dem die VM vertraut, und vertraut dem Schlüssel der VM.
  vm = await createVmTest({ now: () => new Date() })
  const url = `http://127.0.0.1:${(vm.server.address() as AddressInfo).port}`
  boxKey = vm.boxKey
  sync = new ExternSync({
    config: config(url, vm.vmPublic),
    eingang: new EingangService({
      products: () => PRODUKTE.map((p) => ({ id: p.id, name: p.name })),
      variants: () => ({}),
      now: () => new Date(),
    }),
    products: () => PRODUKTE,
  })
  await ExternKunde.destroy({ where: {} })
  await KundenBuchung.destroy({ where: {} })
  await ExternSyncGesendet.destroy({ where: {} })
  await AppSetting.destroy({ where: { key: 'extern_sync_status' } })
})

afterEach(async () => {
  sync.stop()
  await vm.close()
})

async function regelAnlegen(): Promise<number> {
  const res = await request(api.app)
    .post('/api/kundenkarten/regeln')
    .set(tokens['inhaber'])
    .send({
      name: 'Tagesbrot-Karte',
      stempelZiel: 3,
      tageslimit: 2,
      praemie: '1 Tagesbrot gratis',
      kassenHinweis: 'Tagesbrot mit Rabatt 100 % buchen',
      aktiv: true,
    })
  expect(res.status).toBe(201)
  return res.body.data.id as number
}

async function karteBeiDerVm() {
  const res = await request(vm.server).post('/api/extern/kunde/karte').send({})
  expect(res.status).toBe(201)
  return res.body.data as {
    kartennummer: string
    geheimnis: string
    qrSchluessel: string
    sitzung: { token: string }
  }
}

const qr = (k: { kartennummer: string; qrSchluessel: string }) =>
  core.buildQrPayload(
    k.kartennummer,
    core.currentCode(k.qrSchluessel, Date.now()),
    undefined
  ) as string

describe('Karte von der VM an der Theke', () => {
  it('unbekannte Karte → sofort abholen → Scan mit qr_schluessel → Stempel → Stand in der App', async () => {
    await regelAnlegen()
    const karte = await karteBeiDerVm()
    // Die Box kennt die Karte noch nicht
    expect(await ExternKunde.count()).toBe(0)

    const scan = await request(api.app)
      .post('/api/kundenkarten/scan')
      .set(tokens['verkauf'])
      .send({ qr: qr(karte) })
    expect(scan.status).toBe(200)
    expect(scan.body.data.karte.kartennummer.replace('-', '')).toBe(
      karte.kartennummer
    )
    // abgeholt mit dem Schlüssel der VM, der Prüfcode passt dazu
    const kunde = await ExternKunde.findOne({
      where: { kartenNummer: karte.kartennummer },
    })
    expect(kunde?.qrSchluessel).toBe(karte.qrSchluessel)

    const regel = scan.body.data.karte.karten[0]
    const stempel = await request(api.app)
      .post('/api/kundenkarten/stempel')
      .set(tokens['verkauf'])
      .send({
        scanToken: scan.body.data.scanToken,
        regelId: regel.regelId,
        anzahl: 2,
      })
    expect(stempel.status).toBe(201)

    // Nach dem nächsten Abgleich zeigt die App den Stand
    expect((await sync.jetzt()).ok).toBe(true)
    const stand = await request(vm.server)
      .get('/api/extern/kunde/karte')
      .set(auth(karte.sitzung.token))
    expect(stand.status).toBe(200)
    expect(stand.body.data.karten[0]).toMatchObject({
      name: 'Tagesbrot-Karte',
      stand: 2,
    })
    expect(JSON.stringify(stand.body)).not.toMatch(/Rabatt 100/)
  })

  it('Sperren auf der Box beendet nach dem Abgleich die Sitzungen auf der VM', async () => {
    await regelAnlegen()
    const karte = await karteBeiDerVm()
    expect((await sync.jetzt()).ok).toBe(true)
    expect(
      (
        await request(vm.server)
          .get('/api/extern/kunde/karte')
          .set(auth(karte.sitzung.token))
      ).status
    ).toBe(200)

    const gesperrt = await request(api.app)
      .put(`/api/kundenkarten/karten/${karte.kartennummer}/status`)
      .set(tokens['inhaber'])
      .send({ status: 'gesperrt' })
    expect(gesperrt.status).toBe(200)
    // `abgleichAnstossen` läuft im Hintergrund; ein weiterer Aufruf wartet auf das Ende
    await sync.jetzt()

    expect(
      (
        await request(vm.server)
          .get('/api/extern/kunde/karte')
          .set(auth(karte.sitzung.token))
      ).status
    ).toBe(401)
    expect(
      (
        await request(vm.server).post('/api/extern/kunde/anmelden').send({
          kartennummer: karte.kartennummer,
          geheimnis: karte.geheimnis,
        })
      ).status
    ).toBe(401)
    // und an der Theke geht nichts mehr
    await request(api.app)
      .post('/api/kundenkarten/scan')
      .set(tokens['verkauf'])
      .send({ qr: qr(karte) })
      .expect(403)
  })
})
