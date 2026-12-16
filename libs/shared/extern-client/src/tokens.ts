/**
 * Design-Tokens der externen Apps (Partner, Kunden-App) - **die eine Stelle**
 * für Farben, Schrift, Abstände und Radien. Quelle der Werte:
 * `docs/brand-identity.md`. Ein Redesign ändert nur diese Datei (und
 * `styles.ts`); die Komponenten nehmen ausschließlich `var(--…)`.
 */
export const designTokens = {
  color: {
    highlight: '#d038ba',
    highlightDark: '#a02e94',
    highlightLight: '#e666d3',
    macchiato: '#928168',
    cream: '#fff3e6',
    beige: '#e6d8c3',
    darkBrown: '#5a2e2a',
    text: '#3b2b28',
    white: '#ffffff',
    leafGreen: '#7a9b6b',
    danger: '#b3261e',
    warning: '#8a5a00',
  },
  font: {
    heading: "Cinzel, Georgia, 'Times New Roman', serif",
    body: "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    sizeBase: '16px',
    sizeSmall: '0.875rem',
    sizeLarge: '1.25rem',
    sizeTitle: '1.75rem',
  },
  space: {
    xs: '0.25rem',
    sm: '0.5rem',
    md: '1rem',
    lg: '1.5rem',
    xl: '2.5rem',
  },
  radius: { sm: '6px', md: '12px', pill: '999px' },
  layout: { maxWidth: '960px', touchTarget: '44px' },
} as const

export type DesignTokens = typeof designTokens

/** Semantische CSS-Variablen aus den Tokens (`--color-…`, `--space-…`). */
export function tokensToCss(tokens: DesignTokens = designTokens): string {
  const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
  const lines: string[] = []
  for (const [group, values] of Object.entries(tokens)) {
    for (const [name, value] of Object.entries(values)) {
      lines.push(`  --${kebab(group)}-${kebab(name)}: ${value};`)
    }
  }
  return `:root {\n${lines.join('\n')}\n}\n`
}
