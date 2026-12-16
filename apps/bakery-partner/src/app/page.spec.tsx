import { render, screen } from '@testing-library/react'

import Home from './page'

jest.mock('../lib/api', () => ({
  client: {
    get: jest.fn().mockResolvedValue({
      data: {
        quelle: 'standard',
        zeiten: { '1': null, '2': { opens: '05:30', closes: '13:30' } },
      },
    }),
  },
}))

describe('Partner-Startseite (Platzhalter)', () => {
  it('zeigt den Titel und lädt die Öffnungszeiten', async () => {
    render(<Home />)
    expect(
      screen.getByRole('heading', { name: 'Bäckerei Heusser Partner' })
    ).toBeInTheDocument()
    expect(
      await screen.findByText(/Dienstag: 05:30 bis 13:30 Uhr/)
    ).toBeInTheDocument()
    expect(screen.getByText(/Montag: Ruhetag/)).toBeInTheDocument()
  })
})
