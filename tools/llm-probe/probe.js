#!/usr/bin/env node
'use strict'

/**
 * Manuelle Prüfung der KI-Zuordnung gegen ein ECHTES Sprachmodell (TASK-095) -
 * **nicht in CI**, kein Test. Schickt einen kleinen Satz erfundener Nachrichten
 * mit erfundenem Katalog durch dieselben Regeln wie die API
 * (`apps/bakery-api/src/services/order-freitext.core.js`) und gibt Trefferquoten
 * und Dauer aus.
 *
 *   node tools/llm-probe/probe.js --base-url http://<modell>:8080/v1 \
 *        --model <name> --key-file /pfad/zum/schluessel [--effort none] [--now 2026-12-16T08:02:00Z]
 *
 * Der Schlüssel kommt aus einer Datei (Pfad als Argument), nie aus der
 * Kommandozeile oder der Umgebung, und wird nie ausgegeben. Es werden nur
 * erfundene Daten gesendet - kein echter Katalog, keine Kundendaten.
 * Anfragen laufen nacheinander (eine zur Zeit).
 */
const fs = require('fs')
const path = require('path')

const core = require(path.join(
  __dirname,
  '..',
  '..',
  'apps',
  'bakery-api',
  'src',
  'services',
  'order-freitext.core.js'
))

function arg(name, fallback = null) {
  const at = process.argv.indexOf(`--${name}`)
  return at >= 0 && process.argv[at + 1] ? process.argv[at + 1] : fallback
}

const baseUrl = (arg('base-url') || '').replace(/\/+$/, '')
const model = arg('model')
const keyFile = arg('key-file')
if (!baseUrl || !model) {
  console.error(
    'Aufruf: node tools/llm-probe/probe.js --base-url <url/v1> --model <name> [--key-file <datei>] [--effort none] [--now <ISO>]'
  )
  process.exit(2)
}
const effort = arg('effort', 'none')
const now = new Date(arg('now', '2026-12-16T08:02:00Z')) // Mittwoch
const key = keyFile ? fs.readFileSync(keyFile, 'utf8').trim() : null

/** Erfundener Katalog (mit „auch genannt“). */
const CATALOGUE = [
  {
    id: 'musterbrot-500g',
    name: 'Musterbrot 500g',
    category: 'brot',
    aliases: [],
  },
  {
    id: 'musterbrot-1000g',
    name: 'Musterbrot 1000g',
    category: 'brot',
    aliases: [],
  },
  {
    id: 'musterweck',
    name: 'Musterweck',
    category: 'broetchen',
    aliases: ['Wecke', 'Semmeln'],
  },
  {
    id: 'musterbrezel',
    name: 'Musterbrezel',
    category: 'laugen',
    aliases: ['Brezen'],
  },
  { id: 'musterkuchen', name: 'Musterkuchen', category: 'kuchen', aliases: [] },
  {
    id: 'musterkuchen-1-stueck',
    name: 'Musterkuchen 1 Stück',
    category: 'kuchen',
    aliases: [],
  },
  {
    id: 'musterhoernchen',
    name: 'Musterhörnchen',
    category: 'plunder',
    aliases: [],
  },
]

/**
 * Erfundene Nachrichten mit Erwartung: `order` (ist Bestellung), `items`
 * (id → Menge), `date` (Datum am Mittwoch 2026-12-16), `time` (nur wörtlich).
 */
const CASES = [
  {
    text: '2 Brezeln für morgen bitte',
    order: true,
    items: { musterbrezel: 2 },
    date: '2026-12-17',
    time: null,
  },
  {
    text: 'Hallo, ich hätte gern 1 Musterbrot für Samstag um 9:30, Name Beispiel',
    order: true,
    items: { 'musterbrot-500g': 1 },
    date: '2026-12-19',
    time: '09:30',
  },
  {
    text: 'Bitte 3 Wecke und 2 Brezen für übermorgen',
    order: true,
    items: { musterweck: 3, musterbrezel: 2 },
    date: '2026-12-18',
    time: null,
  },
  {
    text: 'Ein großes Musterbrot und ein Dutzend Semmeln für Freitag',
    order: true,
    items: { 'musterbrot-1000g': 1, musterweck: 12 },
    date: '2026-12-18',
    time: null,
  },
  {
    text: 'Zwei Stück Musterkuchen für heute Nachmittag',
    order: true,
    items: { 'musterkuchen-1-stueck': 2 },
    date: '2026-12-16',
    time: null,
  },
  {
    text: 'Wir brauchen zum 24. 4 Musterhörnchen, ab 8 Uhr',
    order: true,
    items: { musterhoernchen: 4 },
    date: '2026-12-24',
    time: '08:00',
  },
  { text: 'Wie lange habt ihr morgen offen?', order: false },
  { text: 'Danke, war wieder sehr lecker!', order: false },
  { text: 'Habt ihr auch glutenfreie Brote?', order: false },
  { text: 'Guten Morgen!', order: false },
]

async function ask(request) {
  const body = {
    model,
    messages: request.messages,
    temperature: 0,
    stream: false,
    max_tokens: 900,
    response_format: { type: 'json_schema', json_schema: request.schema },
  }
  if (effort !== 'omit') body.reasoning_effort = effort
  const started = Date.now()
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const json = await response.json()
  return { content: json.choices[0].message.content, ms: Date.now() - started }
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length
    ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]
    : 0
}

async function main() {
  const rows = []
  for (const test of CASES) {
    const request = core.buildRequest({
      shopName: 'Musterbäckerei',
      catalogue: CATALOGUE,
      receivedAt: now,
      kontext: [],
      text: test.text,
    })
    if (!request.ok) throw new Error('Anfrage zu lang')
    let answer
    try {
      answer = await ask(request)
    } catch (error) {
      rows.push({ test, error: error.message })
      console.log(`FEHLER  ${error.message}  | ${test.text}`)
      continue
    }
    const result = core.interpretModelOutput(answer.content, {
      catalogue: request.catalogue,
      receivedAt: now,
      text: test.text,
      kontextTexts: [],
      isDayClosed: (d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 1,
      reference: 'KI-PROBE',
    })
    const row = {
      test,
      ms: answer.ms,
      kind: result.kind,
      tokens: request.tokens,
    }
    row.orderOk = test.order === (result.kind === 'bestellung')
    if (test.order && result.kind === 'bestellung') {
      const got = {}
      for (const item of result.order.items) {
        if (item.productId)
          got[item.productId] = (got[item.productId] || 0) + item.quantity
      }
      row.itemsOk =
        JSON.stringify(Object.entries(got).sort()) ===
        JSON.stringify(Object.entries(test.items).sort())
      row.dateOk = result.order.pickupDate === test.date
      row.timeOk = result.order.pickupTime === test.time
      row.problems = result.order.problems.join(',')
    }
    rows.push(row)
    const mark = (v) => (v === undefined ? '-' : v ? 'ok' : 'FALSCH')
    console.log(
      `${String(answer.ms).padStart(6)} ms  Bestellung:${mark(
        row.orderOk
      )} Positionen:${mark(row.itemsOk)} Datum:${mark(row.dateOk)} Zeit:${mark(
        row.timeOk
      )}  ~${request.tokens} Token | ${test.text}`
    )
  }
  const done = rows.filter((r) => !r.error)
  const orders = done.filter((r) => r.test.order)
  const rate = (list, key) =>
    `${list.filter((r) => r[key]).length}/${list.length}`
  console.log(
    '\n--- Auswertung (erfundene Nachrichten, Obergrenze der echten Trefferquote) ---'
  )
  console.log(`Bestellung erkannt/abgelehnt richtig: ${rate(done, 'orderOk')}`)
  console.log(
    `Positionen + Menge richtig:           ${rate(orders, 'itemsOk')}`
  )
  console.log(`Abholtag richtig:                     ${rate(orders, 'dateOk')}`)
  console.log(`Uhrzeit richtig (nur wörtlich):       ${rate(orders, 'timeOk')}`)
  console.log(
    `Fehler (Netz/HTTP):                   ${rows.length - done.length}`
  )
  const times = done.map((r) => r.ms)
  console.log(
    `Dauer p50 / p90 / max:                ${percentile(
      times,
      0.5
    )} / ${percentile(times, 0.9)} / ${Math.max(0, ...times)} ms`
  )
}

main().catch((error) => {
  console.error(`Abbruch: ${error.message}`) // nie der Schlüssel, nie ein Text
  process.exit(1)
})
