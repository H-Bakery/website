import { screen } from '@testing-library/react'
import { renderWithTheme } from '@bakery/shared/test-utils'
import { LEGAL } from '../../config/legal'
import { createWhatsAppLink } from '../../config/contact'
import QuickInfoBar from './QuickInfoBar'

describe('Schnellzugriff', () => {
  it('verlinkt die Abschnitte und die konfigurierten Kontaktwege', () => {
    renderWithTheme(<QuickInfoBar />)
    expect(screen.getByRole('link', { name: /Brotplan/ })).toHaveAttribute(
      'href',
      '#brotplan'
    )
    expect(screen.getByRole('link', { name: /Adresse/ })).toHaveAttribute(
      'href',
      '#location-hours'
    )
    expect(screen.getByRole('link', { name: /Telefon/ })).toHaveAttribute(
      'href',
      LEGAL.phoneHref
    )
    expect(screen.getByRole('link', { name: /WhatsApp/ })).toHaveAttribute(
      'href',
      createWhatsAppLink(null)
    )
  })
})
