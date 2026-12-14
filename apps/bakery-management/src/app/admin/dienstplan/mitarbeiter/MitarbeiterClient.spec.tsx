import React from 'react'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import MitarbeiterClient from './MitarbeiterClient'
import { fakeSession, WithSession } from '../../../../lib/testing/fakeSession'
import * as dienstplanApi from '../../../../lib/dienstplanApi'
import * as authApi from '../../../../lib/authApi'
import { fetchTrainingOverview } from '../../../../lib/trainingsApi'
import { touchStyle } from '../../../../lib/testing/touchTarget'

jest.mock('next/navigation', () => ({
  usePathname: () => '/admin/dienstplan/mitarbeiter',
}))
jest.mock('../../../../lib/dienstplanApi', () => ({
  ...jest.requireActual('../../../../lib/dienstplanApi'),
  fetchEmployees: jest.fn(),
  listWageRates: jest.fn(),
  listSurchargeProfiles: jest.fn(),
  fetchSurchargeProposal: jest.fn(),
  saveSurchargeProfile: jest.fn(),
  listResponsibilityLevels: jest.fn(),
  saveWageRate: jest.fn(),
  saveResponsibilityRate: jest.fn(),
  saveResponsibilityLevel: jest.fn(),
  deleteWageRate: jest.fn(),
  deleteResponsibilityLevel: jest.fn(),
  deleteResponsibilityRate: jest.fn(),
  createEmployee: jest.fn(),
  updateEmployee: jest.fn(),
}))
jest.mock('../../../../lib/authApi', () => ({
  fetchUsers: jest.fn(),
}))
jest.mock('../../../../lib/trainingsApi', () => ({
  ...jest.requireActual('../../../../lib/trainingsApi'),
  fetchTrainingOverview: jest.fn(),
}))
const overview = jest.mocked(fetchTrainingOverview)
const api = dienstplanApi as jest.Mocked<typeof dienstplanApi>
const auth = authApi as jest.Mocked<typeof authApi>

const NOW = '2026-11-05T08:00:00.000Z'

function employee(
  overrides: Partial<dienstplanApi.Employee>
): dienstplanApi.Employee {
  return {
    id: 1,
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
    ...overrides,
  }
}

// Erfundene Personen - das Repo ist öffentlich.
const EMPLOYEES: dienstplanApi.Employee[] = [
  employee({ id: 1 }),
  employee({
    id: 2,
    displayName: 'Max Muster',
    area: 'backstube',
    employmentType: 'vollzeit',
    weeklyHours: 40,
    entryDate: null,
    color: null,
  }),
  employee({
    id: 3,
    displayName: 'Anna Probe',
    area: 'verkauf',
    employmentType: 'minijob',
    weeklyHours: null,
  }),
  employee({
    id: 4,
    displayName: 'Otto Test',
    area: 'fahrer',
    active: false,
    exitDate: '2026-06-30',
  }),
]

function renderList() {
  return render(
    <WithSession value={fakeSession({ role: 'inhaber' })}>
      <MitarbeiterClient />
    </WithSession>
  )
}

function dialog() {
  return within(screen.getByRole('dialog'))
}

describe('Dienstplan - Mitarbeiterliste', () => {
  beforeEach(() => {
    api.fetchEmployees.mockReset().mockResolvedValue(EMPLOYEES)
    overview
      .mockReset()
      .mockResolvedValue({ today: '2026-11-15', employees: [] })
    api.listWageRates.mockReset().mockResolvedValue([])
    api.listSurchargeProfiles.mockReset().mockResolvedValue([])
    api.fetchSurchargeProposal.mockReset()
    api.saveSurchargeProfile.mockReset()
    api.listResponsibilityLevels.mockReset().mockResolvedValue([])
    api.saveWageRate.mockReset()
    api.saveResponsibilityRate.mockReset()
    api.saveResponsibilityLevel.mockReset()
    api.deleteWageRate.mockReset()
    api.deleteResponsibilityLevel.mockReset()
    api.deleteResponsibilityRate.mockReset()
    api.createEmployee.mockReset()
    auth.fetchUsers.mockReset().mockResolvedValue([
      {
        id: 7,
        username: 'test.verkauf',
        displayName: 'Test Verkauf',
        role: 'verkauf',
        active: true,
        hasPin: false,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ])
  })

  it('zeigt die Schulungshinweise als Text an der richtigen Person und verlinkt den Nachweis', async () => {
    overview.mockResolvedValue({
      today: '2026-11-15',
      employees: [
        {
          ...EMPLOYEES[0],
          alert: 'bald',
          required: true,
          obligations: [],
          warnings: [],
          trainings: [],
        },
        {
          ...EMPLOYEES[1],
          alert: 'ueberfaellig',
          required: true,
          obligations: [],
          warnings: [],
          trainings: [],
        },
        {
          ...EMPLOYEES[2],
          alert: 'offen',
          required: true,
          obligations: [],
          warnings: [],
          trainings: [],
        },
      ],
    })
    renderList()
    expect(
      await within(await screen.findByTestId('employee-1')).findByText(
        'Schulung fällig'
      )
    ).toBeVisible()
    expect(
      within(screen.getByTestId('employee-2')).getByText('Schulung überfällig')
    ).toBeVisible()
    expect(
      within(screen.getByTestId('employee-3')).getByText('Schulung offen')
    ).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Schulungsnachweis' })
    ).toHaveAttribute('href', '/admin/dienstplan/mitarbeiter/schulungen/druck')
  })

  it('zeigt den Zuschlagsvorschlag und speichert das Profil erst nach Bestätigung', async () => {
    const validFrom = '2027-01-01'
    const rules: dienstplanApi.SurchargeRuleInput[] = [
      {
        kind: 'nacht',
        fromTime: '20:00',
        toTime: '06:00',
        percent: 25,
        validFrom,
        requiresStartBeforeMidnight: false,
      },
      {
        kind: 'nacht_0_4',
        fromTime: '00:00',
        toTime: '04:00',
        percent: 40,
        validFrom,
        requiresStartBeforeMidnight: true,
      },
      {
        kind: 'sonntag',
        fromTime: null,
        toTime: null,
        percent: 50,
        validFrom,
        requiresStartBeforeMidnight: false,
      },
      {
        kind: 'feiertag',
        fromTime: null,
        toTime: null,
        percent: 125,
        validFrom,
        requiresStartBeforeMidnight: false,
      },
      {
        kind: 'feiertag_hoch',
        fromTime: null,
        toTime: null,
        percent: 150,
        validFrom,
        requiresStartBeforeMidnight: false,
      },
    ]
    api.fetchSurchargeProposal.mockResolvedValue({
      validFrom,
      rules,
      status: 'ok',
    })
    const saved = {
      id: 8,
      name: 'Nacht Muster',
      rules: rules.map((rule, index) => ({ ...rule, id: index + 10 })),
    }
    api.saveSurchargeProfile.mockImplementation(async () => {
      api.listSurchargeProfiles.mockResolvedValue([saved])
      return saved
    })
    renderList()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Neues Zuschlagsprofil' })
    )
    const d = dialog()
    expect(await d.findByText(/Vorschlag für Nacht/)).toBeVisible()
    expect(
      d
        .getAllByLabelText('Prozent')
        .map((field) => (field as HTMLInputElement).value)
    ).toEqual(['25', '40', '50', '125', '150'])
    expect(
      d.getAllByRole('checkbox', { name: 'Nur bei Beginn vor 0 Uhr' })[1]
    ).toBeChecked()
    expect(d.getAllByLabelText('Von')[0]).toHaveValue('20:00')
    expect(d.getAllByLabelText('Bis')[0]).toHaveValue('06:00')
    fireEvent.change(d.getByLabelText('Profilname'), {
      target: { value: saved.name },
    })
    expect(api.saveSurchargeProfile).not.toHaveBeenCalled()
    fireEvent.click(
      d.getByRole('button', { name: 'Profil bestätigen und speichern' })
    )
    expect(await screen.findByText(saved.name)).toBeVisible()
    expect(api.saveSurchargeProfile).toHaveBeenCalledWith(
      { name: saved.name, rules },
      undefined
    )
    expect(api.updateEmployee).not.toHaveBeenCalled()
  })

  it('lädt den Vorschlag bei einem Jahreswechsel neu und behält manuell geänderte Regeln', async () => {
    const validFrom = '2027-01-01'
    const night: dienstplanApi.SurchargeRuleInput = {
      kind: 'nacht',
      fromTime: '20:00',
      toTime: '06:00',
      percent: 25,
      validFrom,
      requiresStartBeforeMidnight: false,
    }
    api.fetchSurchargeProposal
      .mockResolvedValueOnce({
        validFrom,
        status: 'ok',
        rules: [
          night,
          {
            ...night,
            kind: 'sonntag',
            fromTime: null,
            toTime: null,
            percent: 50,
          },
        ],
      })
      .mockResolvedValueOnce({
        validFrom: '2028-01-01',
        status: 'no-config',
        rules: null,
      })
    api.saveSurchargeProfile.mockResolvedValue({
      id: 8,
      name: 'Nacht Muster',
      rules: [],
    })

    renderList()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Neues Zuschlagsprofil' })
    )
    const d = dialog()
    expect(await d.findByText(/Vorschlag für Nacht/)).toBeVisible()
    fireEvent.change(d.getByLabelText('Profilname'), {
      target: { value: 'Nacht Muster' },
    })
    fireEvent.change(d.getByLabelText('Gültig ab'), {
      target: { value: '2027-02-01' },
    })
    expect(api.fetchSurchargeProposal).toHaveBeenCalledTimes(1)
    fireEvent.change(d.getAllByLabelText('Prozent')[0], {
      target: { value: '22,5' },
    })
    fireEvent.change(d.getByLabelText('Gültig ab'), {
      target: { value: '2028-01-01' },
    })

    expect(
      await d.findByText(/keine Parameter für einen Vorschlag/)
    ).toBeVisible()
    expect(d.queryByText(/Vorschlag für Nacht/)).not.toBeInTheDocument()
    expect(api.fetchSurchargeProposal).toHaveBeenLastCalledWith('2028-01-01')
    expect(d.getByLabelText('Prozent')).toHaveValue('22,5')
    expect(
      d.queryByText('Sonntag', { selector: 'legend' })
    ).not.toBeInTheDocument()
    fireEvent.click(
      d.getByRole('button', { name: 'Profil bestätigen und speichern' })
    )
    expect(api.saveSurchargeProfile).toHaveBeenCalledWith(
      {
        name: 'Nacht Muster',
        rules: [{ ...night, percent: 22.5, validFrom: '2028-01-01' }],
      },
      undefined
    )
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
  })

  it('zeigt den leeren Grundlohn und speichert einen Satz trotz Prüfhinweis', async () => {
    const warning = {
      code: 'below_minimum_wage',
      message: 'unter Mindestlohn 2027: 14,60 € - prüfen',
    }
    const row: dienstplanApi.WageRate = {
      id: 10,
      validFrom: '2027-01-01',
      hourlyCents: 1410,
      minimumWage: { status: 'below', limitCents: 1460, warning },
    }
    api.saveWageRate.mockResolvedValue({ data: row, warnings: [warning] })
    renderList()
    expect(
      await screen.findByText('Noch kein Grundlohn hinterlegt')
    ).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Grundlohn anlegen' }))
    const d = dialog()
    fireEvent.change(d.getByLabelText('Gültig ab'), {
      target: { value: row.validFrom },
    })
    fireEvent.change(d.getByLabelText('Betrag je Stunde (€)'), {
      target: { value: '14,10' },
    })
    api.listWageRates.mockResolvedValue([row])
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(warning.message)
    const table = await screen.findByRole('table', {
      name: 'Grundlohn-Verlauf',
    })
    expect(within(table).getByText('01.01.2027')).toBeVisible()
    expect(api.saveWageRate).toHaveBeenCalledWith(
      { validFrom: '2027-01-01', hourlyCents: 1410 },
      undefined
    )

    fireEvent.click(
      within(table).getByRole('button', {
        name: 'Eintrag ab 01.01.2027 bearbeiten',
      })
    )
    fireEvent.change(dialog().getByLabelText('Betrag je Stunde (€)'), {
      target: { value: '15,00' },
    })
    fireEvent.click(dialog().getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(api.saveWageRate).toHaveBeenLastCalledWith(
        { validFrom: '2027-01-01', hourlyCents: 1500 },
        10
      )
    )

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Eintrag ab 01.01.2027 löschen',
      })
    )
    expect(api.deleteWageRate).not.toHaveBeenCalled()
    api.listWageRates.mockResolvedValue([])
    fireEvent.click(dialog().getByRole('button', { name: 'Löschen' }))
    expect(
      await screen.findByText('Noch kein Grundlohn hinterlegt')
    ).toBeVisible()
    expect(api.deleteWageRate).toHaveBeenCalledWith(10)
  })

  it('zeigt Stufe und Abweichung in der Fairness-Liste und speichert eine datierte Monatszulage', async () => {
    const level = { id: 3, name: 'Leitung Muster', versions: [] }
    api.listResponsibilityLevels.mockResolvedValue([level])
    api.fetchEmployees.mockResolvedValue([
      employee({
        displayName: 'Vera Beispiel',
        wageComparison: {
          wageMode: 'individuell',
          hourlyRateCents: 1550,
          differenceCents: 50,
          responsibilityLevelId: 3,
          minimumWage: { status: 'no-config', limitCents: null, warning: null },
        },
      }),
    ])
    renderList()
    const fairness = await screen.findByRole('table', {
      name: 'Fairness-Liste',
    })
    expect(within(fairness).getByText('Leitung Muster')).toBeVisible()
    expect(
      within(fairness).getByText(/weicht vom Grundlohn ab: \+0,50/)
    ).toBeVisible()
    expect(within(fairness).getByText('Eigener Lohn')).toBeVisible()
    expect(
      within(fairness).getByText('Mindestlohn nicht hinterlegt')
    ).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Zulage anlegen' }))
    const d = dialog()
    fireEvent.change(d.getByLabelText('Gültig ab'), {
      target: { value: '2027-04-16' },
    })
    fireEvent.mouseDown(d.getByRole('combobox', { name: 'Zulage' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Je Monat' }))
    fireEvent.change(d.getByLabelText('Betrag je Monat (€)'), {
      target: { value: '100,00' },
    })
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(api.saveResponsibilityRate).toHaveBeenCalledWith(
        3,
        { validFrom: '2027-04-16', centsPerHour: null, centsPerMonth: 10000 },
        undefined
      )
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Stufe löschen' })
    )
    api.deleteResponsibilityLevel.mockRejectedValueOnce(
      new Error('Diese Stufe wird in einem Vertragsstand verwendet.')
    )
    fireEvent.click(dialog().getByRole('button', { name: 'Löschen' }))
    expect(
      await screen.findByText(
        'Diese Stufe wird in einem Vertragsstand verwendet.'
      )
    ).toBeVisible()
  })

  it('gruppiert die aktiven nach Bereich, Verkauf zuerst, mit Link zum Profil', async () => {
    renderList()
    const verkauf = await screen.findByRole('region', { name: /Verkauf/ })
    const headings = screen
      .getAllByRole('heading', { level: 2 })
      .map((h) => h.textContent)
    expect(headings).toEqual([
      'Verkauf (2)',
      'Backstube (1)',
      'Grundlohn & Stufen',
      'Zuschlagsprofile',
    ])
    const names = within(verkauf)
      .getAllByRole('link')
      .map((l) => l.textContent)
    expect(names[0]).toContain('Anna Probe')
    expect(names[1]).toContain('Erika Beispiel')
    expect(screen.getByTestId('employee-1')).toHaveAttribute(
      'href',
      '/admin/dienstplan/mitarbeiter/1'
    )
    expect(screen.getByTestId('employee-1')).toHaveTextContent(
      'Teilzeit · 20 Std./Woche · seit 01.03.2025'
    )
    expect(screen.getByTestId('employee-2')).toHaveTextContent('Eintritt fehlt')
    expect(screen.getByTestId('employee-1')).not.toHaveTextContent(
      'Eintritt fehlt'
    )
    expect(screen.queryByText('Otto Test')).not.toBeInTheDocument()
  })

  it('filtert nach ausgeschieden und alle', async () => {
    renderList()
    await screen.findByRole('link', { name: /Erika Beispiel/ })
    fireEvent.click(screen.getByRole('button', { name: 'Ausgeschieden' }))
    expect(screen.getByRole('link', { name: /Otto Test/ })).toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: /Erika Beispiel/ })
    ).not.toBeInTheDocument()
    expect(
      within(screen.getByTestId('employee-4')).getByText('ausgeschieden')
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Alle' }))
    expect(
      screen.getByRole('link', { name: /Erika Beispiel/ })
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Otto Test/ })).toBeInTheDocument()
  })

  it('zeigt eine leere Liste mit Hinweis', async () => {
    api.fetchEmployees.mockResolvedValue([])
    renderList()
    expect(
      await screen.findByText(/Noch keine Mitarbeiter/)
    ).toBeInTheDocument()
  })

  it('zeigt die deutsche Meldung der API, wenn das Laden scheitert', async () => {
    api.fetchEmployees.mockRejectedValue(
      new Error('Nur mit persönlicher Anmeldung.')
    )
    renderList()
    expect(
      await screen.findByText('Nur mit persönlicher Anmeldung.')
    ).toBeInTheDocument()
    // Nicht geladen ist nicht leer: keine erfundene leere Liste.
    expect(screen.queryByText(/Noch keine Mitarbeiter/)).not.toBeInTheDocument()

    api.fetchEmployees.mockResolvedValue(EMPLOYEES)
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    expect(await screen.findByText('Erika Beispiel')).toBeInTheDocument()
    expect(
      screen.queryByText('Nur mit persönlicher Anmeldung.')
    ).not.toBeInTheDocument()
  })

  it('markiert Mitarbeiter und führt über den Reiter Plan zurück zum Kalender', async () => {
    renderList()
    const tabs = within(
      screen.getByRole('navigation', { name: 'Dienstplan-Reiter' })
    )
    expect(
      tabs.getByRole('link', { name: 'Mitarbeiter', current: 'page' })
    ).toBeVisible()
    expect(tabs.getByRole('link', { name: 'Plan' })).toHaveAttribute(
      'href',
      '/admin/dienstplan'
    )
    await screen.findByText('Erika Beispiel')
  })

  it('legt einen Mitarbeiter an (Name Pflicht, Stunden geprüft, Login optional)', async () => {
    api.createEmployee.mockResolvedValue({
      data: employee({ id: 9, displayName: 'Lena Neu' }),
      warnings: [
        {
          code: 'below_minimum_wage',
          message: 'unter Mindestlohn 2027: 14,60 € - prüfen',
        },
      ],
    })
    renderList()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Neuer Mitarbeiter' })
    )
    const d = dialog()
    const anlegen = d.getByRole('button', { name: 'Anlegen' })
    expect(anlegen).toBeDisabled()
    fireEvent.change(d.getByLabelText(/^Name/), {
      target: { value: '  Lena Neu ' },
    })
    expect(anlegen).toBeEnabled()
    fireEvent.change(d.getByLabelText(/Wochenstunden/), {
      target: { value: '80' },
    })
    expect(d.getByText('Eine Zahl von 0 bis 60.')).toBeInTheDocument()
    expect(anlegen).toBeDisabled()
    fireEvent.change(d.getByLabelText(/Wochenstunden/), {
      target: { value: '12,5' },
    })
    fireEvent.change(d.getByLabelText(/Eintritt/), {
      target: { value: '2026-12-01' },
    })
    fireEvent.click(d.getByRole('radio', { name: 'Farbe #43A047' }))
    await waitFor(() => expect(auth.fetchUsers).toHaveBeenCalled())
    fireEvent.click(anlegen)

    await waitFor(() =>
      expect(api.createEmployee).toHaveBeenCalledWith({
        displayName: 'Lena Neu',
        area: 'verkauf',
        employmentType: null,
        weeklyHours: 12.5,
        hourlyWageCents: null,
        entryDate: '2026-12-01',
        exitDate: null,
        color: '#43A047',
        userId: null,
        note: null,
      })
    )
    expect(await screen.findByText(/Lena Neu angelegt/)).toHaveTextContent(
      'Lena Neu angelegt. Im Profil den Urlaubsanspruch eintragen.'
    )
    expect(screen.getByRole('link', { name: 'Profil öffnen' })).toHaveAttribute(
      'href',
      '/admin/dienstplan/mitarbeiter/9'
    )
    expect(api.fetchEmployees).toHaveBeenCalledTimes(2)
    expect(
      await screen.findByText(
        'Hinweis: unter Mindestlohn 2027: 14,60 € - prüfen'
      )
    ).toBeVisible()
  })

  it('legt eine Gesellschafterin als „Inhaber (unbezahlt)“ ohne Lohnfeld an (TASK-091)', async () => {
    api.createEmployee.mockResolvedValue({
      data: employee({
        id: 9,
        displayName: 'Ines Teilhaberin',
        employmentType: 'mitinhaber',
        weeklyHours: null,
      }),
      warnings: [],
    })
    renderList()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Neuer Mitarbeiter' })
    )
    const d = dialog()
    fireEvent.change(d.getByLabelText(/^Name/), {
      target: { value: 'Ines Teilhaberin' },
    })
    fireEvent.change(d.getByLabelText(/Stundenlohn/), {
      target: { value: '15,00' },
    })
    fireEvent.mouseDown(d.getByRole('combobox', { name: 'Beschäftigung' }))
    fireEvent.click(screen.getByRole('option', { name: 'Inhaber (unbezahlt)' }))
    expect(d.queryByLabelText(/Stundenlohn/)).not.toBeInTheDocument()
    expect(d.getByText(/kein Lohn, keine Lohnabrechnung/)).toBeVisible()
    expect(d.getByLabelText(/Wochenstunden \(Soll, optional\)/)).toBeVisible()
    await waitFor(() => expect(auth.fetchUsers).toHaveBeenCalled())
    fireEvent.click(d.getByRole('button', { name: 'Anlegen' }))
    await waitFor(() =>
      expect(api.createEmployee).toHaveBeenCalledWith(
        expect.objectContaining({
          displayName: 'Ines Teilhaberin',
          employmentType: 'mitinhaber',
          hourlyWageCents: null,
        })
      )
    )
    // Inhaber (unbezahlt) haben keinen Urlaubsanspruch - kein Hinweis darauf.
    const meldung = await screen.findByText(/Ines Teilhaberin angelegt/)
    expect(meldung).not.toHaveTextContent('Urlaubsanspruch')
  })

  it('beschriftet Gesellschafter in der Liste, ohne Eintritt- oder Lohn-Hinweis (TASK-091)', async () => {
    api.fetchEmployees.mockResolvedValue([
      ...EMPLOYEES,
      employee({
        id: 5,
        displayName: 'Ines Teilhaberin',
        area: 'backstube',
        employmentType: 'mitinhaber',
        weeklyHours: null,
        entryDate: null,
        wageComparison: {
          hourlyRateCents: null,
          differenceCents: null,
          wageMode: 'individuell',
          responsibilityLevelId: null,
          minimumWage: { status: 'unpaid', limitCents: null, warning: null },
        },
      }),
    ])
    renderList()
    const row = await screen.findByTestId('employee-5')
    expect(within(row).getByText('Inhaber (unbezahlt)')).toBeVisible()
    expect(within(row).queryByText('Eintritt fehlt')).not.toBeInTheDocument()
    // Max Muster ohne Eintritt behält den Hinweis.
    expect(
      within(screen.getByTestId('employee-2')).getByText('Eintritt fehlt')
    ).toBeVisible()
    const fairness = await screen.findByRole('table', {
      name: 'Fairness-Liste',
    })
    expect(
      within(fairness).queryByText('Ines Teilhaberin')
    ).not.toBeInTheDocument()
  })

  it('zeigt einen Fehler der API im Dialog', async () => {
    api.createEmployee.mockRejectedValue(
      new Error('Das Austrittsdatum liegt vor dem Eintrittsdatum.')
    )
    renderList()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Neuer Mitarbeiter' })
    )
    fireEvent.change(dialog().getByLabelText(/^Name/), {
      target: { value: 'Lena Neu' },
    })
    fireEvent.click(dialog().getByRole('button', { name: 'Anlegen' }))
    expect(
      await dialog().findByText(
        'Das Austrittsdatum liegt vor dem Eintrittsdatum.'
      )
    ).toBeInTheDocument()
  })

  it('Logins nicht geladen: Feld gesperrt mit Hinweis statt leerer Liste', async () => {
    auth.fetchUsers.mockRejectedValue(new Error('Netzwerkfehler'))
    renderList()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Neuer Mitarbeiter' })
    )
    expect(
      await dialog().findByText(
        'Logins konnten nicht geladen werden - Verknüpfung bleibt unverändert.'
      )
    ).toBeInTheDocument()
    expect(
      dialog().getByRole('combobox', { name: 'Login (optional)' })
    ).toHaveAttribute('aria-disabled', 'true')
  })

  it('Farbfelder sind auf Touch-Geräten 44 px groß (Layout-Kit)', async () => {
    renderList()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Neuer Mitarbeiter' })
    )
    expect(
      touchStyle(dialog().getByRole('radio', { name: 'Farbe #43A047' }))
    ).toMatchObject({ 'min-width': '44px', 'min-height': '44px' })
    await waitFor(() => expect(auth.fetchUsers).toHaveBeenCalled())
  })
})
