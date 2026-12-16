'use client'

import { useEffect } from 'react'

import { registerServiceWorker } from '@bakery/shared/extern-client'

export function ServiceWorker() {
  useEffect(() => {
    registerServiceWorker(process.env['NEXT_PUBLIC_EXTERN_BASE_PATH'] || '')
  }, [])
  return null
}
