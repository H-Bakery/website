import React from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithTheme } from '@bakery/shared/test-utils'
import EingangClient from './EingangClient'
import {
  discardInboxEntry,
  listInbox,
  type InboxEntry,
} from '../../../../lib/eingangApi'
import { WithSession, fakeSession } from '../../../../lib/testing/fakeSession'

jest.mock('../../../../lib/eingangApi', () => ({
  ...jest.requireActual('../../../../lib/eingangApi'),
  listInbox: jest.fn(),
  discardInboxEntry: jest.fn(),
}))

const mockList = listInbox as jest.MockedFunction<typeof listInbox>
const mockDiscard = discardInboxEntry as jest.MockedFunction<
  typeof discardInboxEntry
>

function entry(overrides: Partial<InboxEntry> = {}): InboxEntry {
  return {
    id: 1,
    source: 'whatsapp',
    reference: 'W-7K3F',
    phone: '+4915100000000',
    pushName: 'Erika B.',
    rawText: 'Hallo, ich möchte vorbestellen: …',
    status: 'neu',
    preorderId: null,
    receivedAt: new Date(Date.now() - 5 * 60000).toISOString(),
    createdAt: new Date().toISOString(),
    handledAt: null,
    anonymizedAt: null,
    attention: false,
    order: {
      reference: 'W-7K3F',
      items: [
        {
          name: 'Kornbrot 500g',
          quantity: 2,
          note: null,
          text: 'Kornbrot 500g',
          match: { status: 'matched', productId: 'kornbrot-500g', variant: '' },
        },
        {
          name: 'Musterweck',
          quantity: 1,
          note: null,
          text: 'Musterweck',
          match: { status: 'matched', productId: 'musterweck', variant: '' },
        },
      ],
      pickupDate: '2026-11-14',
      pickupTime: '09:30',
      place: 'Laden',
      name: 'Erika Beispielfrau',
      note: null,
      estimate: null,
      unparsed: [],
      problems: [],
    },
    ...overrides,
  }
}

function renderIt() {
  return renderWithTheme(
    <WithSession value={fakeSession({ role: 'verkauf' })}>
      <EingangClient />
    </WithSession>
  )
}

beforeEach(() => {
  mockList.mockReset()
  mockDiscard.mockReset()
})

it('zeigt „Nichts offen“, wenn der Eingang leer ist', async () => {
  mockList.mockResolvedValue([])
  renderIt()
  expect(await screen.findByText('Nichts offen')).toBeVisible()
  expect(mockList).toHaveBeenCalledWith('neu')
})

it('listet Name, Abholtag, Positionen und Alter; „Übernehmen“ öffnet die Maske mit dem Eintrag', async () => {
  mockList.mockResolvedValue([entry()])
  renderIt()
  const card = within(await screen.findByTestId('eingang-entry'))
  expect(card.getByText('Erika Beispielfrau')).toBeVisible()
  expect(
    card.getByText(/Sa, 14\.11\.2026, 09:30 Uhr · 2 Positionen/)
  ).toBeVisible()
  expect(card.getByText(/W-7K3F · vor 5 Min\./)).toBeVisible()
  expect(card.queryByText(/nicht zugeordnet/)).not.toBeInTheDocument()
  expect(card.getByRole('link', { name: 'Übernehmen' })).toHaveAttribute(
    'href',
    '/admin/preorders/neu?eingang=1'
  )
})

it('markiert Einträge mit nicht zugeordneten Positionen', async () => {
  const base = entry()
  mockList.mockResolvedValue([
    entry({
      attention: true,
      order: {
        ...base.order!,
        items: [
          ...base.order!.items,
          {
            name: 'Beispieltorte',
            quantity: 1,
            note: null,
            text: 'Beispieltorte',
            match: { status: 'unmatched', reason: 'unknown' },
          },
        ],
      },
    }),
  ])
  renderIt()
  expect(await screen.findByText('1 nicht zugeordnet')).toBeVisible()
})

it('Verwerfen fragt nach und nimmt den Eintrag aus der Liste', async () => {
  const user = userEvent.setup()
  mockList.mockResolvedValue([entry(), entry({ id: 2, reference: 'W-ABCD' })])
  mockDiscard.mockResolvedValue(entry({ status: 'verworfen' }))
  renderIt()
  const cards = await screen.findAllByTestId('eingang-entry')
  expect(cards).toHaveLength(2)
  await user.click(within(cards[0]).getByRole('button', { name: 'Verwerfen' }))
  expect(mockDiscard).not.toHaveBeenCalled()
  await user.click(
    within(cards[0]).getByRole('button', { name: 'Ja, verwerfen' })
  )
  await waitFor(() => expect(mockDiscard).toHaveBeenCalledWith(1))
  await waitFor(() =>
    expect(screen.getAllByTestId('eingang-entry')).toHaveLength(1)
  )
})

it('zeigt die deutsche Fehlermeldung, wenn das Laden scheitert', async () => {
  mockList.mockRejectedValue(
    new Error('Der Server ist gerade nicht erreichbar.')
  )
  renderIt()
  expect(
    await screen.findByText('Der Server ist gerade nicht erreichbar.')
  ).toBeVisible()
})
