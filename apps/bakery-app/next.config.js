// @ts-check

/**
 * Kunden-App (Bäckerei Heusser): rein statischer Export für GitHub Pages (TASK-104), kein withNx().
 * Der Basis-Pfad kommt aus EXTERN_BASE_PATH (z. B. `/app`), die API-Adresse aus
 * NEXT_PUBLIC_EXTERN_API_URL (Bauzeit-Variable). `externalDir`: die gemeinsame
 * Lib libs/shared/extern-client liegt außerhalb dieses Ordners.
 */

/** @param {string | undefined} raw */
function normalizeBasePath(raw) {
  const value = (raw || '').trim().replace(/\/+$/, '')
  if (value === '') return ''
  if (!/^(\/[A-Za-z0-9._-]+)+$/.test(value)) {
    throw new Error(
      `EXTERN_BASE_PATH muss mit "/" beginnen und darf nur Buchstaben, Ziffern, ".", "_" und "-" enthalten (bekommen: "${raw}")`
    )
  }
  return value
}

const basePath = normalizeBasePath(process.env.EXTERN_BASE_PATH)

/**
 * Ohne `NEXT_PUBLIC_EXTERN_API_URL` zeigt die Entwicklung auf die lokale VM
 * (`nx run bakery-api:serve-vm`, Port 5010) - nicht auf die Box (5000), die
 * keine Kundenwege mehr hat. Ein Produktions-Build braucht die Adresse
 * ausdrücklich (Repository-Variable `EXTERN_API_URL`).
 */
const LOKALE_VM = 'http://127.0.0.1:5010'
const apiUrl =
  (process.env.NEXT_PUBLIC_EXTERN_API_URL || '').trim() ||
  (process.env.NODE_ENV === 'production' ? '' : LOKALE_VM)

/** @type {import('next').NextConfig} */
const config = {
  output: 'export',
  images: { unoptimized: true },
  basePath,
  assetPrefix: basePath || undefined,
  trailingSlash: true,
  experimental: { externalDir: true },
  env: {
    NEXT_PUBLIC_EXTERN_BASE_PATH: basePath,
    NEXT_PUBLIC_EXTERN_API_URL: apiUrl,
    // Ohne KUNDENAPP_START=an zeigt jede Seite oben „noch nicht in Betrieb“.
    NEXT_PUBLIC_KUNDENAPP_START: (process.env.KUNDENAPP_START || '').trim(),
  },
  poweredByHeader: false,
  reactStrictMode: true,
  devIndicators: false,
}

module.exports = config
