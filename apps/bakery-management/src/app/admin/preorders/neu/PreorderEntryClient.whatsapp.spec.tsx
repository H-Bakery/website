/**
 * TASK-093: Erfassungsmaske aus dem WhatsApp-Eingang vorbelegt und „Aus
 * WhatsApp einfügen“. Erfundene Kundschaft und Nummern.
 */
import React from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithTheme } from '@bakery/shared/test-utils'
import PreorderEntryClient from './PreorderEntryClient'
import { getInboxEntry, type InboxEntry } from '../../../../lib/eingangApi'
import {
  createPreorder,
  fetchCatalogue,
  fetchPickupPointInfo,
  fetchPickupPoints,
  fetchPreorderVariants,
  listPreorders,
} from '../../../../lib/preordersApi'
import {
  CATALOGUE,
  ONLY_DATE,
  POINT,
  preorder,
} from '../../../../lib/testing/preorderFixtures'

jest.mock('../../../../lib/preordersApi', () => ({
  ...jest.requireActual('../../../../lib/preordersApi'),
  createPreorder: jest.fn(),
  fetchCatalogue: jest.fn(),
  fetchPickupPointInfo: jest.fn(),
  fetchPickupPoints: jest.fn(),
  fetchPreorderVariants: jest.fn(),
  listPreorders: jest.fn(),
}))
jest.mock('../../../../lib/eingangApi', () => ({
  ...jest.requireActual('../../../../lib/eingangApi'),
  getInboxEntry: jest.fn(),
}))

const mockCreate = createPreorder as jest.MockedFunction<typeof createPreorder>
const mockEntry = getInboxEntry as jest.MockedFunction<typeof getInboxEntry>

// Donnerstag, 12.11.2026, 10 Uhr
const NOW = new Date(2026, 10, 12, 10, 0, 0)

const TEXT = [
  'Hallo, ich möchte vorbestellen:',
  '',
  '2× Kornbrot 500g',
  '3× Musterweck',
  '1× Beispieltorte (ganz)',
  '',
  'Abholung: Samstag, 14.11.2026, 09:30 Uhr',
  'Abholort: Laden',
  'Name: Erika Beispielfrau',
  'Anmerkung: bitte geschnitten',
  '',
  'Summe offen (bezahlt wird bei Abholung)',
  'Bestell-Nr. W-7K3F',
].join('\n')

function inboxEntry(): InboxEntry {
  return {
    id: 5,
    source: 'whatsapp',
    reference: 'W-7K3F',
    phone: '+4915100000000',
    pushName: 'Erika B.',
    rawText: TEXT,
    status: 'neu',
    preorderId: null,
    receivedAt: NOW.toISOString(),
    createdAt: NOW.toISOString(),
    handledAt: null,
    anonymizedAt: null,
    attention: true,
    order: {
      reference: 'W-7K3F',
      items: [
        {
          name: 'Kornbrot 500g',
          quantity: 2,
          note: null,
          text: 'Kornbrot 500g',
          match: {
            status: 'matched',
            productId: 'kornbrot-500g',
            variant: '',
          },
        },
        {
          name: 'Musterweck',
          quantity: 3,
          note: null,
          text: 'Musterweck',
          match: { status: 'matched', productId: 'musterweck', variant: '' },
        },
        {
          name: 'Beispieltorte (ganz)',
          quantity: 1,
          note: null,
          text: 'Beispieltorte (ganz)',
          match: { status: 'unmatched', reason: 'unknown' },
        },
      ],
      pickupDate: '2026-11-14',
      pickupTime: '09:30',
      place: 'Laden',
      name: 'Erika Beispielfrau',
      note: 'bitte geschnitten',
      estimate: null,
      unparsed: [],
      problems: [],
    },
  }
}

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ONLY_DATE })
  mockCreate.mockReset()
  mockEntry.mockReset()
  ;(fetchCatalogue as jest.Mock).mockResolvedValue(CATALOGUE)
  ;(fetchPickupPoints as jest.Mock).mockResolvedValue([POINT])
  ;(fetchPickupPointInfo as jest.Mock).mockImplementation(async () => ({
    points: await fetchPickupPoints(),
    pickupDays: null,
  }))
  ;(fetchPreorderVariants as jest.Mock).mockResolvedValue({
    configured: true,
    products: { mustersemmel: ['nuss', 'mohn'] },
  })
  ;(listPreorders as jest.Mock).mockResolvedValue([])
  ;(window.localStorage.getItem as jest.Mock).mockReturnValue(null)
})

afterEach(() => {
  jest.useRealTimers()
})

describe('aus dem WhatsApp-Eingang', () => {
  it('belegt die Maske vor, nennt Unzugeordnetes und speichert mit inboxId', async () => {
    const user = userEvent.setup()
    mockEntry.mockResolvedValue(inboxEntry())
    mockCreate.mockResolvedValue(preorder({ channel: 'whatsapp' }))
    renderWithTheme(<PreorderEntryClient inboxId={5} />)

    await screen.findByLabelText(/^Name/)
    // die Vorbelegung greift erst nach dem Laden von Katalog und Sammelstellen
    await waitFor(() =>
      expect(screen.getByLabelText(/^Name/)).toHaveValue('Erika Beispielfrau')
    )
    expect(screen.getByLabelText(/^Telefon/)).toHaveValue('+4915100000000')
    expect(screen.getByLabelText('Abholtag')).toHaveValue('2026-11-14')
    expect(screen.getByLabelText('Uhrzeit')).toHaveValue('09:30')
    expect(
      within(screen.getByRole('radiogroup', { name: 'Bestellweg' })).getByRole(
        'radio',
        { checked: true }
      )
    ).toHaveTextContent('WhatsApp')
    const lines = screen.getByRole('list', { name: 'Positionen' })
    expect(within(lines).getByText('Kornbrot 500g')).toBeVisible()
    expect(within(lines).getByText('Musterweck')).toBeVisible()
    expect(within(lines).queryByText(/Beispieltorte/)).not.toBeInTheDocument()

    const hints = screen.getByTestId('preorder-whatsapp-hints')
    expect(hints).toHaveTextContent('1× Beispieltorte (ganz): nicht zugeordnet')
    expect(hints).toHaveTextContent('Originaltext der Nachricht')

    // Nichts ist gespeichert, bis ein Mensch speichert
    expect(mockCreate).not.toHaveBeenCalled()
    await user.click(
      screen.getByRole('button', { name: 'Vorbestellung speichern' })
    )
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1))
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'whatsapp',
        customerName: 'Erika Beispielfrau',
        customerPhone: '+4915100000000',
        pickupDate: '2026-11-14',
        inboxId: 5,
        note: 'WhatsApp W-7K3F · bitte geschnitten',
        items: [
          { productId: 'kornbrot-500g', variant: '', quantity: 2 },
          { productId: 'musterweck', variant: '', quantity: 3 },
        ],
      })
    )
    expect(await screen.findByTestId('preorder-saved')).toBeInTheDocument()
  })

  it('ein schon erledigter Eintrag öffnet keine Maske', async () => {
    mockEntry.mockResolvedValue({ ...inboxEntry(), status: 'uebernommen' })
    renderWithTheme(<PreorderEntryClient inboxId={5} />)
    expect(
      await screen.findByText(/schon als Vorbestellung übernommen/)
    ).toBeVisible()
    expect(screen.queryByLabelText(/^Name/)).not.toBeInTheDocument()
  })
})

describe('Aus WhatsApp einfügen', () => {
  it('füllt die Maske aus eingefügtem Text, ohne inboxId', async () => {
    const user = userEvent.setup()
    mockCreate.mockResolvedValue(preorder({ channel: 'whatsapp' }))
    renderWithTheme(<PreorderEntryClient />)
    await screen.findByLabelText(/^Name/)
    await user.click(
      screen.getByRole('button', { name: 'Aus WhatsApp einfügen' })
    )
    await user.click(screen.getByLabelText('WhatsApp-Nachricht'))
    await user.paste(TEXT)
    await user.click(screen.getByRole('button', { name: 'Maske ausfüllen' }))

    expect(screen.getByLabelText(/^Name/)).toHaveValue('Erika Beispielfrau')
    expect(screen.getByLabelText('Abholtag')).toHaveValue('2026-11-14')
    const lines = screen.getByRole('list', { name: 'Positionen' })
    expect(within(lines).getByText('Kornbrot 500g')).toBeVisible()
    expect(screen.getByTestId('preorder-whatsapp-hints')).toHaveTextContent(
      'Beispieltorte'
    )
    await user.click(
      screen.getByRole('button', { name: 'Vorbestellung speichern' })
    )
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1))
    const sent = mockCreate.mock.calls[0][0]
    expect(sent.channel).toBe('whatsapp')
    expect(sent).not.toHaveProperty('inboxId')
  })

  it('sagt auf Deutsch, wenn der Text keine Warenkorb-Nachricht ist', async () => {
    const user = userEvent.setup()
    renderWithTheme(<PreorderEntryClient />)
    await screen.findByLabelText(/^Name/)
    await user.click(
      screen.getByRole('button', { name: 'Aus WhatsApp einfügen' })
    )
    await user.click(screen.getByLabelText('WhatsApp-Nachricht'))
    await user.paste('2 Weck für Samstag')
    await user.click(screen.getByRole('button', { name: 'Maske ausfüllen' }))
    expect(
      await screen.findByText(/keine Warenkorb-Nachricht der Website/)
    ).toBeVisible()
    expect(screen.getByLabelText(/^Name/)).toHaveValue('')
  })
})
