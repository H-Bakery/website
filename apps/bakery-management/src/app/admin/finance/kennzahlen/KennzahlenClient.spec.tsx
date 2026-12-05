import React from 'react'
import { screen, within } from '@testing-library/react'
import { renderWithTheme } from '@bakery/shared/test-utils'
import KennzahlenClient, { formatRatio } from './KennzahlenClient'
import {
  kennzahlenFixture,
  kennzahlenWithoutTilesFixture,
} from '../../../../lib/kennzahlenFixtures'

jest.mock('@bakery/shared/data-access', () => {
  class ApiError extends Error {
    status: number
    code?: string
    constructor(message: string, status: number, code?: string) {
      super(message)
      this.name = 'ApiError'
      this.status = status
      this.code = code
    }
  }
  return { ApiError, apiClient: { get: jest.fn() } }
})

const authState = { isAuthenticated: true, isLoading: false }
jest.mock('../../../../lib/session', () => ({
  ...jest.requireActual('../../../../lib/session'),
  useSession: () => authState,
}))

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: jest.fn(),
    push: jest.fn(),
    refresh: jest.fn(),
  }),
  usePathname: () => '/admin/finance/kennzahlen',
  useSearchParams: () => new URLSearchParams(),
}))

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { apiClient, ApiError } = require('@bakery/shared/data-access') as {
  apiClient: { get: jest.Mock }
  ApiError: new (message: string, status: number, code?: string) => Error
}

function respond(data: unknown, status = 'ok', message?: string) {
  apiClient.get.mockImplementation(async (path: string) => {
    if (path !== '/api/finance/kennzahlen') {
      throw new Error(`unerwarteter Pfad ${path}`)
    }
    return { success: true, status, data, message }
  })
}

describe('KennzahlenClient', () => {
  beforeEach(() => apiClient.get.mockReset())

  it('zeigt Kacheln der letzten drei vollständigen Monate mit Richtwerten', async () => {
    respond(kennzahlenFixture())
    renderWithTheme(<KennzahlenClient />)

    expect(await screen.findByTestId('tiles-window')).toHaveTextContent(
      'Mittel der letzten 3 vollständigen Monate: Januar 2026, März 2026 und April 2026'
    )
    expect(
      screen.getByRole('heading', { level: 1, name: 'Kennzahlen' })
    ).toBeInTheDocument()
    const personal = screen.getByTestId('tile-personal')
    expect(personal).toHaveTextContent('Personalkostenquote')
    expect(personal).toHaveTextContent(formatRatio(40))
    expect(personal).toHaveTextContent(
      'Richtwert ≈ 45 % (Innungs-Betriebsvergleich 2023: 45,3 %)'
    )
    expect(screen.getByTestId('tile-personal-status')).toHaveTextContent(
      'im Richtwert'
    )
    const ware = screen.getByTestId('tile-ware')
    expect(ware).toHaveTextContent(formatRatio(33))
    expect(ware).toHaveTextContent('Korridor 24–30 %')
    expect(ware).toHaveTextContent('Warnung über 32 %')
    expect(screen.getByTestId('tile-ware-status')).toHaveTextContent(
      'deutlich zu hoch'
    )
    expect(screen.getByTestId('tile-ware-personal')).toHaveTextContent(
      'Faustregel: höchstens 65 %'
    )
    expect(screen.getByTestId('tile-ware-personal-status')).toHaveTextContent(
      'zu hoch'
    )
  })

  it('Tabelle: zwölf Monate, Ø 3 Monate, unvollständige Monate mit Hinweis', async () => {
    respond(kennzahlenFixture())
    renderWithTheme(<KennzahlenClient />)
    const table = await screen.findByTestId('kennzahlen-table')
    expect(within(table).getAllByRole('row')).toHaveLength(13)

    const nov = screen.getByTestId('month-2025-11')
    expect(nov).toHaveAttribute('data-complete', 'true')
    expect(within(nov).getByTestId('personal-2025-11')).toHaveTextContent(
      `${formatRatio(40)}Ø 3 Mon. ${formatRatio(40)}`
    )
    // Ohne vollständiges Fenster kein Mittel.
    expect(screen.getByTestId('personal-2025-10')).toHaveTextContent(
      /^40,0\s%$/
    )

    const feb = screen.getByTestId('month-2026-02')
    expect(feb).toHaveAttribute('data-complete', 'false')
    expect(feb).toHaveTextContent('Kasse unvollständig: 8 von 24 Öffnungstagen')
    expect(screen.getByTestId('month-2026-05')).toHaveTextContent(
      'Monat läuft noch'
    )

    const jun = screen.getByTestId('month-2025-06')
    expect(jun).toHaveTextContent('keine Bankdaten')
    expect(jun).toHaveTextContent('keine Kassenberichte')
    expect(within(jun).getByTestId('personal-2025-06')).toHaveTextContent('–')
  })

  it('zeigt Fußnote und Rechenannahmen', async () => {
    respond(kennzahlenFixture())
    renderWithTheme(<KennzahlenClient />)
    expect(await screen.findByTestId('kennzahlen-footnote')).toHaveTextContent(
      'Aus Bankzahlungen und Kassenberichten, nach Zahltag, nicht nach Buchhaltung. Barlöhne (Minijobs/Aushilfen), Barkäufe und kalkulatorischer Unternehmerlohn fehlen. Genau wird es mit BWA/Lohnjournal vom Steuerberater.'
    )
    const notes = screen.getByTestId('kennzahlen-notes')
    expect(notes).toHaveTextContent('Verpackung ÷ 1,19 (19 %)')
    expect(notes).not.toHaveTextContent('Aus Bankzahlungen')
  })

  it('ohne vollständigen Monat: Hinweis statt Kacheln', async () => {
    respond(kennzahlenWithoutTilesFixture())
    renderWithTheme(<KennzahlenClient />)
    expect(await screen.findByTestId('no-tiles')).toHaveTextContent(
      'Noch kein vollständiger Monat'
    )
    expect(screen.queryByTestId('tile-personal')).not.toBeInTheDocument()
  })

  it('ohne Daten: Grund vom Server, keine Beispielwerte', async () => {
    respond(
      null,
      'no-data',
      'Finanzdaten nicht gefunden (hq/data/finance fehlt).'
    )
    renderWithTheme(<KennzahlenClient />)
    expect(
      await screen.findByText('Keine Kennzahlen möglich')
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Finanzdaten nicht gefunden \(hq\/data\/finance fehlt\)/)
    ).toBeInTheDocument()
    expect(screen.queryByTestId('kennzahlen-table')).not.toBeInTheDocument()
  })

  it('an der PIN-Station: Hinweis auf die Passwort-Anmeldung', async () => {
    apiClient.get.mockRejectedValue(
      new ApiError('nur mit Passwort', 403, 'personal_session_required')
    )
    renderWithTheme(<KennzahlenClient />)
    expect(
      await screen.findByTestId('personal-session-notice')
    ).toBeInTheDocument()
  })
})
