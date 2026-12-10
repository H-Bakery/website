'use client'

import React from 'react'
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import { CategoryBars } from '../../../../../components/finance/FinanceCharts'
import { ABGLEICH_TEXT as text } from '../../../../../lib/dienstplanInfo'
import { formatMonth, formatReportDate } from '../../../../../lib/reportFormat'
import {
  abgleichApi,
  euro,
  requestError,
  type Aggregate,
  type ClearTarget,
  type Clearing,
  type Difference,
  type Frequency,
  type Hint,
  type Payment,
  type PersonRow,
} from './abgleichApi'
import { CashDialog, ClearingDialog, PaymentDialog } from './AbgleichDialogs'

const touch = { minHeight: 44 }
const amountSx = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }
const listSx = { listStyle: 'none', m: 0, p: 0 }

type OpenDialog =
  | { kind: 'payment'; payment: Payment }
  | { kind: 'cash'; row: PersonRow }
  | {
      kind: 'clear'
      target: ClearTarget
      clearing: Clearing | null
      name: string
    }

function useAbgleichData<T>(key: string, fetch: (key: string) => Promise<T>) {
  const [revision, retry] = React.useReducer((value: number) => value + 1, 0)
  const [result, setResult] = React.useState<{ data?: T; error?: string }>({})
  React.useEffect(() => {
    let active = true
    setResult({})
    fetch(key).then(
      (data) => {
        if (active) setResult({ data })
      },
      (error) => {
        if (active) setResult({ error: requestError(error, text.loadError) })
      }
    )
    return () => {
      active = false
    }
  }, [key, fetch, revision])
  return { ...result, retry }
}

function LoadStatus({ error, retry }: { error?: string; retry: () => void }) {
  return error ? (
    <Alert
      severity="error"
      action={
        <Button sx={touch} onClick={retry}>
          {text.retry}
        </Button>
      }
    >
      {error}
    </Alert>
  ) : (
    <CircularProgress size={24} aria-label={text.loading} />
  )
}

function Hints({ hints }: { hints: Hint[] }) {
  return (
    <Stack component="ul" sx={listSx}>
      {hints.map((hint) => (
        <Typography key={hint} component="li" variant="body2">
          {text.status[hint]}
        </Typography>
      ))}
    </Stack>
  )
}

function Delta({
  label,
  value,
  reason,
}: {
  label: string
  value: Difference
  reason: string
}) {
  return (
    <>
      <Typography
        variant="body2"
        color={value.flagged ? 'warning.main' : 'text.primary'}
      >
        {label} · {value.cents > 0 ? '+' : ''}
        {euro(value.cents)}
      </Typography>
      {value.flagged && (
        <Typography variant="caption" color="text.secondary">
          {reason}
        </Typography>
      )}
    </>
  )
}

function PaymentButton({
  payment,
  onOpen,
  assigned,
}: {
  payment: Payment
  onOpen: (dialog: OpenDialog) => void
  assigned: boolean
}) {
  return (
    <Button
      sx={{ ...touch, textAlign: 'left', justifyContent: 'flex-start' }}
      aria-label={
        assigned
          ? `${text.changeAssignment} · ${formatReportDate(
              payment.bookedOn
            )} · ${euro(payment.amountCents)}`
          : undefined
      }
      onClick={() => onOpen({ kind: 'payment', payment })}
    >
      {assigned
        ? `${formatReportDate(payment.bookedOn)} · ${euro(payment.amountCents)}`
        : text.assign}
    </Button>
  )
}

function ClearingButton({
  target,
  clearing,
  name,
  onOpen,
}: {
  target: ClearTarget
  clearing: Clearing | null
  name: string
  onOpen: (dialog: OpenDialog) => void
}) {
  return (
    <Stack alignItems="flex-start">
      <Button
        sx={touch}
        onClick={() => onOpen({ kind: 'clear', target, clearing, name })}
      >
        {clearing ? text.saved : text.clear}
      </Button>
      {clearing?.note && (
        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
          {clearing.note}
        </Typography>
      )}
    </Stack>
  )
}

const PERSON_COLUMNS = [
  text.person,
  text.plan,
  text.statement,
  text.transferred,
  text.cash,
  text.difference,
  text.hints,
  text.actions,
]

function PersonTable({
  rows,
  month,
  onOpen,
}: {
  rows: PersonRow[]
  month: string
  onOpen: (dialog: OpenDialog) => void
}) {
  const phone = useMediaQuery(useTheme().breakpoints.down('md'))
  if (!rows.length)
    return <Typography color="text.secondary">{text.noPeople}</Typography>

  function values(row: PersonRow) {
    return [
      row.displayName ?? text.person,
      euro(row.planCents),
      euro(row.statementCents),
      <React.Fragment key="transfer">
        <Typography variant="body2" sx={amountSx}>
          {euro(row.transferredCents)}
        </Typography>
        {row.payments.map((payment) => (
          <Stack key={payment.id} alignItems="flex-start">
            <PaymentButton payment={payment} onOpen={onOpen} assigned />
            {payment.manual && (
              <Typography variant="caption" color="text.secondary">
                {text.manual}
              </Typography>
            )}
            {payment.purposeMonth && payment.purposeMonth !== payment.month && (
              <Typography variant="caption" color="text.secondary">
                {text.purposeMonth(formatMonth(payment.purposeMonth))}
              </Typography>
            )}
          </Stack>
        ))}
      </React.Fragment>,
      <React.Fragment key="cash">
        <Typography variant="body2" sx={amountSx}>
          {euro(row.cashCents)}
        </Typography>
        {row.cash && (
          <Typography variant="caption" color="text.secondary">
            {formatReportDate(row.cash.paidOn)}
          </Typography>
        )}
      </React.Fragment>,
      <React.Fragment key="difference">
        {row.planDifference && (
          <Delta
            label={text.planDifference}
            value={row.planDifference}
            reason={text.planReason}
          />
        )}
        {row.bankDifference && (
          <Delta
            label={text.bankDifference}
            value={row.bankDifference}
            reason={text.paymentReason}
          />
        )}
        {!row.planDifference && !row.bankDifference && text.open}
      </React.Fragment>,
      <Hints key="hints" hints={row.hints} />,
      <Stack key="actions" alignItems="flex-start">
        <Button
          sx={{ ...touch, textAlign: 'left' }}
          onClick={() => onOpen({ kind: 'cash', row })}
        >
          {text.cashDialog}
        </Button>
        {(row.cleared ||
          row.hints.length > 0 ||
          row.planDifference?.flagged ||
          row.bankDifference?.flagged) && (
          <ClearingButton
            target={{
              scope: 'person',
              period: month,
              employeeId: row.employeeId,
            }}
            clearing={row.cleared}
            name={row.displayName ?? text.person}
            onOpen={onOpen}
          />
        )}
      </Stack>,
    ]
  }

  return phone ? (
    <Stack spacing={1.5}>
      {rows.map((row) => {
        const [name, ...cells] = values(row)
        return (
          <Card key={row.employeeId} component="article" variant="outlined">
            <CardContent>
              <Typography component="h3" variant="subtitle1" fontWeight={600}>
                {name}
              </Typography>
              <Box
                component="dl"
                sx={{
                  m: 0,
                  display: 'grid',
                  gridTemplateColumns: 'minmax(100px, 2fr) minmax(0, 3fr)',
                  gap: 1,
                }}
              >
                {cells.map((cell, index) => (
                  <React.Fragment key={PERSON_COLUMNS[index + 1]}>
                    <Typography
                      component="dt"
                      variant="body2"
                      color="text.secondary"
                    >
                      {PERSON_COLUMNS[index + 1]}
                    </Typography>
                    <Box component="dd" sx={{ m: 0 }}>
                      {cell}
                    </Box>
                  </React.Fragment>
                ))}
              </Box>
            </CardContent>
          </Card>
        )
      })}
    </Stack>
  ) : (
    <TableContainer>
      <Table size="small" aria-label={text.title}>
        <TableHead>
          <TableRow>
            {PERSON_COLUMNS.map((column) => (
              <TableCell key={column}>{column}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.employeeId}>
              {values(row).map((cell, index) => (
                <TableCell
                  key={PERSON_COLUMNS[index]}
                  component={index === 0 ? 'th' : 'td'}
                  scope={index === 0 ? 'row' : undefined}
                  sx={{
                    verticalAlign: 'top',
                    ...(index === 1 || index === 2 ? amountSx : {}),
                  }}
                >
                  {cell}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  )
}

function Unassigned({
  payments,
  onOpen,
}: {
  payments: Payment[]
  onOpen: (dialog: OpenDialog) => void
}) {
  return (
    <Box component="section">
      <Typography component="h3" variant="h6">
        {text.unassigned}
      </Typography>
      {payments.length === 0 ? (
        <Typography color="text.secondary">{text.noUnassigned}</Typography>
      ) : (
        <Stack component="ul" sx={listSx} spacing={1}>
          {payments.map((payment) => (
            <Card key={payment.id} component="li" variant="outlined">
              <CardContent>
                <Typography>
                  {payment.counterparty ?? text.open} ·{' '}
                  {formatReportDate(payment.bookedOn)} ·{' '}
                  {euro(payment.amountCents)}
                </Typography>
                {payment.purposeMonth && (
                  <Typography variant="body2" color="text.secondary">
                    {text.purposeMonth(formatMonth(payment.purposeMonth))}
                  </Typography>
                )}
                <PaymentButton
                  payment={payment}
                  onOpen={onOpen}
                  assigned={false}
                />
              </CardContent>
            </Card>
          ))}
        </Stack>
      )}
    </Box>
  )
}

function Amounts({ amounts }: { amounts: [string, number | null][] }) {
  return (
    <Box
      component="dl"
      sx={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) auto',
        gap: 1,
        my: 1,
      }}
    >
      {amounts.map(([label, amount]) => (
        <React.Fragment key={label}>
          <Typography component="dt" variant="body2">
            {label}
          </Typography>
          <Typography
            component="dd"
            variant="body2"
            sx={{ ...amountSx, m: 0, textAlign: 'right' }}
          >
            {euro(amount)}
          </Typography>
        </React.Fragment>
      ))}
    </Box>
  )
}

function Contribution({
  title,
  row,
  scope,
  onOpen,
  children,
}: {
  title: string
  row: Aggregate & { end?: string; compensatedWith?: string[] }
  scope: 'sv' | 'lohnsteuer'
  onOpen: (dialog: OpenDialog) => void
  children?: React.ReactNode
}) {
  const period = formatMonth(row.period)
  const amounts: [string, number | null][] = [
    [text.plan, row.planCents],
    [text.statement, row.statementCents],
    [text.debited, row.actualCents],
  ]
  if (scope === 'sv') amounts.push([text.refunds, row.refundsCents])
  return (
    <Card component="section" variant="outlined">
      <CardContent>
        <Typography component="h3" variant="h6">
          {title} ·{' '}
          {row.end && row.end !== row.period
            ? `${period} – ${formatMonth(row.end)}`
            : period}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {text.dueOn} {formatReportDate(row.dueOn)}
        </Typography>
        {children}
        <Amounts amounts={amounts} />
        {row.bankDifference && (
          <Delta
            label={text.bankDifference}
            value={row.bankDifference}
            reason={scope === 'sv' ? text.svReason : text.taxReason}
          />
        )}
        <Hints hints={row.hints} />
        {Boolean(row.compensatedWith?.length) && (
          <Typography variant="body2">
            {text.compensated(
              row.compensatedWith?.map(formatMonth).join(', ') ?? ''
            )}
          </Typography>
        )}
        {(row.cleared ||
          row.bankDifference?.flagged ||
          row.hints.includes('no-debit')) && (
          <ClearingButton
            target={{ scope, period: row.period }}
            clearing={row.cleared}
            name={title}
            onOpen={onOpen}
          />
        )}
      </CardContent>
    </Card>
  )
}

function FrequencySetting({
  year,
  frequency,
  onSaved,
}: {
  year: string
  frequency: Frequency
  onSaved: () => void
}) {
  const [choice, setChoice] = React.useState(frequency)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  async function save() {
    setBusy(true)
    setError(null)
    try {
      await abgleichApi.frequency(year, choice)
      onSaved()
    } catch (error) {
      setError(requestError(error, text.saveError))
      setBusy(false)
    }
  }
  return (
    <Stack spacing={1} sx={{ my: 1 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1}
        alignItems={{ sm: 'center' }}
      >
        <TextField
          select
          size="small"
          label={`${text.taxFrequency} ${year}`}
          value={choice}
          disabled={busy}
          sx={{ minWidth: 180, '& .MuiInputBase-root': touch }}
          SelectProps={{
            MenuProps: {
              MenuListProps: { sx: { '& .MuiMenuItem-root': touch } },
            },
          }}
          onChange={(event) => setChoice(event.target.value as Frequency)}
        >
          {Object.entries(text.taxFrequencies).map(([value, name]) => (
            <MenuItem key={value} value={value}>
              {name}
            </MenuItem>
          ))}
        </TextField>
        <Button
          sx={touch}
          disabled={busy || choice === frequency}
          onClick={() => void save()}
        >
          {text.save}
        </Button>
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
    </Stack>
  )
}

function YearOverview({ year }: { year: string }) {
  const { data, error, retry } = useAbgleichData(year, abgleichApi.year)
  if (!data) return <LoadStatus error={error} retry={retry} />
  const series = [
    ['plan', text.yearPlan, data.payouts.plan],
    ['statement', text.yearStatement, data.payouts.statement],
    ['actual', text.yearActual, data.payouts.actual],
  ] as const
  const bars = series.flatMap(([key, label, total]) =>
    total.cents == null
      ? []
      : [
          {
            key,
            label,
            value: total.cents / 100,
            share: 0,
            average: null,
            refund: false,
          },
        ]
  )
  return (
    <Stack component="section" spacing={2}>
      <Typography component="h3" variant="h6">
        {text.yearPayouts} {year}
      </Typography>
      {bars.length > 0 && (
        <CategoryBars bars={bars} label={text.yearPayouts} showAverage />
      )}
      {series.some(([, , total]) => !total.complete) && (
        <Stack>
          {bars.length > 0 && (
            <Typography variant="body2" color="text.secondary">
              {text.yearPartial}
            </Typography>
          )}
          {series
            .filter(([, , total]) => !total.complete)
            .map(([key, label, total]) => (
              <Typography key={key} variant="body2" color="text.secondary">
                {total.cents == null
                  ? `${label} · ${text.open}`
                  : text.yearCoverage(label, total.monthsWithAmounts)}
              </Typography>
            ))}
        </Stack>
      )}
      <Card component="section" variant="outlined">
        <CardContent>
          <Typography component="h3" variant="h6">
            {text.bg} · {year}
          </Typography>
          <Amounts
            amounts={[
              [text.plan, data.bg.planCents],
              [text.actual, data.bg.actualCents],
            ]}
          />
          {data.bg.bankMonths < 12 && (
            <Typography variant="body2">
              {data.bg.bankMonths
                ? text.yearBankPartial
                : text.status['no-bank-data']}
            </Typography>
          )}
        </CardContent>
      </Card>
    </Stack>
  )
}

export function AbgleichSection({ month }: { month: string }) {
  const { data, error, retry } = useAbgleichData(month, abgleichApi.month)
  const [dialog, setDialog] = React.useState<OpenDialog | null>(null)
  const [showYear, setShowYear] = React.useState(false)
  const region = React.useId()
  const year = month.slice(0, 4)
  const close = () => setDialog(null)
  const saved = () => {
    close()
    retry()
  }
  if (!data) return <LoadStatus error={error} retry={retry} />

  return (
    <Stack component="section" spacing={2} aria-label={text.title}>
      <Box>
        <Button
          sx={touch}
          aria-expanded={showYear}
          aria-controls={region}
          onClick={() => setShowYear((value) => !value)}
        >
          {text.year} {year}
        </Button>
        <Box id={region} hidden={!showYear}>
          {showYear && <YearOverview year={year} />}
        </Box>
      </Box>
      <Typography variant="body2" color="text.secondary">
        {text.window(
          formatReportDate(data.wageWindow.from),
          formatReportDate(data.wageWindow.to)
        )}
      </Typography>
      {data.bankStatus !== 'ok' && (
        <Alert severity="info">{text.status[data.bankStatus]}</Alert>
      )}
      <PersonTable rows={data.rows} month={month} onOpen={setDialog} />
      <Unassigned payments={data.unassigned} onOpen={setDialog} />
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' },
          gap: 2,
        }}
      >
        <Contribution
          title={text.sv}
          row={data.sv}
          scope="sv"
          onOpen={setDialog}
        />
        <Contribution
          title={text.tax}
          row={data.tax}
          scope="lohnsteuer"
          onOpen={setDialog}
        >
          <FrequencySetting
            key={data.frequency}
            year={year}
            frequency={data.frequency}
            onSaved={saved}
          />
        </Contribution>
      </Box>
      {dialog?.kind === 'cash' && (
        <CashDialog
          employeeId={dialog.row.employeeId}
          name={dialog.row.displayName}
          month={month}
          cash={dialog.row.cash}
          onClose={close}
          onSaved={saved}
        />
      )}
      {dialog?.kind === 'payment' && (
        <PaymentDialog
          payment={dialog.payment}
          employees={data.employees}
          onClose={close}
          onSaved={saved}
        />
      )}
      {dialog?.kind === 'clear' && (
        <ClearingDialog
          target={dialog.target}
          name={dialog.name}
          clearing={dialog.clearing}
          onClose={close}
          onSaved={saved}
        />
      )}
    </Stack>
  )
}
