'use client'

import React from 'react'
import NextLink from 'next/link'
import {
  Alert,
  AlertTitle,
  Box,
  Button,
  Collapse,
  Link,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableFooter,
  TableHead,
  TableRow,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import ExpandMore from '@mui/icons-material/ExpandMore'
import {
  AREA_LABELS,
  formatCents,
  formatDateDe,
  formatMinutes,
  formatWage,
} from '../../../../lib/dienstplanApi'
import { payrollDetailHref } from '../../../../lib/dienstplanCalendar'
import {
  PAYROLL_LABELS,
  PAYROLL_COPY,
  payrollAmountInfo,
  payrollMinijobHint,
  payrollTotalInfo,
  type PayrollField,
} from '../../../../lib/dienstplanInfo'
import type {
  PayrollJournalAmounts,
  PayrollPeriod,
  PayrollRow,
  PayrollTotal,
  PayrollTotals,
} from '../../../../lib/lohnApi'
import { InfoPopoverButton } from '../HoursInfo'
import type { PayrollOverviewState } from './usePayrollOverview'

const FIELDS = Object.keys(PAYROLL_LABELS) as PayrollField[]
const KEY_FIELDS: readonly PayrollField[] = ['gross', 'net', 'employerTotal']
const DETAIL_FIELDS = FIELDS.filter((field) => !KEY_FIELDS.includes(field))

function journalValues<T>(period: PayrollJournalAmounts<T>) {
  return {
    hours: period.hours.plannedMinutes,
    ...period.components,
    gross: period.grossCents,
    ...period.tax,
    employeeInsurance: period.sv.an?.total ?? null,
    net: period.netCents,
    employerContributions: period.employerContributionsCents,
    employerTotal: period.employerTotalCents,
  }
}

function displayAmount(
  field: PayrollField,
  value: number | null,
  minimum = false
) {
  if (value === null) return PAYROLL_COPY.open
  const format =
    field === 'hours'
      ? formatMinutes
      : field === 'rate'
      ? formatWage
      : formatCents
  return `${minimum ? PAYROLL_COPY.minimum + ' ' : ''}${format(value)}`
}

function RowAmount({
  field,
  value,
  period,
  name,
}: {
  field: PayrollField
  value: number | null
  period: PayrollPeriod
  name: string
}) {
  const minimum =
    value !== null &&
    period.minimum &&
    (field === 'employerContributions' || field === 'employerTotal')
  return (
    <>
      {displayAmount(field, value, minimum)}
      {(value === null || minimum) && (
        <InfoPopoverButton
          text={payrollAmountInfo(field, period)}
          label={PAYROLL_COPY.rowInfoLabel(name, field)}
        />
      )}
      {field === 'rate' && period.hourlyRateDate && (
        <Typography
          variant="caption"
          component="span"
          display="block"
          color="text.secondary"
        >
          {PAYROLL_COPY.rateDate(formatDateDe(period.hourlyRateDate))}
        </Typography>
      )}
    </>
  )
}

function TotalAmount({
  field,
  total,
  label = PAYROLL_LABELS[field],
}: {
  field: PayrollField
  total: PayrollTotal | null
  label?: string
}) {
  if (total === null) return '—'
  return (
    <>
      {displayAmount(field, total.value, total.minimum)}
      {(total.minimum || total.value === null) && (
        <InfoPopoverButton
          text={payrollTotalInfo(label, total)}
          label={PAYROLL_COPY.totalInfoLabel(label)}
        />
      )}
    </>
  )
}

interface VisibleRow {
  person: PayrollRow
  period: PayrollPeriod
}

const stickyName = {
  position: 'sticky',
  left: 0,
  zIndex: 1,
  bgcolor: 'background.paper',
  borderRight: 1,
  borderColor: 'divider',
  minWidth: 152,
}

function PayrollTable({
  rows,
  totals,
  month,
}: {
  rows: VisibleRow[]
  totals: PayrollTotals
  month: string
}) {
  const totalValues = { ...journalValues(totals), rate: null }
  return (
    <TableContainer
      component={Paper}
      variant="outlined"
      role="region"
      aria-label={PAYROLL_COPY.scrollRegion}
      tabIndex={0}
    >
      <Table size="small" aria-label={PAYROLL_COPY.journal}>
        <TableHead>
          <TableRow>
            <TableCell scope="col" sx={stickyName}>
              {PAYROLL_COPY.person}
            </TableCell>
            {FIELDS.map((field) => (
              <TableCell
                key={field}
                scope="col"
                align="right"
                sx={{ minWidth: 112 }}
              >
                {PAYROLL_LABELS[field]}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map(({ person, period }) => {
            const values = {
              ...journalValues(period),
              rate: period.hourlyRateCents,
            }
            return (
              <TableRow key={person.employeeId}>
                <TableCell component="th" scope="row" sx={stickyName}>
                  <Link
                    component={NextLink}
                    href={payrollDetailHref(person.employeeId, month)}
                  >
                    {person.displayName}
                  </Link>
                  <Typography
                    variant="caption"
                    display="block"
                    color="text.secondary"
                  >
                    {AREA_LABELS[person.area]}
                  </Typography>
                </TableCell>
                {FIELDS.map((field) => (
                  <TableCell
                    key={field}
                    align="right"
                    sx={{ whiteSpace: 'nowrap' }}
                  >
                    <RowAmount
                      field={field}
                      value={values[field]}
                      period={period}
                      name={person.displayName}
                    />
                  </TableCell>
                ))}
              </TableRow>
            )
          })}
        </TableBody>
        <TableFooter
          sx={{
            '& .MuiTableCell-root': { color: 'text.primary', fontWeight: 700 },
          }}
        >
          <TableRow>
            <TableCell component="th" scope="row" sx={stickyName}>
              {PAYROLL_COPY.sum}
            </TableCell>
            {FIELDS.map((field) => (
              <TableCell
                key={field}
                align="right"
                sx={{ whiteSpace: 'nowrap' }}
              >
                <TotalAmount field={field} total={totalValues[field]} />
              </TableCell>
            ))}
          </TableRow>
        </TableFooter>
      </Table>
    </TableContainer>
  )
}

function AmountList({
  fields,
  renderAmount,
}: {
  fields: readonly PayrollField[]
  renderAmount: (field: PayrollField) => React.ReactNode
}) {
  return (
    <Box component="dl" sx={{ m: 0 }}>
      {fields.map((field) => (
        <Box
          key={field}
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 1,
            minHeight: 28,
          }}
        >
          <Typography component="dt" variant="body2">
            {PAYROLL_LABELS[field]}
          </Typography>
          <Typography
            component="dd"
            variant="body2"
            sx={{ m: 0, textAlign: 'right', flexShrink: 0 }}
          >
            {renderAmount(field)}
          </Typography>
        </Box>
      ))}
    </Box>
  )
}

function PayrollCard({
  title,
  href,
  area,
  renderAmount,
}: {
  title: string
  href?: string
  area?: string
  renderAmount: (field: PayrollField) => React.ReactNode
}) {
  const [open, setOpen] = React.useState(false)
  const id = React.useId()
  return (
    <Paper
      component="article"
      aria-labelledby={`${id}-title`}
      variant="outlined"
      sx={{ p: 2, minWidth: 0 }}
    >
      <Typography
        id={`${id}-title`}
        component="h3"
        variant="subtitle1"
        fontWeight={700}
      >
        {href ? (
          <Link component={NextLink} href={href}>
            {title}
          </Link>
        ) : (
          title
        )}
      </Typography>
      {area && (
        <Typography variant="caption" color="text.secondary">
          {area}
        </Typography>
      )}
      <AmountList fields={KEY_FIELDS} renderAmount={renderAmount} />
      <Button
        fullWidth
        aria-expanded={open}
        aria-controls={`${id}-details`}
        onClick={() => setOpen(!open)}
        endIcon={
          <ExpandMore sx={{ transform: open ? 'rotate(180deg)' : undefined }} />
        }
        sx={{ mt: 1, minHeight: 44, justifyContent: 'space-between' }}
      >
        {open ? PAYROLL_COPY.hideDetails : PAYROLL_COPY.showDetails}
      </Button>
      <Collapse in={open} id={`${id}-details`} unmountOnExit>
        <AmountList fields={DETAIL_FIELDS} renderAmount={renderAmount} />
      </Collapse>
    </Paper>
  )
}

function PayrollCards({
  rows,
  totals,
  month,
}: {
  rows: VisibleRow[]
  totals: PayrollTotals
  month: string
}) {
  const totalValues = { ...journalValues(totals), rate: null }
  return (
    <Stack spacing={1}>
      {rows.map(({ person, period }) => {
        const values = {
          ...journalValues(period),
          rate: period.hourlyRateCents,
        }
        return (
          <PayrollCard
            key={person.employeeId}
            title={person.displayName}
            href={payrollDetailHref(person.employeeId, month)}
            area={AREA_LABELS[person.area]}
            renderAmount={(field) => (
              <RowAmount
                field={field}
                value={values[field]}
                period={period}
                name={person.displayName}
              />
            )}
          />
        )
      })}
      <PayrollCard
        title={PAYROLL_COPY.sum}
        renderAmount={(field) => (
          <TotalAmount field={field} total={totalValues[field]} />
        )}
      />
    </Stack>
  )
}

function PayrollChecks({ rows }: { rows: VisibleRow[] }) {
  const warnings = rows.flatMap(({ person, period }) => {
    const { minimumWage, minijob, benefitLimit, nightWithoutSurcharge } =
      period.checks
    const hint = minijob && payrollMinijobHint(minijob)
    return [
      ...minimumWage.map(({ date, message }) => ({
        key: `mindestlohn-${date}`,
        label: PAYROLL_COPY.minimumWage,
        date,
        message,
      })),
      ...(hint
        ? [
            {
              key: 'minijob',
              label: PAYROLL_COPY.minijob,
              date: null,
              message: hint,
            },
          ]
        : []),
      ...benefitLimit.warnings.map(({ code, message }) => ({
        key: code,
        label: PAYROLL_LABELS.benefitsTotal,
        date: null,
        message,
      })),
      ...nightWithoutSurcharge.map(({ shiftId, date, message }) => ({
        key: `nacht-${shiftId}`,
        label: PAYROLL_COPY.nightWork,
        date,
        message,
      })),
    ].map((warning) => ({ ...warning, person }))
  })
  if (!warnings.length) return null
  return (
    <Alert severity="warning">
      <AlertTitle>{PAYROLL_COPY.warnings}</AlertTitle>
      <Box component="ul" sx={{ m: 0, pl: 2 }}>
        {warnings.map(({ key, label, date, message, person }) => (
          <li key={`${person.employeeId}-${key}`}>
            <strong>{person.displayName}</strong> · {label}
            {date && ` · ${formatDateDe(date)}`} – {message}
          </li>
        ))}
      </Box>
    </Alert>
  )
}

function PayrollMetrics({ totals }: { totals: PayrollTotals }) {
  const metrics = [
    {
      field: 'employerTotal',
      title: PAYROLL_COPY.personnelCosts,
      total: totals.employerTotalCents,
    },
    {
      field: 'gross',
      title: PAYROLL_COPY.grossShare,
      total: totals.grossCents,
    },
    {
      field: 'employerContributions',
      title: PAYROLL_COPY.employerShare,
      total: totals.employerContributionsCents,
    },
    {
      field: 'surchargeTaxFree',
      title: PAYROLL_COPY.taxFreeSurcharges,
      total: totals.components.surchargeTaxFree,
    },
  ] as const
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: {
          xs: '1fr',
          sm: 'repeat(2, minmax(0, 1fr))',
          lg: 'repeat(4, minmax(0, 1fr))',
        },
        gap: 1,
      }}
    >
      {metrics.map(({ field, title, total }) => (
        <Paper key={field} variant="outlined" sx={{ p: 1.5 }}>
          <Typography component="h3" variant="body2" color="text.secondary">
            {title}
          </Typography>
          <Typography component="div" variant="h6">
            <TotalAmount field={field} total={total} label={title} />
          </Typography>
        </Paper>
      ))}
    </Box>
  )
}

export function PayrollOverviewSection({
  state,
  onRetry,
}: {
  state: PayrollOverviewState
  onRetry: () => void
}) {
  const theme = useTheme()
  const mobile = useMediaQuery(theme.breakpoints.down('sm'))
  const [fullMonth, setFullMonth] = React.useState<string | null>(null)
  const overview = state.status === 'ok' ? state.value : null
  const toDate = overview?.phase === 'current' && fullMonth !== overview.month
  const totals = toDate ? overview?.totals.toDate : overview?.totals.full
  const rows =
    overview?.rows.flatMap((person) => {
      const period = toDate ? person.toDate : person.full
      return period ? [{ person, period }] : []
    }) ?? []
  return (
    <Stack
      component="section"
      aria-label={PAYROLL_COPY.title}
      spacing={2}
      sx={{ minWidth: 0 }}
    >
      <Alert severity="info">{PAYROLL_COPY.estimate}</Alert>
      {state.status === 'loading' && (
        <Typography role="status">{PAYROLL_COPY.loading}</Typography>
      )}
      {state.status === 'error' && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" sx={{ minHeight: 44 }} onClick={onRetry}>
              {PAYROLL_COPY.retry}
            </Button>
          }
        >
          {state.message}
        </Alert>
      )}
      {overview?.phase === 'current' && (
        <Box>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={toDate ? 'toDate' : 'full'}
            aria-label={PAYROLL_COPY.period}
            onChange={(_, value: 'toDate' | 'full' | null) => {
              if (value) setFullMonth(value === 'full' ? overview.month : null)
            }}
          >
            <ToggleButton value="toDate" sx={{ minHeight: 44 }}>
              {PAYROLL_COPY.toDate}
            </ToggleButton>
            <ToggleButton value="full" sx={{ minHeight: 44 }}>
              {PAYROLL_COPY.fullMonth}
            </ToggleButton>
          </ToggleButtonGroup>
        </Box>
      )}
      {overview &&
        totals &&
        (rows.length ? (
          <>
            <PayrollMetrics totals={totals} />
            <PayrollChecks rows={rows} />
            {mobile ? (
              <PayrollCards
                rows={rows}
                totals={totals}
                month={overview.month}
              />
            ) : (
              <PayrollTable
                rows={rows}
                totals={totals}
                month={overview.month}
              />
            )}
          </>
        ) : (
          <Typography color="text.secondary">{PAYROLL_COPY.empty}</Typography>
        ))}
    </Stack>
  )
}
