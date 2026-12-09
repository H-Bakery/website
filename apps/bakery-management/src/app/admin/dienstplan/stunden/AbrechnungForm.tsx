import React from 'react'
import { Alert, Box, Button, Stack, TextField, Typography } from '@mui/material'
import { ApiError } from '@bakery/shared/data-access'
import { parseWageInput, wageToInput } from '../../../../lib/dienstplanApi'
import {
  deleteStatement,
  normalizeStatement,
  payrollError,
  saveStatement,
  STATEMENT_FIELDS,
  type DeletedStatement,
  type Field,
  type FieldErrors,
  type PayrollEmployee,
  type SavedStatement,
} from './lohnAbrechnungApi'

export type Draft = Partial<Record<Field, string>>

const groups = Array.from(new Set(STATEMENT_FIELDS.map(({ group }) => group)))
const statusLabels = {
  netto: 'Netto',
  auszahlung: 'Auszahlung',
  arbeitgeber: 'Arbeitgeberanteile',
} as const

/** Liest auch die deutsche Tausendergruppierung, z. B. „1.234,56“. */
function parseDecimal(input: string): number | null {
  // Aus dem PDF kopiert: typografisches Minus (U+2212) wie „-“ lesen.
  const text = input
    .trim()
    .replace(/^[\u2212\u2013]/, '-')
    .replace(/\s*€$/, '')
  const grouped = /^-?\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(text)
  return parseWageInput(
    grouped ? text.replace(/\./g, '') : text,
    Number.MAX_SAFE_INTEGER,
    -Number.MAX_SAFE_INTEGER
  )
}

export function AbrechnungForm({
  employee,
  month,
  draft,
  onDraft,
  busy,
  onBusy,
  onSaved,
  onDeleted,
}: {
  employee: PayrollEmployee
  month: string
  draft: Draft
  onDraft: (draft: Draft) => void
  busy: boolean
  onBusy: (busy: boolean) => void
  onSaved: (result: SavedStatement) => void
  onDeleted: (result: DeletedStatement) => void
}) {
  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({})
  const [error, setError] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<string | null>(null)
  const feedback = React.useRef<HTMLDivElement>(null)
  const [confirmDelete, setConfirmDelete] = React.useState(false)
  const formId = React.useId()

  React.useEffect(() => {
    if (error || notice) feedback.current?.focus()
  }, [error, notice])

  function fieldText(name: Field) {
    const value = employee.statement?.[name] ?? null
    return (
      draft[name] ??
      wageToInput(
        name === 'hours' && value != null ? Math.round(value * 100) : value
      )
    )
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (busy || confirmDelete) return
    setError(null)
    setNotice(null)
    const input = Object.fromEntries(
      STATEMENT_FIELDS.map(({ name }) => {
        const value = parseDecimal(fieldText(name))
        return [name, name === 'hours' && value != null ? value / 100 : value]
      })
    )
    const result = normalizeStatement(input)
    if (result.ok === false) {
      setFieldErrors(result.errors)
      setError('Bitte prüfe die markierten Felder.')
      return
    }
    setFieldErrors({})
    onBusy(true)
    try {
      onSaved(await saveStatement(employee.id, month, result.value))
      setNotice('Abrechnung gespeichert.')
    } catch (error) {
      if (error instanceof ApiError && error.details?.['fieldErrors']) {
        setFieldErrors(error.details['fieldErrors'] as FieldErrors)
      }
      setError(
        payrollError(error, 'Die Abrechnung konnte nicht gespeichert werden.')
      )
    } finally {
      onBusy(false)
    }
  }

  async function remove() {
    setError(null)
    setNotice(null)
    onBusy(true)
    try {
      onDeleted(await deleteStatement(employee.id, month))
      setConfirmDelete(false)
      setFieldErrors({})
      setNotice('Abrechnung gelöscht.')
    } catch (error) {
      setError(
        payrollError(error, 'Die Abrechnung konnte nicht gelöscht werden.')
      )
    } finally {
      onBusy(false)
    }
  }

  const labels = new Map<string, string>(
    STATEMENT_FIELDS.map(({ name, label }) => [name, label])
  )
  const unchecked = (Object.keys(statusLabels) as (keyof typeof statusLabels)[])
    .filter((code) => employee.checkStatuses[code] === 'nicht-pruefbar')
    .map((code) => {
      const missing = employee.checkMissing?.[code] ?? []
      return missing.length
        ? `${statusLabels[code]} (nicht ausgewiesen: ${missing
            .map((name) => labels.get(name) ?? name)
            .join(', ')})`
        : statusLabels[code]
    })

  return (
    <Stack
      component="form"
      noValidate
      onSubmit={save}
      spacing={2}
      sx={{ minWidth: 0 }}
    >
      <Typography component="h3" variant="h6">
        {employee.displayName}
      </Typography>
      <Typography variant="body2">
        {employee.statement ? '✓ Erfasst' : 'Fehlt'}
      </Typography>
      <Stack ref={feedback} tabIndex={-1} spacing={1}>
        {error && <Alert severity="error">{error}</Alert>}
        {notice && <Alert severity="success">{notice}</Alert>}
        {employee.checks.map(({ code, message }) => (
          <Alert key={code} severity="warning">
            {message}
          </Alert>
        ))}
      </Stack>
      {employee.statement && unchecked.length > 0 && (
        <Typography variant="body2" color="text.secondary">
          Nicht prüfbar: {unchecked.join('; ')}
        </Typography>
      )}
      <Typography variant="body2" color="text.secondary">
        Steht ein Posten mit 0,00 € auf dem Zettel, trage 0 ein – dann lässt er
        sich prüfen.
      </Typography>

      {groups.map((group) => (
        <Box
          component="fieldset"
          key={group}
          sx={{
            m: 0,
            minWidth: 0,
            p: 1.5,
            border: 1,
            borderColor: 'divider',
            borderRadius: 1,
          }}
        >
          <Typography component="legend" variant="subtitle2" sx={{ px: 0.5 }}>
            {group}
          </Typography>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: {
                xs: '1fr',
                sm: 'repeat(2, minmax(0, 1fr))',
              },
              gap: 1.5,
            }}
          >
            {STATEMENT_FIELDS.filter((field) => field.group === group).map(
              (field) => {
                const { name, label, required } = field
                return (
                  <TextField
                    key={name}
                    id={`${formId}-${name}`}
                    label={name === 'hours' ? label : `${label} (€)`}
                    required={required}
                    value={fieldText(name)}
                    error={Boolean(fieldErrors[name])}
                    helperText={
                      fieldErrors[name] ??
                      ('hint' in field ? field.hint : undefined)
                    }
                    disabled={busy || confirmDelete}
                    inputProps={{
                      inputMode:
                        name === 'deductionsCents' ? 'text' : 'decimal',
                    }}
                    onChange={(event) => {
                      setNotice(null)
                      onDraft({ ...draft, [name]: event.target.value })
                      setFieldErrors((previous) => ({
                        ...previous,
                        [name]: undefined,
                      }))
                    }}
                  />
                )
              }
            )}
          </Box>
        </Box>
      ))}
      {confirmDelete ? (
        <Stack spacing={1}>
          <Alert severity="warning">
            Abrechnung für {employee.displayName} löschen?
          </Alert>
          <Stack direction="row" gap={1} flexWrap="wrap">
            <Button
              sx={{ minHeight: 44 }}
              color="error"
              disabled={busy}
              onClick={remove}
            >
              Endgültig löschen
            </Button>
            <Button
              sx={{ minHeight: 44 }}
              disabled={busy}
              onClick={() => setConfirmDelete(false)}
            >
              Abbrechen
            </Button>
          </Stack>
        </Stack>
      ) : (
        <Stack direction="row" gap={1} flexWrap="wrap">
          <Button
            sx={{ minHeight: 44 }}
            variant="contained"
            type="submit"
            disabled={busy}
          >
            Speichern
          </Button>
          {employee.statement && (
            <Button
              sx={{ minHeight: 44 }}
              color="error"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
            >
              Löschen
            </Button>
          )}
        </Stack>
      )}
    </Stack>
  )
}
