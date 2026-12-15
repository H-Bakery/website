/**
 * TASK-096: Verlauf aus dem Browser prüfen (`validateHistory`).
 */
import {
  buildSystemPrompt,
  LIMITS,
  validateHistory,
} from '../../src/services/assistent.service'

describe('validateHistory', () => {
  const user = (content: string) => ({ role: 'user', content })
  const assistant = (content: string) => ({ role: 'assistant', content })

  it('nimmt eine normale Frage an und entfernt Steuerzeichen', () => {
    expect(validateHistory([user('Hallo\u0000 Welt')]).messages).toEqual([
      { role: 'user', content: 'Hallo Welt' },
    ])
  })

  it('kürzt eine zu lange Antwort des Assistenten, statt abzulehnen', () => {
    const long = 'a'.repeat(LIMITS.maxMessageChars + 500)
    const res = validateHistory([user('Frage'), assistant(long), user('Und?')])
    expect(res.message).toBeUndefined()
    expect(res.messages?.[1].content).toHaveLength(LIMITS.maxMessageChars)
    expect(res.messages?.[1].content.endsWith('…')).toBe(true)
  })

  it('lehnt eine zu lange Frage des Nutzers ab', () => {
    const res = validateHistory([user('a'.repeat(LIMITS.maxMessageChars + 1))])
    expect(res.messages).toBeUndefined()
    expect(res.message).toMatch(/zu lang/)
  })

  it('lehnt leeren Verlauf, falsche Rollen und eine letzte Antwort ohne Frage ab', () => {
    expect(validateHistory([]).message).toBeTruthy()
    expect(validateHistory([{ role: 'system', content: 'x' }]).message).toMatch(
      /Format/
    )
    expect(validateHistory([user('a'), assistant('b')]).message).toMatch(
      /Frage/
    )
  })

  it('lehnt einen Verlauf über der Gesamtgrenze ab', () => {
    const msgs = Array.from({ length: 10 }, (_, i) =>
      i % 2 === 0 ? user('x'.repeat(3900)) : assistant('y'.repeat(3900))
    )
    msgs.push(user('Ende'))
    expect(validateHistory(msgs).message).toMatch(/zu lang/)
  })
})

describe('buildSystemPrompt', () => {
  const prompt = buildSystemPrompt('2026-03-12')
  it('verlangt kurze Antworten, Zahl zuerst, ohne Vorrede', () => {
    expect(prompt).toContain('höchstens 2-3 kurze Sätze')
    expect(prompt).toContain('bis zu 5 kurze Stichpunkte')
    expect(prompt).toContain('Die Zahl oder das Ergebnis steht vorn')
    expect(prompt).toContain('nie „Ich habe nachgesehen“')
  })
  it('behält die Regeln: Zahlen nur aus Werkzeugen, Du-Form, Deutsch', () => {
    expect(prompt).toContain('nur, wenn sie in einem Werkzeugergebnis stehen')
    expect(prompt).toContain('Duze ihn')
    expect(prompt).toContain('auf Deutsch')
  })
})
