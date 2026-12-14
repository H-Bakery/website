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
import { hoursTexts } from '../../../lib/dienstplanCalendar'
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
 * Raster vorne bleibt; am Handy steht die Differenz zusätzlich unter dem
 * Namen (`PhoneHours`).
 */
export const HOURS_COLUMN_WIDTH = 96

/** Kopf der Stundenspalte. */
export function HoursHeaderCell({ periodLabel }: { periodLabel: string }) {
  return (
    <TableCell
      data-testid="hours-header"
      sx={{ verticalAlign: 'top', width: HOURS_COLUMN_WIDTH, px: 1 }}
    >
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        Stunden
      </Typography>
      <Typography variant="caption" color="text.secondary" display="block">
        {periodLabel} · Plan / Soll
      </Typography>
    </TableCell>
  )
}

/**
 * Plan, Soll und Differenz aus der Kalenderantwort. Die Details stehen in
 * der Schublade, die sich beim Antippen öffnet.
 */
export function HoursCell({
  employeeId,
  hours,
  onOpen,
  openLabel,
}: {
  employeeId: number
  hours: PlannedHours | undefined
  onOpen: () => void
  openLabel: string
}) {
  const summaryId = React.useId()
  if (!hours) {
    return <TableCell data-testid={`hours-${employeeId}`}>–</TableCell>
  }
  const t = hoursTexts(hours)
  return (
    <TableCell
      data-testid={`hours-${employeeId}`}
      sx={{ verticalAlign: 'top', p: 0.5, fontVariantNumeric: 'tabular-nums' }}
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
        <Box component="span" id={summaryId}>
          <Typography variant="caption" display="block">
            Plan {t.plan}
          </Typography>
          <Typography variant="caption" display="block" color="text.secondary">
            Soll {t.target}
          </Typography>
          {t.diff && (
            <Typography
              variant="caption"
              display="block"
              data-sign={t.sign}
              aria-label={`Plan − Soll ${t.diff}`}
              sx={{ fontWeight: 600 }}
            >
              {t.diff}
            </Typography>
          )}
        </Box>
      </ButtonBase>
    </TableCell>
  )
}

/** Am Handy (unter `sm`) Plan und Differenz unter dem Namen. */
export function PhoneHours({
  employeeId,
  hours,
}: {
  employeeId: number
  hours: PlannedHours | undefined
}) {
  if (!hours) return null
  const t = hoursTexts(hours)
  return (
    <Typography
      variant="caption"
      color="text.secondary"
      data-testid={`phone-hours-${employeeId}`}
      sx={{ display: { xs: 'block', sm: 'none' }, lineHeight: 1.25 }}
    >
      Plan {t.plan}
      {t.diff ? ` · ${t.diff}` : hours.unpaid ? '' : ' · Soll offen'}
    </Typography>
  )
}
