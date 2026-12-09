import React from 'react'
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import WarningAmberIcon from '@mui/icons-material/WarningAmber'
import { AbrechnungForm, type Draft } from './AbrechnungForm'
import {
  monthLabel,
  type DeletedStatement,
  type PayrollEmployee,
  type PayrollMonth,
  type SavedStatement,
} from './lohnAbrechnungApi'

function EmployeeList({
  employees,
  selectedId,
  onSelect,
  disabled,
}: {
  employees: PayrollEmployee[]
  selectedId?: number
  onSelect: (id: number) => void
  disabled: boolean
}) {
  return (
    <List component="nav" aria-label="Personen des Monats" disablePadding>
      {employees.map((employee) => (
        <ListItemButton
          key={employee.id}
          aria-current={selectedId === employee.id ? 'step' : undefined}
          selected={selectedId === employee.id}
          onClick={() => onSelect(employee.id)}
          disabled={disabled}
          sx={{ minHeight: 44 }}
        >
          <ListItemText
            primary={employee.displayName}
            secondary={
              <>
                {employee.statement ? '✓ Erfasst' : 'Fehlt'}
                {employee.checks.length > 0 && (
                  <Box
                    component="span"
                    sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}
                  >
                    <WarningAmberIcon fontSize="small" color="warning" />
                    Prüfhinweise
                  </Box>
                )}
              </>
            }
          />
        </ListItemButton>
      ))}
    </List>
  )
}

const auditTime = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin',
  dateStyle: 'short',
  timeStyle: 'short',
})

function AbrechnungAudit({ entries }: { entries: PayrollMonth['audit'] }) {
  return (
    <Box component="details">
      <Typography
        component="summary"
        variant="subtitle2"
        sx={{ cursor: 'pointer', lineHeight: '44px' }}
      >
        Audit-Protokoll
      </Typography>
      {entries.length === 0 ? (
        <Typography variant="body2">
          Noch keine Änderungen protokolliert.
        </Typography>
      ) : (
        <Stack component="ul" spacing={1} sx={{ m: 0, pl: 3 }}>
          {entries.map((event) => (
            <Box component="li" key={event.id}>
              <Typography variant="body2">{event.message}</Typography>
              <Typography variant="body2" color="text.secondary">
                {event.employeeName ?? `Person ${event.employeeId}`} ·{' '}
                {auditTime.format(new Date(event.createdAt))}
                {event.actorName ? ` · ${event.actorName}` : ''}
              </Typography>
            </Box>
          ))}
        </Stack>
      )}
    </Box>
  )
}

export function AbrechnungDialog({
  data,
  onClose,
  onSaved,
  onDeleted,
}: {
  data: PayrollMonth
  onClose: () => void
  onSaved: (employeeId: number, result: SavedStatement) => void
  onDeleted: (employeeId: number, result: DeletedStatement) => void
}) {
  const fullScreen = useMediaQuery(useTheme().breakpoints.down('sm'))
  const { month, employees, audit } = data
  const [selectedId, setSelectedId] = React.useState(employees[0]?.id)
  const [busy, setBusy] = React.useState(false)
  const [listOpen, setListOpen] = React.useState(false)
  const [drafts, setDrafts] = React.useState<Record<number, Draft>>({})
  const content = React.useRef<HTMLDivElement>(null)
  const titleId = React.useId()
  const index = Math.max(
    0,
    employees.findIndex(({ id }) => id === selectedId)
  )
  const employee = employees[index]

  function select(id: number) {
    setSelectedId(id)
    setListOpen(false)
    if (content.current) content.current.scrollTop = 0
  }

  return (
    <Dialog
      open
      fullWidth
      maxWidth="md"
      fullScreen={fullScreen}
      onClose={() => {
        if (!busy) onClose()
      }}
      aria-labelledby={titleId}
    >
      <DialogTitle id={titleId}>Abrechnung {monthLabel(month)}</DialogTitle>
      <DialogContent ref={content} dividers>
        <Stack spacing={2}>
          <Typography variant="body2">
            Zahlen vom Gehaltszettel des Steuerberaters. Leere Felder = nicht
            ausgewiesen.
          </Typography>
          {employee ? (
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: fullScreen
                  ? 'minmax(0, 1fr)'
                  : 'minmax(150px, 1fr) minmax(0, 3fr)',
                gap: 2,
              }}
            >
              <Box>
                {fullScreen && (
                  <Stack
                    direction="row"
                    gap={1}
                    alignItems="center"
                    flexWrap="wrap"
                  >
                    <Typography variant="subtitle2" role="status">
                      Person {index + 1} von {employees.length}
                    </Typography>
                    <Button
                      disabled={busy}
                      aria-expanded={listOpen}
                      onClick={() => setListOpen(!listOpen)}
                      sx={{ minHeight: 44 }}
                    >
                      Personenliste
                    </Button>
                  </Stack>
                )}
                {(!fullScreen || listOpen) && (
                  <EmployeeList
                    employees={employees}
                    selectedId={employee.id}
                    disabled={busy}
                    onSelect={select}
                  />
                )}
              </Box>
              <AbrechnungForm
                key={employee.id}
                employee={employee}
                month={month}
                draft={drafts[employee.id] ?? {}}
                onDraft={(draft) =>
                  setDrafts((previous) => ({
                    ...previous,
                    [employee.id]: draft,
                  }))
                }
                busy={busy}
                onBusy={setBusy}
                onSaved={(result) => {
                  setDrafts((previous) => ({ ...previous, [employee.id]: {} }))
                  onSaved(employee.id, result)
                }}
                onDeleted={(result) => {
                  if (!result.stillEmployedInMonth) {
                    setSelectedId(
                      (employees[index + 1] ?? employees[index - 1])?.id
                    )
                  }
                  setDrafts((previous) => ({ ...previous, [employee.id]: {} }))
                  onDeleted(employee.id, result)
                }}
              />
            </Box>
          ) : (
            <Typography>
              Für diesen Monat gibt es keine Personen zur Erfassung.
            </Typography>
          )}
          <AbrechnungAudit entries={audit} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap' }}>
        {fullScreen && employee && (
          <>
            <Button
              sx={{ minHeight: 44 }}
              disabled={busy || index === 0}
              onClick={() => select(employees[index - 1].id)}
            >
              Zurück
            </Button>
            <Button
              sx={{ minHeight: 44 }}
              disabled={busy || index + 1 === employees.length}
              onClick={() => select(employees[index + 1].id)}
            >
              Weiter
            </Button>
          </>
        )}
        <Button sx={{ minHeight: 44 }} disabled={busy} onClick={onClose}>
          Schließen
        </Button>
      </DialogActions>
    </Dialog>
  )
}
