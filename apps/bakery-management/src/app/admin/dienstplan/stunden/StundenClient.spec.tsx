import React from 'react'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { todayIso } from '../../../../lib/backzettelFormat'
import * as dienstplanApi from '../../../../lib/dienstplanApi'
import { fakeSession, WithSession } from '../../../../lib/testing/fakeSession'
import { MONTH_RANGE, overview } from '../dienstplanTestFixtures'
import StundenClient from './StundenClient'
import StundenPage from './page'

const mockReplace = jest.fn()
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
  saveBenefitOverride: jest.fn(),
  deleteBenefitOverride: jest.fn(),
}))
jest.mock('./abgleich/AbgleichSection', () => ({ AbgleichSection: () => null }))
jest.mock('./lohnAbrechnungApi', () => ({
  ...jest.requireActual('./lohnAbrechnungApi'),
  fetchPayrollMonth: async (month: string) => ({
    month,
    employees: [],
    months: [],
    audit: [],
  }),
}))
jest.mock('./PlanIstPanel', () => ({ PlanIstPanel: () => null }))
const api = jest.mocked(dienstplanApi)

function renderPage(page: React.ReactElement, contentWidth = 358) {
  return render(
    <main
      ref={(main) => {
        if (main)
          Object.defineProperty(main, 'clientWidth', { value: contentWidth })
      }}
    >
      <WithSession value={fakeSession({ role: 'inhaber' })}>{page}</WithSession>
    </main>
  )
}

function renderHours(
  props: { month?: string; area?: string } = { month: '2026-11' },
  contentWidth?: number
) {
  return renderPage(<StundenClient {...props} />, contentWidth)
}

beforeEach(() => {
  mockReplace.mockReset()
  jest.mocked(todayIso).mockReturnValue('2026-11-10')
  api.fetchHoursOverview
    .mockReset()
    .mockImplementation(async (period) => overview(period))
  api.fetchZeiterfassungStatus.mockReset().mockResolvedValue({
    status: 'no-config',
    error: null,
    message: null,
    lastAttemptAt: null,
    lastSuccessAt: null,
    failingSince: null,
    coverage: null,
    unmatchedPersons: { count: 0, personIds: [] },
  })
})

it('liest Monat und Bereich aus der URL, markiert den Reiter und wechselt den Filter', async () => {
  renderPage(
    await StundenPage({
      searchParams: Promise.resolve({
        monat: ['2026-11', '2026-10'],
        bereich: 'verkauf',
      }),
    })
  )
  const nav = within(
    screen.getByRole('navigation', { name: 'Dienstplan-Reiter' })
  )
  expect(
    nav.getByRole('link', { name: 'Stunden & Lohn', current: 'page' })
  ).toBeVisible()
  expect(nav.getByRole('link', { name: 'Plan' })).toHaveAttribute(
    'href',
    '/admin/dienstplan?ansicht=monat&monat=2026-11&bereich=verkauf'
  )
  expect(
    screen.getByRole('link', { name: 'Brutto-Netto-Rechner' })
  ).toHaveAttribute('href', '/admin/dienstplan/stunden/rechner?monat=2026-11')
  expect(await screen.findByTestId('overview-3')).toBeVisible()
  expect(
    await screen.findByText('Abrechnung 11/2026: 0 von 0 erfasst')
  ).toBeVisible()
  expect(api.fetchHoursOverview).toHaveBeenCalledWith(
    { month: '2026-11' },
    'verkauf'
  )
  expect(screen.getByRole('button', { name: 'Verkauf' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )

  const base = overview({ month: '2026-11' })
  api.fetchHoursOverview.mockResolvedValue({
    ...base,
    area: 'backstube',
    employees: base.employees.filter((person) => person.area === 'backstube'),
    rows: base.rows.filter((row) => row.employeeId === 4),
  })
  fireEvent.click(screen.getByRole('button', { name: 'Backstube' }))
  expect(mockReplace).toHaveBeenLastCalledWith(
    '/admin/dienstplan/stunden?monat=2026-11&bereich=backstube',
    { scroll: false }
  )
  expect(api.fetchHoursOverview).toHaveBeenLastCalledWith(
    { month: '2026-11' },
    'backstube'
  )
  expect(await screen.findByTestId('overview-4')).toBeVisible()
  expect(screen.queryByTestId('overview-3')).not.toBeInTheDocument()
})

it('liest sicht=abgleich und behält die Ansicht beim Monatswechsel', async () => {
  renderPage(
    await StundenPage({
      searchParams: Promise.resolve({ monat: '2026-11', sicht: 'abgleich' }),
    })
  )
  expect(screen.getByRole('button', { name: 'Abgleich' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  expect(screen.getByRole('button', { name: 'Stunden' })).toHaveAttribute(
    'aria-pressed',
    'false'
  )
  expect(
    screen.queryByRole('button', { name: 'Verkauf' })
  ).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Voriger Monat' }))
  expect(mockReplace).toHaveBeenLastCalledWith(
    '/admin/dienstplan/stunden?monat=2026-10&sicht=abgleich',
    { scroll: false }
  )
  expect(api.fetchHoursOverview).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Stunden' }))
  expect(mockReplace).toHaveBeenLastCalledWith(
    '/admin/dienstplan/stunden?monat=2026-10&sicht=stunden',
    { scroll: false }
  )
})

it.each(['2026-13', '1500-11', 'falsch', undefined])(
  'zeigt bei Monat %s den aktuellen Monat der Box',
  async (month) => {
    renderHours({ month })
    expect(await screen.findByTestId('total-plan-month')).toHaveTextContent(
      'November'
    )
    expect(screen.getByTestId('month-navigator-value')).toHaveTextContent(
      'November 2026'
    )
    expect(screen.getByRole('button', { name: 'Heute' })).toBeDisabled()
    expect(api.fetchHoursOverview).toHaveBeenLastCalledWith(
      { month: MONTH_RANGE.from.slice(0, 7) },
      undefined
    )
  }
)

it.each([
  ['2026-12-03', '2026-12'],
  ['2101-12-03', '2100-12'],
])(
  'zeigt bei Geräte-Datum %s den Monat der Box erst mit dessen Stunden',
  async (deviceDate, probeMonth) => {
    jest.mocked(todayIso).mockReturnValue(deviceDate)
    const boxOverview = overview({ month: '2026-11' })
    let resolve!: (value: dienstplanApi.HoursOverview) => void
    const promise = new Promise<dienstplanApi.HoursOverview>((done) => {
      resolve = done
    })
    api.fetchHoursOverview
      .mockResolvedValueOnce({
        ...boxOverview,
        periods: {
          week: null,
          month: { from: `${probeMonth}-01`, to: `${probeMonth}-31` },
        },
      })
      .mockReturnValueOnce(promise)
    renderHours({ area: 'verkauf' })
    expect(api.fetchHoursOverview).toHaveBeenNthCalledWith(
      1,
      { month: probeMonth },
      'verkauf'
    )
    await waitFor(() => {
      expect(api.fetchHoursOverview).toHaveBeenNthCalledWith(
        2,
        { month: '2026-11' },
        'verkauf'
      )
    })
    expect(
      screen.queryByTestId('month-navigator-value')
    ).not.toBeInTheDocument()
    expect(screen.queryByTestId('total-plan-month')).not.toBeInTheDocument()

    resolve(boxOverview)
    expect(
      await screen.findByTestId('month-navigator-value')
    ).toHaveTextContent('November 2026')
    expect(screen.getByTestId('total-plan-month')).toHaveTextContent(
      'Plan November bis heute'
    )
    expect(screen.getByRole('link', { name: 'Plan' })).toHaveAttribute(
      'href',
      '/admin/dienstplan?ansicht=monat&monat=2026-11&bereich=verkauf'
    )
  }
)

it('zeigt keine Stunden, wenn zwischen den Antworten ein neuer Box-Monat beginnt', async () => {
  jest.mocked(todayIso).mockReturnValue('2026-10-28')
  const november = overview({ month: '2026-11' })
  api.fetchHoursOverview
    .mockResolvedValueOnce({
      ...november,
      periods: { week: null, month: { from: '2026-10-01', to: '2026-10-31' } },
    })
    .mockResolvedValueOnce({ ...november, today: '2026-12-01' })
  renderHours({})
  expect(
    await screen.findByText(
      'Das Datum der Box hat sich geändert. Versuch es erneut.'
    )
  ).toBeVisible()
  expect(screen.queryByTestId('month-navigator-value')).not.toBeInTheDocument()
  expect(screen.queryByTestId('total-plan-month')).not.toBeInTheDocument()
})

it('blättert monatsweise und springt mit Heute zurück, der Bereich bleibt in der URL', async () => {
  renderHours({ month: '2026-11', area: 'verkauf' })
  await screen.findByTestId('total-plan-month')
  fireEvent.click(screen.getByRole('button', { name: 'Voriger Monat' }))
  expect(screen.getByTestId('month-navigator-value')).toHaveTextContent(
    'Oktober 2026'
  )
  expect(mockReplace).toHaveBeenLastCalledWith(
    '/admin/dienstplan/stunden?monat=2026-10&bereich=verkauf',
    { scroll: false }
  )
  expect(api.fetchHoursOverview).toHaveBeenLastCalledWith(
    { month: '2026-10' },
    'verkauf'
  )
  fireEvent.click(screen.getByRole('button', { name: 'Nächster Monat' }))
  expect(screen.getByTestId('month-navigator-value')).toHaveTextContent(
    'November 2026'
  )
  fireEvent.click(screen.getByRole('button', { name: 'Nächster Monat' }))
  fireEvent.click(screen.getByRole('button', { name: 'Heute' }))
  expect(mockReplace).toHaveBeenLastCalledWith(
    '/admin/dienstplan/stunden?monat=2026-11&bereich=verkauf',
    { scroll: false }
  )
  await screen.findByTestId('total-plan-month')
})

it('zeigt den Ladefehler der API und lädt auf Wunsch erneut', async () => {
  api.fetchHoursOverview.mockRejectedValueOnce(
    new Error('Stunden konnten nicht geladen werden.')
  )
  renderHours()
  expect(
    await screen.findByText('Stunden konnten nicht geladen werden.')
  ).toBeVisible()
  expect(screen.queryByTestId('total-plan-month')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
  expect(await screen.findByTestId('total-plan-month')).toBeVisible()
})

it('zeigt Monatsstunden, geschätzte Bezahlung und Lohnkosten je Person', async () => {
  renderHours()
  const section = await screen.findByTestId('hours-overview')
  const people = await within(section).findByRole('group', {
    name: 'Stunden und Lohn je Person',
  })
  // Verkauf zuerst, wie im Raster
  expect(
    within(people)
      .getAllByTestId(/^overview-\d+$/)
      .map((r) => r.dataset.testid)
  ).toEqual(['overview-3', 'overview-5', 'overview-4'])
  expect(screen.getByTestId('overview-wage-3')).toHaveTextContent('13,90 €/h')
  expect(screen.getByTestId('overview-wage-4')).toHaveTextContent('offen')
  expect(screen.getByTestId('overview-diff-month-3')).toHaveTextContent(
    '+2:30 h'
  )
  const erikaPay = screen.getByTestId('overview-pay-month-3')
  expect(erikaPay).toHaveTextContent('≈ 34,75 €')
  // Intl setzt ein geschütztes Leerzeichen vor das €
  expect(erikaPay).toHaveAttribute(
    'title',
    expect.stringMatching(/^2:30 h × 13,90\s€\/h$/)
  )
  // ohne Stundenlohn: offen, nie 0 €
  const maxPay = screen.getByTestId('overview-pay-month-4')
  expect(maxPay).toHaveTextContent('Stundenlohn offen')
  expect(maxPay).not.toHaveTextContent('€')
  // ohne Soll: offen, keine Schätzung
  expect(screen.getByTestId('overview-diff-month-5')).toHaveTextContent(
    'Soll offen'
  )
  expect(screen.getByTestId('overview-pay-month-5')).toHaveTextContent(
    'Soll offen'
  )
  // Summen: ein Lohn fehlt → „mind.“ und wie viele offen sind
  expect(screen.getByTestId('total-pay-month')).toHaveTextContent(
    'mind. 34,75 €'
  )
  expect(screen.getByTestId('total-pay-month')).toHaveTextContent(
    '1 × Stundenlohn offen'
  )
  expect(screen.getByTestId('total-pay-month')).toHaveTextContent('geschätzt')
  expect(screen.getByTestId('total-plan-month')).toHaveTextContent('274:10 h')
  // bezahlt wird der Monat bis heute (netto), die Woche ist ein Richtwert
  expect(section).toHaveTextContent(
    'November 2026 · bis heute (10.11.) · wird bezahlt'
  )
  expect(screen.getByTestId('total-pay-month')).toHaveTextContent(
    'Überstunden November bis heute'
  )
  expect(screen.getByTestId('total-pay-month')).toHaveTextContent(
    'netto im Monat'
  )
  // Lohnkosten: nur bekannte Löhne, mit offenen „mind.“; ganzer Monat daneben
  const cost = screen.getByTestId('total-cost-month')
  expect(cost).toHaveTextContent('Lohnkosten November bis heute')
  expect(cost).toHaveTextContent('mind. 1.702,75 €')
  expect(cost).toHaveTextContent('1 × Lohnkosten offen')
  const full = screen.getByTestId('total-full-month')
  expect(full).toHaveTextContent('316:40 h')
  expect(full).toHaveTextContent('Soll 283:20 h (ohne 1 offen)')
  expect(full).toHaveTextContent('Lohnkosten (geschätzt) mind. 2.085,00 €')
  expect(screen.getByTestId('overview-full-3')).toHaveTextContent(
    'Plan 150:00 hSoll 120:00 h'
  )
  expect(screen.getByTestId('overview-cost-3')).toHaveTextContent(
    '≈ 1.702,75 €'
  )
  expect(screen.getByTestId('overview-full-3')).toHaveTextContent(
    'Lohnkosten (geschätzt) ≈ 2.085,00 €'
  )
  // ohne Stundenlohn: Lohnkosten offen, nie 0 €; ohne Plan 0 €
  expect(screen.getByTestId('overview-cost-4')).toHaveTextContent(
    'Stundenlohn offen'
  )
  expect(screen.getByTestId('overview-cost-4')).not.toHaveTextContent('€')
  expect(screen.getByTestId('overview-cost-5')).toHaveTextContent('0,00 €')
  expect(screen.queryByTestId('minijob-notice')).not.toBeInTheDocument()
})

it('beschriftet die Werte in der Tabelle einzeln und nennt den gewerteten Zeitraum', async () => {
  renderHours({ month: '2026-11' }, 1112)
  const table = within(
    await screen.findByRole('table', { name: 'Stunden und Lohn je Person' })
  )
  expect(table.getAllByRole('columnheader')).toHaveLength(10)
  expect(
    table.getByRole('columnheader', { name: 'Sachbezug Ganzer Monat' })
  ).toBeVisible()
  for (const label of [
    'Plan',
    'Soll',
    'Differenz',
    'Überstunden (geschätzt)',
    'Lohnkosten (geschätzt)',
  ]) {
    expect(
      table.getByRole('columnheader', { name: `${label} bis heute (10.11.)` })
    ).toBeVisible()
  }
  expect(
    table.getByRole('columnheader', { name: 'Ganzer Monat' })
  ).toBeVisible()

  const employee = within(table.getByTestId('overview-3'))
  expect(employee.getByRole('cell', { name: '122:30 h' })).toBeVisible()
  expect(employee.getByRole('cell', { name: '120:00 h' })).toBeVisible()
  expect(employee.getByRole('cell', { name: '+2:30 h' })).toBeVisible()
})

it('zeigt auf Tabletbreite Karten mit beschrifteten Stunden, Schätzungen und Minijob', async () => {
  const base = overview({ month: '2026-11' })
  api.fetchHoursOverview.mockResolvedValue({
    ...base,
    rows: base.rows.map((row) =>
      row.hourlyWageCents === null
        ? {
            ...row,
            month: {
              ...row.month,
              minijob: {
                status: 'no-wage',
                limitCents: 60300,
                plannedCostCents: null,
                otherMinijobCents: null,
                totalCents: null,
                overCents: null,
                remainingCents: null,
              },
            },
          }
        : row
    ),
  })
  renderHours({ month: '2026-11' }, 772)
  const employee = within(await screen.findByTestId('overview-4'))
  expect(
    screen.queryByRole('table', { name: 'Stunden und Lohn je Person' })
  ).not.toBeInTheDocument()
  expect(employee.getAllByRole('term').map((term) => term.textContent)).toEqual(
    [
      'Stundenlohn',
      'Plan bis heute (10.11.)',
      'Soll bis heute (10.11.)',
      'Differenz',
      'Überstunden (geschätzt)',
      'Lohnkosten (geschätzt) bis heute (10.11.)',
      'Zuschläge (geschätzt) Prognose · ganzer Monat',
      'Sachbezug Ganzer Monat',
      'Ganzer Monat',
      'Minijob',
    ]
  )
  expect(employee.getByTestId('overview-minijob-4')).toHaveTextContent(
    'Minijob-Grenze offen'
  )
})

it('zeigt im vergangenen Monat den ganzen Monat und meldet fehlende Überstunden', async () => {
  const base = overview({ month: '2026-11' })
  api.fetchHoursOverview.mockResolvedValue({
    ...base,
    today: '2026-12-03',
    rows: base.rows.map((row) => ({
      ...row,
      month: {
        ...row.month,
        ...row.month.full,
        phase: 'past',
        asOf: null,
        wageCost: { toDate: null, full: row.month.wageCost.full },
        pay: {
          status: 'no-overtime',
          overtimeMinutes: 0,
          amountCents: 0,
          hourlyWageCents: row.hourlyWageCents,
        },
      },
    })),
    totals: {
      ...base.totals,
      month: { ...base.totals.month, phase: 'past', asOf: null },
    },
  })
  renderHours({ month: '2026-11' }, 1112)
  expect(
    await screen.findByRole('columnheader', { name: 'Plan ganzer Monat' })
  ).toBeVisible()
  expect(
    screen.getByRole('columnheader', {
      name: 'Lohnkosten (geschätzt) ganzer Monat',
    })
  ).toBeVisible()
  expect(screen.getByTestId('overview-pay-month-3')).toHaveTextContent(
    'keine Überstunden'
  )
  expect(screen.queryByTestId('overview-full-3')).not.toBeInTheDocument()
})

it('öffnet Monatsdetails und den Weg ins Mitarbeiterprofil', async () => {
  renderHours()
  fireEvent.click(await screen.findByTestId('hours-open-3'))
  const drawer = within(await screen.findByTestId('hours-drawer'))
  expect(drawer.getByText('Erika Beispiel')).toBeInTheDocument()
  expect(drawer.getByTestId('drawer-wage')).toHaveTextContent('13,90 €/h')
  expect(drawer.queryByTestId('drawer-week')).not.toBeInTheDocument()
  const month = within(drawer.getByTestId('drawer-month'))
  expect(month.getByTestId('drawer-pay')).toHaveTextContent('≈ 34,75 €')
  expect(month.getByText('2:30 h × 13,90 €/h')).toBeInTheDocument()
  expect(
    month.getByRole('heading', {
      name: 'Monat November 2026 · bis heute (10.11.)',
    })
  ).toBeInTheDocument()
  expect(month.getByTestId('drawer-full')).toHaveTextContent(
    '150:00 h / 120:00 h'
  )
  expect(month.getByTestId('drawer-cost')).toHaveTextContent('≈ 1.702,75 €')
  expect(month.getByTestId('drawer-cost-full')).toHaveTextContent(
    '≈ 2.085,00 €'
  )
  expect(month.getByText('150:00 h × 13,90 €/h')).toBeInTheDocument()
  expect(month.queryByTestId('drawer-minijob')).not.toBeInTheDocument()
  expect(drawer.getByText(/keine Lohnabrechnung/)).toBeInTheDocument()
  expect(drawer.getByText(/Bezahlt wird der Monat/)).toBeInTheDocument()
  expect(drawer.getByRole('link', { name: 'Zum Profil' })).toHaveAttribute(
    'href',
    '/admin/dienstplan/mitarbeiter/3'
  )
  fireEvent.click(drawer.getByRole('button', { name: 'Schließen' }))
  await waitFor(() =>
    expect(screen.queryByTestId('hours-drawer')).not.toBeInTheDocument()
  )
})

it.each([
  ['ohne Jahresprognose', false, false],
  ['mit vollständigen Angaben', true, false],
  ['mit offenem Nebenverdienst', true, true],
])(
  'zeigt die monatliche Minijob-Warnung %s',
  async (_label, withForecast, incomplete) => {
    const forecast: dienstplanApi.MinijobYearForecast = {
      year: 2026,
      totalCents: 680000,
      limitCents: 723600,
      overLimit: false,
      monthsOver: 3,
      otherMinijobTotalCents: 90000,
      months: [
        {
          month: '2026-10',
          source: 'ist-plan',
          earningsCents: 312000,
          otherMinijobCents: incomplete ? null : 0,
          status: 'over',
        },
        {
          month: '2026-11',
          source: 'plan',
          earningsCents: 61500,
          otherMinijobCents: 0,
          status: 'over',
        },
        {
          month: '2026-12',
          source: 'vertrag',
          earningsCents: 306500,
          otherMinijobCents: 90000,
          status: 'over',
        },
      ],
    }
    api.fetchHoursOverview.mockImplementation(async (period) => {
      const base = overview(period)
      return {
        ...base,
        rows: base.rows.map((r) =>
          r.employeeId === 4
            ? {
                ...r,
                minijobYearForecast: withForecast ? forecast : null,
                month: {
                  ...r.month,
                  minijob: {
                    status: 'over' as const,
                    limitCents: 60300,
                    plannedCostCents: 61500,
                    otherMinijobCents: 0,
                    totalCents: 61500,
                    overCents: 1200,
                    remainingCents: 0,
                  },
                },
              }
            : r
        ),
        totals: {
          ...base.totals,
          month: {
            ...base.totals.month,
            minijob: {
              count: 1,
              overCount: 1,
              openCount: 0,
              limitCents: 60300,
            },
          },
        },
      }
    })
    renderHours()
    const notice = await screen.findByTestId('minijob-notice')
    const qualifier = 'nach den bekannten Angaben'
    const yearHint = `Monat über der Grenze - im Jahresschnitt noch darunter${
      incomplete ? ` (${qualifier})` : ''
    }`
    expect(notice).toHaveTextContent(
      withForecast ? yearHint : 'Über der Minijob-Grenze (603,00 € im Monat'
    )
    expect(notice).toHaveTextContent('Max Muster')
    if (!incomplete) expect(notice).not.toHaveTextContent(qualifier)
    const line = screen.getByTestId('overview-minijob-4')
    expect(line).toHaveAttribute('data-status', 'over')
    expect(line).toHaveTextContent(
      withForecast ? yearHint : 'über der Minijob-Grenze (603,00 €) um 12,00 €'
    )
    if (withForecast) {
      expect(
        screen.getByText('6.800,00 € von 7.236,00 € (Prognose)')
      ).toBeVisible()
      expect(
        screen.getByText(/Mehr als zwei Monate.*Steuerberater klären/)
      ).toBeVisible()
      expect(
        screen.queryByText('Über der Minijob-Jahresgrenze.')
      ).not.toBeInTheDocument()
      fireEvent.click(screen.getByText('Monatswerte für Max Muster'))
      const table = within(
        screen.getByRole('table', {
          name: 'Minijob-Monatswerte 2026 für Max Muster',
        })
      )
      expect(table.getByText('Plan (vergangen)')).toBeVisible()
      expect(table.getByText('Plan')).toBeVisible()
      const december = within(table.getByRole('row', { name: /Dezember/ }))
      expect(december.getByText('nach Vertrag')).toBeVisible()
      expect(december.getByText('900,00 €')).toBeVisible()
    }
    fireEvent.click(screen.getByTestId('hours-open-4'))
    const drawer = within(await screen.findByTestId('hours-drawer'))
    expect(drawer.getByTestId('drawer-minijob')).toHaveTextContent(
      withForecast ? yearHint : 'über der Minijob-Grenze'
    )
  }
)

it('zeigt eine offene Minijob-Prüfung bei fehlenden Zuschlagsbeträgen an', async () => {
  const base = overview({ month: '2026-11' })
  const minijob = {
    status: 'no-surcharges' as const,
    limitCents: 60300,
    plannedCostCents: null,
    otherMinijobCents: null,
    totalCents: null,
    overCents: null,
    remainingCents: null,
  }
  api.fetchHoursOverview.mockResolvedValue({
    ...base,
    rows: base.rows.map((row) =>
      row.employeeId === 4 ? { ...row, month: { ...row.month, minijob } } : row
    ),
    totals: {
      ...base.totals,
      month: {
        ...base.totals.month,
        minijob: { count: 1, overCount: 0, openCount: 1, limitCents: 60300 },
      },
    },
  })
  renderHours()
  expect(await screen.findByTestId('minijob-notice')).toHaveTextContent(
    'Minijob-Grenze offen für Max Muster'
  )
  expect(screen.getByTestId('overview-minijob-4')).toHaveTextContent(
    'beitragspflichtige Zuschläge offen'
  )
})

it('Info-Knopf erklärt die Minijob-Grenze mit dem Wert aus der API', async () => {
  api.fetchHoursOverview.mockImplementation(async (period) => {
    const base = overview(period)
    return {
      ...base,
      totals: {
        ...base.totals,
        month: {
          ...base.totals.month,
          // ein anderer Wert als 603 €: der Text nimmt die Zahl der API
          minijob: {
            count: 1,
            overCount: 0,
            openCount: 1,
            limitCents: 63300,
          },
        },
      },
    }
  })
  renderHours()
  const notice = await screen.findByTestId('minijob-notice')
  const button = within(notice).getByRole('button', {
    name: 'Erklärung: Minijob-Grenze',
  })
  expect(button).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(button)
  const popover = await screen.findByRole('dialog', {
    name: 'Minijob-Grenze',
  })
  expect(popover).toHaveTextContent('Die Monatsgrenze beträgt 633,00 €')
  expect(popover).toHaveTextContent('Stand 2026')
  expect(popover).toHaveTextContent(
    'geplanten Verdienst des ganzen Monats einschließlich beitragspflichtiger Zuschläge'
  )
  expect(popover).not.toHaveTextContent('603')
  fireEvent.keyDown(popover, { key: 'Escape' })
  await waitFor(() =>
    expect(
      screen.queryByRole('dialog', { name: 'Minijob-Grenze' })
    ).not.toBeInTheDocument()
  )
})

it('„So rechnet die App“: eingeklappt, aufgeklappt alle Regeln', async () => {
  renderHours()
  const box = await screen.findByTestId('hours-how-it-works')
  const toggle = within(box).getByRole('button', {
    name: 'So rechnet die App',
  })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(box).not.toHaveTextContent('Zwischen den Monaten')
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(box).toHaveTextContent('Bis heute oder ganzer Monat')
  expect(box).toHaveTextContent(
    'Minusstunden einer Woche gleichen Überstunden einer anderen Woche im selben Monat aus'
  )
  expect(box).toHaveTextContent('Zwischen den Monaten wird nichts übertragen')
  expect(box).toHaveTextContent('Ohne Zuschläge')
  expect(box).toHaveTextContent('keine Lohnabrechnung')
  expect(box).toHaveTextContent('Die Monatsgrenze beträgt 603,00 € (Stand 2026')
  // Info-Knopf an der Kennzahl: dieselben Texte
  fireEvent.click(
    within(screen.getByTestId('total-pay-month')).getByRole('button', {
      name: 'Erklärung: Überstunden im Monat',
    })
  )
  expect(
    await screen.findByRole('dialog', { name: 'Überstunden im Monat' })
  ).toHaveTextContent('Bezahlt wird der Monat')
})

it('künftiger Monat: nur geplant gegen Soll, noch keine Überstunden', async () => {
  api.fetchHoursOverview.mockImplementation(async (period) => {
    const base = overview(period)
    const future = (m: dienstplanApi.MonthHours): dienstplanApi.MonthHours => ({
      ...m.full,
      phase: 'future',
      asOf: null,
      full: m.full,
      pay: {
        status: 'future',
        overtimeMinutes: null,
        hourlyWageCents: m.pay.hourlyWageCents,
        amountCents: null,
      },
      wageCost: { toDate: null, full: m.wageCost.full },
      minijob: null,
      contractChange: null,
    })
    return {
      ...base,
      rows: base.rows.map((r) => ({ ...r, month: future(r.month) })),
      totals: {
        ...base.totals,
        month: {
          ...base.totals.month,
          plannedMinutes: 19000,
          targetMinutes: 17000,
          overtimeMinutes: null,
          amountCents: null,
          estimatedCount: 0,
          missingWageCount: 0,
          phase: 'future',
          asOf: null,
          wageCost: {
            toDate: null,
            full: { amountCents: 208500, missingWageCount: 1 },
          },
        },
      },
    }
  })
  renderHours({ month: '2026-11' }, 1112)
  expect(
    await screen.findByRole('columnheader', { name: 'Plan geplant' })
  ).toBeVisible()
  const pay = await screen.findByTestId('total-pay-month')
  expect(pay).toHaveTextContent('noch keine')
  expect(pay).toHaveTextContent('Monat noch nicht begonnen')
  expect(pay).not.toHaveTextContent('€')
  expect(screen.getByTestId('total-cost-month')).toHaveTextContent(
    'Lohnkosten November geplant'
  )
  expect(screen.getByTestId('total-cost-month')).toHaveTextContent(
    'mind. 2.085,00 €'
  )
  expect(screen.queryByTestId('total-full-month')).not.toBeInTheDocument()
  expect(screen.getByTestId('overview-diff-month-3')).toHaveTextContent(
    '+30:00 h'
  )
  expect(screen.getByTestId('overview-pay-month-3')).toHaveTextContent(
    'Monat noch nicht begonnen'
  )
  expect(screen.queryByTestId('overview-full-3')).not.toBeInTheDocument()
})

it.each([358, 1100])(
  'zeigt den Vertragswechsel und die Lohnbasis bei %i px Inhalt',
  async (width) => {
    const overviewData = overview({ month: '2026-11' })
    const { month } = overviewData.rows[0]
    month.contractChange = {
      hours: true,
      wage: true,
      type: false,
      dates: ['2026-11-02', '2026-11-15'],
    }
    month.pay.wageChangedInMonth = true
    api.fetchHoursOverview.mockResolvedValue(overviewData)
    renderHours({ month: '2026-11' }, width)
    const row = within(await screen.findByTestId('overview-3'))
    const chip = row.getByRole('link', { name: 'Vertrag geändert ab 02.11.' })
    expect(chip).toHaveAttribute(
      'href',
      '/admin/dienstplan/mitarbeiter/3#vertragsstaende'
    )
    fireEvent.mouseOver(chip)
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Wochenstunden, Stundenlohn · 02.11., 15.11.'
    )
    expect(row.getByTestId('overview-pay-month-3')).toHaveTextContent(
      'Stundenlohn am Monatsletzten'
    )
  }
)

it('zeigt die Zuschlagsprognose, Nachtarbeitshinweise und getrennte Beträge', async () => {
  const surcharge: dienstplanApi.MonthSurcharges = {
    projected: true,
    contractStatus: 'ok',
    taxStatus: 'ok',
    hourlyOnly: true,
    contractualCents: 1688,
    taxFreeCents: 1406,
    svFreeCents: 1200,
    taxableCents: 281,
    svLiableCents: 488,
    minutes: {
      estg_night_25: 225,
      estg_night_40: 0,
      estg_sunday_50: 0,
      estg_holiday_125: 0,
      estg_holiday_150: 0,
      arbzg_night: 180,
    },
    ruleMinutes: {
      nacht: 0,
      nacht_0_4: 225,
      sonntag: 0,
      feiertag: 0,
      feiertag_hoch: 0,
    },
    warnings: [
      {
        code: 'night_start_not_before_midnight',
        shiftId: 16,
        date: '2026-11-07',
        message:
          'Beginn vor 0 Uhr nicht erfasst - 40 % nur teilweise steuerfrei',
      },
    ],
  }
  api.fetchHoursOverview.mockImplementation(async (period) => {
    const base = overview(period)
    return {
      ...base,
      rows: base.rows.map((row) => ({
        ...row,
        month: {
          ...row.month,
          surcharges:
            row.employeeId === 3
              ? surcharge
              : {
                  ...surcharge,
                  contractStatus: 'no-profile',
                  taxStatus: 'no-profile',
                  hourlyOnly: false,
                  contractualCents: null,
                  taxFreeCents: null,
                  svFreeCents: null,
                  taxableCents: null,
                  svLiableCents: null,
                  ruleMinutes: {
                    nacht: null,
                    nacht_0_4: null,
                    sonntag: null,
                    feiertag: null,
                    feiertag_hoch: null,
                  },
                  warnings: [
                    {
                      code: 'night_work_without_profile',
                      shiftId: 17,
                      date: '2026-11-07',
                      message:
                        'Ausgleich für Nachtarbeit geregelt? Zuschlag oder freie Tage (§ 6 Abs. 5 ArbZG)',
                    },
                  ],
                },
        },
      })),
    }
  })
  renderHours({ month: '2026-11' }, 1200)
  expect(
    await screen.findByRole('columnheader', {
      name: /Zuschläge \(geschätzt\).*Prognose/,
    })
  ).toBeVisible()
  expect(screen.getByTestId('overview-surcharges-3')).toHaveTextContent(
    '16,88 €'
  )
  expect(screen.getByTestId('overview-surcharges-3')).toHaveTextContent(
    surcharge.warnings[0].message
  )
  expect(screen.getByTestId('overview-surcharges-4')).toHaveTextContent(
    'Ausgleich für Nachtarbeit geregelt?'
  )
  fireEvent.click(screen.getByTestId('hours-open-3'))
  const details = within(await screen.findByTestId('drawer-month'))
  expect(
    details.getByRole('heading', {
      name: /Lohnkosten \(geschätzt, ohne Zuschläge\)/,
    })
  ).toBeVisible()
  expect(
    screen.getByText(/Geschätzt nach Plan, keine Lohnabrechnung/)
  ).not.toHaveTextContent('ohne Zuschläge')
  expect(details.getByText('Steuerfrei')).toBeVisible()
  expect(details.getByText('Beitragsfrei')).toBeVisible()
  expect(details.getByText('Steuerpflichtig')).toBeVisible()
  expect(details.getByText('Beitragspflichtig')).toBeVisible()
  expect(details.getByText('2,81 €')).toBeVisible()
  expect(details.getByText(/allein auf dem Stundensatz/)).toBeVisible()
})

it('zeigt den Sachbezug, bearbeitet die Abweichung für den gewählten Monat und lädt nach dem Löschen neu', async () => {
  const base = overview({ month: '2026-11' })
  const adjusted = (
    manual: dienstplanApi.BenefitOverride | null
  ): dienstplanApi.HoursOverview => ({
    ...base,
    rows: base.rows.map((row) =>
      row.employeeId !== 3
        ? row
        : {
            ...row,
            month: {
              ...row.month,
              benefits: {
                minijobVoucher: false,
                meal: {
                  status: 'ok',
                  amountCents: manual?.mealCents ?? 7100,
                  grossCents: manual?.mealCents ?? 7100,
                  minijobCents: 0,
                  payoutDeductionCents: manual?.mealCents ?? 7100,
                  taxableCents: manual?.mealCents ?? 7100,
                  svLiableCents: manual?.mealCents ?? 7100,
                },
                benefit: {
                  status: 'open',
                  kind: 'gutschein',
                  amountCents: 5000,
                  grossCents: 5000,
                  minijobCents: 0,
                  payoutDeductionCents: 5000,
                  limitCents: 5000,
                  taxableCents: null,
                  svLiableCents: null,
                  warnings: [
                    {
                      code: 'benefit_unconfirmed',
                      message: 'Die Bestätigung vom Steuerberater fehlt.',
                    },
                  ],
                },
              },
              benefitOverride: manual,
            },
          }
    ),
  })
  api.fetchHoursOverview.mockResolvedValue(adjusted(null))
  api.saveBenefitOverride.mockImplementation(async (_id, _month, input) => {
    api.fetchHoursOverview.mockResolvedValue(adjusted(input))
    return input
  })
  api.deleteBenefitOverride.mockImplementation(async () => {
    api.fetchHoursOverview.mockResolvedValue(adjusted(null))
    return null
  })
  renderHours()
  expect(await screen.findByTestId('overview-benefits-3')).toHaveTextContent(
    'Verpflegung 71,00 €'
  )
  expect(screen.getByTestId('overview-benefits-3')).toHaveTextContent(
    'Gutschein 50,00 €Steuerfreiheit offen'
  )
  fireEvent.click(screen.getByTestId('hours-open-3'))
  expect(
    await screen.findByText('Die Bestätigung vom Steuerberater fehlt.')
  ).toBeVisible()
  fireEvent.click(
    screen.getByRole('button', { name: 'Monatsabweichung eintragen' })
  )
  const dialog = within(
    screen.getByRole('dialog', { name: 'Sachbezug ändern · November 2026' })
  )
  expect(dialog.getByRole('button', { name: 'Speichern' })).toBeDisabled()
  const meal = dialog.getByLabelText('Abweichender Verpflegungswert (€)')
  fireEvent.change(meal, { target: { value: '1,234' } })
  expect(dialog.getByRole('button', { name: 'Speichern' })).toBeDisabled()
  fireEvent.change(meal, { target: { value: '0' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
  await waitFor(() =>
    expect(api.saveBenefitOverride).toHaveBeenCalledWith(3, '2026-11', {
      mealCents: 0,
      benefitCents: null,
    })
  )
  expect(await screen.findByTestId('overview-benefits-3')).toHaveTextContent(
    'Verpflegung 0,00 €'
  )

  fireEvent.click(
    await screen.findByRole('button', { name: 'Monatsabweichung bearbeiten' })
  )
  expect(
    screen.getByLabelText('Abweichender Verpflegungswert (€)')
  ).toHaveValue('0,00')
  fireEvent.click(screen.getByRole('button', { name: 'Abweichung löschen' }))
  await waitFor(() =>
    expect(api.deleteBenefitOverride).toHaveBeenCalledWith(3, '2026-11')
  )
  expect(await screen.findByTestId('overview-benefits-3')).toHaveTextContent(
    'Verpflegung 71,00 €'
  )
})
