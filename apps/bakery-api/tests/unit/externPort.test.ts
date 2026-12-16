/**
 * EXTERN_PORT (TASK-104): Standard 5001, ungültige Werte und Kollision mit PORT
 * werden beim Start abgelehnt.
 */
import { ConfigError, parseExternPort } from '../../src/config/env'

describe('parseExternPort', () => {
  it('nimmt 5001 ohne Einstellung', () => {
    expect(parseExternPort(undefined, 5000)).toBe(5001)
    expect(parseExternPort('', 5000)).toBe(5001)
  })
  it('übernimmt einen gültigen Port', () => {
    expect(parseExternPort('5600', 5000)).toBe(5600)
  })
  it('lehnt Unsinn und den Haupt-Port ab', () => {
    for (const bad of ['0', '70000', 'abc', '5.5']) {
      expect(() => parseExternPort(bad, 5000)).toThrow(ConfigError)
    }
    expect(() => parseExternPort('5000', 5000)).toThrow(/differ/)
  })
})
