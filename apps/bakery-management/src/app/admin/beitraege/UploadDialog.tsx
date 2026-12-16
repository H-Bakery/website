'use client'

import React, { useState } from 'react'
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
  Typography,
} from '@mui/material'
import {
  ARTEN,
  ART_LABELS,
  uploadMedium,
  type BeitragArt,
} from '../../../lib/beitraegeApi'
import { preorderErrorMessage } from '../../../lib/preordersApi'

/** „Foto/Video aus der Backstube“: Datei, Art, kurze Notiz → Anlass für den Assistenten. */
export function UploadDialog({
  file,
  onClose,
  onDone,
}: {
  file: File
  onClose: () => void
  onDone: () => void
}) {
  const [art, setArt] = useState<BeitragArt>('story')
  const [notiz, setNotiz] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const send = async () => {
    setBusy(true)
    setError(null)
    try {
      await uploadMedium(file, art, notiz)
      onDone()
    } catch (err) {
      setError(preorderErrorMessage(err, 'Das Hochladen hat nicht geklappt.'))
      setBusy(false)
    }
  }
  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>Foto/Video hochladen</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            {file.type.startsWith('video/') ? 'Video' : 'Foto'} ·{' '}
            {(file.size / 1024 / 1024).toFixed(1).replace('.', ',')} MB. Der
            Marketing-Assistent schreibt daraus einen Entwurf; freigegeben wird
            erst danach.
          </Typography>
          {error && <Alert severity="error">{error}</Alert>}
          <TextField
            select
            label="Wofür?"
            value={art}
            onChange={(e) => setArt(e.target.value as BeitragArt)}
            fullWidth
          >
            {ARTEN.map((a) => (
              <MenuItem key={a} value={a}>
                {ART_LABELS[a]}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="Kurze Notiz (optional)"
            value={notiz}
            onChange={(e) => setNotiz(e.target.value)}
            inputProps={{ maxLength: 280 }}
            multiline
            minRows={2}
            fullWidth
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={busy} sx={{ minHeight: 44 }}>
          Abbrechen
        </Button>
        <Button
          variant="contained"
          onClick={send}
          disabled={busy}
          sx={{ minHeight: 44 }}
        >
          {busy ? 'Wird hochgeladen …' : 'Hochladen'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
