'use client'

import React from 'react'
import { Box, Button, GlobalStyles } from '@mui/material'
import { Print as PrintIcon } from '@mui/icons-material'
import useLatestRequest from '../../../../../../components/analytics/useLatestRequest'
import {
  ErrorState,
  LoadingState,
  PageLayout,
} from '../../../../../../components/layout'
import {
  A4_PORTRAIT_SX,
  a4PortraitPageCss,
} from '../../../../../../components/layout/a4PortraitSheet'
import { AREA_LABELS, formatDateDe } from '../../../../../../lib/dienstplanApi'
import {
  fetchTrainingOverview,
  TRAINING_KIND_LABELS,
  TRAINING_STATE_LABELS,
  trainingLabel,
  type TrainingOverview,
} from '../../../../../../lib/trainingsApi'
import { messageOf } from '../../EmployeeDialog'

function TrainingSheet({ today, employees }: TrainingOverview) {
  const stand = `Stand ${formatDateDe(today)}`
  return (
    <Box
      data-testid="schulungsnachweis"
      sx={{
        ...A4_PORTRAIT_SX,
        overflowWrap: 'anywhere',
        '& h1': {
          m: 0,
          fontSize: '20pt',
          display: 'none',
          '@media print': { display: 'block' },
        },
        '& h2': { mt: '4mm', mb: '1mm', fontSize: '12pt', breakAfter: 'avoid' },
        '& p': { my: '1mm' },
        '& table': { width: '100%', borderCollapse: 'collapse' },
        '& th, & td': {
          textAlign: 'left',
          verticalAlign: 'top',
          p: '1mm',
          borderBottom: '1px solid #aaa',
        },
        '& tr': { breakInside: 'avoid' },
        '& ul': { my: '1mm', pl: '5mm' },
      }}
    >
      <style>{a4PortraitPageCss(`Schulungsnachweis · ${stand}`)}</style>
      <h1>Schulungsnachweis</h1>
      <p>{stand}</p>
      {employees.length === 0 && <p>Keine aktiven Mitarbeiter.</p>}
      {employees.map((employee) => (
        <section key={employee.id}>
          <h2>
            {employee.displayName} · {AREA_LABELS[employee.area]}
          </h2>
          {!employee.required && (
            <p>Für diesen Bereich sind keine Pflichtschulungen hinterlegt.</p>
          )}
          {employee.obligations.length > 0 && (
            <table
              aria-label={`${
                employee.required ? 'Pflichtschulungen' : 'Fälligkeiten'
              } für ${employee.displayName}`}
            >
              <thead>
                <tr>
                  <th scope="col">Art</th>
                  <th scope="col">Letztes Datum</th>
                  <th scope="col">Fällig am</th>
                  <th scope="col">Zustand</th>
                </tr>
              </thead>
              <tbody>
                {employee.obligations.map(({ kind, last, due, state }) => (
                  <tr key={kind}>
                    <th scope="row">{TRAINING_KIND_LABELS[kind]}</th>
                    <td>{last ? formatDateDe(last) : '—'}</td>
                    <td>{due ? formatDateDe(due) : '—'}</td>
                    <td>{TRAINING_STATE_LABELS[state]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {employee.warnings.map(({ code, message }) => (
            <p key={code}>{message}</p>
          ))}
          {employee.trainings.length > 0 ? (
            <ul aria-label={`Erfasste Schulungen für ${employee.displayName}`}>
              {employee.trainings.map((row) => (
                <li key={row.id}>
                  {formatDateDe(row.date)} · {trainingLabel(row)}
                </li>
              ))}
            </ul>
          ) : (
            <p>Keine Schulungen eingetragen.</p>
          )}
        </section>
      ))}
    </Box>
  )
}

export default function SchulungsnachweisClient() {
  const { data, loading, error, reload } = useLatestRequest(
    fetchTrainingOverview,
    []
  )
  return (
    <>
      <GlobalStyles
        styles={{
          '@media print': {
            'html, body': {
              background: '#fff !important',
              color: '#111 !important',
              colorScheme: 'light',
            },
          },
        }}
      />
      <Box sx={{ mb: 3, '@media print': { display: 'none' } }}>
        <PageLayout
          title="Schulungsnachweis"
          back={{ href: '/admin/dienstplan/mitarbeiter', label: 'Mitarbeiter' }}
          actions={
            <Button
              variant="contained"
              startIcon={<PrintIcon />}
              disabled={!data}
              onClick={() => window.print()}
            >
              Drucken / als PDF speichern
            </Button>
          }
        >
          {loading && <LoadingState label="Schulungsnachweis wird geladen …" />}
          {!!error && (
            <ErrorState
              message={messageOf(
                error,
                'Der Schulungsnachweis konnte nicht geladen werden.'
              )}
              onRetry={reload}
            />
          )}
        </PageLayout>
      </Box>
      {data && <TrainingSheet {...data} />}
    </>
  )
}
