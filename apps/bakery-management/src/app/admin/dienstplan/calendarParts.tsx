'use client'
import React from 'react'
import Link from 'next/link'
import {
  Box,
  ButtonBase,
  Chip,
  TableCell,
  TableRow,
  Typography,
} from '@mui/material'
import { WarningAmber as WarningIcon } from '@mui/icons-material'
import type { Theme } from '@mui/material/styles'
import {
  ABSENCE_TYPES,
  ABSENCE_TYPE_LABELS,
  type AbsenceType,
  type Employee,
  type PlannedHours,
} from '../../../lib/dienstplanApi'
import { hoursFigures } from '../../../lib/dienstplanCalendar'
import { ColorDot } from './mitarbeiter/EmployeeDialog'
import { profileHref } from './mitarbeiter/MitarbeiterClient'
import { TOUCH_MEDIA } from '../../../lib/muiTheme'

/**
 * Bausteine, die Woche, Monat und Jahr des Dienstplans teilen: Farben der
 * Abwesenheiten, die stehenbleibende Namensspalte und die Legende.
 */

/** Farbe je Abwesenheitsart (Palette, damit Hell/Dunkel stimmen). */
export const ABSENCE_COLORS: Record<
  AbsenceType,
  'info' | 'success' | 'warning'
> = {
  urlaub: 'info',
  frei: 'success',
  abwesend: 'warning',
}

/** Kürzel je Art in den schmalen Tageszellen der Monatsansicht. */
export const ABSENCE_LETTERS: Record<AbsenceType, string> = {
  urlaub: 'U',
  frei: 'F',
  abwesend: 'A',
}

export function BreakWarningLabel({ compact = false }: { compact?: boolean }) {
  return (
    <Box
      component="span"
      aria-hidden
      sx={{
        display: 'flex',
        flexDirection: compact ? 'column' : 'row',
        alignItems: 'center',
        gap: compact ? 0.25 : 0.5,
        fontSize: compact ? '0.625rem' : '0.75rem',
        lineHeight: 1.15,
        fontWeight: 600,
      }}
    >
      <WarningIcon sx={{ fontSize: '0.875rem', flexShrink: 0 }} />
      <span>Pause zu kurz</span>
    </Box>
  )
}

/**
 * Breite der Namensspalte (px): Handy schmaler, damit daneben noch etwas
 * vom Raster sichtbar ist.
 */
export const NAME_COLUMN_WIDTH = { xs: 116, sm: 170 } as const
export const PLAN_NAME_COLUMN_WIDTH = {
  ...NAME_COLUMN_WIDTH,
  md: 180,
  lg: 190,
} as const

/** MUI-Schleier für Elevation 1 im Dunkelmodus (`getOverlayAlpha(1)`). */
const PAPER_OVERLAY = 'rgba(255, 255, 255, 0.051)'

/**
 * Stehenbleibende Namensspalte. Sie braucht einen deckenden Grund; im
 * Dunkelmodus legt MUI über `Paper` (Elevation 1, die Fläche von
 * `PageSection`) einen hellen Schleier - den bekommt die Zelle auch, sonst
 * wäre sie dunkler als das Raster daneben.
 */
export function stickyName(theme: Theme) {
  return {
    position: 'sticky',
    left: 0,
    zIndex: 2,
    verticalAlign: 'top',
    bgcolor: 'background.paper',
    backgroundImage:
      theme.palette.mode === 'dark'
        ? `linear-gradient(${PAPER_OVERLAY}, ${PAPER_OVERLAY})`
        : 'none',
  } as const
}

/**
 * Zeilenkopf einer Person: Farbpunkt, Name als Link aufs Profil; `extra`
 * steht darunter (Jahr: der Rest am Handy).
 */
export function EmployeeNameCell({
  employee,
  extra,
  wrapName = false,
}: {
  employee: Employee
  extra?: React.ReactNode
  wrapName?: boolean
}) {
  return (
    <TableCell
      component="th"
      scope="row"
      sx={(theme) => ({
        ...stickyName(theme),
        px: wrapName ? 1 : undefined,
      })}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
        <ColorDot color={employee.color} />
        <Box
          component={Link}
          href={profileHref(employee.id)}
          sx={{
            typography: 'body2',
            color: 'text.primary',
            fontWeight: 600,
            ...(wrapName
              ? {
                  display: 'flex',
                  alignItems: 'center',
                  minWidth: 0,
                  lineHeight: 1.3,
                  overflowWrap: 'anywhere',
                  [TOUCH_MEDIA]: { minHeight: 44 },
                }
              : {
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  [TOUCH_MEDIA]: { minHeight: 44, lineHeight: '44px' },
                }),
          }}
        >
          {employee.displayName}
        </Box>
      </Box>
      {!employee.active && (
        <Chip
          size="small"
          variant="outlined"
          label="ausgeschieden"
          sx={{ mt: 0.5 }}
        />
      )}
      {extra}
    </TableCell>
  )
}

/** Gruppenzeile eines Bereichs („Verkauf (2)“), bleibt links stehen. */
export function AreaGroupRow({
  label,
  count,
  colSpan,
}: {
  label: string
  count: number
  colSpan: number
}) {
  return (
    <TableRow>
      <TableCell
        component="th"
        scope="rowgroup"
        colSpan={colSpan}
        sx={{
          typography: 'subtitle2',
          fontWeight: 600,
          py: 0.75,
          bgcolor: 'action.hover',
        }}
      >
        <Box
          component="span"
          sx={{ position: 'sticky', left: 8, display: 'inline-block' }}
        >
          {label} ({count})
        </Box>
      </TableCell>
    </TableRow>
  )
}

/**
 * Legende der Abwesenheiten (Farbe ist nie der einzige Träger: Kürzel,
 * Name und gestrichelt/gefüllt stehen dabei).
 */
export function AbsenceLegend({ letters = false }: { letters?: boolean }) {
  return (
    <Box
      data-testid="absence-legend"
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 1.5,
        px: { xs: 2, md: 3 },
        py: 1.5,
        borderTop: 1,
        borderColor: 'divider',
      }}
    >
      {ABSENCE_TYPES.map((type) => (
        <LegendItem
          key={type}
          type={type}
          planned={false}
          text={`${letters ? `${ABSENCE_LETTERS[type]} = ` : ''}${
            ABSENCE_TYPE_LABELS[type]
          }`}
        />
      ))}
      <LegendItem type="urlaub" planned text="gestrichelt = geplant" />
    </Box>
  )
}

function LegendItem({
  type,
  planned,
  text,
}: {
  type: AbsenceType
  planned: boolean
  text: string
}) {
  const color = ABSENCE_COLORS[type]
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
      <Box
        aria-hidden
        sx={{
          width: 20,
          height: 12,
          borderRadius: 0.5,
          border: 2,
          borderStyle: planned ? 'dashed' : 'solid',
          borderColor: `${color}.main`,
          bgcolor: planned ? 'transparent' : `${color}.main`,
        }}
      />
      <Typography variant="caption">{text}</Typography>
    </Box>
  )
}

/**
 * Breite der Stundenspalte (px) in Woche und Monat - ganz rechts, damit das
 * Raster vorne bleibt; ist das Raster zu schmal dafür (Tablet, Handy), stehen
 * die Stunden unter dem Namen (`PhoneHours`).
 */
export const HOURS_COLUMN_WIDTH = 100

/** Kopf der Stundenspalte. */
export function HoursHeaderCell({
  periodLabel,
  sx,
}: {
  periodLabel: string
  sx?: object
}) {
  return (
    <TableCell
      data-testid="hours-header"
      sx={{ verticalAlign: 'top', width: HOURS_COLUMN_WIDTH, px: 1, ...sx }}
    >
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        Stunden
      </Typography>
      <Typography variant="caption" color="text.secondary" display="block">
        <Box component="span" sx={visuallyHidden}>
          {periodLabel}:{' '}
        </Box>
        Plan / Soll
      </Typography>
    </TableCell>
  )
}

/** Farbe der Differenz Plan − Soll: zu wenig geplant, zu viel, genau. */
const SIGN_COLOR = {
  minus: 'warning.main',
  plus: 'info.main',
  zero: 'text.secondary',
} as const

/**
 * Plan / Soll und darunter die Differenz als knappe Zahlen (TASK-092):
 * „32:30 / 38:00“, „−5:30“ farbig. Sichtbar nur die Zahlen, für
 * Screenreader der volle Satz („Plan 32:30 h · Soll 38:00 h · −5:30 h“).
 * `inline`: alles in einer Zeile (unter dem Namen).
 */
export function HoursFigures({
  hours,
  inline = false,
  id,
}: {
  hours: PlannedHours
  inline?: boolean
  id?: string
}) {
  const f = hoursFigures(hours)
  return (
    <Box
      component="span"
      sx={{
        display: 'block',
        typography: 'caption',
        lineHeight: 1.35,
        fontVariantNumeric: 'tabular-nums',
        whiteSpace: inline ? 'normal' : 'nowrap',
      }}
    >
      <Box component="span" id={id} sx={visuallyHidden}>
        {f.spoken}
      </Box>
      <Box component="span" aria-hidden>
        <Box component="span" sx={{ fontWeight: 600, color: 'text.primary' }}>
          {f.plan}
        </Box>
        {f.target !== null && (
          <Box component="span" sx={{ color: 'text.secondary' }}>
            {' / '}
            {f.target}
          </Box>
        )}
        {f.diff && (
          <Box
            component="span"
            data-sign={f.sign}
            sx={{
              display: inline ? 'inline' : 'block',
              ml: inline ? 0.75 : 0,
              fontWeight: 700,
              color: f.sign ? SIGN_COLOR[f.sign] : 'text.secondary',
            }}
          >
            {f.diff}
          </Box>
        )}
        {f.note && (
          <Box
            component="span"
            sx={{
              display: 'block',
              color: 'text.secondary',
              whiteSpace: 'normal',
            }}
          >
            {f.note}
          </Box>
        )}
      </Box>
    </Box>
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
 * Plan, Soll und Differenz aus der Kalenderantwort. Die Details stehen in
 * der Schublade, die sich beim Antippen öffnet.
 */
export function HoursCell({
  employeeId,
  hours,
  onOpen,
  openLabel,
  sx,
}: {
  employeeId: number
  hours: PlannedHours | undefined
  onOpen: () => void
  openLabel: string
  sx?: object
}) {
  const summaryId = React.useId()
  if (!hours) {
    return (
      <TableCell data-testid={`hours-${employeeId}`} sx={sx}>
        –
      </TableCell>
    )
  }
  return (
    <TableCell
      data-testid={`hours-${employeeId}`}
      sx={{ verticalAlign: 'top', p: 0.5, ...sx }}
    >
      <ButtonBase
        onClick={onOpen}
        aria-label={openLabel}
        aria-describedby={summaryId}
        sx={{
          display: 'block',
          width: '100%',
          textAlign: 'left',
          borderRadius: 1,
          px: 0.5,
          py: 0.25,
          [TOUCH_MEDIA]: { minHeight: 44 },
          '&:hover, &:focus-visible': { bgcolor: 'action.hover' },
        }}
      >
        <HoursFigures hours={hours} id={summaryId} />
      </ButtonBase>
    </TableCell>
  )
}

/**
 * Unter dem Namen, wenn die Stundenspalte keinen Platz hat: Plan / Soll und
 * Differenz in einer Zeile. Mit `onOpen` als Knopf zur Schublade (Woche),
 * sonst nur Text. `display` steuert, ab wann es verschwindet (Monat: am
 * Handy, darüber steht die Spalte).
 */
export function PhoneHours({
  employeeId,
  hours,
  onOpen,
  openLabel,
  display = { xs: 'block', sm: 'none' },
}: {
  employeeId: number
  hours: PlannedHours | undefined
  onOpen?: () => void
  openLabel?: string
  display?: object | string
}) {
  const summaryId = React.useId()
  if (!hours) return null
  const figures = <HoursFigures hours={hours} inline id={summaryId} />
  return (
    <Box data-testid={`phone-hours-${employeeId}`} sx={{ display, mt: 0.25 }}>
      {onOpen ? (
        <ButtonBase
          onClick={onOpen}
          aria-label={openLabel}
          aria-describedby={summaryId}
          sx={{
            display: 'block',
            textAlign: 'left',
            borderRadius: 1,
            px: 0.5,
            mx: -0.5,
            py: 0.25,
            [TOUCH_MEDIA]: { minHeight: 44 },
            '&:hover, &:focus-visible': { bgcolor: 'action.hover' },
          }}
        >
          {figures}
        </ButtonBase>
      ) : (
        figures
      )}
    </Box>
  )
}
