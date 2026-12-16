// eslint-disable-next-line @typescript-eslint/no-var-requires
const pwa = require('./pwa.core')

describe('PWA-Grundgerüst', () => {
  it('baut das Manifest unter dem Basispfad', () => {
    const m = pwa.manifest({
      name: 'Bäckerei Heusser Partner',
      shortName: 'Partner',
      basePath: '/partner/',
    })
    expect(m).toMatchObject({
      start_url: '/partner/',
      scope: '/partner/',
      display: 'standalone',
      lang: 'de',
    })
    expect(m.icons[0].src).toBe('/partner/icon.svg')
  })

  it('der Service Worker fasst die API nie an und bleibt unter dem Pfad', () => {
    const sw: string = pwa.serviceWorkerSource({
      version: 'v1',
      basePath: '/partner',
    })
    expect(sw).toContain('const BASE = "/partner"')
    expect(sw).toContain("url.pathname.includes('/api/')")
    expect(sw).toContain("req.method !== 'GET'")
    expect(() => new Function(sw)).not.toThrow()
  })

  it('räumt beim Aktivieren nur eigene alte Caches weg, nie fremde', async () => {
    const run = async (basePath: string, existing: string[]) => {
      const sw: string = pwa.serviceWorkerSource({ version: 'v2', basePath })
      const names = new Set(existing)
      const handlers: Record<string, (e: unknown) => void> = {}
      const fakeSelf = {
        location: { origin: 'https://pages.example.test' },
        addEventListener: (type: string, h: (e: unknown) => void) => {
          handlers[type] = h
        },
        skipWaiting: () => Promise.resolve(),
        clients: { claim: () => Promise.resolve() },
      }
      const fakeCaches = {
        keys: async () => [...names],
        delete: async (k: string) => names.delete(k),
        open: async () => ({ addAll: async () => undefined }),
      }
      new Function('self', 'caches', sw)(fakeSelf, fakeCaches)
      let work: Promise<unknown> = Promise.resolve()
      handlers['activate']({ waitUntil: (p: Promise<unknown>) => (work = p) })
      await work
      return [...names].sort()
    }
    const left = await run('/partner', [
      'bakery-extern-partner-v1',
      'bakery-extern-partner-v2',
      'bakery-extern-app-v1',
      'fremde-seite-cache',
      'bakery-extern-v1',
    ])
    expect(left).toEqual([
      'bakery-extern-app-v1',
      'bakery-extern-partner-v2',
      'bakery-extern-v1',
      'fremde-seite-cache',
    ])
  })

  it('liefert Offline-Seite und Symbol', () => {
    expect(pwa.offlineHtml({ name: 'X' })).toContain('Keine Verbindung')
    expect(pwa.iconSvg('P')).toContain('<svg')
  })
})
