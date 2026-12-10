import React from 'react'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import * as dienstplan from '../../../../../lib/dienstplanApi'
import {
  fakeSession,
  WithSession,
} from '../../../../../lib/testing/fakeSession'
import { overview } from '../../dienstplanTestFixtures'
import RechnerPage from './page'
import RechnerClient from './RechnerClient'
import { calculatePayroll, type CalculatorResult } from './rechnerApi'

jest.mock('next/navigation', () => ({
  usePathname: () => '/admin/dienstplan/stunden/rechner',
}))
jest.mock('../../../../../lib/dienstplanApi', () => ({
  ...jest.requireActual('../../../../../lib/dienstplanApi'),
  fetchEmployees: jest.fn(),
  listSurchargeProfiles: jest.fn(),
}))
jest.mock('./rechnerApi', () => ({ calculatePayroll: jest.fn() }))

const calculate = jest.mocked(calculatePayroll)
const estimated = {
  estimated: true,
  month: '2026-02',
  person: null,
  assumptions: { source: 'open', profile: null },
  rows: [
    {
      employment: 'minijob',
      status: 'unreachable',
      message:
        'Das Wunsch-Netto ist mit dieser Beschäftigungsart nicht erreichbar.',
    },
    {
      employment: 'midijob',
      status: 'ok',
      baseGrossCents: 94228,
      grossCents: 98450,
      netCents: 84500,
      payoutCents: 82000,
      hourlyCents: 1208,
      employerTotalCents: 118215,
      marginalEmployerCents: 160,
      netBaseCents: 80278,
      taxFreeBenefitCents: 2500,
      taxFreeSurchargeCents: 1722,
      benefitCents: 2500,
    },
    {
      employment: 'versicherungspflichtig',
      status: 'no-config',
      message: 'Lohnsteuer offen.',
    },
  ],
} satisfies CalculatorResult

function choose(label: string, value: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }))
  fireEvent.click(screen.getByRole('option', { name: value }))
}

function enter(label: RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

function show(page: React.ReactElement) {
  return render(
    <WithSession value={fakeSession({ role: 'inhaber' })}>{page}</WithSession>
  )
}

beforeEach(() => {
  calculate.mockReset()
  jest
    .mocked(dienstplan.fetchEmployees)
    .mockResolvedValue(overview({ month: '2026-02' }).employees)
  jest
    .mocked(dienstplan.listSurchargeProfiles)
    .mockResolvedValue([{ id: 8, name: 'Test-Nachtprofil', rules: [] }])
})

it('zeigt den Stunden-Reiter und rechnet Wunsch-Netto mit ausdrücklich eingetragenen Annahmen', async () => {
  calculate.mockImplementation(async (input) => ({
    ...estimated,
    assumptions: { source: 'assumption', profile: input.assumption ?? null },
  }))
  show(
    await RechnerPage({ searchParams: Promise.resolve({ monat: '2026-02' }) })
  )
  expect(
    within(
      screen.getByRole('navigation', { name: 'Dienstplan-Reiter' })
    ).getByRole('link', { name: 'Stunden & Lohn', current: 'page' })
  ).toHaveAttribute('href', '/admin/dienstplan/stunden?monat=2026-02')

  choose('Steuer- und SV-Merkmale', 'Als Annahme eingeben')
  enter(/^Steuerklasse$/, '1')
  choose('Kirchensteuerpflicht', 'Nein')
  enter(/^Wunsch-Netto \(€\)/, '845,00')
  enter(/^Wochenstunden$/, '18')
  enter(/^Sachbezug pro Monat/, '25,00')
  enter(/^Typische Nachtstunden/, '3,5')
  await waitFor(() =>
    expect(
      screen.getByRole('combobox', { name: 'Zuschlagsprofil' })
    ).not.toHaveAttribute('aria-disabled', 'true')
  )
  choose('Zuschlagsprofil', 'Test-Nachtprofil')
  enter(/^Typischer Beginn$/, '22:30')
  enter(/^Typisches Ende$/, '02:30')
  fireEvent.click(screen.getByRole('button', { name: 'Berechnen' }))

  expect(
    await screen.findByText('Geschätztes Ergebnis für Februar 2026')
  ).toBeVisible()
  expect(calculate).toHaveBeenCalledWith({
    month: '2026-02',
    direction: 'net-to-gross',
    targetNetCents: 84500,
    weeklyHours: 18,
    benefitCents: 2500,
    assumption: expect.objectContaining({
      taxClass: 1,
      churchTax: false,
      kvAdditionalRate: null,
    }),
    surcharges: {
      profileId: 8,
      weeklyHours: 3.5,
      startTime: '22:30',
      endTime: '02:30',
    },
  })
  expect(screen.getByText('Annahme')).toBeVisible()
  expect(
    screen.getByText(/Steuerklasse 1 · Kirchensteuerpflicht nein/)
  ).toBeVisible()
  expect(screen.getByText('845,00 €')).toBeVisible()
  expect(screen.getByText('820,00 €')).toBeVisible()
  expect(screen.getByText('12,08 €/h')).toBeVisible()
  expect(screen.getByText(/1 € mehr netto kostet 1,60 €/)).toBeVisible()
  expect(
    screen.getByText(/Steuerfrei obendrauf · Nachtzuschläge 17,22 €/)
  ).toBeVisible()
  expect(
    screen.getByText(/mit dieser Beschäftigungsart nicht erreichbar/)
  ).toBeVisible()
  expect(screen.getByText('Lohnsteuer offen.')).toBeVisible()
})

it('sendet bei Brutto → Netto die Person und zeigt ihren bestätigten Stand über den Ergebnissen', async () => {
  const person = overview({ month: '2026-02' }).employees[0]
  calculate.mockResolvedValue({
    ...estimated,
    person: {
      id: person.id,
      name: person.displayName,
      confirmedEmploymentType: 'midijob',
      profileDate: '2026-02-25',
    },
    assumptions: { source: 'employee', profile: null },
  })
  show(<RechnerClient initialMonth="2026-02" />)
  choose('Rechenrichtung', 'Brutto → Netto')
  choose('Steuer- und SV-Merkmale', 'Aus Person übernehmen')
  await screen.findByRole('combobox', { name: 'Person' })
  choose('Person', person.displayName)
  enter(/^Monatsgrundbrutto/, '942,28')
  fireEvent.click(screen.getByRole('button', { name: 'Berechnen' }))

  expect(
    await screen.findByText(/Bestätigte Beschäftigungsart Midijob/)
  ).toBeVisible()
  expect(screen.getByText(/Stand ab 25.02.2026/)).toBeVisible()
  expect(screen.getAllByRole('heading', { level: 3 })[0]).toHaveTextContent(
    'Midijob'
  )
  expect(calculate).toHaveBeenCalledWith({
    month: '2026-02',
    direction: 'gross-to-net',
    grossCents: 94228,
    employeeId: person.id,
    benefitCents: null,
    weeklyHours: null,
  })
})

it('zeigt den Hinweis zur Untergrenze, zur PAP-Rundung und zum Rechnerlimit je Art', async () => {
  const lower = 'Ziel liegt unter dem kleinsten Netto dieser Art.'
  const rounding =
    'Ziel wegen eines Rundungssprungs der Lohnsteuer um 0,03 € überschritten.'
  const limit =
    'Rechnerlimit erreicht. Das Nettoziel liegt außerhalb des Suchbereichs.'
  calculate.mockResolvedValue({
    ...estimated,
    rows: [
      {
        employment: 'minijob',
        status: 'ok',
        message: lower,
        overshootCents: 500,
      },
      {
        employment: 'midijob',
        status: 'ok',
        message: rounding,
        overshootCents: 3,
      },
      {
        employment: 'versicherungspflichtig',
        status: 'calculator-limit',
        message: limit,
      },
    ],
  })
  show(<RechnerClient initialMonth="2026-02" />)
  enter(/^Wunsch-Netto \(€\)/, '450')
  fireEvent.click(screen.getByRole('button', { name: 'Berechnen' }))

  expect(await screen.findByText(lower)).toBeVisible()
  expect(screen.getByText(rounding)).toBeVisible()
  const limited = screen.getByText(limit).closest('section')
  expect(limited).not.toHaveTextContent('Arbeitgeberkosten')
})

it('zeigt offene Merkmale und übernimmt Fehlermeldungen der API', async () => {
  calculate
    .mockResolvedValueOnce({
      ...estimated,
      rows: [
        {
          employment: 'minijob',
          status: 'no-tax-profile',
          message: 'Netto offen – Steuer- und SV-Merkmale fehlen.',
          netCents: null,
        },
      ],
    })
    .mockRejectedValueOnce(new Error('Bitte gib einen gültigen Betrag an.'))
  show(<RechnerClient initialMonth="2026-02" />)
  enter(/^Wunsch-Netto \(€\)/, '560')
  fireEvent.click(screen.getByRole('button', { name: 'Berechnen' }))
  expect(
    await screen.findByText('Netto offen – Steuer- und SV-Merkmale fehlen.')
  ).toBeVisible()
  expect(calculate).toHaveBeenCalledWith({
    month: '2026-02',
    direction: 'net-to-gross',
    targetNetCents: 56000,
    weeklyHours: null,
    benefitCents: null,
  })
  fireEvent.click(screen.getByRole('button', { name: 'Berechnen' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Bitte gib einen gültigen Betrag an.'
  )
  expect(
    screen.queryByText('Netto offen – Steuer- und SV-Merkmale fehlen.')
  ).not.toBeInTheDocument()
})
