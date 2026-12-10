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
import { ERIKA } from '../../dienstplanTestFixtures'
import RechnerClient from './RechnerClient'
import { calculateScenario, type ScenarioResult } from './szenarioApi'

jest.mock('next/navigation', () => ({
  usePathname: () => '/admin/dienstplan/stunden/rechner',
}))
jest.mock('../../../../../lib/dienstplanApi', () => ({
  ...jest.requireActual('../../../../../lib/dienstplanApi'),
  fetchEmployees: jest.fn(),
  listSurchargeProfiles: jest.fn(),
  listResponsibilityLevels: jest.fn(),
  listContracts: jest.fn(),
  createContract: jest.fn(),
  updateContract: jest.fn(),
}))
jest.mock('./szenarioApi', () => ({ calculateScenario: jest.fn() }))

const contract = {
  id: 1,
  employeeId: ERIKA.id,
  validFrom: '2026-01-01',
  validTo: null,
  current: true,
  employmentType: 'teilzeit',
  employmentConfirmed: true,
  weeklyHours: 20,
  wageMode: 'individuell',
  hourlyWageCents: 1600,
  responsibilityLevelId: null,
  surchargeProfileId: null,
} satisfies dienstplan.EmployeeContract

const amounts = (gross: number, employer: number) => ({
  grossCents: { value: gross },
  employerTotalCents: { value: employer },
  netCents: { value: null },
  payoutCents: { value: null },
})
const comparison = {
  month: {
    base: amounts(0, 0),
    scenario: amounts(160000, 199000),
    delta: amounts(160000, 199000),
  },
  year: {
    base: amounts(0, 0),
    scenario: amounts(1920000, 2388000),
    delta: amounts(1920000, 2388000),
  },
}
const result = {
  month: '2027-02',
  today: '2026-12-10',
  estimated: true,
  scope: 'person',
  row: {
    employeeId: ERIKA.id,
    displayName: ERIKA.displayName,
    comparison,
    modelWork: true,
    baseSource: 'plan',
    baseMinutes: 0,
    scenarioMinutes: 6000,
    hasPlan: false,
    employment: { base: 'teilzeit', scenario: 'teilzeit' },
    messages: ['Lohnsteuer für 2027 offen.'],
    canAdopt: true,
  },
} satisfies ScenarioResult

function openScenario() {
  render(
    <WithSession value={fakeSession({ role: 'inhaber' })}>
      <RechnerClient initialMonth="2027-02" />
    </WithSession>
  )
  fireEvent.click(screen.getByRole('tab', { name: 'Szenario' }))
  return within(screen.getByRole('tabpanel', { name: 'Szenario' }))
}

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(dienstplan.fetchEmployees).mockResolvedValue([ERIKA])
  jest.mocked(dienstplan.listSurchargeProfiles).mockResolvedValue([])
  jest.mocked(dienstplan.listResponsibilityLevels).mockResolvedValue([])
  jest.mocked(dienstplan.listContracts).mockResolvedValue([contract])
  jest
    .mocked(dienstplan.createContract)
    .mockResolvedValue({ data: contract, warnings: [] })
  jest.mocked(calculateScenario).mockResolvedValue(result)
})

it('kombiniert Änderungen, zeigt offene Beträge und übernimmt erst nach Bestätigung im Vertragsdialog', async () => {
  const panel = openScenario()
  await panel.findByRole('option', { name: ERIKA.displayName })
  fireEvent.change(panel.getByLabelText('Person'), {
    target: { value: String(ERIKA.id) },
  })
  fireEvent.change(panel.getByLabelText('Änderung hinzufügen'), {
    target: { value: 'hours' },
  })
  fireEvent.change(panel.getByLabelText('Neue Wochenstunden'), {
    target: { value: '25' },
  })
  fireEvent.change(panel.getByLabelText('Änderung hinzufügen'), {
    target: { value: 'wage' },
  })
  expect(panel.getByLabelText('Individueller Stundenlohn in €')).toBeVisible()
  fireEvent.keyUp(panel.getByLabelText('Änderung Stundenlohn entfernen'), {
    key: 'Delete',
  })
  expect(panel.queryByLabelText('Individueller Stundenlohn in €')).toBeNull()

  fireEvent.click(panel.getByRole('button', { name: 'Szenario berechnen' }))
  expect(await panel.findByText('Lohnsteuer für 2027 offen.')).toBeVisible()
  expect(calculateScenario).toHaveBeenCalledWith({
    month: '2027-02',
    employeeId: ERIKA.id,
    changes: { contract: { weeklyHours: 25 } },
  })
  const monthTable = within(panel.getByRole('table', { name: 'Monat' }))
  expect(monthTable.getByRole('columnheader', { name: 'Basis' })).toBeVisible()
  expect(
    monthTable.getByRole('columnheader', { name: 'Differenz' })
  ).toBeVisible()
  expect(
    within(monthTable.getByRole('row', { name: /^Netto/ })).getAllByText(
      'offen'
    )
  ).toHaveLength(3)
  expect(panel.getByRole('table', { name: 'Jahr (Monat × 12)' })).toBeVisible()
  expect(
    panel.getByText(
      'Keine Schichten im Plan. Das Modell rechnet ohne Zuschläge.'
    )
  ).toBeVisible()

  fireEvent.click(
    panel.getByRole('button', { name: 'Als Vertragsstand übernehmen' })
  )
  const hours = await screen.findByLabelText('Wochenstunden (Soll)')
  const dialog = within(screen.getByRole('dialog', { name: 'Neuer Stand' }))
  expect(hours).toHaveValue('25')
  expect(dialog.getByLabelText(/Gültig ab/)).toHaveValue('2027-02-01')
  expect(dienstplan.createContract).not.toHaveBeenCalled()
  fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
  await waitFor(() =>
    expect(dienstplan.createContract).toHaveBeenCalledWith(
      ERIKA.id,
      expect.objectContaining({ validFrom: '2027-02-01', weeklyHours: 25 })
    )
  )
  expect(await panel.findByText('Vertragsstand gespeichert.')).toBeVisible()
})

it('berechnet den Grundlohn für alle und zeigt die Summe und Personen ohne Vertragsübernahme', async () => {
  jest.mocked(calculateScenario).mockResolvedValue({
    month: result.month,
    today: result.today,
    estimated: true,
    scope: 'grundlohn',
    comparison,
    rows: [{ ...result.row, baseSource: 'ist', baseMinutes: 9405 }],
  })
  const panel = openScenario()
  fireEvent.change(panel.getByLabelText('Szenario für'), {
    target: { value: 'grundlohn' },
  })
  fireEvent.change(panel.getByLabelText('Änderung in €/Std.'), {
    target: { value: '+0,50' },
  })
  fireEvent.click(panel.getByRole('button', { name: 'Szenario berechnen' }))
  expect(await panel.findByRole('heading', { name: 'Summe' })).toBeVisible()
  expect(panel.getByRole('heading', { name: ERIKA.displayName })).toBeVisible()
  expect(panel.getByText(/Ist \(abgeschlossen\)/)).toBeVisible()
  expect(calculateScenario).toHaveBeenCalledWith({
    month: '2027-02',
    changes: { baseRate: { deltaCents: 50 } },
  })
  expect(
    panel.queryByRole('button', { name: 'Als Vertragsstand übernehmen' })
  ).toBeNull()
})

it('zeigt den belegten Eintrittstag vor dem Speichern und bietet eine ausdrückliche Korrektur an', async () => {
  const entryDate = '2027-02-15'
  jest
    .mocked(dienstplan.fetchEmployees)
    .mockResolvedValue([{ ...ERIKA, entryDate }])
  jest
    .mocked(dienstplan.listContracts)
    .mockResolvedValue([{ ...contract, validFrom: entryDate }])
  jest
    .mocked(dienstplan.updateContract)
    .mockResolvedValue({ data: contract, warnings: [] })

  const panel = openScenario()
  await panel.findByRole('option', { name: ERIKA.displayName })
  fireEvent.change(panel.getByLabelText('Person'), {
    target: { value: String(ERIKA.id) },
  })
  fireEvent.change(panel.getByLabelText('Änderung hinzufügen'), {
    target: { value: 'hours' },
  })
  fireEvent.change(panel.getByLabelText('Neue Wochenstunden'), {
    target: { value: '25' },
  })
  fireEvent.click(panel.getByRole('button', { name: 'Szenario berechnen' }))
  fireEvent.click(
    await panel.findByRole('button', { name: 'Als Vertragsstand übernehmen' })
  )

  const warning = await screen.findByText(
    /Für den 15.02.2027 gibt es bereits einen Vertragsstand/
  )
  expect(warning).toBeVisible()
  const draft = within(screen.getByRole('dialog', { name: 'Neuer Stand' }))
  const date = draft.getByLabelText(/Gültig ab/)
  expect(date).toHaveValue(entryDate)
  expect(draft.getByRole('button', { name: 'Speichern' })).toBeDisabled()
  fireEvent.change(date, { target: { value: '2027-02-16' } })
  expect(draft.getByRole('button', { name: 'Speichern' })).toBeEnabled()
  expect(warning).not.toBeInTheDocument()
  fireEvent.change(date, { target: { value: entryDate } })

  fireEvent.click(
    draft.getByRole('button', { name: 'Vorhandenen Stand korrigieren' })
  )
  const correction = within(
    screen.getByRole('dialog', { name: 'Vertragsstand korrigieren' })
  )
  expect(correction.getByText('Gültig ab 15.02.2027')).toBeVisible()
  expect(correction.getByLabelText('Wochenstunden (Soll)')).toHaveValue('25')
  expect(dienstplan.createContract).not.toHaveBeenCalled()
  expect(dienstplan.updateContract).not.toHaveBeenCalled()

  fireEvent.click(correction.getByRole('button', { name: 'Speichern' }))
  expect(await panel.findByText('Vertragsstand gespeichert.')).toBeVisible()
  expect(dienstplan.updateContract).toHaveBeenCalledTimes(1)
  expect(dienstplan.updateContract).toHaveBeenCalledWith(
    ERIKA.id,
    contract.id,
    expect.objectContaining({ weeklyHours: 25 })
  )
  expect(
    jest.mocked(dienstplan.updateContract).mock.calls[0][2]
  ).not.toHaveProperty('validFrom')
  expect(dienstplan.createContract).not.toHaveBeenCalled()
})
