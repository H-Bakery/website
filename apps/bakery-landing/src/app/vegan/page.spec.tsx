import { screen } from '@testing-library/react'
import { renderWithTheme } from '@bakery/shared/test-utils'
import VeganPage from './page'
import { loadVeganProducts } from '../../lib/products'

jest.mock('../../lib/products', () => ({ loadVeganProducts: jest.fn() }))

it('zeigt bei fehlenden Angaben eine Rückfrage ohne Produktversprechen', () => {
  jest.mocked(loadVeganProducts).mockReturnValue([])
  const { container } = renderWithTheme(<VeganPage />)
  expect(
    screen.getByText(/kein Artikel als vegan bestätigt/)
  ).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /nachfragen/ })).toHaveAttribute(
    'href',
    expect.stringMatching(/^tel:/)
  )
  expect(container.querySelector('a[href^="/products/"]')).toBeNull()
  expect(container.querySelector('script')).toBeNull()
})

it('liefert dieselben Produkte sichtbar und als sicher eingebettete strukturierte Daten', () => {
  const name = 'Testbrot </script> & Korn'
  jest
    .mocked(loadVeganProducts)
    .mockReturnValue([
      { id: 12, name, category: 'Brot', price: null, isVegan: true },
    ])
  const { container } = renderWithTheme(<VeganPage />)
  expect(screen.getByText(name).closest('a')).toHaveAttribute(
    'href',
    '/products/12'
  )
  const json =
    container.querySelector('script[type="application/ld+json"]')
      ?.textContent ?? ''
  expect(json).not.toContain('</script>')
  expect(JSON.parse(json).itemListElement).toEqual([
    expect.objectContaining({
      position: 1,
      name,
      url: expect.stringMatching(/\/products\/12$/),
    }),
  ])
})
