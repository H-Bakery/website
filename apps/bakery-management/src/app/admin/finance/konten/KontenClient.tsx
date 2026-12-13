'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Alert,
  Box,
  Button,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Typography,
} from '@mui/material'
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  AccountBadge,
  accountColor,
} from '../../../../components/finance/AccountBadge'
import {
  formatAxisEuro,
  useFinanceChartColors,
} from '../../../../components/finance/FinanceCharts'
import { FinanceAccessNotice } from '../../../../components/finance/FinanceReportParts'
import {
  EmptyState,
  LoadingState,
  PageSection,
  ResponsiveList,
  type ResponsiveColumn,
} from '../../../../components/layout'
import {
  classifyFinanceError,
  fetchFinanceAccounts,
  type FinanceAccessProblem,
} from '../../../../lib/financeApi'
import type {
  FinanceAccount,
  FinanceAccountFlow,
  FinanceAccountMonth,
  FinanceAccountsResponse,
} from '../../../../lib/financeTypes'
import {
  formatEuro,
  formatMonth,
  formatReportDate,
} from '../../../../lib/reportFormat'
import { plural } from '../../../../lib/plural'
import { useSession } from '../../../../lib/session'
import { FinancePageLayout } from '../FinancePageLayout'
import { buchungenHref } from '../buchungen/links'

const PATH = '/admin/finance/konten'
const TITLE = 'Konten'

type PageState =
  | { phase: 'loading' }
  | { phase: 'access'; kind: FinanceAccessProblem; message: string }
  | { phase: 'no-data'; reason: string }
  | { phase: 'ok'; data: FinanceAccountsResponse }

function accountsHref(year?: string): string {
  return year ? `${PATH}?jahr=${encodeURIComponent(year)}` : PATH
}

function euroOrDash(value?: number | null): string {
  return value == null ? '–' : formatEuro(value)
}

const FLOW_ROWS: Array<[keyof FinanceAccountFlow, string]> = [
  ['income', 'Einnahmen'],
  ['expense', 'Ausgaben'],
  ['transfers_in', 'Umbuchungen eingehend'],
  ['transfers_out', 'Umbuchungen ausgehend'],
  ['net', 'Saldo der Buchungen'],
]

function FlowSummary({
  label,
  flow,
}: {
  label: string
  flow: FinanceAccountFlow | null
}) {
  return (
    <Box>
      <Typography component="h3" variant="subtitle2">
        {label}
      </Typography>
      {flow ? (
        <Box
          component="dl"
          sx={{
            display: 'grid',
            gridTemplateColumns: '1fr auto',
            columnGap: 1,
            rowGap: 0.5,
            m: 0,
            mt: 0.5,
          }}
        >
          {FLOW_ROWS.map(([key, title]) => (
            <React.Fragment key={key}>
              <Typography component="dt" variant="body2" color="text.secondary">
                {title}
              </Typography>
              <Typography
                component="dd"
                variant="body2"
                sx={{
                  m: 0,
                  textAlign: 'right',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {formatEuro(flow[key])}
              </Typography>
            </React.Fragment>
          ))}
        </Box>
      ) : (
        <Typography variant="body2" color="text.secondary">
          Keine Buchungsdaten für diesen Zeitraum.
        </Typography>
      )}
    </Box>
  )
}

function AccountCard({
  account,
  data,
}: {
  account?: FinanceAccount
  data: FinanceAccountsResponse
}) {
  const figures = account ?? data.total
  const mismatches = account?.checks?.mismatch_count ?? 0
  return (
    <PageSection
      title={
        account ? (
          <Stack
            component="span"
            direction="row"
            alignItems="center"
            gap={1}
            flexWrap="wrap"
          >
            {account.label}
            <AccountBadge account={account} />
          </Stack>
        ) : (
          data.total.label
        )
      }
    >
      <Stack gap={2}>
        <Box>
          <Typography variant="body2" color="text.secondary">
            Kontostand
          </Typography>
          {figures.balance === null ? (
            <Typography>
              {account ? 'kein Kontostand gemeldet' : data.total.balance_reason}
            </Typography>
          ) : (
            <>
              <Typography
                variant="h4"
                component="p"
                color={account?.overdrawn ? 'error.main' : 'text.primary'}
                sx={{ overflowWrap: 'anywhere' }}
              >
                {formatEuro(figures.balance)}
              </Typography>
              {account?.overdrawn && (
                <Typography variant="body2" color="error.main">
                  im Minus
                </Typography>
              )}
              {account ? (
                <Typography variant="body2" color="text.secondary">
                  {account.as_of
                    ? `Stand ${formatReportDate(account.as_of)}`
                    : 'Datum des Kontostands fehlt.'}
                </Typography>
              ) : (
                <Typography variant="body2" color="text.secondary">
                  Summe der zuletzt gemeldeten Kontostände
                </Typography>
              )}
              {account?.as_of && account.stale && (
                <Typography variant="body2" color="text.secondary">
                  Der Kontostand ist älter als drei Tage.
                </Typography>
              )}
            </>
          )}
        </Box>
        {mismatches > 0 && (
          <Alert severity="warning">
            Kontostand passt an {plural(mismatches, 'Tag', 'Tagen')} nicht zu
            den Buchungen – Buchungen fehlen evtl.
          </Alert>
        )}
        {data.current_month && (
          <FlowSummary
            label={formatMonth(data.current_month)}
            flow={figures.month_flow}
          />
        )}
        <FlowSummary label={`Jahr ${data.year}`} flow={figures.year_flow} />
        {account && (
          <Box>
            <Button
              component={Link}
              href={buchungenHref({ konto: account.key })}
              size="small"
            >
              Buchungen ansehen
            </Button>
          </Box>
        )}
      </Stack>
    </PageSection>
  )
}

function BalanceChart({
  accounts,
  year,
}: Pick<FinanceAccountsResponse, 'accounts' | 'year'>) {
  const colors = useFinanceChartColors()
  const dates = accounts[0]?.daily ?? []
  const rows = dates.map(({ date }, index) => ({
    date,
    balances: accounts.map((account) => account.daily[index].balance),
  }))
  return (
    <PageSection title={`Kontostand im Verlauf ${year}`}>
      {rows.some((row) => row.balances.some((balance) => balance !== null)) ? (
        <Box sx={{ minWidth: 0 }}>
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={rows} margin={{ right: 12 }}>
              <CartesianGrid vertical={false} stroke={colors.grid} />
              <XAxis
                dataKey="date"
                minTickGap={30}
                tick={{ fill: colors.muted, fontSize: 12 }}
                tickFormatter={(date: string) =>
                  formatReportDate(date).slice(0, 5)
                }
              />
              <YAxis
                width={72}
                tickFormatter={formatAxisEuro}
                tick={{ fill: colors.muted, fontSize: 12 }}
                domain={['auto', 'auto']}
              />
              <ReferenceLine
                y={0}
                stroke={colors.muted}
                strokeDasharray="4 4"
              />
              <Tooltip
                labelFormatter={formatReportDate}
                formatter={(value: number) => formatEuro(value)}
                contentStyle={{
                  backgroundColor: colors.surface,
                  borderColor: colors.grid,
                  color: colors.ink,
                }}
              />
              <Legend />
              {accounts.map((account, index) => (
                <Line
                  key={account.key}
                  name={account.label}
                  dataKey={`balances[${index}]`}
                  type="stepAfter"
                  stroke={accountColor(account.key, colors.dark)}
                  strokeWidth={2}
                  dot={
                    account.daily.filter((day) => day.balance !== null)
                      .length === 1
                  }
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </Box>
      ) : (
        <Typography color="text.secondary">
          Keine Kontostandhistorie für dieses Jahr vorhanden.
        </Typography>
      )}
    </PageSection>
  )
}

const MONTH_COLUMNS: ResponsiveColumn<FinanceAccountMonth>[] = [
  {
    key: 'month',
    header: 'Monat',
    primary: true,
    cell: (row) => formatMonth(row.month),
  },
  {
    key: 'income',
    header: 'Einnahmen',
    align: 'right',
    cell: (row) => euroOrDash(row.income),
  },
  {
    key: 'expense',
    header: 'Ausgaben',
    align: 'right',
    cell: (row) => euroOrDash(row.expense),
  },
  {
    key: 'balance',
    header: 'Letzter Kontostand',
    align: 'right',
    cell: (row) => euroOrDash(row.balance),
  },
]

export default function KontenClient({ year }: { year?: string }) {
  const router = useRouter()
  const { isAuthenticated, isLoading: authLoading } = useSession()
  const [state, setState] = useState<PageState>({ phase: 'loading' })
  const requestRef = useRef(0)

  const load = useCallback(async () => {
    const request = ++requestRef.current
    setState({ phase: 'loading' })
    try {
      const result = await fetchFinanceAccounts(year)
      if (request !== requestRef.current) return
      setState(
        result.status === 'ok'
          ? { phase: 'ok', data: result.data }
          : { phase: 'no-data', reason: result.reason }
      )
    } catch (error) {
      if (request !== requestRef.current) return
      setState({
        phase: 'access',
        ...classifyFinanceError(
          error,
          'Die Konten konnten nicht geladen werden.'
        ),
      })
    }
  }, [year])

  useEffect(() => {
    if (!authLoading) void load()
    return () => {
      requestRef.current += 1
    }
  }, [authLoading, isAuthenticated, load])

  const data = state.phase === 'ok' ? state.data : null
  return (
    <FinancePageLayout
      title={TITLE}
      actions={
        data && (
          <FormControl size="small" sx={{ minWidth: 120 }}>
            <InputLabel id="konten-jahr-label">Jahr</InputLabel>
            <Select
              labelId="konten-jahr-label"
              label="Jahr"
              value={data.year}
              onChange={(event) =>
                router.replace(accountsHref(event.target.value), {
                  scroll: false,
                })
              }
            >
              {data.years.map((option) => (
                <MenuItem key={option} value={option}>
                  {option}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )
      }
    >
      {state.phase === 'loading' && (
        <LoadingState label="Konten werden geladen" />
      )}
      {state.phase === 'access' && (
        <FinanceAccessNotice
          kind={state.kind}
          message={state.message}
          onRetry={() => void load()}
          subject="Die Konten"
          nextPath={accountsHref(year)}
        />
      )}
      {state.phase === 'no-data' && (
        <EmptyState
          title="Keine Kontendaten vorhanden"
          description={state.reason}
        />
      )}
      {data && (
        <>
          <Box
            sx={{
              display: 'grid',
              gap: 2,
              gridTemplateColumns: {
                xs: '1fr',
                md: 'repeat(2, minmax(0, 1fr))',
                lg: 'repeat(3, minmax(0, 1fr))',
              },
            }}
          >
            <AccountCard data={data} />
            {data.accounts.map((account) => (
              <AccountCard key={account.key} account={account} data={data} />
            ))}
          </Box>
          <BalanceChart accounts={data.accounts} year={data.year} />
          {data.accounts.map((account) => (
            <PageSection
              key={account.key}
              title={`Monate · ${account.label}`}
              disablePadding
            >
              <ResponsiveList
                aria-label={`Monate ${account.label}`}
                rows={account.months}
                columns={MONTH_COLUMNS}
                rowKey={(row) => row.month}
                empty="Keine Monate für dieses Jahr verfügbar."
              />
            </PageSection>
          ))}
        </>
      )}
    </FinancePageLayout>
  )
}
