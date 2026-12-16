import React from 'react'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithTheme } from '@bakery/shared/test-utils'
import { apiClient } from '@bakery/shared/data-access'
import KassenpflegeClient from './KassenpflegeClient'

jest.mock('@bakery/shared/data-access', () => ({
  ...jest.requireActual('@bakery/shared/data-access'),
  apiClient: { get: jest.fn(), put: jest.fn(), delete: jest.fn() },
}))
jest.mock('../../../lib/session', () => ({
  useSession: () => ({ isAuthenticated: true, isLoading: false }),
}))

const preis = {
  art: 'preis' as const,
  key: 'preis:201',
  titel: 'Taste 201 „Testweck“: Kasse 1,00 € → hq 2,00 €',
  wert: 'kasse=1;hq=2',
}
const fehlt = {
  art: 'hq_fehlt' as const,
  key: 'hq_fehlt:testbrot',
  titel: 'Testbrot (3,00 €) hat keine Kassentaste - bitte anlegen',
  wert: 'hq=3',
}

function ok(
  offen = [preis, fehlt],
  erledigt: unknown[] = [],
  zurKenntnis: unknown[] = [kenntnis]
) {
  return {
    data: {
      status: 'ok',
      stand: '2099-01-05',
      kassendaten: { von: '2098-12-23', bis: '2099-01-05' },
      anzahlOffen: offen.length,
      offen,
      zurKenntnis,
      erledigt,
    },
  }
}

const kenntnis = {
  art: 'kasse_ohne_hq' as const,
  key: 'kasse_ohne_hq:205',
  titel: 'Taste 205 „Testsaft“ hat kein Produkt in hq',
  wert: 'kasse=1.5',
}

const get = apiClient.get as jest.Mock
const put = apiClient.put as jest.Mock
const del = apiClient.delete as jest.Mock

beforeEach(() => {
  get.mockReset()
  put.mockReset()
  del.mockReset()
})

it('zeigt die offenen Punkte nach Art gruppiert', async () => {
  get.mockResolvedValue(ok())
  renderWithTheme(<KassenpflegeClient />)
  expect(await screen.findByText(preis.titel)).toBeInTheDocument()
  expect(screen.getByText(fehlt.titel)).toBeInTheDocument()
  expect(
    screen.getByRole('heading', { name: /Preis weicht ab \(1\)/ })
  ).toBeInTheDocument()
  expect(
    screen.getByRole('heading', { name: /In der Kasse anlegen \(1\)/ })
  ).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('2 Punkte offen')
})

it('zeigt Punkte „Zur Kenntnis“ ohne Haken und zählt sie nicht als offen', async () => {
  get.mockResolvedValue(ok())
  renderWithTheme(<KassenpflegeClient />)
  expect(await screen.findByText(kenntnis.titel)).toBeInTheDocument()
  expect(
    screen.getByRole('heading', { name: /Zur Kenntnis \(1\)/ })
  ).toBeInTheDocument()
  expect(screen.queryByLabelText(`Erledigt: ${kenntnis.titel}`)).toBeNull()
  expect(screen.getByRole('status')).toHaveTextContent('2 Punkte offen')
})

it('hakt einen Punkt ab und zeigt ihn unter „Erledigt“ mit Datum und Person', async () => {
  get.mockResolvedValue(ok())
  put.mockResolvedValue(
    ok(
      [fehlt],
      [
        {
          ...preis,
          erledigtAm: '2099-01-05T08:00:00.000Z',
          erledigtVon: 'Test Inhaber',
        },
      ]
    )
  )
  renderWithTheme(<KassenpflegeClient />)
  await userEvent.click(
    await screen.findByLabelText(`Erledigt: ${preis.titel}`)
  )
  expect(put).toHaveBeenCalledWith('/api/kassenpflege/erledigt/preis%3A201')
  expect(
    await screen.findByText(
      /Erledigt am 05\.01\.2099, 09:00 Uhr von Test Inhaber/
    )
  ).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('1 Punkt offen')
})

it('nimmt einen Haken zurück', async () => {
  get.mockResolvedValue(
    ok(
      [],
      [{ ...preis, erledigtAm: '2099-01-05T08:00:00.000Z', erledigtVon: null }]
    )
  )
  del.mockResolvedValue(ok([preis]))
  renderWithTheme(<KassenpflegeClient />)
  await userEvent.click(
    await screen.findByLabelText(`Haken zurücknehmen: ${preis.titel}`)
  )
  expect(del).toHaveBeenCalledWith('/api/kassenpflege/erledigt/preis%3A201')
  await waitFor(() =>
    expect(
      screen.getByLabelText(`Erledigt: ${preis.titel}`)
    ).toBeInTheDocument()
  )
})

it('meldet, wenn nichts mehr offen ist', async () => {
  get.mockResolvedValue(ok([]))
  renderWithTheme(<KassenpflegeClient />)
  expect(await screen.findByText(/Nichts mehr offen/)).toBeInTheDocument()
})

it('zeigt die Meldung der API, wenn die Liste nicht berechnet werden kann', async () => {
  get.mockResolvedValue({
    data: {
      status: 'no-data',
      message: 'Die Kassenpflege-Liste konnte nicht berechnet werden.',
    },
  })
  renderWithTheme(<KassenpflegeClient />)
  expect(await screen.findByText(/nicht berechnet werden/)).toBeInTheDocument()
})

it('zeigt einen Fehler, wenn das Abhaken scheitert', async () => {
  get.mockResolvedValue(ok())
  put.mockRejectedValue(
    Object.assign(new Error('Nope'), { status: 403, code: 'forbidden' })
  )
  renderWithTheme(<KassenpflegeClient />)
  await userEvent.click(
    await screen.findByLabelText(`Erledigt: ${preis.titel}`)
  )
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  expect(screen.getByText(preis.titel)).toBeInTheDocument()
})
