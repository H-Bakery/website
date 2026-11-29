import fs from 'fs'
import path from 'path'
import {
  PILOT_ALLOWED_ROUTES,
  PILOT_HIDDEN_ROUTES,
  isPilotHiddenPath,
  isPilotMode,
  isPilotPathAllowed,
  matchesRoute,
} from './pilotMode'
import {
  MANAGEMENT_NAVIGATION,
  filterNavigationForPilot,
  getNavigation,
  navHrefs,
} from '../app/admin/navigation'
import {
  ABGLEICH_TABS,
  FINANCE_TABS,
  KASSE_TABS,
  PREORDER_TABS,
} from '../app/admin/navigationTabs'

// roadmap §3 „Management app, route by route“
const KEEP = [
  '/admin',
  '/admin/products',
  '/admin/products/new',
  '/admin/products/roggenbrot-beispiel',
  '/admin/delivery/preorders',
  '/admin/delivery/preorders/new',
  '/admin/delivery/preorders/backliste',
  '/admin/partners',
  '/admin/partners/1/visit/new',
  '/admin/reports',
  '/admin/reports/2026-01-02',
  '/admin/analytics',
  '/admin/analytics/revenue',
  '/admin/finance',
  '/admin/finance/tagesziel',
  '/admin/finance/jahr',
  '/admin/finance/monat',
  '/admin/finance/monat/2026-01',
  '/admin/social-media',
  '/admin/settings',
  '/admin/hilfe',
  '/admin/login',
]
const HIDE = [
  '/admin/cash',
  '/admin/staff',
  '/admin/bakery/intern-orders',
  '/admin/unsold-products',
  '/admin/inventory',
  '/admin/production',
  '/admin/orders',
  '/admin/delivery',
  '/admin/notifications',
  '/admin/notifications/archive',
  '/admin/notifications/archival',
  '/admin/chat',
  '/admin/bakery/recipes',
  '/admin/bakery/processes',
  '/admin/automat',
]
const REPLACE = [
  '/admin/baking-list',
  '/admin/bakery/daily-prep',
  '/admin/bakery/saturday-production',
]
const WORKFLOW_ROUTES = [
  '/admin/preorders',
  '/admin/preorders/abholliste',
  '/admin/backzettel',
  '/backstube',
]

describe('isPilotMode', () => {
  const original = process.env.NEXT_PUBLIC_PILOT_MODE
  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_PILOT_MODE
    else process.env.NEXT_PUBLIC_PILOT_MODE = original
  })

  it('ist ohne Variable aus (Entwicklung)', () => {
    delete process.env.NEXT_PUBLIC_PILOT_MODE
    expect(isPilotMode()).toBe(false)
  })

  it('liest die Variable bei jedem Aufruf', () => {
    process.env.NEXT_PUBLIC_PILOT_MODE = '1'
    expect(isPilotMode()).toBe(true)
    process.env.NEXT_PUBLIC_PILOT_MODE = '0'
    expect(isPilotMode()).toBe(false)
  })

  it.each(['1', 'true', 'TRUE', ' on ', 'ja'])('versteht %p als an', (v) => {
    expect(isPilotMode(v)).toBe(true)
  })

  it.each(['', '0', 'false', 'off', 'nein', 'pilot'])(
    'versteht %p als aus',
    (v) => {
      expect(isPilotMode(v)).toBe(false)
    }
  )
})

describe('isPilotPathAllowed', () => {
  it('erlaubt ohne Pilotbetrieb alles', () => {
    ;[...KEEP, ...HIDE, ...REPLACE].forEach((route) => {
      expect(isPilotPathAllowed(route, false)).toBe(true)
    })
  })

  it.each(KEEP)('lässt die echte Seite %s offen', (route) => {
    expect(isPilotPathAllowed(route, true)).toBe(true)
  })

  it.each(HIDE)('sperrt die Demo-Seite %s', (route) => {
    expect(isPilotPathAllowed(route, true)).toBe(false)
  })

  it.each(REPLACE)('sperrt die alte Backliste %s', (route) => {
    expect(isPilotPathAllowed(route, true)).toBe(false)
  })

  it.each(WORKFLOW_ROUTES)('hält die Route %s frei', (route) => {
    expect(isPilotPathAllowed(route, true)).toBe(true)
  })

  it('gibt Rest am Abend im Pilot frei (M4, Entscheidung 2026-11-08)', () => {
    for (const route of ['/admin/rest', '/admin/rest/auswertung']) {
      expect(isPilotPathAllowed(route, true)).toBe(true)
      expect(isPilotHiddenPath(route)).toBe(false)
      expect(isPilotPathAllowed(route, false)).toBe(true)
    }
    expect(PILOT_ALLOWED_ROUTES).toContain('/admin/rest')
    expect(PILOT_HIDDEN_ROUTES).not.toContain('/admin/rest')
    expect(isPilotPathAllowed('/admin/restx', true)).toBe(false)
    expect(navHrefs(getNavigation(true))).toContain('/admin/rest')
  })

  it('gibt den Abgleich Produktion ↔ Kasse im Pilot frei (nur Inhaber)', () => {
    expect(PILOT_ALLOWED_ROUTES).toContain('/admin/abgleich')
    expect(isPilotPathAllowed('/admin/abgleich', true)).toBe(true)
    expect(isPilotHiddenPath('/admin/abgleich')).toBe(false)
    expect(navHrefs(getNavigation(true))).toContain('/admin/abgleich')
  })

  it('gibt die Rechnungen im Pilot frei (Inhaber, ZUGFeRD)', () => {
    for (const path of ['/admin/rechnungen', '/admin/rechnungen/12']) {
      expect(isPilotPathAllowed(path, true)).toBe(true)
    }
    expect(PILOT_ALLOWED_ROUTES).toContain('/admin/rechnungen')
    expect(isPilotPathAllowed('/admin/rechnungenx', true)).toBe(false)
    expect(navHrefs(getNavigation(true))).toContain('/admin/rechnungen')
    expect(navHrefs(getNavigation(false))).toContain('/admin/rechnungen')
  })

  it('gibt den Dienstplan im Pilot frei (TASK-042, Entscheidung 2026-11-08)', () => {
    for (const route of [
      '/admin/dienstplan',
      '/admin/dienstplan/mitarbeiter',
      '/admin/dienstplan/mitarbeiter/3',
    ]) {
      expect(isPilotPathAllowed(route, true)).toBe(true)
      expect(isPilotHiddenPath(route)).toBe(false)
      expect(isPilotPathAllowed(route, false)).toBe(true)
    }
    expect(PILOT_ALLOWED_ROUTES).toContain('/admin/dienstplan')
    expect(PILOT_HIDDEN_ROUTES).not.toContain('/admin/dienstplan')
    expect(isPilotPathAllowed('/admin/dienstplanx', true)).toBe(false)
    expect(navHrefs(getNavigation(true))).toContain('/admin/dienstplan')
    expect(navHrefs(getNavigation(false))).toContain('/admin/dienstplan')
  })

  it('lässt das Dashboard nur exakt zu, nicht jede /admin-Unterseite', () => {
    expect(matchesRoute('/admin')).toBe(true)
    expect(matchesRoute('/admin/')).toBe(true)
    expect(matchesRoute('/admin/cash')).toBe(false)
  })

  it('verwechselt keine Präfixe ohne Schrägstrich', () => {
    expect(isPilotPathAllowed('/admin/productsx', true)).toBe(false)
    expect(isPilotPathAllowed('/admin/delivery/preordersx', true)).toBe(false)
    expect(isPilotPathAllowed('/admin/financial', true)).toBe(false)
  })

  it('ignoriert Query, Hash und abschließenden Schrägstrich', () => {
    expect(isPilotPathAllowed('/admin/products/?q=1', true)).toBe(true)
    expect(isPilotPathAllowed('/admin/cash/#x', true)).toBe(false)
  })

  it('prüft nur den /admin-Bereich (Weiterleitungen bleiben offen)', () => {
    expect(isPilotPathAllowed('/', true)).toBe(true)
    expect(isPilotPathAllowed('/reports', true)).toBe(true)
    expect(isPilotPathAllowed('/analytics', true)).toBe(true)
    expect(isPilotPathAllowed('/administration', true)).toBe(true)
  })

  it('führt jede erlaubte Route genau einmal', () => {
    expect(new Set(PILOT_ALLOWED_ROUTES).size).toBe(PILOT_ALLOWED_ROUTES.length)
  })
})

describe('Pilot-Navigation', () => {
  const pilotHrefs = navHrefs(getNavigation(true))

  it('zeigt im Pilotbetrieb nur erlaubte Routen', () => {
    pilotHrefs.forEach((href) => {
      expect(isPilotPathAllowed(href, true)).toBe(true)
    })
  })

  it('behält alle „Keep“-Einträge der Navigation', () => {
    expect(pilotHrefs).toEqual(
      expect.arrayContaining([
        '/admin',
        '/admin/products',
        '/admin/preorders',
        '/admin/preorders/abholliste',
        '/admin/partners',
        '/admin/reports',
        '/admin/finance',
        '/admin/social-media',
        '/admin/settings',
        '/admin/hilfe',
      ])
    )
  })

  it('entfernt Demo-Seiten, alte Backlisten und den Shop-Link', () => {
    ;[...HIDE, ...REPLACE].forEach((route) => {
      expect(pilotHrefs).not.toContain(route)
    })
    expect(getNavigation(true).some((item) => item.external)).toBe(false)
  })

  it('lässt kein leeres Untermenü stehen', () => {
    const labels = getNavigation(true).map((item) => item.label)
    expect(labels).not.toContain('Bäckerei')
    getNavigation(true).forEach((item) => {
      if (item.submenu) expect(item.submenu.length).toBeGreaterThan(0)
    })
  })

  it('filtert Untermenüs, statt sie ganz zu verwerfen', () => {
    const filtered = filterNavigationForPilot([
      {
        group: 'auswertung',
        label: 'Gruppe',
        description: 'Test',
        submenu: [
          {
            group: 'auswertung',
            label: 'Erlaubt',
            href: '/admin/reports',
            description: 'x',
          },
          {
            group: 'auswertung',
            label: 'Gesperrt',
            href: '/admin/cash',
            description: 'x',
          },
        ],
      },
    ])
    expect(filtered).toHaveLength(1)
    expect(filtered[0].submenu?.map((s) => s.href)).toEqual(['/admin/reports'])
  })

  it('zeigt ohne Pilotbetrieb die vollständige Navigation', () => {
    expect(getNavigation(false)).toEqual(MANAGEMENT_NAVIGATION)
  })
})

describe('Seiten für die Navigation', () => {
  const appDir = path.resolve(__dirname, '../app')
  const internalHrefs = navHrefs(
    MANAGEMENT_NAVIGATION.filter((item) => !item.external)
  )

  it.each(internalHrefs)('%s hat eine eigene page.tsx', (href) => {
    expect(fs.existsSync(path.join(appDir, href, 'page.tsx'))).toBe(true)
  })

  it.each([...FINANCE_TABS, ...KASSE_TABS, ...ABGLEICH_TABS, ...PREORDER_TABS])(
    'Reiter $label ($href) hat eine im Pilotbetrieb erlaubte Seite',
    ({ href }) => {
      expect(isPilotPathAllowed(href, true)).toBe(true)
      expect(fs.existsSync(path.join(appDir, href, 'page.tsx'))).toBe(true)
    }
  )
})

describe('vorhandene Seiten im Pilotbetrieb (B12)', () => {
  const adminDir = path.resolve(__dirname, '../app/admin')

  /** `/admin/...` jeder `page.tsx`, dynamische Segmente als `x`. */
  function adminPages(dir = adminDir, prefix = '/admin'): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      if (entry.isFile() && entry.name === 'page.tsx') return [prefix]
      if (!entry.isDirectory()) return []
      const segment = entry.name.startsWith('[') ? 'x' : entry.name
      return adminPages(path.join(dir, entry.name), `${prefix}/${segment}`)
    })
  }

  it.each(adminPages().map((p) => [p] as const))(
    '%s ist freigegeben oder ausdrücklich gesperrt',
    (page) => {
      // Sonst gäbe der Proxy einer vorhandenen Seite im Pilotbetrieb die
      // 404 statt „Im Pilotbetrieb nicht verfügbar“.
      if (page === '/admin/nicht-verfuegbar') return
      expect(matchesRoute(page) || isPilotHiddenPath(page)).toBe(true)
    }
  )

  it('sperrt nur, was nicht ohnehin freigegeben ist', () => {
    PILOT_HIDDEN_ROUTES.forEach((route) => {
      expect(isPilotPathAllowed(route, true)).toBe(false)
    })
  })
})
