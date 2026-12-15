/**
 * TASK-095: der LLM-Client (`src/services/llm`) - Umgebung, Anfrage, Fehlercodes.
 * Mit einem eingespritzten `fetch`, kein Netz, nie ein echtes Modell.
 */
import * as fs from 'fs'
import * as path from 'path'

import {
  LlmClient,
  LlmError,
  loadLlmConfig,
  type FetchLike,
} from '../../src/services/llm'
import { removeTempDirs, tempDir } from '../helpers/hqProducts'

afterAll(() => removeTempDirs())

const CONFIG = {
  baseUrl: 'http://modell.example/v1',
  model: 'mock',
  apiKeyFile: null,
  timeoutMs: 1000,
  reasoningEffort: 'none',
}

describe('loadLlmConfig', () => {
  it('ohne LLM_BASE_URL oder LLM_MODEL ist die Funktion aus', () => {
    expect(loadLlmConfig({})).toBeNull()
    expect(loadLlmConfig({ LLM_BASE_URL: 'http://x/v1' })).toBeNull()
    expect(loadLlmConfig({ LLM_MODEL: 'm' })).toBeNull()
  })

  it('Standard: 60 s, reasoning_effort none, Schrägstrich am Ende weg', () => {
    expect(
      loadLlmConfig({ LLM_BASE_URL: 'http://x/v1/', LLM_MODEL: ' m ' })
    ).toEqual({
      baseUrl: 'http://x/v1',
      model: 'm',
      apiKeyFile: null,
      timeoutMs: 60000,
      reasoningEffort: 'none',
    })
  })

  it('liest Schlüsseldatei, Zeitlimit und reasoning_effort; Unsinn fällt auf den Standard', () => {
    const base = { LLM_BASE_URL: 'http://x/v1', LLM_MODEL: 'm' }
    expect(
      loadLlmConfig({
        ...base,
        LLM_API_KEY_FILE: '/etc/bakery/llm-key',
        LLM_TIMEOUT_MS: '15000',
        LLM_REASONING_EFFORT: 'LOW',
      })
    ).toMatchObject({
      apiKeyFile: '/etc/bakery/llm-key',
      timeoutMs: 15000,
      reasoningEffort: 'low',
    })
    expect(
      loadLlmConfig({
        ...base,
        LLM_TIMEOUT_MS: 'abc',
        LLM_REASONING_EFFORT: 'x',
      })
    ).toMatchObject({ timeoutMs: 60000, reasoningEffort: 'none' })
    expect(
      loadLlmConfig({ ...base, LLM_REASONING_EFFORT: 'omit' })?.reasoningEffort
    ).toBeNull()
  })
})

function ok(content: unknown, extra: Record<string, unknown> = {}) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 12, completion_tokens: 3 },
      ...extra,
    }),
  }
}

describe('LlmClient.chat', () => {
  it('schickt Modell, Nachrichten, Schema und reasoning_effort - ohne Sitzungsfelder', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = []
    const fetch: FetchLike = async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) })
      return ok('{"a":1}')
    }
    const client = new LlmClient({ config: () => CONFIG, fetch })
    const result = await client.chat({
      messages: [{ role: 'user', content: 'hallo' }],
      jsonSchema: { name: 's', strict: true, schema: { type: 'object' } },
      maxTokens: 50,
    })
    expect(result).toMatchObject({
      content: '{"a":1}',
      promptTokens: 12,
      completionTokens: 3,
    })
    expect(calls[0].url).toBe('http://modell.example/v1/chat/completions')
    expect(calls[0].body).toEqual({
      model: 'mock',
      messages: [{ role: 'user', content: 'hallo' }],
      temperature: 0,
      stream: false,
      max_tokens: 50,
      reasoning_effort: 'none',
      response_format: {
        type: 'json_schema',
        json_schema: { name: 's', strict: true, schema: { type: 'object' } },
      },
    })
  })

  it('liest den Schlüssel aus der Datei (jedes Mal neu) und schickt ihn nur als Bearer', async () => {
    const file = path.join(tempDir('llm-client-'), 'key')
    fs.writeFileSync(file, 'geheim-eins\n')
    const seen: Array<string | undefined> = []
    const fetch: FetchLike = async (_url, init) => {
      seen.push(init.headers['Authorization'])
      return ok('x')
    }
    const client = new LlmClient({
      config: () => ({ ...CONFIG, apiKeyFile: file }),
      fetch,
    })
    await client.chat({ messages: [] })
    fs.writeFileSync(file, 'geheim-zwei')
    await client.chat({ messages: [] })
    expect(seen).toEqual(['Bearer geheim-eins', 'Bearer geheim-zwei'])
  })

  it.each([
    ['nicht eingerichtet', () => null, async () => ok('x'), 'not_configured'],
    [
      'Schlüsseldatei fehlt',
      () => ({ ...CONFIG, apiKeyFile: '/gibt/es/nicht' }),
      async () => ok('x'),
      'key_unreadable',
    ],
    [
      'nicht erreichbar',
      () => CONFIG,
      async () => {
        throw new Error('ECONNREFUSED 10.0.0.1 geheim')
      },
      'unavailable',
    ],
    [
      'HTTP-Fehler',
      () => CONFIG,
      async () => ({ ok: false, status: 503, json: async () => ({}) }),
      'http',
    ],
    ['Antwort ohne Text', () => CONFIG, async () => ok(null), 'bad_response'],
  ])(
    '%s → LlmError ohne Inhalt in der Meldung',
    async (_n, config, fetch, code) => {
      const client = new LlmClient({
        config: config as () => never,
        fetch: fetch as FetchLike,
      })
      const error = await client.chat({ messages: [] }).catch((e) => e)
      expect(error).toBeInstanceOf(LlmError)
      expect(error.code).toBe(code)
      expect(error.message).not.toMatch(/geheim|gibt\/es/)
    }
  )

  it('Zeitüberschreitung → timeout', async () => {
    const fetch: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('abort')))
      })
    const client = new LlmClient({
      config: () => ({ ...CONFIG, timeoutMs: 30 }),
      fetch,
    })
    await expect(client.chat({ messages: [] })).rejects.toMatchObject({
      code: 'timeout',
    })
  })

  it('weitere Felder (tools) und Abbruch von außen gehen durch - für TASK-096', async () => {
    let body: Record<string, unknown> = {}
    const controller = new AbortController()
    const fetch: FetchLike = (_url, init) => {
      body = JSON.parse(init.body)
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('abort')))
        controller.abort()
      })
    }
    const client = new LlmClient({ config: () => CONFIG, fetch })
    await expect(
      client.chat({
        messages: [],
        extraBody: { tools: [] },
        signal: controller.signal,
      })
    ).rejects.toMatchObject({ code: 'unavailable' })
    expect(body['tools']).toEqual([])
  })
})
