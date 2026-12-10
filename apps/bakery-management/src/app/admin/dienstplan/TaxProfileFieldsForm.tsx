import { Box, MenuItem, Stack, TextField } from '@mui/material'
import {
  formatCents,
  numberToInput,
  parseBenefitInput,
  wageToInput,
  type TaxProfileFields,
} from '../../../lib/dienstplanApi'
import { dienstplanInfo } from '../../../lib/dienstplanInfo'
import { InfoButton } from './HoursInfo'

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
export type TaxField = keyof typeof fields
const fieldNames = Object.keys(fields) as TaxField[]
const booleanOptions = { true: 'Ja', false: 'Nein' }
const insuranceOptions = { gesetzlich: 'Gesetzlich', privat: 'Privat' }

function inputValue(
  field: TaxField,
  value: TaxProfileFields[TaxField]
): string {
  if (value === null) return ''
  if (typeof value !== 'number') return String(value)
  return fields[field] === 'cents' ? wageToInput(value) : numberToInput(value)
}

function profileValue(field: TaxField, value: string) {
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

export function taxProfileSummary(profile: Partial<TaxProfileFields>) {
  return fieldNames
    .flatMap((field) => {
      const value = profile[field]
      if (value == null) return []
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

export type TaxProfileInputs = Record<TaxField, string>

export function taxProfileInputs(profile?: TaxProfileFields | null) {
  return Object.fromEntries(
    fieldNames.map((field) => [
      field,
      inputValue(field, profile?.[field] ?? null),
    ])
  ) as TaxProfileInputs
}

export function readTaxProfileInputs(
  values: TaxProfileInputs
): TaxProfileFields {
  return Object.fromEntries(
    fieldNames.map((field) => [field, profileValue(field, values[field])])
  ) as unknown as TaxProfileFields
}

export function TaxProfileFieldsForm({
  values,
  disabled,
  error,
  onChange,
  flatTaxOnly = false,
}: {
  values: TaxProfileInputs
  disabled: boolean
  error?: { field: string | null; message: string } | null
  onChange: (values: TaxProfileInputs) => void
  flatTaxOnly?: boolean
}) {
  const shownFields = flatTaxOnly
    ? fieldNames.filter((field) => field !== 'minijobFlatTax')
    : fieldNames
  return (
    <Box
      sx={{
        display: 'grid',
        gap: 2,
        gridTemplateColumns: flatTaxOnly
          ? { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' }
          : '1fr',
      }}
    >
      {shownFields.map((field) => {
        const options =
          fields[field] === 'boolean'
            ? booleanOptions
            : fields[field] === 'insurance'
            ? insuranceOptions
            : null
        const fieldError = error?.field === field ? error.message : null
        return (
          <Stack key={field} direction="row" spacing={1} alignItems="center">
            <TextField
              label={dienstplanInfo(field).title}
              select={options !== null}
              fullWidth
              value={values[field]}
              disabled={disabled}
              error={!!fieldError}
              helperText={fieldError}
              inputProps={options ? undefined : { inputMode: 'decimal' }}
              onChange={(event) => {
                onChange({ ...values, [field]: event.target.value })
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
    </Box>
  )
}
