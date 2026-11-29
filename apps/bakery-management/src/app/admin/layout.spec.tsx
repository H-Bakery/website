import {
  render,
  screen,
  fireEvent,
  within,
  cleanup,
} from '@testing-library/react'
import AdminLayout from './layout'

let mockPathname = '/admin/reports'
jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}))

/** The nav is rendered twice (mobile + desktop drawer); use the desktop one. */
function getDesktopNav() {
  return within(
    document.querySelector('.MuiDrawer-docked .MuiDrawer-paper') as HTMLElement
  )
}

function renderLayout(pathname = '/admin/reports') {
  mockPathname = pathname
  return render(
    <AdminLayout>
      <div data-testid="test-child">Admin Content</div>
    </AdminLayout>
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
    renderLayout()
    const toggle = screen.getByLabelText('Navigation öffnen')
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
  })

  it('druckt ohne AppBar, Seitenleiste und Platzhalter (Review r2, Kassentag)', () => {
    renderLayout()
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
    expect(hiddenInPrint(appBar)).toBe(true)
    expect(hiddenInPrint(desktopDrawer.parentElement as Element)).toBe(true)
    expect(mobileDrawer).not.toBeNull()
    expect(hiddenInPrint(mobileDrawer as Element)).toBe(true)
    expect(hiddenInPrint(spacer)).toBe(true)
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
      'Dashboard',
      'Produkte',
      'Vorbestellungen',
      'Verkaufspartner',
      'Kassenberichte',
      'Abgleich',
      'Einstellungen',
    ].forEach((label) => {
      expect(nav.getByText(label)).toBeInTheDocument()
    })
  })

  it('links to the shop app in a new tab', () => {
    renderLayout()
    const link = getDesktopNav().getByText('Shop').closest('a')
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
    expect(nav.getByText('Kassenberichte').closest('a')).not.toHaveClass(
      'Mui-selected'
    )
  })

  it('marks the active item for screen readers and keeps the description as tooltip', () => {
    renderLayout('/admin/products/new')
    const nav = getDesktopNav()
    const active = nav.getByText('Produkte').closest('a')
    expect(active).toHaveAttribute('aria-current', 'page')
    expect(active).toHaveAttribute('title', 'Produktverwaltung')
    expect(nav.getByText('Dashboard').closest('a')).not.toHaveAttribute(
      'aria-current'
    )
  })

  it('does not highlight the dashboard on sub pages', () => {
    renderLayout('/admin/reports')
    const nav = getDesktopNav()
    expect(nav.getByText('Dashboard').closest('a')).not.toHaveClass(
      'Mui-selected'
    )
    expect(nav.getByText('Kassenberichte').closest('a')).toHaveClass(
      'Mui-selected'
    )
  })

  it('lists none of the pages deleted in B12', () => {
    renderLayout()
    const nav = getDesktopNav()
    ;[
      'Bestellungen',
      'Bäckerei',
      'Lagerbestand',
      'Kasse',
      'Personal',
      'Team-Chat',
      'Benachrichtigungen',
      'Lieferung',
      'Unverkaufte Produkte',
    ].forEach((label) => {
      expect(nav.queryByText(label)).not.toBeInTheDocument()
    })
  })

  it('opens the mobile drawer via the menu button', () => {
    renderLayout()
    const modal = document.querySelector('.MuiDrawer-modal') as HTMLElement
    expect(modal).toHaveAttribute('aria-hidden', 'true')

    fireEvent.click(screen.getByLabelText('Navigation öffnen'))
    expect(modal).not.toHaveAttribute('aria-hidden')
  })

  it('names the partner sub-pages in the breadcrumb and drops the id', () => {
    renderLayout('/admin/partners/1/visit/new')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Dashboard \u203a Verkaufspartner \u203a Partner \u203a Besuch erfassen'
    )
  })

  it('does not leave a bare id in the partner breadcrumb', () => {
    renderLayout('/admin/partners/1')
    // Review r1: endet wie jede Detailseite mit der aktuellen Seite
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Dashboard \u203a Verkaufspartner \u203a Partner'
    )
    expect(screen.getByLabelText('Pfad').textContent).not.toMatch(/\b1\b/)
  })

  it('names the Dienstplan pages and drops the employee id (TASK-042)', () => {
    renderLayout('/admin/dienstplan/mitarbeiter')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Dashboard › Dienstplan › Mitarbeiter'
    )
    cleanup()
    renderLayout('/admin/dienstplan/mitarbeiter/12')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Dashboard › Dienstplan › Mitarbeiter'
    )
    expect(screen.getByLabelText('Pfad').textContent).not.toMatch(/\b12\b/)
  })

  it('names the recipe pages and drops category and slug', () => {
    renderLayout('/admin/rezepte')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Dashboard › Rezepte'
    )
    cleanup()
    renderLayout('/admin/rezepte/breads/musterkruste')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Dashboard › Rezepte › Rezept'
    )
    expect(screen.getByLabelText('Pfad').textContent).not.toMatch(
      /breads|musterkruste/
    )
    cleanup()
    renderLayout('/admin/rezepte/bearbeiten/breads/musterkruste')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Dashboard › Rezepte › Bearbeiten'
    )
    expect(screen.getByLabelText('Pfad').textContent).not.toMatch(
      /breads|musterkruste|bearbeiten\b/
    )
    cleanup()
    renderLayout('/admin/rezepte/neu')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Dashboard › Rezepte › Neues Rezept'
    )
  })

  it('renders a readable breadcrumb', () => {
    renderLayout('/admin/products/new')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Dashboard › Produkte › Neues Produkt'
    )
  })

  it('shows no raw product id or ISO date in the breadcrumb (W4-verify r2)', () => {
    renderLayout('/admin/products/mustercroissant')
    expect(screen.getByLabelText('Pfad')).toHaveTextContent(
      'Dashboard › Produkte › Bearbeiten'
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
    ['/admin/reports', 'Kassenberichte', 'Dashboard › Kassenberichte'],
    [
      '/admin/reports/2026-11-05',
      'Kassenberichte',
      'Kassenberichte › Donnerstag, 05.11.2026',
    ],
    ['/admin/analytics', 'Kassenberichte', 'Dashboard › Analysen'],
    [
      '/admin/analytics/revenue',
      'Kassenberichte',
      'Dashboard › Analysen › Umsatz',
    ],
    [
      '/admin/analytics/products',
      'Kassenberichte',
      'Dashboard › Analysen › Produkte',
    ],
    ['/admin/abgleich', 'Abgleich', 'Dashboard › Abgleich'],
    [
      '/admin/rest/auswertung',
      'Abgleich',
      'Dashboard › Rest am Abend › Rest-Auswertung',
    ],
    ['/admin/rest', 'Rest am Abend', 'Dashboard › Rest am Abend'],
    ['/admin/preorders', 'Vorbestellungen', 'Dashboard › Vorbestellungen'],
    [
      '/admin/preorders/neu',
      'Vorbestellungen',
      'Dashboard › Vorbestellungen › Neue Vorbestellung',
    ],
    [
      '/admin/preorders/tag',
      'Vorbestellungen',
      'Dashboard › Vorbestellungen › Tagesübersicht',
    ],
    [
      '/admin/preorders/abholliste',
      'Abholliste',
      'Dashboard › Vorbestellungen › Abholliste',
    ],
    [
      '/admin/delivery/preorders',
      'Vorbestellungen',
      'Dashboard › Vorbestellungen › Sammelstelle Mörsbach',
    ],
    [
      '/admin/delivery/preorders/backliste',
      'Vorbestellungen',
      'Dashboard › Vorbestellungen › Sammelstelle Mörsbach › Backliste',
    ],
    [
      '/admin/delivery/preorders/lieferstelle',
      'Vorbestellungen',
      'Dashboard › Vorbestellungen › Sammelstelle Mörsbach › Lieferstelle',
    ],
    [
      '/admin/delivery/preorders/new',
      'Vorbestellungen',
      'Dashboard › Vorbestellungen › Sammelstelle Mörsbach › Neue Vorbestellung',
    ],
    [
      '/admin/delivery/preorders/17',
      'Vorbestellungen',
      'Dashboard › Vorbestellungen › Sammelstelle Mörsbach › Vorbestellung',
    ],
    [
      '/admin/preorders/17',
      'Vorbestellungen',
      'Dashboard › Vorbestellungen › Vorbestellung',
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

  it('zeigt auf dem Dashboard keinen Pfad „Dashboard“ über der h1 (Review r1)', () => {
    renderLayout('/admin')
    expect(screen.queryByLabelText('Pfad')).toBeNull()
  })
})
