/**
 * Client für ein lokales, OpenAI-kompatibles Sprachmodell (TASK-095).
 *
 * Wiederverwendbar: ein Aufruf von `POST {LLM_BASE_URL}/chat/completions`, die
 * Antwort ist der Text der ersten Wahl (`chat`) oder ein Strom von Ereignissen
 * (`stream`, TASK-096: Text-Deltas, Werkzeugaufrufe, Abbruch per `signal`).
 * `health()` fragt `GET {LLM_BASE_URL}/models`. Kundentexte gehen nur an dieses
 * lokale Modell, nie an einen Cloud-Anbieter.
 *
 * Umgebung (bei jedem Aufruf neu gelesen):
 *   LLM_BASE_URL          z. B. `http://modell.example:8080/v1`; leer = Funktion aus
 *   LLM_MODEL             Modellname (Pflicht, sonst gilt die Funktion als aus)
 *   LLM_API_KEY_FILE      Pfad einer Datei mit dem Schlüssel (nie der Schlüssel
 *                         selbst in der Umgebung); leer = ohne Authorization
 *   LLM_TIMEOUT_MS        Gesamtzeitlimit, Standard 60000
 *   LLM_REASONING_EFFORT  `none` (Standard), `minimal`, `low`, `medium`, `high`;
 *                         `omit` sendet das Feld nicht
 *
 * Datenschutz: Weder Anfrage noch Antwort werden je geloggt (auch nicht in
 * Fehlertexten). Es wird **keine** Sitzungs- oder Gesprächs-ID gesendet (das
 * Modell darf keine Verläufe wiedererkennen). Fehler tragen nur einen Code.
 */
import * as fs from 'fs'

export interface LlmConfig {
  baseUrl: string
  model: string
  apiKeyFile: string | null
  timeoutMs: number
  reasoningEffort: string | null
}

export type LlmErrorCode =
  | 'not_configured'
  | 'key_unreadable'
  | 'unavailable' // nicht erreichbar
  | 'timeout'
  | 'http' // das Modell antwortete mit einem Fehlerstatus
  | 'bad_response' // Antwort ohne Text
  | 'busy' // zu viele Anfragen gleichzeitig (Warteschlange voll)
  | 'aborted' // von außen abgebrochen (`signal`), nur `stream`

/** Ein Fehler ohne Inhalt: nur Code (und HTTP-Status). */
export class LlmError extends Error {
  constructor(readonly code: LlmErrorCode, readonly status?: number) {
    super(`LLM-Fehler: ${code}${status ? ` (${status})` : ''}`)
    this.name = 'LlmError'
  }
}

/** Ein Werkzeug, wie das Modell es sieht (OpenAI `tools`). */
export interface ToolDefinition {
  type: 'function'
  function: {
    name: string
    description: string
    /** JSON-Schema der Argumente. */
    parameters: Record<string, unknown>
  }
}

/** Ein Aufruf des Modells; `arguments` ist ein JSON-Text (ungeprüft!). */
export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  /** Nur `assistant`: die Werkzeugaufrufe dieser Runde. */
  tool_calls?: ToolCall[]
  /** Nur `tool`: auf welchen Aufruf diese Nachricht antwortet. */
  tool_call_id?: string
}

export interface JsonSchemaFormat {
  name: string
  strict?: boolean
  schema: Record<string, unknown>
}

export interface ChatRequest {
  messages: ChatMessage[]
  /** Antwort als JSON nach diesem Schema (`response_format: json_schema`). */
  jsonSchema?: JsonSchemaFormat
  maxTokens?: number
  temperature?: number
  /** Werkzeuge, die das Modell aufrufen darf (TASK-096). */
  tools?: ToolDefinition[]
  toolChoice?: 'auto' | 'none' | 'required'
  /** Weitere Felder des Bodys. */
  extraBody?: Record<string, unknown>
  /** Abbruch von außen. */
  signal?: AbortSignal
}

export interface ChatResult {
  content: string
  /** Werkzeugaufrufe der Antwort (leer ohne `tools`). */
  toolCalls: ToolCall[]
  finishReason: string | null
  promptTokens: number | null
  completionTokens: number | null
  durationMs: number
}

/** Ereignisse von `LlmClient.stream()`. */
export type LlmStreamEvent =
  | { type: 'text'; delta: string }
  /** Einmal am Ende, nur wenn das Modell Werkzeuge aufrufen will. */
  | { type: 'tool_calls'; toolCalls: ToolCall[] }
  | {
      type: 'done'
      finishReason: string | null
      promptTokens: number | null
      completionTokens: number | null
      durationMs: number
    }

export const DEFAULT_TIMEOUT_MS = 60_000
const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high']

/** Die Einstellung aus der Umgebung, `null` = Funktion aus. */
export function loadLlmConfig(
  env: NodeJS.ProcessEnv = process.env
): LlmConfig | null {
  const baseUrl = (env['LLM_BASE_URL'] ?? '').trim().replace(/\/+$/, '')
  if (!baseUrl) return null
  const model = (env['LLM_MODEL'] ?? '').trim()
  if (!model) return null
  const timeout = Number((env['LLM_TIMEOUT_MS'] ?? '').trim())
  const effortRaw = (env['LLM_REASONING_EFFORT'] ?? '').trim().toLowerCase()
  let reasoningEffort: string | null = 'none'
  if (effortRaw === 'omit') reasoningEffort = null
  else if (EFFORTS.includes(effortRaw)) reasoningEffort = effortRaw
  return {
    baseUrl,
    model,
    apiKeyFile: (env['LLM_API_KEY_FILE'] ?? '').trim() || null,
    timeoutMs:
      Number.isFinite(timeout) && timeout >= 1000
        ? timeout
        : DEFAULT_TIMEOUT_MS,
    reasoningEffort,
  }
}

/** Der Teil eines Lesestroms, den `stream()` braucht (Web `ReadableStream`). */
export interface ByteStream {
  getReader(): {
    read(): Promise<{ done: boolean; value?: Uint8Array }>
    cancel(reason?: unknown): Promise<void>
    releaseLock?(): void
  }
}

export type FetchLike = (
  url: string,
  init: {
    method: string
    headers: Record<string, string>
    body?: string
    signal: AbortSignal
  }
) => Promise<{
  ok: boolean
  status: number
  json(): Promise<unknown>
  /** Nur für `stream()`. */
  body?: ByteStream | null
}>

/** Höchste Größe eines einzelnen Stromereignisses (Schutz vor Endlosdaten). */
const MAX_SSE_LINE = 256 * 1024

/**
 * Zerlegt einen SSE-Strom in die `data:`-Zeilen. Ein Ereignis kann über
 * mehrere Brocken laufen; `[DONE]` beendet den Strom.
 */
export async function* sseData(
  body: ByteStream,
  state: { done: boolean } = { done: false }
): AsyncGenerator<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      if (buffer.length > MAX_SSE_LINE * 4) throw new LlmError('bad_response')
      let at: number
      while ((at = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, at).replace(/\r$/, '')
        buffer = buffer.slice(at + 1)
        if (line.length > MAX_SSE_LINE) throw new LlmError('bad_response')
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (data === '[DONE]') {
          state.done = true
          return
        }
        if (data) yield data
      }
    }
    const rest = buffer.trim()
    if (rest.startsWith('data:')) {
      const data = rest.slice(5).trim()
      if (data === '[DONE]') state.done = true
      else if (data) yield data
    }
  } finally {
    reader.cancel().catch(() => undefined)
  }
}

export interface LlmClientOptions {
  /** Wird bei jedem Aufruf gefragt; Standard: `loadLlmConfig()`. */
  config?: () => LlmConfig | null
  fetch?: FetchLike
}

/** Werkzeugaufrufe einer nicht gestreamten Antwort; Ungültiges fällt weg. */
function parseToolCalls(raw: unknown): ToolCall[] {
  if (!Array.isArray(raw)) return []
  const calls: ToolCall[] = []
  raw.forEach((item, index) => {
    const call = item as {
      id?: unknown
      function?: { name?: unknown; arguments?: unknown }
    }
    if (typeof call?.function?.name !== 'string' || !call.function.name) return
    calls.push({
      id: typeof call.id === 'string' && call.id ? call.id : `call_${index}`,
      type: 'function',
      function: {
        name: call.function.name,
        arguments:
          typeof call.function.arguments === 'string'
            ? call.function.arguments
            : '',
      },
    })
  })
  return calls
}

export class LlmClient {
  private readonly configFn: () => LlmConfig | null
  private readonly fetchFn: FetchLike

  constructor(options: LlmClientOptions = {}) {
    this.configFn = options.config ?? (() => loadLlmConfig())
    this.fetchFn = options.fetch ?? (globalThis.fetch as unknown as FetchLike)
  }

  /** Ist ein Modell eingerichtet? */
  configured(): boolean {
    return this.configFn() !== null
  }

  /** Zeitlimit eines Aufrufs (ms); ohne Einrichtung der Standard. */
  timeoutMs(): number {
    return this.configFn()?.timeoutMs ?? DEFAULT_TIMEOUT_MS
  }

  private keyModeWarned = false

  private apiKey(config: LlmConfig): string | null {
    if (!config.apiKeyFile) return null
    try {
      if (!this.keyModeWarned) {
        const mode = fs.statSync(config.apiKeyFile).mode & 0o777
        // 0600/0640 sind recht; alles darüber (z. B. für alle lesbar) einmal melden
        if (mode & ~0o640) {
          this.keyModeWarned = true
          console.warn(
            '[WARN] [llm] Die Schlüsseldatei ist für mehr Benutzer zugänglich als nötig (empfohlen: chmod 600).'
          )
        }
      }
      const key = fs.readFileSync(config.apiKeyFile, 'utf-8').trim()
      if (!key) throw new Error('leer')
      return key
    } catch {
      // Nie der Pfad-Inhalt, nie der Systemfehlertext.
      throw new LlmError('key_unreadable')
    }
  }

  private requestBody(
    config: LlmConfig,
    request: ChatRequest,
    stream: boolean
  ): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model: config.model,
      messages: request.messages,
      temperature: request.temperature ?? 0,
      stream,
      ...request.extraBody,
    }
    if (stream) body['stream_options'] = { include_usage: true }
    if (request.maxTokens) body['max_tokens'] = request.maxTokens
    if (config.reasoningEffort)
      body['reasoning_effort'] = config.reasoningEffort
    if (request.jsonSchema) {
      body['response_format'] = {
        type: 'json_schema',
        json_schema: request.jsonSchema,
      }
    }
    if (request.tools?.length) {
      body['tools'] = request.tools
      body['tool_choice'] = request.toolChoice ?? 'auto'
    }
    return body
  }

  private headers(key: string | null): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    }
    if (key) headers['Authorization'] = `Bearer ${key}`
    return headers
  }

  /**
   * Antwortet das Modell auf `GET {LLM_BASE_URL}/models`? Kurzes Zeitlimit,
   * nie eine Ausnahme: `false` bei jedem Fehler. Schickt keine Nutzerdaten.
   */
  async health(
    options: { timeoutMs?: number; signal?: AbortSignal } = {}
  ): Promise<boolean> {
    const config = this.configFn()
    if (!config) return false
    const controller = new AbortController()
    const timer = setTimeout(
      () => controller.abort(),
      options.timeoutMs ?? 3000
    )
    const onAbort = () => controller.abort()
    options.signal?.addEventListener('abort', onAbort, { once: true })
    try {
      const response = await this.fetchFn(`${config.baseUrl}/models`, {
        method: 'GET',
        headers: this.headers(this.apiKey(config)),
        signal: controller.signal,
      })
      return response.ok
    } catch {
      return false
    } finally {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
    }
  }

  /**
   * Ein Chat-Aufruf mit Streaming (TASK-096). Liefert Text-Deltas, am Ende die
   * Werkzeugaufrufe (falls es welche gibt) und `done`. Das Zeitlimit
   * (`LLM_TIMEOUT_MS`) gilt für den ganzen Strom, `request.signal` bricht ab
   * (dann `LlmError('aborted')`) und schließt die Verbindung zum Modell.
   * Wirft `LlmError`.
   */
  async *stream(request: ChatRequest): AsyncGenerator<LlmStreamEvent> {
    const config = this.configFn()
    if (!config) throw new LlmError('not_configured')
    const key = this.apiKey(config)
    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, config.timeoutMs)
    const onAbort = () => controller.abort()
    if (request.signal?.aborted) controller.abort()
    request.signal?.addEventListener('abort', onAbort, { once: true })
    const started = Date.now()
    const fail = (fallback: LlmErrorCode): LlmError =>
      new LlmError(
        timedOut ? 'timeout' : request.signal?.aborted ? 'aborted' : fallback
      )
    try {
      let response
      try {
        response = await this.fetchFn(`${config.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: this.headers(key),
          body: JSON.stringify(this.requestBody(config, request, true)),
          signal: controller.signal,
        })
      } catch {
        throw fail('unavailable')
      }
      if (!response.ok) throw new LlmError('http', response.status)
      if (!response.body) throw new LlmError('bad_response')

      const calls = new Map<number, ToolCall>()
      let finishReason: string | null = null
      let promptTokens: number | null = null
      let completionTokens: number | null = null
      let sawChoice = false
      const streamState = { done: false }
      try {
        for await (const data of sseData(response.body, streamState)) {
          let chunk: {
            choices?: Array<{
              delta?: {
                content?: unknown
                tool_calls?: Array<{
                  index?: unknown
                  id?: unknown
                  function?: { name?: unknown; arguments?: unknown }
                }>
              }
              finish_reason?: unknown
            }>
            usage?: { prompt_tokens?: unknown; completion_tokens?: unknown }
          }
          try {
            chunk = JSON.parse(data)
          } catch {
            throw new LlmError('bad_response')
          }
          const num = (v: unknown) => (typeof v === 'number' ? v : null)
          if (chunk.usage) {
            promptTokens = num(chunk.usage.prompt_tokens) ?? promptTokens
            completionTokens =
              num(chunk.usage.completion_tokens) ?? completionTokens
          }
          const choice = chunk.choices?.[0]
          if (!choice) continue
          sawChoice = true
          const delta = choice.delta
          if (typeof delta?.content === 'string' && delta.content) {
            yield { type: 'text', delta: delta.content }
          }
          for (const part of delta?.tool_calls ?? []) {
            const index = typeof part.index === 'number' ? part.index : 0
            const call = calls.get(index) ?? {
              id: '',
              type: 'function' as const,
              function: { name: '', arguments: '' },
            }
            if (typeof part.id === 'string' && part.id) call.id = part.id
            if (typeof part.function?.name === 'string')
              call.function.name += part.function.name
            if (typeof part.function?.arguments === 'string')
              call.function.arguments += part.function.arguments
            calls.set(index, call)
          }
          if (typeof choice.finish_reason === 'string')
            finishReason = choice.finish_reason
        }
      } catch (error) {
        if (error instanceof LlmError) throw error
        throw fail('unavailable')
      }
      if (timedOut || request.signal?.aborted) throw fail('unavailable')
      // Ein Strom ohne Abschluss (weder finish_reason noch [DONE]) ist abgerissen.
      if (!sawChoice || (finishReason === null && !streamState.done))
        throw new LlmError('bad_response')
      const toolCalls = [...calls.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([index, call]) => ({ ...call, id: call.id || `call_${index}` }))
        .filter((call) => call.function.name)
      if (toolCalls.length) yield { type: 'tool_calls', toolCalls }
      yield {
        type: 'done',
        finishReason,
        promptTokens,
        completionTokens,
        durationMs: Date.now() - started,
      }
    } finally {
      clearTimeout(timer)
      request.signal?.removeEventListener('abort', onAbort)
      controller.abort()
    }
  }

  /** Ein Chat-Aufruf ohne Streaming. Wirft `LlmError`. */
  async chat(request: ChatRequest): Promise<ChatResult> {
    const config = this.configFn()
    if (!config) throw new LlmError('not_configured')
    const key = this.apiKey(config)
    const body = this.requestBody(config, request, false)
    const headers = this.headers(key)

    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, config.timeoutMs)
    const onAbort = () => controller.abort()
    request.signal?.addEventListener('abort', onAbort, { once: true })
    const started = Date.now()
    try {
      let response
      try {
        response = await this.fetchFn(`${config.baseUrl}/chat/completions`, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: controller.signal,
        })
      } catch {
        throw new LlmError(timedOut ? 'timeout' : 'unavailable')
      }
      if (!response.ok) throw new LlmError('http', response.status)
      let json: unknown
      try {
        json = await response.json()
      } catch {
        throw new LlmError(timedOut ? 'timeout' : 'bad_response')
      }
      const parsed = json as {
        choices?: Array<{
          message?: { content?: unknown; tool_calls?: unknown }
          finish_reason?: unknown
        }>
        usage?: { prompt_tokens?: unknown; completion_tokens?: unknown }
      }
      const message = parsed?.choices?.[0]?.message
      const toolCalls = parseToolCalls(message?.tool_calls)
      const content = message?.content
      if (typeof content !== 'string' && toolCalls.length === 0)
        throw new LlmError('bad_response')
      const num = (v: unknown) => (typeof v === 'number' ? v : null)
      const finish = parsed.choices?.[0]?.finish_reason
      return {
        content: typeof content === 'string' ? content : '',
        toolCalls,
        finishReason: typeof finish === 'string' ? finish : null,
        promptTokens: num(parsed.usage?.prompt_tokens),
        completionTokens: num(parsed.usage?.completion_tokens),
        durationMs: Date.now() - started,
      }
    } finally {
      clearTimeout(timer)
      request.signal?.removeEventListener('abort', onAbort)
    }
  }
}
