'use client'

import { useEffect } from 'react'

import { registerServiceWorker } from '@bakery/shared/extern-client'

export function ServiceWorker() {
  useEffect(() => {
    const base = process.env['NEXT_PUBLIC_EXTERN_BASE_PATH'] || ''
    // Der gemeinsame Helfer wartet auf „load“. Bei später Hydrierung ist
    // das Ereignis bereits vorbei.
    if (document.readyState !== 'complete') {
      registerServiceWorker(base)
    } else if (
      process.env.NODE_ENV === 'production' &&
      'serviceWorker' in navigator
    ) {
      void navigator.serviceWorker
        .register(`${base}/sw.js`, { scope: `${base}/` })
        .catch(() => undefined)
    }
  }, [])
  return null
}
