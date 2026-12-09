import React from 'react'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithTheme } from '@bakery/shared/test-utils'
import { NO_DECLARATION_NOTE } from '@bakery/shared/utils'
import type { ProductInfo } from '../../../../lib/productInfoApi'
import { ProductInfoCatalogue } from './ProductInfoClient'

const bread: ProductInfo = {
  id: 'testbrot',
  name: 'Testbrot',
  category: 'brot',
  ingredients: null,
  recipeModifiedAt: null,
  priceText: null,
  available: true,
  shortDescription: '',
  rawDescription: '',
  allergens: null,
  allergensSource: null,
  vegan: null,
}

const roll: ProductInfo = {
  ...bread,
  id: 'probe-broetchen',
  name: 'Probe-Brötchen',
  category: 'broetchen',
  available: false,
  vegan: true,
  allergens: ['weizen', 'gluten'],
  allergensSource: 'geprueft',
  ingredients: ['Probemehl', 'Wasser'],
  recipeModifiedAt: '2030-01-05T00:00:00.000Z',
}

it('zeigt fehlende Allergene und Zutaten als Nachfrage und lässt den offenen Vegan-Status weg', () => {
  renderWithTheme(<ProductInfoCatalogue products={[bread, roll]} />)
  const withoutDeclaration = within(screen.getAllByRole('article')[0])
  expect(withoutDeclaration.getByText('bitte nachfragen')).toBeInTheDocument()
  expect(withoutDeclaration.getByText(NO_DECLARATION_NOTE)).toBeInTheDocument()
  expect(withoutDeclaration.queryByText(/^keine$/i)).not.toBeInTheDocument()
  expect(
    withoutDeclaration.getByText('bitte in der Backstube nachfragen')
  ).toBeInTheDocument()
  expect(withoutDeclaration.queryByText(/vegan/i)).not.toBeInTheDocument()
  const withDeclaration = within(screen.getAllByRole('article')[1])
  expect(withDeclaration.getByText('Gluten und Weizen')).toBeInTheDocument()
  expect(
    withDeclaration.getByText(
      /Probemehl, Wasser.*aus dem Rezept, Stand 05.01.2030/
    )
  ).toBeInTheDocument()
  expect(withDeclaration.getByText('vegan')).toBeInTheDocument()
  expect(withDeclaration.getByText('nicht verfügbar')).toBeInTheDocument()
})

it('filtert nach Produktnamen und übernimmt die Kategorien für das Infoblatt', async () => {
  renderWithTheme(<ProductInfoCatalogue products={[bread, roll]} />)
  const user = userEvent.setup()
  const input = screen.getByRole('textbox', { name: 'Produktname suchen' })
  await user.type(input, 'broetchen')
  expect(
    screen.queryByRole('heading', { name: 'Testbrot' })
  ).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Probe-Brötchen' })).toBeVisible()

  await user.clear(input)
  await user.click(screen.getByRole('button', { name: 'Brot' }))
  expect(screen.getByRole('heading', { name: 'Testbrot' })).toBeVisible()
  expect(
    screen.queryByRole('heading', { name: 'Probe-Brötchen' })
  ).not.toBeInTheDocument()
  expect(
    screen.getByRole('link', { name: 'Infoblatt vorbereiten' })
  ).toHaveAttribute('href', '/admin/products/info/drucken?categories=brot')
})

it.each([null, 'unbekannt'])(
  'verweist bei Allergenen mit Quelle %s an das Personal',
  (allergensSource) => {
    renderWithTheme(
      <ProductInfoCatalogue
        products={[{ ...bread, allergens: ['weizen'], allergensSource }]}
      />
    )
    expect(screen.getByText('bitte nachfragen')).toBeInTheDocument()
    expect(screen.getByText(NO_DECLARATION_NOTE)).toBeInTheDocument()
    expect(screen.queryByText('Weizen')).not.toBeInTheDocument()
  }
)
