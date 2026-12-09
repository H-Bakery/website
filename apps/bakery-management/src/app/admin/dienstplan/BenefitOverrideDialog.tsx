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
  TextField,
  Typography,
} from '@mui/material'
import {
  deleteBenefitOverride,
  parseBenefitInput,
  saveBenefitOverride,
  wageToInput,
  type BenefitOverride,
} from '../../../lib/dienstplanApi'
import { formatMonthTitle } from '../../../lib/dienstplanCalendar'
import { useFullScreenDialog, useSubmit } from './AbsenceDialog'

export function BenefitOverrideDialog({
  employeeId,
  month,
  current,
  onClose,
  onDone,
}: {
  employeeId: number
  month: string
  current: BenefitOverride | null
  onClose: () => void
  onDone: () => void
}) {
  const titleId = React.useId()
  const fullScreen = useFullScreenDialog()
  const [meal, setMeal] = React.useState(wageToInput(current?.mealCents))
  const [voucher, setVoucher] = React.useState(
    wageToInput(current?.benefitCents)
  )
  const mealCents = parseBenefitInput(meal)
  const benefitCents = parseBenefitInput(voucher)
  const badMeal = Number.isNaN(mealCents)
  const badVoucher = Number.isNaN(benefitCents)
  const empty = mealCents === null && benefitCents === null
  const monthKey = month.slice(0, 7)
  const save = useSubmit(
    () =>
      saveBenefitOverride(employeeId, monthKey, { mealCents, benefitCents }),
    onDone
  )
  const remove = useSubmit(
    () => deleteBenefitOverride(employeeId, monthKey),
    onDone
  )
  const busy = save.busy || remove.busy
  const error = save.error || remove.error

  return (
    <Dialog
      open
      fullWidth
      fullScreen={fullScreen}
      maxWidth="xs"
      aria-labelledby={titleId}
      onClose={busy ? undefined : onClose}
    >
      <Box
        component="form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          if (!empty && !badMeal && !badVoucher && !busy) void save.submit()
        }}
      >
        <DialogTitle id={titleId}>
          Sachbezug ändern · {formatMonthTitle(month)}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography variant="body2">
              Lass ein Feld leer, um den berechneten Wert zu verwenden. Trag 0
              ein, wenn in diesem Monat nichts gewährt wurde.
            </Typography>
            <TextField
              label="Abweichender Verpflegungswert (€)"
              value={meal}
              error={badMeal}
              helperText={
                badMeal
                  ? 'Bitte einen Betrag ab 0 € mit höchstens zwei Nachkommastellen eingeben.'
                  : undefined
              }
              onChange={(event) => setMeal(event.target.value)}
              disabled={busy}
              inputProps={{ inputMode: 'decimal' }}
            />
            <TextField
              label="Abweichend gewährter Gutschein oder Sachbezug (€)"
              value={voucher}
              error={badVoucher}
              helperText={
                badVoucher
                  ? 'Bitte einen Betrag ab 0 € mit höchstens zwei Nachkommastellen eingeben.'
                  : undefined
              }
              onChange={(event) => setVoucher(event.target.value)}
              disabled={busy}
              inputProps={{ inputMode: 'decimal' }}
            />
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ flexWrap: 'wrap' }}>
          {current && (
            <Button
              color="error"
              sx={{ minHeight: 44, mr: 'auto' }}
              disabled={busy}
              onClick={() => void remove.submit()}
            >
              Abweichung löschen
            </Button>
          )}
          <Button sx={{ minHeight: 44 }} disabled={busy} onClick={onClose}>
            Abbrechen
          </Button>
          <Button
            type="submit"
            variant="contained"
            sx={{ minHeight: 44 }}
            disabled={busy || empty || badMeal || badVoucher}
          >
            Speichern
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  )
}
