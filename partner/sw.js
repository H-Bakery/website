// Erzeugt von tools/extern/write-pwa.mjs - nicht von Hand ändern.
const BASE = "/partner"
// /app und /partner teilen eine Origin (und damit den Cache-Speicher): jede App
// räumt nur Caches mit ihrem eigenen Präfix auf, nie die der anderen oder fremde.
const PREFIX = 'bakery-extern' + BASE.replace(/[^A-Za-z0-9]+/g, '-') + '-'
const CACHE = PREFIX + "mxxpnnpr"
const SHELL = [BASE + '/', BASE + '/offline.html', BASE + '/icon.svg', BASE + '/manifest.webmanifest']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  // Nur GET, nur die eigene Herkunft, nur unter dem Pfad der App; nie die API.
  if (req.method !== 'GET' || url.origin !== self.location.origin) return
  if (!url.pathname.startsWith(BASE + '/')) return
  if (url.pathname.includes('/api/')) return
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put(req, copy))
          return res
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match(BASE + '/offline.html')))
    )
    return
  }
  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit
      return fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put(req, copy))
        }
        return res
      })
    })
  )
})
