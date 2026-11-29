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

let mockPathname = '/admin'
const mockReplace = jest.fn()
jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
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

describe('AdminLayout mit Rollen (F1)', () => {
  beforeEach(() => mockReplace.mockReset())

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
    expect(navLabels()).not.toContain('Benutzer')
    expect(screen.getByText('Kein Zugriff')).toBeInTheDocument()
    expect(
      screen.getByText(/an einer Station nicht verfügbar/)
    ).toBeInTheDocument()
    expect(screen.queryByText('Seiteninhalt')).not.toBeInTheDocument()
  })

  it('Fahrer: kein „Erfassen“ im Menü und kein „Dashboard“ im Pfad (Review r1)', () => {
    renderLayout('/admin/preorders/abholliste', fakeSession({ role: 'fahrer' }))
    const item = desktopNav().getByText('Vorbestellungen').closest('a')
    expect(item).toHaveTextContent('Liste und Tagesübersicht')
    expect(item).not.toHaveTextContent('Erfassen')
    expect(screen.getByLabelText('Pfad').textContent).not.toContain('Dashboard')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Vorbestellungen › Abholliste'
    )
  })

  it('Verkauf: Produkte heißen „Sortiment nachschlagen“, nicht Verwaltung', () => {
    renderLayout('/admin/products', fakeSession({ role: 'verkauf' }))
    const item = desktopNav().getByText('Produkte').closest('a')
    expect(item).toHaveTextContent('Sortiment nachschlagen')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Dashboard › Produkte'
    )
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
    '/admin/rest',
    '/admin/settings',
    '/admin/hilfe',
  ]

  it.each([
    {
      role: 'inhaber',
      sessionKind: 'personal',
      headings: ['Backen', 'Laden', 'Auswertung', 'Büro', 'Sortiment'],
      hrefs: [
        '/admin',
        '/admin/backzettel',
        '/backstube',
        '/admin/rezepte',
        '/admin/preorders',
        '/admin/preorders/abholliste',
        '/admin/delivery/preorders',
        '/admin/partners',
        '/admin/rest',
        '/admin/reports',
        '/admin/analytics',
        '/admin/abgleich',
        '/admin/rest/auswertung',
        '/admin/finance',
        '/admin/rechnungen',
        '/admin/dienstplan',
        '/admin/products',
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
      hrefs: [
        '/admin',
        '/admin/backzettel',
        '/backstube',
        '/admin/rezepte',
        '/admin/preorders',
        '/admin/preorders/abholliste',
        '/admin/delivery/preorders',
        '/admin/partners',
        '/admin/rest',
        '/admin/reports',
        '/admin/analytics',
        '/admin/abgleich',
        '/admin/rest/auswertung',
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
      hrefs: [
        '/admin',
        '/admin/backzettel',
        '/admin/preorders',
        '/admin/preorders/abholliste',
        '/admin/delivery/preorders',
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
      hrefs: backstubeHrefs,
    },
    {
      role: 'backstubenleiter',
      sessionKind: 'station',
      headings: ['Backen', 'Laden'],
      hrefs: backstubeHrefs,
    },
    {
      role: 'fahrer',
      sessionKind: 'station',
      headings: ['Laden'],
      hrefs: [
        '/admin/preorders',
        '/admin/preorders/abholliste',
        '/admin/delivery/preorders',
        '/admin/settings',
        '/admin/hilfe',
      ],
    },
  ] as const)(
    '$role ($sessionKind) sieht die bisherigen Ziele in der neuen Reihenfolge und nur gefüllte Gruppen',
    ({ role, sessionKind, hrefs, headings }) => {
      renderLayout('/admin/settings', fakeSession({ role, sessionKind }))
      const nav = desktopNav()
      expect(
        nav.getAllByRole('link').map((link) => link.getAttribute('href'))
      ).toEqual(hrefs)
      const labelledLists = nav
        .getAllByRole('list')
        .filter((list) => list.hasAttribute('aria-labelledby'))
      expect(labelledLists).toHaveLength(headings.length)
      headings.forEach((heading, index) => {
        expect(labelledLists[index]).toHaveAccessibleName(heading)
        expect(
          within(labelledLists[index]).getAllByRole('link').length
        ).toBeGreaterThan(0)
      })

      const hint = nav.queryByText(
        'Büro und Benutzer nur mit persönlicher Anmeldung'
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
        desktopNav().getByRole('link', { name: /^Finanzen/ })
      ).toHaveAttribute('aria-current', 'page')
      expect(screen.getByLabelText('Pfad')).toHaveTextContent(crumb)
      const tabs = within(
        screen.getByRole('navigation', { name: 'Finanzen-Reiter' })
      )
      expect(tabs.getAllByRole('tab').map((item) => item.textContent)).toEqual([
        'Übersicht',
        'Buchungen',
        'Belege',
        'Monat',
        'Jahr',
        'Tagesziel',
      ])
      expect(
        tabs.getByRole('tab', { name: tab, selected: true })
      ).toHaveAttribute('aria-current', 'page')
    }
  )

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

  it('Rest am Abend: Inhaber sieht Zählliste und Auswertung (Entscheidung 2026-11-08)', () => {
    renderLayout('/admin', fakeSession({ role: 'inhaber' }))
    expect(navLabels()).toEqual(
      expect.arrayContaining(['Rest am Abend', 'Rest-Auswertung'])
    )
    for (const path of ['/admin/rest', '/admin/rest/auswertung']) {
      cleanup()
      renderLayout(path, fakeSession({ role: 'inhaber' }))
      expect(screen.getByText('Seiteninhalt')).toBeInTheDocument()
      expect(
        screen.queryByText('Im Pilotbetrieb nicht verfügbar')
      ).not.toBeInTheDocument()
      expect(screen.queryByText('Kein Zugriff')).not.toBeInTheDocument()
    }
  })

  it.each(['verkauf', 'backstube'] as const)(
    '%s zählt den Rest am Abend, die Auswertung bleibt Inhaber',
    (role) => {
      renderLayout('/admin/rest', fakeSession({ role }))
      expect(navLabels()).toContain('Rest am Abend')
      expect(navLabels()).not.toContain('Rest-Auswertung')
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
