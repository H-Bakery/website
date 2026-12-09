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
  MenuItem,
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
import {
  ErrorState,
  LoadingState,
  PageSection,
} from '../../../../components/layout'
import {
  deleteResponsibilityLevel,
  deleteResponsibilityRate,
  deleteWageRate,
  formatCents,
  formatDateDe,
  formatWage,
  isIsoDate,
  listResponsibilityLevels,
  listWageRates,
  parseWageInput,
  saveResponsibilityLevel,
  saveResponsibilityRate,
  saveWageRate,
  wageToInput,
  type DienstplanWarning,
  type Employee,
  type MinimumWageCheck,
  type ResponsibilityLevel,
  type ResponsibilityRate,
  type WageRate,
} from '../../../../lib/dienstplanApi'
import { InfoButton, MinimumWageNote } from '../HoursInfo'
import { useFullScreenDialog } from '../AbsenceDialog'
import { messageOf } from './EmployeeDialog'

type Editor =
  | { kind: 'wage'; row?: WageRate }
  | { kind: 'level'; row?: ResponsibilityLevel }
  | { kind: 'allowance'; level: ResponsibilityLevel; row?: ResponsibilityRate }
  | {
      kind: 'delete'
      label: string
      history: boolean
      remove: () => Promise<void>
    }

const touch = { minHeight: 44 }

export default function WageSettingsPanel({
  employees,
  onChange,
}: {
  employees: Employee[]
  onChange: () => void
}) {
  const [settings, setSettings] = React.useState<{
    rates: WageRate[]
    levels: ResponsibilityLevel[]
  }>()
  const [loadError, setLoadError] = React.useState<string>()
  const [editor, setEditor] = React.useState<Editor>()
  const [warnings, setWarnings] = React.useState<DienstplanWarning[]>([])

  const load = React.useCallback(async () => {
    setLoadError(undefined)
    try {
      const [rates, levels] = await Promise.all([
        listWageRates(),
        listResponsibilityLevels(),
      ])
      setSettings({ rates, levels })
    } catch (error) {
      setLoadError(
        messageOf(error, 'Grundlohn und Stufen konnten nicht geladen werden.')
      )
    }
  }, [])

  React.useEffect(() => {
    void load()
  }, [load])

  return (
    <PageSection title="Grundlohn & Stufen" anchorId="grundlohn-und-stufen">
      {loadError && (
        <ErrorState message={loadError} onRetry={() => void load()} />
      )}
      {!settings && !loadError && (
        <LoadingState label="Grundlohn und Stufen werden geladen …" />
      )}
      {warnings.map((warning) => (
        <Alert
          key={warning.code}
          severity="warning"
          onClose={() => setWarnings([])}
        >
          {warning.message}
        </Alert>
      ))}
      {settings && (
        <Stack spacing={3}>
          <Box>
            <Stack
              direction="row"
              alignItems="center"
              justifyContent="space-between"
              flexWrap="wrap"
            >
              <Typography component="h3" variant="subtitle1">
                Grundlohn <InfoButton info="grundlohn" />
              </Typography>
              <Button sx={touch} onClick={() => setEditor({ kind: 'wage' })}>
                Grundlohn anlegen
              </Button>
            </Stack>
            {settings.rates.length ? (
              <RateHistory
                label="Grundlohn-Verlauf"
                rows={settings.rates.map((row) => ({
                  id: row.id,
                  date: row.validFrom,
                  amount: formatWage(row.hourlyCents),
                  check: row.minimumWage,
                  edit: () => setEditor({ kind: 'wage', row }),
                  remove: () =>
                    setEditor({
                      kind: 'delete',
                      label: `Grundlohn ab ${formatDateDe(row.validFrom)}`,
                      history: true,
                      remove: () => deleteWageRate(row.id),
                    }),
                }))}
              />
            ) : (
              <Typography color="text.secondary">
                Noch kein Grundlohn hinterlegt
              </Typography>
            )}
          </Box>

          <Box>
            <Stack
              direction="row"
              alignItems="center"
              justifyContent="space-between"
              flexWrap="wrap"
            >
              <Typography component="h3" variant="subtitle1">
                Verantwortungsstufen <InfoButton info="verantwortung" />
              </Typography>
              <Button sx={touch} onClick={() => setEditor({ kind: 'level' })}>
                Stufe anlegen
              </Button>
            </Stack>
            {settings.levels.length === 0 && (
              <Typography color="text.secondary">
                Noch keine Verantwortungsstufen hinterlegt
              </Typography>
            )}
            <Stack spacing={2}>
              {settings.levels.map((level) => (
                <Box
                  key={level.id}
                  sx={{
                    border: 1,
                    borderColor: 'divider',
                    borderRadius: 1,
                    p: 1,
                  }}
                >
                  <Typography component="h4" variant="subtitle2">
                    {level.name}
                  </Typography>
                  <Stack direction="row" flexWrap="wrap">
                    <Button
                      size="small"
                      sx={touch}
                      onClick={() => setEditor({ kind: 'allowance', level })}
                    >
                      Zulage anlegen
                    </Button>
                    <Button
                      size="small"
                      sx={touch}
                      onClick={() => setEditor({ kind: 'level', row: level })}
                    >
                      Stufe umbenennen
                    </Button>
                    <Button
                      size="small"
                      sx={touch}
                      color="error"
                      onClick={() =>
                        setEditor({
                          kind: 'delete',
                          label: level.name,
                          history: false,
                          remove: () => deleteResponsibilityLevel(level.id),
                        })
                      }
                    >
                      Stufe löschen
                    </Button>
                  </Stack>
                  {level.versions.length ? (
                    <RateHistory
                      label={`Zulagenverlauf ${level.name}`}
                      rows={level.versions.map((row) => ({
                        id: row.id,
                        date: row.validFrom,
                        amount:
                          row.centsPerMonth === null
                            ? formatWage(row.centsPerHour)
                            : `${formatCents(row.centsPerMonth)} / Monat`,
                        edit: () =>
                          setEditor({ kind: 'allowance', level, row }),
                        remove: () =>
                          setEditor({
                            kind: 'delete',
                            label: `Zulage ab ${formatDateDe(row.validFrom)}`,
                            history: true,
                            remove: () =>
                              deleteResponsibilityRate(level.id, row.id),
                          }),
                      }))}
                    />
                  ) : (
                    <Typography variant="body2" color="text.secondary">
                      Noch keine Zulage hinterlegt
                    </Typography>
                  )}
                </Box>
              ))}
            </Stack>
          </Box>
          <FairnessTable employees={employees} levels={settings.levels} />
        </Stack>
      )}
      {editor && (
        <WageSettingsDialog
          editor={editor}
          onClose={() => setEditor(undefined)}
          onDone={(result) => {
            setEditor(undefined)
            setWarnings(result)
            void load()
            onChange()
          }}
        />
      )}
    </PageSection>
  )
}

function RateHistory({
  label,
  rows,
}: {
  label: string
  rows: {
    id: number
    date: string
    amount: string
    check?: MinimumWageCheck
    edit: () => void
    remove: () => void
  }[]
}) {
  return (
    <TableContainer>
      <Table size="small" aria-label={label}>
        <TableHead>
          <TableRow>
            <TableCell>Gültig ab</TableCell>
            <TableCell>Betrag</TableCell>
            <TableCell>Aktionen</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {[...rows]
            .reverse()
            .map(({ id, date, amount, check, edit, remove }) => (
              <TableRow key={id}>
                <TableCell component="th" scope="row">
                  {formatDateDe(date)}
                </TableCell>
                <TableCell>
                  {amount}
                  <MinimumWageNote check={check} />
                </TableCell>
                <TableCell>
                  <Button
                    size="small"
                    sx={touch}
                    onClick={edit}
                    aria-label={`Eintrag ab ${formatDateDe(date)} bearbeiten`}
                  >
                    Bearbeiten
                  </Button>
                  <Button
                    size="small"
                    sx={touch}
                    color="error"
                    onClick={remove}
                    aria-label={`Eintrag ab ${formatDateDe(date)} löschen`}
                  >
                    Löschen
                  </Button>
                </TableCell>
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </TableContainer>
  )
}

function FairnessTable({
  employees,
  levels,
}: {
  employees: Employee[]
  levels: ResponsibilityLevel[]
}) {
  return (
    <Box>
      <Typography component="h3" variant="subtitle1">
        Fairness-Liste <InfoButton info="fairness" />
      </Typography>
      {employees.length === 0 ? (
        <Typography color="text.secondary">
          Keine Mitarbeiter in dieser Auswahl.
        </Typography>
      ) : (
        <TableContainer>
          <Table size="small" aria-label="Fairness-Liste">
            <TableHead>
              <TableRow>
                <TableCell>Mitarbeiter</TableCell>
                <TableCell>Stundensatz heute</TableCell>
                <TableCell>Abstand zum Grundlohn</TableCell>
                <TableCell>Stufe</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {employees.map((employee) => {
                const wage = employee.wageComparison
                const difference = wage?.differenceCents
                const label =
                  difference == null
                    ? 'offen'
                    : `${difference > 0 ? '+' : ''}${formatWage(difference)}`
                const individual = wage?.wageMode === 'individuell'
                const levelName = levels.find(
                  (level) => level.id === wage?.responsibilityLevelId
                )?.name
                return (
                  <TableRow key={employee.id}>
                    <TableCell component="th" scope="row">
                      {employee.displayName}
                    </TableCell>
                    <TableCell>
                      {wage?.hourlyRateCents == null
                        ? 'offen'
                        : formatWage(wage.hourlyRateCents)}
                      <MinimumWageNote check={wage?.minimumWage} />
                    </TableCell>
                    <TableCell>
                      {individual && difference
                        ? `weicht vom Grundlohn ab: ${label}`
                        : label}
                      {individual && (
                        <Typography
                          variant="caption"
                          display="block"
                          color="text.secondary"
                        >
                          Eigener Lohn
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell>{levelName ?? 'Keine Stufe'}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Box>
  )
}

function WageSettingsDialog({
  editor,
  onClose,
  onDone,
}: {
  editor: Editor
  onClose: () => void
  onDone: (warnings: DienstplanWarning[]) => void
}) {
  const datedRow =
    editor.kind === 'wage' || editor.kind === 'allowance'
      ? editor.row
      : undefined
  const [date, setDate] = React.useState(datedRow?.validFrom ?? '')
  const [name, setName] = React.useState(
    editor.kind === 'level' ? editor.row?.name ?? '' : ''
  )
  const [unit, setUnit] = React.useState(
    editor.kind === 'allowance' && editor.row?.centsPerMonth != null
      ? 'month'
      : 'hour'
  )
  const [amount, setAmount] = React.useState(
    wageToInput(
      editor.kind === 'wage'
        ? editor.row?.hourlyCents
        : editor.kind === 'allowance'
        ? editor.row?.centsPerHour ?? editor.row?.centsPerMonth
        : null
    )
  )
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string>()
  const fullScreen = useFullScreenDialog()
  const titleId = React.useId()
  const cents = parseWageInput(amount, unit === 'month' ? 9999999 : undefined)
  const hasAmount = cents !== null && !Number.isNaN(cents)
  const needsDate = editor.kind === 'wage' || editor.kind === 'allowance'
  const invalid =
    (needsDate && (!isIsoDate(date) || !hasAmount)) ||
    (editor.kind === 'level' && !name.trim())
  const subject =
    editor.kind === 'wage'
      ? 'Grundlohn'
      : editor.kind === 'allowance'
      ? 'Zulage'
      : 'Stufe'
  const title =
    editor.kind === 'delete'
      ? `${editor.label} löschen?`
      : `${subject} ${editor.row ? 'bearbeiten' : 'anlegen'}`

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy || invalid) return
    setBusy(true)
    setError(undefined)
    try {
      let warnings: DienstplanWarning[] = []
      switch (editor.kind) {
        case 'delete':
          await editor.remove()
          break
        case 'level':
          await saveResponsibilityLevel(name, editor.row?.id)
          break
        case 'wage':
          if (cents === null) return
          warnings = (
            await saveWageRate(
              { validFrom: date, hourlyCents: cents },
              editor.row?.id
            )
          ).warnings
          break
        case 'allowance':
          await saveResponsibilityRate(
            editor.level.id,
            {
              validFrom: date,
              centsPerHour: unit === 'hour' ? cents : null,
              centsPerMonth: unit === 'month' ? cents : null,
            },
            editor.row?.id
          )
          break
      }
      onDone(warnings)
    } catch (err) {
      setError(messageOf(err, 'Die Änderung konnte nicht gespeichert werden.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      fullWidth
      fullScreen={fullScreen}
      maxWidth="xs"
      aria-labelledby={titleId}
      onClose={busy ? undefined : onClose}
    >
      <Box component="form" onSubmit={(event) => void submit(event)} noValidate>
        <DialogTitle id={titleId}>{title}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {editor.kind === 'level' && (
              <TextField
                label="Name der Stufe"
                value={name}
                onChange={(event) => setName(event.target.value)}
                disabled={busy}
                inputProps={{ maxLength: 80 }}
              />
            )}
            {needsDate && (
              <>
                <TextField
                  label="Gültig ab"
                  type="date"
                  InputLabelProps={{ shrink: true }}
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                  disabled={busy}
                />
                {editor.kind === 'allowance' && (
                  <TextField
                    select
                    label="Zulage"
                    value={unit}
                    onChange={(event) => setUnit(event.target.value)}
                    disabled={busy}
                  >
                    <MenuItem value="hour">Je Stunde</MenuItem>
                    <MenuItem value="month">Je Monat</MenuItem>
                  </TextField>
                )}
                <TextField
                  label={
                    unit === 'month'
                      ? 'Betrag je Monat (€)'
                      : 'Betrag je Stunde (€)'
                  }
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  disabled={busy}
                  inputProps={{ inputMode: 'decimal' }}
                  error={amount !== '' && !hasAmount}
                  helperText={
                    amount !== '' && !hasAmount
                      ? 'Bitte gib einen positiven Euro-Betrag mit höchstens zwei Nachkommastellen ein.'
                      : undefined
                  }
                />
                {datedRow && (
                  <Typography variant="body2" color="text.secondary">
                    Eine Korrektur kann die Lohnkosten vergangener Monate
                    ändern. Leg für einen neuen Satz eine Zeile mit neuem Datum
                    an.
                  </Typography>
                )}
              </>
            )}
            {editor.kind === 'delete' && (
              <Typography variant="body2">
                {editor.history
                  ? 'Das Löschen kann die Lohnkosten ab dem Gültigkeitsdatum ändern.'
                  : 'Dabei wird auch der Zulagenverlauf dieser Stufe gelöscht.'}
              </Typography>
            )}
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button sx={touch} disabled={busy} onClick={onClose}>
            Abbrechen
          </Button>
          <Button
            sx={touch}
            type="submit"
            variant="contained"
            color={editor.kind === 'delete' ? 'error' : 'primary'}
            disabled={busy || invalid}
          >
            {editor.kind === 'delete' ? 'Löschen' : 'Speichern'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  )
}
