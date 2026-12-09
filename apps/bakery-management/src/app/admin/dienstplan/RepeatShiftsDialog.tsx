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
  MenuItem,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import {
  AREAS,
  AREA_LABELS,
  fetchEmployees,
  formatDateWithWeekday,
  formatShiftTimes,
  repeatShifts,
  type Area,
  type Employee,
  type RepeatShiftInput,
  type RepeatShiftResult,
  type ShiftTemplate,
} from '../../../lib/dienstplanApi'
import { addDays, isIsoDate } from '../../../lib/backzettelFormat'
import { formatWeekTitle, mondayOf } from '../../../lib/dienstplanCalendar'
import { ErrorState, LoadingState } from '../../../components/layout'
import { TOUCH_MEDIA } from '../../../lib/muiTheme'
import { useFullScreenDialog, useSubmit } from './AbsenceDialog'
import { endTimeHint, TIME } from './ShiftDialog'

const WEEKDAYS = [
  'Montag',
  'Dienstag',
  'Mittwoch',
  'Donnerstag',
  'Freitag',
  'Samstag',
  'Sonntag',
]

type DraftRow = {
  key: number
  employeeId: number | ''
  weekdays: number[]
  startTime: string
  endTime: string
  breakText: string
}

function blankRow(key: number): DraftRow {
  return {
    key,
    employeeId: '',
    weekdays: [],
    startTime: '',
    endTime: '',
    breakText: '',
  }
}

export function shiftCountText(count: number): string {
  return count === 1 ? '1 Schicht' : `${count} Schichten`
}

function PatternRow({
  row,
  number,
  employees,
  templates,
  disabled,
  onChange,
  onRemove,
}: {
  row: DraftRow
  number: number
  employees: readonly Employee[]
  templates: readonly ShiftTemplate[]
  disabled: boolean
  onChange: (row: DraftRow) => void
  onRemove: () => void
}) {
  const hint = endTimeHint(
    TIME.test(row.startTime) && TIME.test(row.endTime),
    row.startTime,
    row.endTime
  )
  return (
    <Stack
      component="fieldset"
      spacing={1.5}
      sx={{
        minWidth: 0,
        m: 0,
        p: 2,
        border: 1,
        borderColor: 'divider',
        borderRadius: 1,
      }}
    >
      <Typography component="legend" variant="subtitle2">
        Musterzeile {number}
      </Typography>
      <TextField
        select
        label="Person"
        disabled={disabled}
        value={row.employeeId}
        onChange={(e) =>
          onChange({ ...row, employeeId: Number(e.target.value) })
        }
        fullWidth
      >
        {employees.map((employee) => (
          <MenuItem key={employee.id} value={employee.id}>
            {employee.displayName} · {AREA_LABELS[employee.area]}
          </MenuItem>
        ))}
      </TextField>
      <Box
        role="group"
        aria-label="Wochentage des Beginns"
        sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}
      >
        {WEEKDAYS.map((day, index) => {
          const weekday = index + 1
          const selected = row.weekdays.includes(weekday)
          return (
            <Chip
              key={day}
              label={day.slice(0, 2)}
              aria-label={day}
              aria-pressed={selected}
              disabled={disabled}
              color={selected ? 'primary' : 'default'}
              variant={selected ? 'filled' : 'outlined'}
              onClick={() =>
                onChange({
                  ...row,
                  weekdays: selected
                    ? row.weekdays.filter((d) => d !== weekday)
                    : [...row.weekdays, weekday],
                })
              }
              sx={{ [TOUCH_MEDIA]: { minHeight: 44 } }}
            />
          )
        })}
      </Box>
      {templates.length > 0 && (
        <TextField
          select
          label="Zeiten aus Schichtvorlage"
          disabled={disabled}
          value=""
          onChange={(e) => {
            const template = templates.find(
              (t) => t.id === Number(e.target.value)
            )
            if (template) {
              onChange({
                ...row,
                startTime: template.startTime,
                endTime: template.endTime,
                breakText: String(template.breakMinutes),
              })
            }
          }}
        >
          {templates.map((template) => (
            <MenuItem key={template.id} value={template.id}>
              {template.name} · {formatShiftTimes(template)}
            </MenuItem>
          ))}
        </TextField>
      )}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <TextField
          label="Beginn"
          disabled={disabled}
          type="time"
          InputLabelProps={{ shrink: true }}
          value={row.startTime}
          onChange={(e) => onChange({ ...row, startTime: e.target.value })}
          fullWidth
        />
        <TextField
          label="Ende"
          disabled={disabled}
          type="time"
          InputLabelProps={{ shrink: true }}
          value={row.endTime}
          onChange={(e) => onChange({ ...row, endTime: e.target.value })}
          helperText={hint.text}
          error={hint.error}
          fullWidth
        />
        <TextField
          label="Pause (min)"
          disabled={disabled}
          type="number"
          inputProps={{ min: 0, step: 1 }}
          value={row.breakText}
          onChange={(e) => onChange({ ...row, breakText: e.target.value })}
          helperText="leer = 0"
          fullWidth
        />
      </Stack>
      <Button
        disabled={disabled}
        onClick={onRemove}
        aria-label={`Musterzeile ${number} entfernen`}
        sx={{ alignSelf: 'flex-start' }}
      >
        Zeile entfernen
      </Button>
    </Stack>
  )
}

function skippedReason(entry: RepeatShiftResult['skipped'][number]): string {
  switch (entry.reason) {
    case 'geschlossen':
      return entry.detail
    case 'sondertag':
      return `${entry.detail} (bitte von Hand einplanen)`
    case 'abwesend':
      return entry.halfDay ? 'Abwesend (halber Tag)' : 'Abwesend'
    case 'nicht_beschaeftigt':
      return 'Nicht beschäftigt oder inaktiv'
  }
}

function ResultList({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <Box component="details">
      <Box component="summary" sx={{ cursor: 'pointer', py: 0.5 }}>
        {title}
      </Box>
      <Box component="ul" sx={{ my: 0.5, pl: 3 }}>
        {children}
      </Box>
    </Box>
  )
}

export function RepeatResults({
  result,
  employees,
  saved = false,
}: {
  result: RepeatShiftResult
  employees: readonly Employee[]
  saved?: boolean
}) {
  const { create, skipped, conflicts } = result
  const pauseWarnings = create.filter((shift) => shift.breakWarning).length
  const names = new Map(
    employees.map((employee) => [employee.id, employee.displayName])
  )
  const label = (entry: { date: string; employeeId: number }) =>
    `${formatDateWithWeekday(entry.date)} · ${
      names.get(entry.employeeId) ?? `Person ${entry.employeeId}`
    }`
  const conflictCount =
    conflicts.length === 1 ? '1 Konflikt' : `${conflicts.length} Konflikte`
  return (
    <Stack spacing={0.75}>
      <Typography>
        {saved ? '' : `${shiftCountText(create.length)} anlegen, `}
        {`${skipped.length} übersprungen, ${conflictCount}`}
      </Typography>
      {pauseWarnings > 0 && (
        <Alert severity="warning">
          {pauseWarnings} davon mit zu kurzer Pause
        </Alert>
      )}
      {create.length > 0 && (
        <ResultList
          title={saved ? 'Angelegte Schichten' : 'Schichten zum Anlegen'}
        >
          {create.map((shift) => (
            <li key={`${shift.date}/${shift.employeeId}/${shift.startTime}`}>
              {label(shift)} · {formatShiftTimes(shift)}
              {shift.breakWarning && (
                <Box component="div">⚠ {shift.breakWarning.message}</Box>
              )}
            </li>
          ))}
        </ResultList>
      )}
      {skipped.length > 0 && (
        <ResultList title="Übersprungene Schichten">
          {skipped.map((entry, index) => (
            <li key={index}>
              {label(entry)} · {formatShiftTimes(entry)} ·{' '}
              {skippedReason(entry)}
              {entry.reasonDate !== entry.date &&
                ` am ${formatDateWithWeekday(entry.reasonDate)}`}
            </li>
          ))}
        </ResultList>
      )}
      {conflicts.length > 0 && (
        <ResultList title="Konflikte">
          {conflicts.map((entry, index) => (
            <li key={index}>
              {label(entry)} · {formatShiftTimes(entry)} · Überschneidung mit{' '}
              {entry.existingShiftTimes}
              {entry.existingShiftDate !== entry.date &&
                ` am ${formatDateWithWeekday(entry.existingShiftDate)}`}
            </li>
          ))}
        </ResultList>
      )}
    </Stack>
  )
}

export default function RepeatShiftsDialog({
  sourceWeek,
  chooseSourceWeek,
  area,
  today,
  templates,
  templatesError,
  onClose,
  onDone,
}: {
  sourceWeek: string
  chooseSourceWeek: boolean
  area: Area | 'alle'
  today: string
  templates: readonly ShiftTemplate[]
  templatesError: string | null
  onClose: () => void
  onDone: (result: RepeatShiftResult, employees: Employee[]) => void
}) {
  const fullScreen = useFullScreenDialog()
  const [mode, setMode] = React.useState<'woche' | 'muster'>('woche')
  const [sourceDate, setSourceDate] = React.useState(sourceWeek)
  const [sourceArea, setSourceArea] = React.useState(area)
  const [employeeIds, setEmployeeIds] = React.useState<number[]>([])
  const [copyFrom, setCopyFrom] = React.useState(addDays(sourceWeek, 7))
  const [manualFrom, setManualFrom] = React.useState<string | null>(null)
  const [to, setTo] = React.useState('')
  const [rows, setRows] = React.useState([blankRow(1)])
  const nextRow = React.useRef(2)
  const [employees, setEmployees] = React.useState<Employee[] | null>(null)
  const [loadError, setLoadError] = React.useState(false)
  const [loadAttempt, setLoadAttempt] = React.useState(0)
  const [previewResponse, setPreviewResponse] = React.useState<{
    inputKey: string
    result: RepeatShiftResult
  } | null>(null)
  React.useEffect(() => {
    let cancelled = false
    fetchEmployees().then(
      (list) => {
        if (!cancelled) setEmployees(list)
      },
      () => {
        if (!cancelled) setLoadError(true)
      }
    )
    return () => {
      cancelled = true
    }
  }, [loadAttempt])

  const copy = mode === 'woche'
  const from = copy ? copyFrom : manualFrom ?? today
  const sourceMonday = isIsoDate(sourceDate) ? mondayOf(sourceDate) : null
  const people = employees ?? []
  const active = people.filter((employee) => employee.active)
  const invalid =
    !employees ||
    !isIsoDate(from) ||
    !isIsoDate(to) ||
    to < from ||
    (copy
      ? !sourceMonday
      : rows.length === 0 ||
        rows.some(
          (row) =>
            row.employeeId === '' ||
            !row.weekdays.length ||
            !TIME.test(row.startTime) ||
            !TIME.test(row.endTime) ||
            row.startTime === row.endTime
        ))

  const input: RepeatShiftInput = copy
    ? {
        from,
        to,
        sourceWeek: sourceMonday ?? sourceDate,
        ...(sourceArea === 'alle' ? {} : { area: sourceArea }),
        ...(employeeIds.length ? { employeeIds } : {}),
      }
    : {
        from,
        to,
        pattern: rows.map((row) => ({
          employeeId: Number(row.employeeId),
          weekdays: row.weekdays,
          startTime: row.startTime,
          endTime: row.endTime,
          breakMinutes: Number(row.breakText),
        })),
      }
  const inputKey = JSON.stringify(input)
  const preview =
    previewResponse?.inputKey === inputKey ? previewResponse.result : null
  if (previewResponse && !preview) {
    // Auch Vorgaben aus dem Kalender (z. B. das geladene Box-Datum) können
    // sich ändern, während die Vorschau geladen oder angezeigt wird.
    setPreviewResponse(null)
  }
  const { busy, error, submit } = useSubmit(
    () => repeatShifts(input, !preview),
    (result) =>
      preview
        ? onDone(result, people)
        : setPreviewResponse({ inputKey, result })
  )
  const submitDisabled = busy || invalid || preview?.create.length === 0

  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      fullWidth
      maxWidth="md"
      fullScreen={fullScreen}
    >
      <Box
        component="form"
        sx={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          if (!submitDisabled) void submit()
        }}
      >
        <DialogTitle>Schichten wiederholen</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            {preview ? (
              <RepeatResults result={preview} employees={people} />
            ) : (
              <>
                <ToggleButtonGroup
                  exclusive
                  value={mode}
                  disabled={busy}
                  aria-label="Quelle der Wiederholung"
                  onChange={(_, value) => {
                    if (value) setMode(value)
                  }}
                >
                  <ToggleButton value="woche">
                    {copy && <CheckIcon fontSize="small" sx={{ mr: 1 }} />}
                    Woche übernehmen
                  </ToggleButton>
                  <ToggleButton value="muster">
                    {!copy && <CheckIcon fontSize="small" sx={{ mr: 1 }} />}
                    Wochenmuster je Person
                  </ToggleButton>
                </ToggleButtonGroup>
                {loadError ? (
                  <ErrorState
                    message="Die Mitarbeiter konnten nicht geladen werden."
                    onRetry={() => {
                      setLoadError(false)
                      setLoadAttempt((attempt) => attempt + 1)
                    }}
                  />
                ) : !employees ? (
                  <LoadingState label="Mitarbeiter werden geladen …" />
                ) : copy ? (
                  <>
                    {chooseSourceWeek && (
                      <TextField
                        label="Datum in der Quellwoche"
                        disabled={busy}
                        type="date"
                        value={sourceDate}
                        InputLabelProps={{ shrink: true }}
                        onChange={(e) => {
                          const date = e.target.value
                          setSourceDate(date)
                          if (isIsoDate(date))
                            setCopyFrom(addDays(mondayOf(date), 7))
                        }}
                      />
                    )}
                    {sourceMonday && (
                      <Typography>
                        Quellwoche {formatWeekTitle(sourceMonday)} (Mo–So)
                      </Typography>
                    )}
                    <TextField
                      label="Bereich"
                      disabled={busy}
                      select
                      value={sourceArea}
                      onChange={(e) =>
                        setSourceArea(e.target.value as Area | 'alle')
                      }
                    >
                      <MenuItem value="alle">Alle Bereiche</MenuItem>
                      {AREAS.map((value) => (
                        <MenuItem key={value} value={value}>
                          {AREA_LABELS[value]}
                        </MenuItem>
                      ))}
                    </TextField>
                    <TextField
                      label="Personen (optional)"
                      disabled={busy}
                      select
                      value={employeeIds}
                      helperText="Ohne Auswahl werden alle Personen im gewählten Bereich berücksichtigt."
                      SelectProps={{
                        multiple: true,
                        renderValue: () =>
                          people
                            .filter((e) => employeeIds.includes(e.id))
                            .map((e) => e.displayName)
                            .join(', '),
                      }}
                      onChange={(e) => {
                        const value = e.target.value as string | number[]
                        setEmployeeIds(
                          typeof value === 'string'
                            ? value.split(',').map(Number)
                            : value
                        )
                      }}
                    >
                      {people.map((employee) => (
                        <MenuItem key={employee.id} value={employee.id}>
                          <Checkbox
                            checked={employeeIds.includes(employee.id)}
                          />
                          {employee.displayName} · {AREA_LABELS[employee.area]}
                        </MenuItem>
                      ))}
                    </TextField>
                  </>
                ) : (
                  <>
                    <Typography variant="body2">
                      Die Wochentage beziehen sich auf den Beginn. 00:00 ist der
                      Anfang des gewählten Tages.
                    </Typography>
                    {templatesError && (
                      <Alert severity="warning">{templatesError}</Alert>
                    )}
                    {active.length === 0 && (
                      <Alert severity="info">
                        Es gibt keine aktiven Mitarbeiter.
                      </Alert>
                    )}
                    {rows.map((row, index) => (
                      <PatternRow
                        key={row.key}
                        row={row}
                        number={index + 1}
                        employees={active}
                        templates={templates}
                        disabled={busy}
                        onChange={(changed) =>
                          setRows((current) =>
                            current.map((item) =>
                              item.key === row.key ? changed : item
                            )
                          )
                        }
                        onRemove={() =>
                          setRows((current) =>
                            current.filter((item) => item.key !== row.key)
                          )
                        }
                      />
                    ))}
                    <Button
                      disabled={busy}
                      onClick={() => {
                        const row = blankRow(nextRow.current++)
                        setRows((current) => [...current, row])
                      }}
                      sx={{ alignSelf: 'flex-start' }}
                    >
                      Musterzeile hinzufügen
                    </Button>
                  </>
                )}
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                  <TextField
                    label="Ab"
                    disabled={busy}
                    type="date"
                    value={from}
                    InputLabelProps={{ shrink: true }}
                    onChange={(e) =>
                      (copy ? setCopyFrom : setManualFrom)(e.target.value)
                    }
                    required
                    fullWidth
                  />
                  <TextField
                    label="Bis einschließlich"
                    disabled={busy}
                    type="date"
                    value={to}
                    InputLabelProps={{ shrink: true }}
                    inputProps={{ min: from }}
                    onChange={(e) => setTo(e.target.value)}
                    helperText="Höchstens 26 Wochen. Maßgeblich ist der Schichtbeginn."
                    required
                    fullWidth
                  />
                </Stack>
              </>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          {preview && (
            <Button disabled={busy} onClick={() => setPreviewResponse(null)}>
              Zurück zur Eingabe
            </Button>
          )}
          <Button disabled={busy} onClick={onClose}>
            Abbrechen
          </Button>
          <Button type="submit" variant="contained" disabled={submitDisabled}>
            {preview ? 'Anlegen' : 'Vorschau'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  )
}
