'use client'

import React from 'react'
import { Add as AddIcon } from '@mui/icons-material'
import { Alert, Box, Button, Stack, Typography } from '@mui/material'
import useLatestRequest from '../../../../../components/analytics/useLatestRequest'
import {
  ErrorState,
  LoadingState,
  PageSection,
} from '../../../../../components/layout'
import { formatDateDe, type Employee } from '../../../../../lib/dienstplanApi'
import {
  fetchTrainingProfile,
  TRAINING_KIND_LABELS,
  trainingLabel,
  type Training,
} from '../../../../../lib/trainingsApi'
import { messageOf } from '../EmployeeDialog'
import TrainingStatusChip from '../TrainingStatusChip'
import TrainingDialog from './TrainingDialog'

export default function TrainingsSection({
  employee,
  disabled,
}: {
  employee: Pick<Employee, 'id' | 'area' | 'entryDate'>
  disabled: boolean
}) {
  const { id, area, entryDate } = employee
  const { data, loading, error, reload } = useLatestRequest(
    () => fetchTrainingProfile(id),
    [id, area, entryDate]
  )
  const [dialog, setDialog] = React.useState<'new' | Training | null>(null)
  const [notice, setNotice] = React.useState('')
  const ready = !!data && !loading && !error
  const canEdit = ready && !disabled

  return (
    <PageSection
      anchorId="schulungen"
      title="Schulungen"
      actions={
        <Button
          size="small"
          startIcon={<AddIcon />}
          sx={{ minHeight: 44 }}
          disabled={!canEdit}
          onClick={() => setDialog('new')}
        >
          Schulung eintragen
        </Button>
      }
    >
      {notice && (
        <Alert severity="success" onClose={() => setNotice('')}>
          {notice}
        </Alert>
      )}
      {loading && <LoadingState label="Schulungen werden geladen …" />}
      {!!error && (
        <ErrorState
          message={messageOf(
            error,
            'Die Schulungen konnten nicht geladen werden.'
          )}
          onRetry={reload}
        />
      )}
      {ready && (
        <Stack spacing={2}>
          {!data.required && (
            <Typography variant="body2" color="text.secondary">
              Für diesen Bereich sind keine Pflichtschulungen hinterlegt.
              Erfasste Schulungen zeigen trotzdem ihre Fälligkeit.
            </Typography>
          )}
          {data.obligations.map(({ kind, last, due, state }) => (
            <Stack
              key={kind}
              direction="row"
              useFlexGap
              flexWrap="wrap"
              spacing={1}
              alignItems="center"
            >
              <Typography variant="body2">
                <strong>{TRAINING_KIND_LABELS[kind]}</strong>
                {' · '}
                {last
                  ? `Zuletzt am ${formatDateDe(last)}`
                  : 'Noch kein Eintrag'}
                {due && ` · Fällig am ${formatDateDe(due)}`}
              </Typography>
              <TrainingStatusChip state={state} />
            </Stack>
          ))}
          {data.warnings.map(({ code, message }) => (
            <Alert key={code} severity="warning">
              {message}
            </Alert>
          ))}
          {data.trainings.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              Keine Schulungen eingetragen.
            </Typography>
          ) : (
            <Stack
              component="ul"
              sx={{
                listStyle: 'none',
                p: 0,
                m: 0,
                borderTop: 1,
                borderColor: 'divider',
              }}
            >
              {data.trainings.map((row) => {
                const description = `${trainingLabel(row)} am ${formatDateDe(
                  row.date
                )}`
                return (
                  <Box
                    key={row.id}
                    component="li"
                    sx={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 1,
                      borderBottom: 1,
                      borderColor: 'divider',
                    }}
                  >
                    <Typography
                      variant="body2"
                      sx={{ overflowWrap: 'anywhere' }}
                    >
                      {description}
                    </Typography>
                    <Button
                      size="small"
                      color="error"
                      sx={{
                        minHeight: 44,
                        '@media print': { display: 'none' },
                      }}
                      aria-label={`${description} löschen`}
                      disabled={!canEdit}
                      onClick={() => setDialog(row)}
                    >
                      Löschen
                    </Button>
                  </Box>
                )
              })}
            </Stack>
          )}
        </Stack>
      )}
      {dialog && data && (
        <TrainingDialog
          employeeId={id}
          today={data.today}
          training={dialog === 'new' ? undefined : dialog}
          onClose={() => setDialog(null)}
          onDone={() => {
            setNotice(
              dialog === 'new' ? 'Schulung erfasst.' : 'Schulung gelöscht.'
            )
            setDialog(null)
            reload()
          }}
        />
      )}
    </PageSection>
  )
}
