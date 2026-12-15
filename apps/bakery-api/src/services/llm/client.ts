/**
 * Client für ein lokales, OpenAI-kompatibles Sprachmodell (TASK-095).
 *
 * Wiederverwendbar (TASK-096 ergänzt `tools`, `stream` und Abbruch): ein
 * Aufruf von `POST {LLM_BASE_URL}/chat/completions`, die Antwort ist der Text
 * der ersten Wahl. Kundentexte gehen nur an dieses lokale Modell, nie an einen
 * Cloud-Anbieter.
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

/** Ein Fehler ohne Inhalt: nur Code (und HTTP-Status). */
export class LlmError extends Error {
  constructor(readonly code: LlmErrorCode, readonly status?: number) {
    super(`LLM-Fehler: ${code}${status ? ` (${status})` : ''}`)
    this.name = 'LlmError'
  }
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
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
  /** Weitere Felder des Bodys (z. B. `tools`) - für TASK-096. */
  extraBody?: Record<string, unknown>
  /** Abbruch von außen. */
  signal?: AbortSignal
}

export interface ChatResult {
  content: string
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

export type FetchLike = (
  url: string,
  init: {
    method: string
    headers: Record<string, string>
    body: string
    signal: AbortSignal
  }
) => Promise<{
  ok: boolean
  status: number
  json(): Promise<unknown>
}>

export interface LlmClientOptions {
  /** Wird bei jedem Aufruf gefragt; Standard: `loadLlmConfig()`. */
  config?: () => LlmConfig | null
  fetch?: FetchLike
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

  /** Ein Chat-Aufruf ohne Streaming. Wirft `LlmError`. */
  async chat(request: ChatRequest): Promise<ChatResult> {
    const config = this.configFn()
    if (!config) throw new LlmError('not_configured')
    const key = this.apiKey(config)
    const body: Record<string, unknown> = {
      model: config.model,
      messages: request.messages,
      temperature: request.temperature ?? 0,
      stream: false,
      ...request.extraBody,
    }
    if (request.maxTokens) body['max_tokens'] = request.maxTokens
    if (config.reasoningEffort)
      body['reasoning_effort'] = config.reasoningEffort
    if (request.jsonSchema) {
      body['response_format'] = {
        type: 'json_schema',
        json_schema: request.jsonSchema,
      }
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    }
    if (key) headers['Authorization'] = `Bearer ${key}`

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
        choices?: Array<{ message?: { content?: unknown } }>
        usage?: { prompt_tokens?: unknown; completion_tokens?: unknown }
      }
      const content = parsed?.choices?.[0]?.message?.content
      if (typeof content !== 'string') throw new LlmError('bad_response')
      const num = (v: unknown) => (typeof v === 'number' ? v : null)
      return {
        content,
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
