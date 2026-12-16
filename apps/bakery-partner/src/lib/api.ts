import { createExternClient } from '@bakery/shared/extern-client'

/** API-Adresse zur Bauzeit (`NEXT_PUBLIC_EXTERN_API_URL`); lokal die Entwicklungs-API. */
export const API_URL =
  process.env['NEXT_PUBLIC_EXTERN_API_URL'] || 'http://localhost:5000'

/** Basispfad der App auf der Pages-Seite (`/partner`). */
export const BASE_PATH = process.env['NEXT_PUBLIC_EXTERN_BASE_PATH'] || ''

export const client = createExternClient({ baseUrl: API_URL, kind: 'partner' })
