'use client'

import React from 'react'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material'
import useLatestRequest from '../../../../../components/analytics/useLatestRequest'
import {
  BENEFIT_KIND_LABELS,
  EMPLOYMENT_TYPES,
  EMPLOYMENT_TYPE_LABELS,
  isUnpaidEmploymentType,
  MEAL_LABELS,
  formatCents,
  formatTargetMinutes,
  listContracts,
  listResponsibilityLevels,
  parseBenefitInput,
  parseHoursInput,
  parseWageInput,
  type BenefitKind,
  type ContractInput,
  type Employee,
  type EmploymentType,
  type Meals,
  type SurchargeProfile,
  type TaxProfileFields,
  type WageMode,
} from '../../../../../lib/dienstplanApi'
import { parseMonth } from '../../../../../lib/dienstplanCalendar'
import { InfoButton } from '../../HoursInfo'
import ContractDialog from '../../mitarbeiter/[id]/ContractDialog'
import { messageOf } from '../../mitarbeiter/EmployeeDialog'
import {
  readTaxProfileInputs,
  taxProfileInputs,
  TaxProfileFieldsForm,
  type TaxField,
} from '../../TaxProfileFieldsForm'
import {
  calculateScenario,
  type ContractChanges,
  type ScenarioComparison,
  type ScenarioMetric,
  type ScenarioRequest,
  type ScenarioResult,
  type ScenarioRow,
} from './szenarioApi'

const labels = {
  hours: 'Wochenstunden',
  wage: 'Stundenlohn',
  level: 'Verantwortungsstufe',
  profile: 'Zuschlagsprofil',
  voucher: 'Gutschein / Sachbezug',
  meals: 'Verpflegung',
  tax: 'Steuer- und SV-Merkmale',
  employment: 'Beschäftigungsart',
}
type Kind = keyof typeof labels
const kinds = Object.keys(labels) as Kind[]
const decimal = { inputMode: 'decimal' } as const
const touch = { minHeight: 44 }
const select = { native: true } as const
const shrink = { shrink: true }
const metricLabels: Record<ScenarioMetric, string> = {
  grossCents: 'Brutto',
  netCents: 'Netto',
  payoutCents: 'Auszahlung',
  employerTotalCents: 'AG-Kosten',
}

function Comparison({ comparison }: { comparison: ScenarioComparison }) {
  return (
    <Stack spacing={2}>
      {(['month', 'year'] as const).map((range) => {
        const name = range === 'month' ? 'Monat' : 'Jahr (Monat × 12)'
        const period = comparison[range]
        return (
          <TableContainer key={range} component={Paper} variant="outlined">
            <Table
              size="small"
              aria-label={name}
              sx={{ '& th, & td': { px: { xs: 0.75, sm: 2 } } }}
            >
              <TableHead>
                <TableRow sx={{ bgcolor: 'action.hover' }}>
                  <TableCell>{name}</TableCell>
                  <TableCell align="right">Basis</TableCell>
                  <TableCell align="right">Szenario</TableCell>
                  <TableCell align="right" aria-label="Differenz">
                    Δ
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(Object.keys(metricLabels) as ScenarioMetric[]).map((key) => (
                  <TableRow key={key}>
                    <TableCell component="th" scope="row">
                      {metricLabels[key]}
                    </TableCell>
                    {(['base', 'scenario', 'delta'] as const).map((column) => {
                      const { value, minimum, partial } = period[column][key]
                      return (
                        <TableCell key={column} align="right">
                          {value === null ? (
                            'offen'
                          ) : (
                            <>
                              {minimum && 'mind. '}
                              {column === 'delta' && value > 0 ? '+' : ''}
                              {formatCents(value)}
                              {partial && (
                                <Typography variant="caption" component="div">
                                  bekannte Anteile
                                </Typography>
                              )}
                            </>
                          )}
                        </TableCell>
                      )
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )
      })}
    </Stack>
  )
}

function PersonComparison({ row }: { row: ScenarioRow }) {
  const employment = (type: EmploymentType | null) =>
    type ? EMPLOYMENT_TYPE_LABELS[type] : 'offen'
  return (
    <Stack component="section" spacing={1.5}>
      <Typography variant="h6" component="h3">
        {row.displayName}
      </Typography>
      <Typography variant="body2">
        {row.baseSource === 'ist' ? 'Ist (abgeschlossen)' : 'Plan'}{' '}
        {formatTargetMinutes(row.baseMinutes)}
        {' · '}
        {row.modelWork ? 'Modellierte Arbeitszeit' : 'Szenario'}{' '}
        {formatTargetMinutes(row.scenarioMinutes)}
      </Typography>
      <Typography variant="body2">
        Beschäftigungsart {employment(row.employment.base)}
        {row.employment.scenario !== row.employment.base &&
          ` → ${employment(row.employment.scenario)}`}
      </Typography>
      {row.modelWork && (
        <Typography variant="body2">
          {row.scenarioMinutes === null
            ? 'Das Stundenmodell bleibt offen.'
            : row.hasPlan
            ? 'Zuschlagsminuten im Verhältnis des Plans skaliert.'
            : 'Keine Schichten im Plan. Das Modell rechnet ohne Zuschläge.'}
        </Typography>
      )}
      <Comparison comparison={row.comparison} />
      {row.messages.map((message) => (
        <Alert key={message} severity="info">
          {message}
        </Alert>
      ))}
    </Stack>
  )
}

function AdoptContract({
  employee,
  today,
  prefill,
  onClose,
  onDone,
}: {
  employee: Employee
  today: string
  prefill: ContractInput
  onClose: () => void
  onDone: React.ComponentProps<typeof ContractDialog>['onDone']
}) {
  const contracts = useLatestRequest(
    () => listContracts(employee.id),
    [employee.id]
  )
  return contracts.data && !contracts.error ? (
    <ContractDialog
      employee={employee}
      today={today}
      contracts={contracts.data}
      prefill={prefill}
      onClose={onClose}
      onDone={onDone}
    />
  ) : (
    <Dialog open onClose={onClose} aria-labelledby="szenario-vertrag-laden">
      <DialogTitle id="szenario-vertrag-laden">Neuer Stand</DialogTitle>
      <DialogContent>
        {contracts.error ? (
          <Alert severity="error">
            Die Vertragsstände konnten nicht geladen werden.
          </Alert>
        ) : (
          'Vertragsstände werden geladen …'
        )}
      </DialogContent>
      <DialogActions>
        <Button sx={touch} onClick={onClose}>
          Schließen
        </Button>
        {!!contracts.error && (
          <Button sx={touch} onClick={contracts.reload}>
            Erneut versuchen
          </Button>
        )}
      </DialogActions>
    </Dialog>
  )
}

type Options<T> = {
  data: T[] | null
  loading: boolean
  error: unknown
  reload: () => void
}

export default function SzenarioClient({
  month,
  setMonth,
  employees,
  profiles,
}: {
  month: string
  setMonth: (month: string) => void
  employees: Options<Employee>
  profiles: Options<SurchargeProfile>
}) {
  const [scope, setScope] = React.useState<'person' | 'grundlohn'>('person')
  const [employeeId, setEmployeeId] = React.useState('')
  const [active, setActive] = React.useState<Kind[]>([])
  const [draft, setDraft] = React.useState<Partial<Record<Kind, string>>>({})
  const [baseMode, setBaseMode] = React.useState<'delta' | 'absolute'>('delta')
  const [newBaseRate, setNewBaseRate] = React.useState('')
  const [wageMode, setWageMode] = React.useState<WageMode>('individuell')
  const [benefitKind, setBenefitKind] = React.useState<BenefitKind>('gutschein')
  const [benefitConfirmed, setBenefitConfirmed] = React.useState(false)
  const [meals, setMeals] = React.useState<Meals>({
    breakfast: false,
    lunch: false,
    dinner: false,
  })
  const [tax, setTax] = React.useState(taxProfileInputs)
  const [taxEdits, setTaxEdits] = React.useState<TaxField[]>([])
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [result, setResult] = React.useState<{
    data: ScenarioResult
    contract?: ContractChanges
  } | null>(null)
  const [adopt, setAdopt] = React.useState(false)
  const [saved, setSaved] = React.useState<string[]>([])
  const levels = useLatestRequest(listResponsibilityLevels, [])
  const person = employees.data?.find(({ id }) => String(id) === employeeId)

  const clearResult = () => {
    setError(null)
    setResult(null)
    setSaved([])
  }

  const change = (kind: Kind, value: string) => {
    setDraft({ ...draft, [kind]: value })
    if (kind === 'voucher') setBenefitConfirmed(false)
    clearResult()
  }

  function remove(kind: Kind) {
    setActive(active.filter((item) => item !== kind))
    change(kind, '')
    if (kind === 'wage') setWageMode('individuell')
    if (kind === 'voucher') {
      setBenefitKind('gutschein')
      setBenefitConfirmed(false)
    }
    if (kind === 'meals')
      setMeals({ breakfast: false, lunch: false, dinner: false })
    if (kind === 'tax') {
      setTax(taxProfileInputs())
      setTaxEdits([])
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    clearResult()
    if (!parseMonth(month)) {
      setError('Bitte wähle einen gültigen Monat.')
      return
    }
    let input: ScenarioRequest
    let contract: ContractChanges | undefined
    if (scope === 'grundlohn') {
      const cents = parseWageInput(
        newBaseRate.trim().replace(/^\+/, ''),
        undefined,
        baseMode === 'absolute' ? 1 : -99999
      )
      if (cents === null || Number.isNaN(cents)) {
        setError(
          'Bitte gib einen Grundlohn oder eine Änderung in Euro mit höchstens zwei Nachkommastellen ein.'
        )
        return
      }
      input = {
        month,
        changes: {
          baseRate:
            baseMode === 'absolute'
              ? { hourlyCents: cents }
              : { deltaCents: cents },
        },
      }
    } else {
      if (!person) {
        setError('Bitte wähle eine Person.')
        return
      }
      contract = {}
      const values = {
        hours: parseHoursInput(draft.hours ?? ''),
        wage: parseWageInput(draft.wage ?? ''),
        voucher: parseBenefitInput(draft.voucher ?? ''),
      }
      for (const kind of ['hours', 'wage', 'voucher'] as const) {
        if (kind === 'wage' && wageMode === 'grundlohn') continue
        const value = values[kind]
        if (
          active.includes(kind) &&
          (Number.isNaN(value) || (value === null && kind !== 'voucher'))
        ) {
          setError(`Bitte prüfe die Eingabe für „${labels[kind]}“.`)
          return
        }
      }
      if (active.includes('hours')) contract.weeklyHours = values.hours
      if (active.includes('wage')) {
        contract.wageMode = wageMode
        if (wageMode === 'individuell') contract.hourlyWageCents = values.wage
      }
      if (active.includes('level'))
        contract.responsibilityLevelId = Number(draft.level) || null
      if (active.includes('profile'))
        contract.surchargeProfileId = Number(draft.profile) || null
      if (active.includes('voucher')) {
        contract.benefitCents = values.voucher
        contract.benefitKind = values.voucher === null ? null : benefitKind
        contract.benefitConfirmed = values.voucher !== null && benefitConfirmed
      }
      if (active.includes('meals')) contract.meals = meals
      if (active.includes('employment'))
        contract.employmentType = (draft.employment ||
          null) as EmploymentType | null
      const taxValues = readTaxProfileInputs(tax)
      if (taxEdits.some((key) => Number.isNaN(taxValues[key]))) {
        setError('Bitte prüfe die Eingaben für die Steuer- und SV-Merkmale.')
        return
      }
      const taxProfile: Partial<TaxProfileFields> | undefined =
        active.includes('tax') && taxEdits.length
          ? Object.fromEntries(taxEdits.map((key) => [key, taxValues[key]]))
          : undefined
      input = {
        month,
        employeeId: person.id,
        changes: { contract, taxProfile },
      }
    }
    setBusy(true)
    try {
      setResult({ data: await calculateScenario(input), contract })
    } catch (reason) {
      setError(messageOf(reason, 'Das Szenario konnte nicht berechnet werden.'))
    } finally {
      setBusy(false)
    }
  }

  const text = (kind: 'hours' | 'wage' | 'voucher', label: string) => (
    <TextField
      label={label}
      value={draft[kind] ?? ''}
      disabled={busy}
      onChange={(event) => change(kind, event.target.value)}
      inputProps={decimal}
    />
  )

  const settings = (
    kind: 'level' | 'profile',
    options: Options<{ id: number; name: string }>
  ) => (
    <>
      <TextField
        select
        label={labels[kind]}
        disabled={busy || options.loading || !!options.error}
        SelectProps={select}
        InputLabelProps={shrink}
        value={draft[kind] ?? ''}
        onChange={(event) => change(kind, event.target.value)}
      >
        <option value="">Keine Zuordnung</option>
        {options.data?.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </TextField>
      {!!options.error && (
        <Alert
          severity="error"
          action={
            <Button sx={touch} onClick={options.reload}>
              Erneut versuchen
            </Button>
          }
        >
          {labels[kind]} konnte nicht geladen werden.
        </Alert>
      )}
    </>
  )

  const data = result?.data.month === month ? result.data : undefined
  const canAdopt =
    data?.scope === 'person' && data.row.canAdopt && person && result?.contract
  return (
    <Stack spacing={3}>
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack component="form" onSubmit={submit} spacing={2} noValidate>
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="h6" component="h2">
              Was wäre, wenn …
            </Typography>
            <InfoButton info="szenario" />
          </Stack>
          <TextField
            select
            label="Szenario für"
            value={scope}
            SelectProps={select}
            InputLabelProps={shrink}
            disabled={busy}
            onChange={(event) => {
              setScope(event.target.value as typeof scope)
              clearResult()
            }}
          >
            <option value="person">Eine Person</option>
            <option value="grundlohn">Alle mit Grundlohn</option>
          </TextField>
          <TextField
            label="Monat"
            type="month"
            value={month}
            InputLabelProps={shrink}
            disabled={busy}
            onChange={(event) => {
              setMonth(event.target.value)
              clearResult()
            }}
          />
          {scope === 'grundlohn' ? (
            <>
              <TextField
                select
                label="Grundlohn ändern"
                value={baseMode}
                SelectProps={select}
                InputLabelProps={shrink}
                disabled={busy}
                onChange={(event) => {
                  setBaseMode(event.target.value as typeof baseMode)
                  setNewBaseRate('')
                  clearResult()
                }}
              >
                <option value="delta">Um einen Betrag ändern</option>
                <option value="absolute">Neuen Satz festlegen</option>
              </TextField>
              <TextField
                label={
                  baseMode === 'delta'
                    ? 'Änderung in €/Std.'
                    : 'Neuer Grundlohn in €/Std.'
                }
                value={newBaseRate}
                disabled={busy}
                inputProps={decimal}
                onChange={(event) => {
                  setNewBaseRate(event.target.value)
                  clearResult()
                }}
              />
            </>
          ) : (
            <>
              <TextField
                select
                label="Person"
                value={employeeId}
                SelectProps={select}
                InputLabelProps={shrink}
                disabled={busy || employees.loading || !!employees.error}
                onChange={(event) => {
                  setEmployeeId(event.target.value)
                  clearResult()
                }}
              >
                <option value="">
                  {employees.loading
                    ? 'Personen werden geladen …'
                    : 'Person wählen'}
                </option>
                {employees.data
                  ?.filter(
                    ({ employmentType }) =>
                      !isUnpaidEmploymentType(employmentType)
                  )
                  .map(({ id, displayName }) => (
                    <option key={id} value={id}>
                      {displayName}
                    </option>
                  ))}
              </TextField>
              {!!employees.error && (
                <Alert
                  severity="error"
                  action={
                    <Button sx={touch} onClick={employees.reload}>
                      Erneut versuchen
                    </Button>
                  }
                >
                  Die Personen konnten nicht geladen werden.
                </Alert>
              )}
              <TextField
                select
                label="Änderung hinzufügen"
                value=""
                SelectProps={select}
                InputLabelProps={shrink}
                disabled={busy || active.length === kinds.length}
                onChange={(event) => {
                  setActive([...active, event.target.value as Kind])
                  clearResult()
                }}
              >
                <option value="">Änderung wählen</option>
                {kinds
                  .filter((kind) => !active.includes(kind))
                  .map((kind) => (
                    <option key={kind} value={kind}>
                      {labels[kind]}
                    </option>
                  ))}
              </TextField>
              {active.length > 0 && (
                <Stack
                  direction="row"
                  useFlexGap
                  flexWrap="wrap"
                  spacing={1}
                  aria-label="Änderungen"
                >
                  {active.map((kind) => (
                    <Chip
                      key={kind}
                      disabled={busy}
                      label={labels[kind]}
                      aria-label={`Änderung ${labels[kind]} entfernen`}
                      onDelete={() => remove(kind)}
                      sx={{
                        minHeight: 44,
                        '& .MuiChip-deleteIcon': {
                          width: 44,
                          height: 44,
                          p: 1.25,
                        },
                      }}
                    />
                  ))}
                </Stack>
              )}
              {active.includes('hours') && text('hours', 'Neue Wochenstunden')}
              {active.includes('wage') && (
                <>
                  <TextField
                    select
                    label="Lohnmodell"
                    value={wageMode}
                    SelectProps={select}
                    InputLabelProps={shrink}
                    disabled={busy}
                    onChange={(event) => {
                      setWageMode(event.target.value as WageMode)
                      clearResult()
                    }}
                  >
                    <option value="individuell">Individuell</option>
                    <option value="grundlohn">Grundlohn</option>
                  </TextField>
                  {wageMode === 'individuell' &&
                    text('wage', 'Individueller Stundenlohn in €')}
                </>
              )}
              {active.includes('level') && settings('level', levels)}
              {active.includes('profile') && settings('profile', profiles)}
              {active.includes('voucher') && (
                <>
                  {text('voucher', 'Sachbezug in € (leer zum Entfernen)')}
                  <TextField
                    select
                    label="Sachbezugsart"
                    value={benefitKind}
                    SelectProps={select}
                    InputLabelProps={shrink}
                    disabled={busy}
                    onChange={(event) => {
                      setBenefitKind(event.target.value as BenefitKind)
                      setBenefitConfirmed(false)
                      clearResult()
                    }}
                  >
                    {Object.entries(BENEFIT_KIND_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </TextField>
                  <FormControlLabel
                    label="Bedingungen bestätigt (Steuerberater)"
                    sx={touch}
                    control={
                      <Checkbox
                        checked={benefitConfirmed}
                        disabled={busy}
                        onChange={(event) => {
                          setBenefitConfirmed(event.target.checked)
                          clearResult()
                        }}
                      />
                    }
                  />
                </>
              )}
              {active.includes('meals') && (
                <Stack
                  component="fieldset"
                  sx={{ borderColor: 'divider', borderWidth: 1, m: 0 }}
                >
                  <Typography component="legend">
                    Verpflegung im Szenario
                  </Typography>
                  {(Object.keys(MEAL_LABELS) as (keyof Meals)[]).map((key) => (
                    <FormControlLabel
                      key={key}
                      label={MEAL_LABELS[key]}
                      sx={touch}
                      control={
                        <Checkbox
                          checked={meals[key]}
                          disabled={busy}
                          onChange={(event) => {
                            setMeals({ ...meals, [key]: event.target.checked })
                            clearResult()
                          }}
                        />
                      }
                    />
                  ))}
                </Stack>
              )}
              {active.includes('employment') && (
                <TextField
                  select
                  label="Neue Beschäftigungsart"
                  value={draft.employment ?? ''}
                  SelectProps={select}
                  InputLabelProps={shrink}
                  disabled={busy}
                  onChange={(event) => change('employment', event.target.value)}
                >
                  <option value="">Offen</option>
                  {EMPLOYMENT_TYPES.filter(
                    // Ein Szenario rechnet Lohn - „Inhaber (unbezahlt)“ hat keinen.
                    (type) => !isUnpaidEmploymentType(type)
                  ).map((type) => (
                    <option key={type} value={type}>
                      {EMPLOYMENT_TYPE_LABELS[type]}
                    </option>
                  ))}
                </TextField>
              )}
              {active.includes('tax') && (
                <>
                  <Typography variant="body2">
                    Unberührte Felder übernehmen den Stand am Monatsende bzw. am
                    Austritt.
                  </Typography>
                  <TaxProfileFieldsForm
                    values={tax}
                    disabled={busy}
                    onChange={(next) => {
                      setTaxEdits(
                        Array.from(
                          new Set([
                            ...taxEdits,
                            ...(Object.keys(tax) as TaxField[]).filter(
                              (key) => next[key] !== tax[key]
                            ),
                          ])
                        )
                      )
                      setTax(next)
                      clearResult()
                    }}
                  />
                </>
              )}
            </>
          )}
          {error && <Alert severity="error">{error}</Alert>}
          <Button
            type="submit"
            variant="contained"
            disabled={
              busy ||
              (scope === 'person' && !person) ||
              (scope === 'person' &&
                active.includes('level') &&
                !levels.data) ||
              (scope === 'person' &&
                active.includes('profile') &&
                !profiles.data)
            }
            sx={{ ...touch, alignSelf: { sm: 'flex-start' } }}
          >
            {busy ? 'Wird berechnet …' : 'Szenario berechnen'}
          </Button>
        </Stack>
      </Paper>
      {saved.map((message) => (
        <Alert severity="info" key={message}>
          {message}
        </Alert>
      ))}
      {data && (
        <Stack
          spacing={2}
          component="section"
          aria-label="Ergebnis des Szenarios"
        >
          <Typography variant="body2" color="text.secondary">
            Geschätzter Vergleich – keine Lohnabrechnung
          </Typography>
          {data.scope === 'grundlohn' ? (
            data.rows.length ? (
              <>
                <Typography variant="h6" component="h2">
                  Summe
                </Typography>
                <Comparison comparison={data.comparison} />
                {data.rows.map((row) => (
                  <PersonComparison row={row} key={row.employeeId} />
                ))}
              </>
            ) : (
              <Alert severity="info">
                Für diesen Monat gibt es keine Personen mit Grundlohn.
              </Alert>
            )
          ) : (
            <PersonComparison row={data.row} />
          )}
          {canAdopt && (
            <Box>
              <Button
                variant="outlined"
                sx={touch}
                onClick={() => setAdopt(true)}
              >
                Als Vertragsstand übernehmen
              </Button>
            </Box>
          )}
          {adopt && canAdopt && (
            <AdoptContract
              employee={person}
              today={data.today}
              prefill={{
                ...canAdopt,
                validFrom: [
                  `${data.month}-01`,
                  person.entryDate ?? '',
                ].sort()[1],
              }}
              onClose={() => setAdopt(false)}
              onDone={(warnings) => {
                setAdopt(false)
                setResult(null)
                setSaved([
                  'Vertragsstand gespeichert.',
                  ...warnings.map(({ message }) => message),
                ])
              }}
            />
          )}
        </Stack>
      )}
    </Stack>
  )
}
