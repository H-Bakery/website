'use client'

import React from 'react'
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
} from '@mui/material'
import { formatDateDe } from '../../../../../lib/dienstplanApi'
import {
  createTraining,
  deleteTraining,
  TRAINING_KIND_LABELS,
  trainingLabel,
  type Training,
  type TrainingKind,
} from '../../../../../lib/trainingsApi'
import { useSubmit } from '../../AbsenceDialog'

export default function TrainingDialog({
  employeeId,
  today,
  training,
  onClose,
  onDone,
}: {
  employeeId: number
  today: string
  training?: Training
  onClose: () => void
  onDone: () => void
}) {
  const titleId = React.useId()
  const [kind, setKind] = React.useState<TrainingKind>('hygieneschulung')
  const [date, setDate] = React.useState(today)
  const [title, setTitle] = React.useState('')
  const { busy, error, submit } = useSubmit(
    () =>
      training
        ? deleteTraining(employeeId, training.id)
        : createTraining(employeeId, {
            kind,
            date,
            ...(kind === 'sonstige' ? { title } : {}),
          }),
    onDone
  )

  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      fullWidth
      maxWidth="xs"
      aria-labelledby={titleId}
      PaperProps={{ component: 'form', onSubmit: submit }}
    >
      <DialogTitle id={titleId}>
        {training ? 'Schulung löschen?' : 'Schulung eintragen'}
      </DialogTitle>
      <DialogContent>
        {training ? (
          `${trainingLabel(training)} am ${formatDateDe(
            training.date
          )} löschen?`
        ) : (
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField
              select
              label="Art"
              value={kind}
              onChange={(event) => setKind(event.target.value as TrainingKind)}
              disabled={busy}
            >
              {Object.entries(TRAINING_KIND_LABELS).map(([value, label]) => (
                <MenuItem key={value} value={value} sx={{ minHeight: 44 }}>
                  {label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Datum"
              type="date"
              required
              value={date}
              InputLabelProps={{ shrink: true }}
              inputProps={{ max: today }}
              onChange={(event) => setDate(event.target.value)}
              disabled={busy}
            />
            {kind === 'sonstige' && (
              <TextField
                label="Titel"
                required
                value={title}
                inputProps={{ maxLength: 120 }}
                onChange={(event) => setTitle(event.target.value)}
                disabled={busy}
              />
            )}
          </Stack>
        )}
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button
          sx={{ minHeight: 44 }}
          onClick={onClose}
          disabled={busy}
          autoFocus={!!training}
        >
          Abbrechen
        </Button>
        <Button
          sx={{ minHeight: 44 }}
          type="submit"
          color={training ? 'error' : 'primary'}
          disabled={
            busy ||
            (!training &&
              (!date || date > today || (kind === 'sonstige' && !title.trim())))
          }
        >
          {training ? 'Löschen' : 'Speichern'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
