'use client'

import {
  Alert,
  Box,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material'
import {
  formatCents,
  type MinijobYearForecast as Forecast,
} from '../../../lib/dienstplanApi'
import { MONTH_NAMES } from '../../../lib/dienstplanCalendar'
import { InfoButton } from './HoursInfo'

const sourceLabels = {
  'ist-plan': 'Plan (vergangen)',
  plan: 'Plan',
  vertrag: 'nach Vertrag',
}

const openReasonLabels = {
  'no-contract': 'Vertragsstand fehlt',
  'no-shifts': 'keine Schichten geplant',
}

export function MinijobYearForecast({
  forecast,
  name,
  defaultOpen,
}: {
  forecast: Forecast
  name?: string
  defaultOpen?: boolean
}) {
  const { year, months, totalCents, limitCents, otherMinijobTotalCents } =
    forecast
  const earnings = totalCents === null ? 'offen' : formatCents(totalCents)
  const summary =
    limitCents === null
      ? `${earnings} (Prognose) · Grenze nicht hinterlegt`
      : `${earnings} von ${formatCents(limitCents)} (Prognose)`
  const otherMissing = months.some((month) => month.otherMinijobCents === null)
  return (
    <Box
      sx={{ display: 'grid', gap: 1, gridTemplateColumns: 'minmax(0, 1fr)' }}
    >
      <Typography component="h3" variant="subtitle2">
        {name && `${name} · `}Minijob-Grenze im Jahr {year}
        <InfoButton info="minijobJahr" />
      </Typography>
      <Typography variant="body2">{summary}</Typography>
      <Typography variant="body2" color="text.secondary">
        Davon anderer Minijob{' '}
        {otherMinijobTotalCents === null
          ? 'offen'
          : formatCents(otherMinijobTotalCents)}
        {otherMissing && ' · weitere Beschäftigung nicht durchgehend angegeben'}
      </Typography>
      {(forecast.overLimit || forecast.monthsOver > 2) && (
        <Alert severity="warning">
          {forecast.overLimit && <Box>Über der Minijob-Jahresgrenze.</Box>}
          {forecast.monthsOver > 2 && (
            <Box>
              Mehr als zwei Monate über der Monatsgrenze. Bitte mit dem
              Steuerberater klären.
            </Box>
          )}
        </Alert>
      )}
      <Box component="details" open={defaultOpen}>
        <Box
          component="summary"
          sx={{
            cursor: 'pointer',
            color: 'primary.main',
            typography: 'body2',
            alignContent: 'center',
            minHeight: 44,
          }}
        >
          Monatswerte{name && ` für ${name}`}
        </Box>
        <TableContainer>
          <Table
            size="small"
            aria-label={`Minijob-Monatswerte ${year}${
              name ? ` für ${name}` : ''
            }`}
          >
            <TableHead>
              <TableRow>
                <TableCell>Monat</TableCell>
                <TableCell>Quelle</TableCell>
                <TableCell align="right">Verdienst</TableCell>
                <TableCell align="right">Davon anderer Minijob</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {months.map((month) => (
                <TableRow key={month.month}>
                  <TableCell component="th" scope="row">
                    {MONTH_NAMES[Number(month.month.slice(5, 7)) - 1]}
                  </TableCell>
                  <TableCell>{sourceLabels[month.source]}</TableCell>
                  <TableCell align="right">
                    {month.earningsCents === null
                      ? 'offen'
                      : formatCents(month.earningsCents)}
                    {month.openReason && (
                      <Typography variant="caption" component="div">
                        {openReasonLabels[month.openReason]}
                      </Typography>
                    )}
                    {month.status === 'over' && (
                      <Typography variant="caption" component="div">
                        über der Monatsgrenze
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right">
                    {month.otherMinijobCents === null
                      ? 'offen'
                      : formatCents(month.otherMinijobCents)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Box>
    </Box>
  )
}
