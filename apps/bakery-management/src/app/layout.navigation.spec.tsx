import {
  MANAGEMENT_NAVIGATION,
  NAV_GROUPS,
  getActiveNavHref,
} from './admin/navigation'

describe('management navigation model', () => {
  const internal = MANAGEMENT_NAVIGATION.filter((item) => !item.external)

  it('has unique hrefs', () => {
    const hrefs = MANAGEMENT_NAVIGATION.map((item) => item.href)
    expect(new Set(hrefs).size).toBe(hrefs.length)
  })

  it('verlinkt Verwaltungsseiten und die Backstube', () => {
    internal.forEach((item) => {
      expect(item.href).toMatch(/^\/(admin(\/|$)|backstube$)/)
    })
  })

  it('links the shop to the shop app, not the management app', () => {
    const shop = MANAGEMENT_NAVIGATION.find((item) => item.external)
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
      [null, ['Heute', 'Kundenkarte']],
      ['Backen', ['Backzettel', 'Backstube-Tablet', 'Rezepte', 'Beiträge']],
      [
        'Laden',
        ['Vorbestellungen', 'Abholliste', 'Backschrank', 'Rest am Abend'],
      ],
      ['Auswertung', ['Kasse', 'Rest & Abgleich', 'Kennzahlen']],
      ['Büro', ['Finanzen', 'Rechnungen', 'Dienstplan']],
      ['Sortiment', ['Produkte', 'Preise an der Kasse', 'Social Media']],
      [null, ['Benutzer & Stationen', 'Einstellungen', 'Hilfe', 'Onlineladen']],
    ])
  })

  it('hat einen eigenen Symbolschlüssel für jeden Eintrag', () => {
    const icons = MANAGEMENT_NAVIGATION.map((item) => item.icon)
    expect(icons.every(Boolean)).toBe(true)
    expect(new Set(icons).size).toBe(icons.length)
  })

  it('has German labels and descriptions everywhere', () => {
    MANAGEMENT_NAVIGATION.forEach((item) => {
      expect(item.label).toBeTruthy()
      expect(item.description).toBeTruthy()
    })
  })
})

describe('getActiveNavHref', () => {
  it.each([
    ['/admin', '/admin'],
    ['/admin/reports', '/admin/reports'],
    ['/admin/kennzahlen', '/admin/kennzahlen'],
    ['/admin/products', '/admin/products'],
    ['/admin/products/new', '/admin/products'],
    ['/admin/products/musterbrot', '/admin/products'],
    ['/admin/products-archive', undefined],
    ['/admin/preorders/abholliste', '/admin/preorders/abholliste'],
    ['/admin/preorders/7', '/admin/preorders'],
    ['/admin/rest/auswertung', '/admin/abgleich'],
  ])('ordnet %s dem Menüeintrag %s zu', (pathname, href) => {
    expect(getActiveNavHref(pathname, MANAGEMENT_NAVIGATION)).toBe(href)
  })
})
