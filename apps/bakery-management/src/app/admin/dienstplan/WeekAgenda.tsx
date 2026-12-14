'use client'
import React from 'react'
import Link from 'next/link'
import {
  Box,
  Button,
  IconButton,
  LinearProgress,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material'
import { Add as AddIcon } from '@mui/icons-material'
import {
  formatDateWithWeekday,
  groupByArea,
  type Absence,
  type Calendar,
  type CalendarDay,
  type Employee,
  type Shift,
} from '../../../lib/dienstplanApi'
import {
  cellKey,
  closedDayLabel,
  entriesByCell,
  hasVerkaufShifts,
  openingHoursText,
  shortNames,
  specialDayLabel,
  type AreaFilter,
} from '../../../lib/dienstplanCalendar'
import { TOUCH_MEDIA } from '../../../lib/muiTheme'
import { ColorDot } from './mitarbeiter/EmployeeDialog'
import { profileHref } from './mitarbeiter/MitarbeiterClient'
import { PhoneHours } from './calendarParts'
import { InfoButton } from './HoursInfo'
import {
  AbsenceBar,
  BesetzungBar,
  ShiftBlock,
  addActions,
  addLabel,
  besetzungOfDay,
  NoteLines,
  StatusLabel,
  type OnAdd,
} from './weekParts'

const WEEKDAY_LETTERS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']

/**
 * Erster sinnvoller Tag: heute, wenn offen; sonst der nächste offene Tag ab
 * heute, sonst der erste offene Tag der Woche, sonst Montag.
 */
export function initialAgendaDay(
  dates: readonly string[],
  days: ReadonlyMap<string, CalendarDay>,
  today: string
): string {
  const open = dates.filter((date) => days.get(date)?.closed === false)
  return (
    open.find((date) => date >= today && dates.includes(today)) ??
    open[0] ??
    dates[0]
  )
}

/**
 * Die Woche am Handy (TASK-092): statt einer Tabelle, die man waagrecht
 * schiebt, ein Tag nach dem anderen. Oben die sieben Tage zum Antippen
 * (rot markiert, wo der Verkauf eine Lücke hat), darunter der gewählte Tag:
 * Öffnungszeit, Besetzung im vollen Text und je Bereich, wer an dem Tag
 * eingeteilt oder abwesend ist. Wer an dem Tag nichts hat, steht als Name
 * zum Antippen darunter - ein Tipp legt Schicht oder Abwesenheit an.
 * Dieselben Daten und Dialoge wie das Raster.
 */
export function WeekAgenda({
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
  const days = new Map(calendar.days.map((d) => [d.date, d]))
  const [chosen, setChosen] = React.useState<string | null>(null)
  const selected =
    chosen && dates.includes(chosen)
      ? chosen
      : initialAgendaDay(dates, days, calendar.today)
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
  const showBesetzung = area === 'alle' || area === 'verkauf'
  const day = days.get(selected)
  const info = showBesetzung
    ? besetzungOfDay(day, anyVerkaufShifts, names)
    : null
  const closedName = day ? closedDayLabel(day) : null
  const specialName = day ? specialDayLabel(day) : null
  const opening = day ? openingHoursText(day) : null
  // Geschlossener Tag ohne jeden Eintrag: nur auf Wunsch die Namen zum Anlegen.
  const [addOnClosed, setAddOnClosed] = React.useState(false)
  const closedEmpty =
    day?.closed === true &&
    !shown.some((employee) => {
      const entries = cells.get(cellKey(employee.id, selected))
      return (entries?.shifts.length ?? 0) + (entries?.absences.length ?? 0) > 0
    })

  return (
    <Box
      data-testid="week-agenda"
      sx={{ position: 'relative', borderTop: 1, borderColor: 'divider' }}
    >
      {loading && (
        <LinearProgress
          aria-label="Woche wird geladen"
          sx={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 4 }}
        />
      )}
      <ToggleButtonGroup
        exclusive
        value={selected}
        onChange={(_, value: string | null) => {
          if (!value) return
          setChosen(value)
          setAddOnClosed(false)
        }}
        aria-label="Tag"
        sx={{
          display: 'grid',
          gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
          gap: 0.5,
          px: 1,
          py: 1,
          '& .MuiToggleButtonGroup-grouped': {
            m: 0,
            border: 1,
            borderColor: 'divider',
            borderRadius: 1,
          },
        }}
      >
        {dates.map((date, index) => {
          const d = days.get(date)
          const warnings = showBesetzung
            ? besetzungOfDay(d, anyVerkaufShifts, names)?.warnings ?? []
            : []
          const problems = warnings.length
          const hasGap = warnings.some((note) => note.kind === 'gap')
          const isToday = date === calendar.today
          return (
            <ToggleButton
              key={date}
              value={date}
              aria-label={`${formatDateWithWeekday(date)}${
                isToday ? ', heute' : ''
              }${d?.closed ? `, ${closedDayLabel(d)}` : ''}${
                hasGap
                  ? ', Besetzung mit Lücke'
                  : problems > 0
                  ? ', Pause offen'
                  : ''
              }`}
              data-testid={`agenda-day-${date}`}
              sx={{
                flexDirection: 'column',
                gap: 0,
                px: 0,
                py: 0.5,
                minWidth: 0,
                minHeight: 52,
                textTransform: 'none',
                lineHeight: 1.2,
                color: d?.closed ? 'text.secondary' : 'text.primary',
                bgcolor: d?.closed ? 'action.hover' : undefined,
                '&.Mui-selected, &.Mui-selected:hover': {
                  bgcolor: 'primary.main',
                  color: 'primary.contrastText',
                },
              }}
            >
              <Box component="span" sx={{ typography: 'caption' }}>
                {WEEKDAY_LETTERS[index]}
              </Box>
              <Box
                component="span"
                sx={{
                  fontWeight: 700,
                  fontSize: '1rem',
                  fontVariantNumeric: 'tabular-nums',
                  textDecoration: isToday ? 'underline' : 'none',
                  textUnderlineOffset: 3,
                }}
              >
                {Number(date.slice(8, 10))}
              </Box>
              <Box
                component="span"
                aria-hidden
                sx={{
                  width: 6,
                  height: 6,
                  mt: 0.25,
                  borderRadius: '50%',
                  bgcolor: problems > 0 ? 'error.main' : 'transparent',
                  // auf dem gewählten (farbigen) Tag mit hellem Rand sichtbar
                  '.Mui-selected > &': {
                    outline: problems > 0 ? '2px solid' : 'none',
                    outlineColor: 'primary.contrastText',
                  },
                }}
              />
            </ToggleButton>
          )
        })}
      </ToggleButtonGroup>

      <Box sx={{ px: 2, pb: 2 }} data-testid={`agenda-${selected}`}>
        <Typography
          component="h3"
          variant="subtitle1"
          sx={{ fontWeight: 600 }}
          aria-live="polite"
        >
          {formatDateWithWeekday(selected)}
          {selected === calendar.today ? ' · heute' : ''}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {[
            closedName,
            specialName,
            day?.halfDayName && !day.closed
              ? `${day.halfDayName} (halber Tag)`
              : null,
            opening ? `geöffnet ${opening}` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Typography>

        {info && (
          <Box
            data-testid="agenda-besetzung"
            sx={{
              mt: 1.5,
              p: 1.5,
              borderRadius: 1,
              border: 1,
              borderColor: info.warnings.length ? 'error.main' : 'divider',
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                Besetzung Verkauf
                <InfoButton info="pausenabdeckung" />
              </Typography>
              <Box sx={{ ml: 'auto' }}>
                {info.status
                  .filter((status) => status.tone !== 'error')
                  .map((status) => (
                    <StatusLabel key={status.key} status={status} />
                  ))}
              </Box>
            </Box>
            {info.besetzung && (
              <Box sx={{ mt: 1 }}>
                <BesetzungBar besetzung={info.besetzung} />
              </Box>
            )}
            <NoteLines notes={info.warnings} />
            <NoteLines notes={info.details} />
          </Box>
        )}

        {groups.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
            Keine Mitarbeiter in diesem Bereich.
          </Typography>
        ) : (
          groups.map((group) => {
            const busy = group.employees.filter((employee) => {
              const entries = cells.get(cellKey(employee.id, selected))
              return (
                (entries?.shifts.length ?? 0) +
                  (entries?.absences.length ?? 0) >
                0
              )
            })
            const free = group.employees.filter((e) => !busy.includes(e))
            return (
              <Box
                key={group.area}
                component="section"
                aria-label={group.label}
                sx={{ mt: 2 }}
              >
                <Typography
                  variant="subtitle2"
                  component="h4"
                  sx={{
                    fontWeight: 600,
                    pb: 0.5,
                    borderBottom: 1,
                    borderColor: 'divider',
                  }}
                >
                  {group.label}
                </Typography>
                {busy.map((employee) => {
                  const entries = cells.get(cellKey(employee.id, selected))
                  const canAdd =
                    addActions(employee, selected, entries).length > 0
                  return (
                    <Box
                      key={employee.id}
                      data-testid={`agenda-row-${employee.id}`}
                      sx={{
                        display: 'grid',
                        gridTemplateColumns:
                          'minmax(0, 1fr) minmax(0, 1.1fr) auto',
                        alignItems: 'start',
                        columnGap: 1,
                        py: 1,
                        borderBottom: 1,
                        borderColor: 'divider',
                      }}
                    >
                      <Box sx={{ minWidth: 0 }}>
                        <Box
                          sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
                        >
                          <ColorDot color={employee.color} />
                          <Box
                            component={Link}
                            href={profileHref(employee.id)}
                            sx={{
                              typography: 'body2',
                              fontWeight: 600,
                              color: 'text.primary',
                              overflowWrap: 'anywhere',
                              [TOUCH_MEDIA]: {
                                minHeight: 44,
                                display: 'flex',
                                alignItems: 'center',
                              },
                            }}
                          >
                            {employee.displayName}
                          </Box>
                        </Box>
                        <PhoneHours
                          employeeId={employee.id}
                          hours={hours.get(employee.id)}
                          display="block"
                          onOpen={() => onOpenHours(employee.id)}
                          openLabel={`Stunden von ${employee.displayName}: Details`}
                        />
                      </Box>
                      <Box
                        sx={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 0.5,
                        }}
                      >
                        {(entries?.absences ?? []).map((absence) => (
                          <AbsenceBar
                            key={absence.id}
                            absence={absence}
                            onClick={() =>
                              onAbsence(employee, absence, selected)
                            }
                          />
                        ))}
                        {(entries?.shifts ?? []).map((shift) => (
                          <ShiftBlock
                            key={shift.id}
                            shift={shift}
                            color={employee.color}
                            onClick={() => onShift(employee, shift)}
                          />
                        ))}
                      </Box>
                      {canAdd ? (
                        <IconButton
                          aria-label={addLabel(employee, selected)}
                          onClick={(e) =>
                            onAdd(e.currentTarget, employee, selected, entries)
                          }
                        >
                          <AddIcon />
                        </IconButton>
                      ) : (
                        <Box sx={{ width: 44 }} />
                      )}
                    </Box>
                  )
                })}
                {free.length > 0 && closedEmpty && !addOnClosed && (
                  <Box sx={{ pt: 1 }}>
                    <Button
                      size="small"
                      startIcon={<AddIcon />}
                      onClick={() => setAddOnClosed(true)}
                      sx={{ textTransform: 'none' }}
                    >
                      Trotzdem eintragen
                    </Button>
                  </Box>
                )}
                {free.length > 0 && (!closedEmpty || addOnClosed) && (
                  <Box data-testid={`agenda-free-${group.area}`} sx={{ pt: 1 }}>
                    <Typography variant="caption" color="text.secondary">
                      {busy.length === 0
                        ? 'Niemand eingeteilt. Name antippen zum Anlegen:'
                        : 'Ohne Eintrag - Name antippen zum Anlegen:'}
                    </Typography>
                    <Box
                      sx={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 0.5,
                        mt: 0.5,
                      }}
                    >
                      {free.map((employee) => (
                        <Button
                          key={employee.id}
                          size="small"
                          variant="outlined"
                          color="inherit"
                          startIcon={<AddIcon />}
                          aria-label={addLabel(employee, selected)}
                          onClick={(e) =>
                            onAdd(
                              e.currentTarget,
                              employee,
                              selected,
                              cells.get(cellKey(employee.id, selected))
                            )
                          }
                          sx={{
                            textTransform: 'none',
                            borderColor: 'divider',
                            fontWeight: 400,
                          }}
                        >
                          {names.get(employee.id) ?? employee.displayName}
                        </Button>
                      ))}
                    </Box>
                  </Box>
                )}
              </Box>
            )
          })
        )}
      </Box>
    </Box>
  )
}
