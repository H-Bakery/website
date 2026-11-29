import React from 'react'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithTheme } from '@bakery/shared/test-utils'
import { render } from '@testing-library/react'
import TagesZielClient, {
  TargetMarker,
  describeAverageRatio,
  formatSignedEuro,
} from './TagesZielClient'
import {
  syntheticPeriod,
  syntheticStatus,
  syntheticTargets,
} from '../../../../lib/targetsFixtures'

jest.mock('@bakery/shared/data-access', () => {
  class ApiError extends Error {
    status: number
    code?: string
    constructor(message: string, status: number, code?: string) {
      super(message)
      this.code = code
      this.name = 'ApiError'
      this.status = status
    }
  }
  return { ApiError, apiClient: { get: jest.fn() } }
})

const authState = { isAuthenticated: true, isLoading: false }
jest.mock('../../../../lib/session', () => ({
  ...jest.requireActual('../../../../lib/session'),
  useSession: () => authState,
}))

// recharts misst im jsdom keine Größen - geprüft werden die Zustände der
// Seite drumherum, nicht das Diagramm.
jest.mock('recharts', () => {
  const Empty = ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  )
  return {
    ResponsiveContainer: Empty,
    ComposedChart: Empty,
    Bar: Empty,
    Cell: () => null,
    Line: () => null,
    XAxis: () => null,
    YAxis: () => null,
    CartesianGrid: () => null,
    Tooltip: () => null,
  }
})

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { apiClient, ApiError } = require('@bakery/shared/data-access') as {
  apiClient: { get: jest.Mock }
  ApiError: new (message: string, status: number, code?: string) => Error
}

function mockHappyPath(
  overrides: {
    targets?: ReturnType<typeof syntheticTargets>
    status?: ReturnType<typeof syntheticStatus>
  } = {}
) {
  apiClient.get.mockImplementation(
    (url: string, params?: { date?: string }) => {
      if (url === '/api/finance/targets') {
        return Promise.resolve({
          success: true,
          status: 'ok',
          data: overrides.targets ?? syntheticTargets(),
        })
      }
      if (url === '/api/finance/targets/status') {
        const data = overrides.status ?? syntheticStatus()
        if (params?.date) {
          return Promise.resolve({
            success: true,
            status: 'ok',
            data: {
              ...data,
              day: { ...data.day, date: params.date },
              month: {
                ...data.month,
                month: params.date.slice(0, 7),
                to: params.date,
              },
            },
          })
        }
        return Promise.resolve({ success: true, status: 'ok', data })
      }
      if (url === '/api/finance/targets/period') {
        return Promise.resolve({
          success: true,
          status: 'ok',
          data: syntheticPeriod(),
        })
      }
      return Promise.reject(new Error(`unerwartet: ${url}`))
    }
  )
}

describe('TagesZielClient', () => {
  beforeEach(() => {
    apiClient.get.mockReset()
    authState.isAuthenticated = true
    authState.isLoading = false
  })

  it('zeigt ohne Anmeldung den Hinweis mit Link zur Anmeldung', async () => {
    apiClient.get.mockRejectedValue(new ApiError('Bitte anmelden.', 401))
    renderWithTheme(<TagesZielClient />)
    expect(
      await screen.findByText('Anmeldung erforderlich')
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Zur Anmeldung/ })).toHaveAttribute(
      'href',
      '/admin/login?next=/admin/finance/tagesziel'
    )
  })

  it('zeigt an der PIN-Station den Passwort-Hinweis statt "Keine Berechtigung" (F4)', async () => {
    apiClient.get.mockRejectedValue(
      new ApiError('Nur mit Passwort.', 403, 'personal_session_required')
    )
    renderWithTheme(<TagesZielClient />)
    expect(
      await screen.findByText('Tagesziel an der Station nicht verfügbar')
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'An der PIN-Station nicht verfügbar – bitte am Büro-PC oder eigenen Gerät mit Passwort anmelden.'
      )
    ).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /anmelden/i })).toBeNull()
    expect(screen.queryByText('Keine Berechtigung')).toBeNull()
  })

  it('zeigt bei falscher Rolle "Keine Berechtigung"', async () => {
    apiClient.get.mockRejectedValue(new ApiError('Nicht erlaubt.', 403))
    renderWithTheme(<TagesZielClient />)
    expect(await screen.findByText('Keine Berechtigung')).toBeInTheDocument()
  })

  it('zeigt "kein Ziel" mit Grund und Stand, aber keinen Schätzwert', async () => {
    apiClient.get.mockResolvedValue({
      success: true,
      status: 'no-target',
      data: { config: { updated: '2026-05-01', mode: 'derived' } },
      message: 'Keine Kassenberichte - Wochentagsfaktoren nicht berechenbar.',
    })
    renderWithTheme(<TagesZielClient />)
    expect(
      await screen.findByText('Kein Tagesziel verfügbar')
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Wochentagsfaktoren nicht berechenbar/)
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Stand der Kostenbasis: 01\.05\.2026/)
    ).toBeInTheDocument()
    expect(screen.queryByText('Ziel je Wochentag')).not.toBeInTheDocument()
  })

  it('zeigt einen Serverfehler als Fehler', async () => {
    apiClient.get.mockRejectedValue(new Error('Request timeout'))
    renderWithTheme(<TagesZielClient />)
    expect(
      await screen.findByText('Tagesziel konnte nicht geladen werden')
    ).toBeInTheDocument()
  })

  // UI-Runde 2: vorher „Failed to fetch“ / „HTTP 502: Bad Gateway“ und kein
  // Knopf zum Wiederholen.
  it.each([
    ['abgebrochenes fetch', () => new TypeError('Failed to fetch')],
    ['Caddy 502', () => new ApiError('HTTP 502: Bad Gateway', 502)],
  ])(
    'ohne Server (%s): WLAN-Hinweis und Erneut versuchen',
    async (_l, make) => {
      apiClient.get.mockRejectedValueOnce(make())
      renderWithTheme(<TagesZielClient />)
      expect(
        await screen.findByText(
          'Keine Verbindung zum Server – bitte WLAN prüfen.'
        )
      ).toBeInTheDocument()
      expect(screen.queryByText(/Failed to fetch|Bad Gateway/)).toBeNull()
      apiClient.get.mockResolvedValueOnce({
        success: true,
        status: 'no-target',
        data: null,
        message: 'Keine Zielkonfiguration gefunden.',
      })
      fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
      expect(
        await screen.findByText('Kein Tagesziel verfügbar')
      ).toBeInTheDocument()
    }
  )

  it('rendert Kopfzeile, Kennzahlen, Kostenquote, Wochentagstabelle, Verlauf und Monatssicht', async () => {
    mockHappyPath()
    renderWithTheme(<TagesZielClient />)

    expect(await screen.findByText('Ziel je Wochentag')).toBeInTheDocument()

    // Kopfzeile: zuletzt ausgewertet + Stand der Kostenbasis
    expect(screen.getByText(/Zuletzt ausgewertet:/)).toBeInTheDocument()
    expect(screen.getAllByText('Dienstag, 02.06.2026').length).toBe(2)
    expect(
      screen.getByText(/Kostenbasis: Stand 01\.05\.2026/)
    ).toBeInTheDocument()
    expect(screen.queryByText('Kostenbasis veraltet')).not.toBeInTheDocument()

    // Cashflow, keine GuV
    expect(
      screen.getByText(/Cashflow-Sicht nach Buchungsdatum, keine GuV/)
    ).toBeInTheDocument()

    // Kennzahlen
    expect(screen.getByText('Letzter Tag')).toBeInTheDocument()
    expect(screen.getByText('Woche bis 02.06.')).toBeInTheDocument()
    expect(screen.getByText('Monat bis 02.06.')).toBeInTheDocument()
    expect(screen.getAllByText('Hochrechnung Monatsende').length).toBe(2)

    // Kostenquote sichtbar
    expect(screen.getByText('Variable Kostenquote')).toBeInTheDocument()
    expect(screen.getByText('30 %')).toBeInTheDocument()
    expect(screen.getByText(/Deckungsbeitrag 70 %/)).toBeInTheDocument()

    // Wochentagstabelle: Ruhetag ohne Ziel, Samstag mit Faktor
    const weekdayTable = screen.getByRole('table', {
      name: 'Ziel je Wochentag',
    })
    expect(within(weekdayTable).getByText('Ruhetag')).toBeInTheDocument()
    expect(within(weekdayTable).getByText('1,50')).toBeInTheDocument()
    // Abweichung kommt vom Server und steht ohne Prozent in der Zeile;
    // das (an allen Wochentagen gleiche) Verhältnis steht einmal darunter.
    expect(within(weekdayTable).getByText('+30,00 €')).toBeInTheDocument()
    expect(within(weekdayTable).queryByText(/110 %/)).not.toBeInTheDocument()
    expect(screen.getByTestId('weekday-average-ratio')).toHaveTextContent(
      /10 % über dem Tagesziel \(110 %/
    )

    // Tagesverlauf: Ruhetag und laufender Tag sind offen, nicht rot. Die
    // Tabelle steht zugeklappt unter dem Diagramm.
    await userEvent.click(
      await screen.findByRole('button', { name: 'Tage als Tabelle' })
    )
    await waitFor(() =>
      expect(
        screen.getByRole('table', { name: 'Tagesverlauf' })
      ).toBeInTheDocument()
    )
    const dayTable = screen.getByRole('table', { name: 'Tagesverlauf' })
    expect(within(dayTable).getByText('Ruhetag')).toBeInTheDocument()
    expect(within(dayTable).getByText('Laufender Tag')).toBeInTheDocument()
    expect(within(dayTable).queryAllByText(/Unter Ziel · 86 %/).length).toBe(1)
    const red = dayTable.querySelectorAll('[data-status="red"]')
    expect(red.length).toBe(1)
    expect(dayTable.querySelectorAll('[data-status="open"]').length).toBe(2)

    // Monatssicht mit Hochrechnung
    const monthTable = screen.getByRole('table', { name: 'Monatssicht' })
    expect(
      within(monthTable).getByText('Hochrechnung Monatsende')
    ).toBeInTheDocument()
    expect(within(monthTable).getByText(/24 · Restziel/)).toBeInTheDocument()

    expect(apiClient.get).toHaveBeenCalledWith('/api/finance/targets/period', {
      from: '2026-05-06',
      to: '2026-06-02',
    })
  })

  it('blendet am Handy Kopf- und Datenzelle derselben Spalte gemeinsam aus', async () => {
    // Regression: „Abweichung“ war nur im Kopf ausgeblendet - am Handy rutschte
    // die Abweichung unter die Spalte „Ø Ist“ und ragte aus der Tabelle.
    mockHappyPath()
    renderWithTheme(<TagesZielClient />)
    const table = await screen.findByRole('table', {
      name: 'Ziel je Wochentag',
    })
    // jsdom wertet Media Queries nicht aus: an den Emotion-Regeln ablesen,
    // ob eine Zelle am Handy (`xs`) `display: none` hat.
    const phoneHidden = new Set<string>()
    for (const sheet of Array.from(document.styleSheets)) {
      for (const rule of Array.from(sheet.cssRules)) {
        // MUI schreibt `xs` als `@media (min-width:0px)` - das gilt am Handy.
        if (
          !(rule instanceof CSSMediaRule) ||
          !/min-width:\s*0px/.test(rule.media.mediaText)
        ) {
          continue
        }
        for (const inner of Array.from(rule.cssRules)) {
          if (inner instanceof CSSStyleRule && inner.style.display === 'none') {
            phoneHidden.add(inner.selectorText)
          }
        }
      }
    }
    const hiddenOnPhone = (el: Element) =>
      Array.from(el.classList).some((name) => phoneHidden.has(`.${name}`))
    const head = Array.from(table.querySelectorAll('thead th'))
    expect(head.filter(hiddenOnPhone).length).toBeGreaterThan(0)
    const rows = Array.from(table.querySelectorAll('tbody tr'))
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      const cells = Array.from(row.querySelectorAll('td'))
      expect(cells).toHaveLength(head.length)
      cells.forEach((cell, i) => {
        expect([i, hiddenOnPhone(cell)]).toEqual([i, hiddenOnPhone(head[i])])
      })
    }
  })

  it('schaltet auf die Entnahme-Stufe um und kennzeichnet sie als Annahme', async () => {
    mockHappyPath()
    renderWithTheme(<TagesZielClient />)
    await screen.findByText('Ziel je Wochentag')

    const toggle = screen.getByRole('button', { name: /Inklusive Entnahme/ })
    expect(within(toggle).getByText('Annahme')).toBeInTheDocument()
    await userEvent.click(toggle)

    expect(
      screen.getByText(/Annahme: Die Privatentnahme ist/)
    ).toBeInTheDocument()
    expect(screen.getByText(/inkl\. Entnahme/)).toBeInTheDocument()
    // Die Tageszahlen der zweiten Stufe: Ziel 25 % höher, alle drei Tage rot
    await userEvent.click(
      await screen.findByRole('button', { name: 'Tage als Tabelle' })
    )
    const dayTable = screen.getByRole('table', { name: 'Tagesverlauf' })
    expect(dayTable.querySelectorAll('[data-status="red"]').length).toBe(3)
  })

  it('warnt, wenn die Kostenbasis älter als sechs Monate ist', async () => {
    const targets = syntheticTargets()
    targets.config = { ...targets.config, stale: true, age_months: 8 }
    mockHappyPath({ targets })
    renderWithTheme(<TagesZielClient />)
    expect(await screen.findByText('Kostenbasis veraltet')).toBeInTheDocument()
    expect(screen.getByText('Kostenbasis 8 Monate alt')).toBeInTheDocument()
  })

  it('holt für einen anderen Monat den Status bis zum Monatsende', async () => {
    mockHappyPath()
    renderWithTheme(<TagesZielClient />)
    await screen.findByText('Ziel je Wochentag')

    await userEvent.click(screen.getByRole('combobox', { name: 'Monat' }))
    await userEvent.click(screen.getByRole('option', { name: 'Mai 2026' }))

    await waitFor(() =>
      expect(apiClient.get).toHaveBeenCalledWith(
        '/api/finance/targets/status',
        {
          date: '2026-05-31',
        }
      )
    )
    await waitFor(() =>
      expect(screen.getByTestId('month-view-title')).toHaveTextContent(
        'Mai 2026'
      )
    )
  })

  it('formatiert Abweichungen mit Vorzeichen', () => {
    expect(formatSignedEuro(12.3)).toMatch(/^\+12,30/)
    expect(formatSignedEuro(-4)).toMatch(/^−4,00/)
  })

  it('beschreibt das Verhältnis Ø Ist / Ziel als Fußnote', () => {
    expect(describeAverageRatio(1.16)).toMatch(/16\s% über dem Tagesziel/)
    expect(describeAverageRatio(0.9)).toMatch(/10\s% unter dem Tagesziel/)
    expect(describeAverageRatio(1)).toMatch(/genau auf dem Tagesziel/)
  })

  it('zeichnet das Ziel genau über dem Balken desselben Tages', () => {
    // Regression: eine stepAfter-Linie über die Balkenmitten - die linke
    // Hälfte jedes Balkens zeigte das Ziel des Vortags.
    const { container } = render(
      <svg>
        <TargetMarker
          x={100}
          y={40}
          width={36}
          height={200}
          stroke="#000"
          halo="#fff"
          payload={{ target: 244.34 }}
        />
      </svg>
    )
    const lines = container.querySelectorAll('line')
    expect(lines).toHaveLength(2)
    lines.forEach((line) => {
      expect(line.getAttribute('x1')).toBe('100')
      expect(line.getAttribute('x2')).toBe('136')
      expect(line.getAttribute('y1')).toBe('40')
      expect(line.getAttribute('y2')).toBe('40')
    })
  })

  it('zeichnet ohne Ziel (Ruhetag, offen) keine Markierung', () => {
    const { container } = render(
      <svg>
        <TargetMarker
          x={100}
          y={240}
          width={36}
          stroke="#000"
          halo="#fff"
          payload={{ target: null }}
        />
      </svg>
    )
    expect(container.querySelector('line')).toBeNull()
  })
})
