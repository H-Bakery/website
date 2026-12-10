'use client'

import React, { useEffect, useId, useState } from 'react'
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material'
import ExpandMore from '@mui/icons-material/ExpandMore'
import WarningAmber from '@mui/icons-material/WarningAmber'
import {
  formatCents,
  formatDateDe,
  formatMinutes,
  formatSignedMinutes,
} from '../../../../lib/dienstplanApi'
import type { AreaFilter } from '../../../../lib/dienstplanCalendar'
import { PLAN_IST_TEXT as copy } from '../../../../lib/dienstplanInfo'
import {
  fetchPlanIstDetail,
  fetchPlanIstMonth,
  type PlanIstDetail,
  type PlanIstMonth,
  type PlanIstPerson,
} from './planIstApi'

const metrics = [
  'workedMinutes',
  'nightMinutes',
  'sundayMinutes',
  'holidayMinutes',
  'grossCents',
] as const
type Load<T> = { value: T | null; failed: boolean }

function useComparison<T>(load: () => Promise<T>) {
  const [state, setState] = useState<Load<T>>({ value: null, failed: false })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    load().then(
      (value) => {
        if (active) setState({ value, failed: false })
      },
      () => {
        if (active) setState({ value: null, failed: true })
      }
    )
    return () => {
      active = false
    }
  }, [load, attempt])
  return {
    ...state,
    retry: () => {
      setState({ value: null, failed: false })
      setAttempt((value) => value + 1)
    },
  }
}

function Loading({ failed, retry }: { failed: boolean; retry: () => void }) {
  return failed ? (
    <Alert
      severity="error"
      action={
        <Button color="inherit" sx={{ minHeight: 44 }} onClick={retry}>
          {copy.retry}
        </Button>
      }
    >
      {copy.loadError}
    </Alert>
  ) : (
    <Typography role="status" variant="body2" color="text.secondary">
      {copy.loading}
    </Typography>
  )
}

function PersonDetail({
  month,
  employeeId,
}: {
  month: string
  employeeId: number
}) {
  const load = React.useCallback(
    () => fetchPlanIstDetail(month, employeeId),
    [month, employeeId]
  )
  const state = useComparison<PlanIstDetail>(load)
  const detail = state.value
  if (!detail) return <Loading {...state} />
  const control = detail.full.zeiterfassungControl
  const absence = detail.ist.minutes?.absence
  return (
    <Stack spacing={2}>
      {absence && (
        <Stack direction="row" useFlexGap flexWrap="wrap" spacing={2}>
          {(Object.keys(copy.absence) as (keyof typeof copy.absence)[]).map(
            (key) => (
              <Typography key={key} variant="body2">
                {copy.absence[key]} · {formatMinutes(Math.round(absence[key]))}
              </Typography>
            )
          )}
        </Stack>
      )}
      {(['target', 'balance'] as const).map((key) => {
        const difference = control?.[key]
        return (
          difference && (
            <Typography key={key} variant="body2">
              {copy[key]} ·{' '}
              {copy.deviation(
                formatSignedMinutes(Math.round(difference.verwaltung)),
                formatSignedMinutes(Math.round(difference.zeiterfassung))
              )}
            </Typography>
          )
        )
      })}
      {detail.full.surcharges.warnings
        .filter(({ code }) => code === 'ist_surcharge_open')
        .map(({ code, message }) => (
          <Typography key={code} variant="body2">
            {message}
          </Typography>
        ))}
      {detail.full.checks?.nightWithoutSurcharge
        ?.filter(() => detail.source === 'ist')
        .map(({ message }) => (
          <Typography key={message} variant="body2">
            {message}
          </Typography>
        ))}
      <Table
        size="small"
        aria-label={copy.daily}
        sx={{ tableLayout: 'fixed', '& td, & th': { px: { xs: 0.75, sm: 2 } } }}
      >
        <caption
          style={{ captionSide: 'top', textAlign: 'left', paddingInline: 0 }}
        >
          {copy.daily}
        </caption>
        <TableHead>
          <TableRow>
            <TableCell>{copy.date}</TableCell>
            <TableCell>{copy.planShift}</TableCell>
            <TableCell>{copy.ist}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {detail.days.map((day) => (
            <TableRow key={day.date}>
              <TableCell component="th" scope="row">
                {formatDateDe(day.date)}
              </TableCell>
              <TableCell>
                {day.planShifts.length
                  ? day.planShifts.map((shift, index) => (
                      <Box key={index} sx={{ overflowWrap: 'anywhere' }}>
                        {shift.time} · {formatMinutes(shift.minutes)}
                      </Box>
                    ))
                  : copy.noShift}
              </TableCell>
              <TableCell>
                {day.istMinutes !== null
                  ? formatMinutes(day.istMinutes)
                  : day.status === 'offen'
                  ? copy.open
                  : copy.noData}
                {day.hasWarnings && (
                  <WarningAmber
                    fontSize="small"
                    color="warning"
                    titleAccess={copy.dailyWarning}
                    sx={{ verticalAlign: 'middle', ml: 0.5 }}
                  />
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Stack>
  )
}

function Person({ row, month }: { row: PlanIstPerson; month: string }) {
  const [expanded, setExpanded] = useState(false)
  const detailId = useId()
  const { comparison, ist } = row
  const days = ist.minutes?.openDays
  const gaps = [
    ist.openSessions ? copy.openSessions(ist.openSessions) : null,
    ist.daysWithWarnings ? copy.daysWithWarnings(ist.daysWithWarnings) : null,
  ].filter(Boolean)
  const status =
    ist.status === 'offen' && days
      ? copy.openDays(days)
      : copy.personStatus[ist.status]
  return (
    <Paper component="article" variant="outlined" sx={{ overflow: 'hidden' }}>
      <Box sx={{ px: { xs: 1.5, sm: 2 }, py: 1 }}>
        <Typography component="h3" fontWeight={600}>
          {row.displayName}
        </Typography>
        <Typography
          component="span"
          variant="body2"
          color="text.secondary"
          sx={{ display: 'block' }}
        >
          {status}
          {ist.partialPeriod && ` · ${copy.partialPeriod}`} ·{' '}
          {copy.source[row.source]}
        </Typography>
      </Box>
      <Table
        size="small"
        aria-label={`${copy.title} · ${row.displayName}`}
        sx={{ '& td, & th': { px: { xs: 1.5, sm: 2 } } }}
      >
        <TableHead>
          <TableRow>
            <TableCell />
            <TableCell align="right">{copy.plan}</TableCell>
            <TableCell align="right">{copy.ist}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {metrics.map((key) => {
            const format = key === 'grossCents' ? formatCents : formatMinutes
            const plan = comparison.plan[key]
            const actual = comparison.ist[key]
            return (
              <TableRow key={key}>
                <TableCell component="th" scope="row">
                  {copy[key]}
                </TableCell>
                <TableCell align="right">
                  {plan === null ? copy.open : format(plan)}
                </TableCell>
                <TableCell align="right">
                  {actual === null
                    ? ist.status === 'no-data'
                      ? copy.noData
                      : copy.open
                    : format(actual)}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
      <Box sx={{ px: { xs: 1.5, sm: 2 }, py: 1 }}>
        <Typography variant="body2">
          {copy.deltaGross} ·{' '}
          {comparison.deltaGrossCents === null
            ? copy.open
            : formatCents(comparison.deltaGrossCents)}
        </Typography>
        {comparison.monthBoundaryShift && (
          <Typography variant="body2" color="text.secondary">
            {copy.monthBoundaryShift}
          </Typography>
        )}
        {ist.status === 'offen' && (
          <Typography variant="body2" color="text.secondary">
            {copy.provisionalSurcharges}
          </Typography>
        )}
        {gaps.length > 0 && (
          <Box component="ul" sx={{ my: 0.5, pl: 2.5 }}>
            {gaps.map((gap) => (
              <Typography key={gap} component="li" variant="body2">
                {gap}
              </Typography>
            ))}
          </Box>
        )}
      </Box>
      <Accordion
        expanded={expanded}
        onChange={(_, open) => setExpanded(open)}
        disableGutters
        elevation={0}
      >
        <AccordionSummary
          id={`${detailId}-button`}
          aria-controls={detailId}
          expandIcon={<ExpandMore />}
          sx={{ minHeight: 44 }}
        >
          <Typography variant="body2">
            {copy.dayDetails} · {row.displayName}
          </Typography>
        </AccordionSummary>
        <AccordionDetails>
          {expanded && (
            <PersonDetail month={month} employeeId={row.employeeId} />
          )}
        </AccordionDetails>
      </Accordion>
    </Paper>
  )
}

export function PlanIstPanel({
  month,
  area,
}: {
  month: string
  area: AreaFilter
}) {
  const load = React.useCallback(
    () => fetchPlanIstMonth(month, area),
    [month, area]
  )
  const state = useComparison<PlanIstMonth>(load)
  const { value } = state
  const status = value?.istMonth
  return (
    <Paper
      component="section"
      variant="outlined"
      sx={{ p: { xs: 1.5, sm: 2 }, '@media print': { display: 'none' } }}
    >
      <Stack spacing={1.5}>
        <Typography component="h2" variant="h6">
          {copy.title}
        </Typography>
        {status && value ? (
          <>
            <Box role="status">
              <Typography variant="body2">
                {copy.monthStatus[status.status]}
              </Typography>
              {status.origin === 'snapshot' && (
                <Typography variant="body2">{copy.snapshot}</Typography>
              )}
              {status.message && (
                <Typography variant="body2">{status.message}</Typography>
              )}
              {status.changedAt && (
                <Typography variant="body2">
                  {copy.changedAt(
                    new Intl.DateTimeFormat('de-DE', {
                      timeZone: 'Europe/Berlin',
                      dateStyle: 'medium',
                    }).format(new Date(status.changedAt))
                  )}
                </Typography>
              )}
              {status.excessiveScope && (
                <Alert severity="warning">{copy.token}</Alert>
              )}
            </Box>
            {value.rows.map((row) => (
              <Person key={row.employeeId} row={row} month={month} />
            ))}
            {!value.rows.length && (
              <Typography variant="body2">{copy.noPeople}</Typography>
            )}
            {value.unmatchedPersons.count > 0 && (
              <Box>
                <Typography component="h3" variant="subtitle2">
                  {copy.unmatched}
                </Typography>
                <Typography variant="body2">
                  {copy.unmatchedCount(value.unmatchedPersons.count)}
                </Typography>
              </Box>
            )}
          </>
        ) : (
          <Loading {...state} />
        )}
      </Stack>
    </Paper>
  )
}
