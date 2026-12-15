import { render, screen, within } from '@testing-library/react'
import AdminLayout from './layout'
import { fakeSession, WithSession } from '../../lib/testing/fakeSession'
import type { PilotRole } from '../../lib/roles'

let mockPathname = '/admin'
jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: jest.fn() }),
}))

/** The nav is rendered twice (mobile + desktop drawer); use the desktop one. */
function getDesktopNav() {
  return within(
    document.querySelector('.MuiDrawer-docked .MuiDrawer-paper') as HTMLElement
  )
}

function renderLayout(pathname: string, role: PilotRole = 'inhaber') {
  mockPathname = pathname
  return render(
    <WithSession value={fakeSession({ role })}>
      <AdminLayout>
        <div data-testid="page-content">Seiteninhalt</div>
      </AdminLayout>
    </WithSession>
  )
}

describe('AdminLayout im Pilotbetrieb (NEXT_PUBLIC_PILOT_MODE=1)', () => {
  const original = process.env.NEXT_PUBLIC_PILOT_MODE
  beforeEach(() => {
    process.env.NEXT_PUBLIC_PILOT_MODE = '1'
  })
  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_PILOT_MODE
    else process.env.NEXT_PUBLIC_PILOT_MODE = original
  })

  it('zeigt nur die Pilot-Seiten in der Navigation', () => {
    renderLayout('/admin')
    const nav = getDesktopNav()
    ;[
      'Heute',
      'Produkte',
      'Vorbestellungen',
      'Backschrank',
      'Kasse',
      'Rest & Abgleich',
      'Finanzen',
      'Social Media',
      'Einstellungen',
      'Hilfe',
      'Dienstplan', // TASK-042, für den Inhaber freigegeben (2026-11-08)
      'Rest am Abend', // M4, im Pilot freigegeben (2026-11-08)
    ].forEach((label) => expect(nav.getByText(label)).toBeInTheDocument())
    ;[
      'Belege',
      'Monatsanalyse',
      'Jahresabschluss',
      'Tagesziel',
      'Sammelstelle Mörsbach',
      'Analysen',
      'Rest-Auswertung',
      'Anmeldung',
      'Bestellungen',
      'Bäckerei',
      'Backliste',
      'Lagerbestand',
      'Unverkaufte Produkte',
      'Lieferung',
      'Kassenberichte',
      'Personal',
      'Benachrichtigungen',
      'Team-Chat',
      'Onlineladen',
    ].forEach((label) => expect(nav.queryByText(label)).not.toBeInTheDocument())
  })

  it('kennzeichnet den Pilotbetrieb in der Kopfzeile', () => {
    renderLayout('/admin')
    expect(screen.getByText('Pilotbetrieb')).toBeInTheDocument()
    expect(screen.queryByText('Entwicklung')).not.toBeInTheDocument()
  })

  it.each(['/admin/sitzung-pruefen', '/admin/cash'])(
    'sperrt %s mit einem deutschen Hinweis',
    (route) => {
      renderLayout(route)
      expect(screen.queryByTestId('page-content')).not.toBeInTheDocument()
      expect(
        screen.getByRole('heading', { name: 'Im Pilotbetrieb nicht verfügbar' })
      ).toBeInTheDocument()
      expect(
        screen.getByRole('link', { name: 'Heute öffnen' })
      ).toHaveAttribute('href', '/admin')
    }
  )

  it('verlinkt für Fahrer die eigene Startseite', () => {
    renderLayout('/admin/sitzung-pruefen', 'fahrer')
    expect(
      screen.getByRole('link', { name: 'Zur Startseite' })
    ).toHaveAttribute('href', '/admin/preorders/abholliste')
  })

  it.each([
    '/admin',
    '/admin/products/new',
    '/admin/delivery/preorders/backliste',
    '/admin/finance/tagesziel',
    '/admin/partners/1',
    '/admin/dienstplan',
    '/admin/dienstplan/mitarbeiter/3',
    '/admin/rest',
    '/admin/rest/auswertung',
    '/admin/abgleich',
  ])('zeigt die erlaubte Seite %s', (route) => {
    renderLayout(route)
    expect(screen.getByTestId('page-content')).toBeInTheDocument()
    expect(
      screen.queryByText('Im Pilotbetrieb nicht verfügbar')
    ).not.toBeInTheDocument()
  })
})

describe('AdminLayout ohne Pilotbetrieb', () => {
  const original = process.env.NEXT_PUBLIC_PILOT_MODE
  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_PILOT_MODE
  })
  afterEach(() => {
    if (original !== undefined) process.env.NEXT_PUBLIC_PILOT_MODE = original
  })

  it('sperrt nichts und zeigt alle Einträge', () => {
    renderLayout('/admin/rest')
    expect(screen.getByTestId('page-content')).toBeInTheDocument()
    expect(getDesktopNav().getByText('Rest am Abend')).toBeInTheDocument()
    expect(screen.queryByText('Pilotbetrieb')).not.toBeInTheDocument()
  })
})
