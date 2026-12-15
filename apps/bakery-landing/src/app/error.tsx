'use client'

import React from 'react'
import PageMessage from '../components/PageMessage'

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  React.useEffect(() => {
    console.error('Error boundary caught:', error)

    // Auto-recover from stale webpack chunk cache in dev mode.
    // When the browser serves a cached page.js with outdated module factories,
    // hydration fails with "Cannot read properties of undefined (reading 'call')".
    // Fix: re-fetch all chunk scripts with cache:'reload' to bust the HTTP cache,
    // then reload the page. sessionStorage guard prevents infinite reload loops.
    if (
      process.env.NODE_ENV === 'development' &&
      error?.message?.includes("reading 'call'")
    ) {
      const key = '__webpack_cache_reload'
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1')
        const scripts = document.querySelectorAll(
          'script[src*="/_next/static/chunks/"]'
        )
        Promise.all(
          Array.from(scripts).map((s) =>
            fetch((s as HTMLScriptElement).src, { cache: 'reload' })
          )
        ).then(() => window.location.reload())
      }
    }
  }, [error])

  return (
    <PageMessage title="Etwas ist schiefgelaufen" reset={reset}>
      Bitte versuchen Sie es erneut oder rufen Sie uns an.
      {process.env.NODE_ENV === 'development' && error.message && (
        <code>{error.message}</code>
      )}
    </PageMessage>
  )
}
