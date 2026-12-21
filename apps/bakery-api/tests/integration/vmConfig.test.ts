/**
 * TASK-111 T2: Einstellungen der VM (`vm/config.ts`), der Zeitplan des
 * Aufräumens und die Migration als Ganzes. Synthetische Daten.
 */
import * as fs from 'fs'
import { generateKeyPairSync } from 'crypto'
import * as os from 'os'
import * as path from 'path'

import { loadBoxKeys, loadVmConfig, VmConfigError } from '../../src/vm/config'
import { startAufraeumen } from '../../src/vm/aufraeumen'
import { openVmDatabase, runVmMigrations } from '../../src/vm/db/database'

const basis = {
  DB_PATH: '/tmp/x.db',
  MEDIEN_DIR: '/tmp/m',
  EXTERN_BASIS_URL: 'https://api.example.test',
}

describe('loadVmConfig', () => {
  it('liest die Standardwerte', () => {
    const c = loadVmConfig({ ...basis })
    expect(c.port).toBe(5010)
    expect(c.host).toBe('127.0.0.1')
    expect(c.devCors).toBeNull()
    expect(c.keysDir).toBe('/etc/bakery-extern')
  })

  it('verbietet VM_DEV_CORS in Produktion', () => {
    expect(() =>
      loadVmConfig({ ...basis, VM_DEV_CORS: 'an', NODE_ENV: 'production' })
    ).toThrow(VmConfigError)
    expect(loadVmConfig({ ...basis, VM_DEV_CORS: 'an' }).devCors).toBe(true)
  })

  it('verlangt https ohne Pfad und PARTNER=aus', () => {
    expect(() =>
      loadVmConfig({ ...basis, EXTERN_BASIS_URL: 'http://api.example.test' })
    ).toThrow(VmConfigError)
    expect(() =>
      loadVmConfig({ ...basis, EXTERN_BASIS_URL: 'https://a.example.test/x' })
    ).toThrow(VmConfigError)
    expect(() => loadVmConfig({ ...basis, PARTNER: 'an' })).toThrow(
      VmConfigError
    )
  })
})

describe('loadBoxKeys (Schlüsselwechsel)', () => {
  const pem = (k: ReturnType<typeof generateKeyPairSync>) =>
    k.publicKey.export({ type: 'spki', format: 'pem' }) as string
  const mk = (bis: string | null) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-keys-'))
    fs.writeFileSync(
      path.join(dir, 'box.pub'),
      pem(generateKeyPairSync('ed25519'))
    )
    fs.writeFileSync(
      path.join(dir, 'box-neu.pub'),
      pem(generateKeyPairSync('ed25519'))
    )
    if (bis) fs.writeFileSync(path.join(dir, 'box-neu.bis'), bis)
    return dir
  }
  const jetzt = new Date()
  const tage = (n: number) =>
    new Date(jetzt.getTime() + n * 86_400_000).toISOString().slice(0, 10)

  it('nimmt box-neu bis zum Datum an und danach nicht mehr', () => {
    const keys = loadBoxKeys(mk(tage(3)), () => jetzt)
    expect(keys()).toHaveLength(2)
    const spaeter = new Date(jetzt.getTime() + 5 * 86_400_000)
    const k = mk(tage(3))
    let t = jetzt
    const f = loadBoxKeys(k, () => t)
    t = spaeter
    expect(f()).toHaveLength(1)
  })

  it('nimmt ein Datum heute+14 an, heute+15 nicht (mit Warnung), Abgelaufenes nicht', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      expect(loadBoxKeys(mk(tage(14)), () => jetzt)()).toHaveLength(2)
      expect(warn).not.toHaveBeenCalled()
      expect(loadBoxKeys(mk(tage(15)), () => jetzt)()).toHaveLength(1)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0][0])).toContain('14 Tage')
      expect(loadBoxKeys(mk(tage(-1)), () => jetzt)()).toHaveLength(1)
      expect(warn).toHaveBeenCalledTimes(2)
      expect(String(warn.mock.calls[1][0])).toContain('abgelaufen')
      // ohne Schlüsselmaterial in der Meldung
      expect(warn.mock.calls.flat().join('')).not.toContain('BEGIN')
    } finally {
      warn.mockRestore()
    }
  })

  it('weist ein .bis mehr als 14 Tage im Voraus ab, ebenso ein fehlendes', () => {
    expect(loadBoxKeys(mk(tage(20)), () => jetzt)()).toHaveLength(1)
    expect(loadBoxKeys(mk(null), () => jetzt)()).toHaveLength(1)
    expect(loadBoxKeys(mk('kein datum'), () => jetzt)()).toHaveLength(1)
  })
})

describe('startAufraeumen', () => {
  it('läuft sofort und dann im Takt, stop beendet es', () => {
    jest.useFakeTimers()
    try {
      const run = jest.fn().mockResolvedValue(undefined)
      const h = startAufraeumen(run, 5 * 60_000)
      expect(run).toHaveBeenCalledTimes(1)
      jest.advanceTimersByTime(5 * 60_000)
      expect(run).toHaveBeenCalledTimes(2)
      jest.advanceTimersByTime(10 * 60_000)
      expect(run).toHaveBeenCalledTimes(4)
      h.stop()
      jest.advanceTimersByTime(30 * 60_000)
      expect(run).toHaveBeenCalledTimes(4)
    } finally {
      jest.useRealTimers()
    }
  })
})

describe('Migration als Ganzes', () => {
  it('hinterlässt bei einem Fehler weder Tabellen noch einen Eintrag', async () => {
    const s = await openVmDatabase({ storage: ':memory:' })
    const kaputt = {
      name: '99-kaputt.js',
      module: {
        up: async (qi: any, _S: unknown, o: { transaction: unknown }) => {
          await qi.sequelize.query('CREATE TABLE halb (a INTEGER)', {
            transaction: o.transaction,
          })
          throw new Error('mitten drin')
        },
      },
    }
    await expect(
      runVmMigrations(s, { migrations: [kaputt], log: () => undefined })
    ).rejects.toThrow('mitten drin')
    const [tabellen] = await s.query(
      "SELECT name FROM sqlite_master WHERE name = 'halb'"
    )
    expect(tabellen).toEqual([])
    const [meta] = await s.query('SELECT name FROM SequelizeMeta')
    expect(meta).toEqual([])
    await s.close()
  })
})
