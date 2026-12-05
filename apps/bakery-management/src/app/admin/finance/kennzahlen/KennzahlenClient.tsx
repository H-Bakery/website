'use client'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Alert,
  Box,
  Chip,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material'
import { useSession } from '../../../../lib/session'
import {
  classifyFinanceError,
  fetchKennzahlen,
  type FinanceAccessProblem,
} from '../../../../lib/financeApi'
import type {
  KennzahlenMonth,
  KennzahlenResponse,
  KennzahlenTiles,
} from '../../../../lib/kennzahlenTypes'
import { formatEuro, formatPercent } from '../../../../lib/reportFormat'
import { plural } from '../../../../lib/plural'
import {
  EmptyState,
  KeyFigures,
  LoadingState,
  PageSection,
  type KeyFigure,
} from '../../../../components/layout'
import {
  FinanceAccessNotice,
  ReportNotes,
} from '../../../../components/finance/FinanceReportParts'
import { FinancePageLayout } from '../FinancePageLayout'

const TITLE = 'Kennzahlen'
const SUBTITLE =
  'Personalkosten und Wareneinsatz im Verhältnis zum Netto-Umsatz – Zahlungssicht'
const PATH = '/admin/finance/kennzahlen'

type PageState =
  | { phase: 'loading' }
  | { phase: 'access'; kind: FinanceAccessProblem; message: string }
  | { phase: 'no-data'; reason: string }
  | { phase: 'ok'; data: KennzahlenResponse }

/** „41,2 %“ oder „–“, wenn es keine Quote gibt. */
export function formatRatio(value: number | null | undefined): string {
  return value === null || value === undefined ? '–' : formatPercent(value)
}

/** Ganze Prozentwerte ohne Komma: „45 %“, „24–30 %“. */
function percentNumber(value: number): string {
  return value.toLocaleString('de-DE', { maximumFractionDigits: 1 })
}

/** Monate der Kacheln als Text: „Januar, März und April 2026“. */
export function tileMonthsText(
  tiles: KennzahlenTiles,
  months: KennzahlenMonth[]
): string {
  const labels = tiles.months.map(
    (m) => months.find((row) => row.month === m)?.label ?? m
  )
  if (labels.length <= 1) return labels.join('')
  return `${labels.slice(0, -1).join(', ')} und ${labels[labels.length - 1]}`
}

const PERSONAL_STATUS = {
  above: 'über Richtwert',
  at_or_below: 'im Richtwert',
} as const

const WARE_STATUS = {
  below: 'unter Korridor',
  within: 'im Korridor',
  above: 'über Korridor',
  warning: 'deutlich zu hoch',
} as const

const WARE_PERSONAL_STATUS = {
  within: 'im Rahmen',
  above: 'zu hoch',
} as const

function StatusChip({
  label,
  testId,
}: {
  label: string | undefined
  testId: string
}) {
  if (!label) return null
  // Text trägt die Aussage, keine Signalfarbe (wie der Jahresstatus).
  return (
    <Chip label={label} size="small" variant="outlined" data-testid={testId} />
  )
}

export function tileFigures(data: KennzahlenResponse): KeyFigure[] {
  const { tiles, benchmarks: b } = data
  const status = tiles?.status
  return [
    {
      label: 'Personalkostenquote',
      value: formatRatio(tiles?.ratios.personal),
      hint: `Richtwert ≈ ${percentNumber(b.personal.reference)} % (${
        b.personal.source
      })`,
      badge: (
        <StatusChip
          label={
            status?.personal ? PERSONAL_STATUS[status.personal] : undefined
          }
          testId="tile-personal-status"
        />
      ),
      'data-testid': 'tile-personal',
    },
    {
      label: 'Wareneinsatzquote',
      value: formatRatio(tiles?.ratios.wareneinsatz),
      hint: `Korridor ${percentNumber(b.wareneinsatz.from)}–${percentNumber(
        b.wareneinsatz.to
      )} % (${b.wareneinsatz.source}), Warnung über ${percentNumber(
        b.wareneinsatz.warn_above
      )} %`,
      tone: status?.wareneinsatz === 'warning' ? 'warning' : 'default',
      badge: (
        <StatusChip
          label={
            status?.wareneinsatz ? WARE_STATUS[status.wareneinsatz] : undefined
          }
          testId="tile-ware-status"
        />
      ),
      'data-testid': 'tile-ware',
    },
    {
      label: 'Ware + Personal',
      value: formatRatio(tiles?.ratios.ware_personal),
      hint: b.ware_personal.source,
      tone: status?.ware_personal === 'above' ? 'warning' : 'default',
      badge: (
        <StatusChip
          label={
            status?.ware_personal
              ? WARE_PERSONAL_STATUS[status.ware_personal]
              : undefined
          }
          testId="tile-ware-personal-status"
        />
      ),
      'data-testid': 'tile-ware-personal',
    },
  ]
}

// ---------------------------------------------------------------------------
// Tabelle
// ---------------------------------------------------------------------------

const NUM = {
  whiteSpace: 'nowrap',
  fontVariantNumeric: 'tabular-nums',
} as const

function euroOrDash(value: number | null | undefined): string {
  return value === null || value === undefined ? '–' : formatEuro(value)
}

function RatioCell({
  value,
  rolling,
  testId,
}: {
  value: number | null
  rolling: number | null | undefined
  testId: string
}) {
  return (
    <TableCell align="right" sx={NUM} data-testid={testId}>
      <Box component="span" sx={{ fontWeight: 600 }}>
        {formatRatio(value)}
      </Box>
      {rolling !== null && rolling !== undefined && (
        <Typography
          component="span"
          variant="caption"
          color="text.secondary"
          sx={{ display: 'block' }}
        >
          Ø 3 Mon. {formatPercent(rolling)}
        </Typography>
      )}
    </TableCell>
  )
}

function MonthCell({ row }: { row: KennzahlenMonth }) {
  return (
    <TableCell sx={{ minWidth: 150 }}>
      <Box component="span" sx={{ whiteSpace: 'nowrap' }}>
        {row.label}
      </Box>
      {row.flags.map((flag) => (
        <Typography
          key={flag.key}
          component="span"
          variant="caption"
          color="text.secondary"
          data-flag={flag.key}
          sx={{ display: 'block', lineHeight: 1.3, maxWidth: 220 }}
        >
          {flag.text}
        </Typography>
      ))}
    </TableCell>
  )
}

function MonthsTable({ data }: { data: KennzahlenResponse }) {
  return (
    <TableContainer sx={{ overflowX: 'auto' }}>
      <Table
        size="small"
        aria-label="Kennzahlen je Monat"
        data-testid="kennzahlen-table"
        sx={{ minWidth: 880 }}
      >
        <TableHead>
          <TableRow>
            <TableCell>Monat</TableCell>
            <TableCell align="right">Netto-Umsatz</TableCell>
            <TableCell align="right">Personal</TableCell>
            <TableCell align="right">Personalquote</TableCell>
            <TableCell align="right">Wareneinsatz</TableCell>
            <TableCell align="right">Wareneinsatz&shy;quote</TableCell>
            <TableCell align="right">Verpackung</TableCell>
            <TableCell align="right">Ware + Personal</TableCell>
            <TableCell align="right">Quote</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {data.months.map((row) => (
            <TableRow
              key={row.month}
              data-testid={`month-${row.month}`}
              data-complete={row.complete ? 'true' : 'false'}
              sx={
                row.complete
                  ? undefined
                  : { '& td': { color: 'text.secondary' } }
              }
            >
              <MonthCell row={row} />
              <TableCell align="right" sx={NUM}>
                {euroOrDash(row.revenue?.net)}
              </TableCell>
              <TableCell align="right" sx={NUM}>
                {euroOrDash(row.personal?.total)}
              </TableCell>
              <RatioCell
                value={row.ratios.personal}
                rolling={row.rolling?.personal}
                testId={`personal-${row.month}`}
              />
              <TableCell align="right" sx={NUM}>
                {euroOrDash(row.wareneinsatz?.net)}
              </TableCell>
              <RatioCell
                value={row.ratios.wareneinsatz}
                rolling={row.rolling?.wareneinsatz}
                testId={`ware-${row.month}`}
              />
              <TableCell align="right" sx={NUM}>
                {euroOrDash(row.verpackung?.net)}
              </TableCell>
              <TableCell align="right" sx={NUM}>
                {euroOrDash(row.ware_personal)}
              </TableCell>
              <RatioCell
                value={row.ratios.ware_personal}
                rolling={row.rolling?.ware_personal}
                testId={`ware-personal-${row.month}`}
              />
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  )
}

// ---------------------------------------------------------------------------
// Seite
// ---------------------------------------------------------------------------

export default function KennzahlenClient() {
  const { isAuthenticated, isLoading: authLoading } = useSession()
  const [state, setState] = useState<PageState>({ phase: 'loading' })
  const requestRef = useRef(0)

  const load = useCallback(async () => {
    const request = ++requestRef.current
    setState({ phase: 'loading' })
    try {
      const result = await fetchKennzahlen()
      if (request !== requestRef.current) return
      if (result.status === 'no-data') {
        setState({ phase: 'no-data', reason: result.reason })
        return
      }
      setState({ phase: 'ok', data: result.data })
    } catch (err) {
      if (request !== requestRef.current) return
      const { kind, message } = classifyFinanceError(
        err,
        'Die Kennzahlen konnten nicht geladen werden.'
      )
      setState({ phase: 'access', kind, message })
    }
  }, [])

  // Wie die anderen Finanzseiten: erst laden, wenn die Sitzung geprüft ist.
  useEffect(() => {
    if (authLoading) return
    void load()
  }, [authLoading, isAuthenticated, load])

  if (state.phase === 'loading') {
    return (
      <FinancePageLayout title={TITLE} subtitle={SUBTITLE}>
        <LoadingState label="Kennzahlen werden geladen" />
      </FinancePageLayout>
    )
  }

  if (state.phase === 'access') {
    return (
      <FinancePageLayout title={TITLE} subtitle={SUBTITLE}>
        <FinanceAccessNotice
          kind={state.kind}
          message={state.message}
          onRetry={() => void load()}
          subject="Die Kennzahlen"
          nextPath={PATH}
        />
      </FinancePageLayout>
    )
  }

  if (state.phase === 'no-data') {
    return (
      <FinancePageLayout title={TITLE} subtitle={SUBTITLE}>
        <EmptyState
          title="Keine Kennzahlen möglich"
          description={`${state.reason} Die Kennzahlen kommen aus den Bankdaten und den Kassenberichten; Beispielwerte gibt es bewusst nicht.`}
        />
      </FinancePageLayout>
    )
  }

  const { data } = state
  const basis = data.notes.find((note) => note.key === 'basis')
  const method = data.notes.filter((note) => note.key !== 'basis')
  return (
    <FinancePageLayout title={TITLE} subtitle={SUBTITLE}>
      <Box data-testid="kennzahlen-tiles-block">
        {data.tiles ? (
          <>
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ mb: 1.5 }}
              data-testid="tiles-window"
            >
              {data.tiles.complete_window
                ? `Mittel der letzten ${data.rolling_window} vollständigen Monate: `
                : `Erst ${plural(
                    data.tiles.months.length,
                    'vollständiger Monat',
                    'vollständige Monate'
                  )} – noch wenig aussagekräftig: `}
              {tileMonthsText(data.tiles, data.months)}
            </Typography>
            <KeyFigures
              aria-label="Kennzahlen der letzten vollständigen Monate"
              items={tileFigures(data)}
              columns={3}
            />
          </>
        ) : (
          <Alert severity="info" data-testid="no-tiles">
            Noch kein vollständiger Monat: Bankdaten und Kassenberichte müssen
            einen Monat ganz abdecken. Bis dahin stehen die Werte nur in der
            Tabelle, mit Hinweis.
          </Alert>
        )}
      </Box>

      <PageSection
        title="Monat für Monat"
        description={`Die letzten zwölf Monate. „Ø 3 Mon.“ ist das Mittel über ${data.rolling_window} vollständige Monate bis zum jeweiligen Monat. Graue Monate sind unvollständig und zählen in keinem Mittel.`}
        disablePadding
      >
        <MonthsTable data={data} />
      </PageSection>

      {basis && (
        <Typography
          variant="body2"
          color="text.secondary"
          data-testid="kennzahlen-footnote"
        >
          {basis.text}
        </Typography>
      )}

      <PageSection title="Wie gerechnet wird" data-testid="kennzahlen-notes">
        <ReportNotes notes={method} />
      </PageSection>
    </FinancePageLayout>
  )
}
