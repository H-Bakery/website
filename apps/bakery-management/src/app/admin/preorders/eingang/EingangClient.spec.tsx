import React from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError } from '@bakery/shared/data-access'
import { renderWithTheme } from '@bakery/shared/test-utils'
import EingangClient from './EingangClient'
import {
  discardInboxEntry,
  getInboxEntry,
  getInboxSettings,
  listInbox,
  listInboxReplies,
  markInboxSeen,
  saveInboxOpeningHours,
  sendInboxText,
  type InboxEntry,
} from '../../../../lib/eingangApi'
import { WithSession, fakeSession } from '../../../../lib/testing/fakeSession'

jest.mock('../../../../lib/eingangApi', () => ({
  ...jest.requireActual('../../../../lib/eingangApi'),
  listInbox: jest.fn(),
  discardInboxEntry: jest.fn(),
  getInboxEntry: jest.fn(),
  listInboxReplies: jest.fn(),
  markInboxSeen: jest.fn(),
  sendInboxText: jest.fn(),
  getInboxSettings: jest.fn(),
  saveInboxOpeningHours: jest.fn(),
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
  ;(listInboxReplies as jest.Mock).mockReset().mockResolvedValue([])
  ;(getInboxEntry as jest.Mock).mockReset()
  ;(markInboxSeen as jest.Mock).mockReset()
  ;(sendInboxText as jest.Mock).mockReset()
  ;(getInboxSettings as jest.Mock).mockReset()
  ;(saveInboxOpeningHours as jest.Mock).mockReset()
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

// ------------------------------------------------------------- TASK-094

const WA = {
  enabled: true,
  hasChat: true,
  canSend: true,
  reason: null,
  reaction: '👀',
  questionOpen: false,
  replyUnseen: false,
  lastIncomingAt: null,
  pending: 0,
  failed: 0,
}

function renderAs(role: 'verkauf' | 'inhaber') {
  return renderWithTheme(
    <WithSession value={fakeSession({ role })}>
      <EingangClient />
    </WithSession>
  )
}

describe('Antworten an die Kundschaft', () => {
  it('markiert „Antwort da“ und „Rückfrage offen“ am Eintrag', async () => {
    mockList.mockResolvedValue([
      entry({ whatsapp: { ...WA, replyUnseen: true } }),
      entry({
        id: 2,
        reference: 'W-ABCD',
        whatsapp: { ...WA, questionOpen: true },
      }),
    ])
    renderIt()
    const cards = await screen.findAllByTestId('eingang-entry')
    expect(within(cards[0]).getByText('Antwort da')).toBeVisible()
    expect(within(cards[1]).getByText('Rückfrage offen')).toBeVisible()
    expect(within(cards[1]).queryByText('Antwort da')).toBeNull()
  })

  it('„Rückfrage stellen“: Schnellvorlage, Senden, Verlauf zeigt den Zustand', async () => {
    const user = userEvent.setup()
    mockList.mockResolvedValue([entry({ whatsapp: WA })])
    const verlauf = (extra: object[] = []) => ({
      ...entry({ whatsapp: { ...WA, questionOpen: extra.length > 0 } }),
      verlauf: [
        {
          key: 'bestellung',
          richtung: 'ein',
          art: 'bestellung',
          kind: null,
          emoji: null,
          text: 'Hallo, ich möchte vorbestellen: …',
          status: null,
          fehler: null,
          at: new Date().toISOString(),
        },
        {
          key: 'o1',
          richtung: 'aus',
          art: 'reaktion',
          kind: null,
          emoji: '👀',
          text: '',
          status: 'gesendet',
          fehler: null,
          at: new Date().toISOString(),
        },
        ...extra,
      ],
    })
    ;(getInboxEntry as jest.Mock).mockResolvedValue(verlauf())
    ;(sendInboxText as jest.Mock).mockResolvedValue(
      verlauf([
        {
          key: 'o2',
          richtung: 'aus',
          art: 'text',
          kind: 'rueckfrage',
          emoji: null,
          text: 'Welche Sorte möchten Sie?',
          status: 'wartet',
          fehler: null,
          at: new Date().toISOString(),
        },
      ])
    )
    renderIt()
    const card = within(await screen.findByTestId('eingang-entry'))
    await user.click(card.getByRole('button', { name: 'Rückfrage stellen' }))
    expect(await card.findByTestId('eingang-verlauf')).toBeVisible()
    expect(card.getByText('Reaktion 👀 · gesendet')).toBeVisible()
    const send = card.getByRole('button', { name: 'Rückfrage senden' })
    expect(send).toBeDisabled()
    await user.click(card.getByText('Welche Sorte möchten Sie?'))
    expect(card.getByLabelText('Rückfrage an die Kundschaft')).toHaveValue(
      'Welche Sorte möchten Sie?'
    )
    await user.click(send)
    expect(sendInboxText).toHaveBeenCalledWith(
      1,
      'rueckfrage',
      'Welche Sorte möchten Sie?'
    )
    expect(
      await card.findByText(
        /Rückfrage an den Kunden · .* · wartet auf den Versand/
      )
    ).toBeVisible()
  })

  it('zeigt die Meldung der API, wenn die Rückfrage abgelehnt wird (Link)', async () => {
    const user = userEvent.setup()
    mockList.mockResolvedValue([entry({ whatsapp: WA })])
    ;(getInboxEntry as jest.Mock).mockResolvedValue({
      ...entry({ whatsapp: WA }),
      verlauf: [],
    })
    ;(sendInboxText as jest.Mock).mockRejectedValue(
      new ApiError(
        'Bitte keine Links oder Web-Adressen; nach einem Punkt bitte ein Leerzeichen.',
        400,
        'link_not_allowed'
      )
    )
    renderIt()
    const card = within(await screen.findByTestId('eingang-entry'))
    await user.click(card.getByRole('button', { name: 'Rückfrage stellen' }))
    await user.type(
      await card.findByLabelText('Rückfrage an die Kundschaft'),
      'Siehe www.beispiel.de'
    )
    await user.click(card.getByRole('button', { name: 'Rückfrage senden' }))
    expect(await card.findByRole('alert')).toHaveTextContent(
      'Bitte keine Links oder Web-Adressen'
    )
  })

  it('ohne Chat oder bei ausgeschaltetem Versand: Erklärung statt Formular', async () => {
    const user = userEvent.setup()
    const noChat = entry({
      whatsapp: { ...WA, hasChat: false, canSend: false, reason: 'kein_chat' },
    })
    mockList.mockResolvedValue([noChat])
    ;(getInboxEntry as jest.Mock).mockResolvedValue({ ...noChat, verlauf: [] })
    renderIt()
    const card = within(await screen.findByTestId('eingang-entry'))
    await user.click(card.getByRole('button', { name: 'Rückfrage stellen' }))
    expect(await card.findByTestId('eingang-no-send')).toHaveTextContent(
      /vor der Antwort-Funktion/
    )
    expect(card.queryByRole('button', { name: 'Rückfrage senden' })).toBeNull()
  })

  it('Antwort zu einer übernommenen Bestellung: eigene Karte, „Gesehen“ nimmt sie weg', async () => {
    const user = userEvent.setup()
    mockList.mockResolvedValue([])
    ;(listInboxReplies as jest.Mock).mockResolvedValue([
      entry({
        status: 'uebernommen',
        preorderId: 7,
        whatsapp: { ...WA, replyUnseen: true },
      }),
    ])
    ;(markInboxSeen as jest.Mock).mockResolvedValue(entry())
    renderIt()
    const reply = within(await screen.findByTestId('eingang-reply'))
    expect(reply.getByText('Antwort da')).toBeVisible()
    expect(
      reply.getByRole('link', { name: 'Bestellung öffnen' })
    ).toHaveAttribute('href', '/admin/preorders/7')
    await user.click(reply.getByRole('button', { name: 'Gesehen' }))
    expect(markInboxSeen).toHaveBeenCalledWith(1)
    await waitFor(() =>
      expect(screen.queryByTestId('eingang-reply')).toBeNull()
    )
    expect(screen.getByText('Nichts offen')).toBeVisible()
  })

  it('Öffnungszeiten: nur der Inhaber sieht und speichert sie', async () => {
    const user = userEvent.setup()
    mockList.mockResolvedValue([])
    const standard = {
      '1': null,
      '2': { opens: '05:30', closes: '13:30' },
      '3': { opens: '05:30', closes: '13:30' },
      '4': null,
      '5': null,
      '6': null,
      '7': null,
    }
    ;(getInboxSettings as jest.Mock).mockResolvedValue({
      antwortenAktiv: true,
      oeffnungszeiten: null,
      standard,
    })
    ;(saveInboxOpeningHours as jest.Mock).mockImplementation(async (hours) => ({
      antwortenAktiv: true,
      oeffnungszeiten: hours,
      standard,
    }))
    const first = renderAs('verkauf')
    await screen.findByText('Nichts offen')
    expect(screen.queryByTestId('eingang-zeiten')).toBeNull()
    expect(getInboxSettings).not.toHaveBeenCalled()
    first.unmount()

    renderAs('inhaber')
    const panel = within(await screen.findByTestId('eingang-zeiten'))
    expect(panel.getByText(/Ohne Einstellung gibt es immer 👀/)).toBeVisible()
    await user.click(
      panel.getByRole('button', { name: 'Ladenzeiten übernehmen' })
    )
    expect(panel.getByLabelText('Dienstag von')).toHaveValue('05:30')
    await user.click(
      panel.getByRole('button', { name: 'Öffnungszeiten speichern' })
    )
    await waitFor(() => expect(saveInboxOpeningHours).toHaveBeenCalledTimes(1))
    expect((saveInboxOpeningHours as jest.Mock).mock.calls[0][0]['2']).toEqual({
      opens: '05:30',
      closes: '13:30',
    })
    expect(
      await panel.findByText(/außerhalb dieser Zeiten reagiert die App mit 💤/)
    ).toBeVisible()
  })
})
