/**
 * TASK-111 T3a: HTTP-Client und Konfiguration des Abgleichs - nur Netz und
 * Schlüssel, keine Datenbank. Synthetische Daten.
 */
import { writeFileSync } from 'fs'

import { loadExternSyncConfig } from '../../src/config/env'
import {
  ladeSchluesselDateien,
  SyncClient,
  SyncError,
} from '../../src/services/extern-sync/client'
import { FakeVm } from '../helpers/fakeVmSync'

function client(vm: FakeVm, fetchImpl?: typeof fetch) {
  const d = vm.dateien()
  return new SyncClient({
    baseUrl: 'https://vm.example.test',
    keys: () => ladeSchluesselDateien(d),
    fetch: fetchImpl ?? (vm.fetch as unknown as typeof fetch),
  })
}

describe('SyncClient', () => {
  it('signiert, prüft die Antwort und liefert die Instanz', async () => {
    const vm = new FakeVm()
    const r = await client(vm).anfrage('POST', '/hallo', {
      body: { client: 'box' },
    })
    expect(r.instanz).toBe(vm.instanz)
    expect(r.gewechselt).toBe(false)
  })

  it('jede Anfrage hat eine frische Nonce (Wiederholung wird nicht als Replay abgewiesen)', async () => {
    const vm = new FakeVm()
    const c = client(vm)
    await c.anfrage('POST', '/hallo', { body: { client: 'box' } })
    await c.anfrage('POST', '/hallo', { body: { client: 'box' } })
    expect(vm.nonces.size).toBe(2)
  })

  it('Antwort mit fremdem Schlüssel wird verworfen', async () => {
    const vm = new FakeVm()
    vm.falscheSignatur = true
    await expect(
      client(vm).anfrage('POST', '/hallo', { body: {} })
    ).rejects.toMatchObject({ code: 'antwort_signatur' })
  })

  it('Weiterleitung ist ein Fehler (redirect: error), nie ein Folgen', async () => {
    const vm = new FakeVm()
    const spy = jest.fn(async () => {
      throw new TypeError('redirect')
    })
    await expect(
      client(vm, spy as unknown as typeof fetch).anfrage('GET', '/stand')
    ).rejects.toMatchObject({ code: 'netz' })
  })

  it('der Aufruf geht nur an die feste Adresse, mit redirect error', async () => {
    const vm = new FakeVm()
    const spy = jest.fn(vm.fetch)
    await client(vm, spy as unknown as typeof fetch).anfrage('POST', '/hallo', {
      body: {},
    })
    const [url, init] = spy.mock.calls[0] as unknown as [URL, RequestInit]
    expect(String(url)).toBe('https://vm.example.test/api/sync/v1/hallo')
    expect(init.redirect).toBe('error')
  })

  it('Antwort über 1 MiB bricht ab', async () => {
    const vm = new FakeVm()
    const gross = async () =>
      new Response('x'.repeat(1024 * 1024 + 10), { status: 200 })
    await expect(
      client(vm, gross as unknown as typeof fetch).anfrage('GET', '/stand')
    ).rejects.toMatchObject({ code: 'antwort_zu_gross' })
  })

  it('Fehlerstatus werden eindeutig gemeldet, ohne Inhalt in der Meldung', async () => {
    for (const [status, code] of [
      [401, 'abgewiesen'],
      [429, 'gebremst'],
      [500, 'fehlerstatus'],
    ] as const) {
      const vm = new FakeVm()
      vm.naechsterFehler = status
      const err = await client(vm)
        .anfrage('GET', '/stand')
        .catch((e) => e)
      expect(err).toBeInstanceOf(SyncError)
      expect(err.code).toBe(code)
      expect(err.message).not.toContain('success')
    }
  })

  it('Pfade außerhalb des Codes (Query/Schrägstriche) werden abgelehnt', async () => {
    const vm = new FakeVm()
    await expect(client(vm).anfrage('GET', '/stand?x=1')).rejects.toThrow(
      TypeError
    )
  })
})

describe('Antworten (Review T3a)', () => {
  const hallo = (c: SyncClient) =>
    c.anfrage('POST', '/hallo', { body: { client: 'box' } })

  it('ein veränderter Körper wird verworfen (Signatur deckt den Inhalt)', async () => {
    const vm = new FakeVm()
    vm.koerperVerfaelschen = true
    await expect(hallo(client(vm))).rejects.toMatchObject({
      code: 'antwort_signatur',
    })
  })

  it('eine wiederholte alte Antwort (andere Nonce) wird verworfen', async () => {
    const vm = new FakeVm()
    const c = client(vm)
    await hallo(c)
    vm.antwortWiederholen = true
    await expect(hallo(c)).rejects.toMatchObject({ code: 'antwort_signatur' })
  })

  it('ein Fehler ohne Signatur ist nie „gebremst“/„abgewiesen“, sondern antwort_signatur', async () => {
    for (const status of [401, 429, 500, 200]) {
      const vm = new FakeVm()
      vm.naechsterFehlerUnsigniert = status
      await expect(hallo(client(vm))).rejects.toMatchObject({
        code: 'antwort_signatur',
      })
    }
  })

  it('ein nacktes 502/503/504 ohne X-Bakery-Header heißt „VM nicht erreichbar“ (nächster Lauf versucht es wieder)', async () => {
    for (const status of [502, 503, 504]) {
      const vm = new FakeVm()
      vm.naechsterFehlerUnsigniert = status
      await expect(hallo(client(vm))).rejects.toMatchObject({
        code: 'vm_nicht_erreichbar',
        status,
      })
    }
  })

  it('503 mit Headern, aber falscher Signatur, bleibt antwort_signatur', async () => {
    const vm = new FakeVm()
    vm.falscheSignatur = true
    vm.naechsterFehler = 503
    await expect(hallo(client(vm))).rejects.toMatchObject({
      code: 'antwort_signatur',
    })
  })

  it('signierte Fehler werden gedeutet: 401, 429, 500', async () => {
    for (const [status, code] of [
      [401, 'abgewiesen'],
      [429, 'gebremst'],
      [500, 'fehlerstatus'],
    ] as const) {
      const vm = new FakeVm()
      vm.naechsterFehler = status
      await expect(hallo(client(vm))).rejects.toMatchObject({ code })
    }
  })

  it('der neue Schlüssel der VM (extern-vm-neu.pub) wird angenommen, ohne die Datei nicht', async () => {
    const vm = new FakeVm()
    vm.neuePubSchreiben = true
    vm.signiereMitNeu = true
    expect((await hallo(client(vm))).instanz).toBe(vm.instanz)
    const ohne = new FakeVm()
    ohne.signiereMitNeu = true
    await expect(hallo(client(ohne))).rejects.toMatchObject({
      code: 'antwort_signatur',
    })
  })

  it('eine kaputte extern-vm-neu.pub schlägt zu (fail-closed), eine fehlende ist in Ordnung', () => {
    const vm = new FakeVm()
    const d = vm.dateien()
    expect(() => ladeSchluesselDateien(d)).not.toThrow()
    writeFileSync(d.vmPubNeuFile, 'kein Schlüssel')
    expect(() => ladeSchluesselDateien(d)).toThrow(SyncError)
  })
})

describe('ladeSchluesselDateien', () => {
  it('lehnt Nicht-Ed25519 und fehlende Dateien ohne Pfad in der Meldung ab', () => {
    const vm = new FakeVm()
    const d = vm.dateien()
    expect(() =>
      ladeSchluesselDateien({ ...d, keyFile: '/gibt/es/nicht' })
    ).toThrow(SyncError)
    // der öffentliche Schlüssel ist kein privater
    expect(() => ladeSchluesselDateien({ ...d, keyFile: d.vmPubFile })).toThrow(
      SyncError
    )
  })
})

describe('loadExternSyncConfig', () => {
  const basis = {
    EXTERN_SYNC: 'an',
    EXTERN_VM_URL: 'https://api.example.test',
    EXTERN_BASIS_URL: 'https://api.example.test',
  }
  it('Standard: aus, ohne Fehler', () => {
    expect(loadExternSyncConfig({})).toMatchObject({ aktiv: false, fehler: [] })
  })
  it('an mit allem: gültig, Vorgaben', () => {
    const c = loadExternSyncConfig(basis)
    expect(c).toMatchObject({
      aktiv: true,
      fehler: [],
      intervallS: 60,
      keyFile: '/etc/bakery/extern-sync.key',
      vmPubFile: '/etc/bakery/extern-vm.pub',
    })
  })
  it('EXTERN_BASIS_URL ist Pflicht', () => {
    const c = loadExternSyncConfig({ ...basis, EXTERN_BASIS_URL: '' })
    expect(c.fehler.join()).toContain('EXTERN_BASIS_URL')
  })
  it.each([
    'http://api.example.test',
    'https://api.example.test/pfad',
    'https://user:pw@api.example.test',
    'https://api.example.test?x=1',
    'ftp://api.example.test',
    'api.example.test',
  ])(
    'EXTERN_VM_URL %s ist ungültig, der Wert steht nicht in der Meldung',
    (url) => {
      const c = loadExternSyncConfig({ ...basis, EXTERN_VM_URL: url })
      expect(c.fehler.join()).toContain('EXTERN_VM_URL')
      expect(c.fehler.join()).not.toContain('example.test')
    }
  )
  it('http://127.0.0.1 nur mit EXTERN_VM_UNSICHER_LOKAL', () => {
    const lokal = {
      ...basis,
      EXTERN_VM_URL: 'http://127.0.0.1:5010',
      EXTERN_BASIS_URL: 'http://127.0.0.1:5010',
    }
    expect(loadExternSyncConfig(lokal).fehler.length).toBeGreaterThan(0)
    expect(
      loadExternSyncConfig({ ...lokal, EXTERN_VM_UNSICHER_LOKAL: '1' }).fehler
    ).toEqual([])
  })
  it('EXTERN_VM_UNSICHER_LOKAL ist bei NODE_ENV=production verboten', () => {
    const c = loadExternSyncConfig({
      ...basis,
      EXTERN_VM_URL: 'http://127.0.0.1:5010',
      EXTERN_BASIS_URL: 'http://127.0.0.1:5010',
      EXTERN_VM_UNSICHER_LOKAL: '1',
      NODE_ENV: 'production',
    })
    expect(c.fehler.join()).toContain('EXTERN_VM_UNSICHER_LOKAL')
  })
  it('Intervall 15 bis 3600', () => {
    expect(
      loadExternSyncConfig({ ...basis, EXTERN_SYNC_INTERVALL_S: '14' }).fehler
    ).not.toEqual([])
    expect(
      loadExternSyncConfig({ ...basis, EXTERN_SYNC_INTERVALL_S: '3601' }).fehler
    ).not.toEqual([])
    expect(
      loadExternSyncConfig({ ...basis, EXTERN_SYNC_INTERVALL_S: '30' })
    ).toMatchObject({ intervallS: 30, fehler: [] })
  })
})
