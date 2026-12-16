import React from 'react'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import AdminLayout from './layout'
import { FinancePageLayout } from './finance/FinancePageLayout'
import { fakeSession, WithSession } from '../../lib/testing/fakeSession'
import type { SessionContextValue } from '../../lib/session'
import {
  isPathAllowedForRole,
  type AccessSessionKind,
  type PilotRole,
} from '../../lib/roles'

const bottomNavCases: {
  role: PilotRole
  sessionKind: AccessSessionKind
  paths: string[]
}[] = [
  {
    role: 'inhaber',
    sessionKind: 'personal',
    paths: ['/admin', '/admin/preorders', '/admin/reports', '/admin/finance'],
  },
  {
    role: 'inhaber',
    sessionKind: 'station',
    paths: ['/admin', '/admin/preorders', '/admin/reports'],
  },
  {
    role: 'verkauf',
    sessionKind: 'station',
    paths: ['/admin', '/admin/preorders', '/admin/rest'],
  },
  {
    role: 'backstube',
    sessionKind: 'station',
    paths: ['/admin/backzettel', '/backstube'],
  },
  {
    role: 'backstubenleiter',
    sessionKind: 'station',
    paths: ['/admin/backzettel', '/backstube'],
  },
  {
    role: 'fahrer',
    sessionKind: 'personal',
    paths: ['/admin/preorders/abholliste', '/admin/preorders'],
  },
]
let mockPathname = '/admin'
const mockReplace = jest.fn()
jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: mockReplace, push: jest.fn() }),
}))

function renderLayout(path: string, session: SessionContextValue) {
  mockPathname = path
  return render(
    <WithSession value={session}>
      <AdminLayout>
        <div>Seiteninhalt</div>
      </AdminLayout>
    </WithSession>
  )
}

/** Die Navigation steht doppelt (Handy- und Desktop-Leiste). */
function desktopNav() {
  return within(
    document.querySelector('.MuiDrawer-docked .MuiDrawer-paper') as HTMLElement
  )
}

function navLabels(): string[] {
  return desktopNav()
    .getAllByRole('link', { hidden: true })
    .map(
      (link) =>
        link.querySelector('.MuiListItemText-primary')?.textContent ?? ''
    )
}

describe.each(['0', '1'])('Untere Leiste (Pilotmodus %s)', (pilot) => {
  const original = process.env.NEXT_PUBLIC_PILOT_MODE
  beforeEach(() => {
    process.env.NEXT_PUBLIC_PILOT_MODE = pilot
  })
  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_PILOT_MODE
    else process.env.NEXT_PUBLIC_PILOT_MODE = original
  })

  it.each(bottomNavCases)(
    '$role ($sessionKind) sieht genau die erlaubten Schnellziele vor „Menü“',
    ({ role, sessionKind, paths }) => {
      renderLayout(paths[0], fakeSession({ role, sessionKind }))
      const bar = screen.getByRole('navigation', { name: 'Schnellnavigation' })
      const bottom = within(bar)
      const links = bottom.getAllByRole('link')
      expect(links.map((link) => link.getAttribute('href'))).toEqual(paths)
      const menu = bottom.getByRole('button', { name: 'Menü' })
      expect(Array.from(bar.children)).toEqual([...links, menu])
      const icons = Array.from(bar.querySelectorAll('svg'), (icon) =>
        icon.getAttribute('data-testid')
      )
      expect(icons).toHaveLength(links.length + 1)
      expect(icons.every(Boolean)).toBe(true)
      expect(new Set(icons).size).toBe(icons.length)
      const sidebarLinks = desktopNav().getAllByRole('link', { hidden: true })
      paths.forEach((path, index) => {
        expect(isPathAllowedForRole(path, role, sessionKind)).toBe(true)
        const sidebarLink = sidebarLinks.find(
          (link) => link.getAttribute('href') === path
        )
        expect(sidebarLink).toBeDefined()
        expect(links[index]).toHaveTextContent(
          sidebarLink?.querySelector('.MuiListItemText-primary')
            ?.textContent as string
        )
      })
    }
  )
})

describe('AdminLayout mit Rollen (F1)', () => {
  beforeEach(() => mockReplace.mockReset())

  it.each([
    ['/admin', '/admin'],
    ['/admin/finance/belege', '/admin/finance'],
    ['/admin/analytics/revenue', '/admin/reports'],
    ['/admin/delivery/preorders/backliste', '/admin/preorders'],
    ['/admin/preorders/abholliste', undefined],
    ['/admin/rest/auswertung', undefined],
  ])(
    'markiert in der unteren Leiste auf %s das passende Ziel',
    (path, href) => {
      renderLayout(path, fakeSession({ role: 'inhaber' }))
      const bottom = within(
        screen.getByRole('navigation', { name: 'Schnellnavigation' })
      )
      const active = bottom.queryAllByRole('link', { current: 'page' })
      expect(active.map((link) => link.getAttribute('href'))).toEqual(
        href ? [href] : []
      )
    }
  )

  it('zeigt dem Inhaber an der Station den Hinweis in der mobilen Liste', () => {
    renderLayout(
      '/admin',
      fakeSession({ role: 'inhaber', sessionKind: 'station' })
    )
    const menu = screen.getByRole('button', { name: 'Menü' })
    fireEvent.click(menu)
    const drawer = within(
      document.getElementById(
        menu.getAttribute('aria-controls') as string
      ) as HTMLElement
    )
    expect(drawer.queryByRole('list', { name: 'Büro' })).not.toBeInTheDocument()
    expect(
      drawer.getByText(
        'Büro sowie Benutzer & Stationen sind nur mit persönlicher Anmeldung verfügbar.'
      )
    ).toBeVisible()
  })

  it('Inhaber sieht „Dienstplan“, Verkauf nicht (TASK-042)', () => {
    renderLayout('/admin', fakeSession({ role: 'inhaber' }))
    expect(navLabels()).toContain('Dienstplan')
    cleanup()
    renderLayout('/admin', fakeSession({ role: 'verkauf' }))
    expect(navLabels()).not.toContain('Dienstplan')
    cleanup()
    renderLayout(
      '/admin/dienstplan/mitarbeiter',
      fakeSession({ role: 'verkauf' })
    )
    expect(screen.getByText('Kein Zugriff')).toBeInTheDocument()
    expect(screen.queryByText('Seiteninhalt')).not.toBeInTheDocument()
  })

  it('verbotene Seite: „Kein Zugriff“ statt Inhalt, Link zur Startseite', () => {
    renderLayout('/admin/finance', fakeSession({ role: 'fahrer' }))
    expect(screen.queryByText('Seiteninhalt')).not.toBeInTheDocument()
    expect(screen.getByText('Kein Zugriff')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Zur Startseite' })
    ).toHaveAttribute('href', '/admin/preorders/abholliste')
  })

  it('zeigt Name, Rolle und Abmelden; Abmelden führt zum Ziel der Sitzung', async () => {
    const logout = jest.fn(async () => '/station')
    renderLayout(
      '/admin',
      fakeSession({ role: 'verkauf', sessionKind: 'station', logout })
    )
    expect(screen.getByTestId('session-user')).toHaveTextContent('Test verkauf')
    expect(screen.getByText('Verkauf · Station')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Abmelden' }))
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/station'))
    expect(logout).toHaveBeenCalled()
  })

  it('die Anmeldeseite steht ohne Navigation da', () => {
    renderLayout('/admin/login', fakeSession())
    expect(screen.getByText('Seiteninhalt')).toBeInTheDocument()
    expect(document.querySelector('.MuiDrawer-paper')).toBeNull()
    expect(
      screen.queryByRole('navigation', { name: 'Schnellnavigation' })
    ).not.toBeInTheDocument()
  })

  it('Inhaber an der Station: kein Dienstplan (Personendaten), mit Begründung', () => {
    renderLayout(
      '/admin/dienstplan/mitarbeiter/3',
      fakeSession({ role: 'inhaber', sessionKind: 'station' })
    )
    expect(navLabels()).not.toContain('Dienstplan')
    expect(screen.getByText('Kein Zugriff')).toBeInTheDocument()
    expect(
      screen.getByText(/an einer Station nicht verfügbar/)
    ).toBeInTheDocument()
    expect(screen.queryByText('Seiteninhalt')).not.toBeInTheDocument()
  })

  it('Inhaber an der Station: keine Benutzerverwaltung, mit Begründung', () => {
    renderLayout(
      '/admin/users',
      fakeSession({ role: 'inhaber', sessionKind: 'station' })
    )
    expect(navLabels()).not.toContain('Benutzer & Stationen')
    expect(screen.getByText('Kein Zugriff')).toBeInTheDocument()
    expect(
      screen.getByText(/an einer Station nicht verfügbar/)
    ).toBeInTheDocument()
    expect(screen.queryByText('Seiteninhalt')).not.toBeInTheDocument()
  })

  it('Fahrer: kein „Erfassen“ im Menü und kein „Heute“ im Pfad (Review r1)', () => {
    renderLayout('/admin/preorders/abholliste', fakeSession({ role: 'fahrer' }))
    const item = desktopNav().getByText('Vorbestellungen').closest('a')
    expect(item).toHaveTextContent('Liste und Tagesübersicht')
    expect(item).not.toHaveTextContent('Erfassen')
    expect(screen.getByLabelText('Pfad').textContent).not.toContain('Heute')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Vorbestellungen › Abholliste'
    )
  })

  it('Verkauf: Produkte heißen „Sortiment nachschlagen“, nicht Verwaltung', () => {
    renderLayout('/admin/products', fakeSession({ role: 'verkauf' }))
    const item = desktopNav().getByText('Produkte').closest('a')
    expect(item).toHaveTextContent('Sortiment nachschlagen')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent('Heute › Produkte')
  })
})

describe('AdminLayout mit Rollen im Pilotbetrieb', () => {
  const original = process.env.NEXT_PUBLIC_PILOT_MODE
  beforeEach(() => {
    mockReplace.mockReset()
    process.env.NEXT_PUBLIC_PILOT_MODE = '1'
  })
  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_PILOT_MODE
    else process.env.NEXT_PUBLIC_PILOT_MODE = original
  })

  const backstubeHrefs = [
    '/admin',
    '/admin/backzettel',
    '/backstube',
    '/admin/rezepte',
    '/admin/beitraege',
    '/admin/rest',
    '/admin/settings',
    '/admin/hilfe',
  ]

  it.each([
    {
      role: 'inhaber',
      sessionKind: 'personal',
      headings: ['Backen', 'Laden', 'Auswertung', 'Büro', 'Sortiment'],
      maxEntries: 22,
      hrefs: [
        '/admin',
        '/admin/kundenkarte',
        '/admin/backzettel',
        '/backstube',
        '/admin/rezepte',
        '/admin/beitraege',
        '/admin/preorders',
        '/admin/preorders/abholliste',
        '/admin/partners',
        '/admin/rest',
        '/admin/reports',
        '/admin/abgleich',
        '/admin/kennzahlen',
        '/admin/finance',
        '/admin/rechnungen',
        '/admin/dienstplan',
        '/admin/products',
        '/admin/kassenpflege',
        '/admin/social-media',
        '/admin/users',
        '/admin/settings',
        '/admin/hilfe',
      ],
    },
    {
      role: 'inhaber',
      sessionKind: 'station',
      headings: ['Backen', 'Laden', 'Auswertung', 'Sortiment'],
      maxEntries: 17,
      hrefs: [
        '/admin',
        '/admin/kundenkarte',
        '/admin/backzettel',
        '/backstube',
        '/admin/rezepte',
        '/admin/beitraege',
        '/admin/preorders',
        '/admin/preorders/abholliste',
        '/admin/partners',
        '/admin/rest',
        '/admin/reports',
        '/admin/abgleich',
        '/admin/kennzahlen',
        '/admin/products',
        '/admin/social-media',
        '/admin/settings',
        '/admin/hilfe',
      ],
    },
    {
      role: 'verkauf',
      sessionKind: 'station',
      headings: ['Backen', 'Laden', 'Sortiment'],
      maxEntries: 11,
      hrefs: [
        '/admin',
        '/admin/kundenkarte',
        '/admin/backzettel',
        '/admin/beitraege',
        '/admin/preorders',
        '/admin/preorders/abholliste',
        '/admin/partners',
        '/admin/rest',
        '/admin/products',
        '/admin/settings',
        '/admin/hilfe',
      ],
    },
    {
      role: 'backstube',
      sessionKind: 'station',
      headings: ['Backen', 'Laden'],
      maxEntries: 8,
      hrefs: backstubeHrefs,
    },
    {
      role: 'backstubenleiter',
      sessionKind: 'station',
      headings: ['Backen', 'Laden'],
      maxEntries: 8,
      hrefs: backstubeHrefs,
    },
    {
      role: 'fahrer',
      sessionKind: 'personal',
      headings: ['Laden'],
      maxEntries: 4,
      hrefs: [
        '/admin/preorders',
        '/admin/preorders/abholliste',
        '/admin/settings',
        '/admin/hilfe',
      ],
    },
  ] as const)(
    '$role ($sessionKind) sieht die vorgesehenen Ziele und nur gefüllte Gruppen',
    ({ role, sessionKind, hrefs, headings, maxEntries }) => {
      renderLayout('/admin/settings', fakeSession({ role, sessionKind }))
      const nav = desktopNav()
      const links = nav.getAllByRole('link')
      expect(links.length).toBeLessThanOrEqual(maxEntries)
      expect(links.map((link) => link.getAttribute('href'))).toEqual(hrefs)
      for (const href of hrefs) {
        expect(isPathAllowedForRole(href, role, sessionKind)).toBe(true)
      }
      const labelledLists = nav
        .getAllByRole('list')
        .filter((list) => list.hasAttribute('aria-labelledby'))
      expect(labelledLists).toHaveLength(headings.length)
      headings.forEach((heading, index) => {
        expect(labelledLists[index]).toHaveAccessibleName(heading)
        expect(
          within(labelledLists[index]).getAllByRole('link').length
        ).toBeLessThanOrEqual(4)
      })

      const hint = nav.queryByText(
        'Büro sowie Benutzer & Stationen sind nur mit persönlicher Anmeldung verfügbar.'
      )
      if (role === 'inhaber' && sessionKind === 'station') {
        expect(hint?.tagName).toBe('P')
        expect(hint?.closest('a, button, [tabindex]')).toBeNull()
        expect(hint?.previousElementSibling).toHaveAccessibleName('Auswertung')
        expect(hint?.nextElementSibling).toHaveTextContent('Sortiment')
      } else {
        expect(hint).not.toBeInTheDocument()
      }
    }
  )

  it.each([
    ['/admin/finance', 'Übersicht', 'Finanzen'],
    ['/admin/finance/buchungen', 'Buchungen', 'Finanzen › Buchungen'],
    ['/admin/finance/konten', 'Konten', 'Finanzen › Konten'],
    [
      '/admin/finance/buchungen/aaaa000000000007',
      'Buchungen',
      'Buchungen › Buchung',
    ],
    ['/admin/finance/belege', 'Belege', 'Finanzen › Belege'],
    ['/admin/finance/belege/7', 'Belege', 'Belege › Beleg'],
    ['/admin/finance/monat', 'Monat', 'Finanzen › Monat'],
    ['/admin/finance/monat/2026-01', 'Monat', 'Monat › Januar 2026'],
    ['/admin/finance/jahr', 'Jahr', 'Finanzen › Jahr'],
    ['/admin/finance/kennzahlen', 'Kennzahlen', 'Finanzen › Kennzahlen'],
    ['/admin/finance/tagesziel', 'Tagesziel', 'Finanzen › Tagesziel'],
  ])(
    'markiert Finanzen und den passenden Reiter auf %s',
    (path, tab, crumb) => {
      mockPathname = path
      render(
        <WithSession value={fakeSession({ role: 'inhaber' })}>
          <AdminLayout>
            <FinancePageLayout title="Seiteninhalt" />
          </AdminLayout>
        </WithSession>
      )

      expect(
        desktopNav().getByRole('link', { current: 'page' })
      ).toHaveAttribute('href', '/admin/finance')
      expect(screen.getByLabelText('Pfad')).toHaveTextContent(crumb)
      const tabs = within(
        screen.getByRole('navigation', { name: 'Finanzen-Reiter' })
      )
      expect(tabs.getAllByRole('link').map((item) => item.textContent)).toEqual(
        [
          'Übersicht',
          'Buchungen',
          'Konten',
          'Belege',
          'Monat',
          'Jahr',
          'Kennzahlen',
          'Tagesziel',
        ]
      )
      expect(tabs.getByRole('link', { name: tab })).toHaveAttribute(
        'aria-current',
        'page'
      )
    }
  )

  it.each([
    '/admin/backzettel',
    '/admin/backzettel/2026-11-28',
    '/admin/backzettel/2026-11-28/backen',
    '/admin/backzettel/grundmengen',
  ])('markiert auf %s den Menüeintrag „Backzettel“', (path) => {
    renderLayout(path, fakeSession({ role: 'backstube' }))
    expect(desktopNav().getByRole('link', { current: 'page' })).toHaveAttribute(
      'href',
      '/admin/backzettel'
    )
  })

  it('sperrt den Direktaufruf der Grundmengen für den Verkauf', () => {
    renderLayout(
      '/admin/backzettel/grundmengen',
      fakeSession({ role: 'verkauf' })
    )
    expect(screen.getByText('Kein Zugriff')).toBeInTheDocument()
    expect(screen.queryByText('Seiteninhalt')).not.toBeInTheDocument()
  })

  it('Inhaber sieht „Dienstplan“ im Menü und erreicht die Seiten', () => {
    renderLayout('/admin', fakeSession({ role: 'inhaber' }))
    expect(screen.getByText('Pilotbetrieb')).toBeInTheDocument()
    expect(navLabels()).toContain('Dienstplan')
    for (const path of [
      '/admin/dienstplan',
      '/admin/dienstplan/mitarbeiter',
      '/admin/dienstplan/mitarbeiter/3',
    ]) {
      cleanup()
      renderLayout(path, fakeSession({ role: 'inhaber' }))
      expect(screen.getByText('Seiteninhalt')).toBeInTheDocument()
      expect(
        screen.queryByText('Im Pilotbetrieb nicht verfügbar')
      ).not.toBeInTheDocument()
      expect(screen.queryByText('Kein Zugriff')).not.toBeInTheDocument()
    }
  })

  it.each(['verkauf', 'backstube', 'fahrer'] as const)(
    '%s sieht „Dienstplan“ nicht und kommt nicht hinein',
    (role) => {
      renderLayout('/admin/settings', fakeSession({ role }))
      expect(navLabels()).not.toContain('Dienstplan')
      cleanup()
      renderLayout('/admin/dienstplan', fakeSession({ role }))
      expect(screen.getByText('Kein Zugriff')).toBeInTheDocument()
      expect(screen.queryByText('Seiteninhalt')).not.toBeInTheDocument()
    }
  )

  it.each(['verkauf', 'backstube', 'backstubenleiter'] as const)(
    '%s kann Rest am Abend öffnen, die Auswertung bleibt Inhabern vorbehalten',
    (role) => {
      renderLayout('/admin/rest', fakeSession({ role }))
      expect(navLabels()).toContain('Rest am Abend')
      expect(navLabels()).not.toContain('Rest & Abgleich')
      expect(screen.getByText('Seiteninhalt')).toBeInTheDocument()
      cleanup()
      renderLayout('/admin/rest/auswertung', fakeSession({ role }))
      expect(screen.getByText('Kein Zugriff')).toBeInTheDocument()
      expect(screen.queryByText('Seiteninhalt')).not.toBeInTheDocument()
    }
  )

  it('Inhaber an der Station: auch im Pilotbetrieb kein Dienstplan', () => {
    renderLayout(
      '/admin/dienstplan',
      fakeSession({ role: 'inhaber', sessionKind: 'station' })
    )
    expect(navLabels()).not.toContain('Dienstplan')
    expect(screen.getByText('Kein Zugriff')).toBeInTheDocument()
    expect(screen.queryByText('Seiteninhalt')).not.toBeInTheDocument()
  })
})
