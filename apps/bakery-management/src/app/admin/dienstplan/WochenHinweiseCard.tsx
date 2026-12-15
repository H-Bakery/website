'use client'

import React from 'react'
import { Alert, Box, Button, Paper, TextField, Typography } from '@mui/material'
import { useOptionalSession } from '../../../lib/session'
import {
  fetchHinweise,
  saveHinweise,
  type WochenHinweise,
} from '../../../lib/wochenplanApi'

/**
 * „Hinweise der Woche“ (TASK-097): freier Text für den Wochenplan, den Anna
 * am Montag an die Mitarbeitergruppe schickt. Eingabe bis Sonntagabend.
 * Gehört zur gezeigten Woche (`week` = `JJJJ-Www`).
 */
function HinweiseKarte({ week, label }: { week: string; label: string }) {
  const [saved, setSaved] = React.useState<WochenHinweise | null>(null)
  const [text, setText] = React.useState('')
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [done, setDone] = React.useState(false)

  React.useEffect(() => {
    let alive = true
    setSaved(null)
    setError(null)
    setDone(false)
    fetchHinweise(week).then(
      (value) => {
        if (!alive) return
        setSaved(value)
        setText(value.text ?? '')
      },
      (e: unknown) => {
        if (alive) {
          setText('')
          setError(
            e instanceof Error
              ? e.message
              : 'Hinweise konnten nicht geladen werden.'
          )
        }
      }
    )
    return () => {
      alive = false
    }
  }, [week])

  const max = saved?.maxZeichen ?? 1500
  const dirty = (saved?.text ?? '') !== text.trim()
  const save = async () => {
    setBusy(true)
    setError(null)
    setDone(false)
    try {
      const value = await saveHinweise(week, text.trim() === '' ? null : text)
      setSaved(value)
      setText(value.text ?? '')
      setDone(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Speichern fehlgeschlagen.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-labelledby="wochenhinweise-titel"
      data-testid="wochenhinweise"
      sx={{
        px: { xs: 1.5, sm: 2 },
        py: 1.25,
        '@media print': { display: 'none' },
      }}
    >
      <Typography
        id="wochenhinweise-titel"
        variant="subtitle1"
        component="h2"
        sx={{ fontWeight: 600 }}
      >
        Hinweise der Woche ({label})
      </Typography>
      <Typography variant="caption" color="text.secondary" display="block">
        Steht im Wochenplan, den die Mitarbeitergruppe am Montag bekommt.
        Eintragen bis Sonntagabend.
      </Typography>
      <TextField
        multiline
        minRows={3}
        fullWidth
        size="small"
        sx={{ mt: 1 }}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setDone(false)
        }}
        inputProps={{ 'aria-label': 'Hinweise der Woche', maxLength: max }}
        helperText={`${Array.from(text).length} / ${max} Zeichen`}
      />
      {error && (
        <Alert severity="error" sx={{ mt: 1 }}>
          {error}
        </Alert>
      )}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mt: 1 }}>
        <Button
          variant="contained"
          size="small"
          onClick={() => void save()}
          disabled={busy || !dirty}
        >
          Speichern
        </Button>
        {done && (
          <Typography variant="body2" color="success.main" role="status">
            Gespeichert.
          </Typography>
        )}
      </Box>
    </Paper>
  )
}

/** Nur für den Inhaber: andere Rollen dürfen die Hinweise nicht lesen (403) und sehen die Karte nicht. */
export function WochenHinweiseCard(props: { week: string; label: string }) {
  const session = useOptionalSession()
  if (session?.user?.role !== 'inhaber') return null
  return <HinweiseKarte {...props} />
}
