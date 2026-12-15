/**
 * Client des Assistenten (`/api/assistent`, TASK-096): Status, Frage als
 * Server-Sent Events und der Zähler für angeklickte Sprünge. Die Antwort kommt
 * gestreamt (`fetch` mit Bearer - `EventSource` kann weder POST noch Header).
 */
import { apiClient } from '@bakery/shared/data-access'

export interface AssistentStatus {
  /** Ist ein Modell eingerichtet? */
  aktiv: boolean
  /** Antwortet es? `null` = nicht eingerichtet. */
  erreichbar: boolean | null
}

export type AssistentStreamEvent =
  | { type: 'status'; text: string }
  | { type: 'text'; delta: string }
  | { type: 'quellen'; items: string[] }
  | {
      type: 'vorschlaege'
      items: Array<{
        id: string
        label: string
        url: string
        anker: string | null
      }>
    }
  | { type: 'hinweis'; text: string }
  | { type: 'fehler'; code: string; message: string }
  | { type: 'ende' }

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

/** Text, wenn der Strom ohne Abschluss endet. */
export const UNTERBROCHEN_TEXT = 'Die Antwort wurde unterbrochen.'

export class AssistentRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string
  ) {
    super(message)
    this.name = 'AssistentRequestError'
  }
}

/** `GET /api/assistent/status`; `null`, wenn der Aufruf scheitert (kein Knopf). */
export async function fetchAssistentStatus(): Promise<AssistentStatus | null> {
  try {
    const res = await apiClient.get<AssistentStatus>('/api/assistent/status')
    return res?.data ?? null
  } catch {
    return null
  }
}

/** Ein Klick auf einen Sprungknopf (nur ein Zähler, kein Inhalt). */
export function reportJump(): void {
  apiClient.post('/api/assistent/sprung', {}).catch(() => undefined)
}

/**
 * Zerlegt einen SSE-Strom in `{ event, data }`. Ein Ereignis endet mit einer
 * Leerzeile; Kommentarzeilen (`: ping`) werden übergangen.
 */
export async function* readSse(
  body: ReadableStream<Uint8Array>
): AsyncGenerator<{ event: string; data: string }> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let at: number
      while ((at = buffer.search(/\r?\n\r?\n/)) >= 0) {
        const block = buffer.slice(0, at)
        buffer = buffer.slice(at).replace(/^\r?\n\r?\n/, '')
        let event = 'message'
        const data: string[] = []
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith(':')) continue
          if (line.startsWith('event:')) event = line.slice(6).trim()
          else if (line.startsWith('data:'))
            data.push(line.slice(5).trimStart())
        }
        if (data.length > 0) yield { event, data: data.join('\n') }
      }
    }
  } finally {
    reader.cancel().catch(() => undefined)
  }
}

/**
 * Stellt eine Frage. `onEvent` bekommt die Ereignisse in der Reihenfolge der
 * API. Wirft `AssistentRequestError` bei HTTP-Fehlern vor dem Strom (403, 409
 * „beschäftigt“, 429, 404 …); Fehler mitten im Strom kommen als `fehler`-Ereignis.
 * `signal` bricht ab (die API bricht dann den Modellaufruf ab).
 */
export async function streamChat(
  messages: ChatMessage[],
  onEvent: (event: AssistentStreamEvent) => void,
  signal: AbortSignal
): Promise<void> {
  // Ein leichter Aufruf vorab erneuert bei Bedarf das Token (der `apiClient`
  // macht das bei 401 selbst; der Strom unten kann es nicht).
  await apiClient.get('/api/assistent/status').catch(() => undefined)
  const response = await fetch(`${apiClient.getBaseUrl()}/api/assistent/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      ...apiClient.getAuthHeader(),
    },
    body: JSON.stringify({ messages }),
    signal,
  })
  if (!response.ok || !response.body) {
    let message = 'Der Assistent ist gerade nicht erreichbar.'
    let code: string | undefined
    try {
      const body = (await response.json()) as {
        message?: string
        error?: string
      }
      if (typeof body.message === 'string') message = body.message
      code = body.error
    } catch {
      // keine JSON-Antwort: Standardtext
    }
    throw new AssistentRequestError(message, response.status, code)
  }
  let finished = false
  for await (const { event, data } of readSse(response.body)) {
    let payload: Record<string, unknown>
    try {
      payload = JSON.parse(data)
    } catch {
      continue
    }
    const known = [
      'status',
      'text',
      'quellen',
      'vorschlaege',
      'hinweis',
      'fehler',
      'ende',
    ]
    if (!known.includes(event)) continue
    onEvent({ type: event, ...payload } as AssistentStreamEvent)
    if (event === 'ende') {
      finished = true
      return
    }
  }
  // Der Strom ist ohne „ende“ zu Ende gegangen (Verbindung abgerissen, Proxy):
  // die Antwort ist abgeschnitten und wird so gekennzeichnet.
  if (!finished && !signal.aborted)
    onEvent({
      type: 'fehler',
      code: 'unterbrochen',
      message: UNTERBROCHEN_TEXT,
    })
}
