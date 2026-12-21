'use strict'

/**
 * Das Bündel der öffentlichen App auf der VM (`vm.js`, TASK-111 §1.1): Optionen
 * und **Prüfung der Positivliste**. CommonJS, damit `build.mjs` und der Test
 * (`tests/unit/vmBundle.test.ts`) dieselbe Umsetzung nutzen.
 *
 * Aus der esbuild-Metadatei wird gelesen, welche Quelldateien in `vm.js`
 * stecken. Jede Datei des Projekts außerhalb der Positivliste bricht den Build
 * ab: so gelangt weder Code noch ein Konfigurationsname der Box (hq,
 * Meta-Token, Bank, Whisper, Verwaltung) auf die VM. Pakete aus `node_modules`
 * dürfen gebündelt sein (express, sequelize, jsonwebtoken, …); nur `sqlite3`
 * (nativ) und die Dialekt-Treiber, die Sequelize nie lädt, bleiben extern.
 */

const fs = require('node:fs')
const path = require('node:path')

/** Pfade relativ zu `apps/bakery-api/`, `*` = ein Name, `**` = beliebig tief. */
const POSITIVLISTE = [
  'src/vm/**',
  'migrations-vm/*.js',
  'src/routes/extern.routes.ts',
  'src/routes/extern-kunde.routes.ts',
  'src/services/extern-auth.service.ts',
  'src/services/extern-sync.core.js',
  'src/services/kundenkarte.core.js',
  'src/services/extern-public.core.js',
  'src/services/whatsapp-antworten.core.js',
  'src/services/opening-hours.core.js',
  'src/services/auth-crypto.core.js',
  'src/services/control-chars.core.js',
  'src/auth/middleware.ts',
  'src/auth/types.ts',
  'src/db/database.ts',
  'src/utils/http-error.ts',
  'src/utils/result.ts',
  'src/utils/box-defaults.ts',
  'src/models/ExternSession.ts',
  'src/models/ExternRefreshToken.ts',
]

/** Treiber, die Sequelize nur lädt, wenn man ihren Dialekt benutzt. */
const EXTERNE_PAKETE = new Set([
  'sqlite3',
  'pg',
  'pg-hstore',
  'mysql2',
  'mariadb',
  'tedious',
  'oracledb',
  'ibm_db',
  'snowflake-sdk',
])

function globToRegExp(glob) {
  const body = glob
    .split('/')
    .map((part) =>
      part === '**'
        ? '.*'
        : part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')
    )
    .join('/')
  return new RegExp(`^${body}$`)
}

const MUSTER = POSITIVLISTE.map(globToRegExp)

/**
 * npm-Pakete, die in `vm.js` stecken dürfen (Stand: das, was die VM-App heute
 * braucht, samt Abhängigkeiten). Jedes **neue** Paket bricht den Build ab: wer
 * eines braucht, trägt es hier bewusst ein (und prüft, was es in die
 * öffentliche VM zieht).
 */
const PAKETE_LISTE = [
  'accepts',
  'array-flatten',
  'body-parser',
  'buffer-equal-constant-time',
  'bytes',
  'call-bind-apply-helpers',
  'call-bound',
  'content-disposition',
  'content-type',
  'cookie',
  'cookie-signature',
  'cors',
  'debug',
  'depd',
  'destroy',
  'dottie',
  'dunder-proto',
  'ecdsa-sig-formatter',
  'ee-first',
  'encodeurl',
  'es-define-property',
  'es-errors',
  'es-object-atoms',
  'escape-html',
  'etag',
  'express',
  'express-rate-limit',
  'finalhandler',
  'forwarded',
  'fresh',
  'function-bind',
  'get-intrinsic',
  'get-proto',
  'gopd',
  'has-flag',
  'has-symbols',
  'hasown',
  'http-errors',
  'iconv-lite',
  'inflection',
  'inherits',
  'ip-address',
  'ipaddr.js',
  'jsonwebtoken',
  'jwa',
  'jws',
  'lodash',
  'lodash.includes',
  'lodash.isboolean',
  'lodash.isinteger',
  'lodash.isnumber',
  'lodash.isplainobject',
  'lodash.isstring',
  'lodash.once',
  'math-intrinsics',
  'media-typer',
  'merge-descriptors',
  'methods',
  'mime',
  'mime-db',
  'mime-types',
  'moment',
  'moment-timezone',
  'ms',
  'negotiator',
  'object-assign',
  'object-inspect',
  'on-finished',
  'parseurl',
  'path-to-regexp',
  'pg-connection-string',
  'proxy-addr',
  'qs',
  'range-parser',
  'raw-body',
  'retry-as-promised',
  'safe-buffer',
  'safer-buffer',
  'semver',
  'send',
  'sequelize',
  'sequelize-pool',
  'serve-static',
  'setprototypeof',
  'side-channel',
  'side-channel-list',
  'side-channel-map',
  'side-channel-weakmap',
  'statuses',
  'supports-color',
  'toidentifier',
  'toposort-class',
  'type-is',
  'unpipe',
  'utils-merge',
  'uuid',
  'validator',
  'vary',
  'wkx',
]

/**
 * Prüft die Eingaben (Schlüssel von `metafile.inputs`, relativ zum
 * Repository-Wurzelordner). Wirft mit der Liste der verbotenen Dateien.
 * → `{ dateien, pakete }` zum Protokollieren.
 */
function pruefeVmBundle(inputs, rootDir, appDir) {
  const verboten = []
  const pakete = new Set()
  let dateien = 0
  for (const input of inputs) {
    const clean = input.replace(/^[a-z-]+:/, '') // Namensräume (`file:`, …)
    if (clean.startsWith('node_modules/') || clean.includes('/node_modules/')) {
      const rest = clean.slice(clean.lastIndexOf('node_modules/') + 13)
      const parts = rest.split('/')
      pakete.add(
        parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]
      )
      continue
    }
    const abs = path.resolve(rootDir, clean)
    const rel = path.relative(appDir, abs).split(path.sep).join('/')
    dateien += 1
    if (!MUSTER.some((re) => re.test(rel))) verboten.push(rel)
  }
  if (verboten.length > 0) {
    throw new Error(
      `vm.js enthält Dateien außerhalb der Positivliste:\n  ${verboten.join(
        '\n  '
      )}\nCode der Box darf nicht auf die VM (docs/konzepte/oeffentlicher-server-vm.md §1.1).`
    )
  }
  const unbekannt = [...pakete].filter((p) => !PAKETE_LISTE.includes(p)).sort()
  if (unbekannt.length > 0) {
    throw new Error(
      `vm.js enthält npm-Pakete außerhalb der Liste (PAKETE_LISTE in vm-bundle.js):\n  ${unbekannt.join(
        '\n  '
      )}\nNeue Pakete auf der öffentlichen VM müssen bewusst eingetragen werden.`
    )
  }
  return { dateien, pakete: [...pakete].sort() }
}

/** Plugin: nur `sqlite3` & Co. bleiben extern, alles andere wird gebündelt. */
const vmExternals = {
  name: 'vm-externals',
  setup(build) {
    build.onResolve({ filter: /^[^./]/ }, (args) => {
      if (path.isAbsolute(args.path)) return undefined
      const name = args.path.startsWith('@')
        ? args.path.split('/').slice(0, 2).join('/')
        : args.path.split('/')[0]
      if (EXTERNE_PAKETE.has(name)) return { path: args.path, external: true }
      return undefined
    })
  },
}

/**
 * Prüft **jeden** Lauf (auch im Watch-Modus) gegen die Listen. Bei einem
 * Verstoß wird der Lauf zum Fehler und eine schon geschriebene `vm.js` gelöscht:
 * ein verbotenes Bündel bleibt nie liegen.
 */
function vmPruefung(rootDir, appDir) {
  return {
    name: 'vm-pruefung',
    setup(build) {
      build.onEnd((result) => {
        if (result.errors.length > 0 || !result.metafile) return
        try {
          const r = pruefeVmBundle(
            Object.keys(result.metafile.inputs),
            rootDir,
            appDir
          )
          console.log(
            `[bundle] vm.js: ${r.dateien} project files (positive list ok), ${r.pakete.length} packages (list ok)`
          )
        } catch (error) {
          for (const file of Object.keys(result.metafile.outputs)) {
            fs.rmSync(path.resolve(rootDir, file), { force: true })
          }
          throw error
        }
      })
    },
  }
}

/**
 * esbuild-Optionen für `vm.js`. `__BAKERY_VM__` macht den `require` der
 * Box-Vorgaben (`utils/box-defaults.ts`) zu totem Code.
 * `entry`: Datei oder `{ contents, resolveDir }` (Test).
 */
function vmBuildOptions({ rootDir, appDir, outdir, entry, pruefen = true }) {
  return {
    absWorkingDir: rootDir,
    ...(typeof entry === 'string'
      ? { entryPoints: { vm: entry } }
      : {
          stdin: {
            contents: entry.contents,
            resolveDir: entry.resolveDir,
            loader: 'ts',
            sourcefile: 'vm-entry.ts',
          },
        }),
    outfile: path.join(outdir, 'vm.js'),
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    tsconfig: path.join(appDir, 'tsconfig.bundle.json'),
    plugins: pruefen
      ? [vmExternals, vmPruefung(rootDir, appDir)]
      : [vmExternals],
    define: { __BAKERY_VM__: 'true' },
    sourcemap: true,
    logLevel: 'warning',
    metafile: true,
  }
}

module.exports = {
  POSITIVLISTE,
  EXTERNE_PAKETE,
  pruefeVmBundle,
  vmBuildOptions,
}
