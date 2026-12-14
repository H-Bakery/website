'use client'

import React from 'react'
import Link from 'next/link'
import {
  Alert,
  Box,
  Button,
  MenuItem,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material'
import useLatestRequest from '../../../../../components/analytics/useLatestRequest'
import { ErrorState } from '../../../../../components/layout'
import {
  checkTaxProfile,
  EMPLOYMENT_TYPE_LABELS,
  fetchEmployees,
  isUnpaidEmploymentType,
  formatCents,
  formatDateDe,
  formatWage,
  listSurchargeProfiles,
  parseBenefitInput,
  parseHoursInput,
} from '../../../../../lib/dienstplanApi'
import {
  formatMonthTitle,
  parseMonth,
  parseYear,
  stundenHref,
  YEAR_MIN,
  YEAR_MAX,
} from '../../../../../lib/dienstplanCalendar'
import { DienstplanPageLayout } from '../../DienstplanPageLayout'
import { InfoButton } from '../../HoursInfo'
import {
  readTaxProfileInputs,
  taxProfileInputs,
  taxProfileSummary,
  TaxProfileFieldsForm,
} from '../../TaxProfileFieldsForm'
import { messageOf } from '../../mitarbeiter/EmployeeDialog'
import {
  calculatePayroll,
  type CalculatorDirection,
  type CalculatorEmployment,
  type CalculatorResult,
  type CalculatorRow,
} from './rechnerApi'
import SzenarioClient from './SzenarioClient'

const employmentLabels: Record<CalculatorEmployment, string> = {
  minijob: 'Minijob mit Pauschalsteuer',
  midijob: 'Midijob (Übergangsbereich)',
  versicherungspflichtig: 'Voll beitragspflichtig',
}
const directionLabels = {
  'net-to-gross': 'Wunsch-Netto → Brutto',
  'gross-to-net': 'Brutto → Netto',
} satisfies Record<CalculatorDirection, string>
const grid = {
  display: 'grid',
  gap: 2,
  gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
}
const decimal = { inputMode: 'decimal' } as const
const monthNow = () =>
  new Intl.DateTimeFormat('sv-SE', {
    year: 'numeric',
    month: '2-digit',
    timeZone: 'Europe/Berlin',
  }).format(new Date())

function money(cents: number | null | undefined) {
  return cents == null ? 'offen' : formatCents(cents)
}

function ResultRow({ row }: { row: CalculatorRow }) {
  const amounts = [
    ['Grundbrutto', money(row.baseGrossCents)],
    ['Gesamtbrutto', money(row.grossCents)],
    ['Netto', money(row.netCents)],
    ['Auszahlung', money(row.payoutCents)],
    ['Stundensatz', formatWage(row.hourlyCents)],
    [
      'Arbeitgeberkosten',
      row.minimum
        ? `mind. ${money(row.employerTotalCents)}`
        : money(row.employerTotalCents),
    ],
  ]
  return (
    <Paper component="section" variant="outlined" sx={{ p: 2, minWidth: 0 }}>
      <Stack spacing={1.5}>
        <Typography component="h3" variant="h6">
          {employmentLabels[row.employment]}
        </Typography>
        {row.message && (
          <Typography color="text.secondary">{row.message}</Typography>
        )}
        {row.overshootCents === 1 && !row.message && (
          <Typography variant="body2" color="text.secondary">
            Ziel um {money(row.overshootCents)} überschritten.
          </Typography>
        )}
        {row.status !== 'unreachable' && row.status !== 'calculator-limit' && (
          <>
            <Box
              component="dl"
              sx={{
                m: 0,
                display: 'grid',
                gridTemplateColumns: '1fr auto',
                gap: 0.75,
              }}
            >
              {amounts.map(([label, amount]) => (
                <React.Fragment key={label}>
                  <Box component="dt">{label}</Box>
                  <Box
                    component="dd"
                    sx={{ m: 0, textAlign: 'right', fontWeight: 600 }}
                  >
                    {amount}
                  </Box>
                </React.Fragment>
              ))}
            </Box>
            {row.netCents != null && (
              <Stack spacing={0.25}>
                <Typography variant="body2">
                  Netto aus Grundlohn {money(row.netBaseCents)}
                </Typography>
                <Typography variant="body2">
                  Steuerfrei obendrauf · Nachtzuschläge{' '}
                  {money(row.taxFreeSurchargeCents)}, Sachbezug{' '}
                  {money(row.taxFreeBenefitCents)}
                </Typography>
                {!!row.netTaxableExtrasCents && (
                  <Typography variant="body2">
                    Übriger Nettoeffekt aus Zuschlägen und Bezügen{' '}
                    {money(row.netTaxableExtrasCents)}
                  </Typography>
                )}
              </Stack>
            )}
            {!!row.benefitCents && (
              <Typography variant="body2">
                Sachbezug {money(row.benefitCents)} · von der Auszahlung
                abgezogen
              </Typography>
            )}
            <Typography variant="body2" fontWeight={600}>
              {row.marginalEmployerCents == null
                ? 'Arbeitgeberkosten für 1 € mehr netto offen'
                : `1 € mehr netto kostet ${formatCents(
                    row.marginalEmployerCents
                  )} Arbeitgeberkosten.`}
              <InfoButton info="rechnerMehrNetto" />
            </Typography>
          </>
        )}
        {!!(row.assumptions?.length || row.notes?.length) && (
          <Box component="ul" sx={{ m: 0, pl: 2.5, color: 'text.secondary' }}>
            {[...(row.assumptions ?? []), ...(row.notes ?? [])].map((note) => (
              <Typography key={note} component="li" variant="body2">
                {note}
              </Typography>
            ))}
          </Box>
        )}
      </Stack>
    </Paper>
  )
}

function Results({ result }: { result: CalculatorResult }) {
  const { person, assumptions } = result
  const confirmed = person?.confirmedEmploymentType
  const preferred =
    confirmed === 'vollzeit' || confirmed === 'teilzeit'
      ? 'versicherungspflichtig'
      : confirmed
  const rows = [...result.rows].sort(
    (a, b) =>
      Number(b.employment === preferred) - Number(a.employment === preferred)
  )
  return (
    <Stack component="section" spacing={2} aria-labelledby="rechner-ergebnis">
      <Typography
        id="rechner-ergebnis"
        component="h2"
        variant="h5"
        aria-live="polite"
      >
        Geschätztes Ergebnis für {formatMonthTitle(`${result.month}-01`)}
      </Typography>
      <Stack spacing={0.5}>
        {person && (
          <>
            <Typography fontWeight={600}>
              {person.name} · Bestätigte Beschäftigungsart{' '}
              {confirmed ? EMPLOYMENT_TYPE_LABELS[confirmed] : 'offen'}
            </Typography>
            <Typography color="text.secondary">
              {person.message ??
                (person.profileDate
                  ? `Steuer- und SV-Merkmale aus dem Stand ab ${formatDateDe(
                      person.profileDate
                    )}`
                  : 'Steuer- und SV-Merkmale offen')}
            </Typography>
          </>
        )}
        {assumptions.profile && (
          <Typography>
            <strong>Annahme</strong> ·{' '}
            {taxProfileSummary(assumptions.profile) || 'Alle Angaben offen.'}
          </Typography>
        )}
        {assumptions.source === 'open' && (
          <Typography>Steuer- und SV-Merkmale offen</Typography>
        )}
      </Stack>
      <Box
        sx={{
          ...grid,
          gridTemplateColumns: { xs: '1fr', lg: 'repeat(3, minmax(0, 1fr))' },
        }}
      >
        {rows.map((row) => (
          <ResultRow key={row.employment} row={row} />
        ))}
      </Box>
    </Stack>
  )
}

export default function RechnerClient({
  initialMonth,
}: {
  initialMonth?: string
}) {
  const [month, setMonth] = React.useState(
    () => parseMonth(initialMonth)?.slice(0, 7) ?? monthNow()
  )
  const [tab, setTab] = React.useState<'rechner' | 'szenario'>('rechner')
  const [scenarioOpened, setScenarioOpened] = React.useState(false)
  const [direction, setDirection] =
    React.useState<CalculatorDirection>('net-to-gross')
  const [amount, setAmount] = React.useState('')
  const [source, setSource] = React.useState('open')
  const [employee, setEmployee] = React.useState('')
  const [assumption, setAssumption] = React.useState(() => taxProfileInputs())
  const [weeklyHours, setWeeklyHours] = React.useState('')
  const [benefit, setBenefit] = React.useState('')
  const [nightHours, setNightHours] = React.useState('')
  const [surchargeProfile, setSurchargeProfile] = React.useState('')
  const [startTime, setStartTime] = React.useState('')
  const [endTime, setEndTime] = React.useState('')
  const [result, setResult] = React.useState<CalculatorResult | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [profileError, setProfileError] =
    React.useState<ReturnType<typeof checkTaxProfile>>(null)
  const employees = useLatestRequest(fetchEmployees, [])
  const surchargeProfiles = useLatestRequest(listSurchargeProfiles, [])
  const night = !!nightHours.trim() && parseHoursInput(nightHours) !== 0

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    setError(null)
    setProfileError(null)
    setResult(null)
    const amountCents = parseBenefitInput(amount)
    const hours = parseHoursInput(weeklyHours)
    const benefitCents = parseBenefitInput(benefit)
    const nightValue = parseHoursInput(nightHours)
    const profile =
      source === 'assumption' ? readTaxProfileInputs(assumption) : undefined
    const invalidProfile = profile ? checkTaxProfile(profile) : null
    if (invalidProfile) {
      setProfileError(invalidProfile)
      return
    }
    const fail = (message: string) => setError(message)
    if (!parseMonth(month) || !parseYear(month.slice(0, 4)))
      return fail(
        'Bitte einen gültigen Monat und ein Jahr zwischen 2000 und 2100 wählen.'
      )
    if (amountCents === null || Number.isNaN(amountCents))
      return fail(
        'Bitte gib einen Monatsbetrag in Euro mit höchstens zwei Nachkommastellen ein.'
      )
    if (Number.isNaN(hours) || hours === 0)
      return fail(
        'Bitte gib Wochenstunden größer als 0 und bis 60 ein oder lass sie offen.'
      )
    if (Number.isNaN(benefitCents))
      return fail(
        'Bitte gib den Sachbezug als Eurobetrag mit höchstens zwei Nachkommastellen ein.'
      )
    if (source === 'employee' && !employee)
      return fail('Bitte wähle eine Person.')
    if (night && (!nightValue || !surchargeProfile || !startTime || !endTime)) {
      return fail(
        'Bitte gib für die Nachtstunden auch Zuschlagsprofil, Beginn und Ende an.'
      )
    }
    const input = {
      month,
      weeklyHours: hours,
      benefitCents,
      employeeId: source === 'employee' ? Number(employee) : undefined,
      assumption: profile,
      surcharges: nightValue
        ? {
            profileId: Number(surchargeProfile),
            weeklyHours: nightValue,
            startTime,
            endTime,
          }
        : undefined,
    }
    setBusy(true)
    try {
      setResult(
        await calculatePayroll(
          direction === 'net-to-gross'
            ? { ...input, direction, targetNetCents: amountCents }
            : { ...input, direction, grossCents: amountCents }
        )
      )
    } catch (error) {
      setError(
        messageOf(error, 'Die Lohnschätzung konnte nicht berechnet werden.')
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <DienstplanPageLayout
      title="Brutto-Netto-Rechner"
      tabSearch={{ '/admin/dienstplan/stunden': `monat=${month}` }}
    >
      <Stack spacing={3}>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
          <Button
            component={Link}
            href={stundenHref(parseMonth(month) ?? undefined, 'alle')}
            sx={{ minHeight: 44 }}
          >
            Zurück zu Stunden &amp; Lohn
          </Button>
          {tab === 'rechner' && <InfoButton info="rechner" />}
        </Stack>
        <Tabs
          value={tab}
          aria-label="Lohn berechnen und vergleichen"
          onChange={(_, selected) => {
            setTab(selected)
            if (selected === 'szenario') setScenarioOpened(true)
          }}
        >
          <Tab
            value="rechner"
            label="Rechner"
            id="rechner-tab"
            aria-controls="rechner-panel"
          />
          <Tab
            value="szenario"
            label="Szenario"
            id="szenario-tab"
            aria-controls="szenario-panel"
          />
        </Tabs>
        <Stack
          role="tabpanel"
          id="rechner-panel"
          aria-labelledby="rechner-tab"
          hidden={tab !== 'rechner'}
          spacing={3}
          sx={tab !== 'rechner' ? { display: 'none' } : undefined}
        >
          <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
            <Stack
              component="form"
              spacing={2.5}
              onSubmit={submit}
              noValidate
              onChange={() => {
                setResult(null)
                setError(null)
              }}
            >
              <Box sx={grid}>
                <TextField
                  select
                  label="Rechenrichtung"
                  value={direction}
                  disabled={busy}
                  onChange={(event) => {
                    setDirection(event.target.value as CalculatorDirection)
                    setAmount('')
                    setResult(null)
                  }}
                >
                  {Object.entries(directionLabels).map(([key, label]) => (
                    <MenuItem key={key} value={key}>
                      {label}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  label="Jahr und Monat"
                  type="month"
                  InputLabelProps={{ shrink: true }}
                  inputProps={{ min: `${YEAR_MIN}-01`, max: `${YEAR_MAX}-12` }}
                  required
                  value={month}
                  disabled={busy}
                  onChange={(event) => setMonth(event.target.value)}
                />
                <TextField
                  label={
                    direction === 'net-to-gross'
                      ? 'Wunsch-Netto (€)'
                      : 'Monatsgrundbrutto (€)'
                  }
                  required
                  value={amount}
                  inputProps={decimal}
                  disabled={busy}
                  onChange={(event) => setAmount(event.target.value)}
                />
                <TextField
                  label="Wochenstunden"
                  value={weeklyHours}
                  inputProps={decimal}
                  disabled={busy}
                  onChange={(event) => setWeeklyHours(event.target.value)}
                />
                <TextField
                  label="Sachbezug pro Monat (€)"
                  value={benefit}
                  inputProps={decimal}
                  disabled={busy}
                  onChange={(event) => setBenefit(event.target.value)}
                />
                <TextField
                  label="Typische Nachtstunden je Woche"
                  value={nightHours}
                  inputProps={decimal}
                  disabled={busy}
                  onChange={(event) => setNightHours(event.target.value)}
                />
              </Box>
              {night && (
                <Stack spacing={2}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <Typography component="h2" variant="subtitle1">
                      Nachtzuschläge
                    </Typography>
                    <InfoButton info="rechnerNacht" />
                  </Stack>
                  {!!surchargeProfiles.error && (
                    <ErrorState
                      message={messageOf(
                        surchargeProfiles.error,
                        'Die Zuschlagsprofile konnten nicht geladen werden.'
                      )}
                      onRetry={surchargeProfiles.reload}
                    />
                  )}
                  <TextField
                    select
                    label="Zuschlagsprofil"
                    value={surchargeProfile}
                    disabled={busy || surchargeProfiles.loading}
                    onChange={(event) => {
                      setSurchargeProfile(event.target.value)
                      setResult(null)
                    }}
                  >
                    <MenuItem value="">Zuschlagsprofil wählen</MenuItem>
                    {surchargeProfiles.data?.map(({ id, name }) => (
                      <MenuItem key={id} value={String(id)}>
                        {name}
                      </MenuItem>
                    ))}
                  </TextField>
                  <Box sx={grid}>
                    <TextField
                      label="Typischer Beginn"
                      type="time"
                      InputLabelProps={{ shrink: true }}
                      value={startTime}
                      disabled={busy}
                      onChange={(event) => setStartTime(event.target.value)}
                    />
                    <TextField
                      label="Typisches Ende"
                      type="time"
                      InputLabelProps={{ shrink: true }}
                      value={endTime}
                      disabled={busy}
                      onChange={(event) => setEndTime(event.target.value)}
                    />
                  </Box>
                </Stack>
              )}
              <TextField
                select
                label="Steuer- und SV-Merkmale"
                value={source}
                disabled={busy}
                onChange={(event) => {
                  setSource(event.target.value)
                  setProfileError(null)
                  setResult(null)
                }}
              >
                <MenuItem value="open">Offen lassen</MenuItem>
                <MenuItem value="employee">Aus Person übernehmen</MenuItem>
                <MenuItem value="assumption">Als Annahme eingeben</MenuItem>
              </TextField>
              {source === 'employee' && (
                <>
                  {!!employees.error && (
                    <ErrorState
                      message={messageOf(
                        employees.error,
                        'Die Personen konnten nicht geladen werden.'
                      )}
                      onRetry={employees.reload}
                    />
                  )}
                  <TextField
                    select
                    label="Person"
                    value={employee}
                    disabled={busy || employees.loading}
                    onChange={(event) => {
                      setEmployee(event.target.value)
                      setResult(null)
                    }}
                  >
                    <MenuItem value="">Person wählen</MenuItem>
                    {employees.data
                      ?.filter(
                        // Inhaber (unbezahlt) haben keinen Lohn (TASK-091).
                        ({ employmentType }) =>
                          !isUnpaidEmploymentType(employmentType)
                      )
                      .map(({ id, displayName }) => (
                        <MenuItem key={id} value={String(id)}>
                          {displayName}
                        </MenuItem>
                      ))}
                  </TextField>
                </>
              )}
              {source === 'assumption' && (
                <TaxProfileFieldsForm
                  values={assumption}
                  disabled={busy}
                  error={profileError}
                  flatTaxOnly
                  onChange={(values) => {
                    setAssumption(values)
                    setProfileError(null)
                    setResult(null)
                  }}
                />
              )}
              {(error || profileError) && (
                <Alert severity="error">{error ?? profileError?.message}</Alert>
              )}
              <Button
                type="submit"
                variant="contained"
                disabled={busy}
                sx={{ minHeight: 44, alignSelf: { sm: 'flex-start' } }}
              >
                {busy ? 'Wird berechnet …' : 'Berechnen'}
              </Button>
            </Stack>
          </Paper>
          {result?.month === month && <Results result={result} />}
        </Stack>
        <Box
          role="tabpanel"
          id="szenario-panel"
          aria-labelledby="szenario-tab"
          hidden={tab !== 'szenario'}
        >
          {scenarioOpened && (
            <SzenarioClient
              month={month}
              setMonth={setMonth}
              employees={employees}
              profiles={surchargeProfiles}
            />
          )}
        </Box>
      </Stack>
    </DienstplanPageLayout>
  )
}
