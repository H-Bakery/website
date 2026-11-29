import React from 'react'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { ApiError } from '@bakery/shared/data-access'
import RestAuswertungClient from './RestAuswertungClient'
import * as api from '../../../../lib/restApi'
import type { RestSummary } from '../../../../lib/restApi'
import { fakeSession, WithSession } from '../../../../lib/testing/fakeSession'

jest.mock('next/navigation', () => ({
  usePathname: () => '/admin/rest/auswertung',
}))

jest.mock('../../../../lib/restApi', () => {
  const actual = jest.requireActual('../../../../lib/restApi')
  return {
    ...actual,
    fetchRestSummary: jest.fn(),
    downloadRestCsv: jest.fn(),
  }
})
const mocked = api as jest.Mocked<typeof api>

// Synthetic numbers only.
function summary(overrides: Partial<RestSummary> = {}): RestSummary {
  return {
    from: '2026-11-11',
    to: '2026-12-08',
    today: '2026-12-08',
    configStatus: 'ok',
    reportsAvailable: true,
    rateBasis: 'Restquote = Rest ÷ (gebacken − CAP-Lieferung).',
    counts: {
      days: 28,
      counted: 1,
      partial: 1,
      notCounted: 2,
      noBackzettel: 18,
      ruhetag: 4,
      future: 0,
    },
    totals: [
      {
        unit: 'Stück',
        items: 2,
        baked: 62,
        cap: 12,
        shopBaked: 50,
        rest: 6,
        rate: 0.12,
        restExceedsItems: 1,
      },
      {
        unit: 'Liter',
        items: 1,
        baked: 4,
        cap: 0,
        shopBaked: 4,
        rest: 1,
        rate: 0.25,
      },
    ],
    items: [
      {
        itemId: 'weck',
        name: 'Weck',
        section: 'broetchen',
        sectionLabel: 'Brötchen',
        unit: 'Stück',
        days: 1,
        baked: 52,
        cap: 12,
        shopBaked: 40,
        rest: 6,
        rate: 0.15,
        sold: null,
        soldDays: 0,
        soldConverted: false,
        soldStatus: 'no_plu',
        uncountedDays: 0,
        uncountedDates: [],
        restExceedsDates: ['2026-12-01'],
        variants: [],
        weeks: [
          { week: '2026-W48', days: 0, shopBaked: 0, rest: 0, rate: null },
          { week: '2026-W49', days: 1, shopBaked: 40, rest: 6, rate: 0.15 },
        ],
      },
      {
        itemId: 'plunder',
        name: 'Plunder',
        section: 'kaffeestueckchen',
        sectionLabel: 'Kaffeestückchen',
        unit: 'Stück',
        days: 1,
        baked: 10,
        cap: 0,
        shopBaked: 10,
        rest: 0,
        rate: 0,
        sold: 9,
        soldDays: 1,
        soldConverted: true,
        soldStatus: 'ok',
        uncountedDays: 1,
        uncountedDates: ['2026-12-02'],
        variants: [
          {
            variant: 'nuss',
            label: 'Nuss',
            baked: 10,
            cap: 0,
            rest: 0,
            rate: 0,
          },
        ],
        weeks: [{ week: '2026-W49', days: 1, shopBaked: 10, rest: 0, rate: 0 }],
      },
    ],
    days: [
      {
        date: '2026-12-01',
        weekday: 2,
        weekdayName: 'Dienstag',
        status: 'counted',
        byUnit: { Stück: { shopBaked: 50, rest: 6, rate: 0.12 } },
      },
      {
        date: '2026-12-02',
        weekday: 3,
        weekdayName: 'Mittwoch',
        status: 'partial',
        byUnit: {},
      },
      {
        date: '2026-12-07',
        weekday: 1,
        weekdayName: 'Montag',
        status: 'ruhetag',
        byUnit: {},
      },
    ],
    ...overrides,
  }
}

describe('Rest-Auswertung', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mocked.fetchRestSummary.mockResolvedValue(summary())
    mocked.downloadRestCsv.mockResolvedValue(undefined)
  })

  it('shows totals per unit, the table per item and the gaps', async () => {
    render(<RestAuswertungClient />)
    const weck = await screen.findByTestId('item-weck')
    expect(mocked.fetchRestSummary).toHaveBeenCalledWith({})
    expect(within(weck).getByText('15,0 %')).toBeTruthy()
    expect(within(weck).getByText('keine PLU')).toBeTruthy()
    const plunder = screen.getByTestId('item-plunder')
    expect(within(plunder).getByText('9 St.')).toBeTruthy()
    expect(within(plunder).getByText('Nuss: 0,0 %')).toBeTruthy()
    expect(
      within(plunder).getByText('1 Tag nicht vollständig gezählt')
    ).toBeTruthy()
    expect(screen.getByTestId('rest-exceeds-weck').textContent).toBe(
      'Mehr Rest als für den Laden gebacken am 01.12. - Zählung prüfen'
    )
    expect(screen.queryByTestId('rest-exceeds-plunder')).toBeNull()
    expect(screen.getByText('12,0 %')).toBeTruthy()
    expect(screen.getByText('25,0 %')).toBeTruthy()
    // Die Quote der Kachel enthält den verzählten Tag - die Kachel sagt es
    // (Abschluss-Verifikation next).
    expect(screen.getByTestId('rest-total-exceeds-Stück').textContent).toBe(
      '1 Posten mit mehr Rest als gebacken - Quote enthält vermutlich Zählfehler.'
    )
    expect(screen.queryByTestId('rest-total-exceeds-Liter')).toBeNull()
    // Einzahl bei einem Tag (früher „1 Tage ausgewertet“).
    expect(screen.getByTestId('day-counts').textContent).toContain(
      '1 Tag ausgewertet'
    )
    const chart = screen.getByTestId('daily-chart')
    expect(chart.querySelector('[data-status="partial"]')).toBeTruthy()
    expect(screen.getByText('Restquote je Tag (Stück)')).toBeTruthy()
  })

  it('loads another period and offers the CSV', async () => {
    render(<RestAuswertungClient />)
    await screen.findByTestId('item-weck')
    fireEvent.change(screen.getByLabelText('Von'), {
      target: { value: '2026-12-01' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Anzeigen' }))
    await waitFor(() =>
      expect(mocked.fetchRestSummary).toHaveBeenLastCalledWith({
        from: '2026-12-01',
        to: '2026-12-08',
      })
    )
    fireEvent.click(screen.getByRole('button', { name: '7 Tage' }))
    await waitFor(() =>
      expect(mocked.fetchRestSummary).toHaveBeenLastCalledWith({
        from: '2026-12-02',
        to: '2026-12-08',
      })
    )
    fireEvent.click(screen.getByRole('button', { name: 'CSV' }))
    await waitFor(() =>
      expect(mocked.downloadRestCsv).toHaveBeenCalledWith({
        from: '2026-11-11',
        to: '2026-12-08',
      })
    )
  })

  it('verlinkt den Abgleich im ersten Reiter', async () => {
    render(
      <WithSession value={fakeSession({ role: 'inhaber' })}>
        <RestAuswertungClient />
      </WithSession>
    )
    await screen.findByTestId('item-weck')
    const tabs = within(
      screen.getByRole('navigation', { name: 'Rest & Abgleich-Reiter' })
    )
    expect(tabs.getAllByRole('link')[0]).toHaveTextContent('Abgleich')
    expect(tabs.getByRole('link', { name: 'Abgleich' })).toHaveAttribute(
      'href',
      '/admin/abgleich'
    )
    expect(tabs.getByRole('link', { name: 'Rest-Auswertung' })).toHaveAttribute(
      'aria-current',
      'page'
    )
  })

  it('shows the API message (e.g. 403 for non-owners)', async () => {
    mocked.fetchRestSummary.mockRejectedValueOnce(
      new Error('Keine Berechtigung für diese Aktion.')
    )
    render(<RestAuswertungClient />)
    expect(
      await screen.findByText('Keine Berechtigung für diese Aktion.')
    ).toBeTruthy()
  })

  // UI-Runde 2: vorher „Failed to fetch“ / „HTTP 502: Bad Gateway“ und leere
  // Von/Bis-Felder über der Meldung.
  it.each([
    ['abgebrochenes fetch', () => new TypeError('Failed to fetch')],
    ['Caddy 502', () => new ApiError('HTTP 502: Bad Gateway', 502)],
  ])(
    'ohne Server (%s): WLAN-Hinweis, Erneut versuchen, kein leerer Filter',
    async (_l, make) => {
      mocked.fetchRestSummary.mockRejectedValueOnce(make())
      render(<RestAuswertungClient />)
      expect(
        await screen.findByText(
          'Keine Verbindung zum Server – bitte WLAN prüfen.'
        )
      ).toBeTruthy()
      expect(screen.queryByText(/Failed to fetch|Bad Gateway/)).toBeNull()
      expect(screen.queryByLabelText('Von')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
      expect(await screen.findByTestId('item-weck')).toBeTruthy()
      expect(screen.getByLabelText('Von')).toBeTruthy()
    }
  )

  it('fills the card width with the daily chart instead of fixed pixels', async () => {
    // Regression: the SVG had a fixed width (n × 22 px) and ended in the
    // middle of the card at 1440 px.
    const original = global.ResizeObserver
    global.ResizeObserver = jest
      .fn()
      .mockImplementation((cb: ResizeObserverCallback) => ({
        observe: () =>
          cb(
            [{ contentRect: { width: 1200 } } as ResizeObserverEntry],
            {} as ResizeObserver
          ),
        unobserve: jest.fn(),
        disconnect: jest.fn(),
      })) as unknown as typeof ResizeObserver
    try {
      render(<RestAuswertungClient />)
      await screen.findByTestId('item-weck')
      const svg = screen.getByTestId('daily-chart').querySelector('svg')
      await waitFor(() => expect(svg?.getAttribute('width')).toBe('1200'))
    } finally {
      global.ResizeObserver = original
    }
  })
})

describe('Rest-Auswertung - Schließtage aus dem Kalender (Z14)', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mocked.downloadRestCsv.mockResolvedValue(undefined)
  })

  it('ein Schließtag ist „geschlossen“ - keine Lücke, mit Grund am Tag', async () => {
    const base = summary()
    mocked.fetchRestSummary.mockResolvedValue({
      ...base,
      counts: { ...base.counts, geschlossen: 1 },
      days: [
        ...base.days,
        {
          date: '2026-12-08',
          weekday: 2,
          weekdayName: 'Dienstag',
          status: 'geschlossen',
          byUnit: {},
          dayKind: {
            kind: 'geschlossen',
            label: 'Geschlossen',
            detail: 'Inventur',
            note: 'Inventur',
            holidayName: null,
            baseWeekday: null,
            openUntil: null,
          },
        },
      ],
    })
    render(<RestAuswertungClient />)
    await screen.findByTestId('item-weck')
    expect(screen.getByTestId('day-counts').textContent).toContain(
      '4 Ruhetage · 1 geschlossen'
    )
    const closed = screen
      .getByTestId('daily-chart')
      .querySelector('[data-status="geschlossen"]')
    expect(closed?.getAttribute('aria-label')).toBe(
      'Di, 08.12.: geschlossen (Inventur)'
    )
    // keine gestrichelte Lücke
    expect(closed?.querySelector('[stroke-dasharray]')).toBeNull()
  })

  it('ohne Schließtag steht nichts davon da', async () => {
    mocked.fetchRestSummary.mockResolvedValue(summary())
    render(<RestAuswertungClient />)
    await screen.findByTestId('item-weck')
    expect(screen.getByTestId('day-counts').textContent).not.toContain(
      'geschlossen'
    )
  })
})
