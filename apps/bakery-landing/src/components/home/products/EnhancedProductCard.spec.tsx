import { fireEvent, screen } from '@testing-library/react'
import { renderWithTheme } from '@bakery/shared/test-utils'
import Image from 'next/image'
import EnhancedProductCard from './EnhancedProductCard'
import { Product } from '../../../types/product'

// test-setup.ts ersetzt next/image durch `() => null`. Hier brauchen wir die
// Props, die tatsächlich an next/image gehen: Die Dev-Warnungen hängen genau
// daran (`quality` ohne Eintrag in images.qualities, width/height nur
// einseitig per CSS verändert).
jest.mock('next/image', () => ({
  __esModule: true,
  default: jest.fn(() => null),
}))

const ImageMock = Image as unknown as jest.Mock

const kornbrot = {
  id: 1,
  name: 'Kornbrot',
  category: 'Brot',
  price: 3.5,
  description: 'Kräftiges Brot aus dem Holzofen',
  image: '/assets/images/products/kornbrot.svg',
}

function lastImageProps() {
  expect(ImageMock).toHaveBeenCalled()
  return ImageMock.mock.calls[ImageMock.mock.calls.length - 1][0]
}

describe('EnhancedProductCard', () => {
  beforeEach(() => {
    ImageMock.mockClear()
  })

  it('zeigt Name und Preis und verlinkt auf die Detailseite', () => {
    renderWithTheme(<EnhancedProductCard {...kornbrot} />)

    expect(
      screen.getByRole('heading', { name: 'Kornbrot' })
    ).toBeInTheDocument()
    expect(screen.getByRole('link')).toHaveAttribute('href', '/products/1')
    expect(screen.getByText(/3,50/)).toBeInTheDocument()
  })

  it('füllt den Bildrahmen per `fill` statt über width/height plus CSS', () => {
    renderWithTheme(<EnhancedProductCard {...kornbrot} />)

    const props = lastImageProps()
    expect(props.fill).toBe(true)
    expect(props.width).toBeUndefined()
    expect(props.height).toBeUndefined()
    expect(props.style).not.toHaveProperty('width')
    expect(props.style).not.toHaveProperty('height')
    expect(props.sizes).toEqual(expect.any(String))
    expect(props.alt).toBe('Bild von Kornbrot')
  })

  it('nutzt den kurzen Katalogtext, wenn neben der Beschreibung ein Kurztext vorliegt', () => {
    renderWithTheme(
      <EnhancedProductCard
        {...kornbrot}
        shortDescription="Ein kräftiges Musterbrot."
      />
    )
    expect(screen.getByText('Ein kräftiges Musterbrot.')).toBeInTheDocument()
    expect(screen.queryByText(kornbrot.description)).toBeNull()
  })

  it('setzt kein quality - mit images.unoptimized wirkt es nicht', () => {
    renderWithTheme(<EnhancedProductCard {...kornbrot} />)

    expect(lastImageProps()).not.toHaveProperty('quality')
  })

  it('passt SVG-Grafiken ein und schneidet Fotos zu', () => {
    renderWithTheme(<EnhancedProductCard {...kornbrot} />)
    expect(lastImageProps().style.objectFit).toBe('contain')

    ImageMock.mockClear()
    renderWithTheme(
      <EnhancedProductCard
        {...kornbrot}
        id={2}
        image="/assets/images/products/erdbeertorte.jpg"
      />
    )
    expect(lastImageProps().style.objectFit).toBe('cover')
  })
})

describe('EnhancedProductCard – aus dem 3D-Modell gerendertes Bild', () => {
  // Erfundenes Produkt und erfundene Pfade.
  const testbrot: Product = {
    id: 7,
    name: 'Testbrot 500g',
    category: 'Brot',
    price: 1.5,
    image: '/produkte-3d/bilder/testbrot-500g/haupt-800.webp',
    renderedImage: {
      src: '/produkte-3d/bilder/testbrot-500g/haupt-800.webp',
      srcSet:
        '/produkte-3d/bilder/testbrot-500g/haupt-400.webp 400w, /produkte-3d/bilder/testbrot-500g/haupt-800.webp 800w',
      width: 800,
      height: 800,
    },
  }

  beforeEach(() => {
    ImageMock.mockClear()
  })

  it('zeigt es als <img> mit srcset, Maßen, lazy und dem Produktnamen als alt', () => {
    renderWithTheme(<EnhancedProductCard {...testbrot} />)

    const img = screen.getByRole('img', { name: 'Testbrot 500g' })
    expect(img).toHaveAttribute('src', testbrot.renderedImage?.src)
    expect(img).toHaveAttribute('srcset', testbrot.renderedImage?.srcSet)
    expect(img).toHaveAttribute('sizes')
    expect(img).toHaveAttribute('width', '800')
    expect(img).toHaveAttribute('height', '800')
    expect(img).toHaveAttribute('loading', 'lazy')
    // next/image bleibt für dieses Bild außen vor.
    expect(ImageMock).not.toHaveBeenCalled()
  })
})

// Beispielprodukt wie aus hq/products/*.md geladen: dort gibt es keine
// Bewertungen, also darf die Karte auch keine anzeigen.
const product: Product = {
  id: 11,
  name: 'Kornbrot 500g',
  category: 'brot',
  price: 3.2,
  description: 'Kräftiges Roggenmischbrot aus dem Holzofen.',
}

describe('EnhancedProductCard – Bewertungen', () => {
  it('zeigt Name, Beschreibung, Kategorie und Preis', () => {
    renderWithTheme(<EnhancedProductCard {...product} />)

    expect(
      screen.getByRole('heading', { name: 'Kornbrot 500g' })
    ).toBeInTheDocument()
    expect(
      screen.getByText('Kräftiges Roggenmischbrot aus dem Holzofen.')
    ).toBeInTheDocument()
    expect(screen.getByText('brot')).toBeInTheDocument()
    expect(screen.getByText(/3,20\s?€/)).toBeInTheDocument()
    expect(screen.getByRole('link')).toHaveAttribute('href', '/products/11')
  })

  it('zeigt keine erfundenen Sterne oder Rezensionszahlen', () => {
    renderWithTheme(<EnhancedProductCard {...product} />)

    // MUI <Rating readOnly> rendert <span role="img" aria-label="4.5 Stars">.
    // Frueher stand hier 4 + (id % 10) / 10 Sterne und "(10 + id % 40)" als
    // Rezensionszahl - fuer id 11 also "4.1 Sterne, (11)".
    expect(screen.queryByRole('img', { name: /stars/i })).toBeNull()
    expect(document.querySelector('.MuiRating-root')).toBeNull()
    expect(screen.queryByText(/^\(\d+\)$/)).toBeNull()
  })
})

describe('EnhancedProductCard – Hover-Hinweis', () => {
  it('verspricht keine Schnellansicht, die es nicht gibt', () => {
    renderWithTheme(<EnhancedProductCard {...product} />)
    const card = screen.getByRole('link').closest('.MuiCard-root') as Element

    fireEvent.mouseEnter(card)

    expect(screen.queryByText(/schnellansicht/i)).toBeNull()
    // „Ansehen“ ist Dekoration: der Link heißt weiter nach dem Produkt.
    const hint = screen.getByText('Ansehen')
    expect(hint.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(screen.getByRole('link')).not.toHaveAccessibleName(/ansehen/i)
  })
})
