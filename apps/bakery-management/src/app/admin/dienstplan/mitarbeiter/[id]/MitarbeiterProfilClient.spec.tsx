import React from 'react'
import {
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

jest.mock('next/navigation', () => ({
  usePathname: () => '/admin/dienstplan/mitarbeiter/3',
}))
jest.mock('../../../../../lib/dienstplanApi', () => ({
  ...jest.requireActual('../../../../../lib/dienstplanApi'),
  fetchEmployeeProfile: jest.fn(),
  updateEmployee: jest.fn(),
  saveEntitlement: jest.fn(),
  createAbsence: jest.fn(),
  updateAbsence: jest.fn(),
  deleteAbsence: jest.fn(),
}))
jest.mock('../../../../../lib/authApi', () => ({
  fetchUsers: jest.fn(async () => []),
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
  entryDate: '2025-03-01',
  exitDate: null,
  active: true,
  userId: null,
  note: null,
  createdAt: NOW,
  updatedAt: NOW,
}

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
    jest.restoreAllMocks()
    api.fetchEmployeeProfile.mockReset().mockResolvedValue(profile())
    api.updateEmployee.mockReset()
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

  it('bearbeitet die Stammdaten und schickt nur Geändertes', async () => {
    api.updateEmployee.mockResolvedValue({ ...EMPLOYEE, weeklyHours: 25 })
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }))
    const d = dialog()
    expect(d.getByRole('button', { name: 'Speichern' })).toBeDisabled()
    fireEvent.change(d.getByLabelText(/Wochenstunden/), {
      target: { value: '25' },
    })
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(api.updateEmployee).toHaveBeenCalledWith(3, { weeklyHours: 25 })
    )
  })

  it('Stundenlohn im Profil: Euro rein, Cent zur API, Unsinn gesperrt, leer = offen', async () => {
    api.updateEmployee.mockResolvedValue({ ...EMPLOYEE, hourlyWageCents: 1390 })
    renderProfile()
    fireEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }))
    let d = dialog()
    const wage = d.getByLabelText(/Stundenlohn/)
    expect(wage).toHaveValue('')
    fireEvent.change(wage, { target: { value: '0' } })
    expect(
      d.getByText('Ein Betrag von 0,01 bis 999,99 € (z. B. 13,90).')
    ).toBeInTheDocument()
    expect(d.getByRole('button', { name: 'Speichern' })).toBeDisabled()
    fireEvent.change(wage, { target: { value: '13,90' } })
    // nach dem Speichern lädt das Profil neu - jetzt mit Lohn
    api.fetchEmployeeProfile.mockResolvedValue(
      profile({ employee: { ...EMPLOYEE, hourlyWageCents: 1390 } })
    )
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(api.updateEmployee).toHaveBeenCalledWith(3, {
        hourlyWageCents: 1390,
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
      })
    )
  })

  it('Logins nicht geladen: ein verknüpfter Login steht als „verknüpft“, nicht als „kein Login“', async () => {
    api.fetchEmployeeProfile.mockResolvedValue(
      profile({ employee: { ...EMPLOYEE, userId: 7 } })
    )
    auth.fetchUsers.mockRejectedValue(new Error('Netzwerkfehler'))
    api.updateEmployee.mockResolvedValue({ ...EMPLOYEE, userId: 7 })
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
      expect(api.updateEmployee).toHaveBeenCalledWith(3, { weeklyHours: 25 })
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

  it('mit Stundenlohn: geschätzte Bezahlung mit Rechenweg', async () => {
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
                hourlyWageCents: 1390,
                amountCents: 1390,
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
    expect(screen.getByTestId('pay-month')).toHaveTextContent('≈ 13,90 €')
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
              overCents: 1200,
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
    ).toHaveTextContent('höchstens 603,00 € verdienen (Stand 2026')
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
