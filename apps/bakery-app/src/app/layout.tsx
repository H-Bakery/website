import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'

import { ServiceWorker } from '../components/ServiceWorker'
import { Vorschau } from '../components/Vorschau'
import { kundenCsp } from '../lib/csp'

import '../styles/kunde.css'
import '../styles/karte.css'
import '../styles/bestellen.css'

const BASE = process.env['NEXT_PUBLIC_EXTERN_BASE_PATH'] || ''
/**
 * Wie `lib/api.ts` (ohne den Client im Server-Layout zu laden). Die Entwicklung
 * bekommt die lokale VM aus `next.config.js`; der Rückfall hier gilt nur ohne diese.
 */
const API_URL =
  process.env['NEXT_PUBLIC_EXTERN_API_URL'] || 'http://127.0.0.1:5010'

export const metadata: Metadata = {
  title: 'Bäckerei Heusser',
  description: 'Die App der Bäckerei Heusser.',
  // Kein Suchmaschinen-Eintrag: die App ist für Angemeldete.
  robots: { index: false, follow: false },
  manifest: `${BASE}/manifest.webmanifest`,
  icons: { icon: `${BASE}/icon.svg` },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#2a1812',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="de">
      <head>
        <meta
          httpEquiv="Content-Security-Policy"
          content={kundenCsp(API_URL, process.env.NODE_ENV === 'development')}
        />
      </head>
      <body>
        <ServiceWorker />
        <Vorschau />
        {children}
      </body>
    </html>
  )
}
