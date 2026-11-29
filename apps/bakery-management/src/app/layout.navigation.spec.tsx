import {
  MANAGEMENT_NAVIGATION,
  NAV_GROUPS,
  isNavItemActive,
} from './admin/navigation'

describe('management navigation model', () => {
  const flat = MANAGEMENT_NAVIGATION.flatMap((item) => [
    item,
    ...(item.submenu ?? []),
  ])
  const internal = flat.filter((item) => item.href && !item.external)

  it('has unique hrefs', () => {
    const hrefs = flat.map((item) => item.href).filter(Boolean)
    expect(new Set(hrefs).size).toBe(hrefs.length)
  })

  it('verlinkt Verwaltungsseiten und die Backstube', () => {
    internal.forEach((item) => {
      expect(item.href).toMatch(/^\/(admin(\/|$)|backstube$)/)
    })
  })

  it('links the shop to the shop app, not the management app', () => {
    const shop = flat.find((item) => item.external)
    expect(shop).toBeDefined()
    expect(shop?.href).toBe('http://localhost:4200')
  })

  it('ordnet die Einträge den Gruppen in der Reihenfolge des Tagesablaufs zu', () => {
    const groups = NAV_GROUPS.map(({ id, heading }) => [
      heading,
      MANAGEMENT_NAVIGATION.filter((item) => item.group === id).map(
        (item) => item.label
      ),
    ])
    expect(groups).toEqual([
      [null, ['Dashboard']],
      ['Backen', ['Backzettel', 'Backstube', 'Rezepte']],
      [
        'Laden',
        [
          'Vorbestellungen',
          'Abholliste',
          'Sammelstelle Mörsbach',
          'Verkaufspartner',
          'Rest am Abend',
        ],
      ],
      [
        'Auswertung',
        ['Kassenberichte', 'Analysen', 'Abgleich', 'Rest-Auswertung'],
      ],
      [
        'Büro',
        [
          'Finanzen',
          'Belege',
          'Monatsanalyse',
          'Jahresabschluss',
          'Tagesziel',
          'Rechnungen',
          'Dienstplan',
        ],
      ],
      ['Sortiment', ['Produkte', 'Social Media']],
      [null, ['Benutzer', 'Einstellungen', 'Hilfe', 'Shop']],
    ])
  })

  it('hat einen eigenen Symbolschlüssel für jeden Eintrag', () => {
    const icons = flat.map((item) => item.icon)
    expect(icons.every(Boolean)).toBe(true)
    expect(new Set(icons).size).toBe(icons.length)
  })

  it('has German labels and descriptions everywhere', () => {
    flat.forEach((item) => {
      expect(item.label).toBeTruthy()
      expect(item.description).toBeTruthy()
    })
  })
})

describe('isNavItemActive', () => {
  it('matches the dashboard only exactly', () => {
    expect(isNavItemActive('/admin', '/admin')).toBe(true)
    expect(isNavItemActive('/admin/reports', '/admin')).toBe(false)
  })

  it('matches nested routes for other items', () => {
    expect(isNavItemActive('/admin/products', '/admin/products')).toBe(true)
    expect(isNavItemActive('/admin/products/new', '/admin/products')).toBe(true)
    expect(isNavItemActive('/admin/products/abc', '/admin/products')).toBe(true)
  })

  it('does not match sibling routes with a common prefix', () => {
    expect(isNavItemActive('/admin/products-archive', '/admin/products')).toBe(
      false
    )
    expect(isNavItemActive('/admin/reports', '/admin/products')).toBe(false)
  })

  it('handles missing hrefs', () => {
    expect(isNavItemActive('/admin', undefined)).toBe(false)
  })

  it('lets the more specific item win (P2 Abholliste under Vorbestellungen)', () => {
    const hrefs = ['/admin/preorders', '/admin/preorders/abholliste']
    const path = '/admin/preorders/abholliste'
    expect(isNavItemActive(path, '/admin/preorders', hrefs)).toBe(false)
    expect(isNavItemActive(path, '/admin/preorders/abholliste', hrefs)).toBe(
      true
    )
    expect(
      isNavItemActive('/admin/preorders/7', '/admin/preorders', hrefs)
    ).toBe(true)
  })
})
