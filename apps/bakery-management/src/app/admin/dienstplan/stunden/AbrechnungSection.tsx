'use client'

import React from 'react'
import { Alert, Button, Stack, Typography } from '@mui/material'
import { AbrechnungDialog } from './AbrechnungDialog'
import {
  fetchPayrollMonth,
  monthLabel,
  payrollError,
  type PayrollEmployee,
  type PayrollMonth,
} from './lohnAbrechnungApi'

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: PayrollMonth }

function updateEmployee(
  data: PayrollMonth,
  employeeId: number,
  next: Pick<
    PayrollEmployee,
    'statement' | 'checks' | 'checkStatuses' | 'checkMissing'
  > | null,
  audit: PayrollMonth['audit'][number] | null
): PayrollMonth {
  const employees = data.employees.flatMap((employee) =>
    employee.id !== employeeId
      ? [employee]
      : next
      ? [{ ...employee, ...next }]
      : []
  )
  const count = employees.filter(({ statement }) => statement != null).length
  const months = data.months.filter(({ month }) => month !== data.month)
  if (count) months.push({ month: data.month, count })
  months.sort((a, b) => a.month.localeCompare(b.month))
  return {
    ...data,
    employees,
    months,
    audit: audit ? [audit, ...data.audit] : data.audit,
  }
}

export function AbrechnungSection({ month }: { month: string }) {
  const [state, setState] = React.useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = React.useState(0)
  const [open, setOpen] = React.useState(false)

  React.useEffect(() => {
    let cancelled = false
    fetchPayrollMonth(month).then(
      (data) => {
        if (!cancelled) setState({ status: 'ready', data })
      },
      (error) => {
        if (!cancelled)
          setState({
            status: 'error',
            message: payrollError(
              error,
              'Die Abrechnungen konnten nicht geladen werden.'
            ),
          })
      }
    )
    return () => {
      cancelled = true
    }
  }, [month, attempt])

  if (state.status === 'loading') {
    return (
      <Typography
        variant="body2"
        role="status"
        sx={{ '@media print': { display: 'none' } }}
      >
        Abrechnungen werden geladen …
      </Typography>
    )
  }

  if (state.status === 'error') {
    return (
      <Alert
        severity="error"
        sx={{ '@media print': { display: 'none' } }}
        action={
          <Button
            color="inherit"
            sx={{ minHeight: 44 }}
            onClick={() => {
              setState({ status: 'loading' })
              setAttempt((previous) => previous + 1)
            }}
          >
            Erneut laden
          </Button>
        }
      >
        {state.message}
      </Alert>
    )
  }

  const { data } = state
  const count = data.months.find((entry) => entry.month === month)?.count ?? 0

  return (
    <Stack spacing={0.75} sx={{ '@media print': { display: 'none' } }}>
      <Stack direction="row" gap={1.5} flexWrap="wrap" alignItems="center">
        <Button
          variant="outlined"
          sx={{ minHeight: 44 }}
          onClick={() => setOpen(true)}
        >
          Abrechnung erfassen
        </Button>
        <Typography variant="body2">
          Abrechnung {monthLabel(month)}: {count} von {data.employees.length}{' '}
          erfasst
        </Typography>
      </Stack>
      <Typography variant="body2" color="text.secondary">
        Erfasste Monate {month.slice(0, 4)}:{' '}
        {data.months.length
          ? data.months.map((entry) => monthLabel(entry.month)).join(', ')
          : 'keine'}
      </Typography>
      {open && (
        <AbrechnungDialog
          data={data}
          onClose={() => setOpen(false)}
          onSaved={(employeeId, { audit, ...next }) => {
            setState({
              status: 'ready',
              data: updateEmployee(data, employeeId, next, audit),
            })
          }}
          onDeleted={(
            employeeId,
            { audit, stillEmployedInMonth, ...checks }
          ) => {
            const next = stillEmployedInMonth
              ? { statement: null, ...checks }
              : null
            setState({
              status: 'ready',
              data: updateEmployee(data, employeeId, next, audit),
            })
          }}
        />
      )}
    </Stack>
  )
}
