import { cssString } from '../finance/FinancePrint'

export const INK = '#111'
export const SECONDARY = '#444'
export const SERIF =
  '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif'
const SANS =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'

/**
 * Seitenformat und Fußzeile (Stand + Seitenzahl) über `@page`-Randfelder
 * (Chrome ab 131; andere Browser drucken ohne Fußzeile, „Stand“ steht
 * deshalb auch im Kopf). Rohes CSS wie in `FinancePrint.tsx`.
 */
export function a4PortraitPageCss(footerLeft?: string): string {
  const size = 'size: A4 portrait;'
  if (footerLeft === undefined) return `@page { ${size} margin: 0; }`
  const font = `font: 7.5pt ${SANS}; color: ${SECONDARY};`
  return [
    '@page {',
    `  ${size}`,
    '  margin: 13mm 13mm 15mm 13mm;',
    `  @bottom-left { content: ${cssString(footerLeft)}; ${font} }`,
    `  @bottom-right { content: "Seite " counter(page) " von " counter(pages); ${font} }`,
    '}',
  ].join('\n')
}

export const A4_PORTRAIT_SX = {
  // ---- Blatt: am Bildschirm ein weißes A4-Blatt, im Druck die Seite selbst
  color: INK,
  bgcolor: '#fff',
  fontFamily: SANS,
  fontSize: '9.5pt',
  lineHeight: 1.35,
  width: '210mm',
  maxWidth: '100%',
  mx: 'auto',
  p: '13mm',
  border: '1px solid',
  borderColor: 'divider',
  borderRadius: 1,
  boxShadow: 3,
  colorScheme: 'light',
  '@media (max-width: 900px)': { p: '6mm' },
  '@media print': {
    width: 'auto',
    p: 0,
    border: 0,
    borderRadius: 0,
    boxShadow: 'none',
  },
  '& *': { boxSizing: 'border-box' },
} as const
