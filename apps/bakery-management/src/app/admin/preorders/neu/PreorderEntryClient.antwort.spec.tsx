/**
 * TASK-094: nach dem Speichern aus dem WhatsApp-Eingang fragt die Maske, ob
 * die Bestätigung an die Kundschaft gesendet werden soll (bearbeitbarer Text,
 * Sie-Form), oder erklärt, warum das nicht geht. Erfundene Daten.
 */
import React from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithTheme } from '@bakery/shared/test-utils'
import PreorderEntryClient from './PreorderEntryClient'
import { ApiError } from '@bakery/shared/data-access'
import {
  getInboxEntry,
  listInbox,
  sendInboxText,
  type InboxEntry,
} from '../../../../lib/eingangApi'
import { WithSession, fakeSession } from '../../../../lib/testing/fakeSession'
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
  listInbox: jest.fn(),
  sendInboxText: jest.fn(),
}))

const mockCreate = createPreorder as jest.MockedFunction<typeof createPreorder>
const mockEntry = getInboxEntry as jest.MockedFunction<typeof getInboxEntry>
const mockList = listInbox as jest.MockedFunction<typeof listInbox>
const mockSend = sendInboxText as jest.MockedFunction<typeof sendInboxText>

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

const DRAFT_7 = 'bakery-management-preorder-draft:7'

/** `sessionStorage` als echter Speicher (wie im Spec der Maske). */
function memorySessionStorage(): Map<string, string> {
  const data = new Map<string, string>()
  const store = window.sessionStorage as unknown as Record<string, jest.Mock>
  store.getItem.mockImplementation((key: string) =>
    data.has(key) ? data.get(key) : null
  )
  store.setItem.mockImplementation((key: string, value: string) => {
    data.set(key, String(value))
  })
  store.removeItem.mockImplementation((key: string) => {
    data.delete(key)
  })
  return data
}

let stored: Map<string, string>

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ONLY_DATE })
  mockCreate.mockReset()
  mockEntry.mockReset()
  mockList.mockReset()
  mockSend.mockReset()
  mockList.mockResolvedValue([])
  stored = memorySessionStorage()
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

function renderAs(props: { inboxId?: number } = {}) {
  return renderWithTheme(
    <WithSession
      value={fakeSession({
        user: {
          id: 7,
          username: 'test.verkauf',
          displayName: 'Test Verkauf',
          role: 'verkauf',
        },
      })}
    >
      <PreorderEntryClient {...props} />
    </WithSession>
  )
}

function adopted(whatsapp: Partial<NonNullable<InboxEntry['whatsapp']>>) {
  return {
    ...inboxEntry(),
    status: 'uebernommen' as const,
    preorderId: 7,
    whatsapp: {
      enabled: true,
      hasChat: true,
      canSend: true,
      reason: null,
      reaction: '✅',
      questionOpen: false,
      replyUnseen: false,
      lastIncomingAt: NOW.toISOString(),
      pending: 0,
      failed: 0,
      ...whatsapp,
    },
  }
}

async function saveIt(user: ReturnType<typeof userEvent.setup>) {
  await waitFor(() =>
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Erika Beispielfrau')
  )
  await user.click(
    screen.getByRole('button', { name: 'Vorbestellung speichern' })
  )
}

describe('Bestätigung an die Kundschaft', () => {
  it('fragt nach dem Speichern mit vorbereitetem Text (Sie-Form, Tag mit Wochentag, Uhrzeit, Positionen) und sendet den bearbeiteten Text', async () => {
    const user = userEvent.setup()
    mockEntry.mockResolvedValueOnce(inboxEntry()).mockResolvedValue(adopted({}))
    mockCreate.mockResolvedValue(
      preorder({
        channel: 'whatsapp',
        pickupDate: '2026-11-14',
        pickupTime: '09:30',
      })
    )
    mockSend.mockResolvedValue(adopted({}))
    renderAs({ inboxId: 5 })
    await saveIt(user)
    const dialog = await screen.findByRole('dialog', {
      name: 'Bestätigung an den Kunden senden?',
    })
    const field = within(dialog).getByLabelText(
      'Text an die Kundschaft'
    ) as HTMLTextAreaElement
    expect(field.value).toContain('Guten Tag')
    expect(field.value).toContain('Bestellung W-7K3F ist bestätigt')
    expect(field.value).toContain('• 2× Kornbrot 500g')
    expect(field.value).toContain('Abholung: Samstag, 14.11., 09:30 Uhr')
    expect(field.value).toContain('Bäckerei Heusser')
    expect(field.value).toMatch(/Wir freuen uns auf Sie/)
    expect(field.value).not.toMatch(/\bdu\b|\bdein/i)
    await user.clear(field)
    await user.type(field, 'Alles klar, bis Samstag!')
    await user.click(within(dialog).getByRole('button', { name: 'Senden' }))
    await waitFor(() =>
      expect(mockSend).toHaveBeenCalledWith(
        5,
        'bestaetigung',
        'Alles klar, bis Samstag!'
      )
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(
      screen.getByText('Die Bestätigung wird an die Kundschaft gesendet.')
    ).toBeVisible()
  })

  it('„Nicht senden“ schließt, ohne etwas zu senden; der Knopf bleibt für später', async () => {
    const user = userEvent.setup()
    mockEntry.mockResolvedValueOnce(inboxEntry()).mockResolvedValue(adopted({}))
    mockCreate.mockResolvedValue(preorder({ channel: 'whatsapp' }))
    renderAs({ inboxId: 5 })
    await saveIt(user)
    const dialog = await screen.findByRole('dialog')
    await user.click(
      within(dialog).getByRole('button', { name: 'Nicht senden' })
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(mockSend).not.toHaveBeenCalled()
    expect(
      screen.getByRole('button', { name: 'Bestätigung an den Kunden senden' })
    ).toBeVisible()
  })

  it('zeigt die Meldung der API (zum Beispiel „keine Links“) im Dialog und sendet nicht doppelt', async () => {
    const user = userEvent.setup()
    mockEntry.mockResolvedValueOnce(inboxEntry()).mockResolvedValue(adopted({}))
    mockCreate.mockResolvedValue(preorder({ channel: 'whatsapp' }))
    mockSend.mockRejectedValue(
      new ApiError(
        'Bitte keine Links oder Web-Adressen; nach einem Punkt bitte ein Leerzeichen.',
        400,
        'link_not_allowed'
      )
    )
    renderAs({ inboxId: 5 })
    await saveIt(user)
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Senden' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Bitte keine Links oder Web-Adressen'
    )
    expect(screen.getByRole('dialog')).toBeVisible() // bleibt offen zum Korrigieren
  })

  it.each([
    ['aus', /ausgeschaltet/],
    ['kein_chat', /vor der Antwort-Funktion/],
    ['chat_inaktiv', /7 Tagen/],
  ] as const)(
    'ohne Versand (%s): kein Dialog, eine Erklärung',
    async (reason, text) => {
      const user = userEvent.setup()
      mockEntry
        .mockResolvedValueOnce(inboxEntry())
        .mockResolvedValue(adopted({ canSend: false, reason }))
      mockCreate.mockResolvedValue(preorder({ channel: 'whatsapp' }))
      renderAs({ inboxId: 5 })
      await saveIt(user)
      const note = await screen.findByTestId('preorder-no-confirmation')
      expect(note).toHaveTextContent(text)
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(
        screen.queryByRole('button', {
          name: 'Bestätigung an den Kunden senden',
        })
      ).toBeNull()
    }
  )

  it('eine Bestellung ohne Eingang (Telefon) fragt nichts', async () => {
    const user = userEvent.setup()
    mockCreate.mockResolvedValue(preorder())
    renderAs()
    await user.type(await screen.findByLabelText(/^Name/), 'Lena Beispiel')
    expect(mockEntry).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
