'use client'
import React from 'react'
import {
  Box,
  Button,
  ButtonBase,
  IconButton,
  LinearProgress,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material'
import {
  Add as AddIcon,
  Check as CoveredIcon,
  ExpandMore as ExpandMoreIcon,
  WarningAmber as GapIcon,
} from '@mui/icons-material'
import {
  groupByArea,
  type Absence,
  type Calendar,
  type CalendarDay,
  type Employee,
  type Shift,
} from '../../../lib/dienstplanApi'
import { formatDateShort } from '../../../lib/backzettelFormat'
import {
  cellKey,
  closedDayLabel,
  entriesByCell,
  formatWeekTitle,
  hasVerkaufShifts,
  openingHoursText,
  shortNames,
  specialDayLabel,
  type AreaFilter,
  type CellEntries,
} from '../../../lib/dienstplanCalendar'
import { TOUCH_MEDIA } from '../../../lib/muiTheme'
import { InfoButton } from './HoursInfo'
import {
  AreaGroupRow,
  EmployeeNameCell,
  HOURS_COLUMN_WIDTH,
  HoursCell,
  HoursHeaderCell,
  PhoneHours,
  stickyName,
} from './calendarParts'
import {
  AbsenceBar,
  BesetzungBar,
  ShiftBlock,
  addActions,
  addLabel,
  besetzungOfDay,
  hasEntries,
  visuallyHidden,
  visuallyHiddenOnScreen,
  type BesetzungNote,
  type BesetzungStatus,
  type OnAdd,
} from './weekParts'

/**
 * Breiten der Wochentabelle (px). Offene Tage teilen sich den Platz, sind
 * aber mindestens so breit wie eine Schicht mit Uhrzeit; ein geschlossener
 * Tag ohne Einträge (Ruhetag) bekommt nur eine schmale Spalte.
 */
export const DAY_COLUMN_MIN_WIDTH = 88
export const CLOSED_COLUMN_WIDTH = 56
const NAME_WIDTH = { withHours: 168, withoutHours: 136 } as const

/**
 * Passt die Tabelle mit `minWidth` in ihren Platz? Gemessen wird die Fläche
 * des Abschnitts (`ResizeObserver`); ungemessen (Server, Tests) gilt „passt“.
 */
function useFits(
  ref: React.RefObject<HTMLElement | null>,
  minWidth: number
): boolean {
  const [width, setWidth] = React.useState<number | null>(null)
  React.useLayoutEffect(() => {
    const element = ref.current
    if (!element || typeof ResizeObserver === 'undefined') return undefined
    setWidth(element.clientWidth)
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1]
      setWidth(entry ? entry.contentRect.width : element.clientWidth)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return width ? width >= minWidth : true
}

/** Text der Zeile „5 ohne Eintrag diese Woche: …“. */
export function idleText(count: number): string {
  return count === 1
    ? '1 Person ohne Eintrag diese Woche'
    : `${count} Personen ohne Eintrag diese Woche`
}

/**
 * Wochentabelle im Kalender-Abschnitt (bis an den Rand der Karte). Auf
 * schmalen Flächen scrollt nur sie waagrecht, nie die Seite; die
 * Namensspalte bleibt stehen. Die Stundenspalte steht nur, wenn die Woche
 * daneben noch ganz hineinpasst - sonst stehen die Stunden unter dem Namen.
 * Personen ohne jeden Eintrag in der Woche sind je Bereich zu einer Zeile
 * zusammengefasst und lassen sich einblenden (TASK-092).
 */
export function WeekView({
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
  onAdd: OnAdd
  onShift: (employee: Employee, shift: Shift) => void
  onAbsence: (employee: Employee, absence: Absence, date: string) => void
}) {
  const [staffingExpanded, setStaffingExpanded] = React.useState(false)
  const [idleShown, setIdleShown] = React.useState<ReadonlySet<string>>(
    () => new Set()
  )
  const staffingId = React.useId()
  const containerRef = React.useRef<HTMLDivElement>(null)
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

  // Ruhetag ohne Einträge: schmale Spalte (TASK-092).
  const narrow = new Set(
    dates.filter(
      (date) =>
        days.get(date)?.closed === true &&
        !shown.some((employee) => {
          const entries = cells.get(cellKey(employee.id, date))
          return (
            (entries?.shifts.length ?? 0) + (entries?.absences.length ?? 0) > 0
          )
        })
    )
  )
  const daysWidth =
    (dates.length - narrow.size) * DAY_COLUMN_MIN_WIDTH +
    narrow.size * CLOSED_COLUMN_WIDTH
  const hoursColumn = useFits(
    containerRef,
    NAME_WIDTH.withHours + daysWidth + HOURS_COLUMN_WIDTH
  )
  const nameWidth = hoursColumn ? NAME_WIDTH.withHours : NAME_WIDTH.withoutHours
  const columns = dates.length + 1 + (hoursColumn ? 1 : 0)

  return (
    <Box ref={containerRef} sx={{ position: 'relative' }}>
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
            minWidth:
              nameWidth + daysWidth + (hoursColumn ? HOURS_COLUMN_WIDTH : 0),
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
                  width: nameWidth,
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
                  narrow={narrow.has(date)}
                />
              ))}
              {hoursColumn && <HoursHeaderCell periodLabel="Woche" />}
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
                    onToggle={() => setStaffingExpanded((value) => !value)}
                  />
                ))}
                {hoursColumn && <TableCell />}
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
              groups.map((group) => {
                const idle = group.employees.filter(
                  (employee) => !hasEntries(employee.id, dates, cells)
                )
                const idleOpen = idleShown.has(group.area)
                const rows = idleOpen
                  ? group.employees
                  : group.employees.filter((e) => !idle.includes(e))
                return (
                  <React.Fragment key={group.area}>
                    <AreaGroupRow
                      label={group.label}
                      count={group.employees.length}
                      colSpan={columns}
                    />
                    {rows.map((employee) => (
                      <TableRow
                        key={employee.id}
                        data-testid={`row-${employee.id}`}
                      >
                        <EmployeeNameCell
                          employee={employee}
                          wrapName
                          extra={
                            !hoursColumn && (
                              <PhoneHours
                                employeeId={employee.id}
                                hours={hours.get(employee.id)}
                                display="block"
                                onOpen={() => onOpenHours(employee.id)}
                                openLabel={`Stunden von ${employee.displayName}: Details`}
                              />
                            )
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
                        {hoursColumn && (
                          <HoursCell
                            employeeId={employee.id}
                            hours={hours.get(employee.id)}
                            onOpen={() => onOpenHours(employee.id)}
                            openLabel={`Stunden von ${employee.displayName}: Details`}
                          />
                        )}
                      </TableRow>
                    ))}
                    {idle.length > 0 && (
                      <IdleRow
                        area={group.area}
                        employees={idle}
                        open={idleOpen}
                        colSpan={columns}
                        onToggle={() =>
                          setIdleShown((current) => {
                            const next = new Set(current)
                            if (next.has(group.area)) next.delete(group.area)
                            else next.add(group.area)
                            return next
                          })
                        }
                      />
                    )}
                  </React.Fragment>
                )
              })
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  )
}

/**
 * Personen eines Bereichs ohne Schicht und ohne Abwesenheit in der Woche:
 * eine Zeile mit den Namen statt sieben leerer Zeilen; „Einblenden“ zeigt
 * ihre Zeilen (dann wie jede Zeile: Plus in jeder Zelle).
 */
function IdleRow({
  area,
  employees,
  open,
  colSpan,
  onToggle,
}: {
  area: string
  employees: Employee[]
  open: boolean
  colSpan: number
  onToggle: () => void
}) {
  return (
    <TableRow
      data-testid={`idle-${area}`}
      sx={{ '@media print': { display: 'none' } }}
    >
      <TableCell colSpan={colSpan} sx={{ py: 0.5 }}>
        <Box
          sx={{
            position: 'sticky',
            left: 8,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            columnGap: 1,
            maxWidth: 'calc(100vw - 48px)',
          }}
        >
          <Typography variant="body2" color="text.secondary">
            {idleText(employees.length)}
            {!open && (
              <>
                {': '}
                {employees.map((employee) => employee.displayName).join(', ')}
              </>
            )}
          </Typography>
          <Button
            size="small"
            onClick={onToggle}
            aria-expanded={open}
            sx={{ textTransform: 'none' }}
          >
            {open ? 'Ausblenden' : 'Einblenden'}
          </Button>
        </Box>
      </TableCell>
    </TableRow>
  )
}

function DayHeader({
  date,
  day,
  today,
  narrow,
}: {
  date: string
  day: CalendarDay | undefined
  today: boolean
  narrow: boolean
}) {
  const closedName = day ? closedDayLabel(day) : null
  const specialName = day ? specialDayLabel(day) : null
  const hours = day ? openingHoursText(day) : null
  return (
    <TableCell
      data-testid={`day-${date}`}
      data-narrow={narrow || undefined}
      sx={{
        verticalAlign: 'top',
        px: narrow ? 0.5 : 0.75,
        width: narrow ? CLOSED_COLUMN_WIDTH : undefined,
        overflowWrap: 'anywhere',
        bgcolor: day?.closed ? 'action.selected' : undefined,
        borderBottom: today ? 3 : 1,
        borderBottomColor: today ? 'primary.main' : 'divider',
      }}
    >
      <Typography
        variant="body2"
        sx={{ fontWeight: 600, lineHeight: 1.3 }}
        color={today ? 'primary' : undefined}
      >
        {formatDateShort(date)}
      </Typography>
      {today && (
        <Typography
          variant="caption"
          color="primary"
          sx={{ display: 'block', fontWeight: 600 }}
        >
          heute
        </Typography>
      )}
      {closedName && (
        <Typography
          variant="caption"
          sx={{
            display: 'block',
            lineHeight: 1.25,
            fontSize: narrow ? '0.6875rem' : undefined,
            hyphens: 'auto',
          }}
          lang="de"
        >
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
          color="text.secondary"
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

/** Kurzer Status mit Symbol: grün „besetzt“, rot „Lücke“, sonst grau. */
export function StatusLabel({ status }: { status: BesetzungStatus }) {
  return (
    <Box
      component="span"
      data-tone={status.tone}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 0.25,
        typography: 'caption',
        lineHeight: 1.3,
        fontWeight: status.tone === 'error' ? 700 : 400,
        color:
          status.tone === 'error'
            ? 'error.main'
            : status.tone === 'ok'
            ? 'text.secondary'
            : 'text.secondary',
      }}
    >
      {status.tone === 'error' ? (
        <GapIcon aria-hidden sx={{ fontSize: 14, flexShrink: 0 }} />
      ) : status.tone === 'ok' ? (
        <CoveredIcon
          aria-hidden
          sx={{ fontSize: 14, flexShrink: 0, color: 'success.main' }}
        />
      ) : null}
      {status.label}
    </Box>
  )
}

/** Volle Zeilen der Besetzung (Hinweis, Druck, Tagesansicht). */
export function NoteLines({
  notes,
  compact = false,
}: {
  notes: readonly BesetzungNote[]
  compact?: boolean
}) {
  return (
    <>
      {notes.map((note) => {
        const warning = note.kind === 'gap' || note.kind === 'pause'
        return (
          <Typography
            key={note.key}
            variant="caption"
            data-kind={
              note.kind === 'gap'
                ? 'gap'
                : note.kind === 'segment'
                ? 'segment'
                : undefined
            }
            color={warning ? 'error.main' : 'text.secondary'}
            sx={{
              display: 'block',
              lineHeight: 1.3,
              mt: compact ? 0 : 0.5,
              fontWeight: warning ? 700 : undefined,
            }}
          >
            {warning && (
              <GapIcon
                aria-hidden
                sx={{ fontSize: 12, mr: 0.25, verticalAlign: '-2px' }}
              />
            )}
            {note.text}
          </Typography>
        )
      })}
    </>
  )
}

/**
 * Besetzung des Verkaufs an einem Tag (TASK-092): ein schmaler Zeitstrahl
 * über die Öffnungszeit (besetzt gefüllt, Lücken schraffiert) und darunter
 * ein kurzer Status - „besetzt“, „Lücke“, „Pause offen“. Der volle Text
 * („unbesetzt 13:00–13:30“, „Pause von Vera nicht abgedeckt“) steht beim
 * Zeigen als Hinweis, für Screenreader und im Druck; Antippen klappt die
 * Details aller Tage auf (wer wann im Laden steht).
 */
function BesetzungCell({
  date,
  day,
  anyVerkaufShifts,
  names,
  detailsId,
  expanded,
  onToggle,
}: {
  date: string
  day: CalendarDay | undefined
  anyVerkaufShifts: boolean
  names: ReadonlyMap<number, string>
  detailsId: string
  expanded: boolean
  onToggle: () => void
}) {
  const info = besetzungOfDay(day, anyVerkaufShifts, names)
  const tooltip =
    info && (info.warnings.length > 0 || info.details.length > 0) ? (
      <Box>
        {info.headline && !info.warnings.length && (
          <Box component="span" sx={{ display: 'block', fontWeight: 600 }}>
            {info.headline}
          </Box>
        )}
        {[...info.warnings, ...info.details].map((note) => (
          <Box key={note.key} component="span" sx={{ display: 'block' }}>
            {note.text}
          </Box>
        ))}
      </Box>
    ) : (
      info?.headline ?? ''
    )
  return (
    <TableCell
      data-testid={`besetzung-${date}`}
      data-covered={
        info?.besetzung ? String(info.besetzung.covered) : undefined
      }
      sx={{
        verticalAlign: 'top',
        p: 0.5,
        bgcolor: day?.closed ? 'action.hover' : undefined,
      }}
    >
      {info && (
        <Tooltip
          title={tooltip}
          describeChild
          enterDelay={300}
          placement="bottom-start"
        >
          <ButtonBase
            component="div"
            onClick={onToggle}
            aria-expanded={info.details.length > 0 ? expanded : undefined}
            aria-controls={info.details.length > 0 ? detailsId : undefined}
            sx={{
              display: 'block',
              width: '100%',
              textAlign: 'left',
              borderRadius: 1,
              p: 0.25,
              [TOUCH_MEDIA]: { minHeight: 44 },
              '&:hover': { bgcolor: 'action.hover' },
            }}
          >
            {info.besetzung && <BesetzungBar besetzung={info.besetzung} />}
            <Box
              component="span"
              data-testid={`staffing-${date}`}
              sx={{
                display: 'flex',
                flexDirection: 'column',
                gap: 0.25,
                '@media print': { display: 'none' },
              }}
            >
              {info.status.map((status) => (
                <StatusLabel key={status.key} status={status} />
              ))}
            </Box>
            {(info.warnings.length > 0 || info.headline) && (
              <Box
                component="span"
                sx={{ display: 'block', ...visuallyHiddenOnScreen }}
              >
                {info.warnings.length === 0 && info.headline && (
                  <Typography variant="caption" sx={{ display: 'block' }}>
                    {info.headline}
                  </Typography>
                )}
                <NoteLines notes={info.warnings} compact />
              </Box>
            )}
          </ButtonBase>
        </Tooltip>
      )}
      <Box
        id={detailsId}
        sx={{
          display: expanded ? 'block' : 'none',
          px: 0.25,
          '@media print': { display: 'block' },
        }}
      >
        {info && <NoteLines notes={info.details} />}
      </Box>
    </TableCell>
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
  onAdd: OnAdd
  onShift: (employee: Employee, shift: Shift) => void
  onAbsence: (employee: Employee, absence: Absence, date: string) => void
}) {
  const shifts = entries?.shifts ?? []
  const absences = entries?.absences ?? []
  const empty = shifts.length === 0 && absences.length === 0
  // Bei Ausgeschiedenen bleibt an einem Abwesenheitstag nichts anzulegen.
  const canAdd = addActions(employee, date, entries).length > 0
  const label = addLabel(employee, date)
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
          aria-label={label}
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
                aria-label={label}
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
