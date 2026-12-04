'use client'

import { useEffect, useRef } from 'react'
import { Button, Stack, TextField } from '@mui/material'
import { periodStart, stepPeriod } from '../../../../lib/dienstplanCalendar'

export function defaultContractDate(
  today: string,
  entryDate: string | null
): string {
  const first = periodStart('monat', today)
  return entryDate && entryDate > first ? entryDate : first
}

export function isContractDateError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code
  return (
    typeof code === 'string' &&
    (code.startsWith('valid_from_') || code === 'contract_exists')
  )
}

export function ContractDateField({
  today,
  value,
  onChange,
  error,
  disabled,
}: {
  today: string
  value: string
  onChange: (value: string) => void
  error?: string | null
  disabled?: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (error) inputRef.current?.focus()
  }, [error])

  return (
    <Stack spacing={0.75} sx={{ minWidth: 0 }}>
      <TextField
        label="Gültig ab"
        inputRef={inputRef}
        type="date"
        disabled={disabled}
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        InputLabelProps={{ shrink: true }}
        error={!!error}
        helperText={error}
        fullWidth
      />
      <Stack direction="row" useFlexGap flexWrap="wrap" spacing={0.5}>
        <Button
          size="small"
          disabled={disabled}
          sx={{ minHeight: 44 }}
          onClick={() => onChange(periodStart('monat', today))}
        >
          1. dieses Monats
        </Button>
        <Button
          size="small"
          disabled={disabled}
          sx={{ minHeight: 44 }}
          onClick={() => onChange(today)}
        >
          heute
        </Button>
        <Button
          size="small"
          disabled={disabled}
          sx={{ minHeight: 44 }}
          onClick={() => onChange(stepPeriod('monat', today, 1))}
        >
          1. nächsten Monats
        </Button>
      </Stack>
    </Stack>
  )
}
