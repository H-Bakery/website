import { TextDecoder, TextEncoder } from 'util'

import { apiClient } from '@bakery/shared/data-access'
import { readSse, streamChat, UNTERBROCHEN_TEXT } from './assistentApi'

// jsdom bringt TextEncoder/TextDecoder nicht mit.
Object.assign(globalThis, { TextDecoder, TextEncoder })

function bodyOf(parts: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  let i = 0
  return {
    getReader: () => ({
      read: async () =>
        i < parts.length
          ? { done: false, value: encoder.encode(parts[i++]) }
          : { done: true, value: undefined },
      cancel: async () => undefined,
    }),
  } as unknown as ReadableStream<Uint8Array>
}

async function all(parts: string[]) {
  const out: Array<{ event: string; data: string }> = []
  for await (const e of readSse(bodyOf(parts))) out.push(e)
  return out
}

describe('readSse', () => {
  it('zerlegt Ereignisse, auch über Brocken und mit CRLF; Kommentare fallen weg', async () => {
    expect(
      await all([
        'event: status\ndata: {"text":"a"}\n\n: ping\n\nevent: te',
        'xt\r\ndata: {"delta":"b"}\r\n\r\ndata: {"x":1}\n\n',
      ])
    ).toEqual([
      { event: 'status', data: '{"text":"a"}' },
      { event: 'text', data: '{"delta":"b"}' },
      { event: 'message', data: '{"x":1}' },
    ])
  })

  it('ein unvollständiges Ende wird nicht ausgegeben', async () => {
    expect(await all(['event: text\ndata: {"delta":"a"}'])).toEqual([])
  })
})

describe('streamChat: Strom ohne Abschluss', () => {
  const frame = (event: string, data: object) =>
    `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
  const run = async (
    parts: string[],
    signal = new AbortController().signal
  ) => {
    jest.spyOn(apiClient, 'get').mockResolvedValue({} as never)
    jest.spyOn(apiClient, 'getBaseUrl').mockReturnValue('http://api')
    jest.spyOn(apiClient, 'getAuthHeader').mockReturnValue({})
    globalThis.fetch = jest
      .fn()
      .mockResolvedValue({ ok: true, body: bodyOf(parts) }) as never
    const events: Array<{ type: string }> = []
    await streamChat(
      [{ role: 'user', content: 'x' }],
      (e) => events.push(e),
      signal
    )
    return events
  }

  it('mit „ende“: keine zusätzliche Meldung', async () => {
    const events = await run([
      frame('text', { delta: 'Hallo' }),
      frame('ende', {}),
    ])
    expect(events.map((e) => e.type)).toEqual(['text', 'ende'])
  })

  it('ohne „ende“ und ohne „fehler“: „Die Antwort wurde unterbrochen.“', async () => {
    const events = await run([frame('text', { delta: 'Hal' })])
    expect(events[events.length - 1]).toEqual({
      type: 'fehler',
      code: 'unterbrochen',
      message: UNTERBROCHEN_TEXT,
    })
    expect(UNTERBROCHEN_TEXT).toBe('Die Antwort wurde unterbrochen.')
  })

  it('vom Nutzer abgebrochen: keine Meldung', async () => {
    const controller = new AbortController()
    controller.abort()
    const events = await run(
      [frame('text', { delta: 'Hal' })],
      controller.signal
    )
    expect(events.map((e) => e.type)).toEqual(['text'])
  })
})
