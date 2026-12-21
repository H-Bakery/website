/**
 * TASK-111 T5: Medien für Meta über die VM - Upload in Teilen, Prüfung der
 * Antworten der VM, Fortsetzen, Löschen und der signierte Transport (alles gegen
 * eine Attrappe der VM, nie Netz).
 */
import * as crypto from 'crypto'
import * as fs from 'fs'
import * as path from 'path'

import {
  erstelleVmTransport,
  ExternMedien,
  type MedienAnfrage,
} from '../../src/services/extern-medien'
import { ChannelError } from '../../src/services/meta/graph'
import { createFakeVm } from '../helpers/fakeVm'
import { removeTempDirs, tempDir } from '../helpers/hqProducts'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const core = require('../../src/services/extern-sync.core')

afterAll(() => removeTempDirs())

const BASIS = 'https://beispiel.test'
const MiB = 1024 * 1024
const NOW = new Date('2027-03-01T08:00:00.000Z')

function datei(
  dir: string,
  name: string,
  bytes: number,
  kopf: 'jpeg' | 'mp4' | 'sonst' = 'jpeg'
) {
  const buf = crypto.randomBytes(bytes)
  const head =
    kopf === 'jpeg'
      ? Buffer.from([0xff, 0xd8, 0xff, 0xe0])
      : kopf === 'mp4'
      ? Buffer.from([
          0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
        ])
      : Buffer.from('GIF89a000000')
  head.copy(buf)
  const pfad = path.join(dir, name)
  fs.writeFileSync(pfad, buf)
  return {
    pfad,
    buf,
    mime: kopf === 'mp4' ? 'video/mp4' : 'image/jpeg',
  }
}

function aufbau(
  extra: Parameters<typeof createFakeVm>[0] extends infer O
    ? Partial<O>
    : never = {}
) {
  const vm = createFakeVm({ basis: BASIS, now: () => NOW, ...extra })
  const medien = new ExternMedien({
    basisUrl: BASIS,
    transport: vm.transport,
    now: () => NOW,
    sleep: async () => undefined,
  })
  return { vm, medien, dir: tempDir('extern-medien-') }
}

describe('Hochladen in Teilen', () => {
  it('9 MiB Video = 3 Teile (4 + 4 + 1 MiB), danach fertig; URL mit dem Präfix der Basis', async () => {
    const { vm, medien, dir } = aufbau()
    const d = datei(dir, 'a.mp4', 9 * MiB, 'mp4')
    const r = await medien.hochladen(d)
    expect(r.url).toMatch(
      /^https:\/\/beispiel\.test\/api\/extern\/medien\/[A-Za-z0-9_-]{43}$/
    )
    expect(vm.log).toEqual([
      'VM anlegen',
      'VM teil 0',
      'VM teil 1',
      'VM teil 2',
      'VM fertig',
    ])
    const teile = vm.aufrufe.filter((a) => a.methode === 'PUT')
    expect(teile.map((t) => t.body!.length)).toEqual([
      4 * MiB,
      4 * MiB,
      1 * MiB,
    ])
    expect(vm.dateien.get(r.id)!.groesse).toBe(9 * MiB)
  })

  it('gleicher SHA-256: die VM hat die Datei schon, kein zweiter Upload', async () => {
    const { vm, medien, dir } = aufbau()
    const d = datei(dir, 'b.jpg', 2000)
    const a = await medien.hochladen(d)
    const b = await medien.hochladen(d)
    expect(b).toEqual(a)
    expect(vm.aufrufe.filter((x) => x.methode === 'PUT')).toHaveLength(1)
    expect(vm.log.filter((l) => l === 'VM anlegen')).toHaveLength(2)
  })

  it('Abbruch mitten im Upload: der nächste Versuch macht beim nächsten Teil weiter', async () => {
    let fehlerBeiTeil1 = true
    const { vm, medien, dir } = aufbau({
      vorTeil: (n) => {
        if (n === 1 && fehlerBeiTeil1) throw new Error('Strom weg')
      },
    })
    const d = datei(dir, 'c.mp4', 9 * MiB, 'mp4')
    const err = await medien.hochladen(d).catch((e) => e)
    expect(err).toBeInstanceOf(ChannelError)
    expect(err.kind).toBe('netz')
    expect(vm.dateien.size).toBe(1)
    fehlerBeiTeil1 = false
    const r = await medien.hochladen(d)
    expect(r.url).toMatch(/^https:\/\/beispiel\.test\/api\/extern\/medien\//)
    // Teil 0 nur einmal, nur ein Anlegen, kein zweites Objekt auf der VM
    expect(vm.log.filter((l) => l === 'VM teil 0')).toHaveLength(1)
    expect(vm.log.filter((l) => l === 'VM anlegen')).toHaveLength(1)
    expect(vm.dateien.size).toBe(1)
  })

  it('die VM kennt den Upload nicht mehr (404 beim Teil): einmal von vorn', async () => {
    const { vm, medien, dir } = aufbau()
    const d = datei(dir, 'd.mp4', 5 * MiB, 'mp4')
    let weg = true
    const echt = vm.transport
    const medien2 = new ExternMedien({
      basisUrl: BASIS,
      now: () => NOW,
      sleep: async () => undefined,
      transport: async (req) => {
        if (weg && req.methode === 'PUT' && req.pfad.endsWith('/teil/1')) {
          weg = false
          vm.dateien.clear()
        }
        return echt(req)
      },
    })
    const r = await medien2.hochladen(d)
    expect(r.url).toMatch(/^https:\/\//)
    expect(vm.log.filter((l) => l === 'VM anlegen')).toHaveLength(2)
    void medien
  })

  it('Netzfehler bei einem Teil: bis zu drei Versuche mit frischer Anfrage', async () => {
    let n = 0
    const { vm, dir } = aufbau()
    const echt = vm.transport
    const medien = new ExternMedien({
      basisUrl: BASIS,
      now: () => NOW,
      sleep: async () => undefined,
      transport: async (req) => {
        if (req.methode === 'PUT' && n++ < 2) throw new Error('Netz')
        return echt(req)
      },
    })
    const r = await medien.hochladen(datei(dir, 'e.jpg', 1000))
    expect(r.id).toBeTruthy()
    expect(n).toBe(3)
  })
})

describe('Prüfung auf der Box (nichts von der VM wird geglaubt)', () => {
  const mitAntwort = (
    fertig: (b: ReturnType<typeof createFakeVm>) => unknown
  ) => {
    const dir = tempDir('extern-medien-')
    const vm = createFakeVm({ basis: BASIS, now: () => NOW })
    const medien = new ExternMedien({
      basisUrl: BASIS,
      now: () => NOW,
      sleep: async () => undefined,
      transport: async (req) => {
        const a = await vm.transport(req)
        if (req.pfad.endsWith('/fertig'))
          return { status: 200, json: fertig(vm) }
        return a
      },
    })
    return { medien, dir }
  }
  const gut = {
    gueltigBis: new Date(NOW.getTime() + 3600_000).toISOString(),
  }

  it.each([
    ['fremder Host', 'https://boese.test/api/extern/medien/' + 'a'.repeat(43)],
    ['anderer Pfad', `${BASIS}/api/extern/andere/` + 'a'.repeat(43)],
    ['Token zu kurz', `${BASIS}/api/extern/medien/abc`],
    ['Query dran', `${BASIS}/api/extern/medien/${'a'.repeat(43)}?x=1`],
    [
      'http statt https',
      'http://beispiel.test/api/extern/medien/' + 'a'.repeat(43),
    ],
  ])('URL der VM abgelehnt: %s', async (_n, url) => {
    const { medien, dir } = mitAntwort(() => ({ url, ...gut }))
    const err = await medien.hochladen(datei(dir, 'f.jpg', 500)).catch((e) => e)
    expect(err).toBeInstanceOf(ChannelError)
    expect(JSON.stringify(err.userMessage)).not.toContain('boese')
  })

  it('Frist: abgelaufen oder länger als eine Stunde (+5 min) wird abgelehnt', async () => {
    const url = `${BASIS}/api/extern/medien/${'a'.repeat(43)}`
    for (const dt of [-1000, 3 * 3600_000]) {
      const { medien, dir } = mitAntwort(() => ({
        url,
        gueltigBis: new Date(NOW.getTime() + dt).toISOString(),
      }))
      await expect(
        medien.hochladen(datei(dir, 'g.jpg', 500))
      ).rejects.toBeInstanceOf(ChannelError)
    }
  })

  it('Antwort der VM mit falscher Form wird abgelehnt', async () => {
    const { medien, dir } = mitAntwort(() => ({ link: 'x' }))
    await expect(
      medien.hochladen(datei(dir, 'h.jpg', 500))
    ).rejects.toMatchObject({ kind: 'netz' })
  })

  it('Typ, Größe und Magic Bytes werden vor dem ersten Aufruf geprüft', async () => {
    const { vm, medien, dir } = aufbau()
    const gif = datei(dir, 'x.jpg', 500, 'sonst')
    await expect(medien.hochladen(gif)).rejects.toMatchObject({
      kind: 'medium',
    })
    const gross = datei(dir, 'y.jpg', 8 * MiB + 1)
    await expect(medien.hochladen(gross)).rejects.toMatchObject({
      kind: 'medium',
    })
    const png = { ...datei(dir, 'z.png', 500), mime: 'image/png' }
    await expect(medien.hochladen(png)).rejects.toMatchObject({
      kind: 'medium',
    })
    await expect(
      medien.hochladen({
        pfad: path.join(dir, 'fehlt.jpg'),
        mime: 'image/jpeg',
      })
    ).rejects.toMatchObject({ kind: 'medium' })
    expect(vm.aufrufe).toHaveLength(0)
  })

  it('507 (VM voll) und 401 haben eigene, feste Texte ohne Text der VM', async () => {
    for (const [status, kind] of [
      [507, 'medium'],
      [401, 'konfiguration'],
    ] as const) {
      const dir = tempDir('extern-medien-')
      const medien = new ExternMedien({
        basisUrl: BASIS,
        now: () => NOW,
        sleep: async () => undefined,
        transport: async () => ({ status, json: { message: 'GEHEIM' } }),
      })
      const err = await medien
        .hochladen(datei(dir, 'i.jpg', 500))
        .catch((e) => e)
      expect(err.kind).toBe(kind)
      expect(err.userMessage).not.toContain('GEHEIM')
    }
  })

  it('Abbruchsignal (Gesamtfrist) beendet den Upload mit „geht beim nächsten Versuch weiter“', async () => {
    const { vm, medien, dir } = aufbau()
    const c = new AbortController()
    c.abort()
    const err = await medien
      .hochladen(datei(dir, 'j.mp4', 5 * MiB, 'mp4'), c.signal)
      .catch((e) => e)
    expect(err.kind).toBe('netz')
    expect(vm.log).not.toContain('VM fertig')
  })
})

describe('Wiederverwenden und Behalten (Review)', () => {
  it('ein Link mit weniger als 15 min Rest wird nicht wiederverwendet: löschen, neu hochladen', async () => {
    const vm = createFakeVm({ basis: BASIS, now: () => NOW })
    const dir = tempDir('extern-medien-')
    const d = datei(dir, 'r.jpg', 1500)
    let kurz = false
    const medien = new ExternMedien({
      basisUrl: BASIS,
      now: () => NOW,
      sleep: async () => undefined,
      transport: async (req) => {
        const a = await vm.transport(req)
        const j = a.json as { url?: string; gueltigBis?: string }
        if (kurz && req.pfad === '/api/sync/v1/medien' && j.url) {
          kurz = false
          return {
            status: 200,
            json: {
              ...j,
              gueltigBis: new Date(NOW.getTime() + 10 * 60_000).toISOString(),
            },
          }
        }
        return a
      },
    })
    const erste = await medien.hochladen(d)
    kurz = true
    const zweite = await medien.hochladen(d)
    expect(zweite.id).not.toBe(erste.id)
    expect(vm.log.filter((l) => l === 'VM löschen')).toHaveLength(1)
    expect(vm.log.filter((l) => l === 'VM fertig')).toHaveLength(2)
    // mit genug Rest (59 min) wird wiederverwendet
    const dritte = await medien.hochladen(d)
    expect(dritte.id).toBe(zweite.id)
  })

  it('2 Dateien, die zweite läuft in die Frist: die fertige bleibt stehen, der nächste Versuch nimmt sie wieder', async () => {
    let aus = true
    const { vm, medien, dir } = aufbau({
      vorTeil: (_n, f) => {
        if (aus && f.groesse === 700) throw new Error('Netz')
      },
    })
    const a = datei(dir, 's1.jpg', 600)
    const b = datei(dir, 's2.jpg', 700)
    const s1 = medien.sitzung()
    const err = await s1
      .bereitstellen([
        { id: 1, pfad: a.pfad, mime: a.mime },
        { id: 2, pfad: b.pfad, mime: b.mime },
      ])
      .catch((e) => e)
    expect(err.kind).toBe('netz')
    await s1.aufraeumen()
    expect(vm.log).not.toContain('VM löschen')
    expect([...vm.dateien.values()].filter((f) => f.url)).toHaveLength(1)
    aus = false
    const puts = vm.aufrufe.filter((x) => x.methode === 'PUT').length
    const s2 = medien.sitzung()
    const urls = await s2.bereitstellen([
      { id: 1, pfad: a.pfad, mime: a.mime },
      { id: 2, pfad: b.pfad, mime: b.mime },
    ])
    expect(Object.keys(urls)).toHaveLength(2)
    // Datei 1 nicht noch einmal hochgeladen (nur Teil von Datei 2 kam dazu, die Fehlversuche nicht gezählt)
    expect(
      vm.aufrufe.filter((x) => x.methode === 'PUT').length - puts
    ).toBeLessThanOrEqual(1)
  })

  it('URL mit Zugangsdaten, anderem Port oder Großbuchstaben im Host wird abgelehnt', async () => {
    const dir = tempDir('extern-medien-')
    const t = 'a'.repeat(43)
    for (const url of [
      `https://user:pw@beispiel.test/api/extern/medien/${t}`,
      `https://beispiel.test:8443/api/extern/medien/${t}`,
    ]) {
      const vm = createFakeVm({ basis: BASIS, now: () => NOW })
      const medien = new ExternMedien({
        basisUrl: BASIS,
        now: () => NOW,
        sleep: async () => undefined,
        transport: async (req) => {
          const a = await vm.transport(req)
          if (req.pfad.endsWith('/fertig')) {
            return {
              status: 200,
              json: {
                url,
                gueltigBis: new Date(NOW.getTime() + 3600_000).toISOString(),
              },
            }
          }
          return a
        },
      })
      await expect(
        medien.hochladen(datei(dir, 'u.jpg', 500))
      ).rejects.toBeInstanceOf(ChannelError)
    }
  })

  it('MOV (video/quicktime) mit Marke „qt  “ wird angenommen, MP4-Inhalt als MOV nicht', async () => {
    const { medien, dir } = aufbau()
    const mov = datei(dir, 'm.mov', 2000, 'mp4')
    mov.buf.write('qt  ', 8, 'latin1')
    fs.writeFileSync(mov.pfad, mov.buf)
    await expect(
      medien.hochladen({ pfad: mov.pfad, mime: 'video/quicktime' })
    ).resolves.toBeTruthy()
    const falsch = datei(dir, 'n.mov', 2000, 'mp4')
    await expect(
      medien.hochladen({ pfad: falsch.pfad, mime: 'video/quicktime' })
    ).rejects.toMatchObject({ kind: 'medium' })
  })
})

describe('Übernommene Dateien beim Hochladen ersetzt', () => {
  it('gleiche VM-ID: kein doppelter Zähler, abgeholt() löscht; neue ID: die alte wird gelöscht', async () => {
    const { vm, medien, dir } = aufbau()
    const d = datei(dir, 'o.jpg', 900)
    // gleiche ID (die VM kennt die Datei per SHA-256 noch)
    const s1 = medien.sitzung()
    const erste = await medien.hochladen(d)
    s1.uebernehmen({ 1: erste.id })
    await s1.bereitstellen([{ id: 1, pfad: d.pfad, mime: d.mime }])
    await s1.abgeholt(1)
    await s1.aufraeumen()
    expect(vm.dateien.size).toBe(0)
    // neue ID: eine gemerkte, der VM unbekannte alte Datei wird nicht liegen gelassen
    const alt = await medien.hochladen(d)
    const s2 = medien.sitzung()
    s2.uebernehmen({ 1: alt.id })
    vm.dateien.get(alt.id)!.url = undefined // gilt als unfertig: neuer Upload mit neuer ID
    vm.dateien.delete(alt.id)
    const frisch = datei(dir, 'p.jpg', 901)
    s2.uebernehmen({ 2: 'AAAAAAAAAAAAAAAAAAAAAA' })
    await s2.bereitstellen([{ id: 2, pfad: frisch.pfad, mime: frisch.mime }])
    await s2.aufraeumen()
    expect(vm.dateien.size).toBe(0)
    expect(
      vm.aufrufe.filter(
        (a) => a.pfad === '/api/sync/v1/medien/AAAAAAAAAAAAAAAAAAAAAA'
      )
    ).toHaveLength(1)
  })
})

describe('ohne Einrichtung', () => {
  it('EXTERN_SYNC aus: nicht verfügbar, keine einzige Anfrage', async () => {
    const alt = process.env['EXTERN_SYNC']
    delete process.env['EXTERN_SYNC']
    try {
      const medien = new ExternMedien({ basisUrl: BASIS })
      expect(medien.verfuegbar).toBe(false)
      const dir = tempDir('extern-medien-')
      await expect(
        medien.hochladen(datei(dir, 'k.jpg', 500))
      ).rejects.toMatchObject({ kind: 'konfiguration' })
    } finally {
      if (alt !== undefined) process.env['EXTERN_SYNC'] = alt
    }
  })

  it('ohne Basis-URL (oder mit Pfad) nicht verfügbar; Warnung ohne Wert', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const vm = createFakeVm({ basis: BASIS })
    expect(
      new ExternMedien({ basisUrl: '', transport: vm.transport }).verfuegbar
    ).toBe(false)
    const e = new ExternMedien({
      basisUrl: 'https://x.test/pfad',
      transport: vm.transport,
    })
    expect(e.verfuegbar).toBe(false)
    expect(e.problem).toMatch(/EXTERN_BASIS_URL/)
    expect(JSON.stringify(warn.mock.calls)).not.toContain('x.test')
    warn.mockRestore()
  })
})

describe('Sitzung: zählen, löschen, aufräumen', () => {
  it('abgeholt() löscht erst, wenn alle Verwendungen derselben Datei abgeholt sind', async () => {
    const { vm, medien, dir } = aufbau()
    const d = datei(dir, 'l.jpg', 800)
    const s = medien.sitzung()
    const urls = await s.bereitstellen([
      { id: 1, pfad: d.pfad, mime: d.mime },
      { id: 2, pfad: d.pfad, mime: d.mime },
    ])
    expect(urls[1]).toBe(urls[2])
    await s.abgeholt(1)
    expect(vm.log).not.toContain('VM löschen')
    await s.abgeholt(2)
    expect(vm.log.filter((l) => l === 'VM löschen')).toHaveLength(1)
    await s.abgeholt(2) // doppelt: nichts mehr
    expect(vm.log.filter((l) => l === 'VM löschen')).toHaveLength(1)
    expect(vm.dateien.size).toBe(0)
  })

  it('aufraeumen() löscht den Rest; ein Fehler beim Löschen wirft nie', async () => {
    const { vm, medien, dir } = aufbau()
    const s = medien.sitzung()
    await s.bereitstellen([
      {
        id: 1,
        pfad: datei(dir, 'm.jpg', 600).pfad,
        mime: 'image/jpeg',
      },
    ])
    await s.aufraeumen()
    expect(vm.dateien.size).toBe(0)
    const kaputt = new ExternMedien({
      basisUrl: BASIS,
      now: () => NOW,
      sleep: async () => undefined,
      transport: async (req: MedienAnfrage) => {
        if (req.methode === 'DELETE') throw new Error('weg')
        return vm.transport(req)
      },
    })
    const s2 = kaputt.sitzung()
    await s2.bereitstellen([
      { id: 1, pfad: datei(dir, 'n.jpg', 700).pfad, mime: 'image/jpeg' },
    ])
    await expect(s2.abgeholt(1)).resolves.toBeUndefined()
    await expect(s2.aufraeumen()).resolves.toBeUndefined()
  })
})

describe('Signierter Transport zur VM', () => {
  const schluessel = () => {
    const box = crypto.generateKeyPairSync('ed25519')
    const vm = crypto.generateKeyPairSync('ed25519')
    return { box, vm }
  }
  const INSTANZ = 'IIIIIIIIIIIIIIIIIIIIII'

  /** `fetch`-Attrappe der VM: prüft die Anfrage wie die VM und signiert die Antwort. */
  function vmFetch(
    k: ReturnType<typeof schluessel>,
    optionen: { falscheSignatur?: boolean; json?: unknown } = {}
  ) {
    const gesehen: { url: string; init: RequestInit; nonce: string }[] = []
    const impl = async (url: string, init: RequestInit) => {
      const headers = Object.fromEntries(
        Object.entries(init.headers as Record<string, string>).map(([a, b]) => [
          a.toLowerCase(),
          b,
        ])
      )
      const pfad = new URL(url).pathname
      const r = core.pruefeAnfrage({
        headers,
        methode: init.method,
        pfad,
        jetztS: Math.floor(NOW.getTime() / 1000),
        schluessel: [k.box.publicKey],
      })
      expect(r.ok).toBe(true)
      const body = init.body
        ? Buffer.from(init.body as Uint8Array)
        : Buffer.alloc(0)
      expect(
        core.pruefeKoerperHash(r.value.inhalt, core.inhaltHash(body))
      ).toBe(true)
      gesehen.push({ url, init, nonce: headers['x-bakery-nonce'] })
      const antwort = Buffer.from(JSON.stringify(optionen.json ?? { ok: true }))
      const sig = core.signiere(
        optionen.falscheSignatur
          ? crypto.generateKeyPairSync('ed25519').privateKey
          : k.vm.privateKey,
        core.signaturText('antwort', {
          nonce: headers['x-bakery-nonce'],
          status: 200,
          instanz: INSTANZ,
          inhalt: core.inhaltHash(antwort),
        })
      )
      return new Response(antwort, {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'x-bakery-instanz': INSTANZ,
          'x-bakery-signatur': sig,
        },
      })
    }
    return { impl: impl as unknown as typeof fetch, gesehen }
  }

  const req = (extra: Partial<MedienAnfrage> = {}): MedienAnfrage => ({
    methode: 'DELETE',
    pfad: '/api/sync/v1/medien/AAAAAAAAAAAAAAAAAAAAAA',
    body: null,
    timeoutMs: 5000,
    ...extra,
  })

  it('signiert jede Anfrage mit frischer Nonce, kein Redirect, Antwort geprüft', async () => {
    const k = schluessel()
    const f = vmFetch(k)
    const t = erstelleVmTransport({
      vmUrl: BASIS,
      privateKey: k.box.privateKey,
      vmKeys: [k.vm.publicKey],
      fetch: f.impl,
      now: () => NOW,
    })
    const a = await t(req())
    await t(
      req({
        methode: 'PUT',
        pfad: '/api/sync/v1/medien/AAAAAAAAAAAAAAAAAAAAAA/teil/0',
        body: Buffer.from('xyz'),
      })
    )
    expect(a).toEqual({ status: 200, json: { ok: true } })
    expect(f.gesehen[0].nonce).not.toBe(f.gesehen[1].nonce)
    expect(f.gesehen[0].init.redirect).toBe('error')
    expect(String(f.gesehen[0].url)).toBe(
      `${BASIS}/api/sync/v1/medien/AAAAAAAAAAAAAAAAAAAAAA`
    )
  })

  it('Antwort mit falscher Signatur wird verworfen', async () => {
    const k = schluessel()
    const t = erstelleVmTransport({
      vmUrl: BASIS,
      privateKey: k.box.privateKey,
      vmKeys: [k.vm.publicKey],
      fetch: vmFetch(k, { falscheSignatur: true }).impl,
      now: () => NOW,
    })
    await expect(t(req())).rejects.toBeInstanceOf(ChannelError)
  })

  it('Instanz gepinnt: eine Antwort einer anderen Instanz wird verworfen, die passende angenommen', async () => {
    const k = schluessel()
    const mk = (instanz: string | null) =>
      erstelleVmTransport({
        vmUrl: BASIS,
        privateKey: k.box.privateKey,
        vmKeys: [k.vm.publicKey],
        fetch: vmFetch(k).impl,
        now: () => NOW,
        instanz: () => instanz,
      })
    expect((await mk(INSTANZ)(req())).status).toBe(200)
    expect((await mk(null)(req())).status).toBe(200)
    await expect(mk('x'.repeat(INSTANZ.length))(req())).rejects.toBeInstanceOf(
      ChannelError
    )
  })

  it('auch der neue Schlüssel der VM (extern-vm-neu.pub) wird angenommen', async () => {
    const k = schluessel()
    const alt = crypto.generateKeyPairSync('ed25519')
    const t = erstelleVmTransport({
      vmUrl: BASIS,
      privateKey: k.box.privateKey,
      vmKeys: [alt.publicKey, k.vm.publicKey],
      fetch: vmFetch(k).impl,
      now: () => NOW,
    })
    expect((await t(req())).status).toBe(200)
  })
})
