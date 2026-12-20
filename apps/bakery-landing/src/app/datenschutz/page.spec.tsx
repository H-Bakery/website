import { screen } from '@testing-library/react'
import { renderWithTheme } from '@bakery/shared/test-utils'
import DatenschutzPage from './page'

describe('DatenschutzPage', () => {
  it('renders the page title', () => {
    renderWithTheme(<DatenschutzPage />)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Datenschutzerklärung' })
    ).toBeInTheDocument()
  })

  it('names the controller', () => {
    renderWithTheme(<DatenschutzPage />)
    expect(screen.getByText(/Verantwortliche Stelle/)).toBeInTheDocument()
    expect(screen.getByText(/Inhaber: Karl-Heinz Heußer/)).toBeInTheDocument()
  })

  it('covers hosting, contact, WhatsApp and OpenStreetMap', () => {
    renderWithTheme(<DatenschutzPage />)
    expect(
      screen.getByRole('heading', { name: 'GitHub Pages' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'WhatsApp' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: /Kartendienst OpenStreetMap/ })
    ).toBeInTheDocument()
  })

  it('informs about data subject rights and the supervisory authority', () => {
    renderWithTheme(<DatenschutzPage />)
    expect(
      screen.getByText(/Widerspruchsrecht \(Art. 21 DSGVO\)/)
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Unabhängiges Datenschutzzentrum Saarland/)
    ).toBeInTheDocument()
  })

  it('covers the Kunden-App, the Partnerportal and the Hetzner relay', () => {
    renderWithTheme(<DatenschutzPage />)
    expect(
      screen.getByRole('heading', {
        name: /Kunden-App und Partnerportal$/,
        level: 2,
      })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Server bei Hetzner', level: 3 })
    ).toBeInTheDocument()
    expect(screen.queryByText(/Tailscale/)).not.toBeInTheDocument()
    expect(screen.getAllByText(/Hetzner Online GmbH/).length).toBeGreaterThan(0)
    expect(
      screen.getByRole('heading', { name: /Partnerportal für Geschäftskunden/ })
    ).toBeInTheDocument()
    expect(
      screen.getAllByText(/Art\. 6 Abs\. 1 lit\. b DSGVO/).length
    ).toBeGreaterThan(0)
  })

  it('lists the local storage of the apps and keeps the numbering', () => {
    renderWithTheme(<DatenschutzPage />)
    expect(
      screen.getByRole('heading', {
        name: '7. Lokale Speicherung im Browser, Schriftarten und Cookies',
      })
    ).toBeInTheDocument()
    expect(screen.getByText(/Session Storage/)).toBeInTheDocument()
    expect(screen.getByText(/Cache Storage/)).toBeInTheDocument()
    expect(
      screen.getByRole('heading', {
        name: '11. Änderung dieser Datenschutzerklärung',
      })
    ).toBeInTheDocument()
  })
})
