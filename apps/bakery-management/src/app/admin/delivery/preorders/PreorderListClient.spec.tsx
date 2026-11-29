import React from 'react'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithTheme } from '@bakery/shared/test-utils'
import PreorderListClient from './PreorderListClient'
import {
  cancelPreorder,
  fetchPickupPoints,
  fetchPreorderDay,
} from '../../../../lib/preordersApi'
import { preorder } from '../../../../lib/testing/preorderFixtures'
import { WithSession, fakeSession } from '../../../../lib/testing/fakeSession'
import type { PilotRole } from '../../../../lib/roles'
import type {
  PickupPoint,
  Preorder,
  PreorderDay,
} from '../../../../lib/preordersTypes'

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    prefetch: jest.fn(),
    refresh: jest.fn(),
  }),
  usePathname: () => '/admin/delivery/preorders',
}))

jest.mock('../../../../lib/preordersApi', () => ({
  ...jest.requireActual('../../../../lib/preordersApi'),
  fetchPickupPoints: jest.fn(),
  fetchPreorderDay: jest.fn(),
  cancelPreorder: jest.fn(),
}))

const mockFetchPickupPoints = fetchPickupPoints as jest.MockedFunction<
  typeof fetchPickupPoints
>
const mockDay = fetchPreorderDay as jest.MockedFunction<typeof fetchPreorderDay>
const mockCancel = cancelPreorder as jest.MockedFunction<typeof cancelPreorder>

/** Der 12.09.2026 ist ein Samstag - der Liefertag nach Mörsbach. */
const DATE = '2026-09-12'

const POINT: PickupPoint = {
  id: 'kindergarten-moersbach',
  name: 'Kindergarten Mörsbach',
  // Die Adresse ist hier bewusst leer.
  street: '',
  zip: '',
  city: 'Zweibrücken-Mörsbach',
  weekday: 6,
  window: '09:00-09:30',
  orderDeadline: { weekday: 5, time: '12:00' },
  notes: null,
  active: true,
}

const kita = (overrides: Partial<Preorder>): Preorder =>
  preorder({
    channel: 'sammelstelle',
    pickupDate: DATE,
    pickupTime: null,
    pickupPointId: POINT.id,
    pickupPoint: { id: POINT.id, name: POINT.name, window: POINT.window },
    items: [
      {
        productId: 'mustersemmel',
        name: 'Mustersemmel',
        variant: 'nuss',
        unit: 'Stück',
        unitPrice: 0.6,
        quantity: 2,
        lineTotal: 1.2,
      },
    ],
    total: 1.2,
    ...overrides,
  })

const OPEN = kita({
  id: 1,
  code: 'MO-2026-09-12-01',
  customerName: 'Testkundschaft A',
  updatedAt: '2026-09-10T08:00:00.000Z',
})
const LATE = kita({
  id: 2,
  code: 'MO-2026-09-12-02',
  customerName: 'Testkundschaft B',
  customerPhone: null,
  afterDeadline: true,
})
const CANCELLED = kita({
  id: 3,
  code: 'MO-2026-09-12-03',
  customerName: 'Testkundschaft C',
  status: 'storniert',
})
const HANDED_OVER = kita({
  id: 4,
  code: 'MO-2026-09-12-04',
  customerName: 'Testkundschaft D',
  status: 'abgeholt',
  paid: true,
})

function dayWith(
  preorders: Preorder[],
  overrides: Partial<PreorderDay> = {}
): PreorderDay {
  return {
    date: DATE,
    pickupPointId: POINT.id,
    summary: {
      count: 2,
      total: 16.4,
      byStatus: { offen: 2, bereit: 0, abgeholt: 0, storniert: 1 },
      notCollected: 0,
      paid: 0,
      unpaidTotal: 16.4,
      byChannel: { sammelstelle: 2 },
    },
    sums: [],
    // Freitag, 11.09.2026, 12:00 Uhr - vom Server gerechnet.
    pickupPoints: [
      { ...POINT, deadline: '2026-09-11T10:00:00.000Z', preorderCount: 2 },
    ],
    preorders,
    ...overrides,
  }
}

function renderAs(
  role: PilotRole = 'verkauf',
  props: { initialDate?: string } = { initialDate: DATE }
) {
  return renderWithTheme(
    <WithSession value={fakeSession({ role })}>
      <PreorderListClient {...props} />
    </WithSession>
  )
}

describe('PreorderListClient (Mörsbach, P2 auf /api/preorders)', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockFetchPickupPoints.mockResolvedValue([POINT])
    mockDay.mockResolvedValue(dayWith([OPEN, LATE, CANCELLED]))
  })

  it('lädt den Liefertag der Sammelstelle mit einer Anfrage und zeigt Sorten', async () => {
    renderAs()

    // Titel = die Sammelstelle, nicht „Vorbestellungen“ wie /admin/preorders
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Sammelstelle Kindergarten Mörsbach',
      })
    ).toBeInTheDocument()
    expect(await screen.findByText('MO-2026-09-12-01')).toBeInTheDocument()
    expect(mockDay).toHaveBeenCalledWith(DATE, POINT.id)
    expect(screen.getByText('Testkundschaft A')).toBeInTheDocument()
    expect(screen.getAllByText('2 × Mustersemmel (Nuss)')).toHaveLength(3)
    // Gesamtsumme des Tages vom Server.
    expect(screen.getAllByText('16,40 €').length).toBeGreaterThan(0)
    // Offen + Bereit heißt wie in der Abholliste „Warten noch“ (W4-verify r4).
    expect(screen.getByText('Warten noch')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Abholliste' })).toHaveAttribute(
      'href',
      `/admin/preorders/abholliste?date=${DATE}&point=${POINT.id}`
    )
    expect(
      screen.getByRole('link', { name: 'Vorbestellung erfassen' })
    ).toHaveAttribute(
      'href',
      `/admin/delivery/preorders/new?date=${DATE}&pickupPointId=${POINT.id}`
    )
  })

  it('zeigt beim langsamen Laden „wird geladen“ statt einer leeren Fläche (UI-Runde 2)', async () => {
    let resolvePoints: (points: PickupPoint[]) => void = () => undefined
    mockFetchPickupPoints.mockReturnValue(
      new Promise<PickupPoint[]>((resolve) => {
        resolvePoints = resolve
      })
    )
    let resolveDay: (day: PreorderDay) => void = () => undefined
    mockDay.mockReturnValue(
      new Promise<PreorderDay>((resolve) => {
        resolveDay = resolve
      })
    )
    renderAs()

    // Erste Anfrage (Sammelstellen): Titel wie der Menüpunkt, ein
    // Ladehinweis - und noch kein Tagwähler, der danach verrutscht.
    expect(
      screen.getByRole('heading', { level: 1, name: 'Sammelstelle Mörsbach' })
    ).toBeInTheDocument()
    expect(screen.getByText('Sammelstelle wird geladen …')).toBeInTheDocument()
    expect(screen.queryByLabelText('Liefertag')).not.toBeInTheDocument()

    // Zweite Anfrage (Tag): Tagwähler steht, die Liste lädt sichtbar.
    resolvePoints([POINT])
    expect(
      await screen.findByText('Vorbestellungen werden geladen …')
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Liefertag')).toBeInTheDocument()
    expect(
      screen.queryByText(/noch nichts vorbestellt/)
    ).not.toBeInTheDocument()

    resolveDay(dayWith([OPEN]))
    expect(await screen.findByText('MO-2026-09-12-01')).toBeInTheDocument()
  })

  it('warnt sichtbar, solange die Adresse der Sammelstelle fehlt', async () => {
    renderAs()
    expect(
      await screen.findByText(/noch keine Straße hinterlegt/)
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Adresse nachtragen' })
    ).toHaveAttribute(
      'href',
      `/admin/delivery/preorders/lieferstelle?pickupPointId=${POINT.id}`
    )
  })

  it('öffnet die Sammelstelle aus der URL und hält Tag und Ort in der URL', async () => {
    // Regression: nach dem Speichern für die zweite Sammelstelle zeigte die
    // Liste die erste, „Sammelstelle bearbeiten“ öffnete die erste, und ein
    // Neuladen zeigte wieder „gespeichert“.
    const SECOND: PickupPoint = {
      ...POINT,
      id: 'gemeindehaus-test',
      name: 'Gemeindehaus Test',
    }
    mockFetchPickupPoints.mockResolvedValue([POINT, SECOND])
    window.history.replaceState(
      null,
      '',
      `/admin/delivery/preorders?date=${DATE}&point=${SECOND.id}&saved=1`
    )
    renderWithTheme(
      <WithSession value={fakeSession({ role: 'inhaber' })}>
        <PreorderListClient
          initialDate={DATE}
          initialPointId={SECOND.id}
          saved
        />
      </WithSession>
    )
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Sammelstelle Gemeindehaus Test',
      })
    ).toBeInTheDocument()
    await waitFor(() => expect(mockDay).toHaveBeenCalledWith(DATE, SECOND.id))
    expect(mockDay).not.toHaveBeenCalledWith(DATE, POINT.id)
    expect(
      screen.getByRole('link', { name: 'Sammelstelle bearbeiten' })
    ).toHaveAttribute(
      'href',
      `/admin/delivery/preorders/lieferstelle?pickupPointId=${SECOND.id}`
    )
    // `saved=1` fällt aus der URL, Tag und Ort bleiben
    expect(`${window.location.pathname}${window.location.search}`).toBe(
      `/admin/delivery/preorders?date=${DATE}&point=${SECOND.id}`
    )
  })

  it('öffnet ohne `?point=` Mörsbach, auch wenn die API eine andere Stelle zuerst nennt (UI-Runde 1)', async () => {
    // Alphabetisch zuerst, übergibt später - vorher landete der Menüpunkt
    // „Sammelstelle Mörsbach“ hier.
    const OBERDORF: PickupPoint = {
      ...POINT,
      id: 'gemeindehaus-oberdorf',
      name: 'Gemeindehaus Oberdorf',
      window: '10:00-10:30',
    }
    mockFetchPickupPoints.mockResolvedValue([OBERDORF, POINT])
    renderAs()
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Sammelstelle Kindergarten Mörsbach',
      })
    ).toBeInTheDocument()
    await waitFor(() => expect(mockDay).toHaveBeenCalledWith(DATE, POINT.id))
    expect(mockDay).not.toHaveBeenCalledWith(DATE, OBERDORF.id)
  })

  it('nennt den Bestellschluss und markiert danach erfasste Bestellungen', async () => {
    renderAs()
    expect(
      await screen.findByText(/^Bestellschluss(:| war)/)
    ).toBeInTheDocument()
    expect(screen.getByText('Nach Bestellschluss')).toBeInTheDocument()
  })

  // Der Bestellschluss kommt mit dem Tag, nicht aus einer vorhandenen
  // Bestellung - sonst fehlte er, solange noch nichts erfasst ist.
  it('nennt den Bestellschluss auch an einem Tag ohne Vorbestellung', async () => {
    jest.useFakeTimers()
    // Samstagmorgen: der Bestellschluss war am Freitag um 12 Uhr.
    jest.setSystemTime(new Date(2026, 8, 12, 9, 0, 0))
    try {
      mockDay.mockResolvedValue(dayWith([]))
      renderAs()
      expect(
        await screen.findByText(/^Bestellschluss war Freitag, 11\.09\.2026/)
      ).toBeInTheDocument()
    } finally {
      jest.useRealTimers()
    }
  })

  // Die Ware ist raus und das Geld kassiert: ein Storno löschte den Beleg.
  it('bietet für eine übergebene Bestellung kein Stornieren an', async () => {
    mockDay.mockResolvedValue(dayWith([OPEN, HANDED_OVER]))
    renderAs()
    expect(await screen.findByText('Testkundschaft D')).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: 'Vorbestellung MO-2026-09-12-04 stornieren',
      })
    ).toBeDisabled()
    expect(
      screen.getByRole('button', {
        name: 'Vorbestellung MO-2026-09-12-01 stornieren',
      })
    ).toBeEnabled()
  })

  it('zeigt stornierte Bestellungen weiterhin an - durchgestrichen', async () => {
    renderAs()
    expect(await screen.findByText('Testkundschaft C')).toBeInTheDocument()
    expect(screen.getByText('Storniert')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', {
        name: 'Vorbestellung MO-2026-09-12-03 stornieren',
      })
    ).not.toBeInTheDocument()
  })

  it('storniert erst nach Rückfrage, mit der geladenen Fassung, und lädt neu', async () => {
    const user = userEvent.setup()
    mockCancel.mockResolvedValue({ ...OPEN, status: 'storniert' })
    renderAs()

    await user.click(
      await screen.findByRole('button', {
        name: 'Vorbestellung MO-2026-09-12-01 stornieren',
      })
    )
    expect(
      await screen.findByRole('heading', { name: 'Vorbestellung stornieren?' })
    ).toBeInTheDocument()
    expect(mockCancel).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Stornieren' }))
    await waitFor(() =>
      expect(mockCancel).toHaveBeenCalledWith(1, '2026-09-10T08:00:00.000Z')
    )
    await waitFor(() => expect(mockDay).toHaveBeenCalledTimes(2))
  })

  it('anderes Gerät war schneller: storniert nichts und sagt es', async () => {
    const user = userEvent.setup()
    mockCancel.mockRejectedValue(
      Object.assign(new Error('Inzwischen übergeben.'), {
        code: 'stale_preorder',
      })
    )
    renderAs()
    await user.click(
      await screen.findByRole('button', {
        name: 'Vorbestellung MO-2026-09-12-01 stornieren',
      })
    )
    await user.click(screen.getByRole('button', { name: 'Stornieren' }))
    expect(
      await screen.findByText(/MO-2026-09-12-01: Inzwischen übergeben\./)
    ).toBeInTheDocument()
  })

  it('Fahrer sehen die Liste, erfassen und stornieren aber nicht', async () => {
    renderAs('fahrer')
    expect(await screen.findByText('Testkundschaft A')).toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'Vorbestellung erfassen' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: /Sammelstelle (ansehen|bearbeiten)/ })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /stornieren$/ })
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('link', {
        name: 'Vorbestellung MO-2026-09-12-01 ansehen',
      })
    ).toHaveAttribute('href', '/admin/delivery/preorders/1')
    // Nur-Lesen: kein Stift-Symbol (UI-Runde 1).
    expect(screen.queryByTestId('EditIcon')).not.toBeInTheDocument()
    // Die Lieferstelle ist für Fahrer gesperrt - auch nicht über den Hinweis.
    expect(
      screen.queryByRole('link', { name: 'Adresse nachtragen' })
    ).not.toBeInTheDocument()
    expect(
      screen
        .getAllByRole('link')
        .some((link) =>
          (link.getAttribute('href') ?? '').includes(
            '/admin/delivery/preorders/lieferstelle'
          )
        )
    ).toBe(false)
  })

  it('warnt, wenn der gewählte Tag kein Liefertag der Sammelstelle ist', async () => {
    // Der 14.09.2026 ist ein Montag.
    mockDay.mockResolvedValue(
      dayWith([], { date: '2026-09-14', pickupPoints: [] })
    )
    renderAs('verkauf', { initialDate: '2026-09-14' })
    expect(
      await screen.findByText(/ist kein Samstag - an diesem Tag wird nicht zu/)
    ).toBeInTheDocument()
  })

  it('zeigt eine Fehlermeldung des Servers statt einer leeren Liste', async () => {
    mockDay.mockRejectedValue(
      new Error('Die Vorbestellungen sind unerreichbar.')
    )
    renderAs()
    expect(
      await screen.findByText('Die Vorbestellungen sind unerreichbar.')
    ).toBeInTheDocument()
  })

  it('lädt die Sammelstellen nach einem Ausfall mit „Erneut versuchen“', async () => {
    const user = userEvent.setup()
    mockFetchPickupPoints.mockRejectedValueOnce(
      new Error('Die Sammelstellen sind unerreichbar.')
    )
    renderAs()
    expect(
      await screen.findByText('Die Sammelstellen sind unerreichbar.')
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Sammelstelle Kindergarten Mörsbach',
      })
    ).toBeInTheDocument()
    expect(
      screen.queryByText('Die Sammelstellen sind unerreichbar.')
    ).not.toBeInTheDocument()
    await waitFor(() => expect(mockDay).toHaveBeenCalledWith(DATE, POINT.id))
  })

  it('wählt ohne Datum in der URL den nächsten Liefertag der Sammelstelle', async () => {
    jest.useFakeTimers()
    // 09.09.2026 ist ein Mittwoch - der nächste Samstag ist der 12.09.
    jest.setSystemTime(new Date(2026, 8, 9, 10, 0, 0))
    try {
      renderAs('verkauf', {})
      await waitFor(() => expect(mockDay).toHaveBeenCalledWith(DATE, POINT.id))
    } finally {
      jest.useRealTimers()
    }
  })

  describe('Layout nach Breite des Inhalts (W4-verify r3, Tablet quer)', () => {
    const original = window.matchMedia
    /** `matchMedia` wie ein Fenster mit `width` px (nur `min-width`). */
    function viewport(width: number) {
      window.matchMedia = jest.fn().mockImplementation((query: string) => {
        const min = /min-width:\s*([\d.]+)px/.exec(query)
        return {
          matches: min ? width >= Number(min[1]) : false,
          media: query,
          onchange: null,
          addListener: jest.fn(),
          removeListener: jest.fn(),
          addEventListener: jest.fn(),
          removeEventListener: jest.fn(),
          dispatchEvent: jest.fn(),
        }
      }) as unknown as typeof window.matchMedia
    }
    afterEach(() => {
      window.matchMedia = original
    })

    it.each([
      ['am Handy (390 px)', 390],
      // ab md steht die Seitenleiste fest daneben: ~700 px Inhalt
      ['quer am Tablet (1024 px)', 1024],
      ['quer am Tablet (1180 px)', 1180],
    ])(
      '%s: Karten mit Summe, Status und Stornieren statt einer seitlich scrollenden Tabelle',
      async (_label, width) => {
        viewport(width)
        renderAs()
        expect(await screen.findByText('Testkundschaft A')).toBeInTheDocument()
        expect(screen.queryByRole('table')).toBeNull()
        const cards = screen.getAllByTestId('preorder-card')
        expect(cards).toHaveLength(3)
        const first = within(cards[0])
        expect(first.getByText('MO-2026-09-12-01')).toBeInTheDocument()
        expect(first.getByText('2 × Mustersemmel (Nuss)')).toBeInTheDocument()
        expect(first.getByText('Offen')).toBeInTheDocument()
        expect(first.getByText('1,20 €')).toBeInTheDocument()
        expect(first.getByText('nicht bezahlt')).toBeInTheDocument()
        expect(
          first.getByRole('link', { name: /MO-2026-09-12-01 bearbeiten/ })
        ).toHaveAttribute('href', `/admin/delivery/preorders/${OPEN.id}`)
        expect(
          first.getByRole('button', { name: /MO-2026-09-12-01 stornieren/ })
        ).toBeInTheDocument()
      }
    )

    it('am PC (1440 px) die Tabelle', async () => {
      viewport(1440)
      renderAs()
      expect(await screen.findByText('Testkundschaft A')).toBeInTheDocument()
      const table = screen.getByRole('table', {
        name: 'Vorbestellungen des Liefertags',
      })
      expect(
        within(table)
          .getAllByRole('columnheader')
          .map((th) => th.textContent)
      ).toEqual([
        'Code',
        'Kunde',
        'Telefon',
        'Artikel',
        'Summe',
        'Status',
        'Aktion',
      ])
      expect(screen.queryAllByTestId('preorder-card')).toHaveLength(0)
    })
  })

  describe('Tageswechsel: nur die letzte Antwort zählt', () => {
    const NEXT = '2026-09-19'
    const AFTER = '2026-09-26'
    /** Ein Liefertag mit einer eigenen, erfundenen Bestellung. */
    const dayOf = (date: string) =>
      dayWith(
        [
          kita({
            id: Number(date.slice(-2)),
            code: `MO-${date}-01`,
            customerName: `Testkundschaft ${date.slice(-2)}`,
            pickupDate: date,
          }),
        ],
        { date }
      )

    function deferred<T>() {
      let resolve!: (value: T) => void
      let reject!: (reason: unknown) => void
      const promise = new Promise<T>((res, rej) => {
        resolve = res
        reject = rej
      })
      return { promise, resolve, reject }
    }

    /** Zwei Wochen weiter - beide Antworten noch offen. */
    async function flipTwice() {
      const next = deferred<PreorderDay>()
      const after = deferred<PreorderDay>()
      mockDay.mockImplementation((date: string) =>
        date === NEXT
          ? next.promise
          : date === AFTER
          ? after.promise
          : Promise.resolve(dayOf(date))
      )
      const user = userEvent.setup()
      renderAs()
      expect(await screen.findByText(`MO-${DATE}-01`)).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Eine Woche vor' }))
      await user.click(screen.getByRole('button', { name: 'Eine Woche vor' }))
      await waitFor(() =>
        expect(mockDay).toHaveBeenLastCalledWith(AFTER, POINT.id)
      )
      return { next, after }
    }

    it('die ältere Antwort kommt zuletzt: der neue Tag bleibt stehen, Datum und Liste passen', async () => {
      const { next, after } = await flipTwice()
      // bis zur Antwort nicht die Bestellungen des alten Tags
      expect(screen.queryByText(`MO-${DATE}-01`)).toBeNull()
      await act(async () => after.resolve(dayOf(AFTER)))
      expect(await screen.findByText(`MO-${AFTER}-01`)).toBeInTheDocument()
      await act(async () => next.resolve(dayOf(NEXT)))
      expect(screen.queryByText(`MO-${NEXT}-01`)).toBeNull()
      expect(screen.getByText(`MO-${AFTER}-01`)).toBeInTheDocument()
      expect(screen.getByLabelText('Liefertag')).toHaveValue(AFTER)
      expect(screen.getByText('Samstag, 26.09.2026')).toBeInTheDocument()
    })

    it('scheitert die ältere Anfrage danach, steht kein Fehler da', async () => {
      const { next, after } = await flipTwice()
      await act(async () => after.resolve(dayOf(AFTER)))
      expect(await screen.findByText(`MO-${AFTER}-01`)).toBeInTheDocument()
      await act(async () => next.reject(new Error('Zeitüberschreitung')))
      expect(screen.queryByText('Zeitüberschreitung')).toBeNull()
      expect(
        screen.queryByRole('button', { name: 'Erneut versuchen' })
      ).toBeNull()
      expect(screen.getByText(`MO-${AFTER}-01`)).toBeInTheDocument()
    })

    it('eine veraltete Antwort beendet das Laden nicht', async () => {
      const { next, after } = await flipTwice()
      expect(
        screen.getByText('Vorbestellungen werden geladen …')
      ).toBeInTheDocument()
      await act(async () => next.resolve(dayOf(NEXT)))
      expect(
        screen.getByText('Vorbestellungen werden geladen …')
      ).toBeInTheDocument()
      // „Aktualisieren“ bleibt gesperrt, solange der neue Tag lädt
      expect(
        screen.getByRole('button', { name: 'Vorbestellungen aktualisieren' })
      ).toBeDisabled()
      expect(screen.queryByText(`MO-${NEXT}-01`)).toBeNull()
      await act(async () => after.resolve(dayOf(AFTER)))
      expect(await screen.findByText(`MO-${AFTER}-01`)).toBeInTheDocument()
      expect(screen.queryByText('Vorbestellungen werden geladen …')).toBeNull()
    })
  })
})
