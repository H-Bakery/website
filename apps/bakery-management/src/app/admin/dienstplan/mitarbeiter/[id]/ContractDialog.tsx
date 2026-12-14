'use client'

import React from 'react'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormGroup,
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
  BENEFIT_KIND_LABELS,
  MEAL_LABELS,
  EMPLOYMENT_TYPES,
  EMPLOYMENT_TYPE_LABELS,
  isUnpaidEmploymentType,
  UNPAID_EMPLOYMENT_TYPE,
  contractAt,
  createContract,
  updateContract,
  formatDateDe,
  isIsoDate,
  listResponsibilityLevels,
  listSurchargeProfiles,
  numberToInput,
  parseHoursInput,
  parseBenefitInput,
  parseWageInput,
  wageToInput,
  type BenefitKind,
  type ContractInput,
  type Meals,
  type DienstplanWarning,
  type Employee,
  type EmployeeContract,
  type EmploymentType,
  type ResponsibilityLevel,
  type SurchargeProfile,
  type WageMode,
} from '../../../../../lib/dienstplanApi'
import { formatMonthTitle } from '../../../../../lib/dienstplanCalendar'
import { InfoButton } from '../../HoursInfo'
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
  contract: existingContract,
  correction: existingCorrection = false,
  prefill,
  onClose,
  onDone,
}: {
  employee: Employee
  today: string
  contracts: EmployeeContract[]
  contract?: EmployeeContract
  correction?: boolean
  prefill?: ContractInput
  onClose: () => void
  onDone: (warnings: DienstplanWarning[]) => void
}) {
  const fullScreen = useFullScreenDialog()
  const titleId = React.useId()
  const hintId = React.useId()
  const [selectedCorrection, setSelectedCorrection] =
    React.useState<EmployeeContract>()
  const contract = existingContract ?? selectedCorrection
  const correction = existingCorrection || Boolean(selectedCorrection)
  const [validFrom, setValidFrom] = React.useState(
    contract?.validFrom ??
      prefill?.validFrom ??
      defaultContractDate(today, employee.entryDate)
  )
  const [draftType, setDraftType] = React.useState<
    EmploymentType | '' | undefined
  >(prefill?.employmentType === null ? '' : prefill?.employmentType)
  const [draftHours, setDraftHours] = React.useState<string | undefined>(
    prefill?.weeklyHours === undefined
      ? undefined
      : numberToInput(prefill.weeklyHours)
  )
  const [draftMode, setDraftMode] = React.useState<WageMode | undefined>(
    prefill?.wageMode
  )
  const [draftLevel, setDraftLevel] = React.useState<number | null | undefined>(
    prefill?.responsibilityLevelId
  )
  const [levels, setLevels] = React.useState<ResponsibilityLevel[]>()
  const [levelError, setLevelError] = React.useState(false)
  const [levelRetry, setLevelRetry] = React.useState(0)
  React.useEffect(() => {
    let cancelled = false
    listResponsibilityLevels().then(
      (rows) => {
        if (!cancelled) setLevels(rows)
      },
      () => {
        if (!cancelled) setLevelError(true)
      }
    )
    return () => {
      cancelled = true
    }
  }, [levelRetry])
  const [draftProfile, setDraftProfile] = React.useState<
    number | null | undefined
  >(prefill?.surchargeProfileId)
  const [profiles, setProfiles] = React.useState<SurchargeProfile[]>()
  const [profileError, setProfileError] = React.useState(false)
  const [profileRetry, setProfileRetry] = React.useState(0)
  React.useEffect(() => {
    let cancelled = false
    listSurchargeProfiles().then(
      (rows) => {
        if (!cancelled) setProfiles(rows)
      },
      () => {
        if (!cancelled) setProfileError(true)
      }
    )
    return () => {
      cancelled = true
    }
  }, [profileRetry])
  const [draftWage, setDraftWage] = React.useState<string | undefined>(
    prefill?.hourlyWageCents === undefined
      ? undefined
      : wageToInput(prefill.hourlyWageCents)
  )
  const [confirmation, setConfirmation] = React.useState<{
    type: EmploymentType | ''
    confirmed: boolean
  }>()
  const [draftMeals, setDraftMeals] = React.useState<Partial<Meals>>(
    prefill?.meals ?? {}
  )
  const [draftBenefit, setDraftBenefit] = React.useState<string | undefined>(
    prefill?.benefitCents === undefined
      ? undefined
      : wageToInput(prefill.benefitCents)
  )
  const [draftBenefitKind, setDraftBenefitKind] = React.useState<
    BenefitKind | '' | undefined
  >(prefill?.benefitKind === null ? '' : prefill?.benefitKind)
  const [draftBenefitConfirmed, setDraftBenefitConfirmed] = React.useState<
    boolean | undefined
  >(prefill?.benefitConfirmed)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<{
    message: string
    date: boolean
  } | null>(null)

  const occupiedDate =
    prefill && !contract
      ? contracts.find((stand) => stand.validFrom === validFrom)
      : undefined
  // Beim Anlegen kommen unberührte Felder aus dem Stand am gewählten Datum.
  const source = contract ?? contractAt(contracts, validFrom)
  const employmentType = draftType ?? source?.employmentType ?? ''
  const unpaid = isUnpaidEmploymentType(employmentType)
  const hours = draftHours ?? numberToInput(source?.weeklyHours)
  const wageMode = draftMode ?? source?.wageMode ?? 'individuell'
  const responsibilityLevelId =
    draftLevel === undefined
      ? source?.responsibilityLevelId ?? null
      : draftLevel
  const surchargeProfileId =
    draftProfile === undefined
      ? source?.surchargeProfileId ?? null
      : draftProfile
  const wage = draftWage ?? wageToInput(source?.hourlyWageCents)
  const employmentConfirmed =
    !!employmentType &&
    (confirmation?.type === employmentType
      ? confirmation.confirmed
      : employmentType === source?.employmentType && source.employmentConfirmed)
  const weeklyHours = parseHoursInput(hours)
  const hourlyWageCents = wageMode === 'grundlohn' ? null : parseWageInput(wage)
  const hoursInvalid = Number.isNaN(weeklyHours)
  const wageInvalid = Number.isNaN(hourlyWageCents)
  const meals: Meals = {
    breakfast: false,
    lunch: false,
    dinner: false,
    ...source?.meals,
    ...draftMeals,
  }
  const benefitInput = draftBenefit ?? wageToInput(source?.benefitCents)
  const benefitCents = parseBenefitInput(benefitInput)
  const benefitKind = draftBenefitKind ?? source?.benefitKind ?? ''
  const benefitInvalid = Number.isNaN(benefitCents)
  const benefitKindMissing =
    benefitCents !== null && !benefitInvalid && !benefitKind
  const benefitConfirmed =
    benefitCents !== null &&
    !benefitInvalid &&
    !!benefitKind &&
    (draftBenefitConfirmed ??
      (benefitCents === source?.benefitCents &&
        benefitKind === source?.benefitKind &&
        !!source?.benefitConfirmed))
  const invalid =
    !isIsoDate(validFrom) ||
    Boolean(occupiedDate) ||
    hoursInvalid ||
    (!unpaid && (wageInvalid || benefitInvalid || benefitKindMissing))

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (busy || invalid) return
    setBusy(true)
    setError(null)
    const input: Omit<ContractInput, 'validFrom'> = unpaid
      ? {
          // Inhaber (unbezahlt): Lohnfelder leer, wie die API sie speichert.
          employmentType: UNPAID_EMPLOYMENT_TYPE,
          weeklyHours,
          hourlyWageCents: null,
          wageMode: 'individuell',
          responsibilityLevelId: null,
          surchargeProfileId: null,
          employmentConfirmed: false,
          meals: { breakfast: false, lunch: false, dinner: false },
          benefitCents: null,
          benefitKind: null,
          benefitConfirmed: false,
        }
      : {
          employmentType: employmentType || null,
          weeklyHours,
          hourlyWageCents,
          wageMode,
          responsibilityLevelId,
          ...(draftProfile !== undefined ||
          (!contract && surchargeProfileId !== null)
            ? { surchargeProfileId }
            : {}),
          employmentConfirmed,
          ...(Object.keys(draftMeals).length ||
          (!contract && Object.values(meals).some(Boolean))
            ? { meals }
            : {}),
          ...(draftBenefit !== undefined ||
          draftBenefitKind !== undefined ||
          draftBenefitConfirmed !== undefined ||
          (!contract && benefitCents !== null)
            ? {
                benefitCents,
                benefitKind: benefitCents === null ? null : benefitKind || null,
                benefitConfirmed,
              }
            : {}),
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
            {occupiedDate && (
              <Alert severity="warning">
                <Stack spacing={0.5} alignItems="flex-start">
                  <Typography variant="body2">
                    Für den {formatDateDe(occupiedDate.validFrom)} gibt es
                    bereits einen Vertragsstand. Wähle ein freies Datum oder
                    korrigiere den vorhandenen Stand.
                  </Typography>
                  <Button
                    type="button"
                    sx={{ minHeight: 44 }}
                    onClick={() => {
                      setError(null)
                      setSelectedCorrection(occupiedDate)
                    }}
                  >
                    Vorhandenen Stand korrigieren
                  </Button>
                </Stack>
              </Alert>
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
            {unpaid ? (
              <Alert severity="info" data-testid="contract-unpaid">
                Inhaber (unbezahlt): kein Lohn, keine Zulage, keine Zuschläge
                und kein Sachbezug. Schichten, Stunden und Zeiterfassung
                bleiben; Lohnschätzung, Abrechnung und Urlaubsanspruch
                entfallen.
              </Alert>
            ) : (
              <>
                <Stack direction="row" spacing={1} alignItems="center">
                  <TextField
                    select
                    fullWidth
                    label="Lohnmodell"
                    value={wageMode}
                    disabled={busy}
                    onChange={(event) =>
                      setDraftMode(event.target.value as WageMode)
                    }
                  >
                    <MenuItem value="grundlohn">Grundlohn</MenuItem>
                    <MenuItem value="individuell">Eigener Lohn</MenuItem>
                  </TextField>
                  <InfoButton info="grundlohn" />
                </Stack>
                {wageMode === 'individuell' && (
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
                )}
                <Stack direction="row" spacing={1} alignItems="center">
                  <TextField
                    select
                    fullWidth
                    label="Verantwortungsstufe"
                    value={responsibilityLevelId ?? ''}
                    disabled={busy || !levels}
                    onChange={(event) =>
                      setDraftLevel(
                        event.target.value === ''
                          ? null
                          : Number(event.target.value)
                      )
                    }
                    helperText={
                      !levels && !levelError
                        ? 'Stufen werden geladen …'
                        : undefined
                    }
                  >
                    <MenuItem value="">Keine Stufe</MenuItem>
                    {!levels && responsibilityLevelId != null && (
                      <MenuItem value={responsibilityLevelId}>
                        Zugeordnete Stufe
                      </MenuItem>
                    )}
                    {levels?.map((level) => (
                      <MenuItem key={level.id} value={level.id}>
                        {level.name}
                      </MenuItem>
                    ))}
                  </TextField>
                  <InfoButton info="verantwortung" />
                </Stack>
                {levelError && (
                  <Alert
                    severity="warning"
                    action={
                      <Button
                        onClick={() => {
                          setLevelError(false)
                          setLevelRetry((value) => value + 1)
                        }}
                      >
                        Erneut laden
                      </Button>
                    }
                  >
                    Die Verantwortungsstufen konnten nicht geladen werden.
                  </Alert>
                )}
                <TextField
                  select
                  label="Zuschlagsprofil"
                  InputLabelProps={{ shrink: true }}
                  SelectProps={{ displayEmpty: true }}
                  value={surchargeProfileId ?? ''}
                  disabled={busy || !profiles}
                  onChange={(event) =>
                    setDraftProfile(
                      event.target.value === ''
                        ? null
                        : Number(event.target.value)
                    )
                  }
                  helperText={
                    !profiles && !profileError
                      ? 'Zuschlagsprofile werden geladen …'
                      : undefined
                  }
                >
                  <MenuItem value="">Kein Profil</MenuItem>
                  {!profiles && surchargeProfileId != null && (
                    <MenuItem value={surchargeProfileId}>
                      Zugeordnetes Profil
                    </MenuItem>
                  )}
                  {profiles?.map((profile) => (
                    <MenuItem key={profile.id} value={profile.id}>
                      {profile.name}
                    </MenuItem>
                  ))}
                </TextField>
                {profileError && (
                  <Alert
                    severity="warning"
                    action={
                      <Button
                        onClick={() => {
                          setProfileError(false)
                          setProfileRetry((value) => value + 1)
                        }}
                      >
                        Erneut laden
                      </Button>
                    }
                  >
                    Die Zuschlagsprofile konnten nicht geladen werden.
                  </Alert>
                )}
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
                        inputProps={{
                          role: 'switch',
                          'aria-describedby': hintId,
                        }}
                      />
                    }
                    label="Art vom Steuerberater bestätigt"
                    sx={{ minHeight: 44, mr: 0 }}
                  />
                  <Typography
                    id={hintId}
                    variant="body2"
                    color="text.secondary"
                  >
                    Wenn du die Beschäftigungsart änderst, wird die Bestätigung
                    zurückgesetzt.
                  </Typography>
                </Box>
                <Box
                  component="fieldset"
                  sx={{
                    m: 0,
                    border: 1,
                    borderColor: 'divider',
                    borderRadius: 1,
                  }}
                >
                  <Typography component="legend" variant="subtitle2">
                    Sachbezug <InfoButton info="sachbezug" />
                  </Typography>
                  <Stack spacing={2}>
                    <FormGroup row aria-label="Verpflegung">
                      {(Object.keys(MEAL_LABELS) as (keyof Meals)[]).map(
                        (meal) => (
                          <FormControlLabel
                            key={meal}
                            label={MEAL_LABELS[meal]}
                            control={
                              <Checkbox
                                checked={meals[meal]}
                                onChange={(_, checked) =>
                                  setDraftMeals((current) => ({
                                    ...current,
                                    [meal]: checked,
                                  }))
                                }
                              />
                            }
                            disabled={busy}
                            sx={{ minHeight: 44 }}
                          />
                        )
                      )}
                    </FormGroup>
                    <TextField
                      label="Gutschein oder sonstiger Sachbezug pro Monat (€)"
                      value={benefitInput}
                      disabled={busy}
                      inputProps={{ inputMode: 'decimal' }}
                      error={benefitInvalid}
                      helperText={
                        benefitInvalid
                          ? 'Bitte einen Betrag ab 0 € mit höchstens zwei Nachkommastellen eingeben.'
                          : 'Leer lassen, wenn es keinen Sachbezug gibt.'
                      }
                      onChange={(event) => {
                        setDraftBenefit(event.target.value)
                        setDraftBenefitConfirmed(false)
                      }}
                    />
                    <TextField
                      label="Sachbezugsart"
                      select
                      value={benefitKind}
                      disabled={busy || benefitCents === null}
                      error={benefitKindMissing}
                      helperText={
                        benefitKindMissing
                          ? 'Bitte die Art auswählen.'
                          : undefined
                      }
                      onChange={(event) => {
                        setDraftBenefitKind(
                          event.target.value as BenefitKind | ''
                        )
                        setDraftBenefitConfirmed(false)
                      }}
                    >
                      <MenuItem value="">Bitte auswählen</MenuItem>
                      {Object.entries(BENEFIT_KIND_LABELS).map(
                        ([kind, label]) => (
                          <MenuItem key={kind} value={kind}>
                            {label}
                          </MenuItem>
                        )
                      )}
                    </TextField>
                    <FormControlLabel
                      disabled={
                        busy ||
                        benefitCents === null ||
                        benefitInvalid ||
                        !benefitKind
                      }
                      label="Bedingungen vom Steuerberater bestätigt"
                      sx={{ minHeight: 44, mr: 0 }}
                      control={
                        <Switch
                          checked={benefitConfirmed}
                          onChange={(_, checked) =>
                            setDraftBenefitConfirmed(checked)
                          }
                          inputProps={{ role: 'switch' }}
                        />
                      }
                    />
                  </Stack>
                </Box>
              </>
            )}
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
