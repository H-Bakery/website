'use client'

import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Alert, Box, Button, Stack, Typography } from '@mui/material'
import { DayNavigator } from '../../../../../components/layout'
import {
  formatMonthTitle,
  initialDienstplanMonth,
  parseMonth,
  parseYear,
  payrollDetailHref,
  stepPeriod,
  stundenHref,
  YEAR_MAX,
  YEAR_MIN,
} from '../../../../../lib/dienstplanCalendar'
import {
  PAYROLL_COPY,
  PAYROLL_DETAIL_COPY as COPY,
} from '../../../../../lib/dienstplanInfo'
import {
  fetchPayrollDetail,
  type PayrollDetail,
} from '../../../../../lib/lohnApi'
import { DienstplanPageLayout } from '../../DienstplanPageLayout'
import { messageOf } from '../../mitarbeiter/EmployeeDialog'
import {
  PayrollCalculation,
  PayrollChecks,
  PayrollContracts,
  PayrollSummary,
  PayrollWork,
  payrollParameterText,
} from './PayrollDetailContent'
import { PayrollPreview } from './PayrollPreview'

function usePayrollDetail(id: number, month: string | undefined) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{
    key: string
    value?: PayrollDetail
    message?: string
  }>()
  const key = JSON.stringify([id, month, attempt])
  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        let value = await fetchPayrollDetail(
          id,
          month ?? initialDienstplanMonth()
        )
        if (cancelled) return
        if (!month && value.month !== value.today.slice(0, 7)) {
          value = await fetchPayrollDetail(id, value.today.slice(0, 7))
          if (value.month !== value.today.slice(0, 7)) {
            throw new Error(PAYROLL_COPY.dateChanged)
          }
        }
        if (!cancelled) setResult({ key, value })
      } catch (error) {
        if (!cancelled)
          setResult({ key, message: messageOf(error, COPY.loadError) })
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [id, month, key])
  return {
    result: result?.key === key ? result : undefined,
    retry: () => setAttempt((n) => n + 1),
  }
}

const UNPAID_PAYROLL_TEXT =
  'In diesem Monat Inhaber (unbezahlt): Stunden werden erfasst, aber es gibt keinen Lohn, keine Lohnschätzung und keine Abrechnung.'

export default function PayrollDetailClient({
  id,
  month,
}: {
  id: number
  month?: string
}) {
  const router = useRouter()
  const fromUrl = parseYear(month?.slice(0, 4)) ? parseMonth(month) : null
  const { result, retry } = usePayrollDetail(id, fromUrl?.slice(0, 7))
  const detail = result?.value
  const start = fromUrl ?? detail?.period.from
  const back = stundenHref(start, 'alle', 'lohn')
  return (
    <>
      <Box sx={{ '@media print': { display: 'none' } }}>
        <DienstplanPageLayout
          title={detail?.displayName ?? COPY.title}
          documentTitle={COPY.title}
          back={{ href: back, label: 'Zur Lohnübersicht' }}
          tabSearch={{ '/admin/dienstplan/stunden': back.split('?')[1] }}
          actions={
            detail &&
            !detail.unpaid && (
              <Button
                variant="contained"
                sx={{ minHeight: 44 }}
                onClick={() => window.print()}
              >
                {COPY.printAction}
              </Button>
            )
          }
        >
          {start && (
            <DayNavigator
              value={start}
              label="Monat"
              display={formatMonthTitle(start)}
              step={(date, direction) => stepPeriod('monat', date, direction)}
              onChange={(date) =>
                router.push(payrollDetailHref(id, date), { scroll: false })
              }
              min={`${YEAR_MIN}-01-01`}
              max={`${YEAR_MAX}-12-01`}
              prevLabel="Voriger Monat"
              nextLabel="Nächster Monat"
            />
          )}
          {!result && (
            <Typography role="status">Lohndetails werden geladen …</Typography>
          )}
          {result?.message && (
            <Alert
              severity="error"
              action={
                <Button color="inherit" onClick={retry}>
                  {PAYROLL_COPY.retry}
                </Button>
              }
            >
              {result.message}
            </Alert>
          )}
          {detail?.unpaid && (
            <Alert severity="info" data-testid="payroll-unpaid">
              {UNPAID_PAYROLL_TEXT}
            </Alert>
          )}
          {detail && !detail.unpaid && (
            <Stack
              spacing={2}
              sx={{
                '& .payroll-table': {
                  width: '100%',
                  borderCollapse: 'collapse',
                  typography: 'body2',
                },
                '& .payroll-table th, & .payroll-table td': {
                  py: 0.75,
                  px: { xs: 0.5, sm: 1 },
                  textAlign: 'right',
                  verticalAlign: 'top',
                  borderBottom: 1,
                  borderColor: 'divider',
                  overflowWrap: 'anywhere',
                },
                '& .payroll-table .fp-label': {
                  textAlign: 'left',
                  fontWeight: 500,
                },
                '& .payroll-reason, & .payroll-caption': {
                  display: 'block',
                  typography: 'caption',
                  color: 'text.secondary',
                },
                '& .payroll-caption': { mt: 1 },
                '& .payroll-postings': {
                  display: 'grid',
                  gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
                  alignItems: 'start',
                  gap: 2,
                },
                '& .payroll-postings > div': { display: 'grid', gap: 2 },
              }}
            >
              <Alert severity="info">
                {PAYROLL_COPY.estimate} · {PAYROLL_COPY.fullMonth}
              </Alert>
              <PayrollSummary
                period={detail.full}
                statement={detail.statement}
              />
              <PayrollContracts period={detail.full} />
              <PayrollWork period={detail.full} />
              <PayrollCalculation period={detail.full} />
              <PayrollChecks period={detail.full} />
              <Typography variant="body2" color="text.secondary">
                {payrollParameterText(detail.full)}
              </Typography>
            </Stack>
          )}
        </DienstplanPageLayout>
      </Box>
      {detail && !detail.unpaid && <PayrollPreview detail={detail} />}
    </>
  )
}
