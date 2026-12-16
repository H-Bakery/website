import { useEffect, useState } from 'react'

/**
 * Hash-Routing: die App ist ein statischer Export auf GitHub Pages, ein Neuladen
 * unter `/partner/bestellungen` fände dort keine Datei. `#/bestellungen/b12`
 * funktioniert überall - und der Einladungslink (`#einladung=…`) bleibt dabei
 * im Fragment, das nie an einen Server geschickt wird.
 */
export type Route =
  | { name: 'einladung'; token: string }
  | { name: 'start' }
  | { name: 'bestellungen' }
  | { name: 'bestellung-neu'; fromRef: string | null }
  | { name: 'bestellung'; ref: string }
  | { name: 'rechnungen' }
  | { name: 'backschrank' }

export function parseHash(hash: string): Route {
  const value = hash.replace(/^#/, '')
  const invite = /^einladung=([A-Za-z0-9_-]+)$/.exec(value)
  if (invite) return { name: 'einladung', token: invite[1] }
  const path = value.replace(/^\/+/, '').split('?')
  const parts = path[0].split('/').filter(Boolean)
  if (parts[0] === 'bestellungen') {
    if (parts[1] === 'neu') {
      const from = /(?:^|&)von=([bv]\d+)(?:&|$)/.exec(path[1] ?? '')
      return { name: 'bestellung-neu', fromRef: from ? from[1] : null }
    }
    if (parts[1] && /^[bv]\d+$/.test(parts[1])) {
      return { name: 'bestellung', ref: parts[1] }
    }
    return { name: 'bestellungen' }
  }
  if (parts[0] === 'rechnungen') return { name: 'rechnungen' }
  if (parts[0] === 'backschrank') return { name: 'backschrank' }
  return { name: 'start' }
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>({ name: 'start' })
  useEffect(() => {
    const update = () => setRoute(parseHash(window.location.hash))
    update()
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  return route
}

export function go(path: string): void {
  window.location.hash = path
}
