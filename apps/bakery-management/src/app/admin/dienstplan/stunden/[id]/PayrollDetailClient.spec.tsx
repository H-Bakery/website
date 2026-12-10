import React from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { apiClient } from '@bakery/shared/data-access'
import type { PayrollDetail } from '../../../../../lib/lohnApi'
import {
  fakeSession,
  WithSession,
} from '../../../../../lib/testing/fakeSession'
import PayrollDetailClient from './PayrollDetailClient'
import { PayrollPreview } from './PayrollPreview'
import PayrollDetailPage from './page'

const mockPush = jest.fn()
const mockNotFound = jest.fn(() => {
  throw new Error('Nicht gefunden')
})

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => '/admin/dienstplan/stunden/1',
  notFound: () => mockNotFound(),
}))

const shares = { kv: 900, rv: 850, av: 200, pv: 350, total: 2300 }
const detail: PayrollDetail = {
  employeeId: 1,
  displayName: 'Vera Beispiel',
  area: 'backstube',
  month: '2026-02',
  period: { from: '2026-02-01', to: '2026-02-28' },
  today: '2026-02-15',
  estimated: true,
  phase: 'current',
  asOf: '2026-02-15',
  toDate: null,
  statement: {
    grossCents: 50000,
    netCents: 45000,
    payoutCents: null,
    employerTotalCents: 55000,
  },
  full: {
    status: 'ok',
    estimated: true,
    missing: [],
    minimum: false,
    minimumWageOpen: [],
    hourlyRateDate: '2026-02-28',
    hourlyRateCents: 1600,
    hours: { plannedMinutes: 600, overtimeMinutes: 0 },
    baseWork: {
      allPlanned: false,
      rates: [{ hourlyRateCents: 1600, minutes: 600 }],
    },
    paidAbsence: [],
    overtimeMode: 'auszahlung',
    overtimeRateCents: 1600,
    contracts: [
      {
        from: '2026-02-01',
        to: '2026-02-14',
        validFrom: '2026-01-01',
        employmentType: 'minijob',
        weeklyHours: 8,
      },
      {
        from: '2026-02-15',
        to: '2026-02-28',
        validFrom: '2026-02-15',
        employmentType: 'teilzeit',
        weeklyHours: 10,
      },
    ],
    components: {
      base: 16000,
      allowance: 0,
      surchargeTaxFree: 800,
      surchargeTaxable: 160,
      overtime: 0,
      mealBenefit: 0,
      benefit: 0,
      benefitsTotal: 0,
    },
    grossCents: 16960,
    grossMinimumCents: null,
    netCents: 14660,
    payoutCents: 14660,
    payoutDeductions: { meal: 0, benefit: 0 },
    deductionsCents: 0,
    tax: { lohnsteuer: 0, soli: 0, kirchensteuer: 0 },
    sv: {
      an: shares,
      ag: shares,
      levies: { u1: 200, u2: 100, insolvency: 20 },
      flatTaxCents: 0,
    },
    surcharges: {
      hourlyOnly: false,
      minutes: {
        estg_night_25: 120,
        estg_night_40: 0,
        estg_sunday_50: 0,
        estg_holiday_125: 0,
        estg_holiday_150: 0,
      },
      paidWindows: [
        {
          kind: 'nacht',
          fromTime: '20:00',
          toTime: '06:00',
          minutes: 120,
          percent: 30,
          hourlyBaseCents: 1600,
        },
      ],
      warnings: [],
    },
    employerContributionsCents: 2620,
    employerTotalCents: 19580,
    checks: {
      minimumWage: [],
      minijob: null,
      benefitLimit: { warnings: [] },
      nightWithoutSurcharge: [],
    },
    assumptions: [],
    notes: [],
    parameters: {
      year: 2026,
      stand: '2026-12-09',
      wageTax: 'Lohnsteuer nach PAP 2026',
    },
  },
}

const open: PayrollDetail = {
  ...detail,
  month: '2027-01',
  period: { from: '2027-01-01', to: '2027-01-31' },
  statement: null,
  full: {
    ...detail.full,
    contracts: [],
    status: 'no-config',
    netCents: null,
    payoutCents: null,
    missing: ['tax-profile', 'pap'],
    parameters: {
      year: 2027,
      stand: '2026-12-09',
      wageTax:
        'Lohnsteuer 2027 offen – der endgültige Programmablaufplan 2027 ist noch nicht veröffentlicht.',
    },
  },
}

const get = jest.spyOn(apiClient, 'get')
beforeEach(() => {
  jest.clearAllMocks()
})
afterAll(() => get.mockRestore())

it('öffnet die Person unter Stunden & Lohn und vergleicht die vier Monatsbeträge', async () => {
  get.mockResolvedValue({ success: true, data: detail })
  const page = await PayrollDetailPage({
    params: Promise.resolve({ id: '1' }),
    searchParams: Promise.resolve({ monat: '2026-02' }),
  })
  render(
    <WithSession value={fakeSession({ role: 'inhaber' })}>{page}</WithSession>
  )
  await screen.findByRole('heading', { name: 'Vera Beispiel' })
  expect(get).toHaveBeenCalledWith('/api/dienstplan/lohn/1', {
    monat: '2026-02',
  })
  expect(screen.getByRole('link', { name: 'Stunden & Lohn' })).toHaveAttribute(
    'aria-current',
    'page'
  )
  expect(
    screen.getByRole('link', { name: 'Zur Lohnübersicht' })
  ).toHaveAttribute(
    'href',
    '/admin/dienstplan/stunden?monat=2026-02&sicht=lohn'
  )
  expect(
    screen.getByRole('columnheader', { name: 'Abrechnung des Steuerberaters' })
  ).toBeVisible()
  for (const [label, estimate, statement] of [
    ['Brutto', '169,60', '500,00'],
    ['Netto', '146,60', '450,00'],
    ['Auszahlung', '146,60', 'offen'],
    ['Kosten Arbeitgeber', '195,80', '550,00'],
  ]) {
    const cells = within(
      screen.getByRole('row', { name: new RegExp(`^${label} `) })
    ).getAllByRole('cell')
    expect(cells[0]).toHaveTextContent(estimate)
    expect(cells[1]).toHaveTextContent(statement)
  }
  expect(
    screen.getByRole('row', { name: /15.02.2026.*Teilzeit/ })
  ).toBeVisible()
  expect(
    screen.getByRole('row', { name: /Nacht · 20:00–06:00/ })
  ).toHaveTextContent('30 %')
  const print = jest.spyOn(window, 'print').mockImplementation(() => undefined)
  fireEvent.click(screen.getByRole('button', { name: 'Lohnvorschau drucken' }))
  expect(print).toHaveBeenCalledTimes(1)
  print.mockRestore()
})

it('blättert über die URL und ersetzt beim Monatswechsel die alten Beträge und den Ausdruck', async () => {
  get
    .mockResolvedValueOnce({ success: true, data: detail })
    .mockResolvedValueOnce({ success: true, data: open })
  const view = render(
    <WithSession value={fakeSession({ role: 'inhaber' })}>
      <PayrollDetailClient id={1} month="2026-02" />
    </WithSession>
  )
  await screen.findByRole('heading', { name: 'Vera Beispiel' })
  fireEvent.click(screen.getByRole('button', { name: 'Voriger Monat' }))
  expect(mockPush).toHaveBeenLastCalledWith(
    '/admin/dienstplan/stunden/1?monat=2026-01',
    { scroll: false }
  )
  fireEvent.click(screen.getByRole('button', { name: 'Nächster Monat' }))
  expect(mockPush).toHaveBeenLastCalledWith(
    '/admin/dienstplan/stunden/1?monat=2026-03',
    { scroll: false }
  )
  view.rerender(
    <WithSession value={fakeSession({ role: 'inhaber' })}>
      <PayrollDetailClient id={1} month="2027-01" />
    </WithSession>
  )
  expect(screen.queryByTestId('payroll-preview')).not.toBeInTheDocument()
  expect(await screen.findByText('Abrechnung fehlt')).toBeVisible()
  expect(
    screen.queryByRole('columnheader', {
      name: 'Abrechnung des Steuerberaters',
    })
  ).not.toBeInTheDocument()
  expect(get).toHaveBeenLastCalledWith('/api/dienstplan/lohn/1', {
    monat: '2027-01',
  })
  expect(screen.getByRole('row', { name: /^Netto / })).toHaveTextContent(
    'Die Steuer- und SV-Merkmale fehlen.'
  )
})

it('lehnt einen ungültigen Personenpfad ab', async () => {
  await expect(
    PayrollDetailPage({
      params: Promise.resolve({ id: 'probe' }),
      searchParams: Promise.resolve({}),
    })
  ).rejects.toThrow('Nicht gefunden')
})

describe('Lohnvorschau', () => {
  it.each([detail, open])('liegt mit Stempel für $month im DOM', (value) => {
    render(<PayrollPreview detail={value} />)
    const print = screen.getByTestId('payroll-preview')
    expect(print).not.toBeVisible()
    expect(within(print).getByText('keine Lohnabrechnung')).toBeInTheDocument()
    expect(print.querySelector('style')).toHaveTextContent('Erstellt am')
    expect(print.querySelector('style')).toHaveTextContent('counter(page)')
    expect(print).toHaveTextContent(value.full.parameters.wageTax ?? '')
    expect(print).not.toHaveTextContent('Abrechnung des Steuerberaters')
  })

  it('druckt offenes Netto mit fehlenden Merkmalen', () => {
    render(<PayrollPreview detail={open} />)
    const print = screen.getByTestId('payroll-preview')
    const netto = within(print)
      .getByText('Netto', { selector: 'th' })
      .closest('tr')
    expect(netto).toHaveTextContent('offen')
    expect(netto).toHaveTextContent('Die Steuer- und SV-Merkmale fehlen.')
  })
})
