import {
  render,
  screen,
  fireEvent,
  within,
  cleanup,
} from '@testing-library/react'
import AdminLayout from './layout'
import { fakeSession, WithSession } from '../../lib/testing/fakeSession'

let mockPathname = '/admin/reports'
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

function renderLayout(pathname = '/admin/reports', signedIn = false) {
  mockPathname = pathname
  const layout = (
    <AdminLayout>
      <div data-testid="test-child">Admin Content</div>
    </AdminLayout>
  )
  return render(
    signedIn ? (
      <WithSession value={fakeSession({ role: 'inhaber' })}>
        {layout}
      </WithSession>
    ) : (
      layout
    )
  )
}

describe('AdminLayout', () => {
  it('lässt position: sticky unter <main> kleben (kein overflow hidden/auto)', () => {
    // Review r1: `overflow-x: hidden` machte <main> zum Scroll-Container, der
    // nie scrollt - Speichern-Leisten und Tabellenköpfe klebten nie.
    renderLayout()
    const main = document.querySelector('main') as HTMLElement
    const style = getComputedStyle(main)
    expect(['hidden', 'auto', 'scroll']).not.toContain(style.overflowX)
    expect(['hidden', 'auto', 'scroll']).not.toContain(style.overflowY)
    expect(style.overflowX).toBe('clip')
  })

  it('Sprunglink „Zum Inhalt springen“ führt auf <main> (Review r2)', () => {
    renderLayout()
    const skip = screen.getByRole('link', { name: 'Zum Inhalt springen' })
    const main = document.querySelector('main') as HTMLElement
    expect(skip).toHaveAttribute('href', `#${main.id}`)
    expect(main.id).not.toBe('')
    expect(main).toHaveAttribute('tabindex', '-1')
    // der erste Tab-Halt der Seite
    const focusables = document.querySelectorAll('a[href], button')
    expect(focusables[0]).toBe(skip)
  })

  it('Menü-Knopf meldet, ob die Navigation offen ist (Review r2)', () => {
    renderLayout('/admin', true)
    const bar = screen.getByRole('navigation', { name: 'Schnellnavigation' })
    const toggle = within(bar).getByRole('button', { name: 'Menü' })
    expect(
      within(screen.getByRole('banner')).queryByRole('button', {
        name: /Menü|Navigation/,
      })
    ).not.toBeInTheDocument()
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    const controls = toggle.getAttribute('aria-controls') as string
    expect(document.getElementById(controls)).not.toBeNull()
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const mobileNav = within(document.getElementById(controls) as HTMLElement)
    const desktopGroup = getDesktopNav().getByText('Backen')
      .nextElementSibling as HTMLElement
    const mobileGroup = mobileNav.getByRole('list', { name: 'Backen' })
    expect(mobileGroup).toHaveTextContent(desktopGroup.textContent as string)
    expect(mobileGroup.getAttribute('aria-labelledby')).not.toBe(
      desktopGroup.getAttribute('aria-labelledby')
    )
    const currentLink = mobileNav.getByRole('link', { name: /^Heute/ })
    currentLink.addEventListener('click', (event) => event.preventDefault())
    fireEvent.click(currentLink)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
  })

  it('druckt ohne Kopfzeile, Seitenleiste, untere Leiste und Platzhalter', () => {
    renderLayout('/admin/reports', true)
    const css = Array.from(document.styleSheets)
      .flatMap((sheet) => Array.from(sheet.cssRules))
      .map((rule) => rule.cssText)
      .join('\n')
    const hiddenInPrint = (el: Element) => {
      const cls = Array.from(el.classList).filter((c) => c.startsWith('css-'))
      return cls.some((c) =>
        new RegExp(
          `@media print\\s*\\{\\s*\\.${c}\\s*\\{[^}]*display:\\s*none`
        ).test(css)
      )
    }
    const appBar = document.querySelector('.MuiAppBar-root') as Element
    const desktopDrawer = document.querySelector('.MuiDrawer-docked') as Element
    const mobileDrawer = document
      .getElementById('navigation-mobil')
      ?.closest('.MuiDrawer-root')
    const spacer = document.querySelector('main > .MuiToolbar-root') as Element
    const bottomBar = screen.getByRole('navigation', {
      name: 'Schnellnavigation',
    })
    expect(hiddenInPrint(appBar)).toBe(true)
    expect(hiddenInPrint(desktopDrawer.parentElement as Element)).toBe(true)
    expect(mobileDrawer).not.toBeNull()
    expect(hiddenInPrint(mobileDrawer as Element)).toBe(true)
    expect(hiddenInPrint(spacer)).toBe(true)
    expect(hiddenInPrint(bottomBar.parentElement as Element)).toBe(true)
  })

  it('renders children and the app bar', () => {
    renderLayout()
    expect(screen.getByTestId('test-child')).toBeInTheDocument()
    expect(screen.getByText('Verwaltung')).toBeInTheDocument()
  })

  it('renders the main navigation items', () => {
    renderLayout()
    const nav = getDesktopNav()
    ;[
      'Heute',
      'Produkte',
      'Vorbestellungen',
      'Backschrank',
      'Kasse',
      'Rest & Abgleich',
      'Backstube-Tablet',
      'Benutzer & Stationen',
      'Einstellungen',
    ].forEach((label) => {
      expect(nav.getByText(label)).toBeInTheDocument()
    })
  })

  it('links to the shop app in a new tab', () => {
    renderLayout()
    const link = getDesktopNav().getByText('Onlineladen').closest('a')
    expect(link).toHaveAttribute('href', 'http://localhost:4200')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'))
  })

  it('rendert für jeden Navigationseintrag eine eigene MUI-Symbolkomponente', () => {
    renderLayout()
    const icons = getDesktopNav()
      .getAllByRole('link')
      .map((link) => link.querySelector('svg')?.getAttribute('data-testid'))
    expect(icons.every(Boolean)).toBe(true)
    expect(new Set(icons).size).toBe(icons.length)
  })

  it('highlights the active item, including nested routes', () => {
    renderLayout('/admin/products/new')
    const nav = getDesktopNav()
    expect(nav.getByText('Produkte').closest('a')).toHaveClass('Mui-selected')
    expect(nav.getByText('Kasse').closest('a')).not.toHaveClass('Mui-selected')
  })

  it('marks the active item for screen readers and keeps the description as tooltip', () => {
    renderLayout('/admin/products/new')
    const nav = getDesktopNav()
    const active = nav.getByText('Produkte').closest('a')
    expect(active).toHaveAttribute('aria-current', 'page')
    expect(active).toHaveAttribute('title', 'Sortiment und Preise')
    expect(nav.getByText('Heute').closest('a')).not.toHaveAttribute(
      'aria-current'
    )
  })

  it('markiert „Heute“ auf Unterseiten nicht', () => {
    renderLayout('/admin/reports')
    const nav = getDesktopNav()
    expect(nav.getByText('Heute').closest('a')).not.toHaveClass('Mui-selected')
    expect(nav.getByText('Kasse').closest('a')).toHaveClass('Mui-selected')
  })

  it('lists none of the pages deleted in B12', () => {
    renderLayout()
    const nav = getDesktopNav()
    ;[
      'Bestellungen',
      'Bäckerei',
      'Lagerbestand',
      'Personal',
      'Team-Chat',
      'Benachrichtigungen',
      'Lieferung',
      'Unverkaufte Produkte',
    ].forEach((label) => {
      expect(nav.queryByText(label)).not.toBeInTheDocument()
    })
    expect(
      nav.getAllByRole('link').map((link) => link.getAttribute('href'))
    ).not.toContain('/admin/cash')
  })

  it('zeigt ohne Sitzung keine untere Leiste', () => {
    renderLayout()
    expect(
      screen.queryByRole('navigation', { name: 'Schnellnavigation' })
    ).not.toBeInTheDocument()
  })

  it('names the partner sub-pages in the breadcrumb and drops the id', () => {
    renderLayout('/admin/partners/1/visit/new')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Heute \u203a Backschrank \u203a Partner \u203a Besuch erfassen'
    )
  })

  it('does not leave a bare id in the partner breadcrumb', () => {
    renderLayout('/admin/partners/1')
    // Review r1: endet wie jede Detailseite mit der aktuellen Seite
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Heute \u203a Backschrank \u203a Partner'
    )
    expect(screen.getByLabelText('Pfad').textContent).not.toMatch(/\b1\b/)
  })

  it('names the Dienstplan pages and drops the employee id (TASK-042)', () => {
    renderLayout('/admin/dienstplan/mitarbeiter')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Heute › Dienstplan › Mitarbeiter'
    )
    cleanup()
    renderLayout('/admin/dienstplan/mitarbeiter/12')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Heute › Dienstplan › Mitarbeiter'
    )
    expect(screen.getByLabelText('Pfad').textContent).not.toMatch(/\b12\b/)
  })

  it('names the recipe pages and drops category and slug', () => {
    renderLayout('/admin/rezepte')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent('Heute › Rezepte')
    cleanup()
    renderLayout('/admin/rezepte/breads/musterkruste')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Heute › Rezepte › Rezept'
    )
    expect(screen.getByLabelText('Pfad').textContent).not.toMatch(
      /breads|musterkruste/
    )
    cleanup()
    renderLayout('/admin/rezepte/bearbeiten/breads/musterkruste')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Heute › Rezepte › Bearbeiten'
    )
    expect(screen.getByLabelText('Pfad').textContent).not.toMatch(
      /breads|musterkruste|bearbeiten\b/
    )
    cleanup()
    renderLayout('/admin/rezepte/neu')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Heute › Rezepte › Neues Rezept'
    )
  })

  it('renders a readable breadcrumb', () => {
    renderLayout('/admin/products/new')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Heute › Produkte › Neues Produkt'
    )
  })

  it('shows no raw product id or ISO date in the breadcrumb (W4-verify r2)', () => {
    renderLayout('/admin/products/mustercroissant')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Heute › Produkte › Bearbeiten'
    )
    cleanup()
    renderLayout('/admin/backzettel/2026-11-07')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Samstag, 07.11.2026'
    )
    expect(screen.getByLabelText('Pfad').textContent).not.toContain(
      '2026-11-07'
    )
  })

  it.each([
    ['/admin/partners', 'Backschrank', 'Heute › Backschrank'],
    ['/admin/users', 'Benutzer & Stationen', 'Heute › Benutzer & Stationen'],
    ['/admin/reports', 'Kasse', 'Heute › Kasse'],
    ['/admin/reports/2026-11-05', 'Kasse', 'Kasse › Donnerstag, 05.11.2026'],
    ['/admin/analytics', 'Kasse', 'Heute › Kasse › Übersicht'],
    ['/admin/analytics/revenue', 'Kasse', 'Heute › Kasse › Umsatz'],
    ['/admin/analytics/products', 'Kasse', 'Heute › Kasse › Produkte'],
    [
      '/admin/abgleich',
      'Rest & Abgleich',
      'Heute › Rest & Abgleich › Abgleich',
    ],
    [
      '/admin/rest/auswertung',
      'Rest & Abgleich',
      'Heute › Rest & Abgleich › Rest-Auswertung',
    ],
    ['/admin/rest', 'Rest am Abend', 'Heute › Rest am Abend'],
    ['/admin/preorders', 'Vorbestellungen', 'Heute › Vorbestellungen'],
    [
      '/admin/preorders/neu',
      'Vorbestellungen',
      'Heute › Vorbestellungen › Neue Vorbestellung',
    ],
    [
      '/admin/preorders/tag',
      'Vorbestellungen',
      'Heute › Vorbestellungen › Tagesübersicht',
    ],
    [
      '/admin/preorders/abholliste',
      'Abholliste',
      'Heute › Vorbestellungen › Abholliste',
    ],
    [
      '/admin/delivery/preorders',
      'Vorbestellungen',
      'Heute › Vorbestellungen › Sammelstelle Mörsbach',
    ],
    [
      '/admin/delivery/preorders/backliste',
      'Vorbestellungen',
      'Heute › Vorbestellungen › Sammelstelle Mörsbach › Backliste',
    ],
    [
      '/admin/delivery/preorders/lieferstelle',
      'Vorbestellungen',
      'Heute › Vorbestellungen › Sammelstelle Mörsbach › Lieferstelle',
    ],
    [
      '/admin/delivery/preorders/new',
      'Vorbestellungen',
      'Heute › Vorbestellungen › Sammelstelle Mörsbach › Neue Vorbestellung',
    ],
    [
      '/admin/delivery/preorders/17',
      'Vorbestellungen',
      'Heute › Vorbestellungen › Sammelstelle Mörsbach › Vorbestellung',
    ],
    [
      '/admin/preorders/17',
      'Vorbestellungen',
      'Heute › Vorbestellungen › Vorbestellung',
    ],
  ])(
    'markiert auf %s genau einen Menüeintrag und zeigt den Pfad',
    (path, label, crumb) => {
      renderLayout(path)
      const nav = getDesktopNav()
      const active = nav.getAllByRole('link', { current: 'page' })
      expect(active).toEqual([nav.getByText(label).closest('a')])
      expect(screen.getByLabelText('Pfad')).toHaveTextContent(crumb)
    }
  )

  it('zeigt auf dem Heute keinen Pfad „Heute“ über der h1 (Review r1)', () => {
    renderLayout('/admin')
    expect(screen.queryByLabelText('Pfad')).toBeNull()
  })
})
