import React from 'react'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { renderWithTheme } from '@bakery/shared/test-utils'
import { apiClient } from '@bakery/shared/data-access'
import HeuteClient from './HeuteClient'
import {
  DELTAS_PENDING_MAX_RELOADS,
  DELTAS_PENDING_RELOAD_MS,
} from '../../lib/backzettelApi'
import * as pilotMode from '../../lib/pilotMode'
import { isPathAllowedForRole } from '../../lib/roles'
import { fakeSession, WithSession } from '../../lib/testing/fakeSession'

jest.mock('@bakery/shared/data-access', () => ({
  ...jest.requireActual('@bakery/shared/data-access'),
  apiClient: { get: jest.fn() },
}))

const mockGet = jest.mocked(apiClient.get)
const syntheticReport = {
  date: '2026-01-05',
  weekday: 'Montag',
  revenue: 150,
  receiptCount: 10,
  avgReceipt: 15,
  cashShare: 35,
  cardShare: 65,
}

const backzettel = 'Backzettel morgen'
const backzettelUrl = '/api/backzettel/2026-01-07'
const preorders = 'Vorbestellungen heute'
const inbox = 'WhatsApp-Eingang'
const shopCards = [backzettel, preorders, inbox, 'Backschrank', 'Rest am Abend']
const ownerCards = [...shopCards, 'Kasse', 'Rest & Abgleich']

/** Offene Einträge des WhatsApp-Eingangs (nur die Anzahl zählt). */
let openInbox: unknown[] = []
/** Antworten zu übernommenen Einträgen (TASK-094). */
let inboxReplies: unknown[] = []
/** Antwort von `/api/extern-sync/status` (TASK-111); Standard: Abgleich aus. */
let externSync: unknown = { aktiv: false }

function renderHeute(
  overrides: Parameters<typeof fakeSession>[0],
  latestReport: React.ComponentProps<typeof HeuteClient>['latestReport'] = null,
  reportsAvailable = true
) {
  const session = fakeSession(overrides)
  return renderWithTheme(
    <WithSession value={session}>
      <HeuteClient
        latestReport={latestReport}
        reportsAvailable={reportsAvailable}
      />
    </WithSession>
  )
}

function card(name: string) {
  return within(screen.getByRole('region', { name }))
}

const answer = (data: unknown) => ({ success: true, data: data as never })

function loadFixture(url: string) {
  if (url.startsWith('/api/backzettel/')) return answer({ status: 'draft' })
  if (url.startsWith('/api/preorders/day')) {
    return answer({ summary: { count: 0 }, preorders: [] })
  }
  if (url === '/api/eingang?status=neu') return answer(openInbox)
  if (url === '/api/eingang/antworten') return answer(inboxReplies)
  if (url === '/api/extern-sync/status') return answer(externSync)
  if (url === '/api/partners') return answer([])
  if (url === '/api/rest')
    return answer({ status: 'ok', summary: { countedRows: 0, rows: 4 } })
  if (url === '/api/products') return answer([{}, {}])
  if (url === '/api/finance/transactions/without-receipt') {
    return answer({ available: false, transactions: [] })
  }
  if (url === '/api/finance/targets/status')
    return answer({
      status: 'no-target',
      reason: 'Keine Zielwerte hinterlegt.',
    })
  throw new Error(`Unerwarteter Abruf: ${url}`)
}

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2026, 0, 6, 12) })
  openInbox = []
  inboxReplies = []
  externSync = { aktiv: false }
  mockGet.mockReset().mockImplementation(async (url) => loadFixture(url))
})
afterEach(() => {
  jest.useRealTimers()
})

it.each([
  {
    role: 'inhaber',
    sessionKind: 'personal',
    expected: [...ownerCards, 'Belege'],
  },
  { role: 'inhaber', sessionKind: 'station', expected: ownerCards },
  { role: 'verkauf', sessionKind: 'station', expected: shopCards },
  { role: 'backstube', sessionKind: 'station', expected: [backzettel] },
  { role: 'backstubenleiter', sessionKind: 'personal', expected: [backzettel] },
] as const)(
  'zeigt $role ($sessionKind) nur passende Karten und Aktionen',
  async ({ role, sessionKind, expected }) => {
    renderHeute({ role, sessionKind }, syntheticReport)
    expect(
      screen.getByRole('heading', { name: 'Heute', level: 1 })
    ).toBeVisible()
    expect(screen.getByText('Dienstag, 6. Januar 2026')).toBeVisible()
    expect(
      screen
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent)
    ).toEqual(expected)
    expect(
      card(backzettel).getByRole('link', {
        name: role === 'verkauf' ? 'Ansehen' : 'Planen/Freigeben',
      })
    ).toHaveAttribute('href', '/admin/backzettel/2026-01-07')
    expect(
      screen.queryByText(/Dashboard|Schnellzugriff/)
    ).not.toBeInTheDocument()
    await screen.findByText('Noch nicht freigegeben.')
    const personalOwner = role === 'inhaber' && sessionKind === 'personal'
    if (personalOwner) {
      await screen.findByText(/Kein Tagesziel verfügbar/)
      expect(
        card('Belege').getByRole('link', { name: 'Beleg fotografieren' })
      ).toHaveAttribute('href', '/admin/finance/belege?foto=1')
    } else {
      expect(
        screen.queryByRole('heading', { name: 'Tagesziel' })
      ).not.toBeInTheDocument()
      expect(
        screen.queryByRole('link', { name: 'Beleg fotografieren' })
      ).not.toBeInTheDocument()
      expect(
        mockGet.mock.calls.some(([url]) => url.startsWith('/api/finance/'))
      ).toBe(false)
    }
    for (const link of screen.getAllByRole('link')) {
      const href = link.getAttribute('href') ?? ''
      expect(isPathAllowedForRole(href, role, sessionKind)).toBe(true)
      expect(pilotMode.isPilotPathAllowed(href, true)).toBe(true)
    }
  }
)

it.each([{ role: 'fahrer' as const }, {}])(
  'lädt ohne Zugriff auf Heute keine Karten (%j)',
  (session) => {
    const { container } = renderHeute(session, syntheticReport)
    expect(container).toBeEmptyDOMElement()
    expect(mockGet).not.toHaveBeenCalled()
  }
)

it('blendet im Pilotbetrieb gesperrte Karten und Unteraktionen aus', async () => {
  const original = pilotMode.isPilotPathAllowed
  const hidden = [
    '/admin/finance/tagesziel',
    '/admin/partners',
    '/admin/reports/2026-01-05',
  ]
  const pilot = jest
    .spyOn(pilotMode, 'isPilotPathAllowed')
    .mockImplementation(
      (href) => !hidden.includes(href) && original(href, true)
    )
  try {
    renderHeute({ role: 'inhaber' }, syntheticReport)
    expect(
      screen.queryByRole('heading', { name: 'Backschrank' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'Tagesziel' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'Tagesbericht öffnen' })
    ).not.toBeInTheDocument()
    expect(
      card('Kasse').getByRole('link', { name: 'Kasse öffnen' })
    ).toHaveAttribute('href', '/admin/reports')
    await card(backzettel).findByText('Noch nicht freigegeben.')
    expect(
      mockGet.mock.calls.some(
        ([url]) =>
          url === '/api/partners' || url === '/api/finance/targets/status'
      )
    ).toBe(false)
  } finally {
    pilot.mockRestore()
  }
})

it('zeigt Kassentag, Nachträge, Abholungen, letzten Besuch, Zählung und offene Belege aus den Quellen', async () => {
  mockGet.mockImplementation(async (url) => {
    if (url.startsWith('/api/backzettel/')) {
      return answer({
        status: 'confirmed',
        deltasPending: false,
        deltas: [{ acknowledgedAt: null }, { acknowledgedAt: '2026-01-06' }],
      })
    }
    if (url.startsWith('/api/preorders/day')) {
      return answer({
        summary: { count: 4, unpaidTotal: 12, handedOverUnpaidTotal: 4 },
        preorders: [
          { status: 'offen' },
          { status: 'bereit', notCollected: true },
          { status: 'abgeholt' },
          { status: 'bereit', anonymizedAt: '2026-01-06' },
          { status: 'storniert' },
        ],
      })
    }
    if (url === '/api/partners') return answer([{ id: 1 }])
    if (url.startsWith('/api/partners/1/visits?')) {
      return answer([
        { businessDate: '2026-01-03' },
        { businessDate: '2026-01-05' },
      ])
    }
    if (url === '/api/rest')
      return answer({ status: 'ok', summary: { countedRows: 2, rows: 2 } })
    if (url === '/api/finance/transactions/without-receipt') {
      return answer({ available: true, transactions: [{ id: 'beispiel-1' }] })
    }
    return loadFixture(url)
  })
  renderHeute({ role: 'inhaber' }, syntheticReport)
  expect(card('Kasse').getByText('Stand: Montag, 05.01.2026')).toBeVisible()
  expect(
    card('Kasse').getByRole('link', { name: 'Tagesbericht öffnen' })
  ).toHaveAttribute('href', '/admin/reports/2026-01-05')
  expect(
    await card(backzettel).findByText('2 seit Freigabe, davon 1 offen')
  ).toBeVisible()
  expect(await card(preorders).findByText('Noch abzuholen')).toBeVisible()
  expect(card(preorders).getByText('4', { selector: 'dd' })).toBeVisible()
  expect(card(preorders).getByText('1', { selector: 'dd' })).toBeVisible()
  expect(card(preorders).getByText(/12,00/)).toBeVisible()
  expect(
    card(preorders).getByText(/Zusätzlich ohne Zahlung übergeben/)
  ).toBeVisible()
  expect(
    card(preorders).getByRole('link', { name: 'Abholliste' })
  ).toHaveAttribute('href', '/admin/preorders/abholliste?date=2026-01-06')
  expect(
    await card('Backschrank').findByText('Letzter Besuch: 05.01.2026')
  ).toBeVisible()
  expect(mockGet).toHaveBeenCalledWith(
    '/api/partners/1/visits?from=2025-11-07&to=2026-01-06'
  )
  expect(await card('Rest am Abend').findByText('Heute gezählt.')).toBeVisible()
  expect(
    await card('Belege').findByText('Ausgaben ohne Beleg in diesem Monat')
  ).toBeVisible()
  expect(mockGet).toHaveBeenCalledWith(
    '/api/finance/transactions/without-receipt',
    { monat: '2026-01' }
  )
  expect(await screen.findByText('API erreichbar · 2 Produkte')).toBeVisible()
})

it('zeigt Nachträge bei fehlenden Stammdaten als offen und lädt sie nicht erneut', async () => {
  mockGet.mockResolvedValueOnce(
    answer({ status: 'confirmed', deltasPending: null, deltas: [] })
  )
  renderHeute({ role: 'backstube' })
  expect(
    await card(backzettel).findByText('Offen – die Stammdaten fehlen.')
  ).toBeVisible()
  expect(card(backzettel).queryByText('Keine erfasst')).not.toBeInTheDocument()

  await act(async () => {
    jest.advanceTimersByTime(DELTAS_PENDING_RELOAD_MS * 2)
  })
  expect(mockGet.mock.calls).toEqual([[backzettelUrl]])
})

it('lädt ausstehende Nachträge nach und beendet den Abruf, sobald sie erfasst sind', async () => {
  mockGet
    .mockResolvedValueOnce(
      answer({ status: 'confirmed', deltasPending: true, deltas: [] })
    )
    .mockResolvedValueOnce(
      answer({
        status: 'confirmed',
        deltasPending: false,
        deltas: [{ acknowledgedAt: null }],
      })
    )
  renderHeute({ role: 'backstube' })
  expect(
    await card(backzettel).findByText('Nachträge werden noch ermittelt.')
  ).toBeVisible()
  expect(mockGet.mock.calls).toEqual([[backzettelUrl]])

  await act(async () => {
    jest.advanceTimersByTime(DELTAS_PENDING_RELOAD_MS)
  })
  expect(
    card(backzettel).getByText('1 seit Freigabe, davon 1 offen')
  ).toBeVisible()

  await act(async () => {
    jest.advanceTimersByTime(DELTAS_PENDING_RELOAD_MS * 3)
  })
  expect(mockGet.mock.calls).toEqual([[backzettelUrl], [backzettelUrl]])
})

it('begrenzt das Nachladen und lässt ausstehende Nachträge offen', async () => {
  mockGet.mockResolvedValue(
    answer({ status: 'confirmed', deltasPending: true, deltas: [] })
  )
  renderHeute({ role: 'backstube' })
  await card(backzettel).findByText('Nachträge werden noch ermittelt.')

  for (let count = 0; count < DELTAS_PENDING_MAX_RELOADS; count++) {
    await act(async () => {
      jest.advanceTimersByTime(DELTAS_PENDING_RELOAD_MS)
    })
    if (count > 0) {
      expect(mockGet).toHaveBeenCalledTimes(count + 1)
      await act(async () => {
        jest.advanceTimersByTime(DELTAS_PENDING_RELOAD_MS)
      })
    }
    expect(mockGet).toHaveBeenCalledTimes(count + 2)
  }
  expect(
    card(backzettel).getByText(
      'Offen – Nachträge noch nicht vollständig ermittelt.'
    )
  ).toBeVisible()
  await act(async () => {
    jest.advanceTimersByTime(DELTAS_PENDING_RELOAD_MS * 3)
  })
  expect(mockGet).toHaveBeenCalledTimes(DELTAS_PENDING_MAX_RELOADS + 1)
})

it('fragt je Partner nur die letzten 60 Tage ab und zeigt einen leeren Zeitraum an', async () => {
  const range = 'from=2025-11-07&to=2026-01-06'
  mockGet.mockImplementation(async (url) => {
    if (url === '/api/partners') return answer([{ id: 1 }, { id: 2 }])
    if (url === `/api/partners/1/visits?${range}`) return answer([])
    if (url === `/api/partners/2/visits?${range}`) return answer([])
    return loadFixture(url)
  })
  renderHeute({ role: 'verkauf', sessionKind: 'station' })
  expect(
    await card('Backschrank').findByText('Kein Besuch in den letzten 60 Tagen.')
  ).toBeVisible()
  expect(mockGet.mock.calls.filter(([url]) => url.includes('/visits'))).toEqual(
    [[`/api/partners/1/visits?${range}`], [`/api/partners/2/visits?${range}`]]
  )
})

it('zeigt fehlende Daten als Hinweis und wiederholt nur die fehlgeschlagene Karte', async () => {
  let preorderFailed = true
  mockGet.mockImplementation(async (url) => {
    if (url.startsWith('/api/preorders/day') && preorderFailed) {
      preorderFailed = false
      throw new Error('Failed to fetch')
    }
    if (url === '/api/products') return answer([])
    if (url.startsWith('/api/backzettel/'))
      return answer({ status: 'no-config' })
    return loadFixture(url)
  })
  renderHeute({ role: 'inhaber' })
  expect(
    await card(backzettel).findByText('Offen – die Stammdaten fehlen.')
  ).toBeVisible()
  expect(
    await card('Rest am Abend').findByText(
      'Heute noch keine Zählung gespeichert.'
    )
  ).toBeVisible()
  expect(
    await card('Backschrank').findByText('Kein Besuch in den letzten 60 Tagen.')
  ).toBeVisible()
  expect(
    await card('Belege').findByText(
      'Für diesen Monat sind keine Bankbuchungen verfügbar.'
    )
  ).toBeVisible()
  expect(card('Kasse').getByText('Noch kein Kassenbericht.')).toBeVisible()
  expect(
    await screen.findByText('API erreichbar · Kein Sortiment verfügbar')
  ).toBeVisible()
  expect(await card(preorders).findByText('Nicht geladen.')).toBeVisible()
  const requestCount = mockGet.mock.calls.length
  fireEvent.click(
    card(preorders).getByRole('button', { name: 'Erneut versuchen' })
  )
  expect(
    await card(preorders).findByText('Keine Vorbestellungen für heute.')
  ).toBeVisible()
  expect(mockGet.mock.calls.slice(requestCount)).toEqual([
    ['/api/preorders/day?date=2026-01-06'],
  ])
})

it('zeigt auf der Kachel „WhatsApp-Eingang“, wie viele Bestellungen offen sind', async () => {
  openInbox = [{ id: 1 }, { id: 2 }, { id: 3 }]
  renderHeute({ role: 'verkauf', sessionKind: 'station' }, syntheticReport)
  expect(await screen.findByText('3 neu')).toBeVisible()
  expect(
    card(inbox).getByRole('link', { name: 'Eingang öffnen' })
  ).toHaveAttribute('href', '/admin/preorders/eingang')
})

it('zeigt auf der Kachel „Antwort da“, auch für übernommene Bestellungen', async () => {
  openInbox = [{ id: 1, whatsapp: { replyUnseen: true } }, { id: 2 }]
  inboxReplies = [{ id: 9 }]
  renderHeute({ role: 'verkauf', sessionKind: 'station' }, syntheticReport)
  expect(await screen.findByText('2 neu · 2 Antworten da')).toBeVisible()
})

it('zeigt „Nichts offen.“, wenn der Eingang leer ist', async () => {
  renderHeute({ role: 'verkauf', sessionKind: 'station' }, syntheticReport)
  expect(await screen.findByText('Nichts offen.')).toBeVisible()
})

describe('Hinweis zum Abgleich mit dem öffentlichen Server (TASK-111)', () => {
  const hinweis =
    'Online-Bestellungen kommen gerade nicht an (letzter Abgleich 11:40).'

  it('zeigt bei gestörtem Abgleich den Hinweis (Inhaber und Verkauf)', async () => {
    externSync = { aktiv: true, laeuft: true, gestoert: true, hinweis }
    for (const role of ['inhaber', 'verkauf'] as const) {
      const { unmount } = renderHeute({ role, sessionKind: 'station' })
      expect(await screen.findByText(hinweis)).toBeVisible()
      unmount()
    }
  })

  it('bleibt still: Abgleich aus, in Ordnung, Fehler beim Laden, Backstube', async () => {
    for (const antwort of [
      { aktiv: false },
      { aktiv: true, laeuft: true, gestoert: false, hinweis: null },
    ]) {
      externSync = antwort
      const { unmount } = renderHeute({
        role: 'inhaber',
        sessionKind: 'station',
      })
      await screen.findByText(/API erreichbar/)
      expect(screen.queryByTestId('extern-sync-hinweis')).toBeNull()
      unmount()
    }
    mockGet.mockImplementation(async (url) => {
      if (url === '/api/extern-sync/status') throw new Error('kaputt')
      return loadFixture(url)
    })
    const kaputt = renderHeute({ role: 'inhaber', sessionKind: 'station' })
    await screen.findByText(/API erreichbar/)
    expect(screen.queryByTestId('extern-sync-hinweis')).toBeNull()
    kaputt.unmount()
    externSync = { aktiv: true, gestoert: true, hinweis }
    mockGet.mockClear().mockImplementation(async (url) => loadFixture(url))
    renderHeute({ role: 'backstube', sessionKind: 'station' })
    expect(mockGet).not.toHaveBeenCalledWith('/api/extern-sync/status')
  })
})
