'use client'
import React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  IconButton,
  LinearProgress,
  Menu,
  MenuItem,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material'
import {
  Add as AddIcon,
  Check as CoveredIcon,
  ExpandMore as ExpandMoreIcon,
  Schedule as TemplatesIcon,
  WarningAmber as GapIcon,
} from '@mui/icons-material'
import {
  ABSENCE_STATUS_LABELS,
  ABSENCE_TYPE_LABELS,
  deleteAbsence,
  deleteShift,
  fetchBalances,
  fetchCalendar,
  fetchShiftTemplates,
  formatAbsenceRange,
  formatDateWithWeekday,
  formatShiftTimes,
  formatMinutes,
  groupByArea,
  undoShiftBatch,
  type Absence,
  type Besetzung,
  type Calendar,
  type CalendarDay,
  type DienstplanWarning,
  type Employee,
  type RepeatShiftResult,
  type Shift,
  type ShiftBatchUndo,
  type ShiftTemplate,
} from '../../../lib/dienstplanApi'
import { formatDateShort, todayIso } from '../../../lib/backzettelFormat'
import {
  CALENDAR_VIEWS,
  CALENDAR_VIEW_LABELS,
  cellKey,
  closedDayLabel,
  dienstplanHref,
  entriesByCell,
  besetzungLines,
  formatMonthTitle,
  formatPeriodTitle,
  formatWeekTitle,
  hasVerkaufShifts,
  mondayOf,
  openingHoursText,
  specialDayLabel,
  parseAreaFilter,
  parsePeriod,
  parseView,
  periodEnd,
  periodStart,
  shortNames,
  staffingText,
  stundenHref,
  stepPeriod,
  switchPeriod,
  weekDates,
  YEAR_MAX,
  YEAR_MIN,
  type AreaFilter,
  type CalendarView,
  type CellEntries,
} from '../../../lib/dienstplanCalendar'
import { TOUCH_MEDIA } from '../../../lib/muiTheme'
import {
  DayNavigator,
  EmptyState,
  ErrorState,
  LoadingState,
  PageSection,
} from '../../../components/layout'
import { messageOf } from './mitarbeiter/EmployeeDialog'
import AbsenceDialog from './AbsenceDialog'
import ShiftDialog from './ShiftDialog'
import ShiftTemplatesDialog from './ShiftTemplatesDialog'
import RepeatShiftsDialog, {
  RepeatResults,
  shiftCountText,
} from './RepeatShiftsDialog'
import ShiftBatchesDialog from './ShiftBatchesDialog'
import MonthView from './MonthView'
import YearView, { type YearBalances } from './YearView'
import { HoursDrawer, WeekHoursSection } from './HoursOverview'
import { InfoButton } from './HoursInfo'
import { useHoursOverview } from './useHoursOverview'
import { AreaFilterButtons } from './AreaFilterButtons'
import { DienstplanPageLayout } from './DienstplanPageLayout'
import { WerIstDaCard } from './WerIstDaCard'
import {
  ABSENCE_COLORS,
  AreaGroupRow,
  BreakWarningLabel,
  EmployeeNameCell,
  HOURS_COLUMN_WIDTH,
  HoursCell,
  HoursHeaderCell,
  PLAN_NAME_COLUMN_WIDTH,
  PhoneHours,
  stickyName,
} from './calendarParts'

type DialogState =
  | { kind: 'shift'; employee: Employee; date: string; shift: Shift | null }
  | {
      kind: 'absence'
      employee: Employee
      date: string
      absence: Absence | null
    }
  | null

/** Ein Punkt im Menü einer Zelle: öffnet einen Dialog. */
interface CellAction {
  label: string
  dialog: NonNullable<DialogState>
}

interface CellMenu {
  anchor: HTMLElement
  actions: CellAction[]
}

interface Notice {
  message: string
  warnings: DienstplanWarning[]
  batchId?: number
  details?: React.ReactNode
}

/**
 * Schichten in allen Bereichen (Entscheidung des Inhabers 2026-11-08), nur
 * für aktive Mitarbeiter (die API prüft).
 */
function canHaveShifts(employee: Employee): boolean {
  return employee.active
}

/**
 * Neu anlegen in einer Zelle (Woche und Monat): Schicht (aktive Personen) und,
 * solange an dem Tag keine Abwesenheit steht, Abwesenheit - eine zweite
 * würde die API ohnehin als Überschneidung ablehnen.
 */
function addActions(
  employee: Employee,
  date: string,
  entries: CellEntries | undefined
): CellAction[] {
  const actions: CellAction[] = []
  if (canHaveShifts(employee)) {
    actions.push({
      label: 'Schicht anlegen',
      dialog: { kind: 'shift', employee, date, shift: null },
    })
  }
  if ((entries?.absences ?? []).length === 0) {
    actions.push({
      label: 'Abwesenheit eintragen',
      dialog: { kind: 'absence', employee, date, absence: null },
    })
  }
  return actions
}

/** Eine Abwesenheit bearbeiten (Menüpunkt in Monat und Jahr). */
function editAbsence(
  employee: Employee,
  date: string,
  absence: Absence
): CellAction {
  return {
    label: `${ABSENCE_TYPE_LABELS[absence.type]} (${
      ABSENCE_STATUS_LABELS[absence.status]
    }) ${formatAbsenceRange(absence)} bearbeiten`,
    dialog: { kind: 'absence', employee, date, absence },
  }
}

/**
 * Was eine Tageszelle des Monats anbietet - dieselben Dialoge wie die Woche:
 * jeden Eintrag bearbeiten, dazu, was sich anlegen lässt (`addActions`).
 */
function cellActions(
  employee: Employee,
  date: string,
  entries: CellEntries | undefined
): CellAction[] {
  const absences = entries?.absences ?? []
  const shifts = entries?.shifts ?? []
  return [
    ...absences.map((absence) => editAbsence(employee, date, absence)),
    ...shifts.map(
      (shift): CellAction => ({
        label: `Schicht ${formatShiftTimes(shift)} bearbeiten${
          shift.breakWarning ? ' · ⚠ Pause zu kurz' : ''
        }`,
        dialog: { kind: 'shift', employee, date, shift },
      })
    ),
    ...addActions(employee, date, entries),
  ]
}

/**
 * Mindestbreiten für die Wochentabelle. Die Tageszellen bleiben auch
 * neben der Seitenleiste breit genug für die Uhrzeiten.
 */
const DAY_COLUMN_MIN_WIDTH = 96
const WEEK_NAME_WIDTH = { ...PLAN_NAME_COLUMN_WIDTH, sm: 148 } as const
const WEEK_DAY_HOURS_WIDTH = 7 * DAY_COLUMN_MIN_WIDTH + HOURS_COLUMN_WIDTH

/** Beschriftung der Navigation je Ansicht. */
const PERIOD_NAV: Record<
  CalendarView,
  { label: string; prev: string; next: string; testId: string }
> = {
  woche: {
    label: 'Woche',
    prev: 'Vorige Woche',
    next: 'Nächste Woche',
    testId: 'week-navigator',
  },
  monat: {
    label: 'Monat',
    prev: 'Voriger Monat',
    next: 'Nächster Monat',
    testId: 'month-navigator',
  },
  jahr: {
    label: 'Jahr',
    prev: 'Voriges Jahr',
    next: 'Nächstes Jahr',
    testId: 'year-navigator',
  },
}

/** Testkennung des Abschnittstitels je Ansicht. */
const TITLE_TEST_ID: Record<CalendarView, string> = {
  woche: 'week-title',
  monat: 'month-title',
  jahr: 'year-title',
}

const SECTION_HINT: Record<CalendarView, string> = {
  woche:
    'Leere Zelle antippen: Schicht oder Abwesenheit anlegen. Eintrag antippen: bearbeiten.',
  monat:
    'Tag einer Person antippen: Schicht oder Abwesenheit anlegen oder bearbeiten. Datum im Kopf antippen: Woche. Punkt = Schicht.',
  jahr: 'Monat im Kopf antippen: Monatsansicht. Abwesenheit antippen: bearbeiten, leeren Monat: Abwesenheit eintragen. Rechts das Urlaubskonto des Jahres.',
}

/**
 * Kalender des Dienstplans (TASK-042, nur Inhaber mit persönlicher
 * Sitzung). Woche (Standard): Zeilen = Mitarbeitende nach Bereich (Verkauf
 * zuerst), Spalten Mo-So und die Stunden; Zellen zeigen Schichten mit
 * Uhrzeit und Abwesenheitsbalken (geplant gestrichelt). Ruhetag und
 * Feiertage sind hinterlegt und benannt, der Kopf je Tag zeigt die
 * Öffnungszeit, die Zeile „Besetzung Verkauf“ wer wann im Laden steht und
 * wo niemand da ist.
 * Monat: Tage als schmale Spalten mit Abwesenheiten und Schicht-Punkten
 * (`MonthView`). Jahr: zwölf Monate je Person mit Urlaubsbalken und dem
 * Konto daneben (`YearView`).
 *
 * Alle Daten kommen aus `GET /api/dienstplan?from&to` (und für das Jahr
 * `GET /api/dienstplan/balance?year`); Feiertage, Ruhetag, Besetzung und
 * Salden rechnet der Browser nicht selbst. Zeitraum, Ansicht und Bereich
 * stehen in der URL.
 *
 * Layout-Kit: Wechsel des Zeitraums als `DayNavigator` (Woche, Monat oder
 * Jahr) nach den Reitern, Ansicht und Bereich als Aktionen des
 * Kalender-Abschnitts; das Raster selbst ist eine eigene Tabelle, die am
 * Handy waagrecht scrollt (die Namensspalte bleibt stehen).
 */
export default function DienstplanClient({
  week: weekParam,
  month: monthParam,
  year: yearParam,
  view: viewParam,
  area: areaParam,
}: {
  week?: string
  month?: string
  year?: string
  view?: string
  area?: string
}) {
  const router = useRouter()
  const [view, setView] = React.useState<CalendarView>(() =>
    parseView(viewParam)
  )
  // Erster Tag des gezeigten Zeitraums: Montag, Monatserster oder 1.1.
  const [start, setStart] = React.useState<string>(() =>
    parsePeriod(
      parseView(viewParam),
      { week: weekParam, month: monthParam, year: yearParam },
      todayIso()
    )
  )
  const [area, setArea] = React.useState<AreaFilter>(() =>
    parseAreaFilter(areaParam)
  )
  const [calendar, setCalendar] = React.useState<Calendar | null>(null)
  const [balances, setBalances] = React.useState<{
    year: number
    value: YearBalances
  } | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<Notice | null>(null)
  const [templates, setTemplates] = React.useState<ShiftTemplate[]>([])
  const [templatesError, setTemplatesError] = React.useState<string | null>(
    null
  )
  const [templatesOpen, setTemplatesOpen] = React.useState(false)
  const [repeatOpen, setRepeatOpen] = React.useState(false)
  const [batchesOpen, setBatchesOpen] = React.useState(false)
  const [undoing, setUndoing] = React.useState(false)
  const [batchUndoError, setBatchUndoError] = React.useState<string | null>(
    null
  )
  const undoInFlight = React.useRef(false)
  const [cellMenu, setCellMenu] = React.useState<CellMenu | null>(null)
  const [hoursFor, setHoursFor] = React.useState<number | null>(null)
  const [openHoursWeek, setOpenHoursWeek] = React.useState<string | null>(null)
  const [hoursRevision, setHoursRevision] = React.useState(0)
  const [dialog, setDialog] = React.useState<DialogState>(null)
  const requestRef = React.useRef(0)

  // Weiche Navigation auf dieselbe Seite (Seitenleiste, Links mit anderer
  // Query) ändert nur die Props - der Zustand folgt der URL.
  React.useEffect(() => {
    const nextView = parseView(viewParam)
    setView(nextView)
    setStart(
      parsePeriod(
        nextView,
        { week: weekParam, month: monthParam, year: yearParam },
        todayIso()
      )
    )
    setArea(parseAreaFilter(areaParam))
    setHoursFor(null)
  }, [weekParam, monthParam, yearParam, viewParam, areaParam])

  const end = periodEnd(view, start)
  const year = Number(start.slice(0, 4))
  const dates = React.useMemo(
    () => (view === 'woche' ? weekDates(start) : []),
    [view, start]
  )
  // Nur den Zeitraum zeigen, für den der Kalender geladen ist: beim
  // Blättern (oder wenn das Laden scheitert) nie die Zellen des alten
  // Zeitraums mit den Tagen des neuen - nicht geladen ist nicht leer.
  const shownCalendar =
    calendar !== null && calendar.from === start && calendar.to === end
      ? calendar
      : null

  const reload = React.useCallback(async () => {
    const request = ++requestRef.current
    setLoading(true)
    if (view === 'jahr') {
      // Das Konto kommt getrennt; scheitert nur es, steht das Jahr trotzdem.
      setBalances((current) =>
        current?.year === year
          ? current
          : { year, value: { status: 'loading' } }
      )
      fetchBalances(year).then(
        (list) => {
          if (request !== requestRef.current) return
          setBalances({
            year,
            value: {
              status: 'ok',
              byEmployee: new Map(list.map((b) => [b.employeeId, b])),
            },
          })
        },
        () => {
          if (request !== requestRef.current) return
          setBalances({ year, value: { status: 'error' } })
        }
      )
    }
    try {
      const next = await fetchCalendar({ from: start, to: end })
      if (request !== requestRef.current) return
      setCalendar(next)
      setLoadError(null)
    } catch (err) {
      if (request !== requestRef.current) return
      setLoadError(
        messageOf(err, 'Der Dienstplan konnte nicht geladen werden.')
      )
    } finally {
      if (request === requestRef.current) setLoading(false)
    }
  }, [start, end, view, year])

  React.useEffect(() => {
    void reload()
  }, [reload])

  // Schichtvorlagen einmal laden; ohne Vorlagen werden Zeiten frei eingetragen.
  // Scheitert das Laden, sagt der Dialog das - nicht „keine Vorlagen“.
  React.useEffect(() => {
    let cancelled = false
    fetchShiftTemplates().then(
      (list) => {
        if (cancelled) return
        setTemplates(list)
        setTemplatesError(null)
      },
      () => {
        if (!cancelled) {
          setTemplatesError(
            'Schichtvorlagen konnten nicht geladen werden - Zeiten frei eintragen.'
          )
        }
      }
    )
    return () => {
      cancelled = true
    }
  }, [])

  const today = calendar?.today ?? todayIso()

  const navigate = (next: {
    start?: string
    view?: CalendarView
    area?: AreaFilter
  }) => {
    const nextView = next.view ?? view
    const state = {
      view: nextView,
      // Neuer Zeitraum ausdrücklich, sonst beim Ansichtswechsel umrechnen.
      start:
        next.start ??
        (nextView === view
          ? start
          : switchPeriod(view, start, nextView, today)),
      area: next.area ?? area,
    }
    setView(state.view)
    setStart(state.start)
    setArea(state.area)
    setHoursFor(null)
    // Meldungen gehören zum alten Zeitraum - nicht über dem neuen stapeln.
    setNotice(null)
    setError(null)
    router.replace(dienstplanHref(state), { scroll: false })
  }

  const done = (
    message: string,
    warnings: DienstplanWarning[] = [],
    extra?: Pick<Notice, 'batchId' | 'details'>
  ) => {
    setDialog(null)
    setError(null)
    setNotice({ message, warnings, ...extra })
    setHoursRevision((revision) => revision + 1)
    void reload()
  }

  const repeatDone = (result: RepeatShiftResult, employees: Employee[]) => {
    setRepeatOpen(false)
    done(`${shiftCountText(result.create.length)} angelegt.`, [], {
      batchId: result.batchId ?? undefined,
      details: <RepeatResults result={result} employees={employees} saved />,
    })
  }

  const undoDone = ({ deletedCount, kept }: ShiftBatchUndo) => {
    setBatchesOpen(false)
    done(
      `Wiederholung rückgängig: ${shiftCountText(deletedCount)} gelöscht.`,
      kept.length
        ? [
            {
              code: 'shift_batch_edited',
              message:
                kept.length === 1
                  ? '1 geänderte Schicht bleibt erhalten.'
                  : `${kept.length} geänderte Schichten bleiben erhalten.`,
            },
          ]
        : [],
      {
        details: kept.length > 0 && (
          <Box component="ul" sx={{ my: 0.5, pl: 3 }}>
            {kept.map((shift) => (
              <li key={shift.id}>
                {shift.displayName ?? `Person ${shift.employeeId}`} ·{' '}
                {formatDateWithWeekday(shift.date)} · {formatShiftTimes(shift)}
              </li>
            ))}
          </Box>
        ),
      }
    )
  }

  const undoBatch = async (batchId: number) => {
    if (undoInFlight.current) return
    undoInFlight.current = true
    setUndoing(true)
    const setUndoError = batchesOpen ? setBatchUndoError : setError
    setUndoError(null)
    try {
      undoDone(await undoShiftBatch(batchId))
    } catch (err) {
      setUndoError(
        messageOf(
          err,
          'Die Wiederholung konnte nicht rückgängig gemacht werden.'
        )
      )
    } finally {
      undoInFlight.current = false
      setUndoing(false)
    }
  }

  const removeShift = async (shift: Shift, employee: Employee) => {
    if (
      !window.confirm(
        `Schicht ${formatShiftTimes(shift)} von ${
          employee.displayName
        } am ${formatDateWithWeekday(shift.date)} löschen?`
      )
    ) {
      return
    }
    try {
      await deleteShift(shift.id)
      done('Schicht gelöscht.')
    } catch (err) {
      setDialog(null)
      // Höchstens zwei Hinweise über dem Kalender: der Fehler ersetzt die
      // alte Erfolgsmeldung.
      setNotice(null)
      setError(messageOf(err, 'Löschen fehlgeschlagen.'))
    }
  }

  const removeAbsence = async (absence: Absence, employee: Employee) => {
    if (
      !window.confirm(
        `${ABSENCE_TYPE_LABELS[absence.type]} von ${
          employee.displayName
        } (${formatAbsenceRange(absence)}) löschen?`
      )
    ) {
      return
    }
    try {
      await deleteAbsence(absence.id)
      done('Abwesenheit gelöscht.')
    } catch (err) {
      setDialog(null)
      // Höchstens zwei Hinweise über dem Kalender: der Fehler ersetzt die
      // alte Erfolgsmeldung.
      setNotice(null)
      setError(messageOf(err, 'Löschen fehlgeschlagen.'))
    }
  }

  // Nur eine Möglichkeit: gleich den Dialog, sonst ein Menü an der Zelle.
  const offer = (anchor: HTMLElement, actions: CellAction[]) => {
    if (actions.length === 1) setDialog(actions[0].dialog)
    else if (actions.length > 1) setCellMenu({ anchor, actions })
  }

  const openAdd = (
    anchor: HTMLElement,
    employee: Employee,
    date: string,
    entries: CellEntries | undefined
  ) => offer(anchor, addActions(employee, date, entries))

  // Für die Lohnübersicht zählt immer der Donnerstag der Woche.
  const hoursMonth = switchPeriod(
    view,
    start,
    'monat',
    view === 'jahr' ? today : undefined
  )
  const hoursHref = stundenHref(hoursMonth, area)
  const hoursLinkLabel = `Stunden & Lohn für ${formatMonthTitle(hoursMonth)} →`
  const hoursEmployee = shownCalendar?.employees.find((e) => e.id === hoursFor)
  const weekHoursOpen = view === 'woche' && openHoursWeek === start
  const { state: hoursState, retry: retryHours } = useHoursOverview({
    week: view === 'woche' ? start : undefined,
    month: view === 'monat' ? start.slice(0, 7) : undefined,
    area,
    enabled: view !== 'jahr' && (weekHoursOpen || hoursEmployee !== undefined),
    revision: hoursRevision,
  })

  const nav = PERIOD_NAV[view]
  const sectionHint =
    shownCalendar && shownCalendar.employees.length > 0
      ? SECTION_HINT[view]
      : undefined
  // Die Tabelle steht bis an den Rand der Karte; Leer- und Ladezustand
  // bekommen das Polster des Abschnitts.
  const gridShown = shownCalendar !== null && shownCalendar.employees.length > 0
  const visibleEmployeeIds = new Set(
    shownCalendar?.employees
      .filter((employee) => area === 'alle' || employee.area === area)
      .map((employee) => employee.id)
  )
  const breakWarningCount =
    shownCalendar?.shifts.filter(
      (shift) => shift.breakWarning && visibleEmployeeIds.has(shift.employeeId)
    ).length ?? 0

  const toolbar = (
    <>
      <ToggleButtonGroup
        exclusive
        size="small"
        value={view}
        onChange={(_, value: CalendarView | null) =>
          value && navigate({ view: value })
        }
        aria-label="Ansicht"
      >
        {CALENDAR_VIEWS.map((v) => (
          <ToggleButton
            key={v}
            value={v}
            sx={{ [TOUCH_MEDIA]: { minWidth: 44 } }}
          >
            {CALENDAR_VIEW_LABELS[v]}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <AreaFilterButtons
        area={area}
        onChange={(value) => navigate({ area: value })}
      />
    </>
  )

  // Kein Kalender für diese Woche und kein Laden mehr: der Fehler steht im
  // Abschnitt statt eines (leeren) Rasters. Scheitert nur das Auffrischen
  // einer geladenen Woche, steht er oben und das Raster bleibt.
  const blockingError = shownCalendar === null && loadError && !loading
  const undoBatchId = notice?.batchId

  return (
    <DienstplanPageLayout
      width="wide"
      title="Dienstplan"
      subtitle="Schichten, Urlaub und Abwesenheiten"
      tabSearch={{ '/admin/dienstplan/stunden': hoursHref.split('?')[1] }}
    >
      <WerIstDaCard />
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 1,
          '@media print': { display: 'none' },
        }}
      >
        <DayNavigator
          key={view}
          value={start}
          onChange={(date) => navigate({ start: periodStart(view, date) })}
          label={nav.label}
          step={(date, direction) => stepPeriod(view, date, direction)}
          min={view === 'jahr' ? `${YEAR_MIN}-01-01` : undefined}
          max={view === 'jahr' ? `${YEAR_MAX}-01-01` : undefined}
          prevLabel={nav.prev}
          nextLabel={nav.next}
          today={periodStart(view, today)}
          display={
            view === 'monat'
              ? formatMonthTitle(start)
              : view === 'jahr'
              ? start.slice(0, 4)
              : undefined
          }
          data-testid={nav.testId}
        />
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            flex: { xs: '1 1 100%', sm: '1 1 auto' },
            gap: 1,
          }}
        >
          {view !== 'jahr' && (
            <Button
              component={Link}
              href={hoursHref}
              aria-label={hoursLinkLabel}
              size="small"
              sx={{ textTransform: 'none' }}
            >
              <Box
                component="span"
                sx={{ display: { xs: 'inline', sm: 'none' } }}
              >
                Stunden &amp; Lohn →
              </Box>
              <Box
                component="span"
                sx={{ display: { xs: 'none', sm: 'inline' } }}
              >
                {hoursLinkLabel}
              </Box>
            </Button>
          )}
          <Button
            size="small"
            startIcon={<TemplatesIcon />}
            onClick={() => setTemplatesOpen(true)}
            sx={{ ml: { sm: 'auto' }, textTransform: 'none' }}
          >
            Schichtvorlagen
          </Button>
          <Button
            size="small"
            sx={{ textTransform: 'none' }}
            onClick={() => setRepeatOpen(true)}
          >
            Wiederholen
          </Button>
          <Button
            size="small"
            sx={{ textTransform: 'none' }}
            disabled={undoing}
            onClick={() => {
              setBatchUndoError(null)
              setBatchesOpen(true)
            }}
          >
            Letzte Wiederholungen
          </Button>
        </Box>
      </Box>
      {/* Ein Platz für Fehler (höchstens zwei Hinweise mit der Meldung):
          erst der Fehler einer Aktion, sonst der des Nachladens - der nur
          über einem geladenen Raster, beim erneuten Versuch nach einem
          blockierenden Fehler steht sonst Fehler und Laden zugleich da. */}
      {error ? (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      ) : (
        loadError &&
        shownCalendar !== null && (
          <ErrorState message={loadError} onRetry={() => void reload()} />
        )
      )}
      {notice && (
        <Alert
          severity={notice.warnings.length > 0 ? 'warning' : 'success'}
          onClose={() => setNotice(null)}
        >
          {notice.message}
          {undoBatchId !== undefined && (
            <Button
              size="small"
              color="inherit"
              disabled={undoing}
              onClick={() => void undoBatch(undoBatchId)}
              sx={{ ml: 1 }}
            >
              Rückgängig
            </Button>
          )}
          {notice.warnings.map((w) => (
            <Box
              key={`${w.code}:${w.message}`}
              component="span"
              sx={{ display: 'block' }}
            >
              Hinweis: {w.message}
            </Box>
          ))}
          {notice.details}
        </Alert>
      )}

      <PageSection
        title={
          <span data-testid={TITLE_TEST_ID[view]}>
            {formatPeriodTitle(view, start)}
          </span>
        }
        description={sectionHint}
        actions={toolbar}
        disablePadding={gridShown}
        data-testid="calendar-section"
      >
        {gridShown && view !== 'jahr' && breakWarningCount > 0 && (
          <Box
            sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 1 }}
          >
            <GapIcon fontSize="small" />
            <Typography variant="body2">
              {breakWarningCount === 1
                ? '1 Schicht mit zu kurzer Pause'
                : `${breakWarningCount} Schichten mit zu kurzer Pause`}
            </Typography>
            <InfoButton info="pause" />
          </Box>
        )}
        {shownCalendar !== null && shownCalendar.employees.length === 0 ? (
          <EmptyState
            title="Noch keine Mitarbeiter."
            description="Erst Mitarbeiter anlegen, dann Schichten und Abwesenheiten eintragen."
            action={
              <Button
                component={Link}
                href="/admin/dienstplan/mitarbeiter"
                variant="outlined"
              >
                Zur Mitarbeiterliste
              </Button>
            }
          />
        ) : shownCalendar !== null && view === 'woche' ? (
          <WeekView
            calendar={shownCalendar}
            dates={dates}
            area={area}
            loading={loading}
            onAdd={openAdd}
            onShift={(employee, shift) =>
              setDialog({ kind: 'shift', employee, date: shift.date, shift })
            }
            onAbsence={(employee, absence, date) =>
              setDialog({ kind: 'absence', employee, date, absence })
            }
            onOpenHours={setHoursFor}
          />
        ) : shownCalendar !== null && view === 'monat' ? (
          <MonthView
            calendar={shownCalendar}
            monthStart={start}
            area={area}
            loading={loading}
            onCell={(anchor, employee, date, entries) =>
              offer(anchor, cellActions(employee, date, entries))
            }
            onOpenWeek={(date) =>
              navigate({ view: 'woche', start: mondayOf(date) })
            }
            onOpenHours={setHoursFor}
          />
        ) : shownCalendar !== null ? (
          <YearView
            calendar={shownCalendar}
            year={year}
            balances={
              balances?.year === year ? balances.value : { status: 'loading' }
            }
            area={area}
            loading={loading}
            onOpenMonth={(monthStart) =>
              navigate({ view: 'monat', start: monthStart })
            }
            onCell={(anchor, employee, absences) =>
              offer(
                anchor,
                absences.map((absence) =>
                  editAbsence(employee, absence.startDate, absence)
                )
              )
            }
            onAdd={(employee, monthStart) =>
              setDialog({
                kind: 'absence',
                employee,
                date: monthStart,
                absence: null,
              })
            }
          />
        ) : blockingError ? (
          <ErrorState message={loadError} onRetry={() => void reload()} />
        ) : (
          <LoadingState label="Dienstplan wird geladen …" />
        )}
      </PageSection>

      {view === 'woche' && shownCalendar && (
        <WeekHoursSection
          week={start}
          open={weekHoursOpen}
          onToggle={() => setOpenHoursWeek(weekHoursOpen ? null : start)}
          state={hoursState}
          onRetry={retryHours}
        />
      )}
      {view !== 'jahr' && hoursEmployee && (
        <HoursDrawer
          employee={hoursEmployee}
          state={hoursState}
          onRetry={retryHours}
          onClose={() => setHoursFor(null)}
        />
      )}

      <Menu
        anchorEl={cellMenu?.anchor ?? null}
        open={cellMenu !== null}
        onClose={() => setCellMenu(null)}
      >
        {cellMenu?.actions.map((action) => (
          <MenuItem
            key={action.label}
            onClick={() => {
              setDialog(action.dialog)
              setCellMenu(null)
            }}
          >
            {action.label}
          </MenuItem>
        ))}
      </Menu>

      {templatesOpen && (
        <ShiftTemplatesDialog
          onClose={() => setTemplatesOpen(false)}
          onChange={(list) => {
            setTemplates(list)
            setTemplatesError(null)
          }}
        />
      )}
      {repeatOpen && (
        <RepeatShiftsDialog
          sourceWeek={
            view === 'woche' ? start : switchPeriod(view, start, 'woche', today)
          }
          chooseSourceWeek={view !== 'woche'}
          area={area}
          today={today}
          templates={templates}
          templatesError={templatesError}
          onClose={() => setRepeatOpen(false)}
          onDone={repeatDone}
        />
      )}
      {batchesOpen && (
        <ShiftBatchesDialog
          onClose={() => setBatchesOpen(false)}
          onUndo={(batchId) => void undoBatch(batchId)}
          undoing={undoing}
          undoError={batchUndoError}
        />
      )}
      {dialog?.kind === 'shift' && (
        <ShiftDialog
          employee={dialog.employee}
          date={dialog.date}
          shift={dialog.shift}
          templates={templates}
          templatesError={templatesError}
          onClose={() => setDialog(null)}
          onDone={(warnings) =>
            done(
              dialog.shift ? 'Schicht gespeichert.' : 'Schicht angelegt.',
              warnings
            )
          }
          onDelete={
            dialog.shift
              ? () => void removeShift(dialog.shift as Shift, dialog.employee)
              : undefined
          }
        />
      )}
      {dialog?.kind === 'absence' && (
        <AbsenceDialog
          employeeId={dialog.employee.id}
          employeeName={dialog.employee.displayName}
          absence={dialog.absence}
          defaultDate={dialog.date}
          onClose={() => setDialog(null)}
          onDone={(warnings) =>
            done(
              dialog.absence
                ? 'Abwesenheit gespeichert.'
                : 'Abwesenheit eingetragen.',
              warnings
            )
          }
          onDelete={
            dialog.absence
              ? () =>
                  void removeAbsence(dialog.absence as Absence, dialog.employee)
              : undefined
          }
        />
      )}
    </DienstplanPageLayout>
  )
}

/**
 * Wochentabelle im Kalender-Abschnitt (bis an den Rand der Karte). Auf
 * schmalen Bildschirmen scrollt nur sie waagrecht, nie die Seite; die
 * Namensspalte bleibt stehen.
 */
function WeekView({
  calendar,
  dates,
  area,
  loading,
  onAdd,
  onShift,
  onAbsence,
  onOpenHours,
}: {
  calendar: Calendar
  dates: readonly string[]
  area: AreaFilter
  loading: boolean
  onOpenHours: (employeeId: number) => void
  onAdd: (
    anchor: HTMLElement,
    employee: Employee,
    date: string,
    entries: CellEntries | undefined
  ) => void
  onShift: (employee: Employee, shift: Shift) => void
  onAbsence: (employee: Employee, absence: Absence, date: string) => void
}) {
  const [staffingExpanded, setStaffingExpanded] = React.useState(false)
  const staffingId = React.useId()
  const days = new Map(calendar.days.map((d) => [d.date, d]))
  const cells = entriesByCell(calendar, dates)
  const anyVerkaufShifts = hasVerkaufShifts(calendar)
  const hours = new Map(calendar.hours.map((h) => [h.employeeId, h]))
  const names = shortNames([
    ...calendar.employees,
    ...(calendar.substitutes ?? []),
  ])
  const shown =
    area === 'alle'
      ? calendar.employees
      : calendar.employees.filter((e) => e.area === area)
  const groups = groupByArea(shown)
  // Die Besetzung gilt dem Verkauf - bei einem anderen Bereichsfilter fehlt sie.
  const showBesetzung = area === 'alle' || area === 'verkauf'
  const columns = dates.length + 2

  return (
    <Box sx={{ position: 'relative' }}>
      {loading && (
        <LinearProgress
          aria-label="Woche wird geladen"
          sx={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 4 }}
        />
      )}
      <TableContainer
        sx={{
          overflowX: 'auto',
          borderTop: 1,
          borderColor: 'divider',
          opacity: loading ? 0.6 : 1,
        }}
      >
        <Table
          size="small"
          aria-label={`Dienstplan ${formatWeekTitle(dates[0])}`}
          sx={{
            tableLayout: 'fixed',
            minWidth: {
              xs: WEEK_NAME_WIDTH.xs + WEEK_DAY_HOURS_WIDTH,
              sm: WEEK_NAME_WIDTH.sm + WEEK_DAY_HOURS_WIDTH,
              md: WEEK_NAME_WIDTH.md + WEEK_DAY_HOURS_WIDTH,
              lg: WEEK_NAME_WIDTH.lg + WEEK_DAY_HOURS_WIDTH,
            },
            '& td, & th': { borderRight: 1, borderColor: 'divider' },
            '& td:last-of-type, & th:last-of-type': { borderRight: 0 },
          }}
        >
          <TableHead>
            <TableRow>
              <TableCell
                sx={(theme) => ({
                  ...stickyName(theme),
                  zIndex: 3,
                  width: WEEK_NAME_WIDTH,
                })}
              >
                Mitarbeiter
              </TableCell>
              {dates.map((date) => (
                <DayHeader
                  key={date}
                  date={date}
                  day={days.get(date)}
                  today={date === calendar.today}
                />
              ))}
              <HoursHeaderCell periodLabel="Woche" />
            </TableRow>
          </TableHead>
          <TableBody>
            {showBesetzung && (
              <TableRow data-testid="besetzung-row">
                <TableCell
                  component="th"
                  scope="row"
                  sx={(theme) => ({ ...stickyName(theme), px: 1, py: 0.5 })}
                >
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    Besetzung Verkauf
                    <Box
                      component="span"
                      sx={{ '@media print': { display: 'none' } }}
                    >
                      <InfoButton info="pausenabdeckung" />
                    </Box>
                  </Typography>
                  {anyVerkaufShifts && (
                    <Button
                      size="small"
                      endIcon={
                        <ExpandMoreIcon
                          sx={{
                            transform: staffingExpanded
                              ? 'rotate(180deg)'
                              : undefined,
                          }}
                        />
                      }
                      aria-label="Besetzung im Detail"
                      aria-expanded={staffingExpanded}
                      aria-controls={dates
                        .map((date) => `${staffingId}-${date}`)
                        .join(' ')}
                      onClick={() =>
                        setStaffingExpanded((expanded) => !expanded)
                      }
                      sx={{
                        mt: 0.25,
                        px: 0.25,
                        lineHeight: 1.2,
                        textTransform: 'none',
                        whiteSpace: 'nowrap',
                        textAlign: 'left',
                        justifyContent: 'flex-start',
                        '@media print': { display: 'none' },
                      }}
                    >
                      Details
                    </Button>
                  )}
                </TableCell>
                {dates.map((date) => (
                  <BesetzungCell
                    key={date}
                    date={date}
                    day={days.get(date)}
                    anyVerkaufShifts={anyVerkaufShifts}
                    names={names}
                    detailsId={`${staffingId}-${date}`}
                    expanded={staffingExpanded}
                  />
                ))}
                <TableCell />
              </TableRow>
            )}
            {groups.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns}>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ py: 1 }}
                  >
                    Keine Mitarbeiter in diesem Bereich.
                  </Typography>
                </TableCell>
              </TableRow>
            ) : (
              groups.map((group) => (
                <React.Fragment key={group.area}>
                  <AreaGroupRow
                    label={group.label}
                    count={group.employees.length}
                    colSpan={columns}
                  />
                  {group.employees.map((employee) => (
                    <TableRow
                      key={employee.id}
                      data-testid={`row-${employee.id}`}
                    >
                      <EmployeeNameCell
                        employee={employee}
                        wrapName
                        extra={
                          <PhoneHours
                            employeeId={employee.id}
                            hours={hours.get(employee.id)}
                          />
                        }
                      />
                      {dates.map((date) => (
                        <DayCell
                          key={date}
                          employee={employee}
                          date={date}
                          day={days.get(date)}
                          entries={cells.get(cellKey(employee.id, date))}
                          onAdd={onAdd}
                          onShift={onShift}
                          onAbsence={onAbsence}
                        />
                      ))}
                      <HoursCell
                        employeeId={employee.id}
                        hours={hours.get(employee.id)}
                        onOpen={() => onOpenHours(employee.id)}
                        openLabel={`Stunden von ${employee.displayName}: Details`}
                      />
                    </TableRow>
                  ))}
                </React.Fragment>
              ))
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  )
}

function DayHeader({
  date,
  day,
  today,
}: {
  date: string
  day: CalendarDay | undefined
  today: boolean
}) {
  const closedName = day ? closedDayLabel(day) : null
  const specialName = day ? specialDayLabel(day) : null
  const hours = day ? openingHoursText(day) : null
  return (
    <TableCell
      data-testid={`day-${date}`}
      sx={{
        verticalAlign: 'top',
        px: 0.75,
        bgcolor: day?.closed ? 'action.selected' : undefined,
        borderBottom: today ? 3 : 1,
        borderBottomColor: today ? 'primary.main' : 'divider',
      }}
    >
      <Typography
        variant="body2"
        sx={{ fontWeight: 600 }}
        color={today ? 'primary' : undefined}
      >
        {formatDateShort(date)}
        {today ? ' · heute' : ''}
      </Typography>
      {closedName && (
        <Typography variant="caption" sx={{ display: 'block' }}>
          {closedName}
        </Typography>
      )}
      {specialName && (
        <Typography
          variant="caption"
          sx={{ display: 'block' }}
          data-testid={`special-${date}`}
        >
          {specialName}
        </Typography>
      )}
      {day?.halfDayName && !day.closed && (
        <Typography variant="caption" sx={{ display: 'block' }}>
          {day.halfDayName} (halber Tag)
        </Typography>
      )}
      {hours && (
        <Typography
          variant="caption"
          sx={{ display: 'block', fontVariantNumeric: 'tabular-nums' }}
          data-testid={`opening-${date}`}
        >
          <Box component="span" sx={visuallyHidden}>
            geöffnet{' '}
          </Box>
          {hours}
        </Typography>
      )}
    </TableCell>
  )
}

/** Nur für Screenreader (wie `visuallyHidden` aus MUI). */
const visuallyHidden = {
  border: 0,
  clip: 'rect(0 0 0 0)',
  height: '1px',
  margin: '-1px',
  overflow: 'hidden',
  padding: 0,
  position: 'absolute',
  whiteSpace: 'nowrap',
  width: '1px',
} as const

/**
 * Besetzung des Verkaufs an einem Tag: ein schmaler Zeitstrahl über die
 * Öffnungszeit (besetzt gefüllt, Lücken schraffiert - nur Beiwerk) und
 * darunter als Text, wer welchen Teil abdeckt und wo niemand da ist
 * („unbesetzt 13:00–13:30“, „ab 12:00 unbesetzt“). Gerechnet hat die API.
 */
function BesetzungCell({
  date,
  day,
  anyVerkaufShifts,
  names,
  detailsId,
  expanded,
}: {
  date: string
  day: CalendarDay | undefined
  anyVerkaufShifts: boolean
  names: ReadonlyMap<number, string>
  detailsId: string
  expanded: boolean
}) {
  const headline = day ? staffingText(day, anyVerkaufShifts) : null
  const besetzung =
    day && !day.closed && anyVerkaufShifts ? day.besetzung : null
  const lines = besetzung ? besetzungLines(besetzung, names) : []
  const pauses = besetzung?.breakCover ?? []
  const name = (id: number) => names.get(id) ?? `#${id}`
  return (
    <TableCell
      data-testid={`besetzung-${date}`}
      data-covered={besetzung ? String(besetzung.covered) : undefined}
      sx={{
        verticalAlign: 'top',
        py: 0.5,
        px: 0.75,
        bgcolor: day?.closed ? 'action.hover' : undefined,
      }}
    >
      {besetzung && <BesetzungBar besetzung={besetzung} />}
      {headline && (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: 'block' }}
          data-testid={`staffing-${date}`}
        >
          {besetzung?.covered && (
            <CoveredIcon
              aria-hidden
              sx={{
                fontSize: 14,
                mr: 0.25,
                verticalAlign: '-2px',
                color: 'success.main',
              }}
            />
          )}
          {headline}
        </Typography>
      )}
      {lines
        .filter((line) => line.kind === 'gap')
        .map((line) => (
          <Typography
            key={line.from}
            variant="caption"
            data-kind="gap"
            sx={{
              display: 'block',
              lineHeight: 1.3,
              fontWeight: 700,
              color: 'error.main',
            }}
          >
            <GapIcon
              aria-hidden
              sx={{ fontSize: 12, mr: 0.25, verticalAlign: '-2px' }}
            />
            {line.text}
          </Typography>
        ))}
      {pauses
        .filter((pause) => !pause.covered || pause.outsideOpeningHours)
        .map(({ employeeId, window, outsideOpeningHours }, index) => (
          <Typography
            key={`${employeeId}-${window?.from ?? `leer-${index}`}`}
            variant="caption"
            color={outsideOpeningHours ? 'text.secondary' : 'error.main'}
            sx={{
              display: 'block',
              lineHeight: 1.3,
              mt: 0.5,
              fontWeight: outsideOpeningHours ? undefined : 700,
            }}
          >
            {outsideOpeningHours ? (
              <>
                Pause von {name(employeeId)}:{' '}
                <span>Pause außerhalb der Öffnungszeit möglich</span>
              </>
            ) : (
              <>
                <GapIcon
                  aria-hidden
                  sx={{ fontSize: 12, mr: 0.25, verticalAlign: '-2px' }}
                />
                Pause von {name(employeeId)}
                {window
                  ? ' nicht abgedeckt'
                  : ': mehr als 12 h Arbeit, so nicht planbar'}
              </>
            )}
          </Typography>
        ))}
      <Box
        id={detailsId}
        sx={{
          display: expanded ? 'block' : 'none',
          '@media print': { display: 'block' },
        }}
      >
        {lines
          .filter((line) => line.kind === 'segment')
          .map((line) => (
            <Typography
              key={line.from}
              variant="caption"
              color="text.secondary"
              data-kind="segment"
              sx={{ display: 'block', lineHeight: 1.3, mt: 0.5 }}
            >
              {line.text}
            </Typography>
          ))}
        {pauses
          .filter((pause) => pause.covered && !pause.outsideOpeningHours)
          .map(({ employeeId, window, coveredBy }) => (
            <Typography
              key={`${employeeId}-${window?.from}`}
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block', lineHeight: 1.3, mt: 0.5 }}
            >
              Pause von {name(employeeId)}:{' '}
              {coveredBy
                .map(
                  (person) =>
                    `${name(person.employeeId)} ${person.from}-${person.to}`
                )
                .join(', ')}
            </Typography>
          ))}
      </Box>
    </TableCell>
  )
}

/** Zeitstrahl der Besetzung (aria-hidden; der Text darunter trägt alles). */
function BesetzungBar({ besetzung }: { besetzung: Besetzung }) {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
  const start = toMin(besetzung.opens)
  const total = toMin(besetzung.closes) - start
  if (total <= 0) return null
  return (
    <Box
      aria-hidden
      data-testid="besetzung-bar"
      sx={{
        display: 'flex',
        height: 6,
        mb: 0.5,
        borderRadius: 0.5,
        overflow: 'hidden',
        border: 1,
        borderColor: 'divider',
      }}
    >
      {besetzung.segments.map((seg) => {
        const gap = seg.employeeIds.length === 0
        return (
          <Box
            key={seg.from}
            sx={{
              flex: `0 0 ${((toMin(seg.to) - toMin(seg.from)) / total) * 100}%`,
              bgcolor: gap ? 'transparent' : 'success.main',
              color: 'error.main',
              backgroundImage: gap
                ? 'repeating-linear-gradient(135deg, currentColor 0 2px, transparent 2px 5px)'
                : 'none',
            }}
          />
        )
      })}
    </Box>
  )
}

function DayCell({
  employee,
  date,
  day,
  entries,
  onAdd,
  onShift,
  onAbsence,
}: {
  employee: Employee
  date: string
  day: CalendarDay | undefined
  entries: CellEntries | undefined
  onAdd: (
    anchor: HTMLElement,
    employee: Employee,
    date: string,
    entries: CellEntries | undefined
  ) => void
  onShift: (employee: Employee, shift: Shift) => void
  onAbsence: (employee: Employee, absence: Absence, date: string) => void
}) {
  const shifts = entries?.shifts ?? []
  const absences = entries?.absences ?? []
  const empty = shifts.length === 0 && absences.length === 0
  // Bei Ausgeschiedenen bleibt an einem Abwesenheitstag nichts anzulegen.
  const canAdd = addActions(employee, date, entries).length > 0
  const addLabel = `Eintrag für ${
    employee.displayName
  } am ${formatDateWithWeekday(date)} anlegen`
  return (
    <TableCell
      data-testid={`cell-${employee.id}-${date}`}
      sx={{
        p: 0.5,
        verticalAlign: 'top',
        height: 56,
        bgcolor: day?.closed ? 'action.hover' : undefined,
      }}
    >
      {empty ? (
        <ButtonBase
          aria-label={addLabel}
          onClick={(e) => onAdd(e.currentTarget, employee, date, entries)}
          sx={{
            width: '100%',
            height: '100%',
            minHeight: 48,
            borderRadius: 1,
            color: 'text.secondary',
            '& svg': { opacity: 0 },
            // Touch kennt kein Hover: das Plus steht gedämpft immer da, sonst
            // sieht die Zelle leer und nicht antippbar aus.
            [TOUCH_MEDIA]: { '& svg': { opacity: 0.5 } },
            '&:hover, &:focus-visible': {
              bgcolor: 'action.hover',
              '& svg': { opacity: 1 },
            },
          }}
        >
          <AddIcon fontSize="small" />
        </ButtonBase>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
          {absences.map((absence) => (
            <AbsenceBar
              key={absence.id}
              absence={absence}
              onClick={() => onAbsence(employee, absence, date)}
            />
          ))}
          {shifts.map((shift) => (
            <ShiftBlock
              key={shift.id}
              shift={shift}
              color={employee.color}
              onClick={() => onShift(employee, shift)}
            />
          ))}
          {canAdd && (
            <Tooltip title="Eintrag hinzufügen">
              <IconButton
                size="small"
                aria-label={addLabel}
                onClick={(e) => onAdd(e.currentTarget, employee, date, entries)}
                sx={{ alignSelf: 'flex-start', p: 0.25 }}
              >
                <AddIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      )}
    </TableCell>
  )
}

/**
 * Einträge der Woche sind am Schreibtisch kompakt; auf Touch-Geräten sind
 * sie der einzige Weg zum Bearbeiten und bekommen 44 px (Layout-Kit).
 */
const ENTRY_TOUCH = { minHeight: 44 } as const

/** Abwesenheit als Balken: genehmigt gefüllt, geplant gestrichelt. */
function AbsenceBar({
  absence,
  onClick,
}: {
  absence: Absence
  onClick: () => void
}) {
  const color = ABSENCE_COLORS[absence.type]
  const planned = absence.status === 'geplant'
  const label = `${ABSENCE_TYPE_LABELS[absence.type]}${
    absence.halfDay ? ' ½' : ''
  }`
  return (
    <ButtonBase
      onClick={onClick}
      aria-label={`${ABSENCE_TYPE_LABELS[absence.type]} (${
        ABSENCE_STATUS_LABELS[absence.status]
      }) ${formatAbsenceRange(absence)} bearbeiten`}
      data-testid={`absence-${absence.id}`}
      data-status={absence.status}
      sx={{
        width: '100%',
        justifyContent: 'flex-start',
        px: 0.75,
        py: 0.25,
        // eigene klickbare Fläche: auf Touch 44 px hoch (Layout-Kit)
        [TOUCH_MEDIA]: ENTRY_TOUCH,
        borderRadius: 1,
        typography: 'caption',
        fontWeight: 600,
        border: 2,
        borderStyle: planned ? 'dashed' : 'solid',
        borderColor: `${color}.main`,
        bgcolor: planned ? 'transparent' : `${color}.main`,
        color: planned ? 'text.primary' : `${color}.contrastText`,
      }}
    >
      {label}
      {planned ? ' · geplant' : ''}
    </ButtonBase>
  )
}

/** Schicht mit Uhrzeit; der Rand links trägt die Farbe der Person. */
function ShiftBlock({
  shift,
  color,
  onClick,
}: {
  shift: Shift
  color: string | null
  onClick: () => void
}) {
  const time = formatShiftTimes(shift)
  const warning = shift.breakWarning?.message
  return (
    <ButtonBase
      onClick={onClick}
      aria-label={`Schicht ${time} am ${formatDateWithWeekday(
        shift.date
      )} bearbeiten${warning ? ` · ${warning}` : ''}`}
      title={[formatMinutes(shift.minutes), warning, shift.note]
        .filter(Boolean)
        .join(' · ')}
      data-testid={`shift-${shift.id}`}
      sx={{
        width: '100%',
        flexDirection: 'column',
        alignItems: 'flex-start',
        textAlign: 'left',
        px: 0.5,
        py: 0.25,
        [TOUCH_MEDIA]: ENTRY_TOUCH,
        borderRadius: 1,
        typography: 'caption',
        fontWeight: 600,
        border: 1,
        borderColor: 'divider',
        borderLeft: 4,
        borderLeftColor: color ?? 'primary.main',
        bgcolor: 'background.paper',
        color: 'text.primary',
        '&:hover': { bgcolor: 'action.hover' },
      }}
    >
      {time}
      {warning && <BreakWarningLabel />}
    </ButtonBase>
  )
}
