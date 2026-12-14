'use client'
import React from 'react'
import { Box, ButtonBase, Typography } from '@mui/material'
import {
  Check as CoveredIcon,
  WarningAmber as GapIcon,
} from '@mui/icons-material'
import {
  ABSENCE_STATUS_LABELS,
  ABSENCE_TYPE_LABELS,
  formatAbsenceRange,
  formatDateWithWeekday,
  formatMinutes,
  formatShiftTimes,
  type Absence,
  type Besetzung,
  type CalendarDay,
  type Employee,
  type Shift,
} from '../../../lib/dienstplanApi'
import {
  besetzungLines,
  cellKey,
  staffingText,
  type CellEntries,
} from '../../../lib/dienstplanCalendar'
import { TOUCH_MEDIA } from '../../../lib/muiTheme'
import {
  ABSENCE_COLORS,
  BreakWarningLabel,
  visuallyHidden,
} from './calendarParts'

/**
 * Bausteine der Woche, die das Raster (`WeekView`) und die Tagesansicht am
 * Handy (`WeekAgenda`) teilen: was sich in einer Zelle anlegen lässt,
 * Schicht- und Abwesenheitsblöcke, die Besetzung des Verkaufs als kurzer
 * Status und als voller Text.
 */

export type DialogState =
  | { kind: 'shift'; employee: Employee; date: string; shift: Shift | null }
  | {
      kind: 'absence'
      employee: Employee
      date: string
      absence: Absence | null
    }
  | null

/** Ein Punkt im Menü einer Zelle: öffnet einen Dialog. */
export interface CellAction {
  label: string
  dialog: NonNullable<DialogState>
}

/** Neu anlegen an einem Tag einer Person (Menü oder gleich der Dialog). */
export type OnAdd = (
  anchor: HTMLElement,
  employee: Employee,
  date: string,
  entries: CellEntries | undefined
) => void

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
export function addActions(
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

/** Beschriftung des Plus einer Zelle (gleich in Raster und Tagesansicht). */
export function addLabel(employee: Employee, date: string): string {
  return `Eintrag für ${employee.displayName} am ${formatDateWithWeekday(
    date
  )} anlegen`
}

/** Hat die Person in der Woche irgendeinen Eintrag (Schicht oder Abwesenheit)? */
export function hasEntries(
  employeeId: number,
  dates: readonly string[],
  cells: ReadonlyMap<string, CellEntries>
): boolean {
  return dates.some((date) => {
    const entries = cells.get(cellKey(employeeId, date))
    return (
      (entries?.shifts.length ?? 0) > 0 || (entries?.absences.length ?? 0) > 0
    )
  })
}

export { visuallyHidden }

/** Im Druck wieder sichtbar (der volle Text ersetzt dort den kurzen Status). */
export const visuallyHiddenOnScreen = {
  '@media screen': visuallyHidden,
} as const

/**
 * Einträge der Woche sind am Schreibtisch kompakt; auf Touch-Geräten sind
 * sie der einzige Weg zum Bearbeiten und bekommen 44 px (Layout-Kit).
 */
const ENTRY_TOUCH = { minHeight: 44 } as const

/** Abwesenheit als Balken: genehmigt gefüllt, geplant gestrichelt. */
export function AbsenceBar({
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
export function ShiftBlock({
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
        fontVariantNumeric: 'tabular-nums',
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

/** Zeitstrahl der Besetzung (aria-hidden; der Text trägt alles). */
export function BesetzungBar({ besetzung }: { besetzung: Besetzung }) {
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

/** Eine Zeile der Besetzung eines Tags als voller Text. */
export interface BesetzungNote {
  key: string
  kind: 'gap' | 'pause' | 'pause-outside' | 'segment' | 'pause-covered'
  text: string
}

/** Kurzer Status eines Tags („besetzt“, „Lücke“, „Pause offen“). */
export interface BesetzungStatus {
  key: string
  tone: 'ok' | 'neutral' | 'error'
  label: string
}

/**
 * Die Besetzung des Verkaufs an einem Tag, einmal kurz (für die schmale
 * Spalte der Woche) und einmal als voller Text (Hinweis beim Zeigen, Druck,
 * Tagesansicht am Handy). Gerechnet hat die API; hier wird nur beschriftet.
 * `null` an geschlossenen Tagen (der Kopf nennt Ruhetag oder Feiertag).
 */
export function besetzungOfDay(
  day: CalendarDay | undefined,
  anyVerkaufShifts: boolean,
  names: ReadonlyMap<number, string>
): {
  headline: string | null
  besetzung: Besetzung | null
  status: BesetzungStatus[]
  warnings: BesetzungNote[]
  details: BesetzungNote[]
} | null {
  if (!day || day.closed) return null
  const headline = staffingText(day, anyVerkaufShifts)
  const besetzung = anyVerkaufShifts ? day.besetzung : null
  const lines = besetzung ? besetzungLines(besetzung, names) : []
  const pauses = besetzung?.breakCover ?? []
  const name = (id: number) => names.get(id) ?? `#${id}`

  const gaps: BesetzungNote[] = lines
    .filter((line) => line.kind === 'gap')
    .map((line) => ({ key: `gap-${line.from}`, kind: 'gap', text: line.text }))
  const openPauses: BesetzungNote[] = pauses
    .filter((pause) => !pause.covered && !pause.outsideOpeningHours)
    .map(({ employeeId, window }, index) => ({
      key: `pause-${employeeId}-${window?.from ?? `leer-${index}`}`,
      kind: 'pause',
      text: `Pause von ${name(employeeId)}${
        window ? ' nicht abgedeckt' : ': mehr als 12 h Arbeit, so nicht planbar'
      }`,
    }))
  const outside: BesetzungNote[] = pauses
    .filter((pause) => pause.outsideOpeningHours)
    .map(({ employeeId, window }, index) => ({
      key: `outside-${employeeId}-${window?.from ?? index}`,
      kind: 'pause-outside',
      text: `Pause von ${name(
        employeeId
      )}: Pause außerhalb der Öffnungszeit möglich`,
    }))
  const segments: BesetzungNote[] = lines
    .filter((line) => line.kind === 'segment')
    .map((line) => ({
      key: `seg-${line.from}`,
      kind: 'segment',
      text: line.text,
    }))
  const covered: BesetzungNote[] = pauses
    .filter((pause) => pause.covered && !pause.outsideOpeningHours)
    .map(({ employeeId, window, coveredBy }) => ({
      key: `covered-${employeeId}-${window?.from}`,
      kind: 'pause-covered',
      text: `Pause von ${name(employeeId)}: ${coveredBy
        .map(
          (person) => `${name(person.employeeId)} ${person.from}-${person.to}`
        )
        .join(', ')}`,
    }))

  const status: BesetzungStatus[] = []
  if (gaps.length > 0) {
    status.push({
      key: 'gap',
      tone: 'error',
      label: gaps.length === 1 ? 'Lücke' : `${gaps.length} Lücken`,
    })
  }
  if (openPauses.length > 0) {
    status.push({
      key: 'pause',
      tone: 'error',
      label:
        openPauses.length === 1
          ? 'Pause offen'
          : `${openPauses.length} Pausen offen`,
    })
  }
  if (status.length === 0 && headline) {
    status.push(
      besetzung?.covered
        ? { key: 'ok', tone: 'ok', label: 'besetzt' }
        : !besetzung && anyVerkaufShifts
        ? {
            key: 'count',
            tone: 'neutral',
            label: `${day.verkaufBesetzt} im Verkauf`,
          }
        : { key: 'none', tone: 'neutral', label: headline }
    )
  }
  return {
    headline,
    besetzung,
    status,
    warnings: [...gaps, ...openPauses],
    details: [...outside, ...segments, ...covered],
  }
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
        color: status.tone === 'error' ? 'error.main' : 'text.secondary',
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
