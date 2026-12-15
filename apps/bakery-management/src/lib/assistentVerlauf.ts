/**
 * Verlauf des Assistenten: nur im Browser (`sessionStorage`, endet mit dem
 * Tab), nie auf dem Server. „Abmelden“ löscht ihn (`clearAssistentVerlauf`).
 */
export const VERLAUF_KEY = 'bakery-assistent-verlauf'
const MAX_ENTRIES = 40

export interface VerlaufEintrag {
  id: string
  role: 'user' | 'assistant'
  content: string
  /** Zeitpunkt (ms), nur Anzeige. */
  zeit?: number
  /** Statuszeilen und Quellen, nur Anzeige. */
  quellen?: string[]
  vorschlaege?: Array<{ id: string; label: string; url: string }>
  /** Antwort mit Fehler beendet: der Text bleibt stehen, geht aber nie wieder an das Modell. */
  fehler?: string
  /** Zahlen-Wächter: eine Zahl der Antwort ist nicht aus den App-Daten belegt. */
  hinweis?: string
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

export function loadVerlauf(): VerlaufEintrag[] {
  const store = storage()
  if (!store) return []
  try {
    const raw = JSON.parse(store.getItem(VERLAUF_KEY) ?? '[]')
    if (!Array.isArray(raw)) return []
    return raw
      .filter(
        (e): e is VerlaufEintrag =>
          e &&
          typeof e.id === 'string' &&
          (e.role === 'user' || e.role === 'assistant') &&
          typeof e.content === 'string'
      )
      .slice(-MAX_ENTRIES)
  } catch {
    return []
  }
}

export function saveVerlauf(entries: VerlaufEintrag[]): void {
  const store = storage()
  if (!store) return
  try {
    store.setItem(VERLAUF_KEY, JSON.stringify(entries.slice(-MAX_ENTRIES)))
  } catch {
    // Speicher voll oder gesperrt: der Verlauf bleibt dann nur im Speicher.
  }
}

export function clearAssistentVerlauf(): void {
  try {
    storage()?.removeItem(VERLAUF_KEY)
  } catch {
    // nichts zu löschen
  }
}

/** Die Nachrichten, die an die API gehen: nur Text, nur die letzten Runden. */
export function toApiMessages(
  entries: VerlaufEintrag[]
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const messages = entries
    // abgebrochene oder fehlerhafte Antworten (Teiltext) nie als Verlauf an das Modell
    .filter(
      (e) => e.content.trim() !== '' && !(e.role === 'assistant' && e.fehler)
    )
    .map((e) => ({ role: e.role, content: e.content }))
  // Höchstens 12 Nachrichten und 12000 Zeichen (die API erlaubt 24 / 16000).
  let total = 0
  const picked: typeof messages = []
  for (let i = messages.length - 1; i >= 0 && picked.length < 12; i -= 1) {
    total += messages[i].content.length
    if (total > 12000 && picked.length > 0) break
    picked.unshift(messages[i])
  }
  while (picked.length > 0 && picked[0].role !== 'user') picked.shift()
  return picked
}
