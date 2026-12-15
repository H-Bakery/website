import { screen } from '@testing-library/react'
import { renderWithTheme } from '@bakery/shared/test-utils'
import LandingPage from './page'
import { LEGAL } from '../config/legal'

// Mock the openingHours utils. The hero reads the live status
// only through getOpenStatus - a fixed status keeps this spec independent of
// the real date (a holiday or a Monday would otherwise turn it red).
jest.mock('../utils/openingHours', () => ({
  ...jest.requireActual('../utils/openingHours'),
  getOpenStatus: () => ({
    kind: 'open',
    todayHours: '6:00 - 13:30 Uhr',
    opens: '6:00',
    next: { day: 'Dienstag', time: '6:00' },
  }),
  getEarliestOpeningTime: () => '6:00',
  getFooterHours: () => [
    { label: 'Mo', value: 'Geschlossen' },
    { label: 'Di-Fr', value: '6:00 - 13:30 Uhr' },
    { label: 'Sa', value: '6:00 - 12:30 Uhr' },
    { label: 'So', value: '8:00 - 11:00 Uhr' },
  ],
  getSeoOpeningHours: () => [],
  getMapDisplayHours: () => [
    { label: 'Mo', value: 'Geschlossen' },
    { label: 'Di, Mi, Do, Fr', value: '6:00 - 13:30 Uhr' },
    { label: 'Sa', value: '6:00 - 12:30 Uhr' },
    { label: 'So', value: '8:00 - 11:00 Uhr' },
  ],
}))

// Mock testimonials
jest.mock('../mocks/testimonials', () => ({
  TESTIMONIALS: [
    { name: 'Anna M.', stars: 5, text: 'Tolles Brot!' },
    { name: 'Peter K.', stars: 5, text: 'Beste Brötchen!' },
    { name: 'Maria S.', stars: 4, text: 'Sehr lecker!' },
  ],
}))

describe('Landing Page', () => {
  it('renders the hero with bakery name', () => {
    renderWithTheme(<LandingPage />)

    expect(
      screen.getByRole('heading', { name: 'Bäckerei Heusser' })
    ).toBeInTheDocument()
  })

  it('displays opening status', () => {
    renderWithTheme(<LandingPage />)

    const openElements = screen.getAllByText(/Jetzt geöffnet/)
    expect(openElements.length).toBeGreaterThan(0)
  })

  it('shows phone number', () => {
    renderWithTheme(<LandingPage />)

    const phoneElements = screen.getAllByText(LEGAL.phone)
    expect(phoneElements.length).toBeGreaterThan(0)
  })

  it('renders featured products section', () => {
    renderWithTheme(<LandingPage />)

    expect(screen.getByText('Frisch aus der Backstube')).toBeInTheDocument()
    expect(screen.getByText('Alle Produkte ansehen')).toBeInTheDocument()
  })

  it('links to the Digitale Bäckerei with a plain link to the sub-path', () => {
    renderWithTheme(<LandingPage />)

    expect(
      screen.getByRole('heading', { name: 'Ein Blick in unsere Bäckerei' })
    ).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Digitale Bäckerei öffnen' })
    // Trailing slash: without it GitHub Pages redirects first.
    expect(link).toHaveAttribute('href', '/digitale-baeckerei/')
  })

  it('renders testimonials section', () => {
    renderWithTheme(<LandingPage />)

    expect(screen.getByText('Was unsere Kunden sagen')).toBeInTheDocument()
  })

  it('renders location section', () => {
    renderWithTheme(<LandingPage />)

    expect(screen.getByText('Besuchen Sie uns')).toBeInTheDocument()
    expect(screen.getByText(LEGAL.address.street)).toBeInTheDocument()
  })

  it('has proper heading structure', () => {
    const { container } = renderWithTheme(<LandingPage />)

    const h1 = container.querySelector('h1')
    expect(h1).toBeInTheDocument()
    expect(h1).toHaveTextContent('Bäckerei Heusser')

    const h2Elements = container.querySelectorAll('h2')
    expect(h2Elements.length).toBeGreaterThan(0)
  })

  it('includes quick info bar with key cards', () => {
    renderWithTheme(<LandingPage />)

    const openingElements = screen.getAllByText('Öffnungszeiten')
    expect(openingElements.length).toBeGreaterThan(0)
    expect(screen.getByText('Telefon')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: /Brot vorbestellen/ })
    ).toHaveAttribute('href', '/bestellen')
    const addressElements = screen.getAllByText(/Adresse/)
    expect(addressElements.length).toBeGreaterThan(0)
  })
})
