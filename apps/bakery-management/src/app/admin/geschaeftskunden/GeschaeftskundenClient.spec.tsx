import React from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithTheme } from '@bakery/shared/test-utils'
import GeschaeftskundenClient from './GeschaeftskundenClient'
import * as api from '../../../lib/geschaeftskundenApi'
import { listInvoices } from '../../../lib/invoicesApi'

jest.mock('../../../lib/geschaeftskundenApi', () => ({
  ...jest.requireActual('../../../lib/geschaeftskundenApi'),
  listAnfragen: jest.fn(),
  listKunden: jest.fn(),
  getKunde: jest.fn(),
  uebernehmen: jest.fn(),
  verwerfen: jest.fn(),
  inviteZugang: jest.fn(),
}))
jest.mock('../../../lib/invoicesApi', () => ({
  ...jest.requireActual('../../../lib/invoicesApi'),
  listInvoices: jest.fn(),
}))

const m = api as jest.Mocked<typeof api>
const mockInvoices = listInvoices as jest.MockedFunction<typeof listInvoices>

const KUNDE: api.KundeListItem = {
  id: 1,
  name: 'SV Beispielstadt',
  art: 'verein',
  artLabel: 'Verein',
  partnerId: null,
  contactName: null,
  email: null,
  phone: null,
  street: '',
  zip: '',
  city: '',
  notes: null,
  active: true,
  openRequests: 1,
  zugaenge: 1,
}
const ANFRAGE: api.PortalAnfrage = {
  id: 5,
  reference: 'P-0005',
  geschaeftskundeId: 1,
  geschaeftskunde: 'SV Beispielstadt',
  status: 'neu',
  pickupDate: '2030-01-03',
  pickupTime: null,
  note: 'Bitte in Kisten',
  items: [
    {
      productId: 'musterweck',
      name: 'Musterweck',
      unitPrice: 0.45,
      quantity: 50,
    },
  ],
  total: 22.5,
  preorderId: null,
  rejectReason: null,
  createdAt: null,
}

beforeEach(() => {
  jest.clearAllMocks()
  mockInvoices.mockResolvedValue([])
})

describe('GeschaeftskundenClient', () => {
  it('zeigt offene Anfragen und Geschäftskunden', async () => {
    m.listAnfragen.mockResolvedValue([ANFRAGE])
    m.listKunden.mockResolvedValue([KUNDE])
    renderWithTheme(<GeschaeftskundenClient />)
    const table = await screen.findByRole('table', { name: 'Offene Anfragen' })
    expect(within(table).getByText(/50 × Musterweck/)).toBeInTheDocument()
    expect(within(table).getByText(/Bitte in Kisten/)).toBeInTheDocument()
    expect(
      screen.getByRole('table', { name: 'Geschäftskunden' })
    ).toBeInTheDocument()
  })

  it('leere Zustände erklären, was passiert', async () => {
    m.listAnfragen.mockResolvedValue([])
    m.listKunden.mockResolvedValue([])
    renderWithTheme(<GeschaeftskundenClient />)
    expect(await screen.findByTestId('anfragen-empty')).toBeInTheDocument()
    expect(screen.getByTestId('kunden-empty')).toBeInTheDocument()
  })

  it('„Übernehmen“ ruft die API und meldet den Erfolg; ein Fehler zeigt die API-Meldung', async () => {
    m.listAnfragen.mockResolvedValue([ANFRAGE])
    m.listKunden.mockResolvedValue([KUNDE])
    m.uebernehmen.mockRejectedValueOnce(new Error('Am Montag ist Ruhetag.'))
    renderWithTheme(<GeschaeftskundenClient />)
    await userEvent.click(
      await screen.findByRole('button', { name: 'Übernehmen' })
    )
    expect(
      await screen.findByText('Am Montag ist Ruhetag.')
    ).toBeInTheDocument()
    m.uebernehmen.mockResolvedValueOnce({ ...ANFRAGE, preorderCode: 'LA-1' })
    await userEvent.click(screen.getByRole('button', { name: 'Übernehmen' }))
    expect(
      await screen.findByText(/Übernommen: Vorbestellung LA-1/)
    ).toBeInTheDocument()
    expect(m.uebernehmen).toHaveBeenCalledWith(5)
  })

  it('„Verwerfen“ fragt nach dem Grund', async () => {
    m.listAnfragen.mockResolvedValue([ANFRAGE])
    m.listKunden.mockResolvedValue([KUNDE])
    m.verwerfen.mockResolvedValue({ ...ANFRAGE, status: 'verworfen' })
    renderWithTheme(<GeschaeftskundenClient />)
    await userEvent.click(
      await screen.findByRole('button', { name: 'Verwerfen' })
    )
    await userEvent.type(screen.getByLabelText(/Grund/), 'Zu kurzfristig.')
    const dialog = screen.getByRole('dialog')
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Verwerfen' })
    )
    await waitFor(() =>
      expect(m.verwerfen).toHaveBeenCalledWith(5, 'Zu kurzfristig.')
    )
  })

  it('Einladung zeigt den Link einmal an', async () => {
    m.listAnfragen.mockResolvedValue([])
    m.listKunden.mockResolvedValue([KUNDE])
    m.getKunde.mockResolvedValue({
      ...KUNDE,
      zugaenge: [],
      invoices: [],
      preorders: [],
    })
    m.inviteZugang.mockResolvedValue({
      zugang: {
        id: 2,
        login: 'sv@example.test',
        displayName: 'sv@example.test',
        status: 'eingeladen',
        inviteExpiresAt: null,
        lastLoginAt: null,
      },
      token: 'pi_abc',
      inviteUrl: 'https://partner.example.test/#einladung=pi_abc',
      expiresAt: '2030-01-10T00:00:00.000Z',
    })
    renderWithTheme(<GeschaeftskundenClient />)
    await userEvent.click(await screen.findByRole('button', { name: 'Öffnen' }))
    await userEvent.type(
      await screen.findByLabelText('E-Mail oder Benutzername'),
      'sv@example.test'
    )
    await userEvent.click(screen.getByRole('button', { name: /Einladen/ }))
    const result = await screen.findByTestId('invite-result')
    expect(result).toHaveTextContent(
      'https://partner.example.test/#einladung=pi_abc'
    )
  })
})
