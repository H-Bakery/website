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
  FormControlLabel,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material'
import {
  EMPLOYMENT_TYPES,
  EMPLOYMENT_TYPE_LABELS,
  contractAt,
  createContract,
  updateContract,
  formatDateDe,
  isIsoDate,
  numberToInput,
  parseHoursInput,
  parseWageInput,
  wageToInput,
  type ContractInput,
  type DienstplanWarning,
  type Employee,
  type EmployeeContract,
  type EmploymentType,
} from '../../../../../lib/dienstplanApi'
import { formatMonthTitle } from '../../../../../lib/dienstplanCalendar'
import { useFullScreenDialog } from '../../AbsenceDialog'
import { messageOf } from '../EmployeeDialog'
import {
  ContractDateField,
  defaultContractDate,
  isContractDateError,
} from '../ContractDateField'

export default function ContractDialog({
  employee,
  today,
  contracts,
  contract,
  correction = false,
  onClose,
  onDone,
}: {
  employee: Employee
  today: string
  contracts: EmployeeContract[]
  contract?: EmployeeContract
  correction?: boolean
  onClose: () => void
  onDone: (warnings: DienstplanWarning[]) => void
}) {
  const fullScreen = useFullScreenDialog()
  const titleId = React.useId()
  const hintId = React.useId()
  const [validFrom, setValidFrom] = React.useState(
    contract?.validFrom ?? defaultContractDate(today, employee.entryDate)
  )
  const [draftType, setDraftType] = React.useState<EmploymentType | ''>()
  const [draftHours, setDraftHours] = React.useState<string>()
  const [draftWage, setDraftWage] = React.useState<string>()
  const [confirmation, setConfirmation] = React.useState<{
    type: EmploymentType | ''
    confirmed: boolean
  }>()
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<{
    message: string
    date: boolean
  } | null>(null)

  // Beim Anlegen kommen unberührte Felder aus dem Stand am gewählten Datum.
  const source = contract ?? contractAt(contracts, validFrom)
  const employmentType = draftType ?? source?.employmentType ?? ''
  const hours = draftHours ?? numberToInput(source?.weeklyHours)
  const wage = draftWage ?? wageToInput(source?.hourlyWageCents)
  const employmentConfirmed =
    !!employmentType &&
    (confirmation?.type === employmentType
      ? confirmation.confirmed
      : employmentType === source?.employmentType && source.employmentConfirmed)
  const weeklyHours = parseHoursInput(hours)
  const hourlyWageCents = parseWageInput(wage)
  const hoursInvalid = Number.isNaN(weeklyHours)
  const wageInvalid = Number.isNaN(hourlyWageCents)
  const invalid = !isIsoDate(validFrom) || hoursInvalid || wageInvalid

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (busy || invalid) return
    setBusy(true)
    setError(null)
    const input: Omit<ContractInput, 'validFrom'> = {
      employmentType: employmentType || null,
      weeklyHours,
      hourlyWageCents,
      employmentConfirmed,
    }
    try {
      const result = contract
        ? await updateContract(
            employee.id,
            contract.id,
            correction ? input : { ...input, validFrom }
          )
        : await createContract(employee.id, { ...input, validFrom })
      onDone(result.warnings)
    } catch (err) {
      setError({
        message: messageOf(err, 'Speichern fehlgeschlagen.'),
        date: !correction && isContractDateError(err),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      fullScreen={fullScreen}
      fullWidth
      maxWidth="xs"
      onClose={busy ? undefined : onClose}
      aria-labelledby={titleId}
    >
      <Box
        component="form"
        onSubmit={submit}
        noValidate
        sx={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}
      >
        <DialogTitle id={titleId}>
          {correction
            ? 'Vertragsstand korrigieren'
            : contract
            ? 'Vertragsstand bearbeiten'
            : 'Neuer Stand'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {correction && contract ? (
              <>
                <Typography>
                  Gültig ab {formatDateDe(contract.validFrom)}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Ändert Soll und Lohnkosten ab{' '}
                  {formatMonthTitle(contract.validFrom)} bis{' '}
                  {contract.validTo
                    ? formatMonthTitle(contract.validTo)
                    : 'heute'}
                </Typography>
              </>
            ) : (
              <ContractDateField
                today={today}
                value={validFrom}
                error={error?.date ? error.message : null}
                disabled={busy}
                onChange={(date) => {
                  setValidFrom(date)
                  if (error?.date) setError(null)
                }}
              />
            )}
            {contract && !correction && (
              <Typography variant="body2" color="text.secondary">
                Der Stand gilt bisher ab {formatDateDe(contract.validFrom)}.
                Wenn du ihn änderst, können sich Soll und Lohnkosten auch in
                vergangenen Monaten ändern.
              </Typography>
            )}
            <TextField
              select
              label="Beschäftigungsart"
              disabled={busy}
              value={employmentType}
              onChange={(event) => {
                const type = event.target.value as EmploymentType | ''
                setDraftType(type)
                setConfirmation({ type, confirmed: false })
              }}
            >
              <MenuItem value="">offen</MenuItem>
              {EMPLOYMENT_TYPES.map((type) => (
                <MenuItem key={type} value={type}>
                  {EMPLOYMENT_TYPE_LABELS[type]}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Wochenstunden (Soll)"
              disabled={busy}
              value={hours}
              onChange={(event) => setDraftHours(event.target.value)}
              inputProps={{ inputMode: 'decimal' }}
              error={hoursInvalid}
              helperText={
                hoursInvalid ? 'Eine Zahl von 0 bis 60.' : 'Leer = offen.'
              }
            />
            <TextField
              label="Stundenlohn brutto (€)"
              disabled={busy}
              value={wage}
              onChange={(event) => setDraftWage(event.target.value)}
              inputProps={{ inputMode: 'decimal' }}
              error={wageInvalid}
              helperText={
                wageInvalid
                  ? 'Ein Betrag von 0,01 bis 999,99 €.'
                  : 'Leer = offen.'
              }
            />
            <Box>
              <FormControlLabel
                disabled={busy || !employmentType}
                control={
                  <Switch
                    checked={employmentConfirmed}
                    onChange={(_, checked) =>
                      setConfirmation({
                        type: employmentType,
                        confirmed: checked,
                      })
                    }
                    inputProps={{ role: 'switch', 'aria-describedby': hintId }}
                  />
                }
                label="Art vom Steuerberater bestätigt"
                sx={{ minHeight: 44, mr: 0 }}
              />
              <Typography id={hintId} variant="body2" color="text.secondary">
                Wenn du die Beschäftigungsart änderst, wird die Bestätigung
                zurückgesetzt.
              </Typography>
            </Box>
          </Stack>
        </DialogContent>
        {error && !error.date && (
          <Alert severity="error" sx={{ mx: 2 }}>
            {error.message}
          </Alert>
        )}
        <DialogActions>
          <Button sx={{ minHeight: 44 }} disabled={busy} onClick={onClose}>
            Abbrechen
          </Button>
          <Button
            sx={{ minHeight: 44 }}
            variant="contained"
            type="submit"
            disabled={busy || invalid}
          >
            Speichern
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  )
}
