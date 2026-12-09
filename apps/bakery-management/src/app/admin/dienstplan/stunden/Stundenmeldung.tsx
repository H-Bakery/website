'use client'

import React from 'react'
import { createPortal } from 'react-dom'
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  GlobalStyles,
  Typography,
} from '@mui/material'
import { ApiError } from '@bakery/shared/data-access'
import useLatestRequest from '../../../../components/analytics/useLatestRequest'
import { describeAuthError } from '../../../../components/auth/authErrors'
import {
  PrintDocument,
  PrintHeader,
} from '../../../../components/finance/FinancePrint'
import { formatDateDe } from '../../../../lib/dienstplanApi'
import { monthLabel } from './lohnAbrechnungApi'
import {
  confirmHoursReport,
  downloadHoursReport,
  fetchHoursReport,
  type HoursReport,
} from './stundenmeldungApi'

const timestamp = new Intl.DateTimeFormat('de-DE', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Berlin',
})

function statusText({ status, confirmation }: HoursReport): string {
  if (status === 'changed') return 'geändert seit Bestätigung'
  if (status === 'open' || !confirmation) return 'offen'
  const { confirmedAt, displayName, confirmedBy } = confirmation
  return `bestätigt am ${timestamp.format(new Date(confirmedAt))} von ${
    displayName ?? `Benutzerkonto ${confirmedBy}`
  }`
}

function clock(minutes: number) {
  return [Math.floor(minutes / 60), minutes % 60]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')
}

function windowLabel(window: [number, number, true?] | null) {
  if (!window) return 'offen'
  const [from, to, overnight] = window
  const time = from === to ? 'ganztägig' : `${clock(from)}–${clock(to)} Uhr`
  return overnight ? `${time} (am Folgetag bei Beginn vor Mitternacht)` : time
}

function ReportRows({
  report,
  showAbsenceConflicts = false,
}: {
  report: HoursReport
  showAbsenceConflicts?: boolean
}) {
  if (!report.rows.length) return <p>Keine Beschäftigten in diesem Monat.</p>
  return report.rows.map((row) => (
    <Box
      component="section"
      key={row.employeeId}
      sx={{
        py: 1.5,
        borderBottom: 1,
        borderColor: 'divider',
        overflowWrap: 'anywhere',
        '@media print': {
          breakInside: 'avoid',
          borderColor: '#cfcfcf',
          py: '2mm',
        },
      }}
    >
      <Typography component="h3" variant="subtitle1" fontWeight={700}>
        {row.displayName}
      </Typography>
      <Box
        component="dl"
        sx={{
          m: 0,
          display: 'grid',
          gap: 1,
          gridTemplateColumns: {
            xs: 'repeat(2, minmax(0, 1fr))',
            sm: 'repeat(3, minmax(0, 1fr))',
          },
          '@media print': {
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: '1mm',
          },
          '& dd': { m: 0, fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
        }}
      >
        {report.columns.map((column, i) => (
          <div key={column}>
            <dt>{column}</dt>
            <dd>{row.cells[i]}</dd>
          </div>
        ))}
      </Box>
      {row.nightWindows.length > 0 && (
        <Typography variant="body2" sx={{ mt: 1 }}>
          Fenster für Nachtstunden 25 % ·{' '}
          {row.nightWindows.map(windowLabel).join(' · ')}
        </Typography>
      )}
      {row.nightWorkWarning && (
        <Typography variant="body2" sx={{ mt: 0.5 }}>
          {row.nightWorkWarning}
        </Typography>
      )}
      {showAbsenceConflicts && row.absenceConflicts?.length > 0 && (
        <Typography variant="body2" sx={{ mt: 0.5 }}>
          Schicht und eingetragene Abwesenheit am{' '}
          {row.absenceConflicts
            .map(
              ({ date, type }) =>
                `${formatDateDe(date)} (${
                  type === 'urlaub' ? 'Urlaub' : 'Abwesend'
                })`
            )
            .join(', ')}
          . Für diese Tage zählen die Schichtstunden.
        </Typography>
      )}
    </Box>
  ))
}

function PrintReport({ report }: { report: HoursReport }) {
  const created = timestamp.format(new Date())
  const confirmed = report.confirmation
    ? timestamp.format(new Date(report.confirmation.confirmedAt))
    : 'offen'
  return createPortal(
    <Box
      id="stundenmeldung-druck"
      sx={{
        display: 'none',
        '@media print': { display: 'block' },
        '& .fp-meta': {
          maxWidth: '40%',
          whiteSpace: 'normal',
          overflowWrap: 'anywhere',
          gridTemplateColumns: 'auto minmax(0, 1fr)',
        },
      }}
    >
      <GlobalStyles
        styles={{
          '@media print': {
            'body > :not(#stundenmeldung-druck)': {
              display: 'none !important',
            },
            'html, body': {
              overflow: 'visible !important',
              height: 'auto !important',
              margin: '0 !important',
              backgroundColor: '#fff !important',
              colorScheme: 'light',
            },
            body: { padding: '0 !important' },
          },
        }}
      />
      <PrintDocument
        footer={`Erstellt am ${created} · bestätigt am ${confirmed}`}
        data-testid="stundenmeldung-druck"
      >
        <PrintHeader
          title={`Stundenmeldung ${monthLabel(
            report.month
          )} - für den Steuerberater`}
          subtitle={`${report.sourceLabel} · ${report.pauseNote}`}
          meta={[['Status', statusText(report)]]}
        />
        <ReportRows report={report} />
      </PrintDocument>
    </Box>,
    document.body
  )
}

function ReportDialog({
  month,
  onClose,
}: {
  month: string
  onClose: () => void
}) {
  const { data, error, loading, reload } = useLatestRequest(
    () => fetchHoursReport(month),
    [month]
  )
  const [saved, setSaved] = React.useState<HoursReport | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [actionError, setActionError] = React.useState<string | null>(null)
  const report = saved ?? data
  const usable = report && !loading && !error && !busy

  async function perform(action: () => Promise<void>, fallback: string) {
    setBusy(true)
    setActionError(null)
    try {
      await action()
    } catch (issue) {
      setActionError(describeAuthError(issue, fallback))
      if (
        issue instanceof ApiError &&
        (issue.code === 'hours_report_changed' ||
          issue.code === 'stundenmeldung_changed')
      ) {
        setSaved(null)
        reload()
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      aria-labelledby="stundenmeldung-vorschau"
      maxWidth="md"
      fullWidth
    >
      <DialogTitle id="stundenmeldung-vorschau">
        Stundenmeldung {monthLabel(month)}
      </DialogTitle>
      <DialogContent dividers>
        {loading && (
          <Typography role="status">Stundenmeldung wird geladen …</Typography>
        )}
        {!!error && (
          <Alert
            severity="error"
            action={
              <Button color="inherit" onClick={reload}>
                Erneut laden
              </Button>
            }
          >
            {describeAuthError(
              error,
              'Die Stundenmeldung konnte nicht geladen werden.'
            )}
          </Alert>
        )}
        {actionError && <Alert severity="error">{actionError}</Alert>}
        {report && !loading && !error && (
          <>
            <Typography role="status" fontWeight={700}>
              {statusText(report)}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {report.sourceLabel} · {report.pauseNote}
            </Typography>
            <ReportRows report={report} showAbsenceConflicts />
            <PrintReport report={report} />
          </>
        )}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 0.5 }}>
        <Button sx={{ minHeight: 44 }} onClick={onClose}>
          Schließen
        </Button>
        <Button
          sx={{ minHeight: 44 }}
          disabled={!usable}
          onClick={() => {
            if (!report) return
            void perform(
              () => downloadHoursReport(month, report.checksum),
              'Die CSV-Datei konnte nicht geladen werden.'
            )
          }}
        >
          CSV herunterladen
        </Button>
        <Button
          sx={{ minHeight: 44 }}
          disabled={!usable}
          onClick={() => window.print()}
        >
          Drucken / als PDF speichern
        </Button>
        <Button
          variant="contained"
          sx={{ minHeight: 44 }}
          disabled={!usable || report?.status === 'confirmed'}
          onClick={() => {
            if (!report) return
            void perform(
              async () =>
                setSaved(await confirmHoursReport(month, report.checksum)),
              'Die Stundenmeldung konnte nicht bestätigt werden.'
            )
          }}
        >
          Bestätigen
        </Button>
      </DialogActions>
    </Dialog>
  )
}

export function Stundenmeldung({ month }: { month: string }) {
  const [open, setOpen] = React.useState(false)
  return (
    <>
      <Button
        variant="outlined"
        sx={{ minHeight: 44 }}
        onClick={() => setOpen(true)}
      >
        Stundenmeldung
      </Button>
      {open && <ReportDialog month={month} onClose={() => setOpen(false)} />}
    </>
  )
}
