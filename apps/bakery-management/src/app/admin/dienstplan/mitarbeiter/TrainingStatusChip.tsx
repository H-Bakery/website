import { Chip } from '@mui/material'
import {
  TRAINING_STATE_LABELS,
  type TrainingState,
} from '../../../../lib/trainingsApi'

const COLORS = {
  ok: 'success',
  bald: 'warning',
  ueberfaellig: 'error',
  offen: 'default',
} as const

export default function TrainingStatusChip({
  state,
  summary,
}: {
  state: TrainingState | null | undefined
  summary?: boolean
}) {
  if (!state) return null
  const label = TRAINING_STATE_LABELS[state]
  return (
    <Chip
      component="span"
      size="small"
      // Gefüllt: Text in `contrastText` auf `*.main` (Kontrast auch auf
      // Fokus-/Hover-Hintergrund der Zeile); „offen“ bleibt neutral umrandet.
      variant={state === 'offen' ? 'outlined' : 'filled'}
      color={COLORS[state]}
      label={summary ? `Schulung ${label.toLocaleLowerCase('de-DE')}` : label}
    />
  )
}
