/**
 * Client für Dienstplan und Urlaub (TASK-042, nach dem Pilot) - `/api/dienstplan`
 * der echten API, nur `inhaber` aus einer persönlichen Sitzung.
 *
 *   GET    /api/dienstplan?from&to                 Kalender (Mitarbeiter, Schichten, Abwesenheiten, days[])
 *   GET    /api/dienstplan/employees               alle Mitarbeiter (auch ausgeschiedene)
 *   POST   /api/dienstplan/employees               anlegen
 *   GET    /api/dienstplan/employees/:id?year      Profil mit Urlaubskonto
 *   PATCH  /api/dienstplan/employees/:id           ändern, `active: false` = ausscheiden
 *   GET    /api/dienstplan/employees/:id/entitlements
 *   PUT    /api/dienstplan/employees/:id/entitlements/:year
 *   GET/POST/PATCH/DELETE /api/dienstplan/shift-templates
 *   GET/POST/PATCH/DELETE /api/dienstplan/shifts
 *   GET/POST/PATCH/DELETE /api/dienstplan/absences
 *   GET    /api/dienstplan/balance?year[&employeeId]
 *   GET    /api/dienstplan/hours?week|month[&area]   Stunden und geschätzte Überstundenbezahlung
 *   GET    /api/dienstplan/zeiterfassung/status      Stand der Lesekopie der Zeiterfassung (TASK-073)
 *   GET    /api/dienstplan/zeiterfassung/anwesend    „Wer ist da“ aus der Zeiterfassung (TASK-090)
 *
 * Feiertage, Ruhetag, Urlaubstage und Salden kommen über die API
 * (`docs/api/dienstplan.md`). Für lokale Vorschauen nutzt die Verwaltung
 * denselben Rechenkern wie die API.
 */

import { apiClient } from '@bakery/shared/data-access'

type ContractTerms = Pick<
  EmployeeContract,
  'employmentType' | 'weeklyHours' | 'hourlyWageCents'
>

// eslint-disable-next-line @typescript-eslint/no-var-requires, @nx/enforce-module-boundaries
const core = require('../../../bakery-api/src/services/vacation.core') as {
  contractAt: (
    contracts: readonly EmployeeContract[],
    date: string
  ) => EmployeeContract | null
  taxProfileAt: (
    profiles: readonly EmployeeTaxProfile[],
    date: string
  ) => EmployeeTaxProfile | null
  validFromWithinEmployment: (
    date: string,
    entry: string | null,
    exit: string | null
  ) => boolean
  changedContractFields: (
    current: ContractTerms | null,
    fields: Partial<ContractTerms>
  ) => Partial<ContractTerms>
  checkShiftTimes: (
    startTime: string,
    endTime: string,
    breakMinutes: number
  ) => { ok: boolean }
  breakWarning: (shift: ShiftTimes) => BreakWarning | null
  shiftEndsNextDay: (
    times: Pick<ShiftTimes, 'startTime' | 'endTime'>
  ) => boolean
}

export const {
  contractAt,
  changedContractFields,
  taxProfileAt,
  validFromWithinEmployment,
} = core

export function previewBreakWarning(shift: ShiftTimes): BreakWarning | null {
  const { startTime, endTime, breakMinutes } = shift
  return core.checkShiftTimes(startTime, endTime, breakMinutes).ok
    ? core.breakWarning(shift)
    : null
}

const BASE = '/api/dienstplan'

// ---------------------------------------------------------------- Typen

export const AREAS = ['verkauf', 'backstube', 'fahrer', 'buero'] as const
export type Area = (typeof AREAS)[number]

/**
 * Wie `EMPLOYMENT_TYPES` in `vacation.core.js` (Spec prüft). `mitinhaber` =
 * „Inhaber (unbezahlt)“ (TASK-091): Gesellschafter ohne Lohn - nicht die
 * Benutzerrolle `inhaber`.
 */
export const EMPLOYMENT_TYPES = [
  'vollzeit',
  'teilzeit',
  'midijob',
  'minijob',
  'aushilfe',
  'mitinhaber',
] as const
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number]

/** Beschäftigungsart ohne Lohn (`UNPAID_EMPLOYMENT_TYPES` in `lohn.core.js`). */
export const UNPAID_EMPLOYMENT_TYPE: EmploymentType = 'mitinhaber'

export function isUnpaidEmploymentType(
  type: EmploymentType | string | null | undefined
): boolean {
  return type === UNPAID_EMPLOYMENT_TYPE
}

/** Beschriftung, wo sonst Lohn, Kosten oder Überstundenbezahlung stünden. */
export const UNPAID_TEXT = 'unbezahlt (Inhaber)'

export const ABSENCE_TYPES = ['urlaub', 'frei', 'abwesend'] as const
export type AbsenceType = (typeof ABSENCE_TYPES)[number]

export const ABSENCE_STATUSES = ['geplant', 'genehmigt'] as const
export type AbsenceStatus = (typeof ABSENCE_STATUSES)[number]

export type WageMode = 'grundlohn' | 'individuell'

export interface MinimumWageCheck {
  /** `unpaid`: Inhaber (unbezahlt) - keine Prüfung. */
  status: 'ok' | 'below' | 'no-wage' | 'no-config' | 'unpaid'
  limitCents: number | null
  warning: DienstplanWarning | null
}

export interface WageComparison {
  hourlyRateCents: number | null
  differenceCents: number | null
  wageMode: WageMode | null
  responsibilityLevelId: number | null
  minimumWage: MinimumWageCheck
}

export interface WageRateInput {
  validFrom: string
  hourlyCents: number
}

export interface WageRate extends WageRateInput {
  id: number
  minimumWage: MinimumWageCheck
}

export interface ResponsibilityRateInput {
  validFrom: string
  centsPerHour: number | null
  centsPerMonth: number | null
}

export interface ResponsibilityRate extends ResponsibilityRateInput {
  id: number
  responsibilityLevelId: number
}

export interface ResponsibilityLevel {
  id: number
  name: string
  versions: ResponsibilityRate[]
}

export interface Employee {
  id: number
  displayName: string
  area: Area
  /** `#RRGGBB` für den Kalender, `null` = keine. */
  color: string | null
  employmentType: EmploymentType | null
  weeklyHours: number | null
  /**
   * Bruttostundenlohn in Cent, `null` = nicht erfasst („Stundenlohn offen“).
   * Nur für die geschätzte Überstundenbezahlung; nur der Inhaber sieht ihn.
   */
  hourlyWageCents: number | null
  wageComparison?: WageComparison
  contractValidFrom: string | null
  entryDate: string | null
  exitDate: string | null
  active: boolean
  /** Optionaler Verweis auf einen Login (`/api/users`). */
  userId: number | null
  note: string | null
  createdAt: string
  updatedAt: string
}

/** Felder für Anlegen und Ändern; `null` leert ein optionales Feld. */
export interface EmployeeInput {
  displayName?: string
  area?: Area
  color?: string | null
  employmentType?: EmploymentType | null
  weeklyHours?: number | null
  hourlyWageCents?: number | null
  entryDate?: string | null
  exitDate?: string | null
  userId?: number | null
  note?: string | null
  active?: boolean
}

export interface EmployeeUpdate extends EmployeeInput {
  validFrom?: string
  correction?: boolean
}

export const SURCHARGE_KIND_LABELS = {
  nacht: 'Nacht',
  nacht_0_4: 'Nacht 0–4 Uhr',
  sonntag: 'Sonntag',
  feiertag: 'Feiertag',
  feiertag_hoch: 'Besonderer Feiertag',
}

export type SurchargeKind = keyof typeof SURCHARGE_KIND_LABELS

export interface SurchargeRuleInput {
  kind: SurchargeKind
  fromTime: string | null
  toTime: string | null
  percent: number
  validFrom: string
  requiresStartBeforeMidnight: boolean
}

export interface SurchargeProfile {
  id: number
  name: string
  rules: (SurchargeRuleInput & { id: number })[]
}

export interface SurchargeProposal {
  validFrom: string
  status: 'ok' | 'no-config'
  rules: SurchargeRuleInput[] | null
}

type SurchargeBuckets = Record<
  | 'estg_night_25'
  | 'estg_night_40'
  | 'estg_sunday_50'
  | 'estg_holiday_125'
  | 'estg_holiday_150'
  | 'arbzg_night',
  number | null
>

export interface MonthSurcharges {
  projected: true
  contractStatus: 'ok' | 'no-profile' | 'no-wage'
  taxStatus: MonthSurcharges['contractStatus'] | 'no-config'
  hourlyOnly: boolean
  contractualCents: number | null
  taxFreeCents: number | null
  svFreeCents: number | null
  taxableCents: number | null
  svLiableCents: number | null
  minutes: SurchargeBuckets
  ruleMinutes: Record<SurchargeKind, number | null>
  warnings: (DienstplanWarning & { date: string; shiftId: number })[]
}

export interface Meals {
  breakfast: boolean
  lunch: boolean
  dinner: boolean
}

export const MEAL_LABELS: Record<keyof Meals, string> = {
  breakfast: 'Frühstück',
  lunch: 'Mittagessen',
  dinner: 'Abendessen',
}

export const BENEFIT_KIND_LABELS = {
  gutschein: 'Gutschein',
  sonstiges: 'Sonstiger Sachbezug',
} as const

export type BenefitKind = keyof typeof BENEFIT_KIND_LABELS

export interface BenefitOverride {
  mealCents: number | null
  benefitCents: number | null
}

interface BenefitComponents {
  grossCents: number | null
  taxableCents: number | null
  svLiableCents: number | null
  minijobCents: number | null
  payoutDeductionCents: number | null
}

export interface MonthBenefits {
  minijobVoucher: boolean | null
  meal: BenefitComponents & {
    status: 'ok' | 'no-config' | 'unsupported' | 'no-exit'
    amountCents: number | null
    message?: string
  }
  benefit: BenefitComponents & {
    status: 'none' | 'free' | 'taxable' | 'open' | 'no-config' | 'no-exit'
    kind: BenefitKind | null
    amountCents: number | null
    limitCents: number | null
    variants?: { ifFree: BenefitComponents; ifTaxable: BenefitComponents }
    warnings: DienstplanWarning[]
  }
}

export interface TaxProfileFields {
  taxClass: number | null
  factor: number | null
  childAllowances: number | null
  churchTax: boolean | null
  healthInsurance: 'gesetzlich' | 'privat' | null
  kvAdditionalRate: number | null
  pvChildless: boolean | null
  pvChildrenUnder25: number | null
  rvExemptMinijob: boolean | null
  minijobFlatTax: boolean | null
  monthlyAllowanceCents: number | null
  otherMinijobCents: number | null
}

export interface EmployeeTaxProfile extends TaxProfileFields {
  employeeId: number
  validFrom: string
}

// eslint-disable-next-line @typescript-eslint/no-var-requires, @nx/enforce-module-boundaries
export const { checkTaxProfile } =
  require('../../../bakery-api/src/services/lohn-steuermerkmale.core') as {
    checkTaxProfile: (
      input: TaxProfileFields
    ) => { field: keyof TaxProfileFields | null; message: string } | null
  }

export interface ContractInput {
  validFrom: string
  employmentType?: EmploymentType | null
  weeklyHours?: number | null
  hourlyWageCents?: number | null
  employmentConfirmed?: boolean
  wageMode?: WageMode
  responsibilityLevelId?: number | null
  surchargeProfileId?: number | null
  meals?: Meals | null
  benefitCents?: number | null
  benefitKind?: BenefitKind | null
  benefitConfirmed?: boolean
}

export interface EmployeeContract
  extends Required<
    Omit<
      ContractInput,
      'meals' | 'benefitCents' | 'benefitKind' | 'benefitConfirmed'
    >
  > {
  id: number
  employeeId: number
  validTo: string | null
  current: boolean
  minimumWage?: MinimumWageCheck
  meals?: Meals
  benefitCents?: number | null
  benefitKind?: BenefitKind | null
  benefitConfirmed?: boolean
  benefitWarnings?: DienstplanWarning[]
}

/** Anspruch eines Jahres; `null` = „offen“ (nicht erfasst), nie 0. */
export interface Entitlement {
  employeeId: number
  year: number
  entitlementDays: number | null
  carryoverDays: number | null
}

/**
 * Urlaubskonto eines Jahres (`vacationBalance` in `vacation.core.js`).
 * `no-config`: kein Anspruch erfasst - `entitlement` und die Reste sind
 * `null` („offen“). `not-employed`: im Jahr nicht beschäftigt. `unpaid`:
 * das ganze Jahr Inhaber (unbezahlt) - kein Urlaubsanspruch (TASK-091).
 */
export interface VacationBalance {
  employeeId: number
  status: 'ok' | 'no-config' | 'not-employed' | 'unpaid'
  year: number
  /** Voller Jahresanspruch, wie erfasst. */
  entitlementDays: number | null
  carryoverDays: number | null
  carryoverDeadline: string
  approvedDays: number
  plannedDays: number
  /** Anspruch im Jahr, anteilig bei Ein-/Austritt. */
  entitlement: number | null
  months: number | null
  fullYear: boolean | null
  carryoverUsed: number | null
  carryoverExpired: number | null
  carryoverOpen: number | null
  remainingDays: number | null
  remainingAfterPlannedDays: number | null
}

export interface BalanceListEntry extends VacationBalance {
  displayName: string
  area: Area
  active: boolean
}

export interface ShiftTemplate {
  id: number
  name: string
  startTime: string
  endTime: string
  breakMinutes: number
}

type ShiftTimes = Pick<ShiftTemplate, 'startTime' | 'endTime' | 'breakMinutes'>

export interface Shift {
  id: number
  employeeId: number
  date: string
  startTime: string
  endTime: string
  breakMinutes: number
  /** Arbeitszeit ohne Pause (von der API gerechnet). */
  minutes: number
  breakWarning: BreakWarning | null
  /** Ende vor Beginn = Ende am Folgetag (TASK-075, von der API gerechnet). */
  endsNextDay: boolean
  /** Datum, an dem die Schicht endet (Folgetag bei `endsNextDay`). */
  endDate: string
  note: string | null
}

export interface ShiftInput {
  employeeId?: number
  date?: string
  startTime?: string
  endTime?: string
  breakMinutes?: number
  templateId?: number
  note?: string | null
}

export type RepeatPatternRow = ShiftTimes & {
  employeeId: number
  weekdays: number[]
}

export type RepeatShiftInput = { from: string; to: string } & (
  | { pattern: RepeatPatternRow[] }
  | { sourceWeek: string; area?: Area; employeeIds?: number[] }
)

type RepeatShift = Omit<Shift, 'id' | 'note'>

export interface RepeatShiftResult {
  batchId: number | null
  create: (RepeatShift & Partial<Pick<Shift, 'id' | 'note'>>)[]
  skipped: (ShiftTimes & {
    date: string
    employeeId: number
    reasonDate: string
  } & (
      | { reason: 'geschlossen' | 'sondertag'; detail: string }
      | { reason: 'abwesend'; halfDay: boolean }
      | { reason: 'nicht_beschaeftigt' }
    ))[]
  conflicts: (ShiftTimes & {
    date: string
    employeeId: number
    existingShiftId: number
    existingShiftDate: string
    existingShiftTimes: string
  })[]
}

export interface ShiftBatch {
  id: number
  from: string
  to: string
  count: number
  remainingCount: number
  undone: boolean
}

export interface ShiftBatchUndo {
  id: number
  deletedCount: number
  kept: (RepeatShift & { id: number; displayName: string | null })[]
}

export interface Absence {
  id: number
  employeeId: number
  type: AbsenceType
  status: AbsenceStatus
  startDate: string
  endDate: string
  halfDay: boolean
  /** Urlaubstage, die der Zeitraum kostet (Öffnungstage, von der API gerechnet). */
  days: number
  note: string | null
}

export interface AbsenceInput {
  employeeId?: number
  type?: AbsenceType
  status?: AbsenceStatus
  startDate?: string
  endDate?: string
  halfDay?: boolean
  note?: string | null
}

export interface ClosedWeekdays {
  /** ISO-Wochentage (1 = Montag … 7 = Sonntag). */
  weekdays: number[]
  source: 'config' | 'default'
}

/** Öffnungszeit eines Tages (`opening-hours.core.js`), `HH:MM`. */
export interface OpeningHours {
  opens: string
  closes: string
}

/** Abschnitt der Öffnungszeit mit denselben Personen im Verkauf. */
export interface BesetzungSegment {
  from: string
  to: string
  /** Personen im Verkauf in diesem Abschnitt; leer = unbesetzt. */
  employeeIds: number[]
}

export interface BreakCover {
  employeeId: number
  breakMinutes: number
  /** Frühester und spätester Pausenbeginn, null bei leerem Fenster. */
  window: { from: string; to: string } | null
  covered: boolean
  coveredBy: { employeeId: number; from: string; to: string }[]
  outsideOpeningHours: boolean
}

/**
 * Besetzung des Verkaufs über die Öffnungszeit (`verkaufCoverage` in
 * `vacation.core.js`): `segments` lückenlos von `opens` bis `closes`,
 * `gaps` die unbesetzten Abschnitte, `breakCover` die mögliche
 * Pausenabdeckung. `covered` berücksichtigt beides.
 */
export interface Besetzung {
  opens: string
  closes: string
  segments: BesetzungSegment[]
  gaps: { from: string; to: string }[]
  breakCover: BreakCover[]
  covered: boolean
}

export interface CalendarDay {
  date: string
  weekday: number
  holidayName: string | null
  restDay: boolean
  closed: boolean
  /** 1, 0,5 (24./31.12.) oder 0 (geschlossen). */
  weight: number
  halfDayName: string | null
  /**
   * Öffnungszeit; `null` an geschlossenen Tagen - und an einem offenen Tag
   * ohne hinterlegte Zeit (z. B. Ruhetag laut Finanz-Config geändert).
   */
  openingHours: OpeningHours | null
  /**
   * Tagestyp aus dem Kalender der Bäckerei (`kalender.core.js`, Z14 -
   * derselbe wie Backzettel und Rest am Abend); ohne Kalender Ruhetag,
   * Feiertag (`geschlossen`) oder `normal`.
   */
  kind?:
    | 'normal'
    | 'ruhetag'
    | 'geschlossen'
    | 'wie-sonntag'
    | 'sonderoeffnung'
    | 'teigtag'
  /** Kurzer Text des Tagestyps („Sonderöffnung (wie Samstag)“), `null` am normalen Tag. */
  kindLabel?: string | null
  /** Notiz des Kalenders oder Name des Feiertags. */
  kindDetail?: string | null
  /** Ob ein Kalender galt: `ok` | `missing` | `year-missing`. */
  calendar?: 'ok' | 'missing' | 'year-missing'
  verkaufBesetzt: number
  /** `null`, wenn der Tag keine Öffnungszeit hat. */
  besetzung: Besetzung | null
}

/**
 * Geplante Stunden einer Person im Zeitraum neben dem Soll
 * (`plannedHours` in `vacation.core.js`). Minuten. `no-target`: keine
 * Wochenstunden erfasst - Soll und Differenz `null` („offen“), nie 0.
 */
export interface PlannedHours {
  employeeId: number
  from: string
  to: string
  weeklyHours: number | null
  plannedMinutes: number
  shiftCount: number
  targetMinutes: number | null
  /** Plan − Soll. */
  diffMinutes: number | null
  /** Öffnungstage, die ins Soll eingehen. */
  targetDays: number
  /** Öffnungstage, die Urlaub/abwesend vom Soll abziehen. */
  creditedDays: number
  status: 'ok' | 'no-target'
  /** Der ganze Zeitraum als Inhaber (unbezahlt). */
  unpaid?: boolean
  /**
   * Wechsel zu oder von „Inhaber (unbezahlt)“ im Zeitraum: Soll und
   * Differenz gelten nur für diesen bezahlten Teil, Plan für alle Stunden.
   */
  paidPeriod?: { from: string; to: string; plannedMinutes: number }
}

/**
 * Geschätzte Bezahlung der Überstunden (`overtimePay` in
 * `vacation.core.js`): Überstunden (Plan über Soll) × Stundenlohn, ohne
 * Zuschläge. `no-target`: kein Soll; `no-overtime`: Plan ≤ Soll (0 €);
 * `no-wage`: Überstunden ohne Stundenlohn - Betrag `null`, nie 0 €;
 * `future`: der Monat hat noch nicht begonnen - noch keine Überstunden;
 * `unpaid`: Inhaber (unbezahlt) - keine Überstundenbezahlung, 0 €.
 */
export interface OvertimePay {
  status: 'ok' | 'no-target' | 'no-overtime' | 'no-wage' | 'future' | 'unpaid'
  overtimeMinutes: number | null
  hourlyWageCents: number | null
  amountCents: number | null
  wageChangedInMonth?: boolean
}

/** Stunden eines Zeitraums mit der geschätzten Überstundenbezahlung. */
export interface PeriodHours extends PlannedHours {
  minimumWageConfigured?: boolean
  minimumWageWarnings?: (DienstplanWarning & { date: string })[]
  pay: OvertimePay
}

/** Summen eines Zeitraums (`hoursOverview`); `null` = offen, nie 0. */
export interface HoursTotals {
  plannedMinutes: number
  targetMinutes: number | null
  overtimeMinutes: number | null
  /** Summe nur der Personen mit Stundenlohn. */
  amountCents: number | null
  estimatedCount: number
  /** Personen mit Überstunden, aber ohne Stundenlohn. */
  missingWageCount: number
  noTargetCount: number
}

/** Wo der Monat zu heute liegt (`monthPhase` in `vacation.core.js`). */
export type MonthPhase = 'past' | 'current' | 'future'

/**
 * Geschätzte Lohnkosten = Plan × Stundenlohn (`wageCost`). `no-wage`:
 * Stunden geplant, Stundenlohn offen - Betrag `null`, nie 0 €. `unpaid`:
 * Inhaber (unbezahlt) - 0 €.
 */
export interface WageCost {
  monthlyAllowanceCents?: number | null
  status: 'ok' | 'no-wage' | 'unpaid'
  plannedMinutes: number
  hourlyWageCents: number | null
  amountCents: number | null
}

/**
 * Minijob-Grenze des Monats (`minijobCheck`): geplante Lohnkosten des ganzen
 * Monats einschließlich beitragspflichtiger Zuschläge gegen die Monatsgrenze.
 */
interface MinijobAmounts {
  limitCents: number | null
  plannedCostCents: number | null
  otherMinijobCents: number | null
  totalCents: number | null
  overCents: number | null
  remainingCents: number | null
}

type MinijobVariant = MinijobAmounts & { totalCents: number }

export interface MinijobCheck extends MinijobAmounts {
  status:
    | 'ok'
    | 'over'
    | 'no-wage'
    | 'no-exit'
    | 'no-limit'
    | 'no-surcharges'
    | 'open-benefit'
  variants?: { ifFree: MinijobVariant; ifTaxable: MinijobVariant }
}

export interface MinijobYearForecast {
  year: number
  totalCents: number | null
  limitCents: number | null
  overLimit: boolean | null
  monthsOver: number
  otherMinijobTotalCents: number | null
  months: {
    month: string
    source: 'ist-plan' | 'plan' | 'vertrag'
    earningsCents: number | null
    otherMinijobCents: number | null
    status: 'ok' | 'over' | 'offen' | 'no-config'
    openReason?: 'no-contract' | 'no-shifts'
  }[]
}

/**
 * Ein Kalendermonat einer Person (`monthHours`): die Felder gelten für den
 * gewerteten Zeitraum - im laufenden Monat bis heute (`asOf`), sonst der
 * ganze Monat; `full` ist immer der ganze Monat. Künftiger Monat: noch
 * keine Überstunden (`pay.status: 'future'`).
 */
export interface MonthHours extends PeriodHours {
  phase: MonthPhase
  asOf: string | null
  full: PlannedHours
  wageCost: { toDate: WageCost | null; full: WageCost }
  surcharges?: MonthSurcharges
  benefits?: MonthBenefits
  benefitOverride?: BenefitOverride | null
  /** Nur bei Minijob, sonst `null`. */
  minijob: MinijobCheck | null
  contractChange: {
    hours: boolean
    wage: boolean
    type: boolean
    dates: string[]
  } | null
}

/** Summe geschätzter Lohnkosten: nur bekannte Löhne; `null` = offen. */
export interface WageCostTotals {
  amountCents: number | null
  /** Personen mit geplanten Stunden, aber ohne Stundenlohn. */
  missingWageCount: number
}

/** Summen des Monats: wie `HoursTotals` (gewerteter Zeitraum) und mehr. */
export interface MonthTotals extends HoursTotals {
  phase: MonthPhase
  asOf: string | null
  full: {
    plannedMinutes: number
    targetMinutes: number | null
    noTargetCount: number
  }
  wageCost: { toDate: WageCostTotals | null; full: WageCostTotals }
  minijob: {
    count: number
    overCount: number
    openCount: number
    limitCents: number | null
  }
}

export interface HoursOverviewRow {
  employeeId: number
  hourlyWageCents: number | null
  /** Am Stichtag Inhaber (unbezahlt) - Lohnspalten „unbezahlt (Inhaber)“. */
  unpaid?: boolean
  /** Die Woche - nur ein Richtwert; bezahlt wird der Monat. */
  week?: PeriodHours
  month: MonthHours
  minijobYearForecast?: MinijobYearForecast | null
}

/**
 * `GET /api/dienstplan/hours`: Woche (bei `week`) und Monat - bei `week` der
 * Monat ihres Donnerstags (wie die Kalenderwoche).
 */
export interface HoursOverview {
  today: string
  area: 'alle' | Area
  periods: {
    week: { from: string; to: string } | null
    month: { from: string; to: string }
  }
  closedWeekdays: ClosedWeekdays
  employees: Employee[]
  rows: HoursOverviewRow[]
  totals: { week?: HoursTotals; month: MonthTotals }
}

export interface Calendar {
  from: string
  to: string
  today: string
  closedWeekdays: ClosedWeekdays
  employees: Employee[]
  /** Namen zusätzlicher Pausenvertretungen außerhalb der Mitarbeiterliste. */
  substitutes: Pick<Employee, 'id' | 'displayName' | 'area'>[]
  shifts: Shift[]
  absences: Absence[]
  days: CalendarDay[]
  /** Plan und Soll je gezeigter Person für `from`…`to`. */
  hours: PlannedHours[]
}

/**
 * Abwesenheit im Profil: `days` zählt den ganzen Zeitraum, `daysInYear` nur
 * den Teil im gezeigten Jahr - den, den das Urlaubskonto des Jahres zählt.
 */
export interface ProfileAbsence extends Absence {
  daysInYear: number
}

export interface EmployeeProfile {
  employee: Employee
  year: number
  entitlements: Entitlement[]
  balance: VacationBalance
  /** Abwesenheiten, die das Jahr berühren. */
  absences: ProfileAbsence[]
  /** Kommende Schichten ab heute (höchstens 20). */
  upcomingShifts: Shift[]
  /**
   * Plan und Soll in der laufenden Woche und im laufenden Monat (bis heute,
   * dazu der ganze Monat), je mit der geschätzten Überstundenbezahlung.
   */
  hours: {
    week: PeriodHours
    month: MonthHours
    minijobYearForecast?: MinijobYearForecast | null
  }
  closedWeekdays: ClosedWeekdays
}

/** Hinweis der API neben `data`. */
export interface DienstplanWarning {
  code: string
  message: string
}

export interface BreakWarning extends DienstplanWarning {
  code: 'break_too_short'
  workMinutes: number
  breakMinutes: number
  requiredMinutes: number
}

export interface WithWarnings<T> {
  data: T
  warnings: DienstplanWarning[]
}

// ---------------------------------------------------------------- Aufrufe

export function unwrap<T>(res: { data?: T } | undefined): T {
  if (!res || res.data === undefined) {
    throw new Error('Leere Antwort vom Server.')
  }
  return res.data
}

function withWarnings<T>(
  res: { data?: T; warnings?: unknown } | undefined
): WithWarnings<T> {
  const data = unwrap(res)
  const raw = (res as { warnings?: unknown }).warnings
  const warnings = Array.isArray(raw)
    ? raw.filter(
        (w): w is DienstplanWarning =>
          !!w &&
          typeof w === 'object' &&
          typeof (w as DienstplanWarning).message === 'string'
      )
    : []
  return { data, warnings }
}

function id(value: number): string {
  return encodeURIComponent(String(value))
}

const WAGE_RATES = `${BASE}/wage-rates`
const RESPONSIBILITY_LEVELS = `${BASE}/responsibility-levels`

const SURCHARGE_PROFILES = `${BASE}/surcharge-profiles`

export async function listSurchargeProfiles(): Promise<SurchargeProfile[]> {
  return unwrap(await apiClient.get<SurchargeProfile[]>(SURCHARGE_PROFILES))
}

export async function fetchSurchargeProposal(
  validFrom?: string
): Promise<SurchargeProposal> {
  return unwrap(
    await apiClient.get<SurchargeProposal>(
      `${SURCHARGE_PROFILES}/proposal`,
      validFrom ? { validFrom } : undefined
    )
  )
}

export async function saveSurchargeProfile(
  input: { name: string; rules: SurchargeRuleInput[] },
  profileId?: number
): Promise<SurchargeProfile> {
  return unwrap(
    profileId === undefined
      ? await apiClient.post<SurchargeProfile>(SURCHARGE_PROFILES, input)
      : await apiClient.patch<SurchargeProfile>(
          `${SURCHARGE_PROFILES}/${id(profileId)}`,
          input
        )
  )
}

export async function deleteSurchargeProfile(profileId: number): Promise<void> {
  await apiClient.delete(`${SURCHARGE_PROFILES}/${id(profileId)}`)
}

export async function listWageRates(): Promise<WageRate[]> {
  return unwrap(await apiClient.get<WageRate[]>(WAGE_RATES))
}

export async function saveWageRate(input: WageRateInput, rateId?: number) {
  return withWarnings(
    rateId === undefined
      ? await apiClient.post<WageRate>(WAGE_RATES, input)
      : await apiClient.patch<WageRate>(`${WAGE_RATES}/${id(rateId)}`, input)
  )
}

export async function deleteWageRate(rateId: number): Promise<void> {
  await apiClient.delete(`${WAGE_RATES}/${id(rateId)}`)
}

export async function listResponsibilityLevels(): Promise<
  ResponsibilityLevel[]
> {
  return unwrap(
    await apiClient.get<ResponsibilityLevel[]>(RESPONSIBILITY_LEVELS)
  )
}

export async function saveResponsibilityLevel(name: string, levelId?: number) {
  return unwrap(
    levelId === undefined
      ? await apiClient.post<ResponsibilityLevel>(RESPONSIBILITY_LEVELS, {
          name,
        })
      : await apiClient.patch<ResponsibilityLevel>(
          `${RESPONSIBILITY_LEVELS}/${id(levelId)}`,
          { name }
        )
  )
}

export async function deleteResponsibilityLevel(
  levelId: number
): Promise<void> {
  await apiClient.delete(`${RESPONSIBILITY_LEVELS}/${id(levelId)}`)
}

function responsibilityRatesPath(levelId: number) {
  return `${RESPONSIBILITY_LEVELS}/${id(levelId)}/rates`
}

export async function saveResponsibilityRate(
  levelId: number,
  input: ResponsibilityRateInput,
  rateId?: number
) {
  const path = responsibilityRatesPath(levelId)
  return unwrap(
    rateId === undefined
      ? await apiClient.post<ResponsibilityRate>(path, input)
      : await apiClient.patch<ResponsibilityRate>(
          `${path}/${id(rateId)}`,
          input
        )
  )
}

export async function deleteResponsibilityRate(
  levelId: number,
  rateId: number
): Promise<void> {
  await apiClient.delete(`${responsibilityRatesPath(levelId)}/${id(rateId)}`)
}

export async function fetchCalendar(range: {
  from: string
  to: string
}): Promise<Calendar> {
  return unwrap(
    await apiClient.get<Calendar>(BASE, { from: range.from, to: range.to })
  )
}

export async function fetchEmployees(): Promise<Employee[]> {
  return unwrap(await apiClient.get<Employee[]>(`${BASE}/employees`))
}

export async function createEmployee(
  input: EmployeeInput
): Promise<WithWarnings<Employee>> {
  return withWarnings(
    await apiClient.post<Employee>(`${BASE}/employees`, input)
  )
}

export async function fetchEmployeeProfile(
  employeeId: number,
  year?: number
): Promise<EmployeeProfile> {
  return unwrap(
    await apiClient.get<EmployeeProfile>(
      `${BASE}/employees/${id(employeeId)}`,
      year !== undefined ? { year } : undefined
    )
  )
}

export async function updateEmployee(
  employeeId: number,
  changes: EmployeeUpdate
): Promise<WithWarnings<Employee>> {
  return withWarnings(
    await apiClient.patch<Employee>(
      `${BASE}/employees/${id(employeeId)}`,
      changes
    )
  )
}

function taxProfilesPath(employeeId: number): string {
  return `${BASE}/employees/${id(employeeId)}/tax-profiles`
}

export async function listTaxProfiles(
  employeeId: number
): Promise<EmployeeTaxProfile[]> {
  return unwrap(
    await apiClient.get<EmployeeTaxProfile[]>(taxProfilesPath(employeeId))
  )
}

export async function putTaxProfile(
  employeeId: number,
  validFrom: string,
  input: Partial<TaxProfileFields>,
  { createOnly = false }: { createOnly?: boolean } = {}
): Promise<EmployeeTaxProfile> {
  const path = `${taxProfilesPath(employeeId)}/${encodeURIComponent(validFrom)}`
  return unwrap(
    await apiClient.put<EmployeeTaxProfile>(
      createOnly ? `${path}?neu=1` : path,
      input
    )
  )
}

export async function deleteTaxProfile(
  employeeId: number,
  validFrom: string
): Promise<void> {
  await apiClient.delete(
    `${taxProfilesPath(employeeId)}/${encodeURIComponent(validFrom)}`
  )
}

function contractsPath(employeeId: number): string {
  return `${BASE}/employees/${id(employeeId)}/contracts`
}

export async function listContracts(
  employeeId: number
): Promise<EmployeeContract[]> {
  return unwrap(
    await apiClient.get<EmployeeContract[]>(contractsPath(employeeId))
  )
}

export async function createContract(
  employeeId: number,
  input: ContractInput
): Promise<WithWarnings<EmployeeContract>> {
  return withWarnings(
    await apiClient.post<EmployeeContract>(contractsPath(employeeId), input)
  )
}

export async function updateContract(
  employeeId: number,
  contractId: number,
  changes: Partial<ContractInput>
): Promise<WithWarnings<EmployeeContract>> {
  return withWarnings(
    await apiClient.patch<EmployeeContract>(
      `${contractsPath(employeeId)}/${id(contractId)}`,
      changes
    )
  )
}

export async function deleteContract(
  employeeId: number,
  contractId: number
): Promise<WithWarnings<{ id: number; deleted: true }>> {
  return withWarnings(
    await apiClient.delete<{ id: number; deleted: true }>(
      `${contractsPath(employeeId)}/${id(contractId)}`
    )
  )
}

function benefitOverridePath(employeeId: number, month: string): string {
  return `${BASE}/employees/${id(
    employeeId
  )}/benefit-overrides/${encodeURIComponent(month)}`
}

export async function saveBenefitOverride(
  employeeId: number,
  month: string,
  input: BenefitOverride
) {
  return unwrap(
    await apiClient.put<BenefitOverride>(
      benefitOverridePath(employeeId, month),
      input
    )
  )
}

export async function deleteBenefitOverride(employeeId: number, month: string) {
  return unwrap(
    await apiClient.delete<null>(benefitOverridePath(employeeId, month))
  )
}

export async function fetchEntitlements(
  employeeId: number
): Promise<Entitlement[]> {
  return unwrap(
    await apiClient.get<Entitlement[]>(
      `${BASE}/employees/${id(employeeId)}/entitlements`
    )
  )
}

export async function saveEntitlement(
  employeeId: number,
  year: number,
  values: { entitlementDays: number | null; carryoverDays: number | null }
): Promise<Entitlement> {
  return unwrap(
    await apiClient.put<Entitlement>(
      `${BASE}/employees/${id(employeeId)}/entitlements/${id(year)}`,
      values
    )
  )
}

export async function fetchShiftTemplates(): Promise<ShiftTemplate[]> {
  return unwrap(await apiClient.get<ShiftTemplate[]>(`${BASE}/shift-templates`))
}

export async function createShiftTemplate(
  input: Omit<ShiftTemplate, 'id'>
): Promise<ShiftTemplate> {
  return unwrap(
    await apiClient.post<ShiftTemplate>(`${BASE}/shift-templates`, input)
  )
}

export async function updateShiftTemplate(
  templateId: number,
  changes: Partial<Omit<ShiftTemplate, 'id'>>
): Promise<ShiftTemplate> {
  return unwrap(
    await apiClient.patch<ShiftTemplate>(
      `${BASE}/shift-templates/${id(templateId)}`,
      changes
    )
  )
}

export async function deleteShiftTemplate(templateId: number): Promise<void> {
  await apiClient.delete(`${BASE}/shift-templates/${id(templateId)}`)
}

export async function fetchShifts(query: {
  from: string
  to: string
  employeeId?: number
}): Promise<Shift[]> {
  return unwrap(await apiClient.get<Shift[]>(`${BASE}/shifts`, query))
}

export async function createShift(
  input: ShiftInput
): Promise<WithWarnings<Shift>> {
  return withWarnings(await apiClient.post<Shift>(`${BASE}/shifts`, input))
}

export async function repeatShifts(
  input: RepeatShiftInput,
  dryRun = false
): Promise<RepeatShiftResult> {
  return unwrap(
    await apiClient.post<RepeatShiftResult>(
      `${BASE}/shifts/repeat`,
      dryRun ? { ...input, dryRun: true } : input
    )
  )
}

export async function fetchShiftBatches(): Promise<ShiftBatch[]> {
  return unwrap(await apiClient.get<ShiftBatch[]>(`${BASE}/shift-batches`))
}

export async function undoShiftBatch(batchId: number): Promise<ShiftBatchUndo> {
  return unwrap(
    await apiClient.delete<ShiftBatchUndo>(
      `${BASE}/shift-batches/${id(batchId)}`
    )
  )
}

export async function updateShift(
  shiftId: number,
  changes: ShiftInput
): Promise<WithWarnings<Shift>> {
  return withWarnings(
    await apiClient.patch<Shift>(`${BASE}/shifts/${id(shiftId)}`, changes)
  )
}

export async function deleteShift(shiftId: number): Promise<void> {
  await apiClient.delete(`${BASE}/shifts/${id(shiftId)}`)
}

export async function fetchAbsences(query: {
  from: string
  to: string
  employeeId?: number
}): Promise<Absence[]> {
  return unwrap(await apiClient.get<Absence[]>(`${BASE}/absences`, query))
}

export async function createAbsence(
  input: AbsenceInput
): Promise<WithWarnings<Absence>> {
  return withWarnings(await apiClient.post<Absence>(`${BASE}/absences`, input))
}

export async function updateAbsence(
  absenceId: number,
  changes: AbsenceInput
): Promise<WithWarnings<Absence>> {
  return withWarnings(
    await apiClient.patch<Absence>(`${BASE}/absences/${id(absenceId)}`, changes)
  )
}

export async function deleteAbsence(absenceId: number): Promise<void> {
  await apiClient.delete(`${BASE}/absences/${id(absenceId)}`)
}

export async function fetchBalances(
  year?: number
): Promise<BalanceListEntry[]> {
  return unwrap(
    await apiClient.get<BalanceListEntry[]>(
      `${BASE}/balance`,
      year !== undefined ? { year } : undefined
    )
  )
}

/**
 * Stundenübersicht: `week` (ein Tag der Woche) → Woche und Monat ihres
 * Donnerstags, `month` (`JJJJ-MM`) → nur der Monat. `area` filtert Personen
 * und Summen.
 */
export async function fetchHoursOverview(
  period: { week: string } | { month: string },
  area?: Area
): Promise<HoursOverview> {
  return unwrap(
    await apiClient.get<HoursOverview>(`${BASE}/hours`, {
      ...period,
      ...(area ? { area } : {}),
    })
  )
}

export async function fetchBalance(
  employeeId: number,
  year?: number
): Promise<VacationBalance> {
  return unwrap(
    await apiClient.get<VacationBalance>(`${BASE}/balance`, {
      employeeId,
      ...(year !== undefined ? { year } : {}),
    })
  )
}

/**
 * TASK-073: Stand der Lesekopie der eigenständigen Zeiterfassung. `message`
 * ist der deutsche Text der API zum Fehlercode (nie der Text der Gegenseite).
 */
export interface ZeiterfassungStatus {
  status: 'ok' | 'no-config' | 'pending' | 'error'
  error: string | null
  message: string | null
  lastAttemptAt: string | null
  lastSuccessAt: string | null
  failingSince: string | null
  coverage: { from: string; to: string } | null
  unmatchedPersons: { count: number; personIds: string[] }
}

export async function fetchZeiterfassungStatus(): Promise<ZeiterfassungStatus> {
  return unwrap(
    await apiClient.get<ZeiterfassungStatus>(`${BASE}/zeiterfassung/status`)
  )
}

/** TASK-090: eine offene Sitzung der Zeiterfassung („Wer ist da“). */
export interface AnwesendPerson {
  sessionId: string
  /** `null` = in der Zeiterfassung ohne Zuordnung zu einem Mitarbeiter. */
  employeeId: number | null
  name: string
  /** Nur ohne Zuordnung: die letzten 4 Zeichen der ZE-Person (`…x7k2`). */
  personKurz: string | null
  state: 'anwesend' | 'in_pause'
  /** Beginn der Sitzung bzw. der laufenden Pause. */
  since: string
  startAt: string
  breakSince: string | null
  workedMinutes: number
  breakMinutes: number
  openMinutes: number
  /** Pausen noch nicht gelesen (Zeile vor TASK-090) - Pause nicht erkennbar. */
  breaksUnknown: boolean
  /** „Gehen vergessen?“ - länger offen als `thresholdMinutes` oder von der Zeiterfassung gemeldet. */
  forgotten: boolean
}

export interface Anwesenheit {
  status: ZeiterfassungStatus['status']
  error: string | null
  message: string | null
  /** Letzter erfolgreicher Abruf der Zeiterfassung. */
  stand: string | null
  ageMinutes: number | null
  /** Letzter Abruf älter als drei Abrufintervalle. */
  stale: boolean
  /** Ab wann der Stand als veraltet gilt (`null` ohne Abruf). */
  staleAt: string | null
  pollMs: number
  now: string
  thresholdMinutes: number
  people: AnwesendPerson[]
  /** Offene Sitzungen mit unlesbarer Startzeit - nicht gelistet, nicht geraten. */
  unreadable: number
}

export async function fetchAnwesenheit(): Promise<Anwesenheit> {
  return unwrap(
    await apiClient.get<Anwesenheit>(`${BASE}/zeiterfassung/anwesend`)
  )
}

// ------------------------------------------------- Beschriftung (Deutsch)

/** Dieselben Wörter wie `AREA_LABELS` in `vacation.core.js` (Spec prüft). */
export const AREA_LABELS: Record<Area, string> = {
  verkauf: 'Verkauf',
  backstube: 'Backstube',
  fahrer: 'Fahrer',
  buero: 'Büro',
}

export const EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = {
  vollzeit: 'Vollzeit',
  teilzeit: 'Teilzeit',
  minijob: 'Minijob',
  aushilfe: 'Aushilfe',
  midijob: 'Midijob',
  mitinhaber: 'Inhaber (unbezahlt)',
}

/** Dieselben Wörter wie `ABSENCE_TYPE_LABELS` in `vacation.core.js` (Spec prüft). */
export const ABSENCE_TYPE_LABELS: Record<AbsenceType, string> = {
  urlaub: 'Urlaub',
  frei: 'Frei',
  abwesend: 'Abwesend',
}

export const ABSENCE_STATUS_LABELS: Record<AbsenceStatus, string> = {
  geplant: 'geplant',
  genehmigt: 'genehmigt',
}

/** Farben zur Auswahl im Profil (Kalenderfarbe). */
export const EMPLOYEE_COLORS: readonly string[] = [
  '#1E88E5',
  '#43A047',
  '#F4511E',
  '#8E24AA',
  '#FDD835',
  '#00ACC1',
  '#6D4C41',
  '#D81B60',
]

// ---------------------------------------------------------------- Helfer

/** Mitarbeiter nach Bereich (Verkauf zuerst), je Bereich nach Name. */
export function groupByArea(
  employees: readonly Employee[]
): { area: Area; label: string; employees: Employee[] }[] {
  return AREAS.map((area) => ({
    area,
    label: AREA_LABELS[area],
    employees: employees
      .filter((e) => e.area === area)
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'de')),
  })).filter((group) => group.employees.length > 0)
}

export type EmployeeFilter = 'aktiv' | 'ausgeschieden' | 'alle'

export function filterEmployees(
  employees: readonly Employee[],
  filter: EmployeeFilter
): Employee[] {
  if (filter === 'alle') return [...employees]
  return employees.filter((e) => e.active === (filter === 'aktiv'))
}

/**
 * Nur die Felder, die sich gegenüber `original` geändert haben - ein
 * Speichern ohne Änderung schickt nichts (No-op, kein Audit-Eintrag).
 */
export function employeeChanges(
  original: Employee,
  next: EmployeeInput
): EmployeeInput {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(next)) {
    if (value === undefined) continue
    if ((original as unknown as Record<string, unknown>)[key] !== value) {
      out[key] = value
    }
  }
  return out as EmployeeInput
}

/** Tage deutsch: 1,5 statt 1.5; ganze Zahlen ohne Nachkommastellen. */
export function formatDays(value: number | null | undefined): string {
  if (value === null || value === undefined) return '–'
  return value.toLocaleString('de-DE', { maximumFractionDigits: 2 })
}

/** Wert eines Urlaubskontos: `null` heißt „offen“ (kein Anspruch erfasst). */
export function formatOpenDays(value: number | null | undefined): string {
  return value === null || value === undefined ? 'offen' : formatDays(value)
}

/** `2026-12-24` → `24.12.2026`. */
export function formatDateDe(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '–'
  const [y, m, d] = iso.split('-')
  return `${d}.${m}.${y}`
}

const WEEKDAYS_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']

/** `2026-12-24` → `Do, 24.12.2026`. */
export function formatDateWithWeekday(iso: string): string {
  const date = new Date(`${iso}T12:00:00Z`)
  if (Number.isNaN(date.getTime())) return formatDateDe(iso)
  const weekday = WEEKDAYS_SHORT[(date.getUTCDay() + 6) % 7]
  return `${weekday}, ${formatDateDe(iso)}`
}

/** Zeitraum einer Abwesenheit: ein Tag oder „von – bis“, Halbtag markiert. */
export function formatAbsenceRange(
  absence: Pick<Absence, 'startDate' | 'endDate' | 'halfDay'>
): string {
  const single = absence.startDate === absence.endDate
  const range = single
    ? formatDateDe(absence.startDate)
    : `${formatDateDe(absence.startDate)} – ${formatDateDe(absence.endDate)}`
  return absence.halfDay ? `${range} (halber Tag)` : range
}

/** Ende am Folgetag für die Anzeige und Live-Eingabe. */
export const endsNextDay = core.shiftEndsNextDay

/** „22:00–06:00 (+1)“: Zeiten einer Schicht, am Folgetag endend mit „(+1)“. */
export function formatShiftTimes(times: {
  startTime: string
  endTime: string
  endsNextDay?: boolean
}): string {
  return `${times.startTime}–${times.endTime}${
    times.endsNextDay ?? endsNextDay(times) ? ' (+1)' : ''
  }`
}

/** `450` Minuten → `7:30 h`. */
export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${h}:${String(m).padStart(2, '0')} h`
}

/**
 * Differenz mit Vorzeichen: `150` → `+2:30 h`, `-240` → `−4:00 h`,
 * `0` → `±0:00 h`; `null` → `offen`.
 */
export function formatSignedMinutes(minutes: number | null): string {
  if (minutes === null) return 'offen'
  if (minutes === 0) return '±0:00 h'
  return `${minutes > 0 ? '+' : '−'}${formatMinutes(Math.abs(minutes))}`
}

/** Soll in Minuten: `null` heißt „offen“ (keine Wochenstunden erfasst). */
export function formatTargetMinutes(minutes: number | null): string {
  return minutes === null ? 'offen' : formatMinutes(minutes)
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false
  }
  const d = new Date(`${value}T12:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

/**
 * Tage-Eingabe lesen (Anspruch, Übertrag): leer = `null` („offen“), sonst
 * 0-365 mit höchstens zwei Nachkommastellen, Komma oder Punkt. `NaN` =
 * ungültig. Die Grenzen prüft die API noch einmal.
 */
export function parseDaysInput(text: string): number | null {
  const t = text.trim().replace(',', '.')
  if (t === '') return null
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return NaN
  const n = Number(t)
  return n > 365 ? NaN : n
}

/** Wochenstunden lesen: leer = `null`, sonst 0-60. `NaN` = ungültig. */
export function parseHoursInput(text: string): number | null {
  const t = text.trim().replace(',', '.')
  if (t === '') return null
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(t)) return NaN
  const n = Number(t)
  return n > 60 ? NaN : n
}

/** Zahl für ein Eingabefeld: `1.5` → `1,5`, `null` → leer. */
export function numberToInput(value: number | null | undefined): string {
  if (value === null || value === undefined) return ''
  return String(value).replace('.', ',')
}

const EURO = new Intl.NumberFormat('de-DE', {
  style: 'currency',
  currency: 'EUR',
})

/** Cent als Euro: `1390` → `13,90 €`. */
export function formatCents(cents: number): string {
  return EURO.format(cents / 100)
}

/** Stundenlohn: `1390` → `13,90 €/h`, `null` → `offen`. */
export function formatWage(cents: number | null | undefined): string {
  return cents === null || cents === undefined
    ? 'offen'
    : `${formatCents(cents)}/h`
}

/**
 * Stundenlohn-Eingabe lesen (Euro, Komma oder Punkt, höchstens zwei
 * Nachkommastellen): leer = `null` (offen), sonst Cent 1-99999. `NaN` =
 * ungültig. Die Grenzen prüft die API noch einmal.
 */
export function parseWageInput(
  text: string,
  maxCents = 99999,
  minCents = 1
): number | null {
  const t = text.trim().replace(/\s*€$/, '').replace(',', '.')
  if (t === '') return null
  const negative = minCents < 0 && t.startsWith('-')
  const unsigned = negative ? t.slice(1) : t
  if (!/^\d+(\.\d{1,2})?$/.test(unsigned)) return NaN
  const [euros, cents = ''] = unsigned.split('.')
  const value =
    (Number(euros) * 100 + Number(cents.padEnd(2, '0'))) * (negative ? -1 : 1)
  return value >= minCents && value <= maxCents ? value : NaN
}

export function parseBenefitInput(text: string): number | null {
  return parseWageInput(text, Number.MAX_SAFE_INTEGER, 0)
}

/** Cent fürs Eingabefeld: `1390` → `13,90`, `null` → leer. */
export function wageToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return ''
  const absolute = Math.abs(cents)
  return `${cents < 0 ? '-' : ''}${Math.floor(absolute / 100)},${String(
    absolute % 100
  ).padStart(2, '0')}`
}

/**
 * Geschätzte Überstundenbezahlung als Text - gerechnet hat die API:
 * `≈ 34,75 €`, „Stundenlohn offen“ (nie 0 €), „keine Überstunden“ oder
 * „Soll offen“.
 */
export function payText(pay: OvertimePay): string {
  switch (pay.status) {
    case 'ok':
      return `≈ ${formatCents(pay.amountCents ?? 0)}`
    case 'no-wage':
      return 'Stundenlohn offen'
    case 'no-overtime':
      return 'keine Überstunden'
    case 'future':
      return 'Monat noch nicht begonnen'
    case 'unpaid':
      return UNPAID_TEXT
    default:
      return 'Soll offen'
  }
}

/** Rechenweg der Schätzung: `2:30 h × 13,90 €/h`; `null` ohne Betrag. */
export function payFormula(pay: OvertimePay): string | null {
  if (
    pay.status !== 'ok' ||
    pay.overtimeMinutes === null ||
    pay.hourlyWageCents === null
  ) {
    return null
  }
  return `${formatMinutes(pay.overtimeMinutes)} × ${formatWage(
    pay.hourlyWageCents
  )}`
}

/**
 * Summe der geschätzten Überstundenbezahlung: `≈ 95,30 €`; fehlt bei
 * Personen mit Überstunden der Lohn, „mindestens“ davor - und ohne jeden
 * Betrag „offen“.
 */
export function totalPayText(totals: HoursTotals): string {
  if (totals.amountCents === null) return 'offen'
  const amount = formatCents(totals.amountCents)
  if (totals.amountCents === 0 && totals.missingWageCount === 0) return amount
  return totals.missingWageCount > 0 ? `mind. ${amount}` : `≈ ${amount}`
}

/**
 * Was der Monat wertet: „bis heute (08.11.)“, „ganzer Monat“ oder - für
 * einen künftigen Monat - „geplant“.
 */
export function monthBasisText(month: {
  phase: MonthPhase
  asOf: string | null
}): string {
  if (month.phase === 'current' && month.asOf) {
    return `bis heute (${formatDateDe(month.asOf).slice(0, 6)})`
  }
  return month.phase === 'future' ? 'geplant' : 'ganzer Monat'
}

/** Lohnkosten einer Person: `≈ 166,80 €` oder „Stundenlohn offen“ (nie 0 €). */
export function wageCostText(cost: WageCost): string {
  if (cost.status === 'unpaid') return UNPAID_TEXT
  if (cost.monthlyAllowanceCents === null)
    return 'Lohnkosten offen · Austritt fehlt'
  return cost.status === 'no-wage' || cost.amountCents === null
    ? 'Stundenlohn offen'
    : `≈ ${formatCents(cost.amountCents)}`
}

/** Rechenweg der Lohnkosten: `12:00 h × 13,90 €/h`; `null` ohne Betrag. */
export function wageCostFormula(cost: WageCost): string | null {
  if (cost.status !== 'ok' || cost.hourlyWageCents === null) return null
  const planned = `${formatMinutes(cost.plannedMinutes)} × ${formatWage(
    cost.hourlyWageCents
  )}`
  return cost.monthlyAllowanceCents
    ? `${planned} + ${formatCents(cost.monthlyAllowanceCents)} Monatszulage`
    : planned
}

/**
 * Summe der Lohnkosten: `≈ 1.234,00 €`, mit offenen Löhnen „mind. …“,
 * ohne jeden Betrag „offen“.
 */
export function totalWageCostText(totals: WageCostTotals): string {
  if (totals.amountCents === null) return 'offen'
  const amount = formatCents(totals.amountCents)
  return totals.missingWageCount > 0 ? `mind. ${amount}` : `≈ ${amount}`
}

/**
 * Minijob-Grenze als Text: „über der Minijob-Grenze (603,00 €) um 12,00 €“,
 * „unter der Minijob-Grenze (603,00 €)“ oder warum die Prüfung offen ist.
 */
function minijobStatusText(check: MinijobCheck, year?: string): string {
  const limit =
    check.limitCents === null ? '' : ` (${formatCents(check.limitCents)})`
  switch (check.status) {
    case 'over':
      return `über der Minijob-Grenze${limit}${
        check.overCents === null ? '' : ` um ${formatCents(check.overCents)}`
      }`
    case 'ok':
      return `innerhalb der Minijob-Grenze${limit}`
    case 'no-exit':
      return 'Minijob-Grenze offen · Austritt fehlt'
    case 'open-benefit': {
      if (!check.variants) return 'Minijob-Grenze offen · Sachbezug offen'
      const scenario = ({
        totalCents,
        overCents,
        remainingCents,
      }: MinijobVariant) => {
        const amount = formatCents(totalCents)
        if (overCents !== null)
          return `${amount} (über der Grenze um ${formatCents(overCents)})`
        if (remainingCents !== null)
          return `${amount} (Spielraum bei uns ${formatCents(remainingCents)})`
        return amount
      }
      return `Gutschein frei: ${scenario(
        check.variants.ifFree
      )} · steuerpflichtig: ${scenario(check.variants.ifTaxable)}`
    }
    case 'no-surcharges':
      return 'Minijob-Grenze offen · beitragspflichtige Zuschläge offen'
    case 'no-wage':
      return 'Minijob-Grenze offen: Stundenlohn fehlt'
    default:
      return `Minijob-Grenze${year ? ` ${year}` : ''} nicht hinterlegt`
  }
}

export function minijobMonthWarning(
  forecast?: MinijobYearForecast | null
): string | null {
  if (forecast?.overLimit !== false) return null
  const comparison =
    forecast.totalCents === forecast.limitCents
      ? 'genau an der Grenze'
      : 'noch darunter'
  const incomplete = forecast.months.some(
    ({ otherMinijobCents }) => otherMinijobCents === null
  )
  return `Monat über der Grenze - im Jahresschnitt ${comparison}${
    incomplete ? ' (nach den bekannten Angaben)' : ''
  }`
}

export function minijobText(
  check: MinijobCheck,
  year?: string,
  forecast?: MinijobYearForecast | null
): string {
  const warning = check.status === 'over' ? minijobMonthWarning(forecast) : null
  const parts = [warning ?? minijobStatusText(check, year)]
  if (check.otherMinijobCents == null) {
    parts.push('weitere Beschäftigung nicht angegeben')
  } else {
    if (check.totalCents != null)
      parts.push(`insgesamt ${formatCents(check.totalCents)}`)
    parts.push(`davon anderer Minijob ${formatCents(check.otherMinijobCents)}`)
  }
  if (check.remainingCents != null) {
    parts.push(`Spielraum bei uns ${formatCents(check.remainingCents)}`)
  }
  return parts.join(' · ')
}
