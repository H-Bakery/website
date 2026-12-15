'use client'

import React, { useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
} from '@mui/material'
import { reportSoldOut } from '../../../lib/beitraegeApi'
import { fetchCatalogue, preorderErrorMessage } from '../../../lib/preordersApi'
import type { CatalogueProduct } from '../../../lib/preordersTypes'

type Menge = 'wenig' | 'ausverkauft'

/** „Ausverkauf melden“ (Verkauf): was ist noch da, ab wann, optional Rabatt. */
export function AusverkaufDialog({
  onClose,
  onDone,
}: {
  onClose: () => void
  onDone: () => void
}) {
  const [catalogue, setCatalogue] = useState<CatalogueProduct[]>([])
  const [chosen, setChosen] = useState<Record<string, Menge>>({})
  const [ab, setAb] = useState('')
  const [rabatt, setRabatt] = useState('')
  const [notiz, setNotiz] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    fetchCatalogue().then(
      (list) => active && setCatalogue(list),
      (err) =>
        active &&
        setError(
          preorderErrorMessage(
            err,
            'Das Sortiment konnte nicht geladen werden.'
          )
        )
    )
    return () => {
      active = false
    }
  }, [])

  const toggle = (id: string, on: boolean) =>
    setChosen((prev) => {
      const next = { ...prev }
      if (on) next[id] = 'ausverkauft'
      else delete next[id]
      return next
    })

  const ids = Object.keys(chosen)
  const send = async () => {
    setBusy(true)
    setError(null)
    try {
      await reportSoldOut({
        produkte: ids.map((productId) => ({
          productId,
          menge: chosen[productId],
        })),
        ...(ab ? { ab } : {}),
        ...(rabatt ? { rabattProzent: Number(rabatt) } : {}),
        ...(notiz.trim() ? { notiz: notiz.trim() } : {}),
      })
      onDone()
    } catch (err) {
      setError(preorderErrorMessage(err, 'Die Meldung hat nicht geklappt.'))
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>Ausverkauf melden</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          {catalogue.map((p) => (
            <Stack
              key={p.productId}
              direction="row"
              spacing={1}
              alignItems="center"
              justifyContent="space-between"
            >
              <FormControlLabel
                control={
                  <Checkbox
                    checked={p.productId in chosen}
                    onChange={(e) => toggle(p.productId, e.target.checked)}
                  />
                }
                label={p.name}
                sx={{ minHeight: 44, flex: 1 }}
              />
              {p.productId in chosen && (
                <TextField
                  select
                  size="small"
                  value={chosen[p.productId]}
                  onChange={(e) =>
                    setChosen((prev) => ({
                      ...prev,
                      [p.productId]: e.target.value as Menge,
                    }))
                  }
                  inputProps={{ 'aria-label': `Menge ${p.name}` }}
                  sx={{ minWidth: 150 }}
                >
                  <MenuItem value="ausverkauft">ausverkauft</MenuItem>
                  <MenuItem value="wenig">nur noch wenig</MenuItem>
                </TextField>
              )}
            </Stack>
          ))}
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField
              label="Ab wann (Uhrzeit)"
              type="time"
              value={ab}
              onChange={(e) => setAb(e.target.value)}
              InputLabelProps={{ shrink: true }}
              fullWidth
            />
            <TextField
              label="Rabatt in % (optional)"
              type="number"
              value={rabatt}
              onChange={(e) => setRabatt(e.target.value)}
              inputProps={{ min: 5, max: 70, step: 1 }}
              fullWidth
            />
          </Stack>
          <TextField
            label="Notiz (optional)"
            value={notiz}
            onChange={(e) => setNotiz(e.target.value)}
            inputProps={{ maxLength: 280 }}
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
          disabled={busy || ids.length === 0}
          sx={{ minHeight: 44 }}
        >
          Melden
        </Button>
      </DialogActions>
    </Dialog>
  )
}
