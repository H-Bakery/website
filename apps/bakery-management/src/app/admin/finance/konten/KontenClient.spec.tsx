import React from 'react'
import { fireEvent, screen, within } from '@testing-library/react'
import { renderWithTheme } from '@bakery/shared/test-utils'
import { apiClient, ApiError } from '@bakery/shared/data-access'
import type {
  FinanceAccount,
  FinanceAccountFlow,
  FinanceAccountsResponse,
} from '../../../../lib/financeTypes'
import KontenPage from './page'
import KontenClient from './KontenClient'

const mockReplace = jest.fn()
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
  usePathname: () => '/admin/finance/konten',
}))

jest.mock('../../../../lib/session', () => ({
  ...jest.requireActual('../../../../lib/session'),
  useSession: () => ({ isAuthenticated: true, isLoading: false }),
}))

jest.mock('@bakery/shared/data-access', () => ({
  ...jest.requireActual('@bakery/shared/data-access'),
  apiClient: { get: jest.fn() },
}))

// jsdom misst keine Breiten. Die Linien selbst zeichnet Recharts.
jest.mock('recharts', () => ({
  ...jest.requireActual('recharts'),
  ResponsiveContainer: ({
    children,
  }: {
    children: React.ReactElement<{ width: number; height: number }>
  }) =>
    jest
      .requireActual('react')
      .cloneElement(children, { width: 640, height: 280 }),
}))

const get = jest.mocked(apiClient.get)

function respond(data: FinanceAccountsResponse | null, message?: string) {
  const response = {
    success: true,
    status: data ? 'ok' : 'no-data',
    data,
    message,
  }
  get.mockResolvedValue(response)
}

const movement: FinanceAccountFlow = {
  income: 101.23,
  expense: -45.67,
  transfers_in: 0,
  transfers_out: -10.02,
  net: 45.54,
}

function fixture({
  missing = false,
  historical = false,
} = {}): FinanceAccountsResponse {
  const account: FinanceAccount = {
    key: 'ksk',
    label: 'Sparkasse',
    short: 'SPK',
    balance: -234.56,
    as_of: '2026-02-08',
    overdrawn: true,
    stale: true,
    first_booking: '2025-12-30',
    last_booking: '2026-02-08',
    transactions: 3,
    checks: { ok: 1, mismatch_count: 2 },
    year_flow: movement,
    month_flow: historical ? null : movement,
    months: [
      {
        month: '2026-02',
        income: movement.income,
        expense: movement.expense,
        balance: -234.56,
      },
    ],
    daily: [
      { date: '2026-02-07', balance: 12.34 },
      { date: '2026-02-08', balance: -234.56 },
    ],
  }

  return {
    year: historical ? '2025' : '2026',
    years: ['2026', '2025'],
    current_month: historical ? null : '2026-02',
    accounts: [
      account,
      {
        ...account,
        key: 'bank1saar',
        label: 'Bank 1 Saar',
        short: 'B1S',
        balance: missing ? null : 345.67,
        overdrawn: false,
        as_of: missing ? null : '2026-02-08',
        stale: missing,
        checks: null,
        month_flow: null,
        year_flow: null,
        months: [
          {
            month: '2026-02',
            income: null,
            expense: null,
            balance: missing ? null : 345.67,
          },
        ],
        daily: [
          { date: '2026-02-07', balance: missing ? null : 23.45 },
          { date: '2026-02-08', balance: missing ? null : 345.67 },
        ],
      },
    ],
    total: {
      label: 'Alle Konten',
      balance: missing ? null : 111.11,
      balance_reason: missing
        ? 'Für mindestens ein Konto wurde kein Kontostand gemeldet.'
        : null,
      year_flow: movement,
      month_flow: historical ? null : movement,
    },
  }
}

beforeEach(() => {
  get.mockReset()
  mockReplace.mockReset()
})

it('zeigt Konten, Summen, Warnungen, Monatswerte und eine Linie je Konto', async () => {
  respond(fixture())
  renderWithTheme(<KontenClient />)
  const account = within(
    await screen.findByRole('region', { name: /^Sparkasse/ })
  )
  expect(get).toHaveBeenCalledWith('/api/finance/accounts', {})
  expect(account.getByLabelText('Konto: Sparkasse')).toHaveTextContent('SPK')
  expect(account.getByText('im Minus')).toBeVisible()
  expect(account.getByText('Stand 08.02.2026')).toBeVisible()
  expect(
    account.getByText('Der Kontostand ist älter als drei Tage.')
  ).toBeVisible()
  expect(account.getByRole('alert')).toHaveTextContent(
    'Kontostand passt an 2 Tagen nicht zu den Buchungen – Buchungen fehlen evtl.'
  )
  expect(account.getByRole('heading', { name: 'Februar 2026' })).toBeVisible()
  expect(account.getByRole('heading', { name: 'Jahr 2026' })).toBeVisible()
  expect(
    account.getByRole('link', { name: 'Buchungen ansehen' })
  ).toHaveAttribute('href', '/admin/finance/buchungen?konto=ksk')
  expect(
    within(screen.getByRole('region', { name: 'Alle Konten' })).getByText(
      /111,11/
    )
  ).toBeVisible()

  const chart = screen.getByRole('region', {
    name: 'Kontostand im Verlauf 2026',
  })
  expect(chart.querySelectorAll('.recharts-line-curve')).toHaveLength(2)
  expect(within(chart).getByText('Bank 1 Saar')).toBeVisible()
  const table = within(screen.getByRole('table', { name: 'Monate Sparkasse' }))
  expect(table.getByText('Februar 2026')).toBeVisible()
  expect(table.getByText(/-234,56/)).toBeVisible()
})

it('lässt einen fehlenden Stand offen und lädt das aus der Adresse gewählte Jahr', async () => {
  respond(fixture({ missing: true, historical: true }))
  renderWithTheme(
    await KontenPage({ searchParams: Promise.resolve({ jahr: '2025' }) })
  )
  expect(await screen.findByText('kein Kontostand gemeldet')).toBeVisible()
  expect(
    screen.getByText('Für mindestens ein Konto wurde kein Kontostand gemeldet.')
  ).toBeVisible()
  expect(get).toHaveBeenCalledWith('/api/finance/accounts', { year: '2025' })
  expect(screen.queryByRole('heading', { name: 'Februar 2026' })).toBeNull()

  const select = screen.getByRole('combobox', { name: /^Jahr/ })
  expect(select).toHaveTextContent('2025')
  fireEvent.mouseDown(select)
  fireEvent.click(await screen.findByRole('option', { name: '2026' }))
  expect(mockReplace).toHaveBeenCalledWith('/admin/finance/konten?jahr=2026', {
    scroll: false,
  })
})

it('zeigt den Grund für no-data', async () => {
  respond(null, 'Keine Kontostanddaten gefunden.')
  renderWithTheme(<KontenClient />)
  expect(await screen.findByText('Keine Kontendaten vorhanden')).toBeVisible()
  expect(screen.getByText('Keine Kontostanddaten gefunden.')).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Buchungen ansehen' })).toBeNull()
})

it('zeigt den Passwort-Hinweis an der PIN-Station', async () => {
  get.mockRejectedValue(
    new ApiError('Nur mit Passwort.', 403, 'personal_session_required')
  )
  renderWithTheme(<KontenClient />)
  expect(
    await screen.findByText(/An der PIN-Station nicht verfügbar/)
  ).toBeVisible()
})
