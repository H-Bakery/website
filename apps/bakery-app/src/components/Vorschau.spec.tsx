import { render, screen } from '@testing-library/react'

import { istVorschau, Vorschau } from './Vorschau'

describe('Vorschau-Hinweis', () => {
  it('zeigt sich, solange die App nicht gestartet ist', () => {
    render(<Vorschau aktiv />)
    expect(screen.getByRole('note')).toHaveTextContent(
      'die App ist noch nicht in Betrieb'
    )
  })

  it('verschwindet nach dem Start', () => {
    const { container } = render(<Vorschau aktiv={false} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('gilt als Vorschau, bis der Schalter genau „an“ ist', () => {
    expect(istVorschau(undefined)).toBe(true)
    expect(istVorschau('')).toBe(true)
    expect(istVorschau('ja')).toBe(true)
    expect(istVorschau('an')).toBe(false)
    expect(istVorschau(' an ')).toBe(false)
  })
})
