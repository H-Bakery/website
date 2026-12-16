/**
 * PWA-Grundgerüst der externen Apps (TASK-104): Web-App-Manifest und
 * Service-Worker-Quelltext. Abhängigkeitsfreies CommonJS, damit das
 * Build-Skript (`tools/extern/write-pwa.mjs`) es ohne Transpilieren lädt.
 *
 * Der Service Worker cached **nur** statische Dateien der App (Hülle) - nie
 * die API und nie Antworten mit Anmeldedaten. Ohne Netz zeigt er die
 * zuletzt gesehene Seite bzw. `offline.html`; Daten der API gibt es dann
 * nicht (die App meldet „offline“).
 */
'use strict'

/** @param {{ name: string, shortName: string, basePath: string, themeColor?: string, backgroundColor?: string, description?: string }} o */
function manifest(o) {
  const base = (o.basePath || '').replace(/\/+$/, '')
  return {
    name: o.name,
    short_name: o.shortName,
    description: o.description || o.name,
    lang: 'de',
    start_url: `${base}/`,
    scope: `${base}/`,
    display: 'standalone',
    theme_color: o.themeColor || '#5a2e2a',
    background_color: o.backgroundColor || '#fff3e6',
    icons: [
      {
        src: `${base}/icon.svg`,
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any maskable',
      },
    ],
  }
}

/** @param {{ version: string, basePath: string }} o */
function serviceWorkerSource(o) {
  const base = (o.basePath || '').replace(/\/+$/, '')
  return `// Erzeugt von tools/extern/write-pwa.mjs - nicht von Hand ändern.
const BASE = ${JSON.stringify(base)}
// /app und /partner teilen eine Origin (und damit den Cache-Speicher): jede App
// räumt nur Caches mit ihrem eigenen Präfix auf, nie die der anderen oder fremde.
const PREFIX = 'bakery-extern' + BASE.replace(/[^A-Za-z0-9]+/g, '-') + '-'
const CACHE = PREFIX + ${JSON.stringify(o.version)}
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
`
}

/** Seite für „kein Netz und nichts im Speicher“. */
function offlineHtml(o) {
  return `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Offline - ${o.name}</title>
<style>body{font-family:system-ui,sans-serif;background:#fff3e6;color:#3b2b28;text-align:center;padding:3rem 1rem}h1{color:#5a2e2a}</style>
</head><body><h1>Keine Verbindung</h1>
<p>Sie sind gerade offline. Bitte Internetverbindung prüfen und die Seite neu laden.</p></body></html>
`
}

/** Schlichtes App-Symbol (Brezel-Initial auf Braun) - Platzhalter fürs Redesign. */
function iconSvg(letter) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#5a2e2a"/><circle cx="256" cy="256" r="170" fill="#fff3e6"/><text x="256" y="320" font-family="Georgia,serif" font-size="200" text-anchor="middle" fill="#d038ba">${letter}</text></svg>
`
}

module.exports = { manifest, serviceWorkerSource, offlineHtml, iconSvg }
