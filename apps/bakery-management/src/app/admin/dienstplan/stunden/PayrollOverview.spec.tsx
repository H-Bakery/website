import React from 'react'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { apiClient } from '@bakery/shared/data-access'
import { todayIso } from '../../../../lib/backzettelFormat'
import * as dienstplanApi from '../../../../lib/dienstplanApi'
import { PAYROLL_LABELS } from '../../../../lib/dienstplanInfo'
import type {
  PayrollOverview,
  PayrollPeriod,
  PayrollTotal,
  PayrollTotals,
} from '../../../../lib/lohnApi'
import { fakeSession, WithSession } from '../../../../lib/testing/fakeSession'
import { overview as hoursOverview } from '../dienstplanTestFixtures'
import StundenClient from './StundenClient'
import StundenPage from './page'

const mockReplace = jest.fn()
const get = jest.spyOn(apiClient, 'get')
const originalMatchMedia = window.matchMedia

jest.mock('next/navigation', () => ({
  usePathname: () => '/admin/dienstplan/stunden',
  useRouter: () => ({ replace: mockReplace }),
}))
jest.mock('../../../../lib/backzettelFormat', () => ({
  ...jest.requireActual('../../../../lib/backzettelFormat'),
  todayIso: jest.fn(),
}))
jest.mock('../../../../lib/dienstplanApi', () => ({
  ...jest.requireActual('../../../../lib/dienstplanApi'),
  fetchHoursOverview: jest.fn(),
  fetchZeiterfassungStatus: jest.fn(),
}))
jest.mock('./lohnAbrechnungApi', () => ({
  ...jest.requireActual('./lohnAbrechnungApi'),
  fetchPayrollMonth: async () => ({ employees: [], months: [], audit: [] }),
}))

const full: PayrollPeriod = {
  estimated: true,
  status: 'ok',
  minimum: false,
  missing: [],
  hours: { plannedMinutes: 720 },
  hourlyRateCents: 1600,
  hourlyRateDate: '2026-11-30',
  components: {
    base: 18000,
    allowance: 1000,
    overtime: 1200,
    surchargeTaxFree: 2500,
    surchargeTaxable: 300,
    benefitsTotal: 2600,
  },
  grossCents: 25600,
  netCents: 22000,
  tax: { lohnsteuer: 0, soli: 0, kirchensteuer: 0 },
  sv: { an: { total: 3600 } },
  employerContributionsCents: 5200,
  employerTotalCents: 30800,
  checks: {
    minimumWage: [
      {
        code: 'minimum_wage',
        date: '2026-11-01',
        message: 'Grundlohn unter Mindestlohn – prüfen.',
      },
    ],
    minijob: { status: 'over', overCents: 670 },
    benefitLimit: {
      warnings: [
        {
          code: 'benefit_limit_exceeded',
          message: 'Freigrenze überschritten.',
        },
      ],
    },
    nightWithoutSurcharge: [
      {
        code: 'night_work_without_profile',
        date: '2026-11-07',
        shiftId: 1,
        message: 'Ausgleich für Nachtarbeit geregelt?',
      },
    ],
  },
}
const unknown: PayrollPeriod = {
  ...full,
  status: 'no-wage',
  missing: ['hourly-wage', 'tax-profile'],
  hourlyRateCents: null,
  hourlyRateDate: null,
  components: { ...full.components, base: null },
  grossCents: null,
  netCents: null,
  employerContributionsCents: null,
  employerTotalCents: null,
  checks: {
    minimumWage: [],
    minijob: null,
    benefitLimit: { warnings: [] },
    nightWithoutSurcharge: [],
  },
}
const total = (value: number | null, openCount = 0): PayrollTotal => ({
  value,
  openCount,
  minimum: openCount > 0,
})
const totals: PayrollTotals = {
  hours: { plannedMinutes: total(1400) },
  components: {
    base: total(18000, 1),
    allowance: total(2000),
    overtime: total(2400),
    surchargeTaxFree: total(5000),
    surchargeTaxable: total(600),
    benefitsTotal: total(5200),
  },
  grossCents: total(25600, 1),
  netCents: total(22000, 1),
  tax: { lohnsteuer: total(0), soli: total(0), kirchensteuer: total(0) },
  sv: { an: { total: total(7200) } },
  employerContributionsCents: total(5200, 1),
  employerTotalCents: total(31900, 1),
}
const berndTotals: PayrollTotals = {
  ...totals,
  grossCents: total(null, 1),
  netCents: total(null, 1),
  employerContributionsCents: total(null, 1),
  employerTotalCents: total(null, 1),
}
const current: PayrollOverview = {
  month: '2026-11',
  today: '2026-11-10',
  phase: 'current',
  area: 'alle',
  period: { from: '2026-11-01', to: '2026-11-30' },
  rows: [
    {
      employeeId: 1,
      displayName: 'Vera Beispiel',
      area: 'verkauf',
      estimated: true,
      phase: 'current',
      asOf: '2026-11-10',
      full,
      toDate: {
        ...full,
        grossCents: 11000,
        netCents: 9700,
        hourlyRateDate: '2026-11-10',
        employerTotalCents: 13100,
        checks: unknown.checks,
      },
    },
    {
      employeeId: 2,
      displayName: 'Bernd Muster',
      area: 'backstube',
      estimated: true,
      phase: 'current',
      asOf: '2026-11-10',
      full: unknown,
      toDate: unknown,
    },
  ],
  totals: {
    full: totals,
    toDate: {
      ...totals,
      grossCents: total(11000, 1),
      employerTotalCents: total(14200, 1),
      employerContributionsCents: total(2100, 1),
    },
  },
}

function renderPage(
  page: React.ReactElement = <StundenClient month="2026-11" view="lohn" />
) {
  return render(
    <WithSession value={fakeSession({ role: 'inhaber' })}>{page}</WithSession>
  )
}

beforeEach(() => {
  mockReplace.mockReset()
  jest.mocked(todayIso).mockReturnValue(current.today)
  jest
    .mocked(dienstplanApi.fetchHoursOverview)
    .mockReset()
    .mockImplementation(async (period) => hoursOverview(period))
  jest.mocked(dienstplanApi.fetchZeiterfassungStatus).mockResolvedValue({
    status: 'no-config',
    error: null,
    message: null,
    lastAttemptAt: null,
    lastSuccessAt: null,
    failingSince: null,
    coverage: null,
    unmatchedPersons: { count: 0, personIds: [] },
  })
  get.mockReset().mockResolvedValue({ success: true, data: current })
})

afterEach(() => {
  window.matchMedia = originalMatchMedia
})

it('zeigt Warnbanner, Lohnjournal und die API-Summen in beiden Zeiträumen', async () => {
  renderPage()
  const table = within(
    await screen.findByRole('table', { name: 'Lohnjournal' })
  )
  expect(
    screen.getByText('Geschätzt nach Dienstplan - keine Lohnabrechnung')
  ).toBeVisible()
  expect(screen.getByRole('button', { name: 'Bis heute' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  expect(table.getByRole('row', { name: /Vera Beispiel/ })).toHaveTextContent(
    '110,00 €'
  )
  expect(table.getByRole('link', { name: 'Vera Beispiel' })).toHaveAttribute(
    'href',
    '/admin/dienstplan/stunden/1?monat=2026-11'
  )
  expect(table.getByRole('row', { name: /Summe/ })).toHaveTextContent(
    'mind. 142,00 €'
  )
  expect(
    screen.queryByText('Hinweise zur Lohnschätzung')
  ).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Ganzer Monat geplant' }))
  expect(
    table.getAllByRole('columnheader').map((header) => header.textContent)
  ).toEqual(['Person', ...Object.values(PAYROLL_LABELS)])
  expect(
    table.getByRole('columnheader', { name: /Minijob-Pauschsteuer/ })
  ).toBeVisible()
  expect(table.getByRole('row', { name: /Vera Beispiel/ })).toHaveTextContent(
    '256,00 €'
  )
  expect(table.getByRole('row', { name: /Vera Beispiel/ })).toHaveTextContent(
    'Stand 30.11.2026'
  )
  expect(table.getByRole('row', { name: /Summe/ })).toHaveTextContent(
    'mind. 319,00 €'
  )
  expect(
    screen.getByRole('heading', { name: 'Davon AG-Anteile' }).parentElement
  ).toHaveTextContent('mind. 52,00 €')
  expect(
    screen.getByRole('heading', { name: 'Steuerfreie Zuschläge' }).parentElement
  ).toHaveTextContent('50,00 €')
  for (const warning of [
    /Grundlohn unter Mindestlohn/,
    /Monatsgrenze um 6,70 € überschritten/,
    /Freigrenze überschritten/,
    /Ausgleich für Nachtarbeit geregelt/,
  ])
    expect(screen.getByText(warning)).toBeVisible()
  expect(get).toHaveBeenCalledTimes(1)
  expect(get).toHaveBeenCalledWith('/api/dienstplan/lohn', { monat: '2026-11' })
  expect(dienstplanApi.fetchHoursOverview).not.toHaveBeenCalled()
  expect(dienstplanApi.fetchZeiterfassungStatus).not.toHaveBeenCalled()
})

it('erklärt offene Beträge pro Zelle und in der Summe', async () => {
  renderPage()
  const row = within(await screen.findByRole('row', { name: /Bernd Muster/ }))
  const base = row.getByRole('button', {
    name: 'Erklärung für Bernd Muster – Grundlohn',
  })
  expect(base.closest('td')).toHaveTextContent('offen')
  fireEvent.click(base)
  const dialog = within(screen.getByRole('dialog', { name: 'Grundlohn' }))
  expect(dialog.getByText('Der benötigte Stundenlohn fehlt.')).toBeVisible()
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  )
  const sum = within(screen.getByRole('row', { name: /Summe/ }))
  fireEvent.click(
    sum.getByRole('button', { name: 'Erklärung zur Summe – Netto' })
  )
  expect(screen.getByRole('dialog')).toHaveTextContent(
    'Bei einer Person ist der Wert ganz oder teilweise offen.'
  )
})

it('zeigt den Sachbezug bei einer Vertragslücke offen und den bekannten Teil in der Summe', async () => {
  const [person] = current.rows
  const gap = {
    ...unknown,
    components: { ...unknown.components, benefitsTotal: null },
    missing: ['benefit-contract', 'hourly-wage'],
  }
  get.mockResolvedValue({
    success: true,
    data: {
      ...current,
      rows: [{ ...person, full: gap, toDate: gap }],
      totals: {
        ...current.totals,
        toDate: {
          ...totals,
          components: { ...totals.components, benefitsTotal: total(1200, 1) },
        },
      },
    },
  })
  renderPage()
  const row = within(await screen.findByRole('row', { name: /Vera Beispiel/ }))
  const info = row.getByRole('button', {
    name: 'Erklärung für Vera Beispiel – Sachbezug',
  })
  expect(info.closest('td')).toHaveTextContent('offen')
  const sumInfo = within(screen.getByRole('row', { name: /Summe/ })).getByRole(
    'button',
    { name: 'Erklärung zur Summe – Sachbezug' }
  )
  expect(sumInfo.closest('td')).toHaveTextContent('mind. 12,00 €')
  fireEvent.click(info)
  expect(screen.getByRole('dialog', { name: 'Sachbezug' })).toHaveTextContent(
    'Für die Sachbezüge fehlt ein gültiger Vertragsstand.'
  )
})

it('erklärt die Untergrenze der Arbeitgeberkosten im Midijob 2027 mit Faktor F', async () => {
  const [person] = current.rows
  const midijob = {
    ...full,
    status: 'no-config' as const,
    missing: ['pap', 'faktor-f'],
    message: 'Programmablaufplan für 2027 nicht hinterlegt.',
    grossCents: 72000,
    employerTotalCents: 72000,
    employerContributionsCents: null,
    minimum: true,
  }
  get.mockResolvedValue({
    success: true,
    data: {
      ...current,
      month: '2027-02',
      period: { from: '2027-02-01', to: '2027-02-28' },
      phase: 'future',
      rows: [
        { ...person, phase: 'future', full: midijob, toDate: null, asOf: null },
      ],
      totals: { full: totals, toDate: null },
    },
  })
  renderPage(<StundenClient month="2027-02" view="lohn" />)
  const row = within(await screen.findByRole('row', { name: /Vera Beispiel/ }))
  const info = row.getByRole('button', {
    name: 'Erklärung für Vera Beispiel – Kosten Arbeitgeber',
  })
  expect(info.closest('td')).toHaveTextContent('mind. 720,00 €')
  fireEvent.click(info)
  const dialog = screen.getByRole('dialog', { name: 'Kosten Arbeitgeber' })
  expect(dialog).toHaveTextContent(
    'Der Faktor F für den Übergangsbereich fehlt.'
  )
  expect(dialog).not.toHaveTextContent('Programmablaufplan')
})

it('zeigt am Handy aufklappbare Karten mit den drei Kernwerten', async () => {
  window.matchMedia = jest.fn().mockImplementation((query) => ({
    ...originalMatchMedia(query),
    matches: query.includes('max-width:599.95px'),
  }))
  renderPage()
  const card = within(
    await screen.findByRole('article', { name: 'Vera Beispiel' })
  )
  expect(
    screen.queryByRole('table', { name: 'Lohnjournal' })
  ).not.toBeInTheDocument()
  for (const label of ['Brutto', 'Netto', 'Kosten Arbeitgeber'])
    expect(card.getByText(label)).toBeVisible()
  expect(card.queryByText('Stundensatz')).not.toBeInTheDocument()
  fireEvent.click(card.getByRole('button', { name: 'Details anzeigen' }))
  expect(await card.findByText('Stundensatz')).toBeVisible()
  expect(card.getByText(/Minijob-Pauschsteuer/)).toBeVisible()
  expect(card.getByText('16,00 €/h')).toBeVisible()
  expect(card.getByRole('link', { name: 'Vera Beispiel' })).toHaveAttribute(
    'href',
    '/admin/dienstplan/stunden/1?monat=2026-11'
  )
})

it('liest sicht aus der URL, wechselt die Ansicht und filtert Zeilen und Summen über area', async () => {
  renderPage(
    await StundenPage({
      searchParams: Promise.resolve({
        monat: '2026-11',
        sicht: ['lohn', 'stunden'],
      }),
    })
  )
  expect(
    await screen.findByRole('table', { name: 'Lohnjournal' })
  ).toBeVisible()
  expect(screen.getByRole('button', { name: 'Lohn' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  get.mockResolvedValue({
    success: true,
    data: {
      ...current,
      area: 'backstube',
      rows: [current.rows[1]],
      totals: { full: berndTotals, toDate: berndTotals },
    },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Backstube' }))
  expect(get).toHaveBeenLastCalledWith('/api/dienstplan/lohn', {
    monat: '2026-11',
    area: 'backstube',
  })
  expect(mockReplace).toHaveBeenLastCalledWith(
    '/admin/dienstplan/stunden?monat=2026-11&bereich=backstube&sicht=lohn',
    { scroll: false }
  )
  expect(await screen.findByRole('row', { name: /Bernd Muster/ })).toBeVisible()
  expect(
    screen.queryByRole('row', { name: /Vera Beispiel/ })
  ).not.toBeInTheDocument()
  expect(
    screen.getByRole('heading', { name: 'Personalkosten' }).parentElement
  ).toHaveTextContent('offen')
  fireEvent.click(screen.getByRole('button', { name: 'Stunden' }))
  expect(mockReplace).toHaveBeenLastCalledWith(
    '/admin/dienstplan/stunden?monat=2026-11&bereich=backstube&sicht=stunden',
    { scroll: false }
  )
  expect(dienstplanApi.fetchHoursOverview).toHaveBeenCalledWith(
    { month: '2026-11' },
    'backstube'
  )
  expect(
    screen.queryByRole('table', { name: 'Lohnjournal' })
  ).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Lohn' }))
  expect(mockReplace).toHaveBeenLastCalledWith(
    '/admin/dienstplan/stunden?monat=2026-11&bereich=backstube&sicht=lohn',
    { scroll: false }
  )
  expect(await screen.findByRole('row', { name: /Bernd Muster/ })).toBeVisible()
})

it('übernimmt ohne URL-Monat den aktuellen Monat der Box und zeigt Fehler mit Wiederholung', async () => {
  jest.mocked(todayIso).mockReturnValue('2026-10-31')
  get
    .mockRejectedValueOnce(new Error('Lohnschätzung derzeit nicht verfügbar.'))
    .mockResolvedValueOnce({
      success: true,
      data: { ...current, month: '2026-10' },
    })
  renderPage(<StundenClient view="lohn" />)
  expect(
    await screen.findByText('Lohnschätzung derzeit nicht verfügbar.')
  ).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
  expect(
    await screen.findByRole('table', { name: 'Lohnjournal' })
  ).toBeVisible()
  expect(get).toHaveBeenNthCalledWith(2, '/api/dienstplan/lohn', {
    monat: '2026-10',
  })
  expect(get).toHaveBeenNthCalledWith(3, '/api/dienstplan/lohn', {
    monat: '2026-11',
  })
  expect(screen.getByTestId('month-navigator-value')).toHaveTextContent(
    'November 2026'
  )
})
