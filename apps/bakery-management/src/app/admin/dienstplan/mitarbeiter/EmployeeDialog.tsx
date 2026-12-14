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
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import { Check as CheckIcon } from '@mui/icons-material'
import {
  AREAS,
  AREA_LABELS,
  EMPLOYEE_COLORS,
  EMPLOYMENT_TYPES,
  EMPLOYMENT_TYPE_LABELS,
  isUnpaidEmploymentType,
  changedContractFields,
  contractAt,
  createEmployee,
  employeeChanges,
  formatDateDe,
  isIsoDate,
  numberToInput,
  parseHoursInput,
  parseWageInput,
  updateEmployee,
  wageToInput,
  type Area,
  type DienstplanWarning,
  type Employee,
  type EmployeeContract,
  type EmployeeInput,
  type EmploymentType,
} from '../../../../lib/dienstplanApi'
import { fetchUsers, type AdminUser } from '../../../../lib/authApi'
import { TOUCH_MEDIA } from '../../../../lib/muiTheme'
import { describeAuthError } from '../../../../components/auth/authErrors'
import { todayIso } from '../../../../lib/backzettelFormat'
import {
  ContractDateField,
  defaultContractDate,
  isContractDateError,
} from './ContractDateField'

/**
 * Fehlertext für den Dienstplan (Mitarbeiter, Schichten, Abwesenheiten,
 * Vorlagen): deutsche Meldungen der API bleiben, was Browser und Proxy statt
 * einer Antwort melden („Failed to fetch“, „HTTP 502“), nicht.
 */
export function messageOf(error: unknown, fallback: string): string {
  return describeAuthError(error, fallback)
}

/** Farbpunkt eines Mitarbeiters (Kalenderfarbe); ohne Farbe ein Ring. */
export function ColorDot({
  color,
  size = 12,
}: {
  color: string | null
  size?: number
}) {
  return (
    <Box
      component="span"
      aria-hidden
      sx={{
        display: 'inline-block',
        width: size,
        height: size,
        borderRadius: '50%',
        flexShrink: 0,
        bgcolor: color ?? 'transparent',
        border: 1,
        borderColor: color ?? 'divider',
      }}
    />
  )
}

/**
 * Mitarbeiter anlegen (`employee` fehlt) oder Stammdaten ändern. Beim Ändern
 * geht nur, was sich wirklich geändert hat, an die API (PATCH ohne Änderung
 * wird gar nicht erst geschickt). Die Regeln (Ein-/Austritt, Login schon
 * verknüpft, Einträge außerhalb der Beschäftigung) prüft die API; ihre
 * deutsche Meldung steht im Dialog.
 */
export default function EmployeeDialog({
  employee,
  contracts = [],
  today = todayIso(),
  leaving = false,
  onClose,
  onDone,
}: {
  employee?: Employee
  contracts?: readonly EmployeeContract[]
  today?: string
  leaving?: boolean
  onClose: () => void
  onDone: (employee: Employee, warnings: DienstplanWarning[]) => void
}) {
  const theme = useTheme()
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'))
  const [displayName, setDisplayName] = React.useState(
    employee?.displayName ?? ''
  )
  const [area, setArea] = React.useState<Area>(employee?.area ?? 'verkauf')
  const [employmentType, setEmploymentType] = React.useState<
    EmploymentType | ''
  >(employee?.employmentType ?? '')
  const [hours, setHours] = React.useState(numberToInput(employee?.weeklyHours))
  const [draftWage, setWage] = React.useState<string>()
  const [entryDate, setEntryDate] = React.useState(employee?.entryDate ?? '')
  const [exitDate, setExitDate] = React.useState(employee?.exitDate ?? '')
  const [color, setColor] = React.useState<string | null>(
    employee?.color ?? null
  )
  const [userId, setUserId] = React.useState<number | ''>(
    employee?.userId ?? ''
  )
  const [note, setNote] = React.useState(employee?.note ?? '')
  const [contractMode, setContractMode] = React.useState('date')
  const [contractTouched, setContractTouched] = React.useState(false)
  const [chosenDate, setChosenDate] = React.useState<string>()
  const [dateError, setDateError] = React.useState<string | null>(null)
  const [users, setUsers] = React.useState<AdminUser[] | null>(null)
  // Logins nicht geladen ist nicht „keine Logins“: das Feld bleibt gesperrt
  // und sagt es; die Verknüpfung bleibt dann, wie sie ist.
  const [usersError, setUsersError] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    let cancelled = false
    fetchUsers().then(
      (list) => {
        if (!cancelled) setUsers(list)
      },
      () => {
        if (!cancelled) setUsersError(true)
      }
    )
    return () => {
      cancelled = true
    }
  }, [])

  const weeklyHours = parseHoursInput(hours)
  const hoursInvalid = Number.isNaN(weeklyHours)
  const exitBeforeEntry = !!entryDate && !!exitDate && exitDate < entryDate
  const input: EmployeeInput = {
    displayName: displayName.trim(),
    area,
    entryDate: entryDate || null,
    exitDate: exitDate || null,
    color,
    userId: userId === '' ? null : userId,
    note: note.trim() || null,
  }
  const validFrom = chosenDate ?? defaultContractDate(today, entryDate || null)
  const showContractOptions = !!employee && contractTouched
  const datedChange = contractMode === 'date'
  const base = datedChange ? contractAt(contracts, validFrom) : employee ?? null
  const currentWageMode = employee?.wageComparison?.wageMode
  const editingDatedTerms = showContractOptions && datedChange
  const followsBaseRate =
    (editingDatedTerms
      ? contractAt(contracts, validFrom)?.wageMode
      : currentWageMode) === 'grundlohn'
  const wage =
    draftWage ??
    wageToInput(
      currentWageMode === 'grundlohn' && editingDatedTerms
        ? base?.hourlyWageCents
        : employee?.hourlyWageCents
    )
  // Inhaber (unbezahlt, TASK-091): kein Lohn - die API leert die Lohnfelder.
  const unpaid = isUnpaidEmploymentType(employmentType)
  const hourlyWageCents = unpaid ? null : parseWageInput(wage)
  const wageInvalid = Number.isNaN(hourlyWageCents)
  const terms = {
    employmentType: employmentType || null,
    weeklyHours: hoursInvalid ? null : weeklyHours,
    ...((unpaid || !followsBaseRate) && {
      hourlyWageCents: wageInvalid ? null : hourlyWageCents,
    }),
  }
  const contractChanges = showContractOptions
    ? datedChange && !base
      ? terms
      : changedContractFields(base, terms)
    : {}
  const contractChanged = Object.keys(contractChanges).length > 0
  const changes = {
    ...(employee && employeeChanges(employee, input)),
    ...contractChanges,
    ...(leaving && { active: false }),
  }
  const invalid =
    !displayName.trim() ||
    hoursInvalid ||
    (!followsBaseRate && wageInvalid) ||
    exitBeforeEntry ||
    (leaving && !exitDate) ||
    (showContractOptions && datedChange && !isIsoDate(validFrom)) ||
    (!!employee && Object.keys(changes).length === 0)

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault()
    if (busy || invalid) return
    setBusy(true)
    setError(null)
    setDateError(null)
    try {
      const { data, warnings } = employee
        ? await updateEmployee(employee.id, {
            ...changes,
            ...(contractChanged &&
              (contractMode === 'correction'
                ? { correction: true }
                : { validFrom })),
          })
        : await createEmployee({ ...input, ...terms })
      onDone(data, warnings)
    } catch (err) {
      const message = messageOf(err, 'Speichern fehlgeschlagen.')
      if (
        contractChanged &&
        contractMode === 'date' &&
        isContractDateError(err)
      ) {
        setDateError(message)
      } else {
        setError(message)
      }
    } finally {
      setBusy(false)
    }
  }

  // Ein deaktivierter Login bleibt auswählbar, wenn er schon verknüpft ist.
  const userOptions = (users ?? []).filter(
    (u) => u.active || u.id === employee?.userId
  )

  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      fullWidth
      maxWidth="sm"
      fullScreen={fullScreen}
    >
      <Box
        component="form"
        onSubmit={submit}
        noValidate
        sx={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}
      >
        <DialogTitle>
          {employee
            ? leaving
              ? `${employee.displayName} als ausgeschieden markieren`
              : `${employee.displayName} bearbeiten`
            : 'Neuer Mitarbeiter'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField
              label="Name"
              disabled={busy}
              helperText="So steht die Person im Dienstplan"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              inputProps={{ maxLength: 80 }}
              required
              autoFocus
            />
            <TextField
              select
              label="Bereich"
              disabled={busy}
              value={area}
              onChange={(e) => setArea(e.target.value as Area)}
              helperText="Alle Bereiche haben Schichten, Urlaub und Abwesenheiten; die Besetzung im Kalender zählt nur den Verkauf."
            >
              {AREAS.map((a) => (
                <MenuItem key={a} value={a}>
                  {AREA_LABELS[a]}
                </MenuItem>
              ))}
            </TextField>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                select
                label="Beschäftigung"
                disabled={busy}
                value={employmentType}
                onChange={(e) => {
                  setEmploymentType(e.target.value as EmploymentType | '')
                  setContractTouched(true)
                }}
                helperText={
                  employmentType === 'minijob'
                    ? 'Lohnkosten des Monats werden gegen die Minijob-Grenze geprüft'
                    : unpaid
                    ? 'Gesellschafter: Schichten und Stunden ja, kein Lohn, keine Lohnabrechnung, kein Urlaubsanspruch'
                    : undefined
                }
                fullWidth
              >
                <MenuItem value="">
                  <em>offen</em>
                </MenuItem>
                {EMPLOYMENT_TYPES.map((t) => (
                  <MenuItem key={t} value={t}>
                    {EMPLOYMENT_TYPE_LABELS[t]}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label={
                  unpaid
                    ? 'Wochenstunden (Soll, optional)'
                    : 'Wochenstunden (Soll)'
                }
                disabled={busy}
                value={hours}
                onChange={(e) => {
                  setHours(e.target.value)
                  setContractTouched(true)
                }}
                inputProps={{ inputMode: 'decimal' }}
                error={hoursInvalid}
                helperText={hoursInvalid ? 'Eine Zahl von 0 bis 60.' : ' '}
                fullWidth
              />
            </Stack>
            {!unpaid && (
              <TextField
                label="Stundenlohn brutto (€, optional)"
                disabled={busy || followsBaseRate}
                value={followsBaseRate ? '' : wage}
                onChange={(e) => {
                  setWage(e.target.value)
                  setContractTouched(true)
                }}
                inputProps={{ inputMode: 'decimal' }}
                error={!followsBaseRate && wageInvalid}
                helperText={
                  followsBaseRate
                    ? 'Folgt der Grundlohn-Tabelle. Das Lohnmodell änderst du im Vertragsstand.'
                    : wageInvalid
                    ? 'Ein Betrag von 0,01 bis 999,99 €.'
                    : 'Nur du siehst den eigenen Lohn. Leer = offen.'
                }
              />
            )}
            {showContractOptions && (
              <Box
                component="fieldset"
                sx={{
                  border: 1,
                  borderColor: 'divider',
                  borderRadius: 1,
                  m: 0,
                  minWidth: 0,
                }}
              >
                <Typography component="legend" variant="subtitle2">
                  Vertragsänderung
                </Typography>
                <RadioGroup
                  aria-label="Vertragsänderung"
                  value={contractMode}
                  onChange={(_, value) => {
                    setContractMode(value)
                    setDateError(null)
                  }}
                >
                  <FormControlLabel
                    value="date"
                    disabled={busy}
                    control={<Radio sx={{ minWidth: 44, minHeight: 44 }} />}
                    label="Gilt ab"
                  />
                  <FormControlLabel
                    value="correction"
                    control={<Radio sx={{ minWidth: 44, minHeight: 44 }} />}
                    label="Korrektur (Tippfehler im heutigen Stand)"
                    disabled={busy || !employee?.contractValidFrom}
                  />
                </RadioGroup>
                {contractMode === 'date' ? (
                  <ContractDateField
                    today={today}
                    value={validFrom}
                    error={dateError}
                    disabled={busy}
                    onChange={(date) => {
                      setChosenDate(date)
                      setDateError(null)
                    }}
                  />
                ) : (
                  <Typography variant="body2" color="text.secondary">
                    Ändert auch vergangene Monate ab dem Beginn des heutigen
                    Stands (ab {formatDateDe(employee?.contractValidFrom)}).
                  </Typography>
                )}
              </Box>
            )}
            {!employee && (
              <Typography variant="body2" color="text.secondary">
                Der erste Vertragsstand gilt ab Eintritt. Lässt du den Eintritt
                offen, gilt er ab heute.
              </Typography>
            )}
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label="Eintritt"
                disabled={busy}
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                InputLabelProps={{ shrink: true }}
                helperText="optional"
                fullWidth
              />
              <TextField
                label="Austritt"
                disabled={busy}
                type="date"
                value={exitDate}
                onChange={(e) => setExitDate(e.target.value)}
                InputLabelProps={{ shrink: true }}
                error={exitBeforeEntry}
                required={leaving}
                helperText={
                  exitBeforeEntry
                    ? 'Liegt vor dem Eintritt.'
                    : leaving
                    ? 'Für das Ausscheiden mit Monatszulage erforderlich.'
                    : 'optional'
                }
                fullWidth
              />
            </Stack>
            <Box>
              <Typography
                variant="body2"
                color="text.secondary"
                id="employee-color-label"
                sx={{ mb: 0.5 }}
              >
                Farbe im Kalender
              </Typography>
              <Box
                role="radiogroup"
                aria-labelledby="employee-color-label"
                sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}
              >
                <Button
                  size="small"
                  variant={color === null ? 'contained' : 'outlined'}
                  role="radio"
                  disabled={busy}
                  aria-checked={color === null}
                  onClick={() => setColor(null)}
                >
                  Keine
                </Button>
                {EMPLOYEE_COLORS.map((c) => (
                  <Tooltip key={c} title={c}>
                    <Box
                      component="button"
                      type="button"
                      role="radio"
                      disabled={busy}
                      aria-checked={color === c}
                      aria-label={`Farbe ${c}`}
                      onClick={() => setColor(c)}
                      sx={{
                        width: 36,
                        height: 36,
                        // eigene klickbare Fläche: auf Touch 44 px
                        [TOUCH_MEDIA]: { minWidth: 44, minHeight: 44 },
                        borderRadius: '50%',
                        bgcolor: c,
                        border: 2,
                        borderColor:
                          color === c ? 'text.primary' : 'transparent',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        p: 0,
                      }}
                    >
                      {color === c && (
                        <CheckIcon
                          fontSize="small"
                          sx={{ color: theme.palette.getContrastText(c) }}
                        />
                      )}
                    </Box>
                  </Tooltip>
                ))}
              </Box>
            </Box>
            <TextField
              select
              label="Login (optional)"
              value={userId}
              onChange={(e) =>
                setUserId(e.target.value === '' ? '' : Number(e.target.value))
              }
              disabled={busy || users === null}
              error={usersError}
              helperText={
                usersError
                  ? 'Logins konnten nicht geladen werden - Verknüpfung bleibt unverändert.'
                  : 'Verknüpft die Person mit ihrem Benutzerkonto - nicht nötig, wenn sie keinen Login hat.'
              }
            >
              <MenuItem value="">
                <em>kein Login</em>
              </MenuItem>
              {/* Liste (noch) nicht da: eine bestehende Verknüpfung nicht als
                  „kein Login“ zeigen - sie bleibt beim Speichern erhalten. */}
              {users === null && employee?.userId != null && (
                <MenuItem value={employee.userId}>
                  {usersError
                    ? 'verknüpft (Liste nicht geladen)'
                    : 'verknüpft (Logins werden geladen …)'}
                </MenuItem>
              )}
              {userOptions.map((u) => (
                <MenuItem key={u.id} value={u.id}>
                  {u.displayName} ({u.username})
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Notiz (nur Inhaber)"
              disabled={busy}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              inputProps={{ maxLength: 500 }}
              multiline
              minRows={2}
              helperText="Keine Adresse, Telefonnummer, Bankdaten oder Gesundheitsangaben - die gehören in die Lohnbuchhaltung."
            />
          </Stack>
        </DialogContent>
        {error && (
          <Alert severity="error" sx={{ mx: 2 }}>
            {error}
          </Alert>
        )}
        <DialogActions>
          <Button onClick={onClose} disabled={busy} sx={{ minHeight: 44 }}>
            Abbrechen
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={busy || invalid}
            sx={{ minHeight: 44 }}
          >
            {employee ? 'Speichern' : 'Anlegen'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  )
}
