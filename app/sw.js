// Erzeugt von tools/extern/write-pwa.mjs - nicht von Hand ändern.
const BASE = "/app"
// /app und /partner teilen eine Origin (und damit den Cache-Speicher): jede App
// räumt nur Caches mit ihrem eigenen Präfix auf, nie die der anderen oder fremde.
const PREFIX = 'bakery-extern' + BASE.replace(/[^A-Za-z0-9]+/g, '-') + '-'
const CACHE = PREFIX + "mxyp39d9"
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

SHELL.push(...["/_next/static/css/f2e149d36c14076b.css","/_next/static/chunks/webpack-bc58e19ccc3a6259.js","/_next/static/chunks/87c73c54-94dfd33dd614faf8.js","/_next/static/chunks/968-2af3c4a04741b078.js","/_next/static/chunks/main-app-b649b9ee067b5932.js","/_next/static/chunks/511-7fecceb54201937b.js","/_next/static/chunks/app/layout-6dcf8d17e59e78c1.js","/_next/static/chunks/111-cd1eac74d2901c30.js","/_next/static/chunks/app/page-28cd9a6de86aefbe.js","/_next/static/chunks/polyfills-42372ed130431b0a.js","/_next/static/media/aehren.92118b89.svg","/_next/static/media/brot.5209b05f.webp","/_next/static/media/heusser.aaf80cc0.svg","/_next/static/media/papier.2c1a1c33.svg"].map(pfad => BASE + pfad))
