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
 * Ohne `NEXT_PUBLIC_EXTERN_API_URL` zeigt nur der Entwicklungsserver
 * (`PHASE_DEVELOPMENT_SERVER`) auf die lokale VM (`nx run bakery-api:serve-vm`,
 * Port 5010) - nicht auf die Box (5000), die keine Kundenwege mehr hat. Jeder
 * andere Lauf (Build, Export) bekommt ohne die Adresse `https://api.invalid`,
 * wie der Pages-Workflow ohne `EXTERN_API_URL`: nie localhost im Export.
 * Dieselbe Adresse nehmen Client (`lib/api.ts`) und CSP (`layout.tsx`), weil
 * beide den Wert von hier lesen.
 */
const LOKALE_VM = 'http://127.0.0.1:5010'
const KEINE_API = 'https://api.invalid'

/** @param {string} phase */
function apiUrl(phase) {
  const gesetzt = (process.env.NEXT_PUBLIC_EXTERN_API_URL || '').trim()
  if (gesetzt) return gesetzt
  return phase === 'phase-development-server' ? LOKALE_VM : KEINE_API
}

/** @param {string} phase @returns {import('next').NextConfig} */
const config = (phase) => ({
  output: 'export',
  images: { unoptimized: true },
  basePath,
  assetPrefix: basePath || undefined,
  trailingSlash: true,
  experimental: { externalDir: true },
  env: {
    NEXT_PUBLIC_EXTERN_BASE_PATH: basePath,
    NEXT_PUBLIC_EXTERN_API_URL: apiUrl(phase),
    // Ohne KUNDENAPP_START=an zeigt jede Seite oben „noch nicht in Betrieb“.
    NEXT_PUBLIC_KUNDENAPP_START: (process.env.KUNDENAPP_START || '').trim(),
  },
  poweredByHeader: false,
  reactStrictMode: true,
  devIndicators: false,
})

module.exports = config
module.exports.apiUrl = apiUrl
