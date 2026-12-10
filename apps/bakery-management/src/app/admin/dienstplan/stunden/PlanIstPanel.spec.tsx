import React from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { PlanIstPanel } from './PlanIstPanel'
import {
  fetchPlanIstDetail,
  fetchPlanIstMonth,
  type PlanIstMonth,
  type PlanIstPerson,
} from './planIstApi'

jest.mock('./planIstApi', () => ({
  fetchPlanIstMonth: jest.fn(),
  fetchPlanIstDetail: jest.fn(),
}))

const month = '2027-01'
const loadMonth = jest.mocked(fetchPlanIstMonth)
const loadDetail = jest.mocked(fetchPlanIstDetail)
const absence = { urlaub: 60, feiertag: 90, sonstiges_bezahlt: 30 }
const person: PlanIstPerson = {
  employeeId: 7,
  displayName: 'Vera Beispiel',
  source: 'ist',
  ist: {
    status: 'abgeschlossen',
    partialPeriod: false,
    minutes: {
      openDays: 0,
      absence,
    },
    openSessions: 0,
    daysWithWarnings: 1,
  },
  comparison: {
    plan: {
      workedMinutes: 420,
      nightMinutes: 120,
      sundayMinutes: 60,
      holidayMinutes: 0,
      grossCents: 15000,
    },
    ist: {
      workedMinutes: 480,
      nightMinutes: 180,
      sundayMinutes: 90,
      holidayMinutes: 0,
      grossCents: 17400,
    },
    monthBoundaryShift: false,
    deltaGrossCents: 2400,
  },
  full: {
    surcharges: { warnings: [] },
    zeiterfassungControl: {
      target: { verwaltung: 1500, zeiterfassung: 1440 },
      balance: null,
    },
  },
}

const closed: PlanIstMonth = {
  istMonth: {
    status: 'abgeschlossen',
    origin: 'snapshot',
    changedAt: '2027-02-02T10:00:00+01:00',
    message: 'Die Zeiterfassung ist nicht erreichbar.',
    excessiveScope: false,
  },
  unmatchedPersons: { count: 1, personIds: ['p_bernd_muster'] },
  rows: [person],
}

beforeEach(() => {
  jest.clearAllMocks()
})

it('zeigt Plan, Ist und Bruttodifferenz eines Abschlusses und lädt bei Bedarf den Tagesvergleich', async () => {
  loadMonth.mockResolvedValue(closed)
  loadDetail.mockResolvedValue({
    ...person,
    days: [
      {
        date: '2027-01-05',
        planShifts: [{ time: '22:00-02:00 (+1)', minutes: 240 }],
        status: 'ok',
        istMinutes: 235,
        hasWarnings: true,
      },
      {
        date: '2027-01-06',
        planShifts: [],
        status: 'no-data',
        istMinutes: null,
        hasWarnings: false,
      },
    ],
  })
  render(<PlanIstPanel month={month} area="backstube" />)

  expect(
    await screen.findByText('Zeiterfassung: Monat abgeschlossen')
  ).toBeVisible()
  expect(loadMonth).toHaveBeenCalledWith(month, 'backstube')
  expect(screen.getByText('Gespeicherter Monatsabschluss')).toBeVisible()
  expect(
    screen.getByText(/In der Zeiterfassung geändert am 02.02.2027/)
  ).toBeVisible()
  expect(
    screen.getByText('Ist abgeschlossen · Lohnschätzung nach Ist')
  ).toBeVisible()
  const comparison = screen.getByRole('table', {
    name: /Plan ↔ Ist.*Vera Beispiel/,
  })
  const hours = within(comparison).getByRole('row', { name: /Arbeitszeit/ })
  expect(within(hours).getByText('7:00 h')).toBeVisible()
  expect(within(hours).getByText('8:00 h')).toBeVisible()
  expect(screen.getByText(/Bruttodifferenz.*24,00/)).toBeVisible()
  expect(
    screen.getByRole('heading', { name: 'Nicht zugeordnet' })
  ).toBeVisible()
  expect(screen.getByText('1 ohne Zuordnung zur Verwaltung')).toBeVisible()
  expect(loadDetail).not.toHaveBeenCalled()

  fireEvent.click(
    screen.getByRole('button', { name: 'Tagesvergleich · Vera Beispiel' })
  )
  const days = await screen.findByRole('table', {
    name: 'Tagesvergleich nach Schichtbeginn',
  })
  expect(loadDetail).toHaveBeenCalledWith(month, 7)
  expect(within(days).getByText('22:00-02:00 (+1) · 4:00 h')).toBeVisible()
  expect(within(days).getByText('3:55 h')).toBeVisible()
  expect(
    within(days).getByRole('img', { name: 'Warnung aus der Zeiterfassung' })
  ).toBeVisible()
  expect(within(days).getByText('Keine Daten')).toBeVisible()
  expect(
    screen.getByText('Sonstige bezahlte Abwesenheit · 0:30 h')
  ).toBeVisible()
  expect(screen.getByText(/Soll laut Vertrag.*Verwaltung/)).toBeVisible()
})

it('zeigt vorläufige Minuten und offene Tage bei weiterhin planbasierter Schätzung', async () => {
  const planned = { ...person, source: 'plan' as const }
  loadMonth.mockResolvedValue({
    ...closed,
    istMonth: {
      ...closed.istMonth,
      status: 'offen',
      origin: 'live',
      changedAt: null,
      message: null,
      excessiveScope: true,
    },
    rows: [
      {
        ...planned,
        ist: { ...person.ist, status: 'vorläufig' },
        comparison: {
          ...person.comparison,
          ist: { ...person.comparison.ist, grossCents: null },
          deltaGrossCents: null,
        },
      },
      {
        ...planned,
        employeeId: 8,
        displayName: 'Mia Test',
        ist: {
          ...person.ist,
          status: 'offen',
          minutes: { absence, openDays: 3 },
          openSessions: 2,
        },
        comparison: {
          ...person.comparison,
          ist: {
            workedMinutes: null,
            nightMinutes: null,
            sundayMinutes: null,
            holidayMinutes: null,
            grossCents: null,
          },
          deltaGrossCents: null,
        },
      },
    ],
  })
  loadDetail.mockResolvedValue({
    ...planned,
    ist: { ...planned.ist, status: 'vorläufig' },
    days: [],
  })
  render(<PlanIstPanel month={month} area="alle" />)

  expect(await screen.findByText('Zeiterfassung: Monat offen')).toBeVisible()
  expect(
    screen.getByText('Ist vorläufig · Lohnschätzung nach Plan')
  ).toBeVisible()
  expect(
    screen.getByText('Ist offen (3 Tage) · Lohnschätzung nach Plan')
  ).toBeVisible()
  expect(screen.getByText('2 Sitzungen ohne Gehen')).toBeVisible()
  expect(screen.getAllByText('1 Tag mit Warnungen')).toHaveLength(2)
  expect(
    screen.getByText(
      'Token hat zu viele Rechte - bitte ohne Krankheitsminuten neu anlegen'
    )
  ).toBeVisible()
  const hours = within(
    screen.getByRole('table', { name: /Plan ↔ Ist.*Mia Test/ })
  ).getByRole('row', { name: /Arbeitszeit/ })
  expect(within(hours).getByText('Offen')).toBeVisible()
  expect(within(hours).queryByText('0:00 h')).not.toBeInTheDocument()
  fireEvent.click(
    screen.getByRole('button', { name: 'Tagesvergleich · Vera Beispiel' })
  )
  expect(await screen.findByText(/Soll laut Vertrag.*Verwaltung/)).toBeVisible()
})

it('kennzeichnet einen Teilzeitraum und die Zuordnung einer Schicht am Monatswechsel', async () => {
  loadMonth.mockResolvedValue({
    ...closed,
    rows: [
      {
        ...person,
        source: 'plan',
        ist: { ...person.ist, status: 'vorläufig', partialPeriod: true },
        comparison: {
          ...person.comparison,
          ist: { ...person.comparison.ist, grossCents: null },
          monthBoundaryShift: true,
          deltaGrossCents: null,
        },
      },
    ],
  })
  render(<PlanIstPanel month={month} area="alle" />)

  expect(
    await screen.findByText(
      'Ist vorläufig · Teilzeitraum · Lohnschätzung nach Plan'
    )
  ).toBeVisible()
  expect(
    screen.getByText(
      /Plan zählt die Arbeitszeit je Kalendertag.*Monat des Schichtbeginns/
    )
  ).toBeVisible()
  expect(screen.getByText('Bruttodifferenz (Ist − Plan) · Offen')).toBeVisible()
})

it('zeigt fehlende Zeiterfassungsdaten ohne erfundene Nullwerte', async () => {
  loadMonth.mockResolvedValue({
    ...closed,
    istMonth: {
      status: 'no-data',
      origin: null,
      changedAt: null,
      message: null,
      excessiveScope: false,
    },
    unmatchedPersons: { count: 0, personIds: [] },
    rows: [
      {
        ...person,
        source: 'plan',
        ist: {
          status: 'no-data',
          partialPeriod: false,
          minutes: null,
          openSessions: null,
          daysWithWarnings: null,
        },
        comparison: {
          ...person.comparison,
          ist: {
            workedMinutes: null,
            nightMinutes: null,
            sundayMinutes: null,
            holidayMinutes: null,
            grossCents: null,
          },
          deltaGrossCents: null,
        },
      },
    ],
  })
  render(<PlanIstPanel month={month} area="alle" />)
  expect(
    await screen.findByText('Keine Zeiterfassungsdaten für diesen Monat')
  ).toBeVisible()
  expect(
    screen.getByText('Keine Ist-Daten · Lohnschätzung nach Plan')
  ).toBeVisible()
  const hours = within(screen.getByRole('table')).getByRole('row', {
    name: /Arbeitszeit/,
  })
  expect(within(hours).getByText('Keine Daten')).toBeVisible()
  expect(within(hours).queryByText('0:00 h')).not.toBeInTheDocument()
})
