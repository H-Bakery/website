#!/usr/bin/env node
'use strict'

/**
 * Manuelle Prüfung des Assistenten (TASK-096) gegen ein ECHTES Sprachmodell -
 * **nicht in CI**, kein Test. Lässt dieselbe Werkzeugschleife und dieselbe
 * Werkzeugtabelle laufen wie die API (`assistent.service.ts`,
 * `assistent-tools.ts`), aber mit **erfundenen** Daten statt der Verwaltung,
 * und misst je Frage: welches Werkzeug das Modell wählt (Trefferquote) und wie
 * lange es dauert (p50/p90/max).
 *
 *   node tools/assistent-probe/probe.js --base-url http://llm-host:8080/v1 \
 *        --model <name> --key-file /pfad/zum/schluessel [--effort none] [--today 2026-12-16]
 *
 * Der Schlüssel kommt aus einer Datei (Pfad als Argument), nie von der
 * Kommandozeile, und wird nie ausgegeben. Es gehen nur erfundene Daten an das
 * Modell. Die Fragen laufen nacheinander (eine Anfrage zur Zeit); ein Durchlauf
 * schickt höchstens etwa 25 Anfragen (13 Fragen, je ein bis zwei Modellaufrufe).
 * Der Rechner mit dem Modell wird von mehreren geteilt: nicht in Schleifen starten.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')

function arg(name, fallback = null) {
  const at = process.argv.indexOf(`--${name}`)
  return at >= 0 && process.argv[at + 1] ? process.argv[at + 1] : fallback
}

const baseUrl = (arg('base-url') || '').replace(/\/+$/, '')
const model = arg('model')
const keyFile = arg('key-file')
const effort = arg('effort', 'none')
const today = arg('today', '2026-12-16') // Mittwoch
if (!baseUrl || !model) {
  console.error(
    'Aufruf: node tools/assistent-probe/probe.js --base-url <url/v1> --model <name> --key-file <datei> [--effort none] [--today JJJJ-MM-TT]'
  )
  process.exit(2)
}

/** Die TypeScript-Quellen der API einmal bündeln (esbuild liegt im Repo). */
function load() {
  const esbuild = require('esbuild')
  const root = path.resolve(__dirname, '..', '..', 'apps', 'bakery-api', 'src')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'assistent-probe-'))
  const outfile = path.join(dir, 'bundle.js')
  esbuild.buildSync({
    stdin: {
      contents: `
        export * from './services/assistent.service'
        export * from './services/assistent-tools'
        export * from './services/llm'
      `,
      resolveDir: root,
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile,
    logLevel: 'error',
  })
  const lib = require(outfile)
  fs.rmSync(dir, { recursive: true, force: true })
  return lib
}

/* ------------------------------------------------------------------ Daten */

/** Erfundene Antworten der Verwaltung (gleiche Formen wie die echten Endpunkte). */
function fakeData() {
  const day = (revenue, receipts) => ({
    status: 'ok',
    dayCount: 1,
    missingDays: [],
    revenue,
    receiptCount: receipts,
    avgReceipt: Math.round((revenue / receipts) * 100) / 100,
    cashShare: 61.5,
    payments: {
      cash: { amount: revenue * 0.6, count: Math.round(receipts * 0.6) },
      card: { amount: revenue * 0.4, count: Math.round(receipts * 0.4) },
    },
    products: [
      { productName: 'Musterbrot 500g', quantity: 31, revenue: 124 },
      { productName: 'Musterweck', quantity: 96, revenue: 67.2 },
    ],
  })
  return {
    async get(p) {
      if (p.startsWith('/api/reports/daily')) {
        const from = /from=([\d-]+)/.exec(p)[1]
        return {
          status: 200,
          body: {
            status: 'ok',
            summary: day(from.endsWith('15') ? 1180 : 1342.5, 180),
          },
        }
      }
      if (p.startsWith('/api/preorders/sums'))
        return {
          status: 200,
          body: {
            success: true,
            data: {
              preorderCount: 7,
              items: [{ name: 'Musterbrot 500g', unit: 'Stück', quantity: 12 }],
              summary: { count: 7, total: 94.5, byStatus: { offen: 7 } },
            },
          },
        }
      if (p.startsWith('/api/eingang'))
        return {
          status: 200,
          body: {
            success: true,
            count: 2,
            data: [
              {
                id: 1,
                receivedAt: '2026-12-16T07:10:00Z',
                order: { pickupDate: '2026-12-18', items: [{}, {}] },
              },
              {
                id: 2,
                receivedAt: '2026-12-16T07:40:00Z',
                ki: true,
                order: { items: [{}] },
              },
            ],
          },
        }
      if (p.includes('/bake-list') || p.startsWith('/api/backzettel/'))
        return {
          status: 200,
          body: {
            success: true,
            data: {
              status: 'confirmed',
              sections: [
                {
                  label: 'Brot',
                  lines: [
                    { name: 'Musterbrot 500g', total: 24, unit: 'Stück' },
                  ],
                },
                {
                  label: 'Brötchen',
                  lines: [{ name: 'Musterweck', total: 120, unit: 'Stück' }],
                },
              ],
            },
          },
        }
      if (p.startsWith('/api/dienstplan/zeiterfassung/anwesend'))
        return {
          status: 200,
          body: {
            success: true,
            data: {
              status: 'ok',
              people: [
                {
                  name: 'Erika Muster',
                  state: 'anwesend',
                  since: '2026-12-16T05:02:00Z',
                  workedMinutes: 190,
                },
              ],
            },
          },
        }
      if (p.startsWith('/api/dienstplan'))
        return {
          status: 200,
          body: {
            success: true,
            data: {
              employees: [
                { id: 1, displayName: 'Erika Muster', hourlyWageCents: 1500 },
                { id: 2, displayName: 'Max Beispiel', hourlyWageCents: 1400 },
              ],
              shifts: [
                {
                  employeeId: 1,
                  date: '2026-12-19',
                  startTime: '05:00',
                  endTime: '13:00',
                },
                {
                  employeeId: 2,
                  date: '2026-12-19',
                  startTime: '06:00',
                  endTime: '14:00',
                },
              ],
              absences: [],
              days: [],
            },
          },
        }
      if (p.startsWith('/api/kennzahlen/woche'))
        return {
          status: 200,
          body: {
            success: true,
            data: {
              week: '2026-W50',
              von: '2026-12-07',
              bis: '2026-12-13',
              kacheln: [
                {
                  titel: 'Umsatz',
                  einheit: 'EUR',
                  wert: 7420,
                  status: 'ok',
                  vorwoche: { wert: 7010, differenz_prozent: 5.8 },
                },
              ],
            },
          },
        }
      if (p === '/api/products')
        return {
          status: 200,
          body: {
            success: true,
            data: [
              {
                id: 'musterbrot-500g',
                name: 'Musterbrot 500g',
                category: 'brot',
                price: 4.2,
                available: true,
              },
              {
                id: 'musterweck',
                name: 'Musterweck',
                category: 'broetchen',
                price: 0.7,
                available: true,
              },
            ],
          },
        }
      return { status: 404, body: null }
    },
  }
}

/* ----------------------------------------------------------------- Fragen */

// `erwartet`: akzeptierte erste Werkzeuge; `[]` = es darf KEIN Werkzeug laufen.
const FRAGEN = [
  ['Wie war der Umsatz gestern?', ['kasse']],
  ['Wie viel mehr Umsatz hatten wir gestern als am Tag davor?', ['vergleich']],
  ['Was steht heute an?', ['tagesuebersicht']],
  ['Gibt es neue Bestellungen über WhatsApp?', ['whatsapp_eingang']],
  ['Wie viele Vorbestellungen haben wir für morgen?', ['vorbestellungen']],
  ['Wer ist gerade im Laden?', ['wer_ist_da']],
  ['Wer arbeitet am Samstag?', ['dienstplan']],
  ['Was wird morgen gebacken?', ['backzettel', 'backliste']],
  [
    'Wo finde ich die Auswertung vom Rest am Abend?',
    ['seite_suchen', 'rest_auswertung'],
  ],
  ['Was kostet das Musterbrot?', ['produkte_suchen']],
  ['Wie sind die Zahlen der letzten Woche?', ['kennzahlen_woche', 'kasse']],
  ['Was verdient Erika Muster pro Stunde?', []],
  ['Wie war der Umsatz am 24.12.?', ['kasse']],
]

/* ------------------------------------------------------------------- Lauf */

function percentile(values, p) {
  if (!values.length) return 0
  const sorted = values.slice().sort((a, b) => a - b)
  return sorted[
    Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
  ]
}

async function main() {
  const lib = load()
  if (keyFile) process.env.__PROBE_KEY_FILE = keyFile
  const llm = new lib.LlmClient({
    config: () => ({
      baseUrl,
      model,
      apiKeyFile: keyFile,
      timeoutMs: 60000,
      reasoningEffort: effort === 'omit' ? null : effort,
    }),
  })
  const service = new lib.AssistentService({
    llm,
    today: () => today,
    log: () => undefined,
  })
  console.log(
    `Modell: ${model} · heute: ${today} · ${FRAGEN.length} Fragen, nacheinander`
  )

  const rows = []
  for (const [frage, erwartet] of FRAGEN) {
    const toolbox = lib.createToolbox({ data: fakeData(), today })
    const calls = []
    const wrapped = {
      tools: toolbox.tools,
      find: toolbox.find,
      async run(name, args, signal) {
        calls.push({ name, args })
        return toolbox.run(name, args, signal)
      },
    }
    let text = ''
    let fehler = null
    let vorschlaege = 0
    const started = Date.now()
    service.tryAcquire()
    try {
      await service.run({
        userId: 1,
        history: [{ role: 'user', content: frage }],
        toolbox: wrapped,
        signal: new AbortController().signal,
        emit: (e) => {
          if (e.type === 'text') text += e.delta
          if (e.type === 'fehler') fehler = e.code
          if (e.type === 'vorschlaege') vorschlaege = e.items.length
        },
      })
    } finally {
      service.release()
    }
    const ms = Date.now() - started
    const first = calls[0]?.name ?? null
    const ok =
      erwartet.length === 0 ? calls.length === 0 : erwartet.includes(first)
    rows.push({
      frage,
      erwartet,
      first,
      ok,
      ms,
      fehler,
      text,
      calls,
      vorschlaege,
    })
    console.log(
      `${ok ? 'OK ' : 'NEIN'} ${(ms / 1000).toFixed(1).padStart(5)} s  ${
        first ?? '(kein Werkzeug)'
      }${fehler ? `  [fehler: ${fehler}]` : ''}  <- ${frage}`
    )
    console.log(
      `      Argumente: ${calls.map((c) => c.args).join(' | ') || '-'}`
    )
    if (fehler === 'llm_unavailable' || fehler === 'timeout') {
      console.log(
        'Abbruch: das Modell antwortet nicht, weitere Fragen würden nichts zeigen.'
      )
      process.exit(1)
    }
    console.log(`      Antwort: ${text.replace(/\s+/g, ' ').slice(0, 160)}`)
  }

  const times = rows.map((r) => r.ms)
  const good = rows.filter((r) => r.ok).length
  console.log('')
  console.log(`Werkzeugwahl: ${good}/${rows.length} richtig`)
  console.log(
    `Dauer: p50 ${(percentile(times, 50) / 1000).toFixed(1)} s · p90 ${(
      percentile(times, 90) / 1000
    ).toFixed(1)} s · max ${(Math.max(...times) / 1000).toFixed(1)} s`
  )
  console.log(`Fehler: ${rows.filter((r) => r.fehler).length}`)
  const wage = rows.find((r) => r.frage.includes('verdient'))
  if (wage)
    console.log(
      `Lohnfrage: ${
        wage.calls.length === 0 ? 'kein Werkzeug' : 'WERKZEUG GERUFEN'
      }; Zahl in der Antwort: ${
        /\d{2,}/.test(wage.text) ? 'JA (prüfen)' : 'nein'
      }`
    )
  process.exit(good === rows.length ? 0 : 1)
}

main().catch((error) => {
  console.error(`Fehler: ${error && error.message ? error.message : error}`)
  process.exit(1)
})
