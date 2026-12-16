/** Browser-Seite des PWA-Grundgerüsts: Service Worker anmelden, Online-Status. */
import { useEffect, useState } from 'react'

/** Meldet den Service Worker an (nur in sicherem Kontext und im Produktionsbau). */
export function registerServiceWorker(basePath: string): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return
  if (process.env['NODE_ENV'] !== 'production') return
  const base = basePath.replace(/\/+$/, '')
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${base}/sw.js`, { scope: `${base}/` })
      .catch(() => undefined)
  })
}

/** `true`, solange der Browser online ist. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(true)
  useEffect(() => {
    setOnline(navigator.onLine)
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}
