'use client'
import React from 'react'
import Link from 'next/link'
import {
  Alert,
  Box,
  Button,
  Chip,
  List,
  ListItemButton,
  ListItemText,
  ToggleButton,
  ToggleButtonGroup,
} from '@mui/material'
import {
  Add as AddIcon,
  ChevronRight as ChevronRightIcon,
} from '@mui/icons-material'
import {
  EMPLOYMENT_TYPE_LABELS,
  isUnpaidEmploymentType,
  fetchEmployees,
  filterEmployees,
  formatDateDe,
  formatDays,
  groupByArea,
  type Employee,
  type WithWarnings,
  type EmployeeFilter,
} from '../../../../lib/dienstplanApi'
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageSection,
} from '../../../../components/layout'
import useLatestRequest from '../../../../components/analytics/useLatestRequest'
import { fetchTrainingOverview } from '../../../../lib/trainingsApi'
import { DienstplanPageLayout } from '../DienstplanPageLayout'
import WageSettingsPanel from './WageSettingsPanel'
import SurchargeProfilesPanel from './SurchargeProfilesPanel'
import EmployeeDialog, { ColorDot, messageOf } from './EmployeeDialog'
import TrainingStatusChip from './TrainingStatusChip'

const FILTER_LABELS: Record<EmployeeFilter, string> = {
  aktiv: 'Aktiv',
  ausgeschieden: 'Ausgeschieden',
  alle: 'Alle',
}

export function profileHref(id: number): string {
  return `/admin/dienstplan/mitarbeiter/${id}`
}

/** Inhaber (unbezahlt) brauchen kein Eintrittsdatum (TASK-091). */
function missingEntry(employee: Employee): boolean {
  return !employee.entryDate && !isUnpaidEmploymentType(employee.employmentType)
}

/** Zweite Zeile eines Eintrags: Beschäftigung, Stunden, Ein-/Austritt. */
function details(employee: Employee): string {
  const parts: string[] = []
  if (employee.employmentType) {
    parts.push(EMPLOYMENT_TYPE_LABELS[employee.employmentType])
  }
  if (employee.weeklyHours !== null) {
    parts.push(`${formatDays(employee.weeklyHours)} Std./Woche`)
  }
  if (employee.entryDate) parts.push(`seit ${formatDateDe(employee.entryDate)}`)
  if (employee.exitDate) parts.push(`bis ${formatDateDe(employee.exitDate)}`)
  return parts.join(' · ')
}

/**
 * Mitarbeiterliste des Dienstplans (TASK-042, nur Inhaber mit persönlicher
 * Sitzung): nach Bereich gruppiert (Verkauf zuerst, je Bereich ein
 * Abschnitt), Filter aktiv / ausgeschieden / alle, „Neuer Mitarbeiter“ als
 * Hauptaktion. Ein Tipp auf eine Zeile öffnet das Profil mit Urlaubskonto.
 * Mitarbeiter werden nie gelöscht, nur ausgeschieden.
 */
export default function MitarbeiterClient() {
  const [employees, setEmployees] = React.useState<Employee[] | null>(null)
  const [filter, setFilter] = React.useState<EmployeeFilter>('aktiv')
  // Ohne geladene Liste steht nur der Fehler da - nie „Noch keine
  // Mitarbeiter“, als gäbe es keine (Muster wie Benutzer).
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [created, setCreated] = React.useState<WithWarnings<Employee> | null>(
    null
  )
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const {
    data: trainingOverview,
    error: trainingError,
    reload: reloadTrainings,
  } = useLatestRequest(fetchTrainingOverview, [])

  const reload = React.useCallback(async () => {
    setLoadError(null)
    try {
      setEmployees(await fetchEmployees())
    } catch (err) {
      setLoadError(
        messageOf(err, 'Die Mitarbeiter konnten nicht geladen werden.')
      )
    }
  }, [])

  React.useEffect(() => {
    void reload()
  }, [reload])

  const shown = employees ? filterEmployees(employees, filter) : []
  const groups = groupByArea(shown)
  const trainingAlerts = new Map(
    trainingError
      ? []
      : trainingOverview?.employees.map(({ id, alert }) => [id, alert])
  )

  return (
    <DienstplanPageLayout
      title="Mitarbeiter"
      subtitle="Profile, Urlaubsanspruch und Abwesenheiten"
      actions={
        <>
          <Button
            component={Link}
            href="/admin/dienstplan/mitarbeiter/schulungen/druck"
          >
            Schulungsnachweis
          </Button>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => setDialogOpen(true)}
          >
            Neuer Mitarbeiter
          </Button>
        </>
      }
    >
      {loadError && (
        <ErrorState
          data-testid="employees-load-error"
          message={loadError}
          onRetry={() => void reload()}
        />
      )}
      {!!trainingError && (
        <ErrorState
          message={messageOf(
            trainingError,
            'Die Schulungsübersicht konnte nicht geladen werden.'
          )}
          onRetry={reloadTrainings}
        />
      )}
      {created && (
        <Alert
          severity={created.warnings.length > 0 ? 'warning' : 'success'}
          onClose={() => setCreated(null)}
          action={
            <Button
              component={Link}
              href={profileHref(created.data.id)}
              color="inherit"
              size="small"
            >
              Profil öffnen
            </Button>
          }
        >
          {created.data.displayName} angelegt.
          {/* Inhaber (unbezahlt) haben keinen Urlaubsanspruch (TASK-091). */}
          {created.data.employmentType !== 'mitinhaber' &&
            ' Im Profil den Urlaubsanspruch eintragen.'}
          {created.warnings.map((warning) => (
            <Box key={warning.code}>Hinweis: {warning.message}</Box>
          ))}
        </Alert>
      )}

      {employees === null ? (
        loadError ? null : (
          <LoadingState label="Mitarbeiter werden geladen …" />
        )
      ) : (
        <>
          <PageSection variant="plain" printHidden>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={filter}
              onChange={(_, value: EmployeeFilter | null) =>
                value && setFilter(value)
              }
              aria-label="Filter"
            >
              {(Object.keys(FILTER_LABELS) as EmployeeFilter[]).map((key) => (
                <ToggleButton key={key} value={key}>
                  {FILTER_LABELS[key]}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </PageSection>

          {groups.length === 0 ? (
            <EmptyState
              title={
                employees.length === 0
                  ? 'Noch keine Mitarbeiter.'
                  : filter === 'ausgeschieden'
                  ? 'Niemand ist ausgeschieden.'
                  : 'Keine Mitarbeiter in dieser Auswahl.'
              }
              description={
                employees.length === 0
                  ? 'Mit „Neuer Mitarbeiter“ anlegen.'
                  : undefined
              }
            />
          ) : (
            groups.map((group) => (
              <PageSection
                key={group.area}
                id={`area-${group.area}`}
                title={`${group.label} (${group.employees.length})`}
                disablePadding
              >
                <List disablePadding aria-label={group.label}>
                  {group.employees.map((employee, index) => (
                    <ListItemButton
                      key={employee.id}
                      component={Link}
                      href={profileHref(employee.id)}
                      divider={index < group.employees.length - 1}
                      data-testid={`employee-${employee.id}`}
                      sx={{ gap: 1.5, minHeight: 56, px: { xs: 2, md: 3 } }}
                    >
                      <ColorDot color={employee.color} size={14} />
                      <ListItemText
                        primary={employee.displayName}
                        secondary={
                          <>
                            {details(employee)}
                            {(missingEntry(employee) ||
                              (employee.active &&
                                trainingAlerts.get(employee.id))) && (
                              <Box
                                component="span"
                                sx={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  gap: 0.5,
                                  mt: 0.5,
                                }}
                              >
                                {missingEntry(employee) && (
                                  <Chip
                                    component="span"
                                    size="small"
                                    variant="outlined"
                                    label="Eintritt fehlt"
                                  />
                                )}
                                {employee.active && (
                                  <TrainingStatusChip
                                    state={trainingAlerts.get(employee.id)}
                                    summary
                                  />
                                )}
                              </Box>
                            )}
                          </>
                        }
                        secondaryTypographyProps={{
                          component: 'span',
                          sx: { display: 'block' },
                        }}
                        primaryTypographyProps={{ fontWeight: 600 }}
                      />
                      {!employee.active && (
                        <Chip
                          size="small"
                          variant="outlined"
                          label="ausgeschieden"
                        />
                      )}
                      <ChevronRightIcon color="action" />
                    </ListItemButton>
                  ))}
                </List>
              </PageSection>
            ))
          )}
          <WageSettingsPanel
            // Inhaber (unbezahlt) haben keinen Lohn - nicht in der Fairness-Liste.
            employees={shown.filter(
              (employee) => !isUnpaidEmploymentType(employee.employmentType)
            )}
            onChange={() => void reload()}
          />
          <SurchargeProfilesPanel />
        </>
      )}

      {dialogOpen && (
        <EmployeeDialog
          onClose={() => setDialogOpen(false)}
          onDone={(employee, warnings) => {
            setDialogOpen(false)
            setCreated({ data: employee, warnings })
            void reload()
            reloadTrainings()
          }}
        />
      )}
    </DienstplanPageLayout>
  )
}
