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
    expect(sw).toContain('bakery-extern-v1')
    expect(() => new Function(sw)).not.toThrow()
  })

  it('liefert Offline-Seite und Symbol', () => {
    expect(pwa.offlineHtml({ name: 'X' })).toContain('Keine Verbindung')
    expect(pwa.iconSvg('P')).toContain('<svg')
  })
})
