import { TextDecoder, TextEncoder } from 'util'

import { readSse } from './assistentApi'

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
