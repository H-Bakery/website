import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import Home from './page'

// eslint-disable-next-line @typescript-eslint/no-var-requires, @nx/enforce-module-boundaries
const core = require('../../../bakery-api/src/services/kundenkarte.core')

const KEY = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8'

const stand = {
  kartennummer: 'K7Q4-M2',
  qrSchluessel: KEY,
  karten: [
    {
      regelId: 1,
      name: 'Tagesbrot-Karte',
      beschreibung: 'Heute ist Tagesbrot: Roggenmischbrot, 750 g',
      stempelZiel: 10,
      tageslimit: 2,
      praemie: '1 Tagesbrot gratis',
      stand: 3,
      praemieBereit: false,
    },
  ],
  gutscheine: [
    {
      id: 5,
      titel: 'auf alle Brötchen',
      wert: '10 %',
      bedingung: 'ab 5 Brötchen',
      gueltigVon: '2026-12-01',
      gueltigBis: '2026-12-31',
      eingeloestAm: null,
    },
  ],
  verlauf: [],
  stand: '2026-12-16T08:00:00.000Z',
}

const mockClient = {
  get: jest.fn(),
  post: jest.fn(),
  adopt: jest.fn(),
  isLoggedIn: jest.fn(() => true),
}

jest.mock('../lib/api', () => ({
  get client() {
    return mockClient
  },
  API_URL: 'http://localhost:5000',
  BASE_PATH: '',
}))

function karteAufHandy() {
  window.localStorage.setItem(
    'bakery-kunde-karte',
    JSON.stringify({
      kartennummer: 'K7Q4M2',
      geheimnis: 'g'.repeat(43),
      qrSchluessel: KEY,
      stand,
    })
  )
}

beforeEach(() => {
  window.localStorage.clear()
  window.history.replaceState(null, '', '/')
  jest.clearAllMocks()
  mockClient.isLoggedIn.mockReturnValue(true)
  mockClient.get.mockImplementation(async (path: string) => {
    if (path === '/kunde/karte') return { data: stand }
    if (path === '/kunde/bestellungen') return { data: [] }
    throw new Error(`unerwartet: ${path}`)
  })
})

it('ohne Karte: Willkommen, „Karte anlegen“ legt sie an und zeigt die Stempelkarte', async () => {
  mockClient.post.mockResolvedValue({
    data: {
      kartennummer: 'K7Q4M2',
      geheimnis: 'g'.repeat(43),
      qrSchluessel: KEY,
      sitzung: { token: 't', refreshToken: 'r', expiresIn: 900 },
    },
  })
  render(<Home />)
  await userEvent.click(
    await screen.findByRole('button', { name: 'Karte anlegen' })
  )
  expect(mockClient.post).toHaveBeenCalledWith(
    '/kunde/karte',
    {},
    { auth: false }
  )
  expect(mockClient.adopt).toHaveBeenCalled()
  expect(
    await screen.findByText('Heute ist Tagesbrot: Roggenmischbrot, 750 g')
  ).toBeVisible()
  expect(screen.getByText('3 von 10')).toBeVisible()
  // Das Geheimnis liegt nur auf dem Handy
  expect(
    JSON.parse(window.localStorage.getItem('bakery-kunde-karte') ?? '{}')
  ).toMatchObject({ kartennummer: 'K7Q4M2', geheimnis: 'g'.repeat(43) })
})

it('QR-Vollbild: Prüfcode wie in der API gerechnet, auch ohne Netz', async () => {
  karteAufHandy()
  mockClient.get.mockRejectedValue(new Error('offline'))
  render(<Home />)
  await userEvent.click(
    await screen.findByRole('button', { name: 'Karte an der Theke zeigen' })
  )
  const dialog = within(screen.getByRole('dialog', { name: 'Karte zeigen' }))
  const code = core.currentCode(KEY, Date.now())
  expect(dialog.getByTestId('pruefcode')).toHaveTextContent(
    `${code.slice(0, 3)} ${code.slice(3)}`
  )
  expect(dialog.getByText('K7Q4-M2')).toBeVisible()
  await userEvent.click(dialog.getByRole('button', { name: 'Schließen' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('Gutscheine: Coupon öffnet das Vollbild mit Rabatt', async () => {
  karteAufHandy()
  act(() => {
    window.history.replaceState(null, '', '/#/gutscheine')
  })
  render(<Home />)
  await userEvent.click(
    await screen.findByRole('button', { name: /auf alle Brötchen/ })
  )
  const dialog = screen.getByRole('dialog', { name: 'Gutschein zeigen' })
  expect(
    within(dialog).getByRole('heading', { name: '10 % auf alle Brötchen' })
  ).toBeVisible()
})

it('Übertragen-Link meldet die Karte auf dem neuen Handy an und löscht ihn aus der Adresse', async () => {
  mockClient.post.mockResolvedValue({
    data: {
      kartennummer: 'K7Q4M2',
      qrSchluessel: KEY,
      sitzung: { token: 't', refreshToken: 'r', expiresIn: 900 },
    },
  })
  window.history.replaceState(null, '', `/#karte=K7Q4M2.${'g'.repeat(43)}`)
  render(<Home />)
  await waitFor(() =>
    expect(mockClient.post).toHaveBeenCalledWith(
      '/kunde/anmelden',
      { kartennummer: 'K7Q4M2', geheimnis: 'g'.repeat(43) },
      { auth: false }
    )
  )
  expect(await screen.findByText('3 von 10')).toBeVisible()
  expect(window.location.hash).toBe('')
})
