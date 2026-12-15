import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'

import { ServiceWorker } from '../components/ServiceWorker'

const BASE = process.env['NEXT_PUBLIC_EXTERN_BASE_PATH'] || ''

export const metadata: Metadata = {
  title: 'Bäckerei Heusser Partner',
  description:
    'Bestellungen, Rechnungen und Lieferungen für Geschäftskunden der Bäckerei Heusser.',
  // Kein Suchmaschinen-Eintrag: die App ist für Angemeldete.
  robots: { index: false, follow: false },
  manifest: `${BASE}/manifest.webmanifest`,
  icons: { icon: `${BASE}/icon.svg` },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#5a2e2a',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="de">
      <body>
        <ServiceWorker />
        {children}
      </body>
    </html>
  )
}
