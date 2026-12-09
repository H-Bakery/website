import React from 'react'
import { screen, within } from '@testing-library/react'
import { renderWithTheme } from '@bakery/shared/test-utils'
import { priceListCore } from '../../../../../lib/priceListFixtures'
import PriceSignsSheet from './PriceSignsSheet'

const PRODUCTS = [
  {
    id: 'testbrot-500g',
    name: 'Testbrot 500g',
    price: 2.5,
    vegan: true,
    allergens: ['Weizen'],
  },
  { id: 'testbrot-750g', name: 'Testbrot 750g', price: 3.125, vegan: false },
  { id: 'testbrot-1000g', name: 'Testbrot 1000g', price: 4.4 },
  { id: 'probeweck', name: 'Probeweck (1 Stück)', price: 0.45, vegan: true },
  { id: 'musterweck', name: 'Musterweck', price: 0.5, vegan: 'true' },
  { id: 'probegebaeck', name: 'Probegebäck' },
].map((product, index) => ({
  ...product,
  numeric_id: index + 1,
  category: 'brot',
}))

function renderSigns(withAllergens = false) {
  const doc = priceListCore.buildPriceList(PRODUCTS, {
    today: '2026-12-09',
    validFrom: '2026-12-10',
    withAllergens,
  })
  renderWithTheme(<PriceSignsSheet doc={doc} onOverflow={jest.fn()} />)
  return doc
}

function sign(name: string) {
  const article = screen.getByRole('heading', { name }).closest('article')
  if (!article) throw new Error(`Kein Schild für ${name}`)
  return within(article)
}

it('druckt eine Core-Zeile mit allen drei Größen ungerundet auf einem Schild', () => {
  const doc = renderSigns()
  expect(screen.getAllByRole('article')).toHaveLength(3)
  const bread = sign('Testbrot')
  for (const text of [
    '500 g',
    '750 g',
    '1000 g',
    '2,50 €',
    '3,125 €',
    '4,40 €',
  ]) {
    expect(bread.getByText(text)).toBeInTheDocument()
  }
  expect(
    bread.getByText('Stand 09.12.2026 · Gültig ab 10.12.2026')
  ).toBeInTheDocument()
  expect(sign('Probeweck').getByText('Stück')).toBeInTheDocument()
  expect(sign('Musterweck').queryByText('Stück')).not.toBeInTheDocument()
  expect(
    screen.queryByRole('heading', { name: 'Probegebäck' })
  ).not.toBeInTheDocument()
  expect(doc.omitted.noPrice).toEqual([
    expect.objectContaining({ id: 'probegebaeck' }),
  ])
})

it('kennzeichnet nur bestätigte vegane Varianten und vollständig vegane Schilder', () => {
  const doc = renderSigns()
  const row = doc.categories[0].rows[0]
  expect(row.vegan).toBeNull()
  expect(row.variants.map(({ vegan }) => vegan)).toEqual([true, false, null])
  const badge = sign('Testbrot').getByText('vegan')
  expect(badge.closest('small')?.parentElement).toHaveTextContent('500 g')
  expect(sign('Probeweck').getByText('vegan').closest('p')).toBeInTheDocument()
  expect(sign('Musterweck').queryByText('vegan')).not.toBeInTheDocument()
})

it('zeigt Allergene nur auf Wunsch und nennt offene Angaben', () => {
  const { unmount } = renderWithTheme(
    <PriceSignsSheet
      doc={priceListCore.buildPriceList(PRODUCTS)}
      onOverflow={jest.fn()}
    />
  )
  expect(screen.queryByText(/Enthält:|Allergene:/)).not.toBeInTheDocument()
  unmount()

  renderSigns(true)
  expect(
    sign('Testbrot').getByText(/500 g: Weizen.*bitte nachfragen/)
  ).toBeInTheDocument()
  expect(
    sign('Probeweck').getByText('Allergene: bitte nachfragen')
  ).toBeInTheDocument()
})
