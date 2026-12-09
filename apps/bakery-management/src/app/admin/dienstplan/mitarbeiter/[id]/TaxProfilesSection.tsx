'use client'

import React from 'react'
import { Add as AddIcon } from '@mui/icons-material'
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import useLatestRequest from '../../../../../components/analytics/useLatestRequest'
import {
  ErrorState,
  LoadingState,
  PageSection,
} from '../../../../../components/layout'
import {
  checkTaxProfile,
  deleteTaxProfile,
  formatCents,
  formatDateDe,
  isIsoDate,
  listTaxProfiles,
  numberToInput,
  parseBenefitInput,
  putTaxProfile,
  taxProfileAt,
  validFromWithinEmployment,
  wageToInput,
  type Employee,
  type EmployeeTaxProfile,
  type TaxProfileFields,
} from '../../../../../lib/dienstplanApi'
import { dienstplanInfo } from '../../../../../lib/dienstplanInfo'
import { useFullScreenDialog, useSubmit } from '../../AbsenceDialog'
import { InfoButton } from '../../HoursInfo'
import { ContractDateField, defaultContractDate } from '../ContractDateField'
import { messageOf } from '../EmployeeDialog'

type Person = Pick<Employee, 'id' | 'entryDate' | 'exitDate'>

const fields = {
  taxClass: 'number',
  factor: 'number',
  childAllowances: 'number',
  churchTax: 'boolean',
  healthInsurance: 'insurance',
  kvAdditionalRate: 'number',
  pvChildless: 'boolean',
  pvChildrenUnder25: 'number',
  rvExemptMinijob: 'boolean',
  minijobFlatTax: 'boolean',
  monthlyAllowanceCents: 'cents',
  otherMinijobCents: 'cents',
} satisfies Record<
  keyof TaxProfileFields,
  'number' | 'boolean' | 'insurance' | 'cents'
>
type Field = keyof typeof fields
const fieldNames = Object.keys(fields) as Field[]
const booleanOptions = { true: 'Ja', false: 'Nein' }
const insuranceOptions = { gesetzlich: 'Gesetzlich', privat: 'Privat' }

function inputValue(field: Field, value: TaxProfileFields[Field]): string {
  if (value === null) return ''
  if (typeof value !== 'number') return String(value)
  return fields[field] === 'cents' ? wageToInput(value) : numberToInput(value)
}

function profileValue(field: Field, value: string) {
  const clean = value.trim()
  if (!clean) return null
  switch (fields[field]) {
    case 'cents':
      return parseBenefitInput(clean)
    case 'boolean':
      return clean === 'true'
    case 'insurance':
      return clean
    case 'number':
      return /^\d+(?:[,.]\d+)?$/.test(clean)
        ? Number(clean.replace(',', '.'))
        : NaN
  }
}

function summary(profile: EmployeeTaxProfile) {
  return fieldNames
    .flatMap((field) => {
      const value = profile[field]
      if (value === null) return []
      const { title } = dienstplanInfo(field)
      if (typeof value === 'boolean')
        return [`${title} ${value ? 'ja' : 'nein'}`]
      if (typeof value === 'number' && fields[field] === 'cents') {
        return [
          `${title.replace(/ \(€(?:\/Monat)?\)$/, '')} ${formatCents(value)}`,
        ]
      }
      return [`${title} ${inputValue(field, value)}`]
    })
    .join(' · ')
}

type Edit =
  | { mode: 'new' }
  | { mode: 'edit' | 'delete'; profile: EmployeeTaxProfile }

export default function TaxProfilesSection({
  employee,
  today,
  disabled,
  onDone,
}: {
  employee: Person
  today: string
  disabled: boolean
  onDone: () => void
}) {
  const {
    data: profiles,
    loading,
    error,
    reload,
  } = useLatestRequest(() => listTaxProfiles(employee.id), [employee.id])
  const [dialog, setDialog] = React.useState<Edit | null>(null)
  const ready = profiles !== null && !loading && !error
  const canEdit = ready && !disabled
  const current =
    employee.exitDate && employee.exitDate < today
      ? null
      : taxProfileAt(profiles ?? [], today)

  return (
    <Box sx={{ '@media print': { display: 'none' } }}>
      <PageSection
        title="Steuer- und SV-Merkmale"
        anchorId="steuer-sv-merkmale"
        actions={
          <Button
            size="small"
            startIcon={<AddIcon />}
            sx={{ minHeight: 44 }}
            disabled={!canEdit}
            onClick={() => setDialog({ mode: 'new' })}
          >
            Steuermerkmale eintragen
          </Button>
        }
      >
        {loading && (
          <LoadingState label="Steuer- und SV-Merkmale werden geladen …" />
        )}
        {!!error && (
          <ErrorState
            message={messageOf(
              error,
              'Die Steuer- und SV-Merkmale konnten nicht geladen werden.'
            )}
            onRetry={reload}
          />
        )}
        {ready &&
          (profiles.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              Keine Steuer- und SV-Merkmale eingetragen.
            </Typography>
          ) : (
            <Stack
              component="ul"
              sx={{ listStyle: 'none', m: 0, p: 0 }}
              spacing={2}
            >
              {[...profiles].reverse().map((profile) => {
                const date = formatDateDe(profile.validFrom)
                return (
                  <Box
                    component="li"
                    key={profile.validFrom}
                    sx={{ borderBottom: 1, borderColor: 'divider', pb: 1 }}
                  >
                    <Stack
                      direction="row"
                      spacing={1}
                      alignItems="center"
                      useFlexGap
                      flexWrap="wrap"
                    >
                      <Typography fontWeight={600}>Gültig ab {date}</Typography>
                      {current === profile && (
                        <Chip label="Aktuell" size="small" />
                      )}
                      {profile.validFrom > today && (
                        <Chip label="Noch nicht gültig" size="small" />
                      )}
                    </Stack>
                    <Typography
                      variant="body2"
                      color="text.secondary"
                      sx={{ mt: 0.5 }}
                    >
                      {summary(profile) || 'Alle Angaben offen.'}
                    </Typography>
                    <Button
                      size="small"
                      sx={{ minHeight: 44 }}
                      disabled={!canEdit}
                      aria-label={`Stand ab ${date} bearbeiten`}
                      onClick={() => setDialog({ mode: 'edit', profile })}
                    >
                      Bearbeiten
                    </Button>
                    <Button
                      size="small"
                      sx={{ minHeight: 44 }}
                      disabled={!canEdit}
                      color="error"
                      aria-label={`Stand ab ${date} löschen`}
                      onClick={() => setDialog({ mode: 'delete', profile })}
                    >
                      Löschen
                    </Button>
                  </Box>
                )
              })}
            </Stack>
          ))}
        {dialog && profiles && (
          <TaxProfileDialog
            employee={employee}
            today={today}
            profiles={profiles}
            edit={dialog}
            onClose={() => setDialog(null)}
            onConflict={reload}
            onDone={() => {
              setDialog(null)
              reload()
              onDone()
            }}
          />
        )}
      </PageSection>
    </Box>
  )
}

function TaxProfileDialog({
  employee,
  today,
  profiles,
  edit,
  onClose,
  onConflict,
  onDone,
}: {
  employee: Person
  today: string
  profiles: EmployeeTaxProfile[]
  edit: Edit
  onClose: () => void
  onConflict: () => void
  onDone: () => void
}) {
  const titleId = React.useId()
  const fullScreen = useFullScreenDialog()
  const profile = edit.mode === 'new' ? null : edit.profile
  const deleting = edit.mode === 'delete'
  const defaultDate = defaultContractDate(today, employee.entryDate)
  const [date, setDate] = React.useState(
    profile?.validFrom ??
      (employee.exitDate && employee.exitDate < defaultDate
        ? employee.exitDate
        : defaultDate)
  )
  const [values, setValues] = React.useState(() =>
    Object.fromEntries(
      fieldNames.map((field) => [
        field,
        inputValue(field, profile?.[field] ?? null),
      ])
    )
  )
  const [validation, setValidation] = React.useState<{
    field: Field | 'date' | null
    message: string
  } | null>(null)
  const toInput = () =>
    Object.fromEntries(
      fieldNames.map((field) => [field, profileValue(field, values[field])])
    ) as unknown as TaxProfileFields
  const { busy, error, submit } = useSubmit<unknown>(async () => {
    if (deleting) return deleteTaxProfile(employee.id, date)
    try {
      return await putTaxProfile(employee.id, date, toInput(), {
        createOnly: edit.mode === 'new',
      })
    } catch (error) {
      if ((error as { code?: string } | null)?.code === 'tax_profile_exists') {
        onConflict()
      }
      throw error
    }
  }, onDone)

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!deleting) {
      if (!isIsoDate(date)) {
        setValidation({
          field: 'date',
          message: 'Bitte gib ein gültiges Datum an.',
        })
        return
      }
      if (
        !validFromWithinEmployment(date, employee.entryDate, employee.exitDate)
      ) {
        setValidation({
          field: 'date',
          message: '„Gültig ab“ muss innerhalb der Beschäftigungszeit liegen.',
        })
        return
      }
      if (!profile && profiles.some((row) => row.validFrom === date)) {
        setValidation({
          field: 'date',
          message:
            'Für dieses Datum gibt es bereits einen Stand. Öffne ihn über „Bearbeiten“.',
        })
        return
      }
      const result = checkTaxProfile(toInput())
      setValidation(result)
      if (result) return
    }
    void submit()
  }

  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      fullScreen={fullScreen}
      onClose={busy ? undefined : onClose}
      aria-labelledby={titleId}
      PaperProps={{ component: 'form', onSubmit: handleSubmit }}
    >
      <DialogTitle id={titleId}>
        {deleting
          ? 'Steuer- und SV-Merkmale löschen?'
          : profile
          ? 'Stand bearbeiten'
          : 'Neuer Stand'}
      </DialogTitle>
      <DialogContent>
        {deleting ? (
          <>Den Stand ab {formatDateDe(date)} löschen?</>
        ) : (
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Stack direction="row" spacing={1} alignItems="flex-start">
              <Box sx={{ flex: 1, minWidth: 0 }}>
                {profile ? (
                  <Typography>Gültig ab {formatDateDe(date)}</Typography>
                ) : (
                  <ContractDateField
                    today={today}
                    value={date}
                    onChange={(value) => {
                      setDate(value)
                      setValidation(null)
                    }}
                    error={
                      validation?.field === 'date' ? validation.message : null
                    }
                    disabled={busy}
                  />
                )}
              </Box>
              <InfoButton info="taxProfileValidFrom" />
            </Stack>
            {fieldNames.map((field) => {
              const options =
                fields[field] === 'boolean'
                  ? booleanOptions
                  : fields[field] === 'insurance'
                  ? insuranceOptions
                  : null
              const fieldError =
                validation?.field === field ? validation.message : null
              return (
                <Stack
                  key={field}
                  direction="row"
                  spacing={1}
                  alignItems="center"
                >
                  <TextField
                    label={dienstplanInfo(field).title}
                    select={options !== null}
                    fullWidth
                    value={values[field]}
                    disabled={busy}
                    error={!!fieldError}
                    helperText={fieldError}
                    inputProps={options ? undefined : { inputMode: 'decimal' }}
                    onChange={(event) => {
                      setValues({ ...values, [field]: event.target.value })
                      setValidation(null)
                    }}
                  >
                    {options && [
                      <MenuItem key="open" value="">
                        Offen
                      </MenuItem>,
                      ...Object.entries(options).map(([value, label]) => (
                        <MenuItem key={value} value={value}>
                          {label}
                        </MenuItem>
                      )),
                    ]}
                  </TextField>
                  <InfoButton info={field} />
                </Stack>
              )
            })}
          </Stack>
        )}
        {(validation?.field === null || error) && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {validation?.field === null ? validation.message : error}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy} sx={{ minHeight: 44 }}>
          Abbrechen
        </Button>
        <Button
          type="submit"
          variant="contained"
          disabled={busy}
          color={deleting ? 'error' : 'primary'}
          sx={{ minHeight: 44 }}
        >
          {deleting ? 'Löschen' : 'Speichern'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
