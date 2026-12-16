import { kundenCsp } from './csp'

describe('kundenCsp', () => {
  it('erlaubt Verbindungen nur zur eigenen Seite und zur API', () => {
    const csp = kundenCsp('https://api.example.test/api/extern')
    expect(csp).toContain("connect-src 'self' https://api.example.test;")
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("base-uri 'none'")
    expect(csp).not.toContain('unsafe-eval')
    expect(csp).not.toContain('ws:')
  })

  it('eine kaputte API-Adresse öffnet nichts', () => {
    expect(kundenCsp('kein url')).toContain("connect-src 'self';")
  })

  it('Entwicklung: Hot Reload erlaubt', () => {
    const csp = kundenCsp('http://localhost:5000', true)
    expect(csp).toContain("'unsafe-eval'")
    expect(csp).toContain('connect-src')
    expect(csp).toContain('ws:')
  })
})
