'use client'

import { useState } from 'react'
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
import { backzettelErrorText } from '../../../lib/backstubeErrors'
import {
  EXPERIMENT_OUTCOMES,
  EXPERIMENT_STATUS,
  saveExperiment,
  saveZielband,
  type Experiment,
  type ExperimentInput,
  type WochenKachel,
} from '../../../lib/kennzahlenWocheApi'

function parseBoundary(input: string): number | null {
  const value = input.trim().replace(',', '.')
  if (!value) return null
  if (
    !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value) ||
    !Number.isFinite(Number(value))
  ) {
    throw new Error('Bitte die Grenzen als gültige Zahlen eingeben.')
  }
  return Number(value)
}

function inputBoundary(value: number | null | undefined) {
  return value == null
    ? ''
    : value.toLocaleString('de-DE', {
        useGrouping: false,
        maximumSignificantDigits: 17,
      })
}

export function ZielbandDialog({
  tile,
  close,
  saved,
}: {
  tile: WochenKachel
  close: () => void
  saved: () => void
}) {
  const [min, setMin] = useState(inputBoundary(tile.zielband?.min))
  const [max, setMax] = useState(inputBoundary(tile.zielband?.max))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(remove: boolean) {
    setError('')
    setBusy(true)
    try {
      await saveZielband(
        tile.key,
        remove ? null : { min: parseBoundary(min), max: parseBoundary(max) }
      )
      saved()
    } catch (error) {
      setError(
        backzettelErrorText(
          error,
          'Das Zielband konnte nicht gespeichert werden.'
        )
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onClose={busy ? undefined : close}
      fullWidth
      maxWidth="xs"
      aria-labelledby="zielband-titel"
      PaperProps={{
        component: 'form',
        onSubmit: (event: React.FormEvent) => {
          event.preventDefault()
          void submit(false)
        },
      }}
    >
      <DialogTitle id="zielband-titel">Zielband für {tile.titel}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField
            autoFocus
            label="Untergrenze"
            value={min}
            onChange={(e) => setMin(e.target.value)}
            inputProps={{ inputMode: 'decimal' }}
            disabled={busy}
          />
          <TextField
            label="Obergrenze"
            value={max}
            onChange={(e) => setMax(e.target.value)}
            inputProps={{ inputMode: 'decimal' }}
            disabled={busy}
            helperText={
              tile.einheit === '%'
                ? 'Grenzen in Prozent eingeben.'
                : 'Eine Grenze genügt.'
            }
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap' }}>
        {tile.zielband && (
          <Button
            color="error"
            disabled={busy}
            onClick={() => void submit(true)}
          >
            Ziel löschen
          </Button>
        )}
        <Button onClick={close} disabled={busy}>
          Abbrechen
        </Button>
        <Button type="submit" variant="contained" disabled={busy}>
          Ziel speichern
        </Button>
      </DialogActions>
    </Dialog>
  )
}

const EMPTY_EXPERIMENT: ExperimentInput = {
  hypothese: '',
  messgroesse: '',
  start: '',
  ende: '',
  status: 'geplant',
  ergebnis: null,
  bewertung: null,
}

export function ExperimentDialog({
  experiment,
  close,
  saved,
}: {
  experiment: Experiment | null
  close: () => void
  saved: (experiment: Experiment) => void
}) {
  const [draft, setDraft] = useState<ExperimentInput>(
    experiment ?? EMPTY_EXPERIMENT
  )
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof ExperimentInput>(
    key: K,
    value: ExperimentInput[K]
  ) => setDraft((old) => ({ ...old, [key]: value }))

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const {
        hypothese,
        messgroesse,
        start,
        ende,
        status,
        ergebnis,
        bewertung,
      } = draft
      saved(
        await saveExperiment(
          { hypothese, messgroesse, start, ende, status, ergebnis, bewertung },
          experiment?.id
        )
      )
    } catch (error) {
      setError(
        backzettelErrorText(
          error,
          'Das Experiment konnte nicht gespeichert werden.'
        )
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onClose={busy ? undefined : close}
      fullWidth
      maxWidth="sm"
      aria-labelledby="experiment-titel"
      PaperProps={{ component: 'form', onSubmit: submit }}
    >
      <DialogTitle id="experiment-titel">
        {experiment ? 'Experiment bearbeiten' : 'Experiment anlegen'}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField
            label="Hypothese"
            autoFocus
            required
            multiline
            minRows={2}
            value={draft.hypothese}
            disabled={busy}
            onChange={(e) => set('hypothese', e.target.value)}
          />
          <TextField
            label="Messgröße"
            required
            value={draft.messgroesse}
            disabled={busy}
            onChange={(e) => set('messgroesse', e.target.value)}
          />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Start"
              type="date"
              InputLabelProps={{ shrink: true }}
              required
              fullWidth
              disabled={busy}
              value={draft.start}
              onChange={(e) => set('start', e.target.value)}
            />
            <TextField
              label="Ende"
              type="date"
              InputLabelProps={{ shrink: true }}
              required
              fullWidth
              disabled={busy}
              value={draft.ende}
              onChange={(e) => set('ende', e.target.value)}
            />
          </Stack>
          <TextField
            select
            label="Status"
            value={draft.status}
            disabled={busy}
            onChange={(e) =>
              set('status', e.target.value as ExperimentInput['status'])
            }
          >
            {Object.entries(EXPERIMENT_STATUS).map(([key, label]) => (
              <MenuItem value={key} key={key}>
                {label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="Ergebnis"
            multiline
            minRows={2}
            value={draft.ergebnis ?? ''}
            disabled={busy}
            onChange={(e) => set('ergebnis', e.target.value || null)}
          />
          <TextField
            select
            label="Bewertung"
            value={draft.bewertung ?? ''}
            disabled={busy}
            onChange={(e) =>
              set(
                'bewertung',
                (e.target.value || null) as ExperimentInput['bewertung']
              )
            }
          >
            <MenuItem value="">Offen</MenuItem>
            {Object.entries(EXPERIMENT_OUTCOMES).map(([key, label]) => (
              <MenuItem value={key} key={key}>
                {label}
              </MenuItem>
            ))}
          </TextField>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={busy}>
          Abbrechen
        </Button>
        <Button type="submit" variant="contained" disabled={busy}>
          Experiment speichern
        </Button>
      </DialogActions>
    </Dialog>
  )
}
