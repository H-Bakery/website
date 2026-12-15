'use client'
import React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Alert,
  Box,
  Button,
  Menu,
  MenuItem,
  Paper,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import { WarningAmber as GapIcon } from '@mui/icons-material'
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
  undoShiftBatch,
  type Absence,
  type Calendar,
  type DienstplanWarning,
  type Employee,
  type RepeatShiftResult,
  type Shift,
  type ShiftBatchUndo,
  type ShiftTemplate,
} from '../../../lib/dienstplanApi'
import { todayIso } from '../../../lib/backzettelFormat'
import {
  dienstplanHref,
  mondayOf,
  parseAreaFilter,
  parsePeriod,
  parseView,
  formatWeekTitle,
  periodEnd,
  periodStart,
  stundenHref,
  switchPeriod,
  weekDates,
  type AreaFilter,
  type CalendarView,
  type CellEntries,
} from '../../../lib/dienstplanCalendar'
import {
  EmptyState,
  ErrorState,
  LoadingState,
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
import { DienstplanPageLayout } from './DienstplanPageLayout'
import { WerIstDaCard } from './WerIstDaCard'
import { WochenHinweiseCard } from './WochenHinweiseCard'
import { isoWeekKey } from '../../../lib/wochenplanApi'
import { CalendarToolbar } from './CalendarToolbar'
import { WeekView } from './WeekView'
import { WeekAgenda } from './WeekAgenda'
import { addActions, type CellAction, type DialogState } from './weekParts'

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
  const theme = useTheme()
  // Am Handy die Woche Tag für Tag statt als Tabelle (TASK-092).
  const phone = useMediaQuery(theme.breakpoints.down('sm'))
  const titleId = React.useId()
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
  const hoursEmployee = shownCalendar?.employees.find((e) => e.id === hoursFor)
  const weekHoursOpen = view === 'woche' && openHoursWeek === start
  const { state: hoursState, retry: retryHours } = useHoursOverview({
    week: view === 'woche' ? start : undefined,
    month: view === 'monat' ? start.slice(0, 7) : undefined,
    area,
    enabled: view !== 'jahr' && (weekHoursOpen || hoursEmployee !== undefined),
    revision: hoursRevision,
  })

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
      {view === 'woche' && (
        <WochenHinweiseCard
          week={isoWeekKey(start)}
          label={formatWeekTitle(start)}
        />
      )}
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

      <Paper
        component="section"
        aria-labelledby={titleId}
        data-testid="calendar-section"
        sx={{ minWidth: 0, overflow: 'clip' }}
      >
        <CalendarToolbar
          view={view}
          start={start}
          today={today}
          area={area}
          titleId={titleId}
          showHint={gridShown}
          agenda={phone}
          onPeriod={(date) => navigate({ start: periodStart(view, date) })}
          onView={(value) => navigate({ view: value })}
          onArea={(value) => navigate({ area: value })}
          onTemplates={() => setTemplatesOpen(true)}
          onRepeat={() => setRepeatOpen(true)}
          onBatches={() => {
            setBatchUndoError(null)
            setBatchesOpen(true)
          }}
          batchesDisabled={undoing}
        />
        {gridShown && view !== 'jahr' && breakWarningCount > 0 && (
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              px: 2,
              py: 1,
              borderTop: 1,
              borderColor: 'divider',
              color: 'warning.main',
            }}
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
          <Box sx={{ px: { xs: 2, md: 3 }, pb: { xs: 2, md: 3 } }}>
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
          </Box>
        ) : shownCalendar !== null && view === 'woche' && phone ? (
          <WeekAgenda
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
          <Box sx={{ px: { xs: 2, md: 3 }, pb: { xs: 2, md: 3 } }}>
            <ErrorState message={loadError} onRetry={() => void reload()} />
          </Box>
        ) : (
          <Box sx={{ px: { xs: 2, md: 3 }, pb: { xs: 2, md: 3 } }}>
            <LoadingState label="Dienstplan wird geladen …" />
          </Box>
        )}
      </Paper>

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
