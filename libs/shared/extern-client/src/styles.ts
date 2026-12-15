/**
 * Grundstile der externen Apps - nur über die Variablen aus `tokens.ts`.
 * Bewusst klein und funktional (mobil nutzbar, ausreichend große Ziele); das
 * visuelle Feintuning kommt aus einem eigenen Redesign, das hier ansetzt.
 */
import { tokensToCss } from './tokens'

export function baseStyles(): string {
  return `${tokensToCss()}
*, *::before, *::after { box-sizing: border-box; }
html { font-size: var(--font-size-base); }
body {
  margin: 0;
  background: var(--color-cream);
  color: var(--color-text);
  font-family: var(--font-body);
  line-height: 1.5;
}
h1, h2, h3 { font-family: var(--font-heading); color: var(--color-dark-brown); margin: 0 0 var(--space-md); }
h1 { font-size: var(--font-size-title); }
a { color: var(--color-highlight-dark); }
.ex-shell { min-height: 100vh; display: flex; flex-direction: column; }
.ex-header {
  background: var(--color-dark-brown); color: var(--color-white);
  padding: var(--space-md); display: flex; align-items: center; gap: var(--space-md); flex-wrap: wrap;
}
.ex-header h1 { color: var(--color-white); font-size: var(--font-size-large); margin: 0; flex: 1; }
.ex-nav { display: flex; gap: var(--space-sm); flex-wrap: wrap; }
.ex-nav a, .ex-nav button { color: var(--color-white); }
.ex-main { width: 100%; max-width: var(--layout-max-width); margin: 0 auto; padding: var(--space-md); flex: 1; }
.ex-card {
  background: var(--color-white); border: 1px solid var(--color-beige);
  border-radius: var(--radius-md); padding: var(--space-md); margin-bottom: var(--space-md);
}
.ex-btn {
  min-height: var(--layout-touch-target); padding: 0 var(--space-md);
  border: 0; border-radius: var(--radius-pill); cursor: pointer;
  background: var(--color-highlight); color: var(--color-white); font: inherit; font-weight: 600;
}
.ex-btn[disabled] { opacity: .5; cursor: not-allowed; }
.ex-btn-secondary { background: var(--color-beige); color: var(--color-dark-brown); }
.ex-link { background: none; border: 0; color: inherit; font: inherit; text-decoration: underline; cursor: pointer; min-height: var(--layout-touch-target); }
.ex-field { display: block; margin-bottom: var(--space-md); }
.ex-field input, .ex-field select, .ex-field textarea {
  display: block; width: 100%; min-height: var(--layout-touch-target);
  padding: var(--space-sm); border: 1px solid var(--color-macchiato);
  border-radius: var(--radius-sm); font: inherit; background: var(--color-white); color: inherit;
}
.ex-banner { padding: var(--space-sm) var(--space-md); text-align: center; background: var(--color-warning); color: var(--color-white); }
.ex-error { color: var(--color-danger); }
.ex-muted { color: var(--color-macchiato); }
.ex-table { width: 100%; border-collapse: collapse; }
.ex-table th, .ex-table td { text-align: left; padding: var(--space-sm); border-bottom: 1px solid var(--color-beige); }
.ex-table-wrap { overflow-x: auto; }
.ex-badge { display: inline-block; padding: 0 var(--space-sm); border-radius: var(--radius-pill); background: var(--color-beige); font-size: var(--font-size-small); }
.ex-badge-ok { background: var(--color-leaf-green); color: var(--color-white); }
.ex-badge-warn { background: var(--color-warning); color: var(--color-white); }
`
}
