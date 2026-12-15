import type { Metadata } from 'next'
import PageMessage from '../components/PageMessage'

/**
 * Next 16 liest `metadata` auch aus `not-found.tsx` (als letzte Ebene nach
 * dem Layout) - für unbekannte Adressen und den statischen Export (404.html).
 *
 * - `title` ersetzt den Startseiten-Titel des Layouts.
 * - `robots: null` streicht das `index, follow` des Layouts. Das `noindex`
 *   schreibt Next für jede 404-Antwort selbst in den Kopf
 *   (`<meta name="robots" content="noindex">`); ein eigenes käme doppelt.
 *   Die E2E-Suite prüft das am Export (`landing-smoke.spec.ts`).
 */
export const metadata: Metadata = {
  title: 'Seite nicht gefunden – Bäckerei Heusser',
  robots: null,
}

export default function NotFound() {
  return (
    <PageMessage title="Seite nicht gefunden">
      Die gesuchte Seite wurde verschoben oder ist nicht mehr verfügbar.
    </PageMessage>
  )
}
