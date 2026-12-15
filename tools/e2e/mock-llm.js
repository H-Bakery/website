'use strict'

/**
 * Mock-Sprachmodell (TASK-095) - ein OpenAI-kompatibler `/v1/chat/completions`
 * für die API-Tests und die Playwright-Suite. Kein echtes Modell, **nie** echte
 * Daten: es liest den Katalog aus dem System-Prompt und die Nachricht aus der
 * Nutzer-Nachricht und antwortet mit einer kleinen, deterministischen Regel.
 *
 *   node tools/e2e/mock-llm.js --port 5099 [--key GEHEIM]
 *   const { startMockLlm } = require('tools/e2e/mock-llm')
 *   const mock = await startMockLlm({ port: 0 })   // mock.url, mock.requests, mock.close()
 *
 * Regeln (alles aus dem Text der Nachricht):
 *  - Produkte: Name oder „auch genannt“ aus dem Katalog (Wortstamm), Menge aus
 *    einer Zahl oder einem Zahlwort davor („2 Brezeln“, „ein Mischbrot“), sonst 1.
 *  - Datum: heute / morgen / übermorgen / Wochentag (der nächste im Kalender) /
 *    „zum 24.“ - das Jahr ist dabei absichtlich **falsch** (Vorjahr), wie im
 *    Probelauf.
 *  - Uhrzeit: „9:30“, „9.30 Uhr“, „8 Uhr“; „kurz vor 12“ → 11:45 (gerechnet).
 *  - Name: „ich bin X“, „hier ist X“, „Name: X“.
 *  - Ohne Produkt, aber mit „bestell“/„zurücklegen“: eine „unbekannt“-Position.
 *    Sonst: keine Bestellung.
 * Assistent (TASK-096): eine Anfrage mit `tools` bekommt die Assistenten-Regeln
 * (`assistantPlan`) - ein Werkzeugaufruf nach Stichwörtern der letzten Nutzer-
 * Nachricht, danach ein Text aus dem Werkzeugergebnis; mit `stream: true` als
 * SSE (Text in Brocken, Werkzeugaufruf in Deltas). Schalter in der Nutzer-Nachricht:
 *   [mock:ausfall] HTTP 500   [mock:langsam] 0,6 s je Antwort   [mock:sehr-langsam] 5 s
 *   [mock:liste]       kurze Antwort mit **Fettdruck** und "- "-Aufzählung nach dem Werkzeug
 *   [mock:kein-tool]   Text ohne Werkzeug      [mock:schleife]  ruft immer wieder ein Werkzeug auf
 *   [mock:fremdes-tool] ein Werkzeug, das es nicht gibt   [mock:kaputte-args] kein JSON als Argumente
 *   [mock:abbruch] bricht den Strom mitten im Text ab
 *   [mock:abgerissen] beendet den Strom mitten im Text ohne Abschluss (kein finish_reason, kein [DONE])
 *   [mock:vorab-text] Text mit einer geratenen Zahl VOR dem Werkzeugaufruf   [mock:zahl] Antwort mit einer Zahl, die in keinem Ergebnis steht
 * Schalter im Text (nur für Tests):
 *   [mock:ausfall]       HTTP 500        [mock:kaputt]   Antwort ist kein JSON
 *   [mock:http400] / [mock:http429] / [mock:leer]  HTTP 400, HTTP 429, 200 ohne Text
 *   [mock:schema]        JSON ohne Pflichtfelder          [mock:langsam]  0,6 s Pause
 *   [mock:fremde-id]     produkt_id, die nicht im Katalog steht
 *   [mock:datum=YYYY-MM-DD]  genau dieses Datum (mit diesem Jahr)
 *   [mock:zeit=HH:MM]    genau diese Uhrzeit (auch wenn sie nicht im Text steht)
 *   [mock:unsicher=Text] ein Eintrag in `unsicher`
 */
const http = require('http')

const NUMBER_WORDS = {
  ein: 1,
  eine: 1,
  einen: 1,
  einem: 1,
  zwei: 2,
  drei: 3,
  vier: 4,
  fuenf: 5,
  fünf: 5,
  sechs: 6,
  sieben: 7,
  acht: 8,
  neun: 9,
  zehn: 10,
  dutzend: 12,
}
const WEEKDAYS = {
  sonntag: 'So',
  montag: 'Mo',
  dienstag: 'Di',
  mittwoch: 'Mi',
  donnerstag: 'Do',
  freitag: 'Fr',
  samstag: 'Sa',
}

function parseCatalogue(system) {
  const marker = 'Katalog (id | Name | Kategorie | auch genannt):\n'
  const at = system.indexOf(marker)
  if (at < 0) return []
  return system
    .slice(at + marker.length)
    .split('\n')
    .map((line) => line.split(' | '))
    .filter((cells) => cells.length >= 2 && cells[0])
    .map(([id, name, , aliases]) => ({
      id,
      name,
      words: [name, ...(aliases ? aliases.split(', ') : [])],
    }))
}

function stem(word) {
  const w = word.toLowerCase()
  return w.slice(0, Math.max(4, w.length - 2))
}

function quantityBefore(text, index) {
  const before = text.slice(Math.max(0, index - 24), index).toLowerCase()
  const digits = /(\d{1,3})\s*(?:x|×)?\s*(?:[a-zäöüß]+\s+)?$/.exec(before)
  if (digits) return Number(digits[1])
  const word = /([a-zäöüß]+)\s+(?:[a-zäöüß]+\s+)?$/.exec(before)
  if (word && NUMBER_WORDS[word[1]]) return NUMBER_WORDS[word[1]]
  return 1
}

function answerFor(request) {
  const [system, user] = request.messages.map((m) => String(m.content))
  const text = /<<<\n([\s\S]*?)\n>>>/.exec(user)?.[1] ?? ''
  const lower = text.toLowerCase()
  const calendar = (/^Kalender: (.*)$/m.exec(user)?.[1] ?? '')
    .split('; ')
    .map((entry) => entry.split(' '))
    .filter((p) => p.length === 2)
  const year = Number((calendar[0]?.[1] ?? '2026').slice(0, 4))
  const enumIds = new Set(
    request.response_format?.json_schema?.schema?.properties?.positionen?.items
      ?.properties?.produkt_id?.enum ?? []
  )
  const directive = (key) =>
    new RegExp(`\\[mock:${key}=([^\\]]*)\\]`).exec(text)?.[1] ?? null

  // Treffer je Wortstamm; gibt es mehrere Größen („500g“, „1000g“), gewinnt die,
  // deren Zahl im Text steht, sonst die erste (die kleinste im Katalog).
  const groups = new Map()
  for (const product of parseCatalogue(system)) {
    for (const word of product.words) {
      const first = word.split(/\s+/)[0].toLowerCase()
      const forms = [first, first.replace(/^(muster|probe|test)/, '')]
      const hit = forms
        .filter((f) => f.length >= 4)
        .map((f) => stem(f))
        .find((st) => new RegExp(`(^|[^a-zäöüß])${st}`).test(lower))
      if (!hit) continue
      const group = groups.get(hit) ?? {
        index:
          lower.search(new RegExp(`(^|[^a-zäöüß])${hit}`)) +
          (lower.startsWith(hit) ? 0 : 1),
        products: [],
      }
      group.products.push(product)
      groups.set(hit, group)
      break
    }
  }
  const positions = []
  for (const [, group] of groups) {
    const sized = group.products.find(
      (p) =>
        (/(\d{3,4})\s*g\b/.exec(p.name)?.[1] ?? '') &&
        lower.includes(/(\d{3,4})\s*g\b/.exec(p.name)[1])
    )
    const product = sized ?? group.products[0]
    positions.push({
      produkt_id:
        enumIds.size && !enumIds.has(product.id) ? 'unbekannt' : product.id,
      menge: quantityBefore(text, group.index),
      sorte: null,
      originaltext: text
        .slice(Math.max(0, group.index - 4), group.index + 14)
        .trim(),
    })
  }
  if (lower.includes('[mock:fremde-id]')) {
    positions.push({
      produkt_id: 'gibt-es-nicht',
      menge: 1,
      sorte: null,
      originaltext: 'Fremdprodukt',
    })
  }
  const wantsOrder = /bestell|zurücklegen|zuruecklegen/.test(lower)
  if (positions.length === 0 && wantsOrder) {
    positions.push({
      produkt_id: 'unbekannt',
      menge: 1,
      sorte: null,
      originaltext: text.slice(0, 60),
    })
  }
  const isOrder = positions.length > 0 || /stornier/.test(lower)

  let date = null
  const forced = directive('datum')
  if (forced) date = forced
  else if (/übermorgen|uebermorgen/.test(lower)) date = calendar[2]?.[1] ?? null
  else if (/\bmorgen\b/.test(lower)) date = calendar[1]?.[1] ?? null
  else if (/\bheute\b|\bnachher\b/.test(lower)) date = calendar[0]?.[1] ?? null
  else {
    const day = /\bzum (\d{1,2})\.(?:\s?(\d{1,2})\.)?/.exec(lower)
    const weekday = Object.keys(WEEKDAYS).find((w) => lower.includes(w))
    if (day) {
      const month = day[2]
        ? Number(day[2])
        : Number((calendar[0]?.[1] ?? '2026-12-15').slice(5, 7))
      // absichtlich das falsche Jahr (Fehlerbild aus dem Probelauf)
      date = `${year - 1}-${String(month).padStart(2, '0')}-${String(
        Number(day[1])
      ).padStart(2, '0')}`
    } else if (weekday) {
      date =
        calendar.slice(1).find((c) => c[0] === WEEKDAYS[weekday])?.[1] ?? null
    }
  }

  let time = directive('zeit')
  if (!time) {
    const hm = /(?<![\d:.])(\d{1,2})[:.](\d{2})(?!\d)/.exec(text)
    const h = /(?<![\d:.])(\d{1,2})\s*uhr/i.exec(text)
    if (hm) time = `${hm[1].padStart(2, '0')}:${hm[2]}`
    else if (h) time = `${h[1].padStart(2, '0')}:00`
    else if (/kurz vor 12/.test(lower)) time = '11:45'
  }

  const nameMatch =
    /\b(?:ich bin|hier ist|mein name ist|name:)\s+([A-ZÄÖÜ][\wäöüß-]+)/.exec(
      text
    )
  const unsicher = directive('unsicher')

  return {
    ist_bestellung: isOrder,
    positionen: isOrder ? positions : [],
    abholdatum: isOrder ? date : null,
    uhrzeit: isOrder ? time : null,
    name: isOrder ? nameMatch?.[1] ?? null : null,
    aenderung_oder_storno: /stornier|\bstatt\b|\bdoch\b/.test(lower),
    unsicher: isOrder && unsicher ? [unsicher] : [],
  }
}

/* ------------------------------------------------------------- Assistent */

const ASSISTANT_RULES = [
  // [Muster der Frage, Werkzeug, Argumente]
  [
    /vergleich|gegen vorwoche|gegen letzte woche/,
    'vergleich',
    () => ({
      metrik: 'umsatz',
      a: { zeitraum: 'gestern' },
      b: { verschiebung: 'eine_woche_frueher' },
    }),
  ],
  [
    /was steht .*an|tagesübersicht|tagesuebersicht|wie läuft der tag/,
    'tagesuebersicht',
    () => ({
      zeitraum: 'heute',
    }),
  ],
  [/whatsapp|eingang/, 'whatsapp_eingang', () => ({})],
  [
    /vorbestell/,
    'vorbestellungen',
    (text) => ({
      zeitraum: /morgen/.test(text) ? 'morgen' : 'heute',
    }),
  ],
  [/wer ist da|wer ist gerade|eingestempelt/, 'wer_ist_da', () => ({})],
  [/dienstplan|schicht/, 'dienstplan', () => ({ zeitraum: 'diese_woche' })],
  [
    /backzettel|backliste|gebacken/,
    'backzettel',
    (text) => ({
      zeitraum: /morgen/.test(text) ? 'morgen' : 'heute',
    }),
  ],
  [
    /umsatz|kasse|bons|verkauft|wie war/,
    'kasse',
    (text) => ({
      zeitraum: /gestern/.test(text)
        ? 'gestern'
        : /letzte woche/.test(text)
        ? 'letzte_woche'
        : 'heute',
    }),
  ],
  [
    /seite|wo finde|wo kann ich/,
    'seite_suchen',
    (text) => ({ frage: text.slice(0, 80) }),
  ],
]

function lastUserText(messages) {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'user') return String(messages[i].content ?? '')
  }
  return ''
}

/**
 * Was der Mock auf einen Assistenten-Verlauf antwortet:
 * `{ text }` oder `{ toolCalls: [{ name, arguments }] }`.
 */
function assistantPlan(body) {
  const messages = Array.isArray(body.messages) ? body.messages : []
  const text = lastUserText(messages)
  const lower = text.toLowerCase()
  const names = new Set((body.tools ?? []).map((t) => t.function?.name))
  const last = messages[messages.length - 1] ?? {}
  const toolRounds = messages.filter((m) => m.role === 'tool').length

  if (lower.includes('[mock:schleife]') && names.size) {
    return { toolCalls: [{ name: [...names][0], arguments: '{}' }] }
  }
  if (last.role === 'tool' && lower.includes('[mock:liste]')) {
    return {
      text: '**3 Vorbestellungen** für Samstag:\n- Landbrot: 2\n- Brötchen: 6\n- Zwetschgenkuchen: 1',
    }
  }
  if (last.role === 'tool' && !lower.includes('[mock:schleife]')) {
    const results = messages.filter((m) => m.role === 'tool')
    const calls = messages.flatMap((m) => m.tool_calls ?? [])
    const tools = calls.map((c) => c.function?.name).join(', ')
    // bis zur letzten vollständigen Zahl kürzen (keine halbe Zahl im Text)
    const first = String(results[0]?.content ?? '')
      .slice(0, 100)
      .replace(/[\d.,-]*$/, '')
    return {
      text: `Das Mock-Modell hat ${tools} gefragt. Antwort: ${first}${
        lower.includes('[mock:zahl]') ? ' Es waren 4711 Bons.' : ''
      }`,
    }
  }
  if (lower.includes('[mock:kein-tool]'))
    return {
      text: 'Dazu brauche ich kein Werkzeug. Das ist eine Antwort des Mock-Modells.',
    }
  if (lower.includes('[mock:fremdes-tool]') && toolRounds === 0)
    return { toolCalls: [{ name: 'loesche_alles', arguments: '{}' }] }
  if (lower.includes('[mock:kaputte-args]') && toolRounds === 0) {
    return { toolCalls: [{ name: 'kasse', arguments: '{kein json' }] }
  }
  for (const [pattern, name, args] of ASSISTANT_RULES) {
    if (pattern.test(lower) && names.has(name) && toolRounds === 0) {
      return {
        toolCalls: [{ name, arguments: JSON.stringify(args(lower)) }],
        ...(lower.includes('[mock:vorab-text]')
          ? { preText: 'Das waren bestimmt 9999 Euro. ' }
          : {}),
      }
    }
  }
  return {
    text: 'Dazu habe ich keine passende Auskunft. Das ist eine Antwort des Mock-Modells.',
  }
}

function sse(res, chunks, delayMs = 0) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
  })
  let i = 0
  const next = () => {
    if (res.destroyed) return
    if (i >= chunks.length) {
      res.write('data: [DONE]\n\n')
      res.end()
      return
    }
    const chunk = chunks[i]
    i += 1
    if (chunk === 'ABBRUCH') {
      res.destroy()
      return
    }
    if (chunk === 'ENDE_OHNE_ABSCHLUSS') {
      res.end()
      return
    }
    res.write(`data: ${JSON.stringify(chunk)}\n\n`)
    setTimeout(next, delayMs)
  }
  next()
}

function assistantStream(res, plan, userText) {
  const base = {
    id: 'mock',
    object: 'chat.completion.chunk',
    model: 'mock-modell',
  }
  const chunks = []
  if (plan.toolCalls) {
    if (plan.preText)
      chunks.push({
        ...base,
        choices: [
          { index: 0, delta: { role: 'assistant', content: plan.preText } },
        ],
      })
    plan.toolCalls.forEach((call, index) => {
      chunks.push({
        ...base,
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                {
                  index,
                  id: `call_${index}`,
                  type: 'function',
                  function: { name: call.name, arguments: '' },
                },
              ],
            },
          },
        ],
      })
      const args = call.arguments
      const mid = Math.ceil(args.length / 2)
      for (const part of [args.slice(0, mid), args.slice(mid)]) {
        chunks.push({
          ...base,
          choices: [
            {
              index: 0,
              delta: {
                tool_calls: [{ index, function: { arguments: part } }],
              },
            },
          ],
        })
      }
    })
    chunks.push({
      ...base,
      choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
    })
  } else {
    const words = plan.text.split(/(?<= )/)
    words.forEach((word, i) => {
      chunks.push({
        ...base,
        choices: [
          {
            index: 0,
            delta:
              i === 0
                ? { role: 'assistant', content: word }
                : { content: word },
          },
        ],
      })
      if (userText.includes('[mock:abbruch]') && i === 2) chunks.push('ABBRUCH')
      if (userText.includes('[mock:abgerissen]') && i === 2)
        chunks.push('ENDE_OHNE_ABSCHLUSS')
    })
    chunks.push({
      ...base,
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    })
  }
  chunks.push({
    ...base,
    choices: [],
    usage: { prompt_tokens: 1200, completion_tokens: 40 },
  })
  sse(res, chunks, 15)
}

function startMockLlm({ port = 0, key = null, host = '127.0.0.1' } = {}) {
  const requests = []
  /** Anfragen, bei denen der Aufrufer die Verbindung vor der Antwort schloss. */
  const aborted = []
  const server = http.createServer((req, res) => {
    if (
      req.method === 'GET' &&
      (req.url === '/health' || req.url === '/v1/models')
    ) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true, data: [{ id: 'mock-modell' }] }))
      return
    }
    if (req.method !== 'POST' || !req.url.endsWith('/chat/completions')) {
      res.writeHead(404).end()
      return
    }
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      let body
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      } catch {
        res.writeHead(400).end()
        return
      }
      requests.push({
        authorization: req.headers['authorization'] ?? null,
        body,
      })
      if (key && req.headers['authorization'] !== `Bearer ${key}`) {
        res.writeHead(401, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: { message: 'unauthorized' } }))
        return
      }
      const user = String(body.messages?.[1]?.content ?? '')
      if (Array.isArray(body.tools) && body.tools.length > 0) {
        const userText = lastUserText(body.messages ?? [])
        const wait = userText.includes('[mock:sehr-langsam]')
          ? 5000
          : userText.includes('[mock:langsam]')
          ? 600
          : 0
        if (userText.includes('[mock:ausfall]')) {
          res.writeHead(500, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: { message: 'kaputt' } }))
          return
        }
        const plan = assistantPlan(body)
        res.on('close', () => {
          if (!res.writableFinished) aborted.push(userText)
        })
        setTimeout(() => {
          if (body.stream) {
            assistantStream(res, plan, userText)
            return
          }
          const message = plan.toolCalls
            ? {
                role: 'assistant',
                content: plan.preText ?? null,
                tool_calls: plan.toolCalls.map((c, i) => ({
                  id: `call_${i}`,
                  type: 'function',
                  function: { name: c.name, arguments: c.arguments },
                })),
              }
            : { role: 'assistant', content: plan.text }
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(
            JSON.stringify({
              choices: [
                {
                  index: 0,
                  message,
                  finish_reason: plan.toolCalls ? 'tool_calls' : 'stop',
                },
              ],
              usage: { prompt_tokens: 1200, completion_tokens: 40 },
            })
          )
        }, wait)
        return
      }
      const reply = (status, payload, delay = 0) =>
        setTimeout(() => {
          res.writeHead(status, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(payload))
        }, delay)
      if (user.includes('[mock:ausfall]')) {
        reply(500, { error: { message: 'kaputt' } })
        return
      }
      if (user.includes('[mock:http400]')) {
        reply(400, { error: { message: 'ungueltig' } })
        return
      }
      if (user.includes('[mock:http429]')) {
        reply(429, { error: { message: 'zu viele' } })
        return
      }
      if (user.includes('[mock:leer]')) {
        reply(200, { choices: [] })
        return
      }
      const delay = user.includes('[mock:langsam]') ? 600 : 0
      let content
      if (user.includes('[mock:kaputt]')) content = 'das ist kein JSON'
      else if (user.includes('[mock:schema]'))
        content = JSON.stringify({ hallo: 1 })
      else content = JSON.stringify(answerFor(body))
      reply(
        200,
        {
          choices: [{ index: 0, message: { role: 'assistant', content } }],
          usage: { prompt_tokens: 1000, completion_tokens: 100 },
        },
        delay
      )
    })
  })
  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const actual = server.address().port
      resolve({
        server,
        port: actual,
        url: `http://${host}:${actual}/v1`,
        requests,
        aborted,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections?.()
            server.close(() => done())
          }),
      })
    })
  })
}

module.exports = { startMockLlm, answerFor, parseCatalogue, assistantPlan }

if (require.main === module) {
  const arg = (name) => {
    const at = process.argv.indexOf(`--${name}`)
    return at >= 0 ? process.argv[at + 1] : null
  }
  startMockLlm({
    port: Number(arg('port') ?? 5099),
    key: arg('key'),
  }).then((mock) => {
    console.log(`Mock-LLM auf ${mock.url}`)
    const stop = () => mock.close().then(() => process.exit(0))
    process.on('SIGTERM', stop)
    process.on('SIGINT', stop)
  })
}
