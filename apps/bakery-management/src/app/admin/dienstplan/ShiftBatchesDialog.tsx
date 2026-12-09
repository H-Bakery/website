'use client'
import React from 'react'
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from '@mui/material'
import {
  fetchShiftBatches,
  formatDateDe,
  type ShiftBatch,
} from '../../../lib/dienstplanApi'
import { ErrorState, LoadingState } from '../../../components/layout'
import { useFullScreenDialog } from './AbsenceDialog'

export default function ShiftBatchesDialog({
  onClose,
  onUndo,
  undoing,
  undoError,
}: {
  onClose: () => void
  onUndo: (batchId: number) => void
  undoing: boolean
  undoError: string | null
}) {
  const fullScreen = useFullScreenDialog()
  const [batches, setBatches] = React.useState<ShiftBatch[] | null>(null)
  const [loadError, setLoadError] = React.useState(false)
  const [attempt, setAttempt] = React.useState(0)

  React.useEffect(() => {
    let cancelled = false
    fetchShiftBatches().then(
      (list) => {
        if (!cancelled) setBatches(list)
      },
      () => {
        if (!cancelled) setLoadError(true)
      }
    )
    return () => {
      cancelled = true
    }
  }, [attempt])

  return (
    <Dialog
      open
      onClose={undoing ? undefined : onClose}
      fullWidth
      maxWidth="sm"
      fullScreen={fullScreen}
    >
      <DialogTitle>Letzte Wiederholungen</DialogTitle>
      <DialogContent>
        {undoError && <Alert severity="error">{undoError}</Alert>}
        {loadError ? (
          <ErrorState
            message="Die Wiederholungen konnten nicht geladen werden."
            onRetry={() => {
              setLoadError(false)
              setAttempt((value) => value + 1)
            }}
          />
        ) : !batches ? (
          <LoadingState label="Wiederholungen werden geladen …" />
        ) : batches.length === 0 ? (
          <Typography>Es gibt noch keine Wiederholungen.</Typography>
        ) : (
          <Stack
            component="ul"
            spacing={1.5}
            sx={{ listStyle: 'none', p: 0, m: 0 }}
          >
            {batches.map((batch) => (
              <BatchRow
                key={batch.id}
                batch={batch}
                onUndo={onUndo}
                undoing={undoing}
              />
            ))}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button disabled={undoing} onClick={onClose}>
          Schließen
        </Button>
      </DialogActions>
    </Dialog>
  )
}

function BatchRow({
  batch,
  onUndo,
  undoing,
}: {
  batch: ShiftBatch
  onUndo: (batchId: number) => void
  undoing: boolean
}) {
  const period = `${formatDateDe(batch.from)} – ${formatDateDe(batch.to)}`
  return (
    <Box component="li" sx={{ borderBottom: 1, borderColor: 'divider', pb: 1 }}>
      <Typography variant="subtitle2">{period}</Typography>
      <Typography variant="body2">
        {batch.count} angelegt · {batch.remainingCount} noch vorhanden
        {batch.undone && ' · Rückgängig gemacht'}
      </Typography>
      {!batch.undone && batch.remainingCount > 0 && (
        <Button
          size="small"
          aria-label={`Wiederholung ${period} rückgängig machen`}
          disabled={undoing}
          onClick={() => onUndo(batch.id)}
        >
          Rückgängig
        </Button>
      )}
    </Box>
  )
}
