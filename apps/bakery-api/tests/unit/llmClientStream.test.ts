/**
 * TASK-096: Erweiterungen des LLM-Clients - Werkzeuge, Strom, Abbruch,
 * Erreichbarkeit. Eingespritztes `fetch`, kein Netz, nie ein echtes Modell.
 */
import {
  LlmClient,
  LlmError,
  sseData,
  type FetchLike,
  type LlmStreamEvent,
} from '../../src/services/llm'

const CONFIG = {
  baseUrl: 'http://modell.example/v1',
  model: 'mock',
  apiKeyFile: null,
  timeoutMs: 1000,
  reasoningEffort: 'none',
}

function byteStream(parts: string[]) {
  const encoder = new TextEncoder()
  let index = 0
  return {
    getReader() {
      return {
        async read() {
          if (index >= parts.length) return { done: true }
          return { done: false, value: encoder.encode(parts[index++]) }
        },
        async cancel() {
          index = parts.length
        },
      }
    },
  }
}
const frame = (data: unknown) =>
  `data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`

function streamFetch(
  parts: string[],
  seen: Array<Record<string, unknown>> = []
) {
  const fetchFn: FetchLike = async (_url, init) => {
    seen.push(JSON.parse(init.body ?? '{}'))
    return {
      ok: true,
      status: 200,
      json: async () => ({}),
      body: byteStream(parts) as never,
    }
  }
  return fetchFn
}

async function collect(
  client: LlmClient,
  signal?: AbortSignal
): Promise<LlmStreamEvent[]> {
  const out: LlmStreamEvent[] = []
  for await (const e of client.stream({
    messages: [{ role: 'user', content: 'Hallo' }],
    signal,
  }))
    out.push(e)
  return out
}

describe('sseData', () => {
  it('setzt Ereignisse über Brocken zusammen und endet bei [DONE]', async () => {
    const lines: string[] = []
    for await (const line of sseData(
      byteStream([
        'data: {"a"',
        ':1}\n\ndata: {"b":2}\r\n',
        '\n: ping\n\ndata: [DONE]\n\ndata: x\n\n',
      ]) as never
    ))
      lines.push(line)
    expect(lines).toEqual(['{"a":1}', '{"b":2}'])
  })
})

describe('stream', () => {
  it('liefert Text und am Ende die Verbrauchszahlen', async () => {
    const seen: Array<Record<string, unknown>> = []
    const client = new LlmClient({
      config: () => CONFIG,
      fetch: streamFetch(
        [
          frame({ choices: [{ delta: { content: 'Gu' } }] }),
          frame({ choices: [{ delta: { content: 'ten Tag' } }] }),
          frame({ choices: [{ delta: {}, finish_reason: 'stop' }] }),
          frame({
            choices: [],
            usage: { prompt_tokens: 10, completion_tokens: 3 },
          }),
          frame('[DONE]'),
        ],
        seen
      ),
    })
    const events = await collect(client)
    expect(
      events
        .filter((e) => e.type === 'text')
        .map((e) => (e as { delta: string }).delta)
    ).toEqual(['Gu', 'ten Tag'])
    expect(events[events.length - 1]).toMatchObject({
      type: 'done',
      promptTokens: 10,
      completionTokens: 3,
    })
    expect(seen[0]).toMatchObject({ stream: true, model: 'mock' })
  })

  it('setzt zerstückelte Werkzeugaufrufe je Index zusammen', async () => {
    const client = new LlmClient({
      config: () => CONFIG,
      fetch: streamFetch([
        frame({
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'a',
                    function: { name: 'kasse', arguments: '' },
                  },
                  {
                    index: 1,
                    id: 'b',
                    function: { name: 'vergleich', arguments: '{"m' },
                  },
                ],
              },
            },
          ],
        }),
        frame({
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    function: { arguments: '{"zeitraum":"gestern"}' },
                  },
                  { index: 1, function: { arguments: 'etrik":"umsatz"}' } },
                ],
              },
            },
          ],
        }),
        frame({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }),
      ]),
    })
    const calls = (await collect(client)).find(
      (e) => e.type === 'tool_calls'
    ) as {
      toolCalls: Array<{
        id: string
        function: { name: string; arguments: string }
      }>
    }
    expect(
      calls.toolCalls.map((c) => [c.id, c.function.name, c.function.arguments])
    ).toEqual([
      ['a', 'kasse', '{"zeitraum":"gestern"}'],
      ['b', 'vergleich', '{"metrik":"umsatz"}'],
    ])
  })

  it('HTTP-Fehler und Müll im Strom werden zu LlmError', async () => {
    const down = new LlmClient({
      config: () => CONFIG,
      fetch: async () => ({ ok: false, status: 503, json: async () => ({}) }),
    })
    await expect(collect(down)).rejects.toBeInstanceOf(LlmError)
    const garbage = new LlmClient({
      config: () => CONFIG,
      fetch: streamFetch([frame('kein json')]),
    })
    await expect(collect(garbage)).rejects.toMatchObject({
      code: 'bad_response',
    })
  })

  it('Strom ohne finish_reason und ohne [DONE] ist abgerissen (bad_response)', async () => {
    const truncated = new LlmClient({
      config: () => CONFIG,
      fetch: streamFetch([
        frame({ choices: [{ delta: { content: 'Guten' } }] }),
      ]),
    })
    await expect(collect(truncated)).rejects.toMatchObject({
      code: 'bad_response',
    })
    // [DONE] allein genügt (manche Server senden kein finish_reason)
    const done = new LlmClient({
      config: () => CONFIG,
      fetch: streamFetch([
        frame({ choices: [{ delta: { content: 'Ok' } }] }),
        frame('[DONE]'),
      ]),
    })
    expect((await collect(done)).some((e) => e.type === 'done')).toBe(true)
  })

  it('Abbruch von außen: Code aborted', async () => {
    const controller = new AbortController()
    const fetchFn: FetchLike = async (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () =>
          reject(Object.assign(new Error('abort'), { name: 'AbortError' }))
        )
      })
    const client = new LlmClient({ config: () => CONFIG, fetch: fetchFn })
    const pending = collect(client, controller.signal)
    controller.abort()
    await expect(pending).rejects.toMatchObject({ code: 'aborted' })
  })
})

describe('health', () => {
  it('true bei 200 auf /models, false bei Fehler oder ohne Einrichtung', async () => {
    const urls: string[] = []
    const ok = new LlmClient({
      config: () => CONFIG,
      fetch: async (url) => {
        urls.push(url)
        return { ok: true, status: 200, json: async () => ({}) }
      },
    })
    expect(await ok.health()).toBe(true)
    expect(urls).toEqual(['http://modell.example/v1/models'])
    const bad = new LlmClient({
      config: () => CONFIG,
      fetch: async () => {
        throw new Error('weg')
      },
    })
    expect(await bad.health()).toBe(false)
    expect(await new LlmClient({ config: () => null }).health()).toBe(false)
  })
})

describe('chat mit Werkzeugen', () => {
  it('schickt tools/tool_choice und liefert toolCalls', async () => {
    const seen: Array<Record<string, unknown>> = []
    const client = new LlmClient({
      config: () => CONFIG,
      fetch: async (_url, init) => {
        seen.push(JSON.parse(init.body ?? '{}'))
        return {
          ok: true,
          status: 200,
          json: async () => ({
            choices: [
              {
                finish_reason: 'tool_calls',
                message: {
                  content: null,
                  tool_calls: [
                    { id: 'x', function: { name: 'kasse', arguments: '{}' } },
                  ],
                },
              },
            ],
          }),
        }
      },
    })
    const result = await client.chat({
      messages: [{ role: 'user', content: 'Umsatz?' }],
      tools: [
        {
          type: 'function',
          function: {
            name: 'kasse',
            description: 'd',
            parameters: { type: 'object' },
          },
        },
      ],
    })
    expect(seen[0]).toMatchObject({ tool_choice: 'auto' })
    expect(result.toolCalls[0].function.name).toBe('kasse')
    expect(result.finishReason).toBe('tool_calls')
  })
})
