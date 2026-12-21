/**
 * TASK-111 T2: die Positivliste für `vm.js` (`vm-bundle.js`) und ein echter
 * Probe-Build: Code der Box im VM-Bündel bricht den Build ab. Nur synthetisch.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const esbuild = require('esbuild')

const { pruefeVmBundle, vmBuildOptions } = require('../../vm-bundle')
const PRUEFEN_AUS = { pruefen: false }

const appDir = path.resolve(__dirname, '../..')
const rootDir = path.resolve(appDir, '../..')

describe('pruefeVmBundle', () => {
  const lauf = (dateien) =>
    pruefeVmBundle(
      dateien.map((d) => `apps/bakery-api/${d}`),
      rootDir,
      appDir
    )

  it('akzeptiert die Dateien der VM und Pakete aus node_modules', () => {
    const r = lauf([
      'src/vm/app.ts',
      'src/routes/extern.routes.ts',
      'src/services/extern-sync.core.js',
      'migrations-vm/20271201000000-vm-baseline.js',
    ])
    expect(r.dateien).toBe(4)
    expect(
      pruefeVmBundle(['node_modules/express/index.js'], rootDir, appDir).pakete
    ).toEqual(['express'])
  })

  it.each([
    'src/services/hq-products.service.ts',
    'src/models/index.ts',
    'src/models/AppSetting.ts',
    'src/routes/eingang.routes.ts',
    'src/services/whatsapp-antworten.service.ts',
    'src/routes/extern-box-defaults.ts',
    'src/auth/audit.ts',
  ])('bricht ab bei %s', (datei) => {
    expect(() => lauf(['src/vm/app.ts', datei])).toThrow(/Positivliste/)
    expect(() => lauf(['src/vm/app.ts', datei])).toThrow(datei)
  })
})

describe('Paketliste', () => {
  it('bricht bei einem neuen npm-Paket ab', () => {
    expect(() =>
      pruefeVmBundle(['node_modules/neues-paket/index.js'], rootDir, appDir)
    ).toThrow(/neues-paket/)
    expect(() =>
      pruefeVmBundle(['node_modules/@evil/pkg/index.js'], rootDir, appDir)
    ).toThrow(/@evil\/pkg/)
  })
})

describe('Plugin im echten Build', () => {
  it('lässt den Build scheitern und schreibt nichts, wenn die Prüfung anschlägt', async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-plugin-'))
    const entry = path.join(out, 'entry.ts')
    fs.writeFileSync(
      entry,
      `import '${path.join(appDir, 'src/services/hq-catalogue')}'\n`
    )
    await expect(
      esbuild.build({
        ...vmBuildOptions({ rootDir, appDir, outdir: out, entry }),
        write: true,
      })
    ).rejects.toThrow(/Positivliste/)
    expect(fs.existsSync(path.join(out, 'vm.js'))).toBe(false)
    fs.rmSync(out, { recursive: true, force: true })
  })
})

describe('Probe-Build', () => {
  const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-bundle-'))
  afterAll(() => fs.rmSync(outdir, { recursive: true, force: true }))

  const bauen = async (zusatz) => {
    const entry = path.join(outdir, 'entry.ts')
    fs.writeFileSync(
      entry,
      `import './x'\n${zusatz}\n`.replace(
        './x',
        path.join(appDir, 'src/vm/app')
      )
    )
    const result = await esbuild.build({
      ...vmBuildOptions({ rootDir, appDir, outdir, entry, ...PRUEFEN_AUS }),
      outfile: path.join(outdir, 'vm.js'),
      write: false,
    })
    // der Probe-Einstieg selbst liegt im Temp-Ordner und ist nicht Teil der Prüfung
    const inputs = Object.keys(result.metafile.inputs).filter(
      (i) => !i.endsWith('entry.ts')
    )
    return pruefeVmBundle(inputs, rootDir, appDir)
  }

  it('besteht ohne Box-Code (die Box-Vorgaben fliegen als toter Code heraus)', async () => {
    const r = await bauen('')
    expect(r.dateien).toBeGreaterThan(10)
  })

  it('bricht ab, wenn die VM etwas aus der Box einbindet', async () => {
    await expect(
      bauen(`import '${path.join(appDir, 'src/services/hq-catalogue')}'`)
    ).rejects.toThrow(/hq-catalogue/)
  })

  it('bricht ab, wenn die VM die Modelle der Box einbindet', async () => {
    await expect(
      bauen(`import '${path.join(appDir, 'src/models/index')}'`)
    ).rejects.toThrow(/models\/index/)
  })
})
