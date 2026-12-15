import {
  VERLAUF_KEY,
  clearAssistentVerlauf,
  loadVerlauf,
  saveVerlauf,
  toApiMessages,
  type VerlaufEintrag,
} from './assistentVerlauf'

const entry = (
  n: number,
  role: 'user' | 'assistant' = 'user'
): VerlaufEintrag => ({
  id: `e${n}`,
  role,
  content: `Text ${n}`,
})

/** `sessionStorage` ist in test-setup.ts nur eine Attrappe: hier ein echter Speicher. */
function useMemorySessionStorage() {
  const data = new Map<string, string>()
  const store = window.sessionStorage as unknown as Record<string, jest.Mock>
  store['getItem'].mockImplementation((k: string) => data.get(k) ?? null)
  store['setItem'].mockImplementation((k: string, v: string) => {
    data.set(k, String(v))
  })
  store['removeItem'].mockImplementation((k: string) => {
    data.delete(k)
  })
  store['clear'].mockImplementation(() => data.clear())
}

beforeEach(() => useMemorySessionStorage())

describe('Verlauf des Assistenten', () => {
  it('liegt nur im sessionStorage und lässt sich laden und löschen', () => {
    saveVerlauf([entry(1), entry(2, 'assistant')])
    expect(window.sessionStorage.getItem(VERLAUF_KEY)).toContain('Text 1')
    expect(window.localStorage.setItem).not.toHaveBeenCalledWith(
      VERLAUF_KEY,
      expect.anything()
    )
    expect(loadVerlauf().map((e) => e.id)).toEqual(['e1', 'e2'])
    clearAssistentVerlauf()
    expect(loadVerlauf()).toEqual([])
  })

  it('ignoriert kaputte Einträge und kaputtes JSON', () => {
    window.sessionStorage.setItem(
      VERLAUF_KEY,
      JSON.stringify([
        entry(1),
        { id: 3 },
        { id: 'x', role: 'system', content: 'a' },
      ])
    )
    expect(loadVerlauf().map((e) => e.id)).toEqual(['e1'])
    window.sessionStorage.setItem(VERLAUF_KEY, '{kaputt')
    expect(loadVerlauf()).toEqual([])
  })

  it('behält höchstens 40 Einträge', () => {
    saveVerlauf(Array.from({ length: 60 }, (_, i) => entry(i)))
    const loaded = loadVerlauf()
    expect(loaded).toHaveLength(40)
    expect(loaded[39].id).toBe('e59')
  })

  it('toApiMessages: abgebrochene oder fehlerhafte Antworten gehen nie an das Modell', () => {
    const entries = [
      { id: '1', role: 'user', content: 'Frage 1' },
      {
        id: '2',
        role: 'assistant',
        content: 'Halbe Ant',
        fehler: 'Die Antwort wurde unterbrochen.',
      },
      { id: '3', role: 'user', content: 'Frage 2' },
    ] as never
    expect(toApiMessages(entries)).toEqual([
      { role: 'user', content: 'Frage 1' },
      { role: 'user', content: 'Frage 2' },
    ])
  })

  it('toApiMessages: nur Text, nur die letzten Nachrichten, nichts Leeres', () => {
    const many = Array.from({ length: 30 }, (_, i) => entry(i))
    many.push({ ...entry(99, 'assistant'), content: '  ' })
    const messages = toApiMessages(many)
    expect(messages.length).toBeLessThanOrEqual(12)
    expect(messages[messages.length - 1].content).toBe('Text 29')
    expect(Object.keys(messages[0]).sort()).toEqual(['content', 'role'])
  })
})
