import { designTokens, tokensToCss } from './tokens'
import { baseStyles } from './styles'

describe('Design-Tokens', () => {
  it('erzeugt CSS-Variablen für jede Gruppe', () => {
    const css = tokensToCss()
    expect(css).toContain('--color-highlight: #d038ba;')
    expect(css).toContain('--color-dark-brown: #5a2e2a;')
    expect(css).toContain('--font-size-base: 16px;')
    expect(css).toContain('--space-md: 1rem;')
    expect(css).toContain('--layout-touch-target: 44px;')
  })

  it('die Grundstile nutzen Farben nur über Variablen', () => {
    const styles = baseStyles()
      .split('\n')
      .slice(
        baseStyles()
          .split('\n')
          .findIndex((l) => l.startsWith('*, *::before'))
      )
    const joined = styles.join('\n')
    for (const hex of Object.values(designTokens.color)) {
      expect(joined.toLowerCase()).not.toContain(hex.toLowerCase())
    }
  })
})
