import React from 'react'
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import MitarbeiterProfilClient from './MitarbeiterProfilClient'
import {
  fakeSession,
  WithSession,
} from '../../../../../lib/testing/fakeSession'
import * as dienstplanApi from '../../../../../lib/dienstplanApi'
import * as authApi from '../../../../../lib/authApi'
import { fetchTrainingProfile } from '../../../../../lib/trainingsApi'

jest.mock('next/navigation', () => ({
  usePathname: () => '/admin/dienstplan/mitarbeiter/3',
}))
jest.mock('../../../../../lib/dienstplanApi', () => ({
  ...jest.requireActual('../../../../../lib/dienstplanApi'),
  fetchEmployeeProfile: jest.fn(),
  updateEmployee: jest.fn(),
  listContracts: jest.fn(),
  listTaxProfiles: jest.fn(),
  listResponsibilityLevels: jest.fn(),
  listSurchargeProfiles: jest.fn(),
  createContract: jest.fn(),
  updateContract: jest.fn(),
  deleteContract: jest.fn(),
  saveEntitlement: jest.fn(),
  createAbsence: jest.fn(),
  updateAbsence: jest.fn(),
  deleteAbsence: jest.fn(),
}))
jest.mock('../../../../../lib/authApi', () => ({
  fetchUsers: jest.fn(async () => []),
}))
jest.mock('../../../../../lib/trainingsApi', () => ({
  ...jest.requireActual('../../../../../lib/trainingsApi'),
  fetchTrainingProfile: jest.fn(),
}))
const api = dienstplanApi as jest.Mocked<typeof dienstplanApi>
const auth = authApi as jest.Mocked<typeof authApi>

const NOW = '2026-11-05T08:00:00.000Z'

// Erfundene Person - das Repo ist öffentlich.
const EMPLOYEE: dienstplanApi.Employee = {
  id: 3,
  displayName: 'Erika Beispiel',
  area: 'verkauf',
  color: '#1E88E5',
  employmentType: 'teilzeit',
  weeklyHours: 20,
  hourlyWageCents: null,
  contractValidFrom: '2025-03-01',
  entryDate: '2025-03-01',
  exitDate: null,
  active: true,
  userId: null,
  note: null,
  createdAt: NOW,
  updatedAt: NOW,
}

const CURRENT: dienstplanApi.EmployeeContract = {
  id: 21,
  employeeId: 3,
  current: true,
  validFrom: '2025-03-01',
  validTo: '2026-11-30',
  employmentType: 'teilzeit',
  employmentConfirmed: true,
  weeklyHours: 20,
  hourlyWageCents: 1500,
  wageMode: 'individuell',
  responsibilityLevelId: null,
  surchargeProfileId: null,
}
const FUTURE: dienstplanApi.EmployeeContract = {
  ...CURRENT,
  id: 22,
  current: false,
  validFrom: '2026-12-01',
  validTo: null,
  employmentType: null,
  employmentConfirmed: false,
  weeklyHours: null,
  hourlyWageCents: null,
}

const OPEN_WAGE = { ...CURRENT, validTo: null, hourlyWageCents: null }

const BALANCE_OK: dienstplanApi.VacationBalance = {
  employeeId: 3,
  status: 'ok',
  year: 2026,
  entitlementDays: 24,
  carryoverDays: 3,
  carryoverDeadline: '2026-03-31',
  approvedDays: 5.5,
  plannedDays: 2,
  entitlement: 24,
  months: 12,
  fullYear: true,
  carryoverUsed: 2,
  carryoverExpired: 1,
  carryoverOpen: 0,
  remainingDays: 20.5,
  remainingAfterPlannedDays: 18.5,
}

const BALANCE_NO_CONFIG: dienstplanApi.VacationBalance = {
  ...BALANCE_OK,
  year: 2027,
  status: 'no-config',
  entitlementDays: null,
  carryoverDays: null,
  carryoverDeadline: '2027-03-31',
  approvedDays: 0,
  plannedDays: 1,
  entitlement: null,
  months: 12,
  fullYear: true,
  carryoverUsed: null,
  carryoverExpired: null,
  carryoverOpen: null,
  remainingDays: null,
  remainingAfterPlannedDays: null,
}

const ABSENCE: dienstplanApi.ProfileAbsence = {
  id: 11,
  employeeId: 3,
  type: 'urlaub',
  status: 'genehmigt',
  startDate: '2026-08-04',
  endDate: '2026-08-08',
  halfDay: false,
  days: 5,
  daysInYear: 5,
  note: null,
}

/** Stunden wie von der API (`hoursOverview`), erfundene Zahlen. */
function hours(
  overrides: Partial<dienstplanApi.PeriodHours> = {}
): dienstplanApi.PeriodHours {
  return {
    employeeId: 3,
    from: '2026-11-02',
    to: '2026-11-08',
    weeklyHours: 20,
    plannedMinutes: 1350,
    shiftCount: 4,
    targetMinutes: 1200,
    diffMinutes: 150,
    targetDays: 6,
    creditedDays: 0,
    status: 'ok',
    pay: {
      status: 'no-wage',
      overtimeMinutes: 150,
      hourlyWageCents: null,
      amountCents: null,
    },
    ...overrides,
  }
}

/**
 * Laufender Monat wie von der API (`monthHours`): `h` gilt bis heute
 * (08.11.), `full` für den ganzen Monat.
 */
function monthHours(
  h: dienstplanApi.PeriodHours,
  extra: Partial<dienstplanApi.MonthHours> = {}
): dienstplanApi.MonthHours {
  return {
    ...h,
    phase: 'current',
    asOf: '2026-11-08',
    contractChange: null,
    full: {
      ...h,
      from: '2026-11-01',
      to: '2026-11-30',
      plannedMinutes: 6000,
      targetMinutes: 5600,
      diffMinutes: 400,
    },
    wageCost: {
      toDate: {
        status: 'no-wage',
        plannedMinutes: h.plannedMinutes,
        hourlyWageCents: null,
        amountCents: null,
      },
      full: {
        status: 'no-wage',
        plannedMinutes: 6000,
        hourlyWageCents: null,
        amountCents: null,
      },
    },
    minijob: null,
    ...extra,
  }
}

function profile(
  overrides: Partial<dienstplanApi.EmployeeProfile> = {}
): dienstplanApi.EmployeeProfile {
  return {
    employee: EMPLOYEE,
    year: 2026,
    entitlements: [
      { employeeId: 3, year: 2026, entitlementDays: 24, carryoverDays: 3 },
    ],
    balance: BALANCE_OK,
    absences: [ABSENCE],
    upcomingShifts: [
      {
        id: 21,
        employeeId: 3,
        date: '2026-11-10',
        startTime: '06:00',
        endTime: '12:00',
        breakMinutes: 30,
        minutes: 330,
        breakWarning: null,
        endsNextDay: false,
        endDate: '2026-11-10',
        note: null,
      },
    ],
    hours: {
      week: hours(),
      month: monthHours(
        hours({
          from: '2026-11-01',
          to: '2026-11-08',
          plannedMinutes: 4200,
          targetMinutes: 4600,
          diffMinutes: -400,
          targetDays: 23,
          creditedDays: 1,
          pay: {
            status: 'no-overtime',
            overtimeMinutes: 0,
            hourlyWageCents: null,
            amountCents: 0,
          },
        })
      ),
    },
    closedWeekdays: { weekdays: [1], source: 'default' },
    ...overrides,
  }
}

function renderProfile() {
  return render(
    <WithSession value={fakeSession({ role: 'inhaber' })}>
      <MitarbeiterProfilClient id={3} />
    </WithSession>
  )
}

function dialog() {
  return within(screen.getByRole('dialog'))
}

describe('Dienstplan - Mitarbeiterprofil', () => {
  beforeEach(() => {
    jest.mocked(fetchTrainingProfile).mockResolvedValue({
      today: '2026-11-15',
      required: true,
      obligations: [],
      warnings: [],
      trainings: [],
      alert: null,
    })
    jest.restoreAllMocks()
    api.fetchEmployeeProfile.mockReset().mockResolvedValue(profile())
    api.listTaxProfiles.mockResolvedValue([])
    api.updateEmployee.mockReset()
    api.listResponsibilityLevels.mockReset().mockResolvedValue([])
    api.listSurchargeProfiles.mockReset().mockResolvedValue([])
    api.listContracts.mockReset().mockResolvedValue([OPEN_WAGE])
    api.createContract.mockReset()
    api.updateContract.mockReset()
    api.deleteContract.mockReset()
    api.saveEntitlement.mockReset()
    api.createAbsence.mockReset()
    api.updateAbsence.mockReset()
    api.deleteAbsence.mockReset()
    auth.fetchUsers.mockResolvedValue([])
  })

  it('zeigt Stammdaten, Urlaubskonto, Abwesenheiten und kommende Schichten', async () => {
    renderProfile()
    expect(
      await screen.findByRole('heading', { name: 'Erika Beispiel' })
    ).toBeInTheDocument()
    expect(api.fetchEmployeeProfile).toHaveBeenCalledWith(3, undefined)
    expect(screen.getByText('Teilzeit')).toBeInTheDocument()
    expect(screen.getByText('01.03.2025')).toBeInTheDocument()

    // Urlaub zählt in Öffnungstagen, nicht in Arbeitstagen der Person.
    expect(
      screen.getByText(
        'Öffnungstage (Samstag zählt, 24./31.12. halb); genehmigter und geplanter Urlaub getrennt.'
      )
    ).toBeInTheDocument()
    expect(screen.getByTestId('balance-entitlement')).toHaveTextContent('24')
    expect(screen.getByTestId('balance-carryover')).toHaveTextContent('3')
    expect(screen.getByTestId('balance-approved')).toHaveTextContent('5,5')
    // Wie in der Jahresansicht: „genehmigt“ zählt auch Kommendes mit.
    expect(screen.getByText('Genehmigt')).toBeInTheDocument()
    expect(screen.queryByText('Genommen')).not.toBeInTheDocument()
    expect(screen.getByTestId('balance-planned')).toHaveTextContent('2')
    expect(screen.getByTestId('balance-expired')).toHaveTextContent('1')
    expect(screen.getByTestId('balance-remaining')).toHaveTextContent('20,5')
    expect(
      screen.getByTestId('balance-remaining-after-planned')
    ).toHaveTextContent('18,5')

    const absence = screen.getByTestId('absence-11')
    expect(absence).toHaveTextContent('04.08.2026 – 08.08.2026')
    expect(absence).toHaveTextContent('Urlaub')
    expect(absence).toHaveTextContent('genehmigt')
    expect(within(absence).getByRole('cell', { name: '5' })).toBeInTheDocument()

    const shift = screen.getByTestId('upcoming-shift-21')
    expect(within(shift).getByText('Di, 10.11.2026')).toBeInTheDocument()
    expect(within(shift).getByText('06:00–12:00')).toBeInTheDocument()
    expect(within(shift).getByText('5:30 h · 30 min Pause')).toBeInTheDocument()

    // Vom Profil in den Kalender, gefiltert auf den Bereich der Person.
    expect(screen.getByRole('link', { name: 'Im Kalender' })).toHaveAttribute(
      'href',
      '/admin/dienstplan?bereich=verkauf'
    )
  })

  it('Urlaub über den Jahreswechsel: Spalte zeigt den Anteil im Jahr, die Summe darunter', async () => {
    api.fetchEmployeeProfile.mockResolvedValue(
      profile({
        absences: [
          {
            ...ABSENCE,
            id: 13,
            startDate: '2026-12-28',
            endDate: '2027-01-08',
            days: 9.5,
            daysInYear: 3.5,
          },
        ],
      })
    )
    renderProfile()
    const row = await screen.findByTestId('absence-13')
    const cell = within(row).getByText('3,5').closest('td')
    expect(cell).toHaveTextContent('3,5von insgesamt 9,5')
  })

  it('Anspruch je Jahr steht zugeklappt unter dem Konto', async () => {
    api.saveEntitlement.mockResolvedValue({
      employeeId: 3,
      year: 2026,
      entitlementDays: 24,
      carryoverDays: 2,
    })
    renderProfile()
    await screen.findByRole('heading', { name: 'Erika Beispiel' })
    expect(
      screen.queryByRole('button', { name: 'Anspruch 2026 bearbeiten' })
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Anspruch je Jahr' }))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Anspruch 2026 bearbeiten' })
    )
    expect(dialog().getByLabelText(/Übertrag aus 2025/)).toHaveValue('3')
  })

  it('ohne Anspruch: „offen“, nie 0 - und blättert ins nächste Jahr', async () => {
    renderProfile()
    await screen.findByRole('heading', { name: 'Erika Beispiel' })
    api.fetchEmployeeProfile.mockResolvedValue(
      profile({ year: 2027, balance: BALANCE_NO_CONFIG, absences: [] })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Nächstes Jahr' }))
    expect(
      await screen.findByRole('heading', { name: 'Urlaubskonto 2027' })
    ).toBeInTheDocument()
    expect(api.fetchEmployeeProfile).toHaveBeenLastCalledWith(3, 2027)
    expect(
      screen.getByText(/Für 2027 ist kein Urlaubsanspruch erfasst/)
    ).toBeInTheDocument()
    expect(screen.getByTestId('balance-entitlement')).toHaveTextContent('offen')
    expect(screen.getByTestId('balance-remaining')).toHaveTextContent('offen')
    expect(
      screen.getByTestId('balance-remaining-after-planned')
    ).toHaveTextContent('offen')
    expect(screen.getByTestId('balance-carryover')).toHaveTextContent('–')
    expect(screen.getByTestId('balance-planned')).toHaveTextContent('1')
    expect(screen.getByText('Keine Abwesenheiten in 2027.')).toBeInTheDocument()
  })

  it('zeigt „nicht beschäftigt“ statt eines Kontos', async () => {
    api.fetchEmployeeProfile.mockResolvedValue(
      profile({
        balance: { ...BALANCE_NO_CONFIG, year: 2026, status: 'not-employed' },
      })
    )
    renderProfile()
    expect(
      await screen.findByText(/In 2026 nicht beschäftigt/)
    ).toBeInTheDocument()
    expect(screen.queryByTestId('balance-remaining')).not.toBeInTheDocument()
  })

  it('speichert den Anspruch des Jahres; leer = offen', async () => {
    api.saveEntitlement.mockResolvedValue({
      employeeId: 3,
      year: 2026,
      entitlementDays: 26,
      carryoverDays: null,
    })
    renderProfile()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Anspruch und Übertrag 2026' })
    )
    const d = dialog()
    expect(d.getByLabelText(/Jahresanspruch/)).toHaveValue('24')
    fireEvent.change(d.getByLabelText(/Jahresanspruch/), {
      target: { value: '400' },
    })
    expect(d.getByRole('button', { name: 'Speichern' })).toBeDisabled()
    fireEvent.change(d.getByLabelText(/Jahresanspruch/), {
      target: { value: '26' },
    })
    fireEvent.change(d.getByLabelText(/Übertrag aus 2025/), {
      target: { value: '' },
    })
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(api.saveEntitlement).toHaveBeenCalledWith(3, 2026, {
        entitlementDays: 26,
        carryoverDays: null,
      })
    )
    expect(
      await screen.findByText('Anspruch 2026 gespeichert.')
    ).toBeInTheDocument()
    expect(api.fetchEmployeeProfile).toHaveBeenCalledTimes(2)
  })

  it('trägt eine Abwesenheit ein und zeigt Hinweise der API', async () => {
    api.createAbsence.mockResolvedValue({
      data: { ...ABSENCE, id: 12 },
      warnings: [
        {
          code: 'shift_overlap',
          message: 'An diesen Tagen sind Schichten eingetragen: 10.11.2026.',
        },
      ],
    })
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: 'Eintragen' }))
    const d = dialog()
    fireEvent.change(d.getByLabelText(/^Von/), {
      target: { value: '2026-11-10' },
    })
    expect(d.getByLabelText(/^Bis/)).toHaveValue('2026-11-10')
    fireEvent.click(d.getByLabelText(/Halber Tag/))
    fireEvent.change(d.getByLabelText(/Notiz/), {
      target: { value: 'Termin' },
    })
    fireEvent.click(d.getByRole('button', { name: 'Eintragen' }))
    await waitFor(() =>
      expect(api.createAbsence).toHaveBeenCalledWith({
        employeeId: 3,
        type: 'urlaub',
        status: 'geplant',
        startDate: '2026-11-10',
        endDate: '2026-11-10',
        halfDay: true,
        note: 'Termin',
      })
    )
    expect(
      await screen.findByText(/Hinweis: An diesen Tagen sind Schichten/)
    ).toBeInTheDocument()
  })

  it('Halbtag nur für einen Tag, Ende nicht vor Beginn', async () => {
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: 'Eintragen' }))
    const d = dialog()
    fireEvent.change(d.getByLabelText(/^Von/), {
      target: { value: '2026-12-21' },
    })
    fireEvent.change(d.getByLabelText(/^Bis/), {
      target: { value: '2026-12-23' },
    })
    expect(d.getByLabelText(/Halber Tag/)).toBeDisabled()
    fireEvent.change(d.getByLabelText(/^Bis/), {
      target: { value: '2026-12-20' },
    })
    expect(d.getByText('Liegt vor dem Beginn.')).toBeInTheDocument()
    expect(d.getByRole('button', { name: 'Eintragen' })).toBeDisabled()
  })

  it('ändert eine Abwesenheit und schickt nur die Änderung', async () => {
    api.updateAbsence.mockResolvedValue({
      data: { ...ABSENCE, status: 'geplant' },
      warnings: [],
    })
    renderProfile()
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Abwesenheit 04.08.2026 – 08.08.2026 bearbeiten',
      })
    )
    const d = dialog()
    expect(d.getByRole('button', { name: 'Speichern' })).toBeDisabled()
    fireEvent.mouseDown(d.getByLabelText('Status'))
    fireEvent.click(screen.getByRole('option', { name: 'geplant' }))
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(api.updateAbsence).toHaveBeenCalledWith(11, {
        status: 'geplant',
      })
    )
    expect(
      await screen.findByText('Abwesenheit gespeichert.')
    ).toBeInTheDocument()
  })

  it('löscht eine Abwesenheit nach Rückfrage', async () => {
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true)
    api.deleteAbsence.mockResolvedValue(undefined)
    renderProfile()
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Abwesenheit 04.08.2026 – 08.08.2026 löschen',
      })
    )
    expect(confirm).toHaveBeenCalled()
    await waitFor(() => expect(api.deleteAbsence).toHaveBeenCalledWith(11))
    expect(await screen.findByText('Abwesenheit gelöscht.')).toBeInTheDocument()
  })

  it('Ausscheiden: Rückfrage, Fehler der API (Schichten ab heute) sichtbar', async () => {
    jest.spyOn(window, 'confirm').mockReturnValue(true)
    api.updateEmployee.mockRejectedValue(
      new Error('Es gibt noch Schichten ab heute - bitte zuerst löschen.')
    )
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: 'Ausscheiden' }))
    await waitFor(() =>
      expect(api.updateEmployee).toHaveBeenCalledWith(3, { active: false })
    )
    expect(
      await screen.findByText(
        'Es gibt noch Schichten ab heute - bitte zuerst löschen.'
      )
    ).toBeInTheDocument()
  })

  it('erfasst das Austrittsdatum für die Monatszulage im Stammdaten-Dialog', async () => {
    jest.spyOn(window, 'confirm').mockReturnValue(true)
    api.updateEmployee
      .mockRejectedValueOnce(
        Object.assign(new Error('Bitte gib das Austrittsdatum an.'), {
          code: 'exit_date_required',
        })
      )
      .mockResolvedValueOnce({
        data: { ...EMPLOYEE, active: false, exitDate: '2026-11-06' },
        warnings: [],
      })
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: 'Ausscheiden' }))
    const d = within(
      await screen.findByRole('dialog', { name: /als ausgeschieden markieren/ })
    )
    const save = d.getByRole('button', { name: 'Speichern' })
    expect(save).toBeDisabled()
    fireEvent.change(d.getByLabelText(/Austritt/), {
      target: { value: '2026-11-06' },
    })
    fireEvent.click(save)
    expect(
      await screen.findByText('Erika Beispiel ist ausgeschieden.')
    ).toBeVisible()
    expect(api.updateEmployee).toHaveBeenLastCalledWith(3, {
      active: false,
      exitDate: '2026-11-06',
    })
  })

  it('zeigt den Mindestlohn-Hinweis für eine vorausdatierte Stammdatenänderung beim Speichern', async () => {
    const warning = {
      code: 'below_minimum_wage',
      message: 'unter Mindestlohn 2027: 14,60 € - prüfen',
    }
    api.updateEmployee.mockResolvedValue({
      data: EMPLOYEE,
      warnings: [warning],
    })
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }))
    const d = dialog()
    fireEvent.change(d.getByLabelText(/Stundenlohn brutto/), {
      target: { value: '14,00' },
    })
    fireEvent.change(d.getByLabelText(/Gültig ab/), {
      target: { value: '2027-01-01' },
    })
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    expect(await screen.findByText(`Hinweis: ${warning.message}`)).toBeVisible()
    expect(api.updateEmployee).toHaveBeenCalledWith(3, {
      hourlyWageCents: 1400,
      validFrom: '2027-01-01',
    })
  })

  it('schickt bei geänderten Wochenstunden das gewählte Datum', async () => {
    api.updateEmployee.mockResolvedValue({
      data: { ...EMPLOYEE, weeklyHours: 25 },
      warnings: [],
    })
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }))
    const d = dialog()
    expect(d.getByRole('button', { name: 'Speichern' })).toBeDisabled()
    fireEvent.change(d.getByLabelText(/Wochenstunden/), {
      target: { value: '25' },
    })
    expect(d.getByRole('radio', { name: 'Gilt ab' })).toBeChecked()
    expect(d.getByLabelText(/Gültig ab/)).toHaveValue('2026-11-01')
    fireEvent.click(d.getByRole('button', { name: 'heute' }))
    expect(d.getByLabelText(/Gültig ab/)).toHaveValue('2026-11-08')
    fireEvent.click(d.getByRole('button', { name: '1. dieses Monats' }))
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(api.updateEmployee).toHaveBeenCalledWith(3, {
        weeklyHours: 25,
        validFrom: '2026-11-01',
      })
    )
  })

  it('korrigiert den heutigen Stand und zeigt dessen Beginn', async () => {
    api.updateEmployee.mockResolvedValue({
      data: { ...EMPLOYEE, weeklyHours: 22 },
      warnings: [],
    })
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }))
    const d = dialog()
    expect(d.queryByRole('radio', { name: 'Gilt ab' })).toBeNull()
    fireEvent.change(d.getByLabelText(/Wochenstunden/), {
      target: { value: '22' },
    })
    fireEvent.click(d.getByRole('radio', { name: /Korrektur/ }))
    expect(
      d.getByText(/Ändert auch vergangene Monate.*01\.03\.2025/)
    ).toBeVisible()
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => {
      expect(api.updateEmployee).toHaveBeenCalledWith(3, {
        weeklyHours: 22,
        correction: true,
      })
      expect(api.fetchEmployeeProfile).toHaveBeenCalledTimes(2)
    })
  })

  it('vergleicht eine datierte Änderung mit dem künftigen Stand und behält die Datumsauswahl bei gleichen Werten', async () => {
    api.listContracts.mockResolvedValue([
      { ...OPEN_WAGE, validTo: CURRENT.validTo },
      {
        ...OPEN_WAGE,
        id: FUTURE.id,
        validFrom: FUTURE.validFrom,
        current: false,
        weeklyHours: 25,
      },
    ])
    api.updateEmployee.mockResolvedValue({ data: EMPLOYEE, warnings: [] })
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }))
    const d = dialog()
    const hoursInput = d.getByLabelText(/Wochenstunden/)
    const save = d.getByRole('button', { name: 'Speichern' })
    fireEvent.change(hoursInput, { target: { value: '25' } })
    fireEvent.click(d.getByRole('button', { name: '1. nächsten Monats' }))
    expect(d.getByLabelText(/Gültig ab/)).toHaveValue(FUTURE.validFrom)
    expect(save).toBeDisabled()
    fireEvent.change(hoursInput, { target: { value: '20' } })
    expect(d.getByRole('radio', { name: 'Gilt ab' })).toBeChecked()
    await waitFor(() =>
      expect(
        d.getByRole('combobox', { name: 'Login (optional)' })
      ).not.toHaveAttribute('aria-disabled', 'true')
    )
    fireEvent.click(save)
    expect(d.getByRole('textbox', { name: /Name/ })).toBeDisabled()
    expect(hoursInput).toBeDisabled()
    expect(d.getByLabelText(/Gültig ab/)).toBeDisabled()
    expect(d.getByRole('radio', { name: 'Gilt ab' })).toBeDisabled()
    expect(d.getByRole('radio', { name: /Korrektur/ })).toBeDisabled()
    expect(d.getByRole('button', { name: '1. nächsten Monats' })).toBeDisabled()
    expect(
      d.getByRole('combobox', { name: 'Login (optional)' })
    ).toHaveAttribute('aria-disabled', 'true')
    await waitFor(() =>
      expect(api.updateEmployee).toHaveBeenCalledWith(3, {
        validFrom: FUTURE.validFrom,
        weeklyHours: 20,
      })
    )
  })

  it('sendet vor dem ersten Stand alle Vertragsfelder, auch einen offenen Lohn', async () => {
    api.fetchEmployeeProfile.mockResolvedValue(
      profile({ employee: { ...EMPLOYEE, entryDate: '2025-02-01' } })
    )
    api.updateEmployee.mockResolvedValue({ data: EMPLOYEE, warnings: [] })
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }))
    const d = dialog()
    fireEvent.change(d.getByLabelText(/Wochenstunden/), {
      target: { value: '21' },
    })
    fireEvent.change(d.getByLabelText(/Gültig ab/), {
      target: { value: '2025-02-15' },
    })
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(api.updateEmployee).toHaveBeenCalledWith(3, {
        validFrom: '2025-02-15',
        weeklyHours: 21,
        employmentType: 'teilzeit',
        hourlyWageCents: null,
      })
    )
  })

  it('zeigt Vertragsstände neueste zuerst, mit Gültigkeit und offenen Werten', async () => {
    api.listContracts.mockResolvedValue([CURRENT, FUTURE])
    api.fetchEmployeeProfile.mockResolvedValue(
      profile({ employee: { ...EMPLOYEE, displayName: 'Vera' } })
    )
    renderProfile()
    const section = within(
      await screen.findByRole('region', { name: /Vertragsstände/ })
    )
    await section.findByText('gilt heute')
    const [future, current] = section.getAllByRole('listitem')
    expect(future).toHaveTextContent(
      'ab 01.12.2026, noch nicht gültig · offen · offen · offen'
    )
    expect(current).toHaveTextContent(
      /ab 01\.03\.2025 · Teilzeit · 20 h · 15,00\s€\/h/
    )
    expect(current).toHaveTextContent('bestätigt')
    expect(current).toHaveTextContent('gilt heute')
    fireEvent.click(
      section.getByRole('button', { name: 'Erklärung: Warum gültig ab?' })
    )
    expect(
      screen.getByRole('dialog', { name: 'Warum gültig ab?' })
    ).toHaveTextContent('Frühere Monate behalten ihr Soll und ihre Lohnkosten.')
  })

  it('springt nach dem Laden zum verlinkten Abschnitt für Vertragsstände', async () => {
    const url = window.location.href
    const scroll = jest.spyOn(Element.prototype, 'scrollIntoView').mockClear()
    window.history.replaceState(null, '', '#vertragsstaende')
    try {
      renderProfile()
      const section = await screen.findByRole('region', {
        name: /Vertragsstände/,
      })
      expect(section).toHaveAttribute('id', 'vertragsstaende')
      const heading = within(section).getByRole('heading', {
        name: /Vertragsstände/,
      })
      expect(scroll.mock.instances).toContain(heading)
    } finally {
      window.history.replaceState(null, '', url)
    }
  })

  it('übernimmt beim Anlegen die Werte zum Datum und zeigt Datumskonflikte am Feld', async () => {
    api.listContracts.mockResolvedValue([CURRENT, FUTURE])
    api.createContract
      .mockRejectedValueOnce(
        Object.assign(
          new Error('Für dieses Datum gibt es bereits einen Vertragsstand.'),
          { code: 'contract_exists' }
        )
      )
      .mockResolvedValueOnce({ data: CURRENT, warnings: [] })
    renderProfile()
    const open = await screen.findByRole('button', { name: 'Neuer Stand' })
    await waitFor(() => expect(open).toBeEnabled())
    fireEvent.click(open)
    const d = dialog()
    const date = d.getByLabelText(/Gültig ab/)
    const confirmed = d.getByRole('switch', {
      name: 'Art vom Steuerberater bestätigt',
    })
    const hoursInput = d.getByLabelText(/Wochenstunden/)
    const wageInput = d.getByLabelText(/Stundenlohn/)
    expect(date).toHaveValue('2026-11-01')
    expect(hoursInput).toHaveValue('20')
    expect(confirmed).toBeChecked()
    fireEvent.click(d.getByRole('button', { name: 'heute' }))
    expect(date).toHaveValue('2026-11-08')
    fireEvent.change(date, { target: { value: FUTURE.validFrom } })
    expect(hoursInput).toHaveValue('')
    expect(wageInput).toHaveValue('')
    expect(confirmed).toBeDisabled()
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    expect(date).toBeDisabled()
    expect(hoursInput).toBeDisabled()
    expect(wageInput).toBeDisabled()
    expect(d.getByRole('button', { name: 'heute' })).toBeDisabled()
    await waitFor(() =>
      expect(date).toHaveAccessibleDescription(
        'Für dieses Datum gibt es bereits einen Vertragsstand.'
      )
    )
    expect(date).toBeInvalid()

    fireEvent.click(d.getByRole('button', { name: '1. dieses Monats' }))
    expect(date).not.toBeInvalid()
    expect(confirmed).toBeChecked()
    fireEvent.mouseDown(d.getByRole('combobox', { name: 'Beschäftigungsart' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Minijob' }))
    expect(confirmed).not.toBeChecked()
    fireEvent.click(confirmed)
    fireEvent.change(wageInput, { target: { value: '16,25' } })
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => {
      expect(api.createContract).toHaveBeenLastCalledWith(3, {
        validFrom: '2026-11-01',
        employmentType: 'minijob',
        weeklyHours: 20,
        hourlyWageCents: 1625,
        wageMode: 'individuell',
        responsibilityLevelId: null,
        employmentConfirmed: true,
      })
      expect(api.fetchEmployeeProfile).toHaveBeenCalledTimes(2)
    })
  })

  it('ordnet ein gewähltes Zuschlagsprofil dem neuen Vertragsstand zu', async () => {
    api.listSurchargeProfiles.mockResolvedValue([
      { id: 18, name: 'Nacht Muster', rules: [] },
    ])
    api.createContract.mockResolvedValue({
      data: { ...FUTURE, surchargeProfileId: 18 },
      warnings: [],
    })
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: 'Neuer Stand' }))
    const d = dialog()
    const select = d.getByRole('combobox', { name: 'Zuschlagsprofil' })
    await waitFor(() =>
      expect(select).not.toHaveAttribute('aria-disabled', 'true')
    )
    expect(select).toHaveTextContent('Kein Profil')
    fireEvent.mouseDown(select)
    fireEvent.click(await screen.findByRole('option', { name: 'Nacht Muster' }))
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(api.createContract).toHaveBeenCalledWith(
        3,
        expect.objectContaining({ surchargeProfileId: 18 })
      )
    )
  })

  it('speichert Mahlzeiten und einen bestätigten Gutschein und zeigt den Hinweis zur Gehaltsumwandlung', async () => {
    const warning = {
      code: 'salary_conversion',
      message: 'Gehaltsumwandlung - der Gutschein wäre steuerpflichtig',
    }
    api.createContract.mockResolvedValue({ data: FUTURE, warnings: [warning] })
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: 'Neuer Stand' }))
    const d = dialog()
    fireEvent.click(d.getByRole('checkbox', { name: 'Frühstück' }))
    fireEvent.click(d.getByRole('checkbox', { name: 'Abendessen' }))
    const amount = d.getByLabelText(
      'Gutschein oder sonstiger Sachbezug pro Monat (€)'
    )
    fireEvent.change(amount, { target: { value: '50,00' } })
    expect(d.getByRole('button', { name: 'Speichern' })).toBeDisabled()
    fireEvent.mouseDown(d.getByRole('combobox', { name: 'Sachbezugsart' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Gutschein' }))
    const confirmation = d.getByRole('switch', {
      name: 'Bedingungen vom Steuerberater bestätigt',
    })
    fireEvent.click(confirmation)
    fireEvent.change(amount, { target: { value: '47,50' } })
    expect(confirmation).not.toBeChecked()
    fireEvent.click(confirmation)
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(api.createContract).toHaveBeenCalledWith(
        3,
        expect.objectContaining({
          meals: { breakfast: true, lunch: false, dinner: true },
          benefitCents: 4750,
          benefitKind: 'gutschein',
          benefitConfirmed: true,
        })
      )
    )
    expect(await screen.findByText(`Hinweis: ${warning.message}`)).toBeVisible()
  })

  it('speichert Grundlohn und Stufe im Vertragsstand und zeigt die Warnung an', async () => {
    api.listResponsibilityLevels.mockResolvedValue([
      { id: 8, name: 'Leitung Muster', versions: [] },
    ])
    const warning = {
      code: 'below_minimum_wage',
      message: 'unter Mindestlohn 2027: 14,60 € - prüfen',
    }
    api.createContract.mockResolvedValue({
      data: { ...FUTURE, wageMode: 'grundlohn', responsibilityLevelId: 8 },
      warnings: [warning],
    })
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: 'Neuer Stand' }))
    const d = dialog()
    fireEvent.mouseDown(d.getByRole('combobox', { name: 'Lohnmodell' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Grundlohn' }))
    expect(d.queryByLabelText(/Stundenlohn brutto/)).not.toBeInTheDocument()
    await waitFor(() =>
      expect(
        d.getByRole('combobox', { name: 'Verantwortungsstufe' })
      ).not.toHaveAttribute('aria-disabled', 'true')
    )
    fireEvent.mouseDown(
      d.getByRole('combobox', { name: 'Verantwortungsstufe' })
    )
    fireEvent.click(
      await screen.findByRole('option', { name: 'Leitung Muster' })
    )
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    expect(await screen.findByText(`Hinweis: ${warning.message}`)).toBeVisible()
    expect(api.createContract).toHaveBeenCalledWith(
      3,
      expect.objectContaining({
        wageMode: 'grundlohn',
        hourlyWageCents: null,
        responsibilityLevelId: 8,
      })
    )
  })

  it('belegt einen späteren Eintritt vor und bietet beim einzigen Stand kein Löschen an', async () => {
    api.fetchEmployeeProfile.mockResolvedValue(
      profile({ employee: { ...EMPLOYEE, entryDate: FUTURE.validFrom } })
    )
    api.listContracts.mockResolvedValue([FUTURE])
    renderProfile()
    await screen.findByRole('button', { name: /Stand ab .* bearbeiten/ })
    expect(
      screen.queryByRole('button', { name: /Stand ab .* löschen/ })
    ).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Neuer Stand' }))
    const d = dialog()
    expect(d.getByLabelText(/Gültig ab/)).toHaveValue(FUTURE.validFrom)
    await waitFor(() =>
      expect(
        d.getByRole('combobox', { name: 'Zuschlagsprofil' })
      ).not.toHaveAttribute('aria-disabled', 'true')
    )
  })

  it('belegt im Dezember den Monatsersten vor und bietet den 1. Januar als Schnellwahl an', async () => {
    const initial = profile()
    api.fetchEmployeeProfile.mockResolvedValue({
      ...initial,
      hours: {
        ...initial.hours,
        month: { ...initial.hours.month, asOf: '2026-12-31' },
      },
    })
    renderProfile()
    const open = await screen.findByRole('button', { name: 'Neuer Stand' })
    await waitFor(() => expect(open).toBeEnabled())
    fireEvent.click(open)
    const d = dialog()
    const date = d.getByLabelText(/Gültig ab/)
    expect(date).toHaveValue('2026-12-01')
    fireEvent.click(d.getByRole('button', { name: '1. nächsten Monats' }))
    expect(date).toHaveValue('2027-01-01')
    await waitFor(() =>
      expect(
        d.getByRole('combobox', { name: 'Zuschlagsprofil' })
      ).not.toHaveAttribute('aria-disabled', 'true')
    )
  })

  it.each([
    [CURRENT.validTo, 'November 2026'],
    [null, 'heute'],
  ])(
    'korrigiert den laufenden Stand ohne Datumsänderung (bis %s)',
    async (validTo, end) => {
      api.listContracts.mockResolvedValue(
        validTo ? [CURRENT, FUTURE] : [{ ...CURRENT, validTo }]
      )
      api.updateContract.mockResolvedValue({
        data: { ...CURRENT, validTo, weeklyHours: 22 },
        warnings: [],
      })
      renderProfile()
      fireEvent.click(await screen.findByRole('button', { name: 'Korrektur' }))
      const d = dialog()
      expect(d.getByText('Gültig ab 01.03.2025')).toBeVisible()
      expect(d.queryByLabelText(/Gültig ab/)).not.toBeInTheDocument()
      expect(
        d.getByText(`Ändert Soll und Lohnkosten ab März 2025 bis ${end}`)
      ).toBeVisible()
      fireEvent.change(d.getByLabelText(/Wochenstunden/), {
        target: { value: '22' },
      })
      fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
      expect(
        d.getByRole('switch', { name: 'Art vom Steuerberater bestätigt' })
      ).toBeDisabled()
      await waitFor(() =>
        expect(api.updateContract).toHaveBeenCalledWith(3, CURRENT.id, {
          weeklyHours: 22,
          hourlyWageCents: 1500,
          employmentType: 'teilzeit',
          wageMode: 'individuell',
          responsibilityLevelId: null,
          employmentConfirmed: true,
        })
      )
    }
  )

  it('sperrt die Bearbeitung nach dem Speichern bis zur neuen Profilantwort', async () => {
    let finishRefresh!: (value: dienstplanApi.EmployeeProfile) => void
    const refresh = new Promise<dienstplanApi.EmployeeProfile>((resolve) => {
      finishRefresh = resolve
    })
    api.fetchEmployeeProfile
      .mockResolvedValueOnce(profile())
      .mockReturnValueOnce(refresh)
    api.listContracts
      .mockResolvedValueOnce([
        { ...OPEN_WAGE, validTo: CURRENT.validTo },
        FUTURE,
      ])
      .mockResolvedValue([
        { ...OPEN_WAGE, validTo: CURRENT.validTo, weeklyHours: 22 },
        FUTURE,
      ])
    api.updateEmployee.mockResolvedValue({
      data: { ...EMPLOYEE, weeklyHours: 22 },
      warnings: [],
    })
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }))
    const d = dialog()
    fireEvent.change(d.getByLabelText(/Wochenstunden/), {
      target: { value: '22' },
    })
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
    expect(screen.getByRole('button', { name: 'Bearbeiten' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Neuer Stand' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Korrektur' })).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Stand ab 01.03.2025 bearbeiten' })
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Stand ab 01.12.2026 löschen' })
    ).toBeDisabled()
    await act(async () => {
      finishRefresh(profile({ employee: { ...EMPLOYEE, weeklyHours: 22 } }))
    })
    const edit = screen.getByRole('button', { name: 'Bearbeiten' })
    expect(edit).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Neuer Stand' })).toBeEnabled()
    fireEvent.click(edit)
    expect(dialog().getByLabelText(/Wochenstunden/)).toHaveValue('22')
  })

  it('verschiebt einen Stand und lädt das Profil nach dem Speichern mit Warnung neu', async () => {
    const warning = {
      code: 'shifts_before_first_contract',
      message: 'Vor dem ersten Vertragsstand liegen Schichten.',
    }
    api.listContracts.mockResolvedValue([CURRENT, FUTURE])
    api.updateContract.mockResolvedValue({
      data: { ...CURRENT, validFrom: '2025-03-02' },
      warnings: [warning],
    })
    renderProfile()
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Stand ab 01.03.2025 bearbeiten',
      })
    )
    const d = dialog()
    fireEvent.change(d.getByLabelText(/Gültig ab/), {
      target: { value: '2025-03-02' },
    })
    expect(d.getByLabelText(/Wochenstunden/)).toHaveValue('20')
    expect(
      d.getByRole('switch', { name: 'Art vom Steuerberater bestätigt' })
    ).toBeChecked()
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    expect(await screen.findByText(`Hinweis: ${warning.message}`)).toBeVisible()
    expect(api.updateContract).toHaveBeenCalledWith(
      3,
      CURRENT.id,
      expect.objectContaining({ validFrom: '2025-03-02' })
    )
    expect(api.fetchEmployeeProfile).toHaveBeenCalledTimes(2)
    expect(api.listContracts).toHaveBeenCalledTimes(2)
  })

  it('löscht erst nach Bestätigung und zeigt einen Konflikt im Dialog', async () => {
    api.listContracts.mockResolvedValue([CURRENT, FUTURE])
    api.deleteContract
      .mockRejectedValueOnce(
        Object.assign(
          new Error('Der einzige Vertragsstand kann nicht gelöscht werden.'),
          { code: 'last_contract' }
        )
      )
      .mockResolvedValueOnce({
        data: { id: FUTURE.id, deleted: true },
        warnings: [],
      })
    renderProfile()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Stand ab 01.12.2026 löschen' })
    )
    const d = dialog()
    expect(
      d.getByText(/Willst du den Stand ab 01\.12\.2026 löschen/)
    ).toBeVisible()
    expect(api.deleteContract).not.toHaveBeenCalled()
    fireEvent.click(d.getByRole('button', { name: 'Löschen' }))
    expect(await d.findByRole('alert')).toHaveTextContent(
      'Der einzige Vertragsstand kann nicht gelöscht werden.'
    )
    api.listContracts.mockResolvedValue([{ ...CURRENT, validTo: null }])
    fireEvent.click(d.getByRole('button', { name: 'Löschen' }))
    await waitFor(() =>
      expect(screen.queryByText(/noch nicht gültig/)).toBeNull()
    )
    expect(api.deleteContract).toHaveBeenLastCalledWith(3, FUTURE.id)
    expect(api.fetchEmployeeProfile).toHaveBeenCalledTimes(2)
  })

  it('Stundenlohn im Profil: Euro rein, Cent zur API, Unsinn gesperrt, leer = offen', async () => {
    api.updateEmployee.mockResolvedValue({
      data: { ...EMPLOYEE, hourlyWageCents: 1390 },
      warnings: [],
    })
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }))
    let d = dialog()
    const wage = d.getByLabelText(/Stundenlohn/)
    expect(wage).toHaveValue('')
    fireEvent.change(wage, { target: { value: '0' } })
    expect(d.getByText('Ein Betrag von 0,01 bis 999,99 €.')).toBeInTheDocument()
    expect(d.getByRole('button', { name: 'Speichern' })).toBeDisabled()
    fireEvent.change(wage, { target: { value: '13,90' } })
    // nach dem Speichern lädt das Profil neu - jetzt mit Lohn
    api.fetchEmployeeProfile.mockResolvedValue(
      profile({ employee: { ...EMPLOYEE, hourlyWageCents: 1390 } })
    )
    api.listContracts.mockResolvedValue([
      { ...OPEN_WAGE, hourlyWageCents: 1390 },
    ])
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(api.updateEmployee).toHaveBeenCalledWith(3, {
        hourlyWageCents: 1390,
        validFrom: '2026-11-01',
      })
    )

    // einen erfassten Lohn wieder leeren: null (offen), nicht 0
    expect(await screen.findByTestId('master-wage')).toHaveTextContent('13,90')
    api.updateEmployee.mockClear()
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }))
    d = dialog()
    await waitFor(() =>
      expect(d.getByLabelText(/Stundenlohn/)).toHaveValue('13,90')
    )
    fireEvent.change(d.getByLabelText(/Stundenlohn/), { target: { value: '' } })
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(api.updateEmployee).toHaveBeenCalledWith(3, {
        hourlyWageCents: null,
        validFrom: '2026-11-01',
      })
    )
  })

  it('Logins nicht geladen: ein verknüpfter Login steht als „verknüpft“, nicht als „kein Login“', async () => {
    api.fetchEmployeeProfile.mockResolvedValue(
      profile({ employee: { ...EMPLOYEE, userId: 7 } })
    )
    auth.fetchUsers.mockRejectedValue(new Error('Netzwerkfehler'))
    api.updateEmployee.mockResolvedValue({
      data: { ...EMPLOYEE, userId: 7 },
      warnings: [],
    })
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }))
    const d = dialog()
    expect(
      await d.findByText(
        'Logins konnten nicht geladen werden - Verknüpfung bleibt unverändert.'
      )
    ).toBeInTheDocument()
    const login = d.getByRole('combobox', { name: 'Login (optional)' })
    expect(login).toHaveAttribute('aria-disabled', 'true')
    expect(login).toHaveTextContent('verknüpft (Liste nicht geladen)')
    expect(login).not.toHaveTextContent('kein Login')
    // Speichern lässt die Verknüpfung, wie sie ist.
    fireEvent.change(d.getByLabelText(/Wochenstunden/), {
      target: { value: '25' },
    })
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(api.updateEmployee).toHaveBeenCalledWith(3, {
        weeklyHours: 25,
        validFrom: '2026-11-01',
      })
    )
  })

  it('Backstube ohne Schichten: „Keine Schichten geplant“ - Schichten gibt es in allen Bereichen', async () => {
    api.fetchEmployeeProfile.mockResolvedValue(
      profile({
        employee: { ...EMPLOYEE, area: 'backstube' },
        upcomingShifts: [],
      })
    )
    renderProfile()
    expect(
      await screen.findByText('Keine Schichten geplant.')
    ).toBeInTheDocument()
    expect(screen.queryByText(/nur im Verkauf/)).not.toBeInTheDocument()
  })

  it('Stunden: Plan und Soll der laufenden Woche und des Monats, Differenz mit Vorzeichen', async () => {
    renderProfile()
    await screen.findByRole('heading', { name: 'Erika Beispiel' })
    expect(screen.getByTestId('hours-week')).toHaveTextContent('+2:30 h')
    expect(
      screen.getByText('Woche 02.11. – 08.11.2026 · Richtwert')
    ).toBeInTheDocument()
    expect(screen.getByText('Plan 22:30 h · Soll 20:00 h')).toBeInTheDocument()
    // der Monat zählt bis heute, der ganze Monat steht daneben
    expect(screen.getByTestId('hours-month')).toHaveTextContent('−6:40 h')
    expect(
      screen.getByText('Monat bis heute (08.11.) · 01.11. – 08.11.2026')
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'Plan 70:00 h · Soll 76:40 h (ohne 1 Tag Urlaub/abwesend)'
      )
    ).toBeInTheDocument()
    expect(screen.getByTestId('hours-month-full')).toHaveTextContent('+6:40 h')
    expect(
      screen.getByText('Ganzer Monat geplant · bis 30.11.2026')
    ).toBeInTheDocument()
    // Lohnkosten ohne Stundenlohn: offen, nie 0 €
    expect(screen.getByTestId('cost-month')).toHaveTextContent(
      'Stundenlohn offen'
    )
    expect(screen.getByTestId('cost-month-full')).toHaveTextContent(
      'Stundenlohn offen'
    )
    expect(screen.queryByTestId('minijob')).not.toBeInTheDocument()
  })

  it('Stunden ohne Wochenstunden: Soll „offen“, nie 0', async () => {
    const open = hours({
      weeklyHours: null,
      targetMinutes: null,
      diffMinutes: null,
      status: 'no-target',
      pay: {
        status: 'no-target',
        overtimeMinutes: null,
        hourlyWageCents: null,
        amountCents: null,
      },
    })
    api.fetchEmployeeProfile.mockResolvedValue(
      profile({
        hours: {
          week: open,
          month: monthHours(
            { ...open, from: '2026-11-01' },
            {
              full: {
                ...open,
                from: '2026-11-01',
                to: '2026-11-30',
                plannedMinutes: 6000,
              },
            }
          ),
        },
      })
    )
    renderProfile()
    await screen.findByRole('heading', { name: 'Erika Beispiel' })
    expect(screen.getByTestId('hours-week')).toHaveTextContent('Soll offen')
    expect(screen.getAllByText('Plan 22:30 h · Soll offen')).toHaveLength(2)
  })

  it('Stundenlohn offen: Stammdaten „offen“, Überstunden ohne Betrag - nie 0 €', async () => {
    renderProfile()
    await screen.findByRole('heading', { name: 'Erika Beispiel' })
    expect(screen.getByTestId('master-wage')).toHaveTextContent('offen')
    expect(screen.getByTestId('pay-week')).toHaveTextContent(
      'Stundenlohn offen'
    )
    expect(screen.getByTestId('pay-week')).not.toHaveTextContent('0,00')
    // keine Überstunden im Monat: keine Zeile
    expect(screen.queryByTestId('pay-month')).not.toBeInTheDocument()
  })

  it('zeigt die geschätzte Bezahlung mit Rechenweg und Monatsendlohn', async () => {
    api.fetchEmployeeProfile.mockResolvedValue(
      profile({
        employee: { ...EMPLOYEE, hourlyWageCents: 1390 },
        hours: {
          week: hours({
            pay: {
              status: 'ok',
              overtimeMinutes: 150,
              hourlyWageCents: 1390,
              amountCents: 3475,
            },
          }),
          month: monthHours(
            hours({
              from: '2026-11-01',
              to: '2026-11-08',
              plannedMinutes: 1500,
              diffMinutes: 60,
              pay: {
                status: 'ok',
                overtimeMinutes: 60,
                hourlyWageCents: 1500,
                amountCents: 1500,
                wageChangedInMonth: true,
              },
            }),
            {
              wageCost: {
                toDate: {
                  status: 'ok',
                  plannedMinutes: 1500,
                  hourlyWageCents: 1390,
                  amountCents: 34750,
                },
                full: {
                  status: 'ok',
                  plannedMinutes: 6000,
                  hourlyWageCents: 1390,
                  amountCents: 139000,
                },
              },
            }
          ),
        },
      })
    )
    renderProfile()
    await screen.findByRole('heading', { name: 'Erika Beispiel' })
    expect(screen.getByTestId('master-wage')).toHaveTextContent('13,90 €/h')
    expect(screen.getByTestId('pay-week')).toHaveTextContent('≈ 34,75 €')
    expect(screen.getByText('2:30 h × 13,90 €/h')).toBeInTheDocument()
    // bezahlt wird der Monat (netto bis heute)
    expect(screen.getByTestId('pay-month')).toHaveTextContent('≈ 15,00 €')
    expect(
      within(screen.getByTestId('pay-month')).getByText(
        'Stundenlohn am Monatsletzten'
      )
    ).toBeVisible()
    expect(
      screen.getByText(
        'Überstunden Monat: Bezahlung geschätzt (netto im Monat)'
      )
    ).toBeInTheDocument()
    expect(screen.getByTestId('cost-month')).toHaveTextContent('≈ 347,50 €')
    expect(screen.getByText('25:00 h × 13,90 €/h')).toBeInTheDocument()
    expect(screen.getByTestId('cost-month-full')).toHaveTextContent(
      '≈ 1.390,00 €'
    )
  })

  it('Minijob: Grenze gegen die geplanten Lohnkosten des ganzen Monats', async () => {
    api.fetchEmployeeProfile.mockResolvedValue(
      profile({
        employee: {
          ...EMPLOYEE,
          employmentType: 'minijob',
          hourlyWageCents: 1500,
        },
        hours: {
          week: hours(),
          month: monthHours(hours({ from: '2026-11-01', to: '2026-11-08' }), {
            minijob: {
              status: 'over',
              limitCents: 60300,
              plannedCostCents: 61500,
              otherMinijobCents: null,
              totalCents: 61500,
              overCents: 1200,
              remainingCents: 0,
            },
          }),
        },
      })
    )
    renderProfile()
    await screen.findByRole('heading', { name: 'Erika Beispiel' })
    expect(screen.getByTestId('master-employment')).toHaveTextContent('Minijob')
    expect(
      screen.getByText(
        'Lohnkosten des Monats werden gegen die Minijob-Grenze geprüft'
      )
    ).toBeInTheDocument()
    expect(screen.getByTestId('minijob')).toHaveTextContent(
      'über der Minijob-Grenze (603,00 €) um 12,00 €'
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Erklärung: Minijob-Grenze' })
    )
    expect(
      await screen.findByRole('dialog', { name: 'Minijob-Grenze' })
    ).toHaveTextContent('Die Monatsgrenze beträgt 603,00 € (Stand 2026')
  })

  it('zeigt im Profil eine offene Jahresprognose mit Quelle und Erklärung', async () => {
    api.fetchEmployeeProfile.mockResolvedValue(
      profile({
        hours: {
          ...profile().hours,
          minijobYearForecast: {
            year: 2026,
            totalCents: null,
            limitCents: 723600,
            overLimit: null,
            monthsOver: 0,
            otherMinijobTotalCents: null,
            months: [
              {
                month: '2026-09',
                source: 'plan',
                status: 'offen',
                openReason: 'no-contract',
                earningsCents: null,
                otherMinijobCents: null,
              },
              {
                month: '2026-10',
                source: 'plan',
                status: 'offen',
                openReason: 'no-shifts',
                earningsCents: null,
                otherMinijobCents: null,
              },
              {
                month: '2026-12',
                source: 'vertrag',
                status: 'offen',
                earningsCents: null,
                otherMinijobCents: null,
              },
            ],
          },
        },
      })
    )
    renderProfile()
    expect(
      await screen.findByText('offen von 7.236,00 € (Prognose)')
    ).toBeVisible()
    const table = within(
      screen.getByRole('table', { name: 'Minijob-Monatswerte 2026' })
    )
    expect(table.getByText('nach Vertrag')).toBeVisible()
    const september = within(table.getByRole('row', { name: /September/ }))
    expect(september.getByText('Vertragsstand fehlt')).toBeVisible()
    const october = within(table.getByRole('row', { name: /Oktober/ }))
    expect(october.getByRole('cell', { name: 'Plan' })).toBeVisible()
    expect(
      october.getByRole('cell', { name: 'offen keine Schichten geplant' })
    ).toBeVisible()
    fireEvent.click(
      screen.getByRole('button', { name: 'Erklärung: Minijob-Grenze im Jahr' })
    )
    expect(
      await screen.findByRole('dialog', { name: 'Minijob-Grenze im Jahr' })
    ).toHaveTextContent('Kalenderjahr')
  })

  it('Inhaber (unbezahlt): Stunden ja, aber kein Lohn, kein Urlaubsanspruch und nichts „offen“ (TASK-091)', async () => {
    const unpaidPay = {
      status: 'unpaid' as const,
      overtimeMinutes: null,
      hourlyWageCents: null,
      amountCents: 0,
    }
    const unpaidCost = (plannedMinutes: number) => ({
      status: 'unpaid' as const,
      plannedMinutes,
      hourlyWageCents: null,
      amountCents: 0,
    })
    const open = hours({
      weeklyHours: null,
      targetMinutes: null,
      diffMinutes: null,
      status: 'no-target',
      unpaid: true,
      pay: unpaidPay,
    })
    api.fetchEmployeeProfile.mockResolvedValue(
      profile({
        employee: {
          ...EMPLOYEE,
          employmentType: 'mitinhaber',
          weeklyHours: null,
          wageComparison: {
            hourlyRateCents: null,
            differenceCents: null,
            wageMode: 'individuell',
            responsibilityLevelId: null,
            minimumWage: { status: 'unpaid', limitCents: null, warning: null },
          },
        },
        balance: {
          ...BALANCE_OK,
          status: 'unpaid',
          entitlement: null,
          months: null,
          fullYear: null,
          carryoverUsed: null,
          carryoverExpired: null,
          carryoverOpen: null,
          remainingDays: null,
          remainingAfterPlannedDays: null,
        },
        hours: {
          week: open,
          month: monthHours(
            { ...open, from: '2026-11-01' },
            {
              full: {
                ...open,
                from: '2026-11-01',
                to: '2026-11-30',
                plannedMinutes: 6000,
              },
              wageCost: {
                toDate: unpaidCost(open.plannedMinutes),
                full: unpaidCost(6000),
              },
            }
          ),
        },
      })
    )
    renderProfile()
    await screen.findByRole('heading', { name: 'Erika Beispiel' })
    expect(screen.getByTestId('master-employment')).toHaveTextContent(
      'Inhaber (unbezahlt)'
    )
    expect(screen.getByTestId('master-wage')).toHaveTextContent(
      'unbezahlt (Inhaber)'
    )
    expect(screen.getByTestId('balance-unpaid')).toHaveTextContent(
      'keinen Urlaubsanspruch'
    )
    expect(
      screen.queryByRole('button', { name: /Anspruch und Übertrag/ })
    ).not.toBeInTheDocument()
    expect(screen.getByTestId('hours-week')).toHaveTextContent('Plan 22:30 h')
    expect(screen.getByTestId('hours-week')).not.toHaveTextContent('Soll offen')
    expect(screen.getByTestId('cost-month')).toHaveTextContent(
      'unbezahlt (Inhaber)'
    )
    expect(screen.queryByTestId('pay-month')).not.toBeInTheDocument()
    expect(screen.queryByText(/Stundenlohn offen/)).not.toBeInTheDocument()
    expect(
      await screen.findByText(
        'Inhaber (unbezahlt) brauchen keine Steuer- und SV-Merkmale.'
      )
    ).toBeVisible()
  })

  it('neuer Stand „Inhaber (unbezahlt)“ blendet Lohnfelder aus und schickt sie leer (TASK-091)', async () => {
    api.createContract.mockResolvedValue({ data: CURRENT, warnings: [] })
    renderProfile()
    const open = await screen.findByRole('button', { name: 'Neuer Stand' })
    await waitFor(() => expect(open).toBeEnabled())
    fireEvent.click(open)
    const d = dialog()
    expect(d.getByLabelText(/Stundenlohn/)).toBeVisible()
    fireEvent.mouseDown(d.getByRole('combobox', { name: 'Beschäftigungsart' }))
    fireEvent.click(
      await screen.findByRole('option', { name: 'Inhaber (unbezahlt)' })
    )
    expect(d.getByTestId('contract-unpaid')).toHaveTextContent(
      'kein Lohn, keine Zulage, keine Zuschläge'
    )
    expect(d.queryByLabelText(/Stundenlohn/)).not.toBeInTheDocument()
    expect(
      d.queryByRole('switch', { name: 'Art vom Steuerberater bestätigt' })
    ).not.toBeInTheDocument()
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(api.createContract).toHaveBeenCalledWith(
        3,
        expect.objectContaining({
          employmentType: 'mitinhaber',
          hourlyWageCents: null,
          wageMode: 'individuell',
          responsibilityLevelId: null,
          surchargeProfileId: null,
          employmentConfirmed: false,
          benefitCents: null,
        })
      )
    )
  })

  it('Beschäftigung nicht erfasst: „offen“', async () => {
    api.fetchEmployeeProfile.mockResolvedValue(
      profile({ employee: { ...EMPLOYEE, employmentType: null } })
    )
    renderProfile()
    await screen.findByRole('heading', { name: 'Erika Beispiel' })
    expect(screen.getByTestId('master-employment')).toHaveTextContent('offen')
  })

  it('markiert Mitarbeiter auch im Profil und behält den Weg zur Liste', async () => {
    renderProfile()
    await screen.findByRole('heading', { name: 'Erika Beispiel' })
    const tabs = within(
      screen.getByRole('navigation', { name: 'Dienstplan-Reiter' })
    )
    expect(
      tabs.getByRole('link', { name: 'Mitarbeiter', current: 'page' })
    ).toHaveAttribute('href', '/admin/dienstplan/mitarbeiter')
    expect(
      screen.getByRole('link', { name: 'Alle Mitarbeiter' })
    ).toHaveAttribute('href', '/admin/dienstplan/mitarbeiter')
  })

  it('zeigt die Meldung der API, wenn das Profil fehlt', async () => {
    api.fetchEmployeeProfile.mockRejectedValue(
      new Error('Mitarbeiter nicht gefunden.')
    )
    renderProfile()
    expect(
      await screen.findByText('Mitarbeiter nicht gefunden.')
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Alle Mitarbeiter' })
    ).toHaveAttribute('href', '/admin/dienstplan/mitarbeiter')
  })
})
