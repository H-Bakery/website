'use client'
import React from 'react'
import Link from 'next/link'
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Chip,
  Drawer,
  IconButton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import {
  Close as CloseIcon,
  ChevronRight as OpenIcon,
  WarningAmber as WarningIcon,
  ExpandMore as ExpandMoreIcon,
} from '@mui/icons-material'
import { BenefitOverrideDialog } from './BenefitOverrideDialog'
import { MinijobYearForecast } from './MinijobYearForecast'
import {
  AREA_LABELS,
  BENEFIT_KIND_LABELS,
  EMPLOYMENT_TYPE_LABELS,
  formatCents,
  formatDateDe,
  formatDays,
  formatMinutes,
  formatWage,
  groupByArea,
  minijobMonthWarning,
  minijobText,
  monthBasisText,
  payFormula,
  payText,
  totalPayText,
  totalWageCostText,
  wageCostFormula,
  wageCostText,
  UNPAID_TEXT,
  isUnpaidEmploymentType,
  type Employee,
  type HoursOverview,
  type HoursOverviewRow,
  type MinijobCheck,
  type MonthHours,
  type PeriodHours,
  type PlannedHours,
} from '../../../lib/dienstplanApi'
import {
  MONTH_NAMES,
  formatMonthTitle,
  diffOrOpen,
  hoursTexts,
  isoWeekNumber,
} from '../../../lib/dienstplanCalendar'
import { TOUCH_MEDIA } from '../../../lib/muiTheme'
import {
  ErrorState,
  KeyFigures,
  LoadingState,
  PageSection,
  useContentWide,
  type KeyFigure,
} from '../../../components/layout'
import { ColorDot } from './mitarbeiter/EmployeeDialog'
import { profileHref } from './mitarbeiter/MitarbeiterClient'
import { AreaGroupRow } from './calendarParts'
import {
  HowItWorks,
  InfoButton,
  MonthEndWageLabel,
  PeriodMinimumWageNotes,
} from './HoursInfo'
import type {
  HoursInfoContext,
  HoursInfoKey,
} from '../../../lib/dienstplanInfo'

/**
 * Monatsübersicht im Reiter „Stunden & Lohn“ und Stunden-Details im Plan.
 * Wochenwerte dienen als Richtwert. Die API rechnet Stunden, Bezahlung,
 * Lohnkosten und Minijob-Grenze (GET /api/dienstplan/hours).
 */

type PeriodKey = 'week' | 'month'

/** Zustand der Stundenübersicht und der Stunden-Details. */
export type OverviewState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ok'; value: HoursOverview }

/** „KW 46“ bzw. „November 2026“. */
export function periodLabel(
  overview: HoursOverview,
  key: PeriodKey
): string | null {
  if (key === 'week') {
    const week = overview.periods.week
    return week ? `KW ${isoWeekNumber(week.from)}` : null
  }
  return formatMonthTitle(overview.periods.month.from)
}

/**
 * Reicht die Woche in zwei Monate, sagt ein Satz, welcher Monat daneben
 * steht (der ihres Donnerstags, wie die Kalenderwoche).
 */
function spanningNote(overview: HoursOverview): string {
  const week = overview.periods.week
  if (!week || week.from.slice(0, 7) === week.to.slice(0, 7)) return ''
  return ` Die ${periodLabel(
    overview,
    'week'
  )} reicht in zwei Monate; daneben steht der Monat ihres Donnerstags (${formatMonthTitle(
    overview.periods.month.from
  )}).`
}

/** „09.11. – 15.11.2026“ */
function rangeText(range: { from: string; to: string }): string {
  return `${formatDateDe(range.from).slice(0, 6)} – ${formatDateDe(range.to)}`
}

/** Was die Erklärtexte aus der Antwort brauchen (Minijob-Grenze, Jahr). */
function infoContext(overview: HoursOverview): HoursInfoContext {
  return {
    minijobLimitCents: overview.totals.month.minijob.limitCents,
    year: overview.periods.month.from.slice(0, 4),
  }
}

/** Bezeichnung mit (i)-Knopf zur Regel dahinter. */
function withInfo(
  label: string,
  info: HoursInfoKey,
  context?: HoursInfoContext
): React.ReactNode {
  return (
    <>
      {label}
      <InfoButton info={info} context={context} />
    </>
  )
}

/** „November“ (das Jahr steht im Kopf). */
function monthName(overview: HoursOverview): string {
  return MONTH_NAMES[Number(overview.periods.month.from.slice(5, 7)) - 1]
}

function targetHint(
  targetMinutes: number | null,
  noTargetCount: number
): string {
  // Nur Inhaber (unbezahlt) ohne Wochenstunden: kein Soll, nicht „offen“.
  return targetMinutes === null
    ? noTargetCount > 0
      ? 'Soll offen'
      : 'Soll –'
    : `Soll ${formatMinutes(targetMinutes)}${
        noTargetCount > 0 ? ` (ohne ${noTargetCount} offen)` : ''
      }`
}

function openWages(count: number): string | null {
  return count > 0 ? `${count} × Stundenlohn offen` : null
}

function openWageCosts(count: number): string | null {
  return count > 0 ? `${count} × Lohnkosten offen` : null
}

/**
 * Kennzahlen des Monats - die Zahl, die bezahlt wird: Plan (bis heute),
 * Überstunden netto, Lohnkosten und im laufenden Monat der ganze Monat.
 */
function monthFigures(overview: HoursOverview): KeyFigure[] {
  const t = overview.totals.month
  const name = monthName(overview)
  const current = t.phase === 'current'
  const future = t.phase === 'future'
  const basis = current ? ' bis heute' : ''
  const figures: KeyFigure[] = [
    {
      label: withInfo(`Plan ${name}${basis}`, 'bisHeute'),
      value: formatMinutes(t.plannedMinutes),
      hint: targetHint(t.targetMinutes, t.noTargetCount),
      'data-testid': 'total-plan-month',
    },
    {
      label: withInfo(`Überstunden ${name}${basis}`, 'verrechnung'),
      value: future ? 'noch keine' : totalPayText(t),
      hint: future
        ? 'Monat noch nicht begonnen'
        : [
            'geschätzt, netto im Monat',
            t.overtimeMinutes === null
              ? 'Überstunden offen'
              : formatMinutes(t.overtimeMinutes),
            openWages(t.missingWageCount),
          ]
            .filter(Boolean)
            .join(' · '),
      tone: t.missingWageCount > 0 ? 'warning' : 'default',
      'data-testid': 'total-pay-month',
    },
  ]
  const cost = future ? t.wageCost.full : t.wageCost.toDate
  if (cost) {
    figures.push({
      label: withInfo(
        `Lohnkosten ${name}${future ? ' geplant' : basis}`,
        'lohnkosten'
      ),
      value: totalWageCostText(cost),
      hint: ['geschätzt nach Plan', openWageCosts(cost.missingWageCount)]
        .filter(Boolean)
        .join(' · '),
      tone: cost.missingWageCount > 0 ? 'warning' : 'default',
      'data-testid': 'total-cost-month',
    })
  }
  if (current) {
    figures.push({
      label: 'Ganzer Monat geplant',
      value: formatMinutes(t.full.plannedMinutes),
      hint: [
        targetHint(t.full.targetMinutes, t.full.noTargetCount),
        `Lohnkosten (geschätzt) ${totalWageCostText(t.wageCost.full)}`,
        openWageCosts(t.wageCost.full.missingWageCount),
      ]
        .filter(Boolean)
        .join(' · '),
      'data-testid': 'total-full-month',
    })
  }
  return figures
}

/** Kennzahlen der Woche - nur ein Richtwert. */
function weekFigures(overview: HoursOverview): KeyFigure[] {
  const t = overview.totals.week
  if (!t) return []
  const label = periodLabel(overview, 'week') ?? ''
  return [
    {
      label: `Plan ${label}`,
      value: formatMinutes(t.plannedMinutes),
      hint: targetHint(t.targetMinutes, t.noTargetCount),
      'data-testid': 'total-plan-week',
    },
    {
      label: withInfo(`Überstunden ${label}`, 'woche'),
      value: totalPayText(t),
      hint: [
        'geschätzt · Richtwert',
        t.overtimeMinutes === null
          ? 'Überstunden offen'
          : formatMinutes(t.overtimeMinutes),
        openWages(t.missingWageCount),
      ]
        .filter(Boolean)
        .join(' · '),
      'data-testid': 'total-pay-week',
    },
  ]
}

/** Wochenwerte aus derselben Antwort wie die Stunden-Details im Plan. */
export function WeekHoursSection({
  week,
  open,
  onToggle,
  state,
  onRetry,
}: {
  week: string
  open: boolean
  onToggle: () => void
  state: OverviewState
  onRetry: () => void
}) {
  const detailsId = React.useId()
  return (
    <PageSection variant="plain" printHidden data-testid="week-hours">
      <Button
        size="small"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={onToggle}
        endIcon={
          <ExpandMoreIcon
            sx={{ transform: open ? 'rotate(180deg)' : undefined }}
          />
        }
        sx={{ textTransform: 'none' }}
      >
        KW {isoWeekNumber(week)} in Zahlen (Richtwert)
      </Button>
      <Box id={detailsId} hidden={!open} sx={{ mt: 1 }}>
        {open &&
          (state.status === 'loading' ? (
            <LoadingState dense label="Wochenstunden werden geladen …" />
          ) : state.status === 'error' ? (
            <ErrorState message={state.message} onRetry={onRetry} />
          ) : (
            <WeekHoursSummary overview={state.value} />
          ))}
      </Box>
    </PageSection>
  )
}

function WeekHoursSummary({ overview }: { overview: HoursOverview }) {
  const employees = new Map(
    overview.employees.map((employee) => [employee.id, employee])
  )
  return (
    <>
      <KeyFigures
        variant="plain"
        dense
        items={weekFigures(overview)}
        aria-label="Summen der Woche (Richtwert)"
      />
      {overview.rows.length === 0 ? (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          Keine Mitarbeiter in diesem Bereich.
        </Typography>
      ) : (
        <Box component="ul" sx={{ p: 0, m: 0, mt: 1, listStyle: 'none' }}>
          {overview.rows.map((row) => {
            const employee = employees.get(row.employeeId)
            const hours = row.week
            const values = hours ? hoursTexts(hours) : null
            return (
              <Box
                component="li"
                key={row.employeeId}
                sx={{ py: 0.75, borderTop: 1, borderColor: 'divider' }}
              >
                <Typography
                  variant="body2"
                  sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}
                >
                  {employee?.displayName ?? `Mitarbeiter ${row.employeeId}`}
                  {employee && !employee.active && ' · ausgeschieden'}
                </Typography>
                {hours && values ? (
                  <Box
                    sx={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      columnGap: 2,
                      typography: 'caption',
                      color: 'text.secondary',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    <span>Plan {values.plan}</span>
                    <span>Soll {values.target}</span>
                    <span>Differenz {diffOrOpen(hours)}</span>
                    <span>Überstunden (geschätzt) {payText(hours.pay)}</span>
                  </Box>
                ) : (
                  <Typography variant="caption" color="text.secondary">
                    Keine Wochenwerte verfügbar.
                  </Typography>
                )}
              </Box>
            )
          })}
        </Box>
      )}
    </>
  )
}

/** Minijobs über der Grenze bzw. offen - als Hinweis über der Tabelle. */
function MinijobNotice({ overview }: { overview: HoursOverview }) {
  const t = overview.totals.month.minijob
  if (t.overCount === 0 && t.openCount === 0) return null
  const names = (rows: HoursOverviewRow[]) =>
    rows
      .map(
        (r) =>
          overview.employees.find((e) => e.id === r.employeeId)?.displayName
      )
      .filter(Boolean)
      .join(', ')
  const over = overview.rows.filter(
    (row) => row.month.minijob?.status === 'over'
  )
  const warnings = new Map<string, HoursOverviewRow[]>()
  for (const row of over) {
    const warning = minijobMonthWarning(row.minijobYearForecast)
    if (warning) warnings.set(warning, [...(warnings.get(warning) ?? []), row])
  }
  const overWithoutYearHint = over.filter(
    (row) => !minijobMonthWarning(row.minijobYearForecast)
  )
  const limit =
    t.limitCents === null ? 'nicht hinterlegt' : formatCents(t.limitCents)
  return (
    <Alert
      severity={t.overCount > 0 ? 'warning' : 'info'}
      data-testid="minijob-notice"
      sx={{ mt: 1.5 }}
      action={<InfoButton info="minijob" context={infoContext(overview)} />}
    >
      {overWithoutYearHint.length > 0 && (
        <Box component="span" sx={{ display: 'block' }}>
          Über der Minijob-Grenze ({limit} im Monat, geplanter Minijob-Verdienst
          des ganzen Monats): <strong>{names(overWithoutYearHint)}</strong>.
        </Box>
      )}
      {Array.from(warnings, ([warning, rows]) => (
        <Box key={warning} sx={{ display: 'block' }}>
          {warning} · <strong>{names(rows)}</strong>
        </Box>
      ))}
      {t.openCount > 0 && (
        <Box component="span" sx={{ display: 'block' }}>
          Minijob-Grenze offen für{' '}
          {names(
            overview.rows.filter(
              ({ month }) =>
                month.minijob && !['ok', 'over'].includes(month.minijob.status)
            )
          )}
          .
        </Box>
      )}
    </Alert>
  )
}

function FigureGroup({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <Box>
      <Typography
        variant="overline"
        color="text.secondary"
        component="h3"
        sx={{ display: 'block', lineHeight: 1.6, mb: 0.5 }}
      >
        {title}
      </Typography>
      {children}
    </Box>
  )
}

export function HoursOverviewSection({
  state,
  onRetry,
  onOpen,
}: {
  state: OverviewState
  onRetry: () => void
  onOpen: (employeeId: number) => void
}) {
  const overview = state.status === 'ok' ? state.value : null
  return (
    <PageSection
      title="Monatsübersicht"
      description="Geplante Stunden, geschätzte Überstundenbezahlung und Lohnkosten."
      disablePadding={overview !== null && overview.employees.length > 0}
      data-testid="hours-overview"
    >
      {state.status === 'loading' ? (
        <LoadingState label="Stunden werden geladen …" />
      ) : state.status === 'error' ? (
        <ErrorState message={state.message} onRetry={onRetry} />
      ) : overview && overview.employees.length === 0 ? (
        <Typography color="text.secondary">
          Keine Mitarbeiter in diesem Bereich.
        </Typography>
      ) : overview ? (
        <>
          <Box
            sx={{ px: { xs: 2, md: 3 }, pb: 2, display: 'grid', gap: 2 }}
            data-testid="hours-totals"
          >
            <FigureGroup
              title={`${periodLabel(overview, 'month')} · ${monthBasisText(
                overview.totals.month
              )}${
                overview.totals.month.phase === 'future'
                  ? ''
                  : ' · wird bezahlt'
              }`}
            >
              <KeyFigures
                variant="plain"
                dense
                items={monthFigures(overview)}
                aria-label="Summen des Monats"
              />
              <MinijobNotice overview={overview} />
            </FigureGroup>
            {overview.employees.map((employee) => {
              const forecast = overview.rows.find(
                (row) => row.employeeId === employee.id
              )?.minijobYearForecast
              return (
                forecast && (
                  <MinijobYearForecast
                    key={`${employee.id}-${forecast.year}`}
                    name={employee.displayName}
                    forecast={forecast}
                  />
                )
              )
            })}
            <HowItWorks context={infoContext(overview)} />
          </Box>
          <OverviewTable overview={overview} onOpen={onOpen} />
        </>
      ) : null}
    </PageSection>
  )
}

const PEOPLE_LABEL = 'Stunden und Lohn je Person'

const HOURS_COLUMNS = [
  { key: 'wage', label: 'Stundenlohn', width: '8%' },
  { key: 'plan', label: 'Plan', width: '6%' },
  { key: 'target', label: 'Soll', width: '6%' },
  { key: 'diff', label: 'Differenz', width: '7%' },
  { key: 'pay', label: 'Überstunden (geschätzt)', width: '11%' },
  { key: 'cost', label: 'Lohnkosten (geschätzt)', width: '11%' },
  { key: 'surcharges', label: 'Zuschläge (geschätzt)', width: '11%' },
  { key: 'benefits', label: 'Sachbezug', width: '12%' },
] as const

function OverviewTable({
  overview,
  onOpen,
}: {
  overview: HoursOverview
  onOpen: (employeeId: number) => void
}) {
  const wide = useContentWide(1024)
  const rows = new Map(overview.rows.map((row) => [row.employeeId, row]))
  const groups = groupByArea(overview.employees)
  const month = overview.totals.month
  const basis = monthBasisText(month)

  const people = (employees: Employee[]) =>
    employees.map((employee) => {
      const row = rows.get(employee.id)
      return (
        row && (
          <OverviewRow
            key={employee.id}
            employee={employee}
            row={row}
            wide={wide}
            basis={basis}
            onOpen={onOpen}
          />
        )
      )
    })

  if (!wide) {
    return (
      <Box aria-label={PEOPLE_LABEL} role="group">
        {groups.map((group) => (
          <Box key={group.area} sx={{ borderTop: 1, borderColor: 'divider' }}>
            <Typography
              component="h3"
              variant="subtitle2"
              sx={{ px: 2, py: 1 }}
            >
              {group.label} ({group.employees.length})
            </Typography>
            <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
              {people(group.employees)}
            </Box>
          </Box>
        ))}
      </Box>
    )
  }

  return (
    <TableContainer sx={{ borderTop: 1, borderColor: 'divider' }}>
      <Table
        size="small"
        aria-label={PEOPLE_LABEL}
        sx={{
          tableLayout: 'fixed',
          '& td, & th': { verticalAlign: 'top', px: 1 },
          '& td': { fontVariantNumeric: 'tabular-nums' },
        }}
      >
        <TableHead>
          <TableRow>
            <TableCell scope="col" sx={{ width: '16%' }}>
              Mitarbeiter
            </TableCell>
            {HOURS_COLUMNS.map(({ key, label, width }) => (
              <TableCell key={key} scope="col" align="right" sx={{ width }}>
                {label}
                {key !== 'wage' && (
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    display="block"
                  >
                    {key === 'surcharges'
                      ? 'Prognose · ganzer Monat'
                      : key === 'benefits'
                      ? 'Ganzer Monat'
                      : basis}
                  </Typography>
                )}
              </TableCell>
            ))}
            <TableCell scope="col" align="right">
              {month.phase === 'current' ? 'Ganzer Monat' : 'Minijob'}
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {groups.map((group) => (
            <React.Fragment key={group.area}>
              <AreaGroupRow
                label={group.label}
                count={group.employees.length}
                colSpan={HOURS_COLUMNS.length + 2}
              />
              {people(group.employees)}
            </React.Fragment>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  )
}

function OverviewRow({
  employee,
  row,
  wide,
  basis,
  onOpen,
}: {
  employee: Employee
  row: HoursOverviewRow
  wide: boolean
  basis: string
  onOpen: (employeeId: number) => void
}) {
  const name = (
    <ButtonBase
      onClick={() => onOpen(employee.id)}
      aria-label={`Stunden von ${employee.displayName}: Details`}
      data-testid={`hours-open-${employee.id}`}
      sx={{
        width: '100%',
        justifyContent: 'flex-start',
        gap: 1,
        borderRadius: 1,
        textAlign: 'left',
        typography: 'body2',
        fontWeight: 600,
        minHeight: 32,
        [TOUCH_MEDIA]: { minHeight: 44 },
        '&:hover, &:focus-visible': { color: 'primary.main' },
      }}
    >
      <ColorDot color={employee.color} />
      <Box
        component="span"
        sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}
      >
        {employee.displayName}
      </Box>
      <OpenIcon fontSize="small" aria-hidden sx={{ color: 'text.secondary' }} />
    </ButtonBase>
  )
  const { id } = employee
  const { month, hourlyWageCents } = row
  // Inhaber (unbezahlt, TASK-091): Stunden ja, Lohn und Soll nicht offen.
  const unpaid = !!row.unpaid
  const noTarget = unpaid ? '–' : 'Soll offen'
  const { contractChange } = month
  const changeChip = contractChange && (
    <Tooltip
      describeChild
      title={
        [
          contractChange.hours && 'Wochenstunden',
          contractChange.wage && 'Stundenlohn',
          contractChange.type && 'Beschäftigungsart',
        ]
          .filter(Boolean)
          .join(', ') +
        ` · ${contractChange.dates
          .map((date) => formatDateDe(date).slice(0, 6))
          .join(', ')}`
      }
    >
      <Chip
        component={Link}
        href={`${profileHref(id)}#vertragsstaende`}
        scroll={false}
        clickable
        size="small"
        variant="outlined"
        label={`Vertrag geändert ab ${formatDateDe(
          contractChange.dates[0]
        ).slice(0, 6)}`}
        sx={{ mb: 0.75, minHeight: 44 }}
      />
    </Tooltip>
  )
  const hours = hoursTexts(month)
  const credited = creditedDaysText(month)
  const { pay, full, wageCost } = month
  const mainCost = wageCost.toDate ?? wageCost.full
  const fullHours = hoursTexts(full)
  const fields: Record<(typeof HOURS_COLUMNS)[number]['key'], React.ReactNode> =
    {
      wage: (
        <span data-testid={`overview-wage-${id}`}>
          {unpaid
            ? UNPAID_TEXT
            : hourlyWageCents === null
            ? 'Stundenlohn offen'
            : formatWage(hourlyWageCents)}
        </span>
      ),
      plan: <span data-testid={`overview-month-${id}`}>{hours.plan}</span>,
      target: (
        <>
          <span>{month.targetMinutes === null ? noTarget : hours.target}</span>
          {credited && (
            <Typography
              variant="caption"
              color="text.secondary"
              display="block"
            >
              {credited}
            </Typography>
          )}
        </>
      ),
      diff: (
        <Box
          component="span"
          data-testid={`overview-diff-month-${id}`}
          data-sign={hours.sign ?? undefined}
          sx={{ fontWeight: 600 }}
        >
          {hours.diff ?? noTarget}
        </Box>
      ),
      pay: (
        <Box
          component="span"
          data-testid={`overview-pay-month-${id}`}
          data-status={pay.status}
          title={payFormula(pay) ?? undefined}
          sx={{ fontWeight: pay.status === 'ok' ? 600 : 400 }}
        >
          {payText(pay)}
          {pay.wageChangedInMonth && <MonthEndWageLabel />}
        </Box>
      ),
      surcharges: (
        <Box data-testid={`overview-surcharges-${id}`}>
          {surchargeTotal(month.surcharges)}
          {month.surcharges?.warnings.map(
            ({ code, date, shiftId, message }) => (
              <Typography
                key={`${code}-${shiftId}`}
                component="div"
                variant="caption"
                color="text.secondary"
              >
                {formatDateDe(date)} · {message}
              </Typography>
            )
          )}
        </Box>
      ),
      benefits: (
        <Box data-testid={`overview-benefits-${id}`}>
          <BenefitAmounts month={month} />
        </Box>
      ),
      cost: (
        <span data-testid={`overview-cost-${id}`}>
          {wageCostText(mainCost)}
        </span>
      ),
    }
  const wholeMonth = month.phase === 'current' && (
    <Box data-testid={`overview-full-${id}`}>
      <Box>Plan {fullHours.plan}</Box>
      <Box>Soll {fullHours.target}</Box>
      <Box>Lohnkosten (geschätzt) {wageCostText(wageCost.full)}</Box>
    </Box>
  )
  const minijob = month.minijob && (
    <MinijobLine
      check={month.minijob}
      employeeId={id}
      year={month.from.slice(0, 4)}
      forecast={row.minijobYearForecast}
    />
  )
  const testId = `overview-${id}`

  if (wide) {
    return (
      <TableRow hover data-testid={testId}>
        <TableCell component="th" scope="row">
          {name}
          {changeChip}
          <PeriodMinimumWageNotes period={month} />
        </TableCell>
        {HOURS_COLUMNS.map(({ key }) => (
          <TableCell key={key} align="right">
            {fields[key]}
          </TableCell>
        ))}
        <TableCell align="right">
          {wholeMonth}
          {minijob}
          {!wholeMonth && !minijob && '–'}
        </TableCell>
      </TableRow>
    )
  }

  return (
    <Box
      component="li"
      data-testid={testId}
      sx={{ px: 2, pb: 1.5, borderTop: 1, borderColor: 'divider' }}
    >
      {name}
      {changeChip}
      <PeriodMinimumWageNotes period={month} />
      <Box
        component="dl"
        sx={{
          m: 0,
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
          columnGap: 1.5,
          rowGap: 0.5,
          typography: 'body2',
          overflowWrap: 'anywhere',
          fontVariantNumeric: 'tabular-nums',
          '& dt': { color: 'text.secondary' },
          '& dd': { m: 0, textAlign: 'right' },
        }}
      >
        {HOURS_COLUMNS.map(({ key, label }) => (
          <React.Fragment key={key}>
            <dt>
              {label}
              {key === 'surcharges' && (
                <Box component="span" sx={{ display: 'block' }}>
                  {' '}
                  Prognose · ganzer Monat
                </Box>
              )}
              {key === 'benefits' && (
                <Typography variant="caption" display="block">
                  {' '}
                  Ganzer Monat
                </Typography>
              )}
              {(key === 'plan' || key === 'target' || key === 'cost') && (
                <Typography variant="caption" display="block">
                  {' '}
                  {basis}
                </Typography>
              )}
            </dt>
            <dd>{fields[key]}</dd>
          </React.Fragment>
        ))}
        {wholeMonth && (
          <>
            <dt>Ganzer Monat</dt>
            <dd>{wholeMonth}</dd>
          </>
        )}
        {minijob && (
          <>
            <dt>Minijob</dt>
            <dd>{minijob}</dd>
          </>
        )}
      </Box>
    </Box>
  )
}

function creditedDaysText(hours: PlannedHours): string | undefined {
  if (hours.targetMinutes === null || hours.creditedDays === 0) return undefined
  return `ohne ${formatDays(hours.creditedDays)} ${
    hours.creditedDays === 1 ? 'Tag' : 'Tage'
  } Urlaub/abwesend`
}

function MinijobLine({
  check,
  employeeId,
  year,
  forecast,
}: {
  check: MinijobCheck
  employeeId: number
  year?: string
  forecast?: HoursOverviewRow['minijobYearForecast']
}) {
  const over = check.status === 'over'
  return (
    <Typography
      variant="caption"
      display="block"
      data-testid={`overview-minijob-${employeeId}`}
      data-status={check.status}
      color={over ? 'warning.main' : 'text.secondary'}
      sx={{
        fontWeight: over ? 600 : 400,
      }}
    >
      {over && (
        <WarningIcon
          aria-hidden
          sx={{ fontSize: 14, mr: 0.5, verticalAlign: '-2px' }}
        />
      )}
      <span>{minijobText(check, year, forecast)}</span>
    </Typography>
  )
}

/**
 * Details einer Person: Stundenlohn, der Monat (bezahlt: bis heute, netto)
 * mit Lohnkosten und Minijob-Grenze, der ganze Monat und die Woche als
 * Richtwert. Den Stundenlohn pflegt der Inhaber im Profil.
 */
export function HoursDrawer({
  employee,
  state,
  onRetry,
  onClose,
  onBenefitSaved,
}: {
  employee: Employee | undefined
  state: OverviewState
  onRetry: () => void
  onClose: () => void
  onBenefitSaved?: () => void
}) {
  const theme = useTheme()
  const narrow = useMediaQuery(theme.breakpoints.down('sm'))
  const overview = state.status === 'ok' ? state.value : null
  const row = overview?.rows.find((r) => r.employeeId === employee?.id)
  return (
    <Drawer
      anchor={narrow ? 'bottom' : 'right'}
      open={employee !== undefined}
      onClose={onClose}
      PaperProps={{
        sx: {
          width: narrow ? '100%' : 440,
          maxHeight: narrow ? '90vh' : undefined,
        },
      }}
    >
      {employee && (
        <Box
          role="region"
          aria-label={`Stunden von ${employee.displayName}`}
          data-testid="hours-drawer"
          sx={{ p: { xs: 2, sm: 3 }, display: 'grid', gap: 2 }}
        >
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography
                variant="h6"
                component="h2"
                sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
              >
                <ColorDot color={employee.color} size={14} />
                {employee.displayName}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {[
                  AREA_LABELS[employee.area],
                  employee.employmentType
                    ? EMPLOYMENT_TYPE_LABELS[employee.employmentType]
                    : 'Beschäftigungsart offen',
                  employee.weeklyHours !== null
                    ? `${formatDays(employee.weeklyHours)} Std./Woche`
                    : isUnpaidEmploymentType(employee.employmentType)
                    ? null
                    : 'Wochenstunden offen',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Typography>
            </Box>
            <IconButton aria-label="Schließen" onClick={onClose} edge="end">
              <CloseIcon />
            </IconButton>
          </Box>

          {state.status === 'loading' ? (
            <LoadingState label="Stunden werden geladen …" />
          ) : state.status === 'error' ? (
            <ErrorState message={state.message} onRetry={onRetry} />
          ) : overview && row ? (
            <>
              <DrawerList>
                <DrawerRow
                  label="Stundenlohn (brutto)"
                  value={
                    row.unpaid ? UNPAID_TEXT : formatWage(row.hourlyWageCents)
                  }
                  testId="drawer-wage"
                />
              </DrawerList>

              <MonthDetails
                month={row.month}
                title={`Monat ${periodLabel(overview, 'month')}`}
                forecast={row.minijobYearForecast}
              />

              {onBenefitSaved && (
                <BenefitDetails
                  key={row.month.from}
                  month={row.month}
                  employeeId={employee.id}
                  onSaved={onBenefitSaved}
                />
              )}

              {overview.periods.week && row.week && (
                <>
                  <Box data-testid="drawer-week">
                    <Typography variant="subtitle2" component="h3">
                      Woche {periodLabel(overview, 'week')} · nur Richtwert
                      <InfoButton info="woche" />
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {rangeText(overview.periods.week)}
                      {spanningNote(overview)}
                    </Typography>
                    <PeriodMinimumWageNotes period={row.week} />
                    <PeriodDetails hours={row.week} />
                  </Box>
                  <FigureGroup
                    title={`${periodLabel(
                      overview,
                      'week'
                    )} · Summe im Bereich · Richtwert`}
                  >
                    <KeyFigures
                      variant="plain"
                      dense
                      columns={2}
                      items={weekFigures(overview)}
                      aria-label="Summen der Woche (Richtwert)"
                    />
                  </FigureGroup>
                </>
              )}

              <Typography variant="caption" color="text.secondary">
                Geschätzt nach Plan, keine Lohnabrechnung. Bezahlt wird der
                Monat: Minusstunden einer Woche gleichen Überstunden einer
                anderen im selben Monat aus; die Woche ist nur ein Richtwert.
                Kein Übertrag zwischen Monaten.
              </Typography>

              <Box>
                <Button
                  component={Link}
                  href={
                    !row.unpaid &&
                    row.hourlyWageCents === null &&
                    employee.wageComparison?.wageMode === 'grundlohn'
                      ? '/admin/dienstplan/mitarbeiter#grundlohn-und-stufen'
                      : profileHref(employee.id)
                  }
                  variant="outlined"
                >
                  {row.hourlyWageCents === null && !row.unpaid
                    ? employee.wageComparison?.wageMode === 'grundlohn'
                      ? 'Grundlohn hinterlegen'
                      : 'Stundenlohn im Profil eintragen'
                    : 'Zum Profil'}
                </Button>
              </Box>
            </>
          ) : (
            <Typography color="text.secondary">
              Für diese Person sind keine Stunden im Zeitraum verfügbar.
            </Typography>
          )}
        </Box>
      )}
    </Drawer>
  )
}

const BENEFIT_STATUS_TEXT = {
  none: '',
  free: 'steuer- und beitragsfrei',
  taxable: 'steuer- und beitragspflichtig',
  open: 'Steuerfreiheit offen',
  'no-config': 'Freigrenze fehlt',
  'no-exit': 'Austrittsdatum fehlt',
}

function BenefitAmounts({
  month,
  details = false,
}: {
  month: MonthHours
  details?: boolean
}) {
  if (!month.benefits) return <>–</>
  const { meal, benefit } = month.benefits
  const hasMeal =
    meal.amountCents !== 0 || month.benefitOverride?.mealCents === 0
  const hasVoucher =
    benefit.status !== 'none' || month.benefitOverride?.benefitCents === 0
  if (!hasMeal && !hasVoucher) return <>Kein Sachbezug</>
  const voucherLabel = benefit.kind
    ? BENEFIT_KIND_LABELS[benefit.kind]
    : 'Gutschein / Sachbezug'
  return (
    <>
      {hasMeal && (
        <Box>
          Verpflegung{' '}
          {meal.amountCents === null ? 'offen' : formatCents(meal.amountCents)}
          {details && meal.status === 'ok' && meal.amountCents !== 0 && (
            <Typography
              component="div"
              variant="caption"
              color="text.secondary"
            >
              steuer- und beitragspflichtig
            </Typography>
          )}
        </Box>
      )}
      {hasVoucher && (
        <Box>
          {voucherLabel}{' '}
          {benefit.amountCents === null
            ? 'offen'
            : formatCents(benefit.amountCents)}
          {benefit.status !== 'none' && (
            <Typography
              component="div"
              variant="caption"
              color="text.secondary"
            >
              {BENEFIT_STATUS_TEXT[benefit.status]}
            </Typography>
          )}
        </Box>
      )}
      {meal.message && (
        <Typography component="div" variant="caption" color="text.secondary">
          {meal.message}
        </Typography>
      )}
      {details &&
        benefit.warnings.map(({ code, message }) => (
          <Typography
            key={code}
            component="div"
            variant="caption"
            color="text.secondary"
          >
            {message}
          </Typography>
        ))}
    </>
  )
}

function BenefitDetails({
  month,
  employeeId,
  onSaved,
}: {
  month: MonthHours
  employeeId: number
  onSaved: () => void
}) {
  const [editing, setEditing] = React.useState(false)
  return (
    <Box>
      <Typography variant="subtitle2" component="h3">
        Sachbezug <InfoButton info="sachbezug" />
      </Typography>
      <BenefitAmounts month={month} details />
      <Button
        sx={{ minHeight: 44, '@media print': { display: 'none' } }}
        onClick={() => setEditing(true)}
      >
        Monatsabweichung {month.benefitOverride ? 'bearbeiten' : 'eintragen'}
      </Button>
      {editing && (
        <BenefitOverrideDialog
          employeeId={employeeId}
          month={month.from}
          current={month.benefitOverride ?? null}
          onClose={() => setEditing(false)}
          onDone={() => {
            setEditing(false)
            onSaved()
          }}
        />
      )}
    </Box>
  )
}

function surchargeTotal(surcharges: MonthHours['surcharges']) {
  if (!surcharges) return 'offen'
  if (surcharges.contractStatus === 'no-profile') return 'offen · Profil fehlt'
  if (surcharges.contractStatus === 'no-wage')
    return 'offen · Stundenlohn fehlt'
  return surcharges.contractualCents === null
    ? 'offen'
    : formatCents(surcharges.contractualCents)
}

function SurchargeDetails({ month }: { month: MonthHours }) {
  const surcharge = month.surcharges
  if (!surcharge) return null
  const amounts = [
    ['Steuerfrei', surcharge.taxFreeCents],
    ['Beitragsfrei', surcharge.svFreeCents],
    ['Steuerpflichtig', surcharge.taxableCents],
    ['Beitragspflichtig', surcharge.svLiableCents],
  ] as const
  return (
    <>
      <Typography
        variant="caption"
        component="h4"
        sx={{ mt: 1.5, fontWeight: 600 }}
      >
        Zuschläge (geschätzt) · Prognose für den ganzen Monat
      </Typography>
      <DrawerList>
        <DrawerRow label="Vertraglich" value={surchargeTotal(surcharge)} />
        {amounts.map(([label, cents]) => (
          <DrawerRow
            key={label}
            label={label}
            value={cents === null ? 'offen' : formatCents(cents)}
          />
        ))}
      </DrawerList>
      {surcharge.taxStatus === 'no-config' && (
        <Typography variant="caption" component="div">
          Steuer- und Beitragsparameter für {month.from.slice(0, 4)} fehlen.
        </Typography>
      )}
      {surcharge.hourlyOnly && (
        <Typography variant="caption" component="div">
          Bei fehlenden Wochenstunden basiert der Zuschlag allein auf dem
          Stundensatz.
        </Typography>
      )}
      {surcharge.warnings.map(({ code, date, shiftId, message }) => (
        <Typography
          key={`${code}-${shiftId}`}
          variant="caption"
          component="div"
          color="text.secondary"
        >
          {formatDateDe(date)} · {message}
        </Typography>
      ))}
    </>
  )
}

/**
 * Der Monat einer Person in Details: der gewertete Zeitraum (bis heute bzw.
 * ganzer Monat) mit Überstunden, der ganze Monat, Lohnkosten, Minijob.
 */
export function MonthDetails({
  month,
  title,
  forecast,
}: {
  month: MonthHours
  title: string
  forecast?: HoursOverviewRow['minijobYearForecast']
}) {
  const current = month.phase === 'current'
  return (
    <Box data-testid="drawer-month">
      <Typography variant="subtitle2" component="h3">
        {title} · {monthBasisText(month)}
        <InfoButton info="verrechnung" />
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {rangeText(month)}
        {month.phase === 'future'
          ? ' - noch keine Überstunden'
          : ' - wird bezahlt (netto im Monat)'}
      </Typography>
      <PeriodDetails hours={month} />
      <SurchargeDetails month={month} />
      {current && (
        <>
          <Typography
            variant="caption"
            color="text.secondary"
            component="h4"
            sx={{ display: 'block', mt: 1.5, fontWeight: 600 }}
          >
            Ganzer Monat (geplant) · {rangeText(month.full)}
          </Typography>
          <DrawerList>
            <DrawerRow
              label="Plan / Soll"
              value={`${hoursTexts(month.full).plan} / ${
                hoursTexts(month.full).target
              }`}
              hint={creditedDaysText(month.full)}
              testId="drawer-full"
            />
            <DrawerRow
              label="Differenz (Plan − Soll)"
              value={diffOrOpen(month.full)}
            />
          </DrawerList>
        </>
      )}
      <Typography
        variant="caption"
        color="text.secondary"
        component="h4"
        sx={{ display: 'block', mt: 1.5, fontWeight: 600 }}
      >
        Lohnkosten (geschätzt, ohne Zuschläge)
        <InfoButton info="lohnkosten" />
      </Typography>
      <PeriodMinimumWageNotes period={month} />
      <DrawerList>
        {month.wageCost.toDate && current && (
          <DrawerRow
            label={monthBasisText(month)}
            hint={wageCostFormula(month.wageCost.toDate) ?? undefined}
            value={wageCostText(month.wageCost.toDate)}
            testId="drawer-cost"
          />
        )}
        <DrawerRow
          label={current ? 'ganzer Monat' : monthBasisText(month)}
          hint={wageCostFormula(month.wageCost.full) ?? undefined}
          value={wageCostText(month.wageCost.full)}
          testId={current ? 'drawer-cost-full' : 'drawer-cost'}
        />
        {month.wageCost.full.monthlyAllowanceCents !== undefined && (
          <DrawerRow
            label="Verantwortungszulage · ganzer Monat"
            value={
              month.wageCost.full.monthlyAllowanceCents === null
                ? 'offen'
                : formatCents(month.wageCost.full.monthlyAllowanceCents)
            }
          />
        )}
      </DrawerList>
      {month.minijob && (
        <DrawerList>
          <DrawerRow
            label={withInfo('Minijob-Grenze', 'minijob', {
              minijobLimitCents: month.minijob.limitCents,
              year: month.from.slice(0, 4),
            })}
            hint="geplanter Minijob-Verdienst des ganzen Monats"
            value={minijobText(month.minijob, month.from.slice(0, 4), forecast)}
            tone={month.minijob.status === 'over' ? 'warning' : undefined}
            testId="drawer-minijob"
          />
        </DrawerList>
      )}
    </Box>
  )
}

function PeriodDetails({ hours }: { hours: PeriodHours }) {
  const t = hoursTexts(hours)
  const pay = hours.pay
  return (
    <DrawerList>
      <DrawerRow
        label="Plan"
        hint={`${hours.shiftCount} ${
          hours.shiftCount === 1 ? 'Schicht' : 'Schichten'
        }`}
        value={t.plan}
      />
      <DrawerRow
        label="Soll"
        hint={
          hours.targetMinutes === null
            ? 'keine Wochenstunden erfasst'
            : creditedDaysText(hours) ??
              `${formatDays(hours.targetDays)} Öffnungstage`
        }
        value={t.target}
      />
      <DrawerRow label="Differenz (Plan − Soll)" value={diffOrOpen(hours)} />
      <DrawerRow
        label={
          <>
            {withInfo('Überstunden-Bezahlung (geschätzt)', 'schaetzung')}
            {pay.wageChangedInMonth && <MonthEndWageLabel />}
          </>
        }
        hint={
          payFormula(pay) ??
          (pay.status === 'no-wage' && pay.overtimeMinutes !== null
            ? `${formatMinutes(
                pay.overtimeMinutes
              )} Überstunden, Stundenlohn fehlt`
            : undefined)
        }
        value={payText(pay)}
        testId="drawer-pay"
      />
    </DrawerList>
  )
}

function DrawerList({ children }: { children: React.ReactNode }) {
  return (
    <Box
      component="dl"
      sx={{
        m: 0,
        mt: 0.5,
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) auto',
        columnGap: 2,
        '& > dt, & > dd': { py: 0.75, borderBottom: 1, borderColor: 'divider' },
        '& > dt:nth-last-of-type(1), & > dd:nth-last-of-type(1)': {
          borderBottom: 0,
        },
      }}
    >
      {children}
    </Box>
  )
}

function DrawerRow({
  label,
  value,
  hint,
  testId,
  tone,
}: {
  label: React.ReactNode
  value: string
  hint?: string
  testId?: string
  tone?: 'warning'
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
        data-testid={testId}
        color={tone === 'warning' ? 'warning.main' : undefined}
        sx={{
          m: 0,
          textAlign: 'right',
          fontVariantNumeric: 'tabular-nums',
          maxWidth: 220,
        }}
      >
        {value}
      </Typography>
    </>
  )
}
