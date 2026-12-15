import React from 'react'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import DienstplanClient from './DienstplanClient'
import userEvent from '@testing-library/user-event'
import { fakeSession, WithSession } from '../../../lib/testing/fakeSession'
import {
  ERIKA,
  LENA,
  MAX,
  WEEK,
  WEEK_HOURS,
  hoursOf,
  overview,
} from './dienstplanTestFixtures'
import * as dienstplanApi from '../../../lib/dienstplanApi'
import { touchStyle } from '../../../lib/testing/touchTarget'

const mockReplace = jest.fn()
jest.mock('next/navigation', () => ({
  usePathname: () => '/admin/dienstplan',
  useRouter: () => ({
    push: jest.fn(),
    replace: mockReplace,
    back: jest.fn(),
    prefetch: jest.fn(),
    refresh: jest.fn(),
  }),
}))
// „Wer ist da“ hat eigene Tests (WerIstDaCard.spec.tsx).
jest.mock('./WerIstDaCard', () => ({ WerIstDaCard: () => null }))
// „Hinweise der Woche“ hat eigene Tests (WochenHinweiseCard.spec.tsx).
jest.mock('./WochenHinweiseCard', () => ({ WochenHinweiseCard: () => null }))
jest.mock('../../../lib/dienstplanApi', () => ({
  ...jest.requireActual('../../../lib/dienstplanApi'),
  fetchCalendar: jest.fn(),
  fetchHoursOverview: jest.fn(),
  fetchBalances: jest.fn(),
  fetchShiftTemplates: jest.fn(),
  fetchEmployees: jest.fn(),
  fetchShiftBatches: jest.fn(),
  repeatShifts: jest.fn(),
  undoShiftBatch: jest.fn(),
  createShiftTemplate: jest.fn(),
  updateShiftTemplate: jest.fn(),
  deleteShiftTemplate: jest.fn(),
  createShift: jest.fn(),
  updateShift: jest.fn(),
  deleteShift: jest.fn(),
  createAbsence: jest.fn(),
  updateAbsence: jest.fn(),
  deleteAbsence: jest.fn(),
}))
const api = dienstplanApi as jest.Mocked<typeof dienstplanApi>

const SHIFT: dienstplanApi.Shift = {
  id: 21,
  employeeId: 3,
  date: '2026-11-10',
  startTime: '06:00',
  endTime: '12:00',
  breakMinutes: 0,
  minutes: 360,
  breakWarning: null,
  endsNextDay: false,
  endDate: '2026-11-10',
  note: null,
}

const SHORT_BREAK: dienstplanApi.BreakWarning = {
  code: 'break_too_short',
  message:
    'Mehr als 6 h Arbeit: mindestens 30 min Pause (§ 4 ArbZG). Geplant: 0 min.',
  workMinutes: 480,
  breakMinutes: 0,
  requiredMinutes: 30,
}

const SHIFT_WITH_WARNING: dienstplanApi.Shift = {
  ...SHIFT,
  endTime: '14:00',
  minutes: 480,
  breakWarning: SHORT_BREAK,
}

const URLAUB: dienstplanApi.Absence = {
  id: 31,
  employeeId: 4,
  type: 'urlaub',
  status: 'geplant',
  startDate: '2026-11-11',
  endDate: '2026-11-13',
  halfDay: false,
  days: 3,
  note: null,
}

const FREI: dienstplanApi.Absence = {
  id: 32,
  employeeId: 5,
  type: 'frei',
  status: 'genehmigt',
  startDate: '2026-11-14',
  endDate: '2026-11-14',
  halfDay: false,
  days: 1,
  note: null,
}

/** Öffnungszeiten wie in `opening-hours.core.js` (ISO-Wochentag). */
const OPENING: Record<number, dienstplanApi.OpeningHours | null> = {
  1: null,
  2: { opens: '05:30', closes: '13:30' },
  3: { opens: '05:30', closes: '13:30' },
  4: { opens: '05:30', closes: '13:30' },
  5: { opens: '05:30', closes: '13:30' },
  6: { opens: '05:30', closes: '12:30' },
  7: { opens: '08:00', closes: '11:00' },
}

/**
 * Besetzung, wie die API sie liefert - für die Tests von Hand: höchstens
 * eine Schicht am Tag (die Rechnung selbst prüft `vacationCore.test.js`).
 */
function besetzungFor(
  hours: dienstplanApi.OpeningHours | null,
  shift: dienstplanApi.Shift | undefined
): dienstplanApi.Besetzung | null {
  if (!hours) return null
  const segments: dienstplanApi.BesetzungSegment[] = []
  if (!shift) {
    segments.push({ from: hours.opens, to: hours.closes, employeeIds: [] })
  } else {
    const from = shift.startTime > hours.opens ? shift.startTime : hours.opens
    const to = shift.endTime < hours.closes ? shift.endTime : hours.closes
    if (from > hours.opens) {
      segments.push({ from: hours.opens, to: from, employeeIds: [] })
    }
    segments.push({ from, to, employeeIds: [shift.employeeId] })
    if (to < hours.closes) {
      segments.push({ from: to, to: hours.closes, employeeIds: [] })
    }
  }
  const gaps = segments
    .filter((x) => x.employeeIds.length === 0)
    .map(({ from, to }) => ({ from, to }))
  return {
    opens: hours.opens,
    closes: hours.closes,
    segments,
    gaps,
    breakCover: [],
    covered: gaps.length === 0,
  }
}

function calendar(
  overrides: Partial<dienstplanApi.Calendar> = {}
): dienstplanApi.Calendar {
  const shifts = overrides.shifts ?? [SHIFT]
  return {
    from: WEEK[0],
    to: WEEK[6],
    today: '2026-11-10',
    closedWeekdays: { weekdays: [1], source: 'default' },
    // Reihenfolge wie die API: Verkauf zuerst.
    employees: [ERIKA, LENA, MAX],
    substitutes: [],
    shifts,
    absences: [URLAUB, FREI],
    days: WEEK.map((date, i) => ({
      date,
      weekday: i + 1,
      holidayName: null,
      restDay: i === 0,
      closed: i === 0,
      weight: i === 0 ? 0 : 1,
      halfDayName: null,
      openingHours: OPENING[i + 1],
      verkaufBesetzt: shifts.filter((s) => s.date === date).length,
      besetzung: besetzungFor(
        OPENING[i + 1],
        shifts.find((s) => s.date === date && s.employeeId !== 4)
      ),
    })),
    hours: WEEK_HOURS,
    ...overrides,
  }
}

/** Kalender für einen beliebigen Zeitraum (wie die API: `from` = Anfrage). */
function calendarFor(range: {
  from: string
  to: string
}): dienstplanApi.Calendar {
  const start = new Date(`${range.from}T00:00:00Z`)
  const dates = WEEK.map((_, i) =>
    new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10)
  )
  const base = calendar({ shifts: [], absences: [] })
  return {
    ...base,
    from: range.from,
    to: range.to,
    days: base.days.map((d, i) => ({ ...d, date: dates[i] })),
  }
}

const TEMPLATES: dienstplanApi.ShiftTemplate[] = [
  {
    id: 1,
    name: 'Früh',
    startTime: '06:00',
    endTime: '12:00',
    breakMinutes: 0,
  },
  {
    id: 2,
    name: 'Spät',
    startTime: '12:00',
    endTime: '18:30',
    breakMinutes: 30,
  },
]

function renderCalendar(
  props: {
    week?: string
    month?: string
    year?: string
    view?: string
    area?: string
  } = {
    week: '2026-11-12',
  }
) {
  const session = fakeSession({ role: 'inhaber' })
  const view = render(<DienstplanClient {...props} />, {
    wrapper: ({ children }) => (
      <WithSession value={session}>{children}</WithSession>
    ),
  })
  return view
}

function dialog() {
  return within(screen.getByRole('dialog'))
}

async function ready() {
  // Erika (3) hat nicht in jeder Woche einen Eintrag - dann steht ihr
  // Bereich als Zeile „ohne Eintrag“ da (TASK-092).
  await screen.findAllByTestId(/^(row-3|idle-[a-z]+)$/)
}

/** Seltenes steht hinter „Mehr“ (TASK-092). */
function moreMenu() {
  fireEvent.click(screen.getByRole('button', { name: 'Mehr' }))
  return within(screen.getByRole('menu'))
}

describe('Dienstplan - Kalender (Woche)', () => {
  beforeEach(() => {
    jest.restoreAllMocks()
    mockReplace.mockReset()
    api.fetchCalendar.mockReset().mockResolvedValue(calendar())
    api.fetchHoursOverview
      .mockReset()
      .mockImplementation(async (period) => overview(period))
    api.fetchShiftTemplates.mockReset().mockResolvedValue(TEMPLATES)
    api.fetchEmployees.mockReset().mockResolvedValue([ERIKA, LENA, MAX])
    api.fetchShiftBatches.mockReset()
    api.repeatShifts.mockReset()
    api.undoShiftBatch.mockReset()
    api.createShift.mockReset()
    api.updateShift.mockReset()
    api.deleteShift.mockReset()
    api.createAbsence.mockReset()
    api.updateAbsence.mockReset()
    api.deleteAbsence.mockReset()
  })

  it('übernimmt die gezeigte Woche mit Vorschau, Listen und direkter Rücknahme', async () => {
    const shift = {
      ...SHIFT_WITH_WARNING,
      date: '2026-11-17',
      endDate: '2026-11-18',
      startTime: '22:00',
      endTime: '06:00',
      endsNextDay: true,
    }
    const detail = {
      employeeId: shift.employeeId,
      startTime: '06:00',
      endTime: '12:00',
      breakMinutes: 0,
    }
    const result: dienstplanApi.RepeatShiftResult = {
      batchId: null,
      create: [shift, { ...shift, date: '2026-11-19', endDate: '2026-11-20' }],
      skipped: [
        {
          ...detail,
          date: '2026-11-18',
          reason: 'abwesend',
          reasonDate: '2026-11-18',
          halfDay: true,
        },
      ],
      conflicts: [
        {
          ...detail,
          date: '2026-11-21',
          existingShiftId: 99,
          existingShiftDate: '2026-11-21',
          existingShiftTimes: '05:00-11:00',
        },
      ],
    }
    let finishSave!: (result: dienstplanApi.RepeatShiftResult) => void
    api.repeatShifts.mockResolvedValueOnce(result).mockReturnValueOnce(
      new Promise((resolve) => {
        finishSave = resolve
      })
    )
    let finishUndo!: (result: dienstplanApi.ShiftBatchUndo) => void
    api.undoShiftBatch.mockReturnValue(
      new Promise((resolve) => {
        finishUndo = resolve
      })
    )
    renderCalendar()
    await ready()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Mehr' }))
    await user.click(
      screen.getByRole('menuitem', { name: 'Schichten wiederholen' })
    )
    const dialog = within(
      screen.getByRole('dialog', { name: 'Schichten wiederholen' })
    )
    expect(await dialog.findByText(/Quellwoche KW 46/)).toBeVisible()
    expect(dialog.getByLabelText(/^Ab/)).toHaveValue('2026-11-16')
    fireEvent.change(dialog.getByLabelText(/Bis einschließlich/), {
      target: { value: '2026-11-22' },
    })
    await user.click(dialog.getByRole('button', { name: 'Vorschau' }))
    expect(
      await dialog.findByText('2 Schichten anlegen, 1 übersprungen, 1 Konflikt')
    ).toBeVisible()
    expect(dialog.getByText('2 davon mit zu kurzer Pause')).toBeVisible()
    await user.click(dialog.getByText('Schichten zum Anlegen'))
    expect(dialog.getAllByText(/22:00–06:00 \(\+1\)/)[0]).toBeVisible()
    await user.click(dialog.getByText('Übersprungene Schichten'))
    expect(dialog.getByText(/Abwesend \(halber Tag\)/)).toBeVisible()
    await user.click(dialog.getByText('Konflikte'))
    expect(dialog.getByText(/Überschneidung mit 05:00-11:00/)).toBeVisible()
    const input = {
      sourceWeek: '2026-11-09',
      from: '2026-11-16',
      to: '2026-11-22',
    }
    expect(api.repeatShifts).toHaveBeenLastCalledWith(input, true)
    await user.click(dialog.getByRole('button', { name: 'Anlegen' }))
    expect(dialog.getByRole('button', { name: 'Anlegen' })).toBeDisabled()
    expect(
      dialog.getByRole('button', { name: 'Zurück zur Eingabe' })
    ).toBeDisabled()
    expect(dialog.getByRole('button', { name: 'Abbrechen' })).toBeDisabled()
    await act(async () => finishSave({ ...result, batchId: 42 }))
    expect(await screen.findByText('2 Schichten angelegt.')).toBeVisible()
    expect(api.repeatShifts).toHaveBeenLastCalledWith(input, false)
    const undo = screen.getByRole('button', { name: 'Rückgängig' })
    await user.click(undo)
    expect(undo).toBeDisabled()
    const menu = moreMenu()
    expect(
      menu.getByRole('menuitem', { name: 'Letzte Wiederholungen' })
    ).toHaveAttribute('aria-disabled', 'true')
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    fireEvent.click(undo)
    expect(api.undoShiftBatch).toHaveBeenCalledTimes(1)
    await act(async () =>
      finishUndo({
        id: 42,
        deletedCount: 1,
        kept: [{ ...shift, displayName: 'Vera Beispiel' }],
      })
    )
    expect(await screen.findByText(/Wiederholung rückgängig: 1/)).toBeVisible()
    expect(
      screen.getByText(/Vera Beispiel · .*22:00–06:00 \(\+1\)/)
    ).toBeVisible()
    expect(api.undoShiftBatch).toHaveBeenCalledWith(42)
  })

  it('sperrt alle Läufe während einer Rücknahme und zeigt die erhaltene Schicht', async () => {
    api.fetchShiftBatches.mockResolvedValue([
      {
        id: 8,
        from: '2026-11-23',
        to: '2026-11-29',
        count: 3,
        remainingCount: 3,
        undone: false,
      },
      {
        id: 7,
        from: '2026-11-16',
        to: '2026-11-22',
        count: 4,
        remainingCount: 2,
        undone: false,
      },
      {
        id: 6,
        from: '2026-11-09',
        to: '2026-11-15',
        count: 2,
        remainingCount: 1,
        undone: true,
      },
    ])
    let finishUndo!: (result: dienstplanApi.ShiftBatchUndo) => void
    api.undoShiftBatch.mockReturnValue(
      new Promise((resolve) => {
        finishUndo = resolve
      })
    )
    renderCalendar()
    await ready()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Mehr' }))
    await user.click(
      screen.getByRole('menuitem', { name: 'Letzte Wiederholungen' })
    )
    const dialog = within(
      screen.getByRole('dialog', { name: 'Letzte Wiederholungen' })
    )
    expect(
      await dialog.findByText('4 angelegt · 2 noch vorhanden')
    ).toBeVisible()
    expect(
      dialog.getByText(/2 angelegt · 1 noch vorhanden · Rückgängig gemacht/)
    ).toBeVisible()
    const first = dialog.getByRole('button', {
      name: /Wiederholung 16\.11\.2026/,
    })
    const second = dialog.getByRole('button', {
      name: /Wiederholung 23\.11\.2026/,
    })
    await user.click(first)
    expect(first).toBeDisabled()
    expect(second).toBeDisabled()
    expect(dialog.getByRole('button', { name: 'Schließen' })).toBeDisabled()
    fireEvent.click(second)
    expect(api.undoShiftBatch).toHaveBeenCalledTimes(1)
    await act(async () =>
      finishUndo({
        id: 7,
        deletedCount: 1,
        kept: [{ ...SHIFT, displayName: 'Vera Beispiel' }],
      })
    )
    expect(
      await screen.findByText('Wiederholung rückgängig: 1 Schicht gelöscht.')
    ).toBeVisible()
    expect(screen.getByText(/Vera Beispiel · .*06:00–12:00/)).toBeVisible()
    expect(api.undoShiftBatch).toHaveBeenCalledWith(7)
  })

  it('sperrt Quellfilter und Zeitraum beim Laden und verlangt nach einer Änderung eine neue Vorschau', async () => {
    const result: dienstplanApi.RepeatShiftResult = {
      batchId: null,
      create: [SHIFT],
      skipped: [],
      conflicts: [],
    }
    let finishPreview!: (result: dienstplanApi.RepeatShiftResult) => void
    api.repeatShifts
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishPreview = resolve
        })
      )
      .mockResolvedValueOnce(result)
    renderCalendar()
    await ready()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Mehr' }))
    await user.click(
      screen.getByRole('menuitem', { name: 'Schichten wiederholen' })
    )
    const dialog = within(
      screen.getByRole('dialog', { name: 'Schichten wiederholen' })
    )
    await dialog.findByText(/Quellwoche KW 46/)
    const week = dialog.getByRole('button', { name: 'Woche übernehmen' })
    const pattern = dialog.getByRole('button', {
      name: 'Wochenmuster je Person',
    })
    expect(within(week).getByTestId('CheckIcon')).toBeVisible()
    expect(within(pattern).queryByTestId('CheckIcon')).toBeNull()
    fireEvent.change(dialog.getByLabelText(/Bis einschließlich/), {
      target: { value: '2026-11-22' },
    })
    await user.click(dialog.getByRole('button', { name: 'Vorschau' }))
    expect(week).toBeDisabled()
    expect(pattern).toBeDisabled()
    expect(dialog.getByRole('combobox', { name: 'Bereich' })).toHaveAttribute(
      'aria-disabled',
      'true'
    )
    expect(
      dialog.getByRole('combobox', { name: 'Personen (optional)' })
    ).toHaveAttribute('aria-disabled', 'true')
    expect(dialog.getByLabelText(/^Ab/)).toBeDisabled()
    expect(dialog.getByLabelText(/Bis einschließlich/)).toBeDisabled()
    expect(dialog.getByRole('button', { name: 'Vorschau' })).toBeDisabled()
    fireEvent.click(pattern)
    await act(async () => finishPreview(result))
    expect(dialog.getByRole('button', { name: 'Anlegen' })).toBeEnabled()
    await user.click(dialog.getByRole('button', { name: 'Zurück zur Eingabe' }))
    fireEvent.change(dialog.getByLabelText(/Bis einschließlich/), {
      target: { value: '2026-11-29' },
    })
    expect(dialog.queryByRole('button', { name: 'Anlegen' })).toBeNull()
    expect(
      dialog.queryByText('1 Schicht anlegen, 0 übersprungen, 0 Konflikte')
    ).toBeNull()
    await user.click(dialog.getByRole('button', { name: 'Vorschau' }))
    expect(api.repeatShifts.mock.calls).toEqual([
      [
        { sourceWeek: '2026-11-09', from: '2026-11-16', to: '2026-11-22' },
        true,
      ],
      [
        { sourceWeek: '2026-11-09', from: '2026-11-16', to: '2026-11-29' },
        true,
      ],
    ])
    expect(await dialog.findByRole('button', { name: 'Anlegen' })).toBeEnabled()
  })

  it('füllt ein Personenmuster aus einer Vorlage und zeigt das Ende am Folgetag', async () => {
    api.fetchShiftTemplates.mockResolvedValue([
      {
        id: 8,
        name: 'Nacht',
        startTime: '22:00',
        endTime: '06:00',
        breakMinutes: 30,
      },
    ])
    let finishPreview!: (result: dienstplanApi.RepeatShiftResult) => void
    api.repeatShifts.mockReturnValue(
      new Promise((resolve) => {
        finishPreview = resolve
      })
    )
    renderCalendar()
    await ready()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Mehr' }))
    await user.click(
      screen.getByRole('menuitem', { name: 'Schichten wiederholen' })
    )
    const dialog = within(
      screen.getByRole('dialog', { name: 'Schichten wiederholen' })
    )
    await dialog.findByText(/Quellwoche KW 46/)
    await user.click(
      dialog.getByRole('button', { name: 'Wochenmuster je Person' })
    )
    expect(
      within(
        dialog.getByRole('button', { name: 'Wochenmuster je Person' })
      ).getByTestId('CheckIcon')
    ).toBeVisible()
    const first = within(dialog.getByRole('group', { name: 'Musterzeile 1' }))
    await user.click(first.getByRole('combobox', { name: 'Person' }))
    await user.click(screen.getByRole('option', { name: /Max Muster/ }))
    await user.click(first.getByRole('button', { name: 'Dienstag' }))
    await user.click(first.getByRole('button', { name: 'Donnerstag' }))
    expect(first.getByRole('button', { name: 'Dienstag' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await user.click(
      first.getByRole('combobox', { name: 'Zeiten aus Schichtvorlage' })
    )
    await user.click(screen.getByRole('option', { name: /Nacht.*22:00–06:00/ }))
    expect(first.getByText('Endet am Folgetag.')).toBeVisible()
    await user.click(
      dialog.getByRole('button', { name: 'Musterzeile hinzufügen' })
    )
    const second = within(dialog.getByRole('group', { name: 'Musterzeile 2' }))
    await user.click(second.getByRole('combobox', { name: 'Person' }))
    await user.click(screen.getByRole('option', { name: /Max Muster/ }))
    await user.click(second.getByRole('button', { name: 'Samstag' }))
    fireEvent.change(second.getByLabelText('Beginn'), {
      target: { value: '00:00' },
    })
    fireEvent.change(second.getByLabelText('Ende'), {
      target: { value: '06:00' },
    })
    expect(dialog.getByLabelText(/^Ab/)).toHaveValue('2026-11-10')
    fireEvent.change(dialog.getByLabelText(/Bis einschließlich/), {
      target: { value: '2026-11-22' },
    })
    await user.click(dialog.getByRole('button', { name: 'Vorschau' }))
    expect(api.repeatShifts).toHaveBeenLastCalledWith(
      {
        from: '2026-11-10',
        to: '2026-11-22',
        pattern: [
          {
            employeeId: MAX.id,
            weekdays: [2, 4],
            startTime: '22:00',
            endTime: '06:00',
            breakMinutes: 30,
          },
          {
            employeeId: MAX.id,
            weekdays: [6],
            startTime: '00:00',
            endTime: '06:00',
            breakMinutes: 0,
          },
        ],
      },
      true
    )
    for (const label of ['Beginn', 'Ende', 'Pause (min)']) {
      expect(second.getByLabelText(label, { exact: true })).toBeDisabled()
    }
    expect(first.getByRole('combobox', { name: 'Person' })).toHaveAttribute(
      'aria-disabled',
      'true'
    )
    expect(
      first.getByRole('combobox', { name: 'Zeiten aus Schichtvorlage' })
    ).toHaveAttribute('aria-disabled', 'true')
    expect(first.getByRole('button', { name: 'Dienstag' })).toHaveAttribute(
      'aria-disabled',
      'true'
    )
    expect(
      first.getByRole('button', { name: 'Musterzeile 1 entfernen' })
    ).toBeDisabled()
    expect(
      dialog.getByRole('button', { name: 'Musterzeile hinzufügen' })
    ).toBeDisabled()
    await act(async () =>
      finishPreview({ batchId: null, create: [], skipped: [], conflicts: [] })
    )
    expect(
      await dialog.findByRole('button', { name: 'Anlegen' })
    ).toBeDisabled()
  })

  it('zeigt die Woche: Verkauf zuerst, Schichten, Abwesenheiten, Ruhetag, Besetzung', async () => {
    renderCalendar()
    await ready()
    // ?woche= irgendein Tag → Montag bis Sonntag dieser Woche.
    expect(api.fetchCalendar).toHaveBeenCalledWith({
      from: '2026-11-09',
      to: '2026-11-15',
    })
    expect(screen.getByTestId('week-title')).toHaveTextContent(
      'KW 46 · 09.11. – 15.11.2026'
    )

    const rows = screen.getAllByTestId(/^row-/).map((r) => r.dataset.testid)
    expect(rows).toEqual(['row-3', 'row-5', 'row-4'])
    const grid = within(
      screen.getByRole('table', {
        name: 'Dienstplan KW 46 · 09.11. – 15.11.2026',
      })
    )
    expect(grid.getByText('Verkauf (2)')).toBeInTheDocument()
    expect(grid.getByText('Backstube (1)')).toBeInTheDocument()

    // Geschlossener Tag: nur sein Name, kein zweites „geschlossen“.
    const monday = screen.getByTestId('day-2026-11-09')
    expect(monday).toHaveTextContent('Ruhetag')
    expect(monday).not.toHaveTextContent('geschlossen')
    expect(screen.queryByTestId('staffing-2026-11-09')).not.toBeInTheDocument()
    expect(screen.queryByTestId('opening-2026-11-09')).not.toBeInTheDocument()
    expect(screen.getByTestId('day-2026-11-10')).toHaveTextContent('heute')
    // Öffnungszeit im Kopf jedes offenen Tags, aus der API.
    expect(screen.getByTestId('opening-2026-11-10')).toHaveTextContent(
      '05:30–13:30'
    )
    expect(screen.getByTestId('opening-2026-11-14')).toHaveTextContent(
      '05:30–12:30'
    )
    expect(screen.getByTestId('opening-2026-11-15')).toHaveTextContent(
      '08:00–11:00'
    )

    expect(
      within(screen.getByTestId('cell-3-2026-11-10')).getByTestId('shift-21')
    ).toHaveTextContent('06:00–12:00')

    // Mehrtägige Abwesenheit in jeder ihrer Zellen; geplant gestrichelt.
    for (const date of ['2026-11-11', '2026-11-12', '2026-11-13']) {
      expect(
        within(screen.getByTestId(`cell-4-${date}`)).getByTestId('absence-31')
      ).toHaveTextContent('Urlaub · geplant')
    }
    expect(screen.queryByTestId('cell-4-2026-11-14')).not.toHaveTextContent(
      'Urlaub'
    )
    expect(
      within(screen.getByTestId('cell-4-2026-11-11')).getByTestId('absence-31')
    ).toHaveStyle({ borderStyle: 'dashed' })
    const frei = within(screen.getByTestId('cell-5-2026-11-14')).getByTestId(
      'absence-32'
    )
    expect(frei).toHaveTextContent('Frei')
    expect(frei).not.toHaveTextContent('geplant')
    expect(frei).toHaveStyle({ borderStyle: 'solid' })

    const profileLink = screen.getByRole('link', { name: 'Erika Beispiel' })
    expect(profileLink).toHaveAttribute(
      'href',
      '/admin/dienstplan/mitarbeiter/3'
    )
    expect(profileLink).toHaveStyle({ overflowWrap: 'anywhere' })
    expect(touchStyle(profileLink)).toMatchObject({ 'min-height': '44px' })
    const tabs = within(
      screen.getByRole('navigation', { name: 'Dienstplan-Reiter' })
    )
    expect(
      tabs.getByRole('link', { name: 'Plan', current: 'page' })
    ).toBeVisible()
    expect(tabs.getByRole('link', { name: 'Mitarbeiter' })).toHaveAttribute(
      'href',
      '/admin/dienstplan/mitarbeiter'
    )
  })

  it('Besetzung Verkauf: Lücken bleiben sichtbar, Namen lassen sich per Tastatur einblenden', async () => {
    const user = userEvent.setup()
    renderCalendar()
    await ready()
    const row = screen.getByTestId('besetzung-row')
    expect(row).toHaveTextContent('Besetzung Verkauf')
    // Ruhetag: nichts, nur hinterlegt.
    expect(screen.getByTestId('besetzung-2026-11-09').textContent).toBe('')
    // Erika 06:00-12:00 bei 05:30-13:30: Lücke am Anfang und ab 12:00.
    const tue = screen.getByTestId('besetzung-2026-11-10')
    expect(tue).toHaveAttribute('data-covered', 'false')
    const panel = within(tue).getByTestId('besetzung-details-2026-11-10')
    const details = within(panel).getByText('06:00–12:00 Erika')
    // Der volle Text steht für Screenreader und Druck immer im Tag ...
    const spoken = within(tue).getByRole('button', {
      name: /unbesetzt 05:30–06:00.*ab 12:00 unbesetzt/,
    })
    expect(spoken).toBeInTheDocument()
    const toggle = within(row).getByRole('button', {
      name: 'Besetzung im Detail',
    })
    expect(toggle).toHaveTextContent(/^Details$/)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    // Kurz in der schmalen Spalte, der volle Text für Hinweis und Druck.
    expect(screen.getByTestId('staffing-2026-11-10')).toHaveTextContent(
      /^2 Lücken$/
    )
    // Antippen des Tags klappt die Details aller Tage auf und wieder zu.
    // ... und sichtbar nach dem Antippen, mit den Namen (Tablet: kein Hover).
    expect(spoken).toHaveAttribute('tabindex', '-1')
    expect(panel).not.toBeVisible()
    fireEvent.click(spoken)
    expect(panel).toBeVisible()
    expect(details).toBeVisible()
    for (const gap of ['unbesetzt 05:30–06:00', 'ab 12:00 unbesetzt']) {
      expect(within(panel).getByText(gap)).toBeVisible()
    }
    fireEvent.click(spoken)
    expect(panel).not.toBeVisible()
    act(() => toggle.focus())
    await user.keyboard('{Enter}')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(details).toBeVisible()
    await user.keyboard(' ')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(details).not.toBeVisible()
    // Tag ohne Schicht im Verkauf: von der Öffnung an unbesetzt.
    expect(screen.getByTestId('besetzung-2026-11-15')).toHaveTextContent(
      'ab 08:00 unbesetzt'
    )
  })

  it('ein durchgehend besetzter Tag sagt es auch in Worten', async () => {
    const base = calendar()
    api.fetchCalendar.mockResolvedValue({
      ...base,
      days: base.days.map((d) =>
        d.date === '2026-11-10' && d.besetzung
          ? {
              ...d,
              besetzung: {
                ...d.besetzung,
                segments: [{ from: '05:30', to: '13:30', employeeIds: [3, 5] }],
                gaps: [],
                covered: true,
              },
            }
          : d
      ),
    })
    renderCalendar()
    await ready()
    expect(screen.getByTestId('staffing-2026-11-10')).toHaveTextContent(
      /^besetzt$/
    )
    expect(screen.getByTestId('besetzung-2026-11-10')).toHaveTextContent(
      'durchgehend besetzt'
    )
    expect(screen.getByTestId('besetzung-2026-11-10')).not.toHaveTextContent(
      'unbesetzt'
    )
    expect(
      within(screen.getByTestId('staffing-2026-11-10')).getByTestId('CheckIcon')
    ).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Besetzung im Detail' }))
    expect(screen.getByText('05:30–13:30 Erika, Lena')).toBeVisible()
  })

  it('zeigt Pausenwarnungen, Schließzeiten und mögliche Vertretungen im Detail', async () => {
    const pause = {
      employeeId: ERIKA.id,
      breakMinutes: 30,
      window: { from: '07:00', to: '11:30' },
      covered: false,
      coveredBy: [],
      outsideOpeningHours: false,
    }
    const base = calendar()
    const bernd = {
      id: 8,
      displayName: 'Bernd Beispiel',
      area: 'verkauf',
    } as const
    api.fetchCalendar.mockResolvedValue({
      ...base,
      substitutes: [bernd],
      days: base.days.map((day) => {
        if (!day.besetzung || day.weekday > 5) return day
        const covered = day.weekday === 3 || day.weekday === 4
        return {
          ...day,
          besetzung: {
            ...day.besetzung,
            segments: [{ from: '05:30', to: '13:30', employeeIds: [ERIKA.id] }],
            gaps: [],
            covered,
            breakCover: [
              {
                ...pause,
                window: day.weekday === 5 ? null : pause.window,
                covered,
                coveredBy:
                  day.weekday === 3
                    ? [{ employeeId: bernd.id, from: '10:00', to: '12:00' }]
                    : [],
                outsideOpeningHours: day.weekday === 4,
              },
            ],
          },
        }
      }),
    })
    renderCalendar()
    await ready()

    const tue = within(screen.getByTestId('besetzung-2026-11-10'))
    // Voller Text: gesprochen im Tag, sichtbar im aufgeklappten Detail.
    expect(
      tue.getByRole('button', { name: /Pause von Erika nicht abgedeckt/ })
    ).toBeInTheDocument()
    expect(
      within(tue.getByTestId('besetzung-details-2026-11-10')).getByText(
        'Pause von Erika nicht abgedeckt'
      )
    ).not.toBeVisible()
    expect(tue.getByTestId('staffing-2026-11-10')).toHaveTextContent(
      /^Pause offen$/
    )
    expect(
      within(tue.getByTestId('staffing-2026-11-10')).getByTestId(
        'WarningAmberIcon'
      )
    ).toBeVisible()
    expect(tue.queryByText('durchgehend besetzt')).not.toBeInTheDocument()
    expect(tue.queryByText(/unbesetzt/)).not.toBeInTheDocument()

    const fri = within(screen.getByTestId('besetzung-2026-11-13'))
    expect(
      fri.getByRole('button', {
        name: /Pause von Erika: mehr als 12 h Arbeit, so nicht planbar/,
      })
    ).toBeInTheDocument()
    expect(fri.getByTestId('staffing-2026-11-13')).toHaveTextContent(
      /^Pause offen$/
    )
    expect(fri.queryByText('durchgehend besetzt')).not.toBeInTheDocument()

    expect(screen.queryByTestId(`row-${bernd.id}`)).not.toBeInTheDocument()
    const substitute = screen.getByText('Pause von Erika: Bernd 10:00-12:00')
    // Pause außerhalb der Öffnungszeit ist kein Problem: nur im Detail.
    const closed = screen.getByText(
      'Pause von Erika: Pause außerhalb der Öffnungszeit möglich'
    )
    expect(substitute).not.toBeVisible()
    expect(closed).not.toBeVisible()
    expect(screen.getByTestId('staffing-2026-11-12')).toHaveTextContent(
      /^besetzt$/
    )
    // jsdom wertet Druckregeln nicht aus. Prüfe die Regel für den Detailblock.
    const printRules = Array.from(document.styleSheets)
      .flatMap((sheet) => Array.from(sheet.cssRules))
      .filter(
        (rule): rule is CSSMediaRule =>
          rule instanceof CSSMediaRule && rule.media.mediaText === 'print'
      )
      .flatMap((rule) => Array.from(rule.cssRules))
    expect(
      printRules.some(
        (rule) =>
          rule instanceof CSSStyleRule &&
          rule.style.display === 'block' &&
          substitute.parentElement?.matches(rule.selectorText)
      )
    ).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Besetzung im Detail' }))
    expect(substitute).toBeVisible()
    expect(closed).toBeVisible()
    expect(
      within(tue.getByTestId('besetzung-details-2026-11-10')).getByText(
        'Pause von Erika nicht abgedeckt'
      )
    ).toBeVisible()

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Erklärung: Pausenabdeckung im Verkauf',
      })
    )
    expect(
      screen.getByRole('dialog', { name: 'Pausenabdeckung im Verkauf' })
    ).toHaveTextContent(
      'eine andere Person im Verkauf die ganze Pause am Stück'
    )
  })

  it('gibt allen Ansichts- und Bereichsfiltern eine Touch-Breite von 44 px', async () => {
    renderCalendar()
    await ready()
    for (const label of ['Ansicht', 'Bereich']) {
      const group = within(screen.getByRole('group', { name: label }))
      for (const button of group.getAllByRole('button')) {
        expect(touchStyle(button)).toMatchObject({ 'min-width': '44px' })
      }
    }
  })

  it('die Besetzung zählt nur den Verkauf - bei anderem Bereich fehlt die Zeile', async () => {
    renderCalendar({ week: '2026-11-12', area: 'backstube' })
    await screen.findByTestId('row-4')
    expect(screen.queryByTestId('besetzung-row')).not.toBeInTheDocument()
  })

  it('Stunden je Person: Plan, Soll und Differenz mit Vorzeichen, ohne Wochenstunden „offen“', async () => {
    renderCalendar()
    await ready()
    expect(screen.getByTestId('hours-header')).toHaveTextContent('Stunden')
    const erika = screen.getByTestId('hours-3')
    expect(erika).toHaveTextContent('Plan 6:00 h')
    expect(erika).toHaveTextContent('Soll 30:00 h')
    expect(erika).toHaveTextContent('−24:00 h')
    // ohne Wochenstunden: Soll offen, keine Differenz, nie 0
    const lena = screen.getByTestId('hours-5')
    expect(lena).toHaveTextContent('Plan 0:00 h')
    expect(lena).toHaveTextContent('Soll offen')
    expect(lena).not.toHaveTextContent('Soll 0')
    expect(lena.querySelector('[data-sign]')).toBeNull()
    expect(screen.getByTestId('hours-4')).not.toHaveTextContent(
      'Urlaub/abwesend'
    )
    expect(erika).not.toHaveTextContent('€')
    expect(touchStyle(within(erika).getByRole('button'))).toMatchObject({
      'min-height': '44px',
    })
    expect(screen.queryByTestId('hours-overview')).not.toBeInTheDocument()
    expect(api.fetchHoursOverview).not.toHaveBeenCalled()
    // sichtbar nur knappe Zahlen: Plan / Soll, Differenz farbig, ohne Soll „–“
    const shown = (cell: HTMLElement) =>
      Array.from(cell.querySelectorAll('[aria-hidden="true"]'))
        .map((el) => el.textContent)
        .join('')
    expect(shown(erika)).toBe('6:00 / 30:00−24:00')
    expect(erika.querySelector('[data-sign="minus"]')).toHaveTextContent(
      '−24:00'
    )
    expect(shown(lena)).toBe('0:00 / –')
    // Die Spalte passt: keine Stunden zusätzlich unter dem Namen.
    expect(screen.queryByTestId('phone-hours-3')).not.toBeInTheDocument()
  })

  it('eine Woche ohne Schichten heißt „nichts geplant“, nicht 0', async () => {
    api.fetchCalendar.mockResolvedValue(calendar({ shifts: [] }))
    renderCalendar()
    await ready()
    expect(screen.getByTestId('staffing-2026-11-10')).toHaveTextContent(
      'nichts geplant'
    )
    expect(screen.queryByText(/Verkauf besetzt/)).not.toBeInTheDocument()
    expect(screen.queryByTestId('staffing-2026-11-09')).not.toBeInTheDocument()
  })

  it('Feiertag und halber Tag kommen mit Namen aus der API', async () => {
    const base = calendar()
    api.fetchCalendar.mockResolvedValue({
      ...base,
      days: base.days.map((d) =>
        d.date === '2026-11-11'
          ? { ...d, closed: true, holidayName: 'Testfeiertag', weight: 0 }
          : d.date === '2026-11-12'
          ? { ...d, weight: 0.5, halfDayName: 'Testabend' }
          : d
      ),
    })
    renderCalendar()
    await ready()
    expect(screen.getByTestId('day-2026-11-11')).toHaveTextContent(
      'Testfeiertag'
    )
    expect(screen.queryByTestId('staffing-2026-11-11')).not.toBeInTheDocument()
    expect(screen.getByTestId('day-2026-11-12')).toHaveTextContent(
      'Testabend (halber Tag)'
    )
  })

  it('blättert vor und zurück, „Heute“ springt in die Woche der API, URL folgt', async () => {
    api.fetchCalendar.mockImplementation(async (range) =>
      range.from === WEEK[0] ? calendar() : calendarFor(range)
    )
    renderCalendar({ week: '2026-11-20' })
    await ready()
    expect(api.fetchCalendar).toHaveBeenLastCalledWith({
      from: '2026-11-16',
      to: '2026-11-22',
    })

    fireEvent.click(screen.getByRole('button', { name: 'Nächste Woche' }))
    expect(mockReplace).toHaveBeenLastCalledWith(
      '/admin/dienstplan?woche=2026-11-23',
      { scroll: false }
    )
    await waitFor(() =>
      expect(api.fetchCalendar).toHaveBeenLastCalledWith({
        from: '2026-11-23',
        to: '2026-11-29',
      })
    )

    fireEvent.click(screen.getByRole('button', { name: 'Vorige Woche' }))
    fireEvent.click(screen.getByRole('button', { name: 'Vorige Woche' }))
    expect(mockReplace).toHaveBeenLastCalledWith(
      '/admin/dienstplan?woche=2026-11-09',
      { scroll: false }
    )

    fireEvent.click(screen.getByRole('button', { name: 'Nächste Woche' }))
    fireEvent.click(screen.getByRole('button', { name: 'Heute' }))
    expect(mockReplace).toHaveBeenLastCalledWith(
      '/admin/dienstplan?woche=2026-11-09',
      { scroll: false }
    )
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Heute' })).toBeDisabled()
    )
  })

  it('Seitenkopf aus dem Layout-Kit: eine h1, Datumsfeld springt in die Woche des Tages', async () => {
    api.fetchCalendar.mockImplementation(async (range) =>
      range.from === WEEK[0] ? calendar() : calendarFor(range)
    )
    renderCalendar()
    await ready()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Dienstplan' })
    ).toBeInTheDocument()
    const nav = screen.getByRole('group', { name: 'Woche wechseln' })
    fireEvent.click(within(nav).getByRole('button', { name: 'Woche wählen' }))
    const picker = within(screen.getByRole('dialog', { name: 'Woche wählen' }))
    const field = picker.getByLabelText('Tag in der Woche')
    expect(field).toHaveValue('2026-11-09')
    // Beim Tippen noch kein Sprung (ein halbes Jahr wäre schon ein Datum).
    fireEvent.change(field, { target: { value: '0002-12-03' } })
    fireEvent.change(field, { target: { value: '2026-12-03' } })
    expect(mockReplace).not.toHaveBeenCalled()
    // Ein Donnerstag → Montag seiner Woche.
    fireEvent.click(picker.getByRole('button', { name: 'Anzeigen' }))
    expect(mockReplace).toHaveBeenLastCalledWith(
      '/admin/dienstplan?woche=2026-11-30',
      { scroll: false }
    )
    await waitFor(() =>
      expect(screen.getByTestId('week-title')).toHaveTextContent('30.11.')
    )
  })

  it('beim Blättern nie die alte Woche unter den neuen Tagen; Ladefehler zeigt kein leeres Raster', async () => {
    renderCalendar()
    await ready()
    expect(
      screen.getAllByRole('button', { name: / anlegen$/ }).length
    ).toBeGreaterThan(0)

    let fail: (err: Error) => void = () => undefined
    api.fetchCalendar.mockImplementation(
      () =>
        new Promise((_, reject) => {
          fail = reject
        })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Nächste Woche' }))
    // Während die neue Woche lädt: kein Raster, kein „anlegen“.
    expect(
      screen.getByRole('progressbar', { name: /Dienstplan wird geladen/ })
    ).toBeInTheDocument()
    expect(screen.queryByTestId('row-3')).not.toBeInTheDocument()
    expect(screen.queryAllByRole('button', { name: / anlegen$/ })).toHaveLength(
      0
    )

    fail(new Error('Der Dienstplan konnte nicht geladen werden.'))
    expect(
      await screen.findByText('Der Dienstplan konnte nicht geladen werden.')
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('progressbar', { name: /Dienstplan wird geladen/ })
    ).not.toBeInTheDocument()
    expect(screen.queryByTestId('row-3')).not.toBeInTheDocument()
    expect(screen.queryAllByRole('button', { name: / anlegen$/ })).toHaveLength(
      0
    )

    // Zurück in die geladene Woche: das Raster kommt wieder.
    api.fetchCalendar.mockResolvedValue(calendar())
    fireEvent.click(screen.getByRole('button', { name: 'Vorige Woche' }))
    await ready()
    expect(
      screen.queryByText('Der Dienstplan konnte nicht geladen werden.')
    ).not.toBeInTheDocument()
  })

  it('folgt neuen Query-Props (weiche Navigation, z. B. Seitenleiste)', async () => {
    api.fetchCalendar.mockImplementation(async (range) =>
      range.from === WEEK[0] ? calendar() : calendarFor(range)
    )
    const { rerender } = renderCalendar({
      week: '2026-11-12',
      area: 'backstube',
    })
    await screen.findByTestId('row-4')
    expect(screen.queryByTestId('row-3')).not.toBeInTheDocument()

    rerender(<DienstplanClient week="2026-11-25" />)
    await waitFor(() =>
      expect(api.fetchCalendar).toHaveBeenLastCalledWith({
        from: '2026-11-23',
        to: '2026-11-29',
      })
    )
    await ready()
    // Max (4) hat in dieser Woche nichts: er steht in der Zeile „ohne Eintrag“.
    expect(screen.getByTestId('idle-backstube')).toHaveTextContent('Max Muster')
    expect(screen.getByTestId('week-title')).toHaveTextContent('23.11.')

    // Alter Link mit Woche und Ansicht Monat: der Monat dieser Woche.
    rerender(<DienstplanClient week="2026-11-25" view="monat" />)
    await waitFor(() =>
      expect(api.fetchCalendar).toHaveBeenLastCalledWith({
        from: '2026-11-01',
        to: '2026-11-30',
      })
    )
    expect(await screen.findByTestId('month-title')).toHaveTextContent(
      'November 2026'
    )
  })

  it('filtert nach Bereich (auch aus der URL)', async () => {
    renderCalendar({ week: '2026-11-12', area: 'verkauf' })
    await ready()
    expect(screen.queryByTestId('row-4')).not.toBeInTheDocument()
    expect(screen.getByTestId('row-5')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Backstube' }))
    expect(screen.getByTestId('row-4')).toBeInTheDocument()
    expect(screen.queryByTestId('row-3')).not.toBeInTheDocument()
    expect(mockReplace).toHaveBeenLastCalledWith(
      '/admin/dienstplan?woche=2026-11-09&bereich=backstube',
      { scroll: false }
    )

    fireEvent.click(screen.getByRole('button', { name: 'Büro' }))
    expect(
      screen.getByText('Keine Mitarbeiter in diesem Bereich.')
    ).toBeInTheDocument()
  })

  it('Einträge der Woche sind auf Touch-Geräten 44 px hoch (Layout-Kit)', async () => {
    renderCalendar()
    await ready()
    expect(touchStyle(screen.getByTestId('shift-21'))).toMatchObject({
      'min-height': '44px',
    })
    expect(
      touchStyle(
        within(screen.getByTestId('cell-4-2026-11-11')).getByTestId(
          'absence-31'
        )
      )
    ).toMatchObject({ 'min-height': '44px' })
    // Name als Weg zum Profil (Woche, Monat und Jahr teilen die Zelle).
    expect(
      touchStyle(screen.getByRole('link', { name: 'Erika Beispiel' }))
    ).toMatchObject({ 'min-height': '44px' })

    // Leere Zelle: Touch kennt kein Hover - das Plus steht gedämpft da.
    const empty = within(screen.getByTestId('cell-3-2026-11-11')).getByRole(
      'button',
      { name: /^Eintrag für Erika Beispiel/ }
    )
    expect(touchStyle(empty, ' svg')).toMatchObject({ opacity: '0.5' })

    // Vorlagen-Chips im Schichtdialog: Schnelleingabe am Tablet, 44 px.
    fireEvent.click(empty)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Schicht anlegen' }))
    expect(
      touchStyle(dialog().getByRole('button', { name: 'Früh 06:00–12:00' }))
    ).toMatchObject({ 'min-height': '44px' })
  })

  it('erneuter Versuch nach einem Ladefehler: nur Laden, nicht Fehler und Laden zugleich', async () => {
    api.fetchCalendar.mockRejectedValueOnce(
      new Error('Der Dienstplan konnte nicht geladen werden.')
    )
    renderCalendar()
    expect(
      await screen.findByText('Der Dienstplan konnte nicht geladen werden.')
    ).toBeInTheDocument()

    let finish: (value: dienstplanApi.Calendar) => void = () => undefined
    api.fetchCalendar.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
    expect(
      screen.getByRole('progressbar', { name: /Dienstplan wird geladen/ })
    ).toBeInTheDocument()
    expect(
      screen.queryByText('Der Dienstplan konnte nicht geladen werden.')
    ).not.toBeInTheDocument()

    finish(calendar())
    await ready()
    expect(
      screen.queryByText('Der Dienstplan konnte nicht geladen werden.')
    ).not.toBeInTheDocument()
  })

  it('Schichtvorlagen im Kopf pflegen: eine neue Vorlage steht gleich im Schichtdialog', async () => {
    api.fetchShiftTemplates.mockResolvedValue([])
    api.createShiftTemplate.mockReset().mockResolvedValue({
      id: 9,
      name: 'Mittag',
      startTime: '10:00',
      endTime: '14:00',
      breakMinutes: 0,
    })
    renderCalendar()
    await ready()
    const empty = within(screen.getByTestId('cell-3-2026-11-11')).getByRole(
      'button',
      { name: /^Eintrag für Erika Beispiel/ }
    )
    fireEvent.click(empty)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Schicht anlegen' }))
    expect(
      await dialog().findByText(
        'Keine Schichtvorlagen - Zeiten frei eintragen.'
      )
    ).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )

    fireEvent.click(
      moreMenu().getByRole('menuitem', { name: 'Schichtvorlagen' })
    )
    const d = dialog()
    expect(
      await d.findByText('Noch keine Schichtvorlagen.')
    ).toBeInTheDocument()
    fireEvent.change(d.getByLabelText(/^Name/), { target: { value: 'Mittag' } })
    fireEvent.change(d.getByLabelText(/^Beginn/), {
      target: { value: '10:00' },
    })
    fireEvent.change(d.getByLabelText(/^Ende/), { target: { value: '14:00' } })
    fireEvent.click(d.getByRole('button', { name: 'Vorlage anlegen' }))
    await waitFor(() =>
      expect(api.createShiftTemplate).toHaveBeenCalledWith({
        name: 'Mittag',
        startTime: '10:00',
        endTime: '14:00',
        breakMinutes: 0,
      })
    )
    expect(await d.findByTestId('shift-template-9')).toHaveTextContent('Mittag')
    fireEvent.click(d.getByRole('button', { name: 'Fertig' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )

    fireEvent.click(empty)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Schicht anlegen' }))
    fireEvent.click(
      dialog().getByRole('button', { name: 'Mittag 10:00–14:00' })
    )
    expect(dialog().getByLabelText(/^Beginn/)).toHaveValue('10:00')
  })

  it('legt per Klick auf eine leere Zelle eine Schicht mit Vorlage an und zeigt den Hinweis der API', async () => {
    api.createShift.mockResolvedValue({
      data: { ...SHIFT, id: 22, date: '2026-11-11' },
      warnings: [
        {
          code: 'absence_overlap',
          message: 'Erika Beispiel ist am 11.11.2026 als „Frei“ eingetragen.',
        },
      ],
    })
    renderCalendar()
    await ready()
    fireEvent.click(
      within(screen.getByTestId('cell-3-2026-11-11')).getByRole('button', {
        name: 'Eintrag für Erika Beispiel am Mi, 11.11.2026 anlegen',
      })
    )
    fireEvent.click(screen.getByRole('menuitem', { name: 'Schicht anlegen' }))

    const d = dialog()
    expect(
      d.getByText('Schicht anlegen – Erika Beispiel', { exact: false })
    ).toBeInTheDocument()
    const anlegen = d.getByRole('button', { name: 'Anlegen' })
    expect(anlegen).toBeDisabled()
    fireEvent.click(d.getByRole('button', { name: 'Spät 12:00–18:30' }))
    expect(d.getByLabelText(/^Beginn/)).toHaveValue('12:00')
    expect(d.getByLabelText(/^Pause/)).toHaveValue('30')
    fireEvent.click(d.getByRole('button', { name: 'Früh 06:00–12:00' }))
    expect(anlegen).toBeEnabled()
    fireEvent.click(anlegen)

    await waitFor(() =>
      expect(api.createShift).toHaveBeenCalledWith({
        employeeId: 3,
        date: '2026-11-11',
        startTime: '06:00',
        endTime: '12:00',
        breakMinutes: 0,
        note: null,
      })
    )
    expect(await screen.findByText('Schicht angelegt.')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Hinweis: Erika Beispiel ist am 11.11.2026 als „Frei“ eingetragen.'
      )
    ).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(api.fetchCalendar).toHaveBeenCalledTimes(2)
  })

  it('freie Zeiten: Ende gleich Beginn gesperrt, Fehler der API im Dialog', async () => {
    api.createShift.mockRejectedValue(
      new Error(
        'Erika Beispiel hat am 10.11.2026 schon eine Schicht 06:00-12:00.'
      )
    )
    renderCalendar()
    await ready()
    fireEvent.click(
      within(screen.getByTestId('cell-3-2026-11-10')).getByRole('button', {
        name: /^Eintrag für Erika Beispiel/,
      })
    )
    fireEvent.click(screen.getByRole('menuitem', { name: 'Schicht anlegen' }))
    const d = dialog()
    expect(
      d.getByText('Früher als Beginn = endet am Folgetag.')
    ).toBeInTheDocument()
    fireEvent.change(d.getByLabelText(/^Beginn/), {
      target: { value: '10:00' },
    })
    fireEvent.change(d.getByLabelText(/^Ende/), { target: { value: '10:00' } })
    expect(d.getByText('Ende gleich Beginn.')).toBeInTheDocument()
    expect(d.getByRole('button', { name: 'Anlegen' })).toBeDisabled()

    fireEvent.change(d.getByLabelText(/^Beginn/), {
      target: { value: '08:00' },
    })
    fireEvent.click(d.getByRole('button', { name: 'Anlegen' }))
    expect(
      await d.findByText(
        'Erika Beispiel hat am 10.11.2026 schon eine Schicht 06:00-12:00.'
      )
    ).toBeInTheDocument()
    expect(api.createShift).toHaveBeenCalledWith(
      expect.objectContaining({
        employeeId: 3,
        date: '2026-11-10',
        startTime: '08:00',
        endTime: '10:00',
      })
    )
  })

  it('Nachtschicht 23:00–05:00: Hinweis „endet am Folgetag“, Anzeige mit (+1) (TASK-075)', async () => {
    const night: dienstplanApi.Shift = {
      ...SHIFT,
      id: 24,
      employeeId: 4,
      date: '2026-11-12',
      startTime: '23:00',
      endTime: '05:00',
      minutes: 360,
      endsNextDay: true,
      endDate: '2026-11-13',
    }
    api.createShift.mockResolvedValue({ data: night, warnings: [] })
    renderCalendar()
    await ready()
    fireEvent.click(
      within(screen.getByTestId('cell-4-2026-11-14')).getByRole('button', {
        name: /^Eintrag für Max Muster/,
      })
    )
    fireEvent.click(screen.getByRole('menuitem', { name: 'Schicht anlegen' }))
    const d = dialog()
    fireEvent.change(d.getByLabelText(/^Datum/), {
      target: { value: '2026-11-12' },
    })
    fireEvent.change(d.getByLabelText(/^Beginn/), {
      target: { value: '23:00' },
    })
    fireEvent.change(d.getByLabelText(/^Ende/), { target: { value: '05:00' } })
    expect(
      d.getByText('Endet am Folgetag (Fr, 13.11.2026).')
    ).toBeInTheDocument()
    const anlegen = d.getByRole('button', { name: 'Anlegen' })
    expect(anlegen).toBeEnabled()
    api.fetchCalendar.mockResolvedValue(calendar({ shifts: [SHIFT, night] }))
    fireEvent.click(anlegen)
    await waitFor(() =>
      expect(api.createShift).toHaveBeenCalledWith({
        employeeId: 4,
        date: '2026-11-12',
        startTime: '23:00',
        endTime: '05:00',
        breakMinutes: 0,
        note: null,
      })
    )
    expect(await screen.findByText('Schicht angelegt.')).toBeInTheDocument()
    // shown on its start day, with the next-day mark
    const block = await within(
      screen.getByTestId('cell-4-2026-11-12')
    ).findByTestId('shift-24')
    expect(block).toHaveTextContent('23:00–05:00 (+1)')
    expect(block).toHaveAccessibleName(
      'Schicht 23:00–05:00 (+1) am Do, 12.11.2026 bearbeiten'
    )
    expect(
      within(screen.getByTestId('cell-4-2026-11-13')).queryByTestId('shift-24')
    ).not.toBeInTheDocument()
  })

  it('auch die Backstube bekommt Schichten (seit 2026-11-08)', async () => {
    api.createShift.mockResolvedValue({
      data: { ...SHIFT, id: 23, employeeId: 4, date: '2026-11-14' },
      warnings: [],
    })
    renderCalendar()
    await ready()
    fireEvent.click(
      within(screen.getByTestId('cell-4-2026-11-14')).getByRole('button', {
        name: /^Eintrag für Max Muster/,
      })
    )
    fireEvent.click(screen.getByRole('menuitem', { name: 'Schicht anlegen' }))
    const d = dialog()
    expect(
      d.getByText('Schicht anlegen – Max Muster', { exact: false })
    ).toBeInTheDocument()
    fireEvent.click(d.getByRole('button', { name: 'Früh 06:00–12:00' }))
    fireEvent.click(d.getByRole('button', { name: 'Anlegen' }))
    await waitFor(() =>
      expect(api.createShift).toHaveBeenCalledWith(
        expect.objectContaining({ employeeId: 4, date: '2026-11-14' })
      )
    )
    expect(await screen.findByText('Schicht angelegt.')).toBeInTheDocument()
  })

  it('Backstube: Abwesenheit über das Menü der leeren Zelle', async () => {
    api.createAbsence.mockResolvedValue({
      data: {
        ...URLAUB,
        id: 40,
        startDate: '2026-11-14',
        endDate: '2026-11-14',
      },
      warnings: [],
    })
    renderCalendar()
    await ready()
    fireEvent.click(
      within(screen.getByTestId('cell-4-2026-11-14')).getByRole('button', {
        name: /^Eintrag für Max Muster/,
      })
    )
    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent)
    ).toEqual(['Schicht anlegen', 'Abwesenheit eintragen'])
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Abwesenheit eintragen' })
    )
    const d = dialog()
    expect(
      d.getByText('Abwesenheit eintragen – Max Muster', { exact: false })
    ).toBeInTheDocument()
    expect(d.getByLabelText(/^Von/)).toHaveValue('2026-11-14')
    fireEvent.click(d.getByRole('button', { name: 'Eintragen' }))
    await waitFor(() =>
      expect(api.createAbsence).toHaveBeenCalledWith({
        employeeId: 4,
        type: 'urlaub',
        status: 'geplant',
        startDate: '2026-11-14',
        endDate: '2026-11-14',
        halfDay: false,
        note: null,
      })
    )
    expect(
      await screen.findByText('Abwesenheit eingetragen.')
    ).toBeInTheDocument()
  })

  it('Verkauf: Abwesenheit über das Menü der Zelle', async () => {
    renderCalendar()
    await ready()
    fireEvent.click(
      within(screen.getByTestId('cell-5-2026-11-12')).getByRole('button', {
        name: /^Eintrag für Lena Neu/,
      })
    )
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Abwesenheit eintragen' })
    )
    expect(
      dialog().getByText('Abwesenheit eintragen – Lena Neu', { exact: false })
    ).toBeInTheDocument()
  })

  it('an einem Tag mit Abwesenheit bietet das „+“ keine zweite Abwesenheit an', async () => {
    renderCalendar()
    await ready()
    // Backstube mit Urlaub: nur noch die Schicht - gleich der Dialog.
    fireEvent.click(
      within(screen.getByTestId('cell-4-2026-11-12')).getByRole('button', {
        name: /^Eintrag für Max Muster/,
      })
    )
    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument()
    expect(
      dialog().getByText('Schicht anlegen – Max Muster', { exact: false })
    ).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
    // Verkauf mit „frei“: nur noch die Schicht - gleich der Dialog, wie im Monat.
    fireEvent.click(
      within(screen.getByTestId('cell-5-2026-11-14')).getByRole('button', {
        name: /^Eintrag für Lena Neu/,
      })
    )
    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument()
    expect(
      dialog().getByText('Schicht anlegen – Lena Neu', { exact: false })
    ).toBeInTheDocument()
  })

  it('warnt beim Ändern der Endzeit live und zeigt die gespeicherte Warnung in der Woche', async () => {
    api.updateShift.mockResolvedValue({
      data: SHIFT_WITH_WARNING,
      warnings: [SHORT_BREAK],
    })
    renderCalendar()
    await ready()
    fireEvent.click(screen.getByTestId('shift-21'))
    const d = dialog()
    expect(d.queryByText(SHORT_BREAK.message)).not.toBeInTheDocument()
    fireEvent.change(d.getByLabelText(/^Ende/), { target: { value: '14:00' } })
    expect(d.getByRole('alert')).toHaveTextContent(SHORT_BREAK.message)
    const save = d.getByRole('button', { name: 'Speichern' })
    expect(save).toBeEnabled()
    api.fetchCalendar.mockResolvedValue(
      calendar({ shifts: [SHIFT_WITH_WARNING] })
    )
    fireEvent.click(save)

    expect(await screen.findByText('Schicht gespeichert.')).toBeInTheDocument()
    expect(api.updateShift).toHaveBeenCalledWith(21, { endTime: '14:00' })
    expect(
      await screen.findByText('1 Schicht mit zu kurzer Pause')
    ).toBeVisible()
    const block = screen.getByTestId('shift-21')
    expect(block).toHaveTextContent('Pause zu kurz')
    expect(within(block).getByTestId('WarningAmberIcon')).toBeVisible()
    expect(block).toHaveAccessibleName(
      expect.stringContaining(SHORT_BREAK.message)
    )

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Erklärung: Pausenregel nach § 4 ArbZG',
      })
    )
    const info = await screen.findByRole('dialog', {
      name: 'Pausenregel nach § 4 ArbZG',
    })
    expect(info).toHaveTextContent('45 Minuten')
    expect(info).toHaveTextContent('15 Minuten je Pausenabschnitt')
  })

  it('ändert eine Schicht (nur die Änderung) und löscht sie nach Rückfrage', async () => {
    api.updateShift.mockResolvedValue({
      data: { ...SHIFT, endTime: '13:00' },
      warnings: [],
    })
    renderCalendar()
    await ready()
    fireEvent.click(screen.getByTestId('shift-21'))
    let d = dialog()
    expect(d.getByRole('button', { name: 'Speichern' })).toBeDisabled()
    fireEvent.change(d.getByLabelText(/^Ende/), { target: { value: '13:00' } })
    fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(api.updateShift).toHaveBeenCalledWith(21, { endTime: '13:00' })
    )
    expect(await screen.findByText('Schicht gespeichert.')).toBeInTheDocument()

    jest.spyOn(window, 'confirm').mockReturnValue(true)
    api.deleteShift.mockResolvedValue(undefined)
    fireEvent.click(await screen.findByTestId('shift-21'))
    d = dialog()
    fireEvent.click(d.getByRole('button', { name: 'Löschen' }))
    await waitFor(() => expect(api.deleteShift).toHaveBeenCalledWith(21))
    expect(await screen.findByText('Schicht gelöscht.')).toBeInTheDocument()
  })

  it('ein Fehler ersetzt die alte Erfolgsmeldung - nie drei Hinweise übereinander', async () => {
    jest.spyOn(window, 'confirm').mockReturnValue(true)
    api.deleteShift.mockResolvedValue(undefined)
    renderCalendar()
    await ready()
    fireEvent.click(screen.getByTestId('shift-21'))
    fireEvent.click(dialog().getByRole('button', { name: 'Löschen' }))
    expect(await screen.findByText('Schicht gelöscht.')).toBeInTheDocument()

    api.deleteAbsence.mockRejectedValue(new Error('kaputt'))
    fireEvent.click(
      within(screen.getByTestId('cell-4-2026-11-12')).getByTestId('absence-31')
    )
    fireEvent.click(dialog().getByRole('button', { name: 'Löschen' }))
    await waitFor(() => expect(api.deleteAbsence).toHaveBeenCalledWith(31))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.queryByText('Schicht gelöscht.')).not.toBeInTheDocument()
  })

  it('bearbeitet und löscht eine Abwesenheit aus dem Kalender', async () => {
    renderCalendar()
    await ready()
    fireEvent.click(
      within(screen.getByTestId('cell-4-2026-11-12')).getByTestId('absence-31')
    )
    const d = dialog()
    expect(
      d.getByText('Abwesenheit bearbeiten – Max Muster', { exact: false })
    ).toBeInTheDocument()
    expect(d.getByLabelText(/^Von/)).toHaveValue('2026-11-11')

    // Abbrechen bei der Rückfrage löscht nichts.
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false)
    fireEvent.click(d.getByRole('button', { name: 'Löschen' }))
    expect(api.deleteAbsence).not.toHaveBeenCalled()

    confirm.mockReturnValue(true)
    api.deleteAbsence.mockResolvedValue(undefined)
    fireEvent.click(d.getByRole('button', { name: 'Löschen' }))
    await waitFor(() => expect(api.deleteAbsence).toHaveBeenCalledWith(31))
    expect(await screen.findByText('Abwesenheit gelöscht.')).toBeInTheDocument()
  })

  it('zeigt die deutsche Meldung der API, wenn das Laden scheitert', async () => {
    api.fetchCalendar.mockRejectedValue(
      new Error('Nur mit persönlicher Anmeldung.')
    )
    renderCalendar()
    expect(
      await screen.findByText('Nur mit persönlicher Anmeldung.')
    ).toBeInTheDocument()
  })

  it('Schichtvorlagen nicht geladen: der Dialog sagt das, nicht „keine Vorlagen“', async () => {
    api.fetchShiftTemplates.mockRejectedValue(new Error('Netzwerkfehler'))
    renderCalendar()
    await ready()
    fireEvent.click(
      within(screen.getByTestId('cell-3-2026-11-11')).getByRole('button', {
        name: /^Eintrag für Erika Beispiel/,
      })
    )
    fireEvent.click(screen.getByRole('menuitem', { name: 'Schicht anlegen' }))
    const d = dialog()
    expect(
      await d.findByText(
        'Schichtvorlagen konnten nicht geladen werden - Zeiten frei eintragen.'
      )
    ).toBeInTheDocument()
    expect(
      d.queryByText('Keine Schichtvorlagen - Zeiten frei eintragen.')
    ).not.toBeInTheDocument()
    expect(d.getByLabelText(/^Beginn/)).toBeEnabled()
  })

  it('ohne Mitarbeiter: Hinweis auf die Mitarbeiterliste', async () => {
    api.fetchCalendar.mockResolvedValue(
      calendar({ employees: [], shifts: [], absences: [] })
    )
    renderCalendar()
    expect(
      await screen.findByText(/Noch keine Mitarbeiter/)
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Zur Mitarbeiterliste' })
    ).toHaveAttribute('href', '/admin/dienstplan/mitarbeiter')
  })
})

// ------------------------------------------------------------ Monat / Jahr

const NOVEMBER = Array.from({ length: 30 }, (_, i) =>
  new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10)
)

function monthCalendar(
  overrides: Partial<dienstplanApi.Calendar> = {}
): dienstplanApi.Calendar {
  return {
    ...calendar(),
    from: '2026-11-01',
    to: '2026-11-30',
    days: NOVEMBER.map((date) => {
      const weekday = ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1
      return {
        date,
        weekday,
        holidayName: date === '2026-11-01' ? 'Allerheiligen' : null,
        restDay: weekday === 1,
        closed: weekday === 1 || date === '2026-11-01',
        weight: weekday === 1 || date === '2026-11-01' ? 0 : 1,
        halfDayName: null,
        openingHours:
          weekday === 1 || date === '2026-11-01' ? null : OPENING[weekday],
        verkaufBesetzt: 0,
        besetzung: null,
      }
    }),
    hours: [
      hoursOf(3, {
        from: '2026-11-01',
        to: '2026-11-30',
        weeklyHours: 30,
        plannedMinutes: 360,
        shiftCount: 1,
        targetMinutes: 7200,
        diffMinutes: -6840,
        targetDays: 24,
        status: 'ok',
      }),
      hoursOf(5, { from: '2026-11-01', to: '2026-11-30' }),
      hoursOf(4, {
        from: '2026-11-01',
        to: '2026-11-30',
        weeklyHours: 40,
        plannedMinutes: 9900,
        shiftCount: 22,
        targetMinutes: 9600,
        diffMinutes: 300,
        targetDays: 24,
        status: 'ok',
      }),
    ],
    ...overrides,
  }
}

const YEAR_URLAUB: dienstplanApi.Absence = {
  id: 41,
  employeeId: 3,
  type: 'urlaub',
  status: 'genehmigt',
  startDate: '2026-07-27',
  endDate: '2026-08-08',
  halfDay: false,
  days: 11,
  note: null,
}

function yearCalendar(): dienstplanApi.Calendar {
  return {
    ...calendar(),
    from: '2026-01-01',
    to: '2026-12-31',
    shifts: [],
    absences: [YEAR_URLAUB, URLAUB],
    days: [],
  }
}

function balance(
  employeeId: number,
  overrides: Partial<dienstplanApi.BalanceListEntry> = {}
): dienstplanApi.BalanceListEntry {
  return {
    employeeId,
    displayName: 'x',
    area: 'verkauf',
    active: true,
    status: 'ok',
    year: 2026,
    entitlementDays: 24,
    carryoverDays: null,
    carryoverDeadline: '2026-03-31',
    approvedDays: 11,
    plannedDays: 3,
    entitlement: 24,
    months: 12,
    fullYear: true,
    carryoverUsed: null,
    carryoverExpired: null,
    carryoverOpen: null,
    remainingDays: 13,
    remainingAfterPlannedDays: 10,
    ...overrides,
  }
}

describe('Dienstplan - Übersicht (TASK-092)', () => {
  beforeEach(() => {
    jest.restoreAllMocks()
    mockReplace.mockReset()
    api.fetchCalendar.mockReset().mockResolvedValue(calendar())
    api.fetchHoursOverview
      .mockReset()
      .mockImplementation(async (period) => overview(period))
    api.fetchShiftTemplates.mockReset().mockResolvedValue(TEMPLATES)
    api.fetchEmployees.mockReset().mockResolvedValue([ERIKA, LENA, MAX])
  })

  it('eine Leiste: Titel zwischen den Pfeilen, Seltenes hinter „Mehr“, Hinweis hinter dem Info-Knopf', async () => {
    renderCalendar()
    await ready()
    const nav = screen.getByRole('group', { name: 'Woche wechseln' })
    expect(
      within(nav).getByRole('heading', { level: 2, name: /KW 46/ })
    ).toBeInTheDocument()
    // Kein Dauertext und keine Knöpfe für Seltenes mehr in der Leiste.
    expect(screen.queryByText(/Leere Zelle antippen/)).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Schichtvorlagen' })
    ).not.toBeInTheDocument()
    const menu = moreMenu()
    expect(
      menu.getAllByRole('menuitem').map((item) => item.textContent)
    ).toEqual([
      'Schichtvorlagen',
      'Schichten wiederholen',
      'Letzte Wiederholungen',
    ])
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    fireEvent.click(
      screen.getByRole('button', { name: 'Hinweis zur Bedienung' })
    )
    expect(screen.getByRole('dialog', { name: 'So geht’s' })).toHaveTextContent(
      'Leere Zelle antippen: Schicht oder Abwesenheit anlegen.'
    )
  })

  it('fasst Personen ohne Eintrag in der Woche je Bereich zu einer Zeile zusammen', async () => {
    // Nur Erika hat eine Schicht; Lena und Max haben nichts in der Woche.
    api.fetchCalendar.mockResolvedValue(calendar({ absences: [] }))
    renderCalendar()
    await ready()
    expect(screen.getByTestId('row-3')).toBeInTheDocument()
    expect(screen.queryByTestId('row-5')).not.toBeInTheDocument()
    expect(screen.queryByTestId('row-4')).not.toBeInTheDocument()
    const verkauf = screen.getByTestId('idle-verkauf')
    expect(verkauf).toHaveTextContent(
      `1 Person ohne Eintrag diese Woche: ${LENA.displayName}`
    )
    expect(screen.getByTestId('idle-backstube')).toHaveTextContent(
      MAX.displayName
    )
    // Einblenden: die Zeile steht wieder da, Anlegen wie in jeder Zeile.
    const toggle = within(verkauf).getByRole('button', { name: 'Einblenden' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(screen.getByTestId('row-5')).toBeInTheDocument()
    expect(screen.queryByTestId('row-4')).not.toBeInTheDocument()
    fireEvent.click(
      within(screen.getByTestId('cell-5-2026-11-11')).getByRole('button', {
        name: `Eintrag für ${LENA.displayName} am Mi, 11.11.2026 anlegen`,
      })
    )
    expect(
      screen.getByRole('menuitem', { name: 'Schicht anlegen' })
    ).toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(
      within(verkauf).getByRole('button', { name: 'Ausblenden' })
    ).toHaveAttribute('aria-expanded', 'true')
  })

  it('Ruhetag ohne Einträge bekommt eine schmale Spalte, mit Eintrag eine normale', async () => {
    renderCalendar()
    await ready()
    expect(screen.getByTestId('day-2026-11-09')).toHaveAttribute(
      'data-narrow',
      'true'
    )
    expect(screen.getByTestId('day-2026-11-10')).not.toHaveAttribute(
      'data-narrow'
    )
    expect(screen.getByTestId('day-2026-11-09')).toHaveTextContent('Ruhetag')
    cleanup()
    api.fetchCalendar.mockResolvedValue(
      calendar({ shifts: [SHIFT, { ...SHIFT, id: 22, date: '2026-11-09' }] })
    )
    renderCalendar()
    await ready()
    expect(screen.getByTestId('day-2026-11-09')).not.toHaveAttribute(
      'data-narrow'
    )
  })

  it('am Handy Tag für Tag statt Tabelle; Name antippen legt an', async () => {
    // matchMedia ist in test-setup ein jest.fn - nicht ausspionieren (das
    // änderte dieselbe Funktion für alle folgenden Tests), sondern tauschen.
    const original = window.matchMedia
    window.matchMedia = jest.fn().mockImplementation((query: string) => ({
      matches: query.includes('max-width:599.95px'),
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }))
    try {
      api.fetchCalendar.mockResolvedValue(calendar({ absences: [] }))
      renderCalendar()
      const agenda = await screen.findByTestId('week-agenda')
      expect(
        screen.queryByRole('table', { name: /^Dienstplan KW/ })
      ).not.toBeInTheDocument()
      const days = within(within(agenda).getByRole('group', { name: 'Tag' }))
      // heute (laut API Di 10.11.) ist gewählt; der Tag hat eine Lücke.
      const tue = days.getByRole('button', {
        name: 'Di, 10.11.2026, heute, Besetzung mit Lücke',
      })
      expect(tue).toHaveAttribute('aria-pressed', 'true')
      expect(within(agenda).getByTestId('agenda-besetzung')).toHaveTextContent(
        'ab 12:00 unbesetzt'
      )
      expect(within(agenda).getByTestId('shift-21')).toBeInTheDocument()
      // Lena hat an dem Tag nichts: ihr Name legt an.
      fireEvent.click(
        within(agenda).getByRole('button', {
          name: `Eintrag für ${LENA.displayName} am Di, 10.11.2026 anlegen`,
        })
      )
      expect(
        screen.getByRole('menuitem', { name: 'Schicht anlegen' })
      ).toBeInTheDocument()
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
      // Anderer Tag: Mittwoch ohne Schicht.
      fireEvent.click(days.getByRole('button', { name: /^Mi, 11\.11\.2026/ }))
      expect(within(agenda).queryByTestId('shift-21')).not.toBeInTheDocument()
      expect(
        within(agenda).getByTestId('agenda-free-verkauf')
      ).toHaveTextContent('Niemand eingeteilt')
    } finally {
      window.matchMedia = original
    }
  })
})

describe('Dienstplan - Stundendetails aus dem Plan', () => {
  beforeEach(() => {
    mockReplace.mockReset()
    api.fetchCalendar.mockReset().mockResolvedValue(calendar())
    api.fetchHoursOverview
      .mockReset()
      .mockImplementation(async (period) => overview(period))
    api.fetchShiftTemplates.mockReset().mockResolvedValue(TEMPLATES)
  })

  it('lädt Woche und Monat erst beim Öffnen, Wochenwerte bleiben Richtwerte', async () => {
    renderCalendar({ week: '2026-11-12', area: 'backstube' })
    await screen.findByTestId('row-4')
    expect(api.fetchHoursOverview).not.toHaveBeenCalled()
    fireEvent.click(
      screen.getByRole('button', { name: 'Stunden von Max Muster: Details' })
    )
    expect(api.fetchHoursOverview).toHaveBeenCalledWith(
      { week: '2026-11-09' },
      'backstube'
    )
    const drawer = within(await screen.findByTestId('hours-drawer'))
    const week = within(await drawer.findByTestId('drawer-week'))
    expect(week.getByText(/KW 46 · nur Richtwert/)).toBeInTheDocument()
    expect(week.getByText('20:00 h')).toBeInTheDocument()
    expect(week.getByText('−20:00 h')).toBeInTheDocument()
    expect(week.getByText('ohne 3 Tage Urlaub/abwesend')).toBeInTheDocument()
    expect(week.getByTestId('drawer-pay')).toHaveTextContent(
      'keine Überstunden'
    )
    expect(drawer.getByTestId('total-plan-week')).toHaveTextContent('6:00 h')
    expect(drawer.getByTestId('total-pay-week')).toHaveTextContent('0,00 €')
    expect(drawer.getByTestId('total-pay-week')).toHaveTextContent('Richtwert')
    const month = within(drawer.getByTestId('drawer-month'))
    expect(month.getByTestId('drawer-pay')).toHaveTextContent(
      'Stundenlohn offen'
    )
    expect(drawer.getByTestId('drawer-wage')).toHaveTextContent('offen')
    expect(
      drawer.getByText('5:00 h Überstunden, Stundenlohn fehlt')
    ).toBeInTheDocument()
    expect(
      drawer.getByRole('link', { name: 'Stundenlohn im Profil eintragen' })
    ).toHaveAttribute('href', '/admin/dienstplan/mitarbeiter/4')
  })

  it('zeigt die Mindestlohnwarnung im Wochenabschnitt am Jahreswechsel', async () => {
    const bounds = { week: '2026-12-28' }
    const data = overview(bounds)
    const weekRange = { from: bounds.week, to: '2027-01-03' }
    const monthRange = { from: '2026-12-01', to: '2026-12-31' }
    api.fetchCalendar.mockImplementation(async (range) => calendarFor(range))
    const warning = {
      date: '2027-01-01',
      code: 'below_minimum_wage',
      message: 'unter Mindestlohn 2027: 14,60 € - prüfen',
    }
    api.fetchHoursOverview.mockResolvedValue({
      ...data,
      today: '2026-12-31',
      periods: { week: weekRange, month: monthRange },
      rows: data.rows.map((row) =>
        row.employeeId === 4 && row.week
          ? {
              ...row,
              hourlyWageCents: 1400,
              week: {
                ...row.week,
                ...weekRange,
                minimumWageWarnings: [warning],
              },
            }
          : row
      ),
    })
    renderCalendar({ ...bounds, area: 'backstube' })
    // Max hat in der Woche nichts geplant: erst einblenden (TASK-092).
    fireEvent.click(await screen.findByRole('button', { name: 'Einblenden' }))
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Stunden von Max Muster: Details',
      })
    )
    const drawer = within(await screen.findByTestId('hours-drawer'))
    const week = within(await drawer.findByTestId('drawer-week'))
    expect(week.getByText(`01.01.2027 · ${warning.message}`)).toBeVisible()
    expect(
      within(drawer.getByTestId('drawer-month')).queryByText(
        /unter Mindestlohn/
      )
    ).not.toBeInTheDocument()
  })

  it('lädt den Wochenrichtwert beim Aufklappen mit Summen und Personen außerhalb des Rasters', async () => {
    const user = userEvent.setup()
    const base = overview()
    const formerEmployee = { ...LENA, displayName: 'Nora Probe', active: false }
    api.fetchCalendar.mockResolvedValue(calendar({ employees: [ERIKA] }))
    api.fetchHoursOverview.mockResolvedValue({
      ...base,
      area: 'verkauf',
      employees: [ERIKA, formerEmployee],
      rows: base.rows.filter((row) => row.employeeId !== MAX.id),
    })
    renderCalendar({ week: WEEK[0], area: 'verkauf' })
    await ready()
    const section = within(screen.getByTestId('week-hours'))
    const toggle = section.getByRole('button', {
      name: 'KW 46 in Zahlen (Richtwert)',
    })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(api.fetchHoursOverview).not.toHaveBeenCalled()
    expect(section.queryByTestId('total-plan-week')).not.toBeInTheDocument()

    act(() => toggle.focus())
    await user.keyboard('{Enter}')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(api.fetchHoursOverview).toHaveBeenCalledWith(
      { week: WEEK[0] },
      'verkauf'
    )
    expect(await section.findByTestId('total-plan-week')).toHaveTextContent(
      '6:00 h'
    )
    expect(section.getByTestId('total-pay-week')).toHaveTextContent('Richtwert')
    expect(section.getByTestId('total-pay-week')).toHaveTextContent('0,00 €')
    const rows = section.getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('Differenz −24:00 h')
    expect(rows[1]).toHaveTextContent('Nora Probe · ausgeschieden')
    expect(rows[1]).toHaveTextContent('Plan 0:00 h')
    expect(rows[1]).toHaveTextContent('Soll offen')
    expect(
      screen.queryByTestId(`row-${formerEmployee.id}`)
    ).not.toBeInTheDocument()
  })

  it('verlinkt KW 49/2026 mit dem Monat ihres Donnerstags, auch wenn heute noch November ist', async () => {
    api.fetchCalendar.mockImplementation(async (range) => ({
      ...calendarFor(range),
      today: '2026-11-30',
    }))
    api.fetchHoursOverview.mockResolvedValue({
      ...overview(),
      today: '2026-11-30',
      periods: {
        week: { from: '2026-11-30', to: '2026-12-06' },
        month: { from: '2026-12-01', to: '2026-12-31' },
      },
    })
    renderCalendar({ week: '2026-12-02', area: 'verkauf' })
    await ready()
    // Kein zweiter Link neben dem Reiter mehr (TASK-092) - der Reiter trägt den Monat.
    expect(
      screen.queryByRole('link', { name: /Stunden & Lohn für/ })
    ).not.toBeInTheDocument()
    const tabs = within(
      screen.getByRole('navigation', { name: 'Dienstplan-Reiter' })
    )
    expect(tabs.getByRole('link', { name: 'Stunden & Lohn' })).toHaveAttribute(
      'href',
      '/admin/dienstplan/stunden?monat=2026-12&bereich=verkauf'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Einblenden' }))
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Stunden von Erika Beispiel: Details',
      })
    )
    expect(
      await screen.findByText(/Die KW 49 reicht in zwei Monate.*Dezember 2026/)
    ).toBeInTheDocument()
  })

  it('zeigt einen Stundenfehler in der Schublade und lässt den Kalender stehen', async () => {
    api.fetchHoursOverview.mockRejectedValueOnce(new Error('Stunden kaputt'))
    renderCalendar()
    await ready()
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Stunden von Erika Beispiel: Details',
      })
    )
    const drawer = within(await screen.findByTestId('hours-drawer'))
    expect(await drawer.findByText('Stunden kaputt')).toBeVisible()
    expect(screen.getByTestId('row-3')).toBeInTheDocument()
    expect(screen.getByTestId('hours-3')).toHaveTextContent('Plan 6:00 h')
    fireEvent.click(drawer.getByRole('button', { name: 'Erneut versuchen' }))
    expect(await drawer.findByTestId('drawer-month')).toBeVisible()
  })
})

describe('Dienstplan - Kalender (Monat und Jahr)', () => {
  beforeEach(() => {
    jest.restoreAllMocks()
    mockReplace.mockReset()
    api.fetchShiftTemplates.mockReset().mockResolvedValue(TEMPLATES)
    api.fetchHoursOverview
      .mockReset()
      .mockImplementation(async (period) => overview(period))
    api.fetchCalendar.mockReset().mockImplementation(async (range) => {
      if (range.from === '2026-11-01') return monthCalendar()
      if (range.from === '2026-01-01') return yearCalendar()
      return range.from === WEEK[0] ? calendar() : calendarFor(range)
    })
    api.fetchBalances.mockReset().mockResolvedValue([
      balance(3),
      balance(5, {
        status: 'no-config',
        entitlementDays: null,
        entitlement: null,
        approvedDays: 0,
        plannedDays: 0,
        remainingDays: null,
        remainingAfterPlannedDays: null,
      }),
      balance(4, {
        approvedDays: 0,
        plannedDays: 3,
        carryoverDays: 4,
        carryoverUsed: 1,
        carryoverExpired: 3,
        carryoverOpen: 0,
        remainingDays: 24,
      }),
    ])
  })

  it('Monat: zeigt Warnzeichen und Text und zählt Warnungen im gewählten Bereich', async () => {
    api.fetchCalendar.mockResolvedValue(
      monthCalendar({
        shifts: [
          SHIFT_WITH_WARNING,
          { ...SHIFT_WITH_WARNING, id: 22, employeeId: MAX.id },
        ],
      })
    )
    renderCalendar({ view: 'monat', month: '2026-11' })
    await ready()
    expect(screen.getByText('2 Schichten mit zu kurzer Pause')).toBeVisible()
    const cell = within(screen.getByTestId('cell-3-2026-11-10')).getByRole(
      'button'
    )
    expect(cell).toHaveTextContent('Pause zu kurz')
    expect(within(cell).getByTestId('WarningAmberIcon')).toBeVisible()
    expect(cell).toHaveAccessibleName(
      expect.stringContaining(SHORT_BREAK.message)
    )

    fireEvent.click(screen.getByRole('button', { name: 'Backstube' }))
    expect(screen.getByText('1 Schicht mit zu kurzer Pause')).toBeVisible()
  })

  it('Monat: Tage als Spalten, Abwesenheit mit Kürzel, Schicht als Punkt, Ruhetag hinterlegt', async () => {
    renderCalendar({ view: 'monat', month: '2026-11' })
    await ready()
    expect(api.fetchCalendar).toHaveBeenCalledWith({
      from: '2026-11-01',
      to: '2026-11-30',
    })
    expect(screen.getByTestId('month-title')).toHaveTextContent('November 2026')
    expect(screen.getAllByTestId(/^day-2026-11-/)).toHaveLength(30)
    expect(screen.getByTestId('day-2026-11-09')).toHaveTextContent('Mo')
    expect(screen.getByTestId('day-2026-11-09')).toHaveTextContent('Ruhetag')
    expect(screen.getByTestId('day-2026-11-01')).toHaveTextContent(
      'Allerheiligen'
    )

    const urlaub = within(screen.getByTestId('cell-4-2026-11-12')).getByRole(
      'button'
    )
    expect(urlaub).toHaveTextContent('U')
    expect(urlaub).toHaveAttribute('data-status', 'geplant')
    expect(urlaub).toHaveStyle({ borderStyle: 'dashed' })
    expect(urlaub).toHaveAccessibleName(
      'Max Muster, Do, 12.11.2026: Urlaub (geplant) - bearbeiten'
    )
    // Urlaub 11.-13.11. als ein durchgehender Balken.
    const bar = (date: string) =>
      within(screen.getByTestId(`cell-4-${date}`)).getByRole('button')
    expect(bar('2026-11-11')).toHaveAttribute('data-join', 'right')
    expect(urlaub).toHaveAttribute('data-join', 'both')
    expect(bar('2026-11-13')).toHaveAttribute('data-join', 'left')
    expect(bar('2026-11-14')).not.toHaveAttribute('data-join')
    expect(
      within(screen.getByTestId('cell-5-2026-11-14')).getByRole('button')
    ).toHaveTextContent('F')
    expect(screen.getByTestId('shift-dot-3-2026-11-10')).toBeInTheDocument()
    expect(screen.getByTestId('absence-legend')).toHaveTextContent('U = Urlaub')
    // Tageszellen sind auf Touch-Geräten 44 px groß - auch auf dem Tablet,
    // wo die Namensspalte breiter ist: die Tabelle rechnet mit ihr, und
    // jede Spalte hat 44 px plus Polster und Rand.
    expect(touchStyle(urlaub)).toMatchObject({
      'min-height': '44px',
      'min-width': '44px',
    })
    expect(
      touchStyle(
        screen.getByRole('table', { name: 'Dienstplan November 2026' })
      )
    ).toMatchObject({
      'min-width': `${190 + 30 * (44 + 2 * 2 + 1) + 100}px`,
    })
    // Stunden des Monats ganz rechts, Differenz mit Vorzeichen.
    expect(screen.getByTestId('hours-header')).toHaveTextContent('Monat')
    expect(screen.getByTestId('hours-3')).toHaveTextContent('Soll 120:00 h')
    expect(screen.getByTestId('hours-3')).toHaveTextContent('−114:00 h')
    expect(screen.getByTestId('hours-4')).toHaveTextContent('+5:00 h')
    // Gesprochen „Soll offen“, sichtbar knapp „–“.
    expect(screen.getByTestId('hours-5')).toHaveTextContent('Soll offen')
    expect(screen.getByTestId('hours-5')).toHaveTextContent('/ –')
    expect(screen.queryByTestId('week-hours')).not.toBeInTheDocument()
    expect(
      within(
        screen.getByRole('navigation', { name: 'Dienstplan-Reiter' })
      ).getByRole('link', { name: 'Stunden & Lohn' })
    ).toHaveAttribute('href', '/admin/dienstplan/stunden?monat=2026-11')
    expect(api.fetchHoursOverview).not.toHaveBeenCalled()
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Stunden von Erika Beispiel: Details',
      })
    )
    expect(api.fetchHoursOverview).toHaveBeenCalledWith(
      { month: '2026-11' },
      undefined
    )
    const drawer = within(await screen.findByTestId('hours-drawer'))
    const month = within(await drawer.findByTestId('drawer-month'))
    expect(month.getByTestId('drawer-pay')).toHaveTextContent('≈ 34,75 €')
    expect(drawer.queryByTestId('drawer-week')).not.toBeInTheDocument()
    fireEvent.click(drawer.getByRole('button', { name: 'Schließen' }))
    // Monat ist kein Tag: zwischen den Pfeilen steht der Monat, kein Datum.
    const nav = screen.getByTestId('month-navigator')
    expect(screen.getByTestId('month-navigator-value')).toHaveTextContent(
      'November 2026'
    )
    expect(nav.querySelector('input')).toBeNull()

    // Datum im Kopf antippen → Woche dieses Tages.
    const header = within(screen.getByTestId('day-2026-11-09')).getByRole(
      'button'
    )
    expect(header).toHaveAccessibleName(
      'Mo, 09.11.2026 (Ruhetag): Woche öffnen'
    )
    expect(touchStyle(header)).toMatchObject({ 'min-height': '44px' })
    fireEvent.click(
      screen.getByRole('button', { name: 'Do, 12.11.2026: Woche öffnen' })
    )
    expect(mockReplace).toHaveBeenLastCalledWith(
      '/admin/dienstplan?woche=2026-11-09',
      { scroll: false }
    )
    expect(await screen.findByTestId('week-title')).toHaveTextContent('KW 46')
  })

  it('Monat: Feiertag und halber Tag sind sichtbar markiert und unter der Tabelle benannt', async () => {
    const base = monthCalendar()
    api.fetchCalendar.mockResolvedValue({
      ...base,
      days: base.days.map((d) =>
        d.date === '2026-11-12'
          ? { ...d, weight: 0.5, halfDayName: 'Testabend' }
          : d
      ),
    })
    renderCalendar({ view: 'monat', month: '2026-11' })
    await ready()
    // Touch kennt keinen Tooltip: das Zeichen steht im Kopf, der Name darunter.
    expect(screen.getByTestId('day-2026-11-12')).toHaveTextContent('½')
    expect(screen.getByTestId('day-2026-11-01')).toHaveTextContent('×')
    expect(screen.getByTestId('day-2026-11-13')).not.toHaveTextContent(/[½×]/)
    expect(
      within(screen.getByTestId('day-2026-11-12')).getByRole('button')
    ).toHaveAccessibleName('Do, 12.11.2026 (Testabend): Woche öffnen')
    const notes = screen.getByTestId('month-day-notes')
    expect(notes).toHaveTextContent('½ = zählt als halber Urlaubstag')
    expect(notes).toHaveTextContent('So 01.11. Allerheiligen (×)')
    expect(notes).toHaveTextContent('Do 12.11. Testabend (½, halber Tag)')
    // Der Ruhetag ist jede Woche derselbe - nicht einzeln aufgezählt.
    expect(notes).not.toHaveTextContent('09.11.')
  })

  it('Monat: Zelle öffnet dieselben Dialoge wie die Woche', async () => {
    api.createShift.mockReset().mockResolvedValue({
      data: { ...SHIFT, id: 22, employeeId: 5, date: '2026-11-17' },
      warnings: [],
    })
    renderCalendar({ view: 'monat', month: '2026-11' })
    await ready()
    const cell = (id: number, date: string) =>
      within(screen.getByTestId(`cell-${id}-${date}`)).getByRole('button')

    // Abwesenheit in der Backstube: bearbeiten oder (seit 2026-11-08) Schicht.
    fireEvent.click(cell(4, '2026-11-12'))
    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent)
    ).toEqual([
      'Urlaub (geplant) 11.11.2026 – 13.11.2026 bearbeiten',
      'Schicht anlegen',
    ])
    fireEvent.click(
      screen.getByRole('menuitem', {
        name: 'Urlaub (geplant) 11.11.2026 – 13.11.2026 bearbeiten',
      })
    )
    expect(
      dialog().getByText('Abwesenheit bearbeiten – Max Muster', {
        exact: false,
      })
    ).toBeInTheDocument()
    expect(dialog().getByLabelText(/^Von/)).toHaveValue('2026-11-11')
    fireEvent.click(dialog().getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )

    // Leerer Tag in der Backstube: Schicht oder Abwesenheit.
    fireEvent.click(cell(4, '2026-11-17'))
    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent)
    ).toEqual(['Schicht anlegen', 'Abwesenheit eintragen'])
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Abwesenheit eintragen' })
    )
    expect(
      dialog().getByText('Abwesenheit eintragen – Max Muster', {
        exact: false,
      })
    ).toBeInTheDocument()
    expect(dialog().getByLabelText(/^Von/)).toHaveValue('2026-11-17')
    fireEvent.click(dialog().getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )

    // Tag mit Schicht im Verkauf: Menü mit Bearbeiten und Anlegen.
    fireEvent.click(cell(3, '2026-11-10'))
    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent)
    ).toEqual([
      'Schicht 06:00–12:00 bearbeiten',
      'Schicht anlegen',
      'Abwesenheit eintragen',
    ])
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Schicht 06:00–12:00 bearbeiten' })
    )
    expect(
      dialog().getByText('Schicht bearbeiten – Erika Beispiel', {
        exact: false,
      })
    ).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )

    // An einem Tag mit Abwesenheit keine zweite Abwesenheit anbieten.
    fireEvent.click(cell(5, '2026-11-14'))
    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent)
    ).toEqual(['Frei (genehmigt) 14.11.2026 bearbeiten', 'Schicht anlegen'])
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await waitFor(() =>
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    )

    // Leerer Tag im Verkauf: Schicht anlegen, danach lädt der Monat neu.
    const calls = api.fetchCalendar.mock.calls.length
    fireEvent.click(cell(5, '2026-11-17'))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Schicht anlegen' }))
    const d = dialog()
    expect(
      d.getByText('Schicht anlegen – Lena Neu', { exact: false })
    ).toBeInTheDocument()
    fireEvent.click(d.getByRole('button', { name: 'Früh 06:00–12:00' }))
    fireEvent.click(d.getByRole('button', { name: 'Anlegen' }))
    await waitFor(() =>
      expect(api.createShift).toHaveBeenCalledWith(
        expect.objectContaining({ employeeId: 5, date: '2026-11-17' })
      )
    )
    expect(await screen.findByText('Schicht angelegt.')).toBeInTheDocument()
    expect(api.fetchCalendar).toHaveBeenCalledTimes(calls + 1)
    expect(api.fetchCalendar).toHaveBeenLastCalledWith({
      from: '2026-11-01',
      to: '2026-11-30',
    })
    expect(screen.getByTestId('month-title')).toHaveTextContent('November 2026')
  })

  it('Monat blättert monatsweise; Ansichtswechsel nimmt den Zeitraum mit', async () => {
    renderCalendar({ week: '2026-11-12' })
    await ready()
    fireEvent.click(screen.getByRole('button', { name: 'Monat' }))
    expect(mockReplace).toHaveBeenLastCalledWith(
      '/admin/dienstplan?ansicht=monat&monat=2026-11',
      { scroll: false }
    )
    expect(await screen.findByTestId('month-title')).toHaveTextContent(
      'November 2026'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Nächster Monat' }))
    expect(mockReplace).toHaveBeenLastCalledWith(
      '/admin/dienstplan?ansicht=monat&monat=2026-12',
      { scroll: false }
    )
    await waitFor(() =>
      expect(api.fetchCalendar).toHaveBeenLastCalledWith({
        from: '2026-12-01',
        to: '2026-12-31',
      })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Jahr' }))
    expect(mockReplace).toHaveBeenLastCalledWith(
      '/admin/dienstplan?ansicht=jahr&jahr=2026',
      { scroll: false }
    )
    expect(await screen.findByTestId('year-title')).toHaveTextContent(
      'Jahr 2026'
    )
    expect(screen.getByTestId('year-navigator-value')).toHaveTextContent('2026')
    expect(
      screen.getByTestId('year-navigator').querySelector('input')
    ).toBeNull()
    // Zurück zur Woche: heute (laut API 10.11.) liegt im Jahr → diese Woche.
    await screen.findByTestId('phone-balance-3')
    await waitFor(() =>
      expect(screen.getByTestId('balance-3')).toHaveTextContent('Rest 13')
    )
    fireEvent.click(screen.getByRole('button', { name: 'Woche' }))
    expect(mockReplace).toHaveBeenLastCalledWith(
      '/admin/dienstplan?woche=2026-11-09',
      { scroll: false }
    )
    expect(await screen.findByTestId('shift-21')).toBeInTheDocument()
    // Rendert Woche, Monat und Jahr nacheinander: lokal ~9 s, auf dem
    // CI-Runner über dem Standard von 15 s.
  }, 60_000)

  it('Jahr: zwölf Monate je Person mit Urlaubsbalken, daneben das Konto (offen statt 0)', async () => {
    renderCalendar({ view: 'jahr', year: '2026' })
    await ready()
    expect(api.fetchCalendar).toHaveBeenCalledWith({
      from: '2026-01-01',
      to: '2026-12-31',
    })
    expect(api.fetchBalances).toHaveBeenCalledWith(2026)
    expect(screen.getByTestId('year-title')).toHaveTextContent('Jahr 2026')

    // Urlaub 27.07.-08.08.: ein Balken im Juli (ab Tag 27), einer im August.
    const july = screen.getByTestId('bar-41-2026-07')
    expect(july).toHaveStyle({ left: `${(26 / 31) * 100}%` })
    const julyCell = within(screen.getByTestId('month-3-2026-07')).getByRole(
      'button'
    )
    expect(julyCell).toHaveAccessibleName(
      'Erika Beispiel, Urlaub (genehmigt) 27.07.2026 – 08.08.2026 - bearbeiten'
    )
    // Der ganze Monat ist die Fläche, nicht der schmale Balken.
    expect(touchStyle(julyCell)).toMatchObject({ 'min-height': '44px' })
    expect(screen.getByTestId('bar-41-2026-08')).toHaveStyle({
      left: '0%',
      width: `${(8 / 31) * 100}%`,
    })
    // Leerer Monat: Abwesenheit eintragen, ebenfalls 44 px auf Touch.
    const september = within(screen.getByTestId('month-3-2026-09')).getByRole(
      'button'
    )
    expect(september).toHaveAccessibleName(
      'Erika Beispiel, September 2026: Abwesenheit eintragen'
    )
    expect(touchStyle(september)).toMatchObject({ 'min-height': '44px' })
    expect(screen.getByTestId('bar-31-2026-11')).toHaveAttribute(
      'data-status',
      'geplant'
    )
    // Geplanter einzelner Tag bleibt sichtbar: breiter und kräftiger Rand.
    expect(screen.getByTestId('bar-31-2026-11')).toHaveStyle({
      minWidth: '6px',
      borderStyle: 'dashed',
      borderWidth: '2px',
    })

    await waitFor(() =>
      expect(screen.getByTestId('balance-3')).toHaveTextContent('Rest 13')
    )
    // Am Handy liegt die Kontospalte weit rechts: der Rest steht auch unter
    // dem Namen (nur unter `sm` sichtbar).
    expect(screen.getByTestId('phone-balance-3')).toHaveTextContent('Rest 13')
    expect(screen.getByTestId('phone-balance-5')).toHaveTextContent(
      'Rest offen'
    )
    expect(screen.getByTestId('balance-3')).toHaveTextContent(
      'genehmigt 11 · geplant 3'
    )
    expect(screen.getByTestId('balance-3')).not.toHaveTextContent('verfallen')
    // Übertrag am 31.03. nicht verbraucht: steht als verfallen da.
    expect(screen.getByTestId('balance-4')).toHaveTextContent(
      'Rest 24genehmigt 0 · geplant 3 · verfallen 3'
    )
    // Ohne Anspruch: offen, nie 0.
    expect(screen.getByTestId('balance-5')).toHaveTextContent('Rest offen')
    expect(screen.getByTestId('balance-5')).toHaveTextContent('Anspruch offen')

    // Abwesenheit im Jahr antippen → bearbeiten wie in Woche und Monat.
    fireEvent.click(julyCell)
    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument()
    expect(
      dialog().getByText('Abwesenheit bearbeiten – Erika Beispiel', {
        exact: false,
      })
    ).toBeInTheDocument()
    expect(dialog().getByLabelText(/^Von/)).toHaveValue('2026-07-27')
    fireEvent.click(dialog().getByRole('button', { name: 'Abbrechen' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )

    // Monat im Kopf antippen → Monatsansicht.
    fireEvent.click(
      screen.getByRole('button', { name: 'November 2026 als Monat öffnen' })
    )
    expect(mockReplace).toHaveBeenLastCalledWith(
      '/admin/dienstplan?ansicht=monat&monat=2026-11',
      { scroll: false }
    )
    expect(await screen.findByTestId('month-title')).toHaveTextContent(
      'November 2026'
    )
  })

  it('Jahr: leerer Monat legt eine Abwesenheit ab dem Ersten an', async () => {
    renderCalendar({ view: 'jahr', year: '2026' })
    await ready()
    fireEvent.click(
      within(screen.getByTestId('month-5-2026-09')).getByRole('button')
    )
    expect(screen.queryByRole('menuitem')).not.toBeInTheDocument()
    expect(
      dialog().getByText('Abwesenheit eintragen – Lena Neu', { exact: false })
    ).toBeInTheDocument()
    expect(dialog().getByLabelText(/^Von/)).toHaveValue('2026-09-01')
  })

  it('Jahr: nach dem Speichern einer Abwesenheit lädt das Konto neu', async () => {
    api.updateAbsence.mockReset().mockResolvedValue({
      data: { ...YEAR_URLAUB, note: 'Sommer' },
      warnings: [],
    })
    renderCalendar({ view: 'jahr', year: '2026' })
    await ready()
    await waitFor(() =>
      expect(screen.getByTestId('balance-3')).toHaveTextContent('Rest 13')
    )
    expect(api.fetchBalances).toHaveBeenCalledTimes(1)

    api.fetchBalances.mockResolvedValue([
      balance(3, { approvedDays: 12, remainingDays: 12 }),
    ])
    fireEvent.click(
      within(screen.getByTestId('month-3-2026-07')).getByRole('button')
    )
    fireEvent.change(dialog().getByLabelText('Notiz (optional)'), {
      target: { value: 'Sommer' },
    })
    fireEvent.click(dialog().getByRole('button', { name: 'Speichern' }))
    await waitFor(() =>
      expect(api.updateAbsence).toHaveBeenCalledWith(41, { note: 'Sommer' })
    )
    expect(
      await screen.findByText('Abwesenheit gespeichert.')
    ).toBeInTheDocument()
    expect(api.fetchBalances).toHaveBeenCalledTimes(2)
    expect(api.fetchBalances).toHaveBeenLastCalledWith(2026)
    await waitFor(() =>
      expect(screen.getByTestId('balance-3')).toHaveTextContent('Rest 12')
    )
    expect(screen.getByTestId('balance-3')).toHaveTextContent('genehmigt 12')
  })

  it('Jahr: Konto nicht geladen heißt „nicht geladen“, nicht 0', async () => {
    api.fetchBalances.mockRejectedValue(new Error('kaputt'))
    renderCalendar({ view: 'jahr', year: '2026' })
    await ready()
    await waitFor(() =>
      expect(screen.getByTestId('balance-3')).toHaveTextContent('nicht geladen')
    )
    // Kein eigener Hinweis über der Seite - es steht an der Spalte.
    expect(screen.getByTestId('balance-error')).toHaveTextContent(
      'Konto konnte nicht geladen werden'
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('eine Meldung gehört zum Zeitraum: beim Wechsel der Ansicht verschwindet sie', async () => {
    api.createShift.mockReset().mockResolvedValue({
      data: { ...SHIFT, id: 22, employeeId: 5, date: '2026-11-17' },
      warnings: [],
    })
    renderCalendar({ view: 'monat', month: '2026-11' })
    await ready()
    fireEvent.click(
      within(screen.getByTestId('cell-5-2026-11-17')).getByRole('button')
    )
    fireEvent.click(screen.getByRole('menuitem', { name: 'Schicht anlegen' }))
    fireEvent.click(dialog().getByRole('button', { name: 'Früh 06:00–12:00' }))
    fireEvent.click(dialog().getByRole('button', { name: 'Anlegen' }))
    expect(await screen.findByText('Schicht angelegt.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Jahr' }))
    expect(await screen.findByTestId('year-title')).toHaveTextContent(
      'Jahr 2026'
    )
    expect(screen.queryByText('Schicht angelegt.')).not.toBeInTheDocument()
  })
})

describe('Dienstplan - Tagestyp aus dem Kalender (Z14)', () => {
  beforeEach(() => {
    api.fetchHoursOverview
      .mockReset()
      .mockImplementation(async (period) => overview(period))
  })

  it('Woche: Schließtag mit Notiz, Sonderöffnung mit Öffnungszeit', async () => {
    const base = calendar()
    api.fetchCalendar.mockResolvedValue({
      ...base,
      days: base.days.map((d) =>
        d.date === '2026-11-11'
          ? {
              ...d,
              closed: true,
              openingHours: null,
              besetzung: null,
              kind: 'geschlossen' as const,
              kindLabel: 'Geschlossen',
              kindDetail: 'Inventur',
              calendar: 'ok' as const,
            }
          : d.date === '2026-11-12'
          ? {
              ...d,
              openingHours: { opens: '05:30', closes: '11:00' },
              kind: 'sonderoeffnung' as const,
              kindLabel: 'Sonderöffnung (wie Samstag)',
              kindDetail: 'Testmarkt · offen bis 11:00 Uhr',
              calendar: 'ok' as const,
            }
          : d
      ),
    })
    renderCalendar()
    await ready()
    expect(screen.getByTestId('day-2026-11-11')).toHaveTextContent(
      'Geschlossen · Inventur'
    )
    expect(screen.queryByTestId('opening-2026-11-11')).not.toBeInTheDocument()
    expect(screen.queryByTestId('staffing-2026-11-11')).not.toBeInTheDocument()
    expect(screen.getByTestId('special-2026-11-12')).toHaveTextContent(
      'Sonderöffnung (wie Samstag) · Testmarkt · offen bis 11:00 Uhr'
    )
    expect(screen.getByTestId('opening-2026-11-12')).toHaveTextContent(
      '05:30–11:00'
    )
    expect(screen.queryByTestId('special-2026-11-13')).not.toBeInTheDocument()
  })

  it('Monat: Schließtag und Sonderöffnung stehen mit Namen unter der Tabelle', async () => {
    const base = monthCalendar()
    api.fetchCalendar.mockResolvedValue({
      ...base,
      days: base.days.map((d) =>
        d.date === '2026-11-18'
          ? {
              ...d,
              closed: true,
              openingHours: null,
              kind: 'geschlossen' as const,
              kindLabel: 'Geschlossen',
              kindDetail: 'Inventur',
            }
          : d.date === '2026-11-23'
          ? {
              ...d,
              closed: false,
              kind: 'sonderoeffnung' as const,
              kindLabel: 'Sonderöffnung (wie Samstag)',
              kindDetail: 'Testmarkt',
            }
          : d
      ),
    })
    renderCalendar({ view: 'monat', month: '2026-11' })
    await ready()
    expect(screen.getByTestId('day-2026-11-18')).toHaveTextContent('×')
    // Sonderöffnung: offen, kein × und kein ½ (kein halber Urlaubstag)
    const special = screen.getByTestId('day-2026-11-23')
    expect(special).not.toHaveTextContent(/[½×]/)
    expect(special).not.toHaveTextContent('halber Tag')
    expect(special).toHaveAttribute(
      'title',
      'Sonderöffnung (wie Samstag) · Testmarkt'
    )
    expect(within(special).getByRole('button')).toHaveAccessibleName(
      'Mo, 23.11.2026 (Sonderöffnung (wie Samstag) · Testmarkt): Woche öffnen'
    )
    const notes = screen.getByTestId('month-day-notes')
    expect(notes).toHaveTextContent('Mi 18.11. Geschlossen · Inventur (×)')
    expect(notes).toHaveTextContent(
      'Mo 23.11. Sonderöffnung (wie Samstag) · Testmarkt (offen)'
    )
    expect(notes).toHaveTextContent('So 01.11. Allerheiligen (×)')
    expect(notes).not.toHaveTextContent('09.11.')
  })
})
