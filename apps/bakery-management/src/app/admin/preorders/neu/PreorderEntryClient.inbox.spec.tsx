/**
 * TASK-093 (Review): Rückfragen und Verknüpfung - Entwurf nicht still ersetzen,
 * erledigter Eintrag, Einfügen und Eingang zusammen. Erfundene Daten.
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
}))

const mockCreate = createPreorder as jest.MockedFunction<typeof createPreorder>
const mockEntry = getInboxEntry as jest.MockedFunction<typeof getInboxEntry>
const mockList = listInbox as jest.MockedFunction<typeof listInbox>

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

/** Ein angefangener Entwurf von Benutzer 7 (Name und eine Position). */
function seedDraft(extra: Record<string, unknown> = {}) {
  stored.set(
    DRAFT_7,
    JSON.stringify({
      customerName: 'Lena Entwurf',
      customerPhone: '',
      channel: 'telefon',
      pickupPointId: '',
      pickupDate: '2026-11-14',
      pickupTime: '',
      paid: false,
      externalPayment: false,
      note: '',
      lines: [
        {
          key: 'kornbrot-500g|',
          productId: 'kornbrot-500g',
          name: 'Kornbrot 500g',
          variant: '',
          unit: 'Stück',
          unitPrice: 2.5,
          quantity: 1,
        },
      ],
      userId: '7',
      savedAt: NOW.toISOString(),
      requestId: null,
      ...extra,
    })
  )
}

/** Der Dialog blendet aus (Übergang) - erst danach sind die Knöpfe dahinter erreichbar. */
const dialogGone = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

async function pasteOpenAndFill(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    screen.getByRole('button', { name: 'Aus WhatsApp einfügen' })
  )
  await user.click(screen.getByLabelText('WhatsApp-Nachricht'))
  await user.paste(TEXT)
  await user.click(screen.getByRole('button', { name: 'Maske ausfüllen' }))
}

describe('Eingang öffnen über einem angefangenen Entwurf (S4)', () => {
  it('fragt nach, statt den Entwurf still zu ersetzen; „Ersetzen“ belegt vor', async () => {
    const user = userEvent.setup()
    seedDraft()
    mockEntry.mockResolvedValue(inboxEntry())
    renderAs({ inboxId: 5 })

    const dialog = await screen.findByRole('dialog', {
      name: 'Entwurf ersetzen?',
    })
    expect(dialog).toHaveTextContent('Der angefangene Entwurf wird ersetzt.')
    // bis zur Antwort: nichts verändert, nichts überschrieben
    expect(stored.get(DRAFT_7)).toContain('Lena Entwurf')
    await user.click(within(dialog).getByRole('button', { name: 'Ersetzen' }))
    await waitFor(() =>
      expect(screen.getByLabelText(/^Name/)).toHaveValue('Erika Beispielfrau')
    )
    await dialogGone()
    expect(screen.getByTestId('preorder-whatsapp-hints')).toBeVisible()
  })

  it('„Entwurf behalten“: der Entwurf bleibt, der Eintrag bleibt offen, nichts wird verknüpft', async () => {
    const user = userEvent.setup()
    seedDraft()
    mockEntry.mockResolvedValue(inboxEntry())
    mockCreate.mockResolvedValue(preorder())
    renderAs({ inboxId: 5 })
    const dialog = await screen.findByRole('dialog', {
      name: 'Entwurf ersetzen?',
    })
    await user.click(
      within(dialog).getByRole('button', { name: 'Entwurf behalten' })
    )
    await dialogGone()
    await waitFor(() =>
      expect(screen.getByLabelText(/^Name/)).toHaveValue('Lena Entwurf')
    )
    expect(screen.getByTestId('preorder-inbox-kept')).toHaveTextContent(
      'Eintrag im WhatsApp-Eingang bleibt offen'
    )
    expect(screen.queryByTestId('preorder-whatsapp-hints')).toBeNull()
    await user.click(
      screen.getByRole('button', { name: 'Vorbestellung speichern' })
    )
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1))
    expect(mockCreate.mock.calls[0][0]).not.toHaveProperty('inboxId')
  })

  it('ohne angefangenen Entwurf: keine Rückfrage', async () => {
    mockEntry.mockResolvedValue(inboxEntry())
    renderAs({ inboxId: 5 })
    await waitFor(() =>
      expect(screen.getByLabelText(/^Name/)).toHaveValue('Erika Beispielfrau')
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('Einfügen über eine ausgefüllte Maske (S4)', () => {
  it('fragt nach; „Abbrechen“ lässt die Maske, „Ersetzen“ füllt sie', async () => {
    const user = userEvent.setup()
    renderAs()
    await user.type(await screen.findByLabelText(/^Name/), 'Lena Handgetippt')
    await pasteOpenAndFill(user)
    const dialog = await screen.findByRole('dialog', {
      name: 'Entwurf ersetzen?',
    })
    await user.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
    await dialogGone()
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Lena Handgetippt')

    await user.click(screen.getByRole('button', { name: 'Maske ausfüllen' }))
    const again = await screen.findByRole('dialog', {
      name: 'Entwurf ersetzen?',
    })
    await user.click(within(again).getByRole('button', { name: 'Ersetzen' }))
    await dialogGone()
    await waitFor(() =>
      expect(screen.getByLabelText(/^Name/)).toHaveValue('Erika Beispielfrau')
    )
  })
})

describe('Eintrag schon erledigt (S5)', () => {
  it('409 beim Speichern: Hinweis, nichts gespeichert, „Ohne Verknüpfung speichern“ lässt inboxId weg', async () => {
    const user = userEvent.setup()
    mockEntry.mockResolvedValue(inboxEntry())
    mockCreate
      .mockRejectedValueOnce(
        new ApiError('erledigt', 409, 'inbox_already_handled')
      )
      .mockResolvedValueOnce(preorder({ channel: 'whatsapp' }))
    renderAs({ inboxId: 5 })
    await waitFor(() =>
      expect(screen.getByLabelText(/^Name/)).toHaveValue('Erika Beispielfrau')
    )
    await user.click(
      screen.getByRole('button', { name: 'Vorbestellung speichern' })
    )
    const gone = await screen.findByTestId('preorder-inbox-gone')
    expect(gone).toHaveTextContent('schon erledigt')
    expect(gone).toHaveTextContent('Es wurde nichts gespeichert')
    expect(mockCreate.mock.calls[0][0]).toMatchObject({ inboxId: 5 })
    // die Eingaben bleiben
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Erika Beispielfrau')

    await user.click(
      within(gone).getByRole('button', { name: 'Ohne Verknüpfung speichern' })
    )
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(2))
    const second = mockCreate.mock.calls[1][0]
    expect(second).not.toHaveProperty('inboxId')
    expect(second).toMatchObject({
      customerName: 'Erika Beispielfrau',
      channel: 'whatsapp',
    })
    expect(await screen.findByTestId('preorder-saved')).toBeInTheDocument()
  })

  it('wiederhergestellter Entwurf mit erledigtem Eintrag: Verknüpfung fällt mit Hinweis weg', async () => {
    const user = userEvent.setup()
    seedDraft({ inboxId: 5, inboxReference: 'W-7K3F' })
    mockEntry.mockResolvedValue({ ...inboxEntry(), status: 'uebernommen' })
    mockCreate.mockResolvedValue(preorder())
    renderAs()
    expect(
      await screen.findByTestId('preorder-inbox-unlinked')
    ).toHaveTextContent('schon erledigt')
    await user.click(
      screen.getByRole('button', { name: 'Vorbestellung speichern' })
    )
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1))
    expect(mockCreate.mock.calls[0][0]).not.toHaveProperty('inboxId')
  })

  it('wiederhergestellter Entwurf mit offenem Eintrag: Verknüpfung bleibt', async () => {
    const user = userEvent.setup()
    seedDraft({ inboxId: 5, inboxReference: 'W-7K3F' })
    mockEntry.mockResolvedValue(inboxEntry())
    mockCreate.mockResolvedValue(preorder())
    renderAs()
    await screen.findByTestId('preorder-draft-restored')
    await waitFor(() => expect(mockEntry).toHaveBeenCalledWith(5))
    expect(screen.queryByTestId('preorder-inbox-unlinked')).toBeNull()
    await user.click(
      screen.getByRole('button', { name: 'Vorbestellung speichern' })
    )
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1))
    expect(mockCreate.mock.calls[0][0]).toMatchObject({ inboxId: 5 })
  })
})

describe('Einfügen und Eingang zusammen (S6)', () => {
  it('liegt dieselbe Bestell-Nr. offen im Eingang: wird verknüpft und der Eintrag beim Speichern übernommen', async () => {
    const user = userEvent.setup()
    mockList.mockResolvedValue([inboxEntry()])
    mockCreate.mockResolvedValue(preorder({ channel: 'whatsapp' }))
    renderAs()
    await screen.findByLabelText(/^Name/)
    await pasteOpenAndFill(user)
    const hints = await screen.findByTestId('preorder-whatsapp-hints')
    expect(hints).toHaveTextContent(
      'Diese Bestellung liegt auch im WhatsApp-Eingang'
    )
    expect(mockList).toHaveBeenCalledWith('neu')
    // Telefon des Eintrags kommt mit
    expect(screen.getByLabelText(/^Telefon/)).toHaveValue('+4915100000000')
    await user.click(
      screen.getByRole('button', { name: 'Vorbestellung speichern' })
    )
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1))
    expect(mockCreate.mock.calls[0][0]).toMatchObject({ inboxId: 5 })
  })

  it('Einfügen bei geöffnetem Eintrag derselben Bestellung: Verknüpfung bleibt (nach der Rückfrage)', async () => {
    const user = userEvent.setup()
    mockEntry.mockResolvedValue(inboxEntry())
    mockCreate.mockResolvedValue(preorder())
    renderAs({ inboxId: 5 })
    await waitFor(() =>
      expect(screen.getByLabelText(/^Name/)).toHaveValue('Erika Beispielfrau')
    )
    await pasteOpenAndFill(user)
    const dialog = await screen.findByRole('dialog', {
      name: 'Entwurf ersetzen?',
    })
    await user.click(within(dialog).getByRole('button', { name: 'Ersetzen' }))
    await dialogGone()
    // ohne neue Abfrage: es ist dieselbe Bestell-Nr.
    expect(mockList).not.toHaveBeenCalled()
    await user.click(
      screen.getByRole('button', { name: 'Vorbestellung speichern' })
    )
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1))
    expect(mockCreate.mock.calls[0][0]).toMatchObject({ inboxId: 5 })
  })

  it('Einfügen einer anderen Bestellung bei geöffnetem Eintrag: Verknüpfung wird gelöst, mit Hinweis', async () => {
    const user = userEvent.setup()
    mockEntry.mockResolvedValue(inboxEntry())
    mockCreate.mockResolvedValue(preorder())
    renderAs({ inboxId: 5 })
    await waitFor(() =>
      expect(screen.getByLabelText(/^Name/)).toHaveValue('Erika Beispielfrau')
    )
    await user.click(
      screen.getByRole('button', { name: 'Aus WhatsApp einfügen' })
    )
    await user.click(screen.getByLabelText('WhatsApp-Nachricht'))
    await user.paste(TEXT.replace('W-7K3F', 'W-9ZZZ'))
    await user.click(screen.getByRole('button', { name: 'Maske ausfüllen' }))
    const dialog = await screen.findByRole('dialog', {
      name: 'Entwurf ersetzen?',
    })
    await user.click(within(dialog).getByRole('button', { name: 'Ersetzen' }))
    await dialogGone()
    const hints = await screen.findByTestId('preorder-whatsapp-hints')
    await waitFor(() =>
      expect(hints).toHaveTextContent(
        'Die Verknüpfung mit W-7K3F im WhatsApp-Eingang wurde gelöst'
      )
    )
    await user.click(
      screen.getByRole('button', { name: 'Vorbestellung speichern' })
    )
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1))
    expect(mockCreate.mock.calls[0][0]).not.toHaveProperty('inboxId')
  })
})
