'use client'
import React from 'react'
import Link from 'next/link'
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import {
  Add as AddIcon,
  ChevronLeft as PrevIcon,
  ChevronRight as NextIcon,
  Delete as DeleteIcon,
  Edit as EditIcon,
  CalendarMonth as CalendarIcon,
} from '@mui/icons-material'
import {
  ABSENCE_STATUS_LABELS,
  ABSENCE_TYPE_LABELS,
  AREA_LABELS,
  EMPLOYMENT_TYPE_LABELS,
  deleteAbsence,
  fetchEmployeeProfile,
  formatAbsenceRange,
  formatCents,
  formatDateDe,
  formatDateWithWeekday,
  formatDays,
  formatMinutes,
  formatOpenDays,
  formatWage,
  isUnpaidEmploymentType,
  listContracts,
  minijobText,
  monthBasisText,
  numberToInput,
  formatShiftTimes,
  payFormula,
  payText,
  wageCostFormula,
  wageCostText,
  parseDaysInput,
  saveEntitlement,
  updateEmployee,
  UNPAID_TEXT,
  type Absence,
  type ProfileAbsence,
  type DienstplanWarning,
  type Employee,
  type EmployeeContract,
  type EmployeeProfile,
  type Entitlement,
  type PlannedHours,
  type Shift,
  type VacationBalance,
} from '../../../../../lib/dienstplanApi'
import { hoursTexts } from '../../../../../lib/dienstplanCalendar'
import { todayIso } from '../../../../../lib/backzettelFormat'
import {
  EmptyState,
  ErrorState,
  KeyFigures,
  LoadingState,
  PageSection,
  ResponsiveList,
  SECTION_GAP,
  type ResponsiveColumn,
} from '../../../../../components/layout'
import { DienstplanPageLayout } from '../../DienstplanPageLayout'
import EmployeeDialog, { ColorDot, messageOf } from '../EmployeeDialog'
import {
  InfoButton,
  MinimumWageNote,
  MonthEndWageLabel,
  PeriodMinimumWageNotes,
} from '../../HoursInfo'
import ContractsSection from './ContractsSection'
import TrainingsSection from './TrainingsSection'
import TaxProfilesSection from './TaxProfilesSection'
import { MinijobYearForecast } from '../../MinijobYearForecast'
import AbsenceDialog, {
  useFullScreenDialog,
  useSubmit,
} from '../../AbsenceDialog'

type DialogState =
  | { kind: 'employee'; leaving?: boolean }
  | { kind: 'entitlement'; year: number; row: Entitlement | null }
  | { kind: 'absence'; absence: Absence | null }
  | null

interface Notice {
  message: string
  warnings: DienstplanWarning[]
}

const BACK = {
  href: '/admin/dienstplan/mitarbeiter',
  label: 'Alle Mitarbeiter',
}

/**
 * Profil eines Mitarbeiters (TASK-042, nur Inhaber mit persönlicher
 * Sitzung): Stammdaten (bearbeiten, ausscheiden / wieder aktivieren),
 * Urlaubskonto des gewählten Jahres, Anspruch je Jahr, Abwesenheiten des
 * Jahres (anlegen, ändern, löschen) und die kommenden Schichten.
 *
 * Alle Zahlen des Kontos kommen fertig aus der API (`vacation.core.js`);
 * fehlt der Anspruch, steht „offen“ - nie 0.
 *
 * Layout-Kit: Stammdaten und Urlaubskonto nebeneinander (ab `md`),
 * Abwesenheiten und Schichten als `ResponsiveList` in voller Breite (am
 * Handy Karten).
 */
export default function MitarbeiterProfilClient({ id }: { id: number }) {
  // Ohne Wahl liefert die API das laufende Jahr (Berlin).
  const [year, setYear] = React.useState<number | undefined>(undefined)
  const [profile, setProfile] = React.useState<EmployeeProfile | null>(null)
  const [profileLoading, setProfileLoading] = React.useState(true)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<Notice | null>(null)
  const [dialog, setDialog] = React.useState<DialogState>(null)
  const [contractRevision, setContractRevision] = React.useState(0)
  const [contractResult, setContractResult] = React.useState<{
    key: string
    contracts?: EmployeeContract[]
    error?: string
  }>()
  const requestRef = React.useRef(0)
  const contractKey = `${id}:${contractRevision}`
  const currentContracts =
    contractResult?.key === contractKey ? contractResult : undefined
  const contracts = currentContracts?.contracts
  const editingDisabled = profileLoading || !!loadError
  const refreshContracts = () => setContractRevision((revision) => revision + 1)

  const reload = React.useCallback(async () => {
    const request = ++requestRef.current
    setProfileLoading(true)
    try {
      const next = await fetchEmployeeProfile(id, year)
      if (request !== requestRef.current) return
      setProfile(next)
      setLoadError(null)
    } catch (err) {
      if (request !== requestRef.current) return
      setLoadError(messageOf(err, 'Das Profil konnte nicht geladen werden.'))
    } finally {
      if (request === requestRef.current) setProfileLoading(false)
    }
  }, [id, year])

  React.useEffect(() => {
    void reload()
  }, [reload])

  React.useEffect(() => {
    let cancelled = false
    listContracts(id).then(
      (rows) => {
        if (!cancelled) {
          setContractResult({
            key: contractKey,
            contracts: [...rows].sort((a, b) =>
              b.validFrom.localeCompare(a.validFrom)
            ),
          })
        }
      },
      (err) => {
        if (!cancelled) {
          setContractResult({
            key: contractKey,
            error: messageOf(
              err,
              'Die Vertragsstände konnten nicht geladen werden.'
            ),
          })
        }
      }
    )
    return () => {
      cancelled = true
    }
  }, [id, contractKey])

  const done = (message: string, warnings: DienstplanWarning[] = []) => {
    setDialog(null)
    setError(null)
    setNotice({ message, warnings })
    void reload()
  }

  const contractDone = (message: string, warnings?: DienstplanWarning[]) => {
    refreshContracts()
    done(message, warnings)
  }

  if (!profile) {
    return (
      <DienstplanPageLayout title="Mitarbeiter" back={BACK}>
        {loadError ? (
          <ErrorState message={loadError} onRetry={() => void reload()} />
        ) : (
          <LoadingState label="Profil wird geladen …" />
        )}
      </DienstplanPageLayout>
    )
  }

  const { employee, balance } = profile
  const today = profile.hours.month.asOf ?? todayIso()
  // Das Jahr der geladenen Daten - beim Blättern bleibt bis zur Antwort das alte stehen.
  const shownYear = profile.year
  const yearRow =
    profile.entitlements.find((row) => row.year === shownYear) ?? null

  const toggleActive = async () => {
    const leaving = employee.active
    if (
      leaving &&
      !window.confirm(
        `${employee.displayName} als ausgeschieden markieren? Die Person erscheint nicht mehr im Kalender; Urlaub und Schichten bleiben erhalten. Schichten ab heute vorher löschen.`
      )
    ) {
      return
    }
    try {
      const { warnings } = await updateEmployee(employee.id, {
        active: !leaving,
      })
      done(
        leaving
          ? `${employee.displayName} ist ausgeschieden.`
          : `${employee.displayName} ist wieder aktiv.`,
        warnings
      )
    } catch (err) {
      if ((err as { code?: string } | null)?.code === 'exit_date_required') {
        setError(null)
        setDialog({ kind: 'employee', leaving: true })
      } else {
        setError(messageOf(err, 'Speichern fehlgeschlagen.'))
      }
    }
  }

  const removeAbsence = async (absence: Absence) => {
    if (
      !window.confirm(
        `${ABSENCE_TYPE_LABELS[absence.type]} ${formatAbsenceRange(
          absence
        )} löschen?`
      )
    ) {
      return
    }
    try {
      await deleteAbsence(absence.id)
      done('Abwesenheit gelöscht.')
    } catch (err) {
      setError(messageOf(err, 'Löschen fehlgeschlagen.'))
    }
  }

  return (
    <DienstplanPageLayout
      title={employee.displayName}
      subtitle={subtitleOf(employee)}
      back={BACK}
      status={
        <>
          <Chip
            size="small"
            variant="outlined"
            label={AREA_LABELS[employee.area]}
          />
          <Chip
            size="small"
            color={employee.active ? 'success' : 'default'}
            variant={employee.active ? 'filled' : 'outlined'}
            label={employee.active ? 'aktiv' : 'ausgeschieden'}
          />
        </>
      }
      actions={
        <Button
          component={Link}
          href={`/admin/dienstplan?bereich=${employee.area}`}
          variant="outlined"
          startIcon={<CalendarIcon />}
        >
          Im Kalender
        </Button>
      }
    >
      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {loadError && (
        <ErrorState message={loadError} onRetry={() => void reload()} />
      )}
      {notice && (
        <Alert
          severity={notice.warnings.length > 0 ? 'warning' : 'success'}
          onClose={() => setNotice(null)}
        >
          {notice.message}
          {notice.warnings.map((w) => (
            <Box
              key={`${w.code}:${w.message}`}
              component="span"
              sx={{ display: 'block' }}
            >
              Hinweis: {w.message}
            </Box>
          ))}
        </Alert>
      )}

      <Box
        sx={{
          display: 'grid',
          gap: SECTION_GAP,
          gridTemplateColumns: {
            xs: 'minmax(0, 1fr)',
            md: 'repeat(2, minmax(0, 1fr))',
          },
          alignItems: 'start',
        }}
      >
        <PageSection
          title="Stammdaten"
          actions={
            <>
              <Button
                size="small"
                startIcon={<EditIcon />}
                sx={{ minHeight: 44 }}
                disabled={editingDisabled || !contracts}
                onClick={() => setDialog({ kind: 'employee' })}
              >
                Bearbeiten
              </Button>
              <Button
                size="small"
                color={employee.active ? 'warning' : 'primary'}
                onClick={() => void toggleActive()}
              >
                {employee.active ? 'Ausscheiden' : 'Wieder aktivieren'}
              </Button>
            </>
          }
        >
          <MasterData employee={employee} />
        </PageSection>

        <PageSection
          title={`Urlaubskonto ${shownYear}`}
          description="Öffnungstage (Samstag zählt, 24./31.12. halb); genehmigter und geplanter Urlaub getrennt."
          actions={
            <>
              <Tooltip title="Vorheriges Jahr">
                <span>
                  <IconButton
                    aria-label="Vorheriges Jahr"
                    onClick={() => setYear(shownYear - 1)}
                    disabled={shownYear <= 2000}
                  >
                    <PrevIcon />
                  </IconButton>
                </span>
              </Tooltip>
              <Tooltip title="Nächstes Jahr">
                <span>
                  <IconButton
                    aria-label="Nächstes Jahr"
                    onClick={() => setYear(shownYear + 1)}
                    disabled={shownYear >= 2100}
                  >
                    <NextIcon />
                  </IconButton>
                </span>
              </Tooltip>
            </>
          }
          detailsLabel="Anspruch je Jahr"
          details={
            profile.entitlements.length > 0 ? (
              <EntitlementList
                rows={profile.entitlements}
                onEdit={(row) =>
                  setDialog({ kind: 'entitlement', year: row.year, row })
                }
              />
            ) : undefined
          }
        >
          <BalanceView balance={balance} year={shownYear} />
          {balance.status !== 'unpaid' && (
            <Button
              size="small"
              startIcon={<EditIcon />}
              sx={{ mt: 1.5, ml: -0.5 }}
              onClick={() =>
                setDialog({
                  kind: 'entitlement',
                  year: shownYear,
                  row: yearRow,
                })
              }
            >
              Anspruch und Übertrag {shownYear}
            </Button>
          )}
        </PageSection>
      </Box>

      <ContractsSection
        key={employee.id}
        employee={employee}
        today={today}
        contracts={contracts}
        error={currentContracts?.error}
        disabled={editingDisabled}
        onRetry={refreshContracts}
        onDone={contractDone}
      />

      <TaxProfilesSection
        key={`steuermerkmale-${employee.id}`}
        employee={employee}
        today={today}
        disabled={editingDisabled}
        onDone={reload}
      />

      <TrainingsSection
        key={`schulungen-${employee.id}`}
        employee={employee}
        disabled={editingDisabled}
      />

      <PageSection
        title={`Abwesenheiten ${shownYear}`}
        description="Nur Urlaub zählt aufs Urlaubskonto."
        actions={
          <Button
            variant="outlined"
            size="small"
            startIcon={<AddIcon />}
            onClick={() => setDialog({ kind: 'absence', absence: null })}
          >
            Eintragen
          </Button>
        }
        disablePadding={profile.absences.length > 0}
      >
        {profile.absences.length === 0 ? (
          <EmptyState title={`Keine Abwesenheiten in ${shownYear}.`} />
        ) : (
          <ResponsiveList
            aria-label={`Abwesenheiten ${shownYear}`}
            rows={profile.absences}
            columns={ABSENCE_COLUMNS}
            rowKey={(absence) => absence.id}
            rowTestId={(absence) => `absence-${absence.id}`}
            actions={(absence) => (
              <>
                <Tooltip title="Bearbeiten">
                  <IconButton
                    aria-label={`Abwesenheit ${formatAbsenceRange(
                      absence
                    )} bearbeiten`}
                    onClick={() => setDialog({ kind: 'absence', absence })}
                  >
                    <EditIcon />
                  </IconButton>
                </Tooltip>
                <Tooltip title="Löschen">
                  <IconButton
                    aria-label={`Abwesenheit ${formatAbsenceRange(
                      absence
                    )} löschen`}
                    onClick={() => void removeAbsence(absence)}
                  >
                    <DeleteIcon />
                  </IconButton>
                </Tooltip>
              </>
            )}
          />
        )}
      </PageSection>

      <PageSection
        title="Stunden (Plan)"
        description="Geplante Schichten neben dem Soll aus den Wochenstunden; Urlaub und abwesend mindern das Soll, Ruhetag und Feiertage zählen nicht. Bezahlt wird der Monat: bis heute, Minusstunden einer Woche gleichen Überstunden einer anderen aus; die Woche ist nur ein Richtwert. Bezahlung und Lohnkosten geschätzt (× Stundenlohn), ohne Zuschläge."
      >
        <HoursView hours={profile.hours} />
        {profile.hours.minijobYearForecast && (
          <Box sx={{ mt: 2 }}>
            <MinijobYearForecast
              forecast={profile.hours.minijobYearForecast}
              defaultOpen
            />
          </Box>
        )}
      </PageSection>

      <PageSection
        title="Kommende Schichten"
        disablePadding={profile.upcomingShifts.length > 0}
      >
        {profile.upcomingShifts.length === 0 ? (
          <EmptyState title="Keine Schichten geplant." />
        ) : (
          <ResponsiveList
            aria-label="Kommende Schichten"
            rows={profile.upcomingShifts}
            columns={SHIFT_COLUMNS}
            rowKey={(shift) => shift.id}
            rowTestId={(shift) => `upcoming-shift-${shift.id}`}
          />
        )}
      </PageSection>

      {dialog?.kind === 'employee' && (
        <EmployeeDialog
          employee={employee}
          contracts={contracts}
          today={today}
          leaving={dialog.leaving}
          onClose={() => setDialog(null)}
          onDone={(saved, warnings) =>
            contractDone(
              dialog.leaving
                ? `${saved.displayName} ist ausgeschieden.`
                : `${saved.displayName} gespeichert.`,
              warnings
            )
          }
        />
      )}
      {dialog?.kind === 'entitlement' && (
        <EntitlementDialog
          employeeId={employee.id}
          year={dialog.year}
          row={dialog.row}
          onClose={() => setDialog(null)}
          onDone={() => done(`Anspruch ${dialog.year} gespeichert.`)}
        />
      )}
      {dialog?.kind === 'absence' && (
        <AbsenceDialog
          employeeId={employee.id}
          absence={dialog.absence}
          defaultDate={defaultAbsenceDate(shownYear)}
          onClose={() => setDialog(null)}
          onDone={(warnings) =>
            done(
              dialog.absence
                ? 'Abwesenheit gespeichert.'
                : 'Abwesenheit eingetragen.',
              warnings
            )
          }
        />
      )}
    </DienstplanPageLayout>
  )
}

/** Eine Zeile unter dem Namen: Beschäftigung und Wochenstunden. */
function subtitleOf(employee: Employee): string | undefined {
  const parts: string[] = []
  if (employee.employmentType) {
    parts.push(EMPLOYMENT_TYPE_LABELS[employee.employmentType])
  }
  if (employee.weeklyHours !== null) {
    parts.push(`${formatDays(employee.weeklyHours)} Std./Woche`)
  }
  return parts.length > 0 ? parts.join(' · ') : undefined
}

const ABSENCE_COLUMNS: ResponsiveColumn<ProfileAbsence>[] = [
  {
    key: 'range',
    header: 'Zeitraum',
    primary: true,
    cell: (absence) => (
      <Typography variant="body2" fontWeight={600}>
        {formatAbsenceRange(absence)}
      </Typography>
    ),
  },
  {
    key: 'type',
    header: 'Art',
    inline: true,
    cell: (absence) => (
      <Chip
        size="small"
        color={absence.type === 'urlaub' ? 'primary' : 'default'}
        variant="outlined"
        label={ABSENCE_TYPE_LABELS[absence.type]}
      />
    ),
  },
  {
    key: 'status',
    header: 'Status',
    inline: true,
    cell: (absence) => (
      <Chip
        size="small"
        variant="outlined"
        sx={
          absence.status === 'geplant' ? { borderStyle: 'dashed' } : undefined
        }
        label={ABSENCE_STATUS_LABELS[absence.status]}
      />
    ),
  },
  {
    key: 'days',
    header: 'Urlaubstage',
    align: 'right',
    // Nur Urlaub zählt aufs Konto - bei „frei“/„abwesend“ keine Zahl.
    // Gezeigt wird der Anteil im Jahr (wie im Konto); reicht die
    // Abwesenheit über den Jahreswechsel, steht die Summe darunter.
    cell: (absence) => <AbsenceDaysCell absence={absence} />,
    cardCell: (absence) => <AbsenceDaysCell absence={absence} unit />,
  },
  {
    key: 'note',
    header: 'Notiz',
    cell: (absence) => absence.note ?? '–',
  },
]

function AbsenceDaysCell({
  absence,
  unit = false,
}: {
  absence: ProfileAbsence
  unit?: boolean
}) {
  if (absence.type !== 'urlaub') return <>–</>
  const suffix = unit ? ' Tage' : ''
  return (
    <>
      {formatDays(absence.daysInYear)}
      {suffix}
      {absence.daysInYear !== absence.days && (
        <Typography
          component="span"
          variant="caption"
          color="text.secondary"
          sx={{ display: 'block' }}
        >
          von insgesamt {formatDays(absence.days)}
        </Typography>
      )}
    </>
  )
}

const SHIFT_COLUMNS: ResponsiveColumn<Shift>[] = [
  {
    key: 'date',
    header: 'Tag',
    primary: true,
    cell: (shift) => (
      <Typography variant="body2" fontWeight={600}>
        {formatDateWithWeekday(shift.date)}
      </Typography>
    ),
  },
  {
    key: 'time',
    header: 'Zeit',
    cell: (shift) => formatShiftTimes(shift),
  },
  {
    key: 'minutes',
    header: 'Arbeitszeit',
    cell: (shift) =>
      [
        formatMinutes(shift.minutes),
        shift.breakMinutes > 0 ? `${shift.breakMinutes} min Pause` : null,
      ]
        .filter(Boolean)
        .join(' · '),
  },
  {
    key: 'note',
    header: 'Notiz',
    cell: (shift) => shift.note ?? '–',
  },
]

/** Startdatum für eine neue Abwesenheit: heute im laufenden Jahr, sonst 1.1. */
function defaultAbsenceDate(year: number): string {
  const today = new Date()
  const iso = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0'),
  ].join('-')
  return iso.startsWith(`${year}-`) ? iso : `${year}-01-01`
}

/**
 * Bezeichnung-Wert-Liste (`<dl>`): Bezeichnung links in `text.secondary`,
 * Wert rechts; am Handy bricht ein langer Wert um, statt die Seite zu
 * verbreitern.
 */
function DataList({ children }: { children: React.ReactNode }) {
  return (
    <Box
      component="dl"
      sx={{
        m: 0,
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) auto',
        columnGap: 2,
        '& > dt, & > dd': {
          py: 0.75,
          borderBottom: 1,
          borderColor: 'divider',
        },
        '& > dt:nth-last-of-type(1), & > dd:nth-last-of-type(1)': {
          borderBottom: 0,
        },
      }}
    >
      {children}
    </Box>
  )
}

function DataRow({
  label,
  value,
  hint,
  testId,
}: {
  label: React.ReactNode
  value: React.ReactNode
  hint?: string
  testId?: string
}) {
  return (
    <>
      <Box component="dt" sx={{ minWidth: 0 }}>
        <Typography variant="body2" color="text.secondary">
          {label}
        </Typography>
        {hint && (
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: 'block' }}
          >
            {hint}
          </Typography>
        )}
      </Box>
      <Typography
        component="dd"
        variant="body2"
        fontWeight={600}
        sx={{
          m: 0,
          textAlign: 'right',
          overflowWrap: 'anywhere',
          fontVariantNumeric: 'tabular-nums',
        }}
        data-testid={testId}
      >
        {value}
      </Typography>
    </>
  )
}

function MasterData({ employee }: { employee: Employee }) {
  const unpaid = isUnpaidEmploymentType(employee.employmentType)
  return (
    <DataList>
      <DataRow label="Bereich" value={AREA_LABELS[employee.area]} />
      <DataRow
        label="Beschäftigung"
        value={
          employee.employmentType
            ? EMPLOYMENT_TYPE_LABELS[employee.employmentType]
            : 'offen'
        }
        hint={
          employee.employmentType === 'minijob'
            ? 'Lohnkosten des Monats werden gegen die Minijob-Grenze geprüft'
            : unpaid
            ? 'Stunden werden erfasst, kein Lohn und keine Lohnabrechnung'
            : undefined
        }
        testId="master-employment"
      />
      <DataRow
        label="Wochenstunden (Soll)"
        value={
          employee.weeklyHours === null ? '–' : formatDays(employee.weeklyHours)
        }
      />
      <DataRow
        label="Stundenlohn (brutto)"
        hint={
          unpaid
            ? undefined
            : 'für die geschätzte Überstundenbezahlung und die Lohnkosten'
        }
        value={
          unpaid ? (
            UNPAID_TEXT
          ) : (
            <>
              {formatWage(
                employee.wageComparison
                  ? employee.wageComparison.hourlyRateCents
                  : employee.hourlyWageCents
              )}
              <MinimumWageNote check={employee.wageComparison?.minimumWage} />
            </>
          )
        }
        testId="master-wage"
      />
      <DataRow label="Eintritt" value={formatDateDe(employee.entryDate)} />
      <DataRow label="Austritt" value={formatDateDe(employee.exitDate)} />
      <DataRow
        label="Kalenderfarbe"
        value={
          <Box
            component="span"
            sx={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}
          >
            <ColorDot color={employee.color} size={14} />
            {employee.color ? 'gesetzt' : 'keine'}
          </Box>
        }
      />
      <DataRow
        label="Login"
        value={employee.userId === null ? 'kein Login' : 'verknüpft'}
      />
      {employee.note && <DataRow label="Notiz" value={employee.note} />}
    </DataList>
  )
}

/**
 * Plan und Soll des laufenden Monats und der laufenden Woche (aus der API,
 * `monthHours`/`plannedHours`). Bezahlt wird der Monat: bis heute, netto
 * (Minusstunden einer Woche gleichen Überstunden einer anderen aus); daneben
 * der ganze Monat, die Lohnkosten und bei Minijob die Grenze. Die Woche ist
 * nur ein Richtwert. Ohne Wochenstunden steht das Soll „offen“, nie 0.
 */
function HoursView({ hours }: { hours: EmployeeProfile['hours'] }) {
  const month = hours.month
  const week = hours.week
  const plannedHint = (h: PlannedHours) =>
    `Plan ${hoursTexts(h).plan} · Soll ${hoursTexts(h).target}${
      h.targetMinutes !== null && h.creditedDays > 0
        ? ` (ohne ${formatDays(h.creditedDays)} ${
            h.creditedDays === 1 ? 'Tag' : 'Tage'
          } Urlaub/abwesend)`
        : ''
    }`
  const payHint = (h: EmployeeProfile['hours']['week']) =>
    payFormula(h.pay) ??
    (h.pay.status === 'no-wage'
      ? `${formatMinutes(
          h.pay.overtimeMinutes ?? 0
        )} Überstunden · Stundenlohn offen`
      : undefined)
  const showPay = (h: EmployeeProfile['hours']['week']) =>
    h.pay.status === 'ok' || h.pay.status === 'no-wage'
  // Inhaber (unbezahlt) ohne Wochenstunden: Plan statt „Soll offen“.
  const diffText = (h: PlannedHours) =>
    hoursTexts(h).diff ??
    (h.unpaid ? `Plan ${hoursTexts(h).plan}` : 'Soll offen')
  const current = month.phase === 'current'
  return (
    <DataList>
      <DataRow
        label={
          <>
            {`Monat ${monthBasisText(month)} · ${formatDateShortDe(
              month.from
            )} – ${formatDateDe(month.to)}`}
            <InfoButton info="bisHeute" />
          </>
        }
        hint={plannedHint(month)}
        value={diffText(month)}
        testId="hours-month"
      />
      {showPay(month) && (
        <DataRow
          label={
            <>
              Überstunden Monat: Bezahlung geschätzt (netto im Monat)
              <InfoButton info="verrechnung" />
            </>
          }
          hint={payHint(month)}
          value={
            <>
              {payText(month.pay)}
              {month.pay.wageChangedInMonth && <MonthEndWageLabel />}
            </>
          }
          testId="pay-month"
        />
      )}
      {current && (
        <DataRow
          label={`Ganzer Monat geplant · bis ${formatDateDe(month.full.to)}`}
          hint={plannedHint(month.full)}
          value={diffText(month.full)}
          testId="hours-month-full"
        />
      )}
      {month.wageCost.toDate && (
        <DataRow
          label={
            <>
              {`Lohnkosten ${monthBasisText(month)} (geschätzt)`}
              <InfoButton info="lohnkosten" />
            </>
          }
          hint={wageCostFormula(month.wageCost.toDate) ?? undefined}
          value={wageCostText(month.wageCost.toDate)}
          testId="cost-month"
        />
      )}
      {current && (
        <DataRow
          label="Lohnkosten ganzer Monat geplant (geschätzt)"
          hint={wageCostFormula(month.wageCost.full) ?? undefined}
          value={wageCostText(month.wageCost.full)}
          testId="cost-month-full"
        />
      )}
      <PeriodMinimumWageNotes period={month} />
      {month.wageCost.full.monthlyAllowanceCents !== undefined && (
        <DataRow
          label="Verantwortungszulage · ganzer Monat"
          value={
            month.wageCost.full.monthlyAllowanceCents === null
              ? 'offen'
              : formatCents(month.wageCost.full.monthlyAllowanceCents)
          }
        />
      )}
      {month.minijob && (
        <DataRow
          label={
            <>
              Minijob-Grenze
              <InfoButton
                info="minijob"
                context={{
                  minijobLimitCents: month.minijob.limitCents,
                  year: month.from.slice(0, 4),
                }}
              />
            </>
          }
          hint="geplanter Minijob-Verdienst des ganzen Monats"
          value={minijobText(
            month.minijob,
            month.from.slice(0, 4),
            hours.minijobYearForecast
          )}
          testId="minijob"
        />
      )}
      <DataRow
        label={`Woche ${formatDateShortDe(week.from)} – ${formatDateDe(
          week.to
        )} · Richtwert`}
        hint={plannedHint(week)}
        value={diffText(week)}
        testId="hours-week"
      />
      <PeriodMinimumWageNotes period={week} />
      {showPay(week) && (
        <DataRow
          label={
            <>
              Überstunden Woche: Richtwert (bezahlt wird der Monat)
              <InfoButton info="woche" />
            </>
          }
          hint={payHint(week)}
          value={payText(week.pay)}
          testId="pay-week"
        />
      )}
    </DataList>
  )
}

/** `2026-11-02` → `02.11.` */
function formatDateShortDe(iso: string): string {
  return formatDateDe(iso).slice(0, 6)
}

function BalanceView({
  balance,
  year,
}: {
  balance: VacationBalance
  year: number
}) {
  if (balance.status === 'not-employed') {
    return (
      <EmptyState
        title={`In ${year} nicht beschäftigt (Ein-/Austritt) - kein Urlaubskonto.`}
      />
    )
  }
  if (balance.status === 'unpaid') {
    return (
      <Stack spacing={2} data-testid="balance-unpaid">
        <Alert severity="info">
          Inhaber (unbezahlt) haben keinen Urlaubsanspruch. Eingetragener Urlaub
          zählt nur für die Planung.
        </Alert>
        <DataList>
          <DataRow
            label="Genehmigt"
            value={formatDays(balance.approvedDays)}
            testId="balance-approved"
          />
          <DataRow
            label="Geplant"
            value={formatDays(balance.plannedDays)}
            testId="balance-planned"
          />
        </DataList>
      </Stack>
    )
  }
  const noConfig = balance.status === 'no-config'
  const deadline = formatDateDe(balance.carryoverDeadline)
  const proRata =
    balance.status === 'ok' && balance.fullYear === false
      ? `anteilig ${balance.months} von 12 Monaten (Jahresanspruch ${formatDays(
          balance.entitlementDays
        )})`
      : undefined
  return (
    <Stack spacing={2}>
      {noConfig && (
        <Alert severity="info">
          Für {year} ist kein Urlaubsanspruch erfasst - Anspruch und Rest sind
          offen.
        </Alert>
      )}
      <KeyFigures
        variant="plain"
        dense
        aria-label={`Urlaubskonto ${year}`}
        items={[
          {
            label: 'Anspruch',
            value: (
              <span data-testid="balance-entitlement">
                {formatOpenDays(balance.entitlement)}
              </span>
            ),
            hint: proRata,
          },
          {
            label: 'Genehmigt',
            value: (
              <span data-testid="balance-approved">
                {formatDays(balance.approvedDays)}
              </span>
            ),
            hint: 'auch Kommendes',
          },
          {
            label: 'Geplant',
            value: (
              <span data-testid="balance-planned">
                {formatDays(balance.plannedDays)}
              </span>
            ),
            hint: 'noch nicht genehmigt',
          },
          {
            label: 'Rest',
            value: (
              <span data-testid="balance-remaining">
                {formatOpenDays(balance.remainingDays)}
              </span>
            ),
            hint: (
              <>
                nach geplantem Urlaub:{' '}
                <span data-testid="balance-remaining-after-planned">
                  {formatOpenDays(balance.remainingAfterPlannedDays)}
                </span>
              </>
            ),
          },
        ]}
      />
      <DataList>
        <DataRow
          label={`Übertrag aus ${year - 1}`}
          hint={
            balance.carryoverDays !== null
              ? `verfällt am ${deadline}, soweit nicht genommen`
              : 'nicht erfasst'
          }
          value={formatDays(balance.carryoverDays)}
          testId="balance-carryover"
        />
        <DataRow
          label="Verfallen"
          hint={
            balance.carryoverOpen !== null && balance.carryoverOpen > 0
              ? `${formatDays(
                  balance.carryoverOpen
                )} Tage Übertrag noch bis ${deadline}`
              : `Übertrag, nicht bis ${deadline} genommen`
          }
          value={formatDays(balance.carryoverExpired)}
          testId="balance-expired"
        />
      </DataList>
    </Stack>
  )
}

function EntitlementList({
  rows,
  onEdit,
}: {
  rows: Entitlement[]
  onEdit: (row: Entitlement) => void
}) {
  return (
    <DataList>
      {rows.map((row) => (
        <DataRow
          key={row.year}
          label={`${row.year}: ${formatOpenDays(row.entitlementDays)} Tage`}
          hint={
            row.carryoverDays === null
              ? 'Übertrag nicht erfasst'
              : `Übertrag ${formatDays(row.carryoverDays)} Tage`
          }
          value={
            <IconButton
              aria-label={`Anspruch ${row.year} bearbeiten`}
              onClick={() => onEdit(row)}
              sx={{ my: -0.5 }}
            >
              <EditIcon fontSize="small" />
            </IconButton>
          }
        />
      ))}
    </DataList>
  )
}

/** Jahresanspruch und Übertrag eines Jahres; leer = offen (`null`). */
function EntitlementDialog({
  employeeId,
  year,
  row,
  onClose,
  onDone,
}: {
  employeeId: number
  year: number
  row: Entitlement | null
  onClose: () => void
  onDone: () => void
}) {
  const fullScreen = useFullScreenDialog()
  const [entitlement, setEntitlement] = React.useState(
    numberToInput(row?.entitlementDays)
  )
  const [carryover, setCarryover] = React.useState(
    numberToInput(row?.carryoverDays)
  )
  const entitlementDays = parseDaysInput(entitlement)
  const carryoverDays = parseDaysInput(carryover)
  const entitlementInvalid = Number.isNaN(entitlementDays)
  const carryoverInvalid = Number.isNaN(carryoverDays)
  const unchanged =
    row !== null &&
    row.entitlementDays === entitlementDays &&
    row.carryoverDays === carryoverDays
  const { busy, error, submit } = useSubmit(
    () => saveEntitlement(employeeId, year, { entitlementDays, carryoverDays }),
    onDone
  )
  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth="xs"
      fullScreen={fullScreen}
    >
      <form
        onSubmit={(e) => {
          if (unchanged) {
            e.preventDefault()
            onClose()
            return
          }
          void submit(e)
        }}
        noValidate
      >
        <DialogTitle>Urlaubsanspruch {year}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField
              label="Jahresanspruch (Tage)"
              value={entitlement}
              onChange={(e) => setEntitlement(e.target.value)}
              inputProps={{ inputMode: 'decimal' }}
              error={entitlementInvalid}
              helperText={
                entitlementInvalid
                  ? 'Eine Zahl von 0 bis 365, höchstens zwei Nachkommastellen.'
                  : 'Voller Anspruch für das ganze Jahr; bei Ein- oder Austritt im Jahr rechnet die App anteilig. Leer = offen.'
              }
              autoFocus
            />
            <TextField
              label={`Übertrag aus ${year - 1} (Tage)`}
              value={carryover}
              onChange={(e) => setCarryover(e.target.value)}
              inputProps={{ inputMode: 'decimal' }}
              error={carryoverInvalid}
              helperText={
                carryoverInvalid
                  ? 'Eine Zahl von 0 bis 365, höchstens zwei Nachkommastellen.'
                  : `Verfällt am 31.03.${year}, soweit nicht genommen. Leer = kein Übertrag erfasst.`
              }
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button
            type="submit"
            variant="contained"
            disabled={busy || entitlementInvalid || carryoverInvalid}
          >
            Speichern
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
