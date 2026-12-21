/**
 * Testhelfer für die öffentliche App der VM (TASK-111 T2): eine App auf einer
 * Datenbank im Arbeitsspeicher mit festem Takt, und eine „Box“, die Anfragen
 * wie in `docs/api/extern-sync.md` signiert und jede Antwort prüft.
 * Nur synthetische Daten.
 */
import { createHash, generateKeyPairSync, KeyObject, randomBytes } from 'crypto'
import * as fs from 'fs'
import type { Application } from 'express'
import * as os from 'os'
import * as path from 'path'
import * as http from 'http'
import request from 'supertest'

import { createVmApp, VmAppOptions, VmHandle } from '../../src/vm/app'
import { defaultSettings } from '../../src/vm/context'
import { openVmDatabase, runVmMigrations } from '../../src/vm/db/database'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const sync = require('../../src/services/extern-sync.core')

/** Dienstag, 2027-03-02, 09:00 Uhr Berlin. */
export const START = new Date('2027-03-02T08:00:00.000Z')
export const BASIS = 'https://api.example.test'

export interface VmTest {
  app: Application
  /** Ein eigener Server je Test auf 127.0.0.1 (supertest nähme sonst `::` und stößt mit anderen Servern zusammen). */
  server: http.Server
  handle: VmHandle
  /** Aktuelle Uhr der VM; `advance` schiebt sie. */
  clock: { now: Date }
  advance: (ms: number) => void
  dir: string
  boxKey: KeyObject
  vmPublic: KeyObject
  vmKey: KeyObject
  boxPublic: KeyObject
  close: () => Promise<void>
  box: Box
}

export interface BoxResponse {
  status: number
  body: any
  headers: Record<string, string>
  /** Antwort trägt eine gültige Signatur der VM (Instanz, Nonce der Anfrage). */
  signed: boolean
  instanz: string | null
  rawText: string
}

export class Box {
  constructor(private readonly t: () => VmTest, private key: KeyObject) {}

  useKey(key: KeyObject) {
    this.key = key
  }

  /** Kopfzeilen einer gültigen Anfrage (Zeit/Nonce lassen sich überschreiben). */
  headers(
    method: string,
    url: string,
    body: Buffer,
    over: { zeit?: number; nonce?: string; inhalt?: string } = {}
  ) {
    const t = this.t()
    const zeit = over.zeit ?? Math.floor(t.clock.now.getTime() / 1000)
    const nonce = over.nonce ?? randomBytes(16).toString('base64url')
    const inhalt =
      over.inhalt ?? createHash('sha256').update(body).digest('hex')
    const text = sync.signaturText('anfrage', {
      methode: method,
      pfad: url,
      zeit,
      nonce,
      inhalt,
    })
    return {
      'X-Bakery-Zeit': String(zeit),
      'X-Bakery-Nonce': nonce,
      'X-Bakery-Inhalt': inhalt,
      'X-Bakery-Signatur': sync.signiere(this.key, text),
    }
  }

  async call(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    json?: unknown,
    over: {
      zeit?: number
      nonce?: string
      inhalt?: string
      raw?: Buffer
    } = {}
  ): Promise<BoxResponse> {
    const t = this.t()
    const body =
      over.raw ?? Buffer.from(json === undefined ? '' : JSON.stringify(json))
    const headers = this.headers(method, url, body, over)
    let req = request(t.server)[method.toLowerCase() as 'get'](url)
    for (const [k, v] of Object.entries(headers)) req = req.set(k, v)
    if (body.length > 0) {
      // Text als String senden: superagent würde einen Buffer mit JSON-Typ umschreiben
      req = over.raw
        ? req.set('Content-Type', 'application/octet-stream').send(body)
        : req
            .set('Content-Type', 'application/json')
            .send(body.toString('utf8'))
    }
    const res = await req.buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = []
      r.on('data', (c: Buffer) => chunks.push(c))
      r.on('end', () => cb(null, Buffer.concat(chunks)))
    })
    const bytes = res.body as Buffer
    const rawText = bytes.toString('utf8')
    let parsed: any = null
    try {
      parsed = JSON.parse(rawText)
    } catch {
      parsed = null
    }
    const geprueft = sync.pruefeAntwort({
      headers: res.headers,
      status: res.status,
      nonce: headers['X-Bakery-Nonce'],
      bodyBytes: bytes,
      schluessel: [t.vmPublic],
      instanz: undefined,
    })
    return {
      status: res.status,
      body: parsed,
      headers: res.headers as Record<string, string>,
      signed: geprueft.ok,
      instanz: geprueft.ok ? geprueft.value.instanz : null,
      rawText,
    }
  }

  hallo() {
    return this.call('POST', '/api/sync/v1/hallo', {})
  }

  /** Snapshot mit passender `version`. */
  snapshot(art: 'sortiment' | 'zeiten' | 'kundenkarte', daten: unknown) {
    return this.call('PUT', `/api/sync/v1/snapshot/${art}`, {
      version: sync.version(daten),
      daten,
    })
  }
}

export const produkte = [
  {
    id: 'p-roggen',
    name: 'Roggenbrot',
    category: 'Brot',
    price: 4.2,
    short_description: 'Kräftig',
    description: 'Mit Sauerteig',
    allergens: ['Gluten'],
    vegan: true,
    seasonal: false,
    image: null,
  },
  {
    id: 'p-broetchen',
    name: 'Brötchen',
    category: 'Brötchen',
    price: 0.6,
    short_description: '',
    description: '',
    allergens: null,
    vegan: null,
    seasonal: false,
    image: null,
  },
]

const tag = { opens: '06:00', closes: '13:00' }

/** Zeiten: Mo geschlossen, sonst 06:00-13:00; Abholtage ab START (Di 02.03.) 14 Tage. */
export function zeitenDaten() {
  const abholtage: Record<string, typeof tag | null> = {}
  for (let i = 0; i < 14; i += 1) {
    const d = new Date(Date.UTC(2027, 2, 2 + i))
    const key = d.toISOString().slice(0, 10)
    abholtage[key] = d.getUTCDay() === 1 ? null : tag
  }
  return {
    zeiten: {
      1: null,
      2: tag,
      3: tag,
      4: tag,
      5: tag,
      6: tag,
      7: tag,
    },
    quelle: 'eingestellt',
    abholtage,
  }
}

export const kundenkarteDaten = {
  regeln: [
    {
      id: 1,
      name: 'Brötchen',
      beschreibung: null,
      stempelZiel: 5,
      tageslimit: 2,
      praemie: 'Ein Brötchen gratis',
    },
  ],
  gutscheine: [],
}

export async function createVmTest(
  over: Partial<VmAppOptions> & { accessLog?: boolean; storage?: string } = {}
): Promise<VmTest> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bakery-vm-test-'))
  const sequelize = await openVmDatabase({
    storage: over.storage ?? ':memory:',
  })
  await runVmMigrations(sequelize, { log: () => undefined })
  const boxPair = generateKeyPairSync('ed25519')
  const vmPair = generateKeyPairSync('ed25519')
  const clock = { now: new Date(START) }
  const app = createVmApp({
    sequelize,
    jwtSecret: randomBytes(48).toString('base64url'),
    boxKeys: () => [boxPair.publicKey],
    vmKey: vmPair.privateKey,
    settings: defaultSettings({
      medienDir: path.join(dir, 'medien'),
      basisUrl: BASIS,
    }),
    now: () => new Date(clock.now),
    accessLog: false,
    limits: {
      registerPerHour: 1000,
      loginPer15Min: 1000,
      ordersPerHour: 1000,
      ordersPerHourIp: 1000,
      ipMax: 10_000,
      accountMax: 10_000,
    },
    ...over,
  })
  const server = http.createServer(app)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const t: VmTest = {
    app,
    server,
    handle: app.locals['vm'] as VmHandle,
    clock,
    advance: (ms) => {
      clock.now = new Date(clock.now.getTime() + ms)
    },
    dir,
    boxKey: boxPair.privateKey,
    boxPublic: boxPair.publicKey,
    vmKey: vmPair.privateKey,
    vmPublic: vmPair.publicKey,
    close: async () => {
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
      await sequelize.close()
      fs.rmSync(dir, { recursive: true, force: true })
    },
    box: null as unknown as Box,
  }
  t.box = new Box(() => t, boxPair.privateKey)
  return t
}

/** Sortiment, Zeiten und Kundenkarte eingespielt und ein `hallo` gesendet: alles „bereit“. */
export async function bereit(t: VmTest) {
  for (const [art, daten] of [
    ['sortiment', { produkte }],
    ['zeiten', zeitenDaten()],
    ['kundenkarte', kundenkarteDaten],
  ] as const) {
    const r = await t.box.snapshot(art, daten)
    if (r.status !== 200) {
      throw new Error(`Snapshot ${art}: ${r.status} ${r.rawText}`)
    }
  }
  const h = await t.box.hallo()
  if (h.status !== 200) throw new Error('hallo fehlgeschlagen')
}
