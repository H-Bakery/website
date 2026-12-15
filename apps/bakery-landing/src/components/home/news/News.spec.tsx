import { screen, within } from '@testing-library/react'
import { renderWithTheme } from '@bakery/shared/test-utils'
import type { NewsItem } from '../../../services/newsService'
import News from './index'

const current: NewsItem = {
  id: 1,
  slug: 'musterbeitrag',
  name: 'Musterbeitrag',
  published: '01.06.2026',
  category: 'Backstube',
  image: '',
  shortDescription: 'Vorschau der Meldung',
  text: 'Beispieltext',
}
const archived = {
  ...current,
  id: 2,
  slug: 'alte-meldung',
  name: 'Alte Meldung',
  shortDescription: 'Vorschau aus dem Archiv',
  archived: true,
}

describe('Neuigkeiten', () => {
  it('stellt nur laufende Meldungen über den Kanal und hält das Archiv getrennt', () => {
    renderWithTheme(<News news={[archived, current]} />)
    const archive = screen.getByRole('region', { name: 'Aus dem Archiv' })
    const posts = screen.getAllByRole('article')
    expect(posts).toHaveLength(2)
    expect(posts[0]).toHaveTextContent(current.shortDescription)
    expect(archive).not.toContainElement(posts[0])
    expect(archive).toContainElement(posts[1])
    expect(posts[1]).toHaveTextContent(archived.shortDescription)
    expect(within(archive).getByRole('link')).toHaveAttribute(
      'href',
      '/news/alte-meldung'
    )
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    ).toEqual(['Musterbeitrag', 'Heusser auf Instagram', 'Aus dem Archiv'])
  })

  it('verlinkt Instagram auch ohne Meldungen und lässt das Archiv dann weg', () => {
    renderWithTheme(<News news={[]} />)
    expect(screen.getByText('Derzeit gibt es keine Beiträge.')).toBeVisible()
    expect(screen.getByRole('link', { name: /Instagram/ })).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Aus dem Archiv' })).toBeNull()
  })

  it('zeigt unter dem Artikel nur die zugehörigen Verweise', () => {
    renderWithTheme(<News news={[archived]} more />)
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
      'Weitere Beiträge'
    )
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      '/news/alte-meldung'
    )
    expect(screen.getByText('Archiv')).toBeVisible()
  })
})
