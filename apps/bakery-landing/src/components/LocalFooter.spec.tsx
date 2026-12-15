import { screen } from '@testing-library/react'
import { renderWithTheme } from '@bakery/shared/test-utils'
import { FOOTER_WAPPEN_SRC, LocalFooter } from './LocalFooter'
import { getFooterHours } from '../utils/openingHours'
import { LEGAL } from '../config/legal'
import { createWhatsAppLink } from '../config/contact'

jest.mock('../config/contact', () => {
  const contact = jest.requireActual('../config/contact')
  contact.contactConfig.whatsapp.number = '15550100000'
  return contact
})

describe('LocalFooter', () => {
  it('renders clickable phone and mobile numbers', () => {
    renderWithTheme(<LocalFooter />)

    expect(
      screen.getByRole('link', { name: `Tel: ${LEGAL.phone}` })
    ).toHaveAttribute('href', LEGAL.phoneHref)
    expect(
      screen.getByRole('link', { name: `Mobil: ${LEGAL.mobile}` })
    ).toHaveAttribute('href', LEGAL.mobileHref)
    expect(screen.getByRole('link', { name: LEGAL.email })).toHaveAttribute(
      'href',
      `mailto:${LEGAL.email}`
    )
  })

  it('renders social links with accessible labels', () => {
    renderWithTheme(<LocalFooter />)

    for (const name of ['Facebook', 'Instagram', 'WhatsApp']) {
      const link = screen.getByRole('link', { name })
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    }
    expect(screen.getByRole('link', { name: 'Instagram' })).toHaveAttribute(
      'href',
      LEGAL.social.instagram
    )
    expect(screen.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute(
      'href',
      createWhatsAppLink(null)
    )
  })

  it('is the page footer landmark', () => {
    renderWithTheme(<LocalFooter />)

    const footer = screen.getByRole('contentinfo')
    expect(footer.tagName).toBe('FOOTER')
  })

  it('verlinkt Siegel, Anfahrt und Seitenanfang', () => {
    renderWithTheme(<LocalFooter />)
    const home = screen.getByRole('link', { name: /Bäckerhandwerk seit 1933/ })
    expect(home).toHaveAttribute('href', '/')
    expect(home).toHaveTextContent('BÄCKERHANDWERK')
    expect(
      screen.getByRole('link', { name: 'Zum Seitenanfang' })
    ).toHaveAttribute('href', '#inhalt')
    expect(
      screen.getByText(LEGAL.address.street, { exact: false }).closest('a')
    ).toHaveAttribute('href', '/contact#anfahrt')
  })

  it('gibt jedem Wochentag die Zeiten aus dem gemeinsamen Plan', () => {
    renderWithTheme(<LocalFooter />)
    for (const { label, value } of getFooterHours()) {
      expect(screen.getByText(label).nextElementSibling).toHaveTextContent(
        value
      )
    }
  })

  it('adds no headings to the page outline', () => {
    renderWithTheme(<LocalFooter />)

    expect(screen.queryAllByRole('heading')).toHaveLength(0)
    for (const title of ['Entdecken', 'Kontakt', 'Öffnungszeiten']) {
      expect(screen.getByText(title, { selector: 'p' })).toBeInTheDocument()
    }
  })

  it('links the pages and the legal notes', () => {
    renderWithTheme(<LocalFooter />)

    for (const [name, href] of [
      ['Sortiment', '/products'],
      ['Vegane Backwaren', '/vegan'],
      ['Bestellen', '/bestellen'],
      ['Neuigkeiten', '/news'],
      ['Über uns', '/about'],
      ['Kontakt', '/contact'],
      ['Impressum', '/imprint'],
      ['Datenschutz', '/datenschutz'],
    ]) {
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', href)
    }
  })

  it('loads the crest as a decorative image instead of inline path data', () => {
    const { container } = renderWithTheme(<LocalFooter />)

    const crest = container.querySelector('img')
    expect(crest).not.toBeNull()
    expect(crest).toHaveAttribute('alt', '')
    expect(crest).toHaveAttribute('src', FOOTER_WAPPEN_SRC)
    expect(FOOTER_WAPPEN_SRC).toBe('/assets/images/brand/wappen.svg')
    expect(crest).toHaveAttribute('loading', 'lazy')
    expect(crest).toHaveAttribute('aria-hidden', 'true')

    // The first path of the crest - it must not be in the HTML any more.
    expect(container.innerHTML).not.toContain('M322.147 236.334')
    expect(
      crest?.closest('span')?.querySelectorAll('path').length
    ).toBeLessThan(10)
  })
})
