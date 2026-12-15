/**
 * Dienstplan und Urlaubsplanung (TASK-042): employees, vacation entitlements
 * per year, shift templates, shifts (all areas since 2026-11-08), absences, the vacation
 * balance and the calendar aggregate. Owner only (router).
 *
 * Every rule and formula - holidays, opening days, day weights, vacation
 * days, pro-rata entitlement, carryover, shift times and overlaps - lives in
 * `vacation.core.js`; this file reads, validates input, writes and audits.
 *
 * Writes run in the managed transaction (BEGIN IMMEDIATE, FIFO) together with
 * their checks and their `audit_log` row. The audit `data` never carries
 * notes or display names - the entity id is enough.
 *
 * Opening days: `closed_weekdays` from `HQ_FINANCE_DIR/config/targets.json`
 * (same field and rule as the Tagesziel); without a valid list Monday.
 * Whether a date is open comes from the bakery calendar (`kalender.core.js`,
 * hq `config/kalender.yaml`, Z14) when `options.calendar` supplies one -
 * the same calendar as Backzettel and Rest am Abend.
 */
import * as fs from 'fs'
import * as path from 'path'
import type { Request } from 'express'
import {
  ForeignKeyConstraintError,
  Op,
  QueryTypes,
  Transaction,
  UniqueConstraintError,
  WhereOptions,
} from 'sequelize'

import { audit } from '../auth/audit'
import {
  Absence,
  AuditLog,
  Employee,
  EmployeeBenefitOverride,
  EmployeeContract,
  EmployeeTaxProfile,
  OvertimeChoice,
  ResponsibilityLevel,
  ResponsibilityLevelRate,
  WageRate,
  SurchargeProfile,
  SurchargeRule,
  getSequelize,
  Shift,
  ShiftBatch,
  ShiftTemplate,
  User,
  VacationEntitlement,
} from '../models'

/* eslint-disable @typescript-eslint/no-var-requires */
const core = require('./vacation.core')
const lohn = require('./lohn.core')
const { berlinToday } = require('./backzettel-reference.core')
const controlChars = require('./control-chars.core')
const finance = require('../routes/finance.routes')
/* eslint-enable @typescript-eslint/no-var-requires */

/** Longest range of the calendar and of list queries (a leap year). */
export const MAX_RANGE_DAYS = 366
const MAX_NOTE = 500
const MAX_NAME = 80
const MAX_TEMPLATE_NAME = 40
const COLOR_RE = /^#[0-9a-fA-F]{6}$/

export interface DienstplanOptions {
  /** `hq/data/finance` (for `config/targets.json`). Default `HQ_FINANCE_DIR`. */
  financeDir?: string
  /** Today as `YYYY-MM-DD` (Berlin). Default: the wall clock. */
  today?: string | (() => string)
  /**
   * Z14: the bakery calendar (normalised `config.calendar` of the Backzettel
   * master data) or `null` when none is loaded - then Ruhetag and legal
   * holidays decide as before. Read on each call.
   */
  calendar?: () => unknown | null
  log?: (message: string) => void
}

export interface Warning {
  code: string
  message: string
}

export interface ServiceResult {
  status?: number
  data: unknown
  warnings?: Warning[]
}

/** Expected failure: answered with `status`, `code` and German `message`. */
export class DienstplanError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message)
    this.name = 'DienstplanError'
  }
}

function invalid(message: string, code = 'validation_failed'): never {
  throw new DienstplanError(400, code, message)
}

/** `2026-12-24` → `24.12.2026` for messages. */
export function de(date: string): string {
  const [y, m, d] = date.split('-')
  return `${d}.${m}.${y}`
}

function num(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function has(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key)
}

// ------------------------------------------------------------- serialising

type Plain = Record<string, unknown>

type ContractFields = Pick<
  EmployeeContract,
  'employmentType' | 'weeklyHours' | 'hourlyWageCents'
>
type ContractBenefits = Partial<
  Pick<
    EmployeeContract,
    | 'mealBreakfast'
    | 'mealLunch'
    | 'mealDinner'
    | 'benefitCents'
    | 'benefitKind'
    | 'benefitConfirmed'
  >
>
type ContractBenefitBase = Pick<
  EmployeeContract,
  'benefitCents' | 'benefitKind'
>
type BenefitOverride = Pick<
  EmployeeBenefitOverride,
  'mealCents' | 'benefitCents'
>

type ContractInput = Partial<
  ContractFields &
    Pick<
      EmployeeContract,
      | 'employmentConfirmed'
      | 'wageMode'
      | 'responsibilityLevelId'
      | 'surchargeProfileId'
    >
> &
  ContractBenefits

function contractValues(contract: EmployeeContract | null): ContractFields {
  return {
    employmentType: contract?.employmentType ?? null,
    weeklyHours: num(contract?.weeklyHours),
    hourlyWageCents: contract?.hourlyWageCents ?? null,
  }
}

type WageSettings = Awaited<ReturnType<typeof loadWages>>

function assertExitDateForAllowance(
  employee: Employee,
  contracts: EmployeeContract[],
  today: string,
  wages: WageSettings
): void {
  if (
    !employee.active &&
    !employee.exitDate &&
    lohn.hasMonthlyAllowanceFrom(
      { contracts, entryDate: employee.entryDate },
      core.monthOf(today).from,
      wages
    )
  ) {
    invalid(
      'Bitte gib für das Ausscheiden mit Monatszulage das Austrittsdatum an.',
      'exit_date_required'
    )
  }
}

function plainEmployee(
  e: Employee,
  today: string,
  contracts = e.contracts ?? [],
  wages?: WageSettings
): Plain {
  const contract: EmployeeContract | null = core.contractAt(contracts, today)
  return {
    id: e.id,
    displayName: e.displayName,
    area: e.area,
    color: e.color ?? null,
    ...contractValues(contract),
    contractValidFrom: contract?.validFrom ?? null,
    wageComparison: lohn.wageComparisonAt(
      {
        contracts,
        entryDate: e.entryDate,
        exitDate: e.exitDate,
      },
      today,
      wages
    ),
    entryDate: e.entryDate ?? null,
    exitDate: e.exitDate ?? null,
    active: Boolean(e.active),
    userId: e.userId ?? null,
    note: e.note ?? null,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  }
}

function plainContract(contract: EmployeeContract) {
  return {
    id: contract.id,
    employeeId: contract.employeeId,
    validFrom: contract.validFrom,
    ...contractValues(contract),
    wageMode: contract.wageMode,
    responsibilityLevelId: contract.responsibilityLevelId,
    surchargeProfileId: contract.surchargeProfileId ?? null,
    employmentConfirmed: Boolean(contract.employmentConfirmed),
    meals: lohn.contractMeals(contract),
    benefitCents: contract.benefitCents ?? null,
    benefitKind: contract.benefitKind ?? null,
    benefitConfirmed: Boolean(contract.benefitConfirmed),
  }
}

type MinijobTaxProfile = Pick<
  EmployeeTaxProfile,
  'validFrom' | 'otherMinijobCents'
>

function employeeForHours(
  employee: Employee,
  today: string,
  deactivatedOn?: string,
  benefitOverride?: BenefitOverride | null,
  taxProfiles?: readonly MinijobTaxProfile[]
) {
  return {
    id: employee.id,
    ...contractValues(core.contractAt(employee.contracts, today)),
    entryDate: employee.entryDate,
    exitDate: employee.exitDate,
    active: employee.active,
    deactivatedOn,
    benefitOverride,
    taxProfiles,
    contracts: employee.contracts ?? [],
  }
}

async function minijobTaxProfiles(
  to: string,
  employeeId?: number
): Promise<Map<number, MinijobTaxProfile[]>> {
  const rows = await EmployeeTaxProfile.findAll({
    attributes: ['employeeId', 'validFrom', 'otherMinijobCents'],
    where: {
      validFrom: { [Op.lte]: to },
      ...(employeeId === undefined ? {} : { employeeId }),
    },
    logging: false,
  })
  const groups = new Map<number, MinijobTaxProfile[]>()
  for (const { employeeId, validFrom, otherMinijobCents } of rows) {
    const profile = { validFrom, otherMinijobCents }
    const group = groups.get(employeeId)
    if (group) group.push(profile)
    else groups.set(employeeId, [profile])
  }
  return groups
}

async function loadBenefitOverrides(
  fromMonth: string,
  toMonth: string,
  employeeId?: number
) {
  const rows = await EmployeeBenefitOverride.findAll({
    where: {
      month: { [Op.between]: [fromMonth, toMonth] },
      ...(employeeId === undefined ? {} : { employeeId }),
    },
    logging: false,
  })
  const byEmployee = new Map<number, Map<string, BenefitOverride>>()
  for (const row of rows) {
    let months = byEmployee.get(row.employeeId)
    if (!months) {
      months = new Map()
      byEmployee.set(row.employeeId, months)
    }
    months.set(row.month, {
      mealCents: row.mealCents,
      benefitCents: row.benefitCents,
    })
  }
  return byEmployee
}

async function loadOvertimeChoices(year: number, employeeId?: number) {
  const rows = await OvertimeChoice.findAll({
    where: {
      month: { [Op.between]: [`${year}-01`, `${year}-12`] },
      ...(employeeId === undefined ? {} : { employeeId }),
    },
    logging: false,
  })
  const byEmployee = new Map<number, Map<string, OvertimeChoice['mode']>>()
  for (const row of rows) {
    let months = byEmployee.get(row.employeeId)
    if (!months) {
      months = new Map()
      byEmployee.set(row.employeeId, months)
    }
    months.set(row.month, row.mode)
  }
  return byEmployee
}

/** Letzte Deaktivierung je angefragter Person, als Kalendertag in Berlin. */
export async function loadDeactivationDates(
  employeeIds: number[],
  transaction?: Transaction
): Promise<Map<number, string>> {
  const dates = new Map<number, string>()
  if (!employeeIds.length) return dates
  const events = await AuditLog.findAll({
    where: {
      entity: 'employee',
      action: 'deactivate',
      entityId: { [Op.in]: employeeIds.map(String) },
    },
    attributes: ['entityId', 'createdAt'],
    order: [['id', 'DESC']],
    transaction,
    logging: false,
  })
  for (const event of events) {
    const id = Number(event.entityId)
    if (!dates.has(id)) dates.set(id, berlinToday(event.createdAt))
  }
  return dates
}

/**
 * Für Stunden brauchen nur Zulagen und Sachbezüge den Audit-Zeitpunkt; die
 * Lohnschätzung (`includeAll`) braucht ihn für jede deaktivierte Person ohne Austritt.
 */
function deactivationDates(employees: Employee[], includeAll = false) {
  const ids = employees
    .filter(
      (e) =>
        !e.active &&
        !e.exitDate &&
        (includeAll ||
          e.contracts?.some(
            (contract) =>
              contract.responsibilityLevelId != null ||
              (contract.benefitCents ?? 0) > 0 ||
              Object.values(lohn.contractMeals(contract)).some(Boolean)
          ))
    )
    .map((e) => e.id)
  return loadDeactivationDates(ids)
}

type RepeatShift = Pick<
  Shift,
  'employeeId' | 'date' | 'startTime' | 'endTime' | 'breakMinutes'
>
type RepeatPatternRow = Omit<RepeatShift, 'date'> & { weekdays: number[] }

function shiftDetails(s: RepeatShift) {
  return {
    employeeId: s.employeeId,
    date: s.date,
    startTime: s.startTime,
    endTime: s.endTime,
    breakMinutes: s.breakMinutes ?? 0,
    minutes: core.shiftMinutes(s),
    breakWarning: core.breakWarning(s),
    // TASK-075: Ende vor Beginn = Ende am Folgetag; angezeigt am Starttag.
    endsNextDay: core.shiftEndsNextDay(s),
    endDate: core.shiftEndDate(s),
  }
}

function plainShift(s: Shift) {
  return { id: s.id, ...shiftDetails(s), note: s.note ?? null }
}

function shiftWriteResult(
  row: Shift,
  warnings: Warning[],
  status?: number
): ServiceResult {
  const data = plainShift(row)
  if (data.breakWarning) warnings.push(data.breakWarning)
  return { status, data, warnings }
}

function plainTemplate(t: ShiftTemplate): Plain {
  return {
    id: t.id,
    name: t.name,
    startTime: t.startTime,
    endTime: t.endTime,
    breakMinutes: t.breakMinutes ?? 0,
  }
}

function plainEntitlement(v: VacationEntitlement): Plain {
  return {
    employeeId: v.employeeId,
    year: v.year,
    entitlementDays: num(v.entitlementDays),
    carryoverDays: num(v.carryoverDays),
  }
}

function absenceShape(a: Absence): Plain {
  return {
    id: a.id,
    employeeId: a.employeeId,
    type: a.type,
    status: a.status,
    startDate: a.startDate,
    endDate: a.endDate,
    halfDay: Boolean(a.halfDay),
  }
}

// ---------------------------------------------------------------- input

export function text(
  body: Record<string, unknown>,
  key: string,
  label: string,
  max: number,
  options: { required?: boolean; multiline?: boolean } = {}
): string | null | undefined {
  if (!has(body, key)) {
    if (options.required) invalid(`${label} fehlt.`)
    return undefined
  }
  const raw = body[key]
  if (raw === null || raw === '') {
    if (options.required) invalid(`${label} fehlt.`)
    return null
  }
  if (typeof raw !== 'string') invalid(`${label} muss ein Text sein.`)
  const value = raw.trim()
  if (value === '') {
    if (options.required) invalid(`${label} fehlt.`)
    return null
  }
  if (value.length > max) invalid(`${label} ist zu lang (höchstens ${max}).`)
  const bad = options.multiline
    ? controlChars.hasTextControlChars(value)
    : controlChars.hasNameControlChars(value)
  if (bad) invalid(`${label} enthält unzulässige Steuerzeichen.`)
  return value
}

function oneOf(
  body: Record<string, unknown>,
  key: string,
  label: string,
  allowed: string[],
  options: { required?: boolean; nullable?: boolean } = {}
): string | null | undefined {
  if (!has(body, key) || body[key] === undefined) {
    if (options.required) invalid(`${label} fehlt.`)
    return undefined
  }
  const raw = body[key]
  if (raw === null && options.nullable) return null
  if (typeof raw !== 'string' || !allowed.includes(raw)) {
    invalid(`${label} muss eines von ${allowed.join(', ')} sein.`)
  }
  return raw as string
}

export function dateField(
  body: Record<string, unknown>,
  key: string,
  label: string,
  options: { required?: boolean; nullable?: boolean } = {}
): string | null | undefined {
  if (!has(body, key) || body[key] === undefined) {
    if (options.required) invalid(`${label} fehlt.`)
    return undefined
  }
  const raw = body[key]
  if ((raw === null || raw === '') && options.nullable) return null
  if (!core.isValidDate(raw)) invalid(`${label} bitte als JJJJ-MM-TT angeben.`)
  return raw as string
}

function numberField(
  body: Record<string, unknown>,
  key: string,
  label: string,
  min: number,
  max: number
): number | null | undefined {
  if (!has(body, key) || body[key] === undefined) return undefined
  const raw = body[key]
  if (raw === null || raw === '') return null
  const n = typeof raw === 'number' ? raw : NaN
  if (!Number.isFinite(n) || n < min || n > max) {
    invalid(`${label} muss eine Zahl von ${min} bis ${max} sein.`)
  }
  return Math.round(n * 100) / 100
}

function idField(
  body: Record<string, unknown>,
  key: string,
  label: string,
  options: { required?: boolean; nullable?: boolean } = {}
): number | null | undefined {
  if (!has(body, key) || body[key] === undefined) {
    if (options.required) invalid(`${label} fehlt.`)
    return undefined
  }
  const raw = body[key]
  if (raw === null && options.nullable) return null
  const n = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw
  if (!Number.isInteger(n) || (n as number) <= 0) {
    invalid(`${label} ist ungültig.`)
  }
  return n as number
}

/** Path parameter `:id` → positive integer, else 404 with `notFound`. */
export function pathId(raw: unknown, notFound: () => never): number {
  const s = String(raw ?? '')
  const id = Number(s)
  if (!/^\d+$/.test(s) || !Number.isSafeInteger(id) || id <= 0) notFound()
  return id
}

export function bodyOf(req: Request): Record<string, unknown> {
  const b = req.body
  if (!b || typeof b !== 'object' || Array.isArray(b)) {
    invalid('Die Anfrage braucht ein JSON-Objekt.')
  }
  return b as Record<string, unknown>
}

const contractAliases = {
  wageMode: 'wage_mode',
  responsibilityLevelId: 'responsibility_level_id',
  surchargeProfileId: 'surcharge_profile_id',
  hourlyWageCents: 'hourly_wage_cents',
  benefitCents: 'benefit_cents',
  benefitKind: 'benefit_kind',
  benefitConfirmed: 'benefit_confirmed',
} as const

function contractBody(body: Plain): Plain {
  const normalized = { ...body }
  for (const [field, alias] of Object.entries(contractAliases)) {
    if (!has(body, alias)) continue
    if (has(body, field) && body[field] !== body[alias]) {
      invalid(`Bitte für ${field} nur einen Wert angeben.`)
    }
    normalized[field] = body[alias]
  }
  return normalized
}

function optionalBenefitCents(
  body: Plain,
  key: string,
  label: string
): number | undefined | null {
  const value = body[key]
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    invalid(
      `${label} bitte in ganzen, nicht negativen Cent angeben.`,
      'invalid_benefit'
    )
  }
  return value
}

function contractBenefitInput(
  body: Plain,
  base: ContractBenefitBase | null
): ContractBenefits {
  const fields: ContractBenefits = {}
  const meals = body['meals']
  if (meals !== undefined) {
    if (meals !== null && (typeof meals !== 'object' || Array.isArray(meals))) {
      invalid(
        'Bitte die Mahlzeiten als Frühstück, Mittagessen und Abendessen angeben.',
        'invalid_benefit'
      )
    }
    if (meals === null) {
      Object.assign(fields, {
        mealBreakfast: false,
        mealLunch: false,
        mealDinner: false,
      })
    } else {
      for (const [meal, value] of Object.entries(meals)) {
        if (
          !Object.hasOwn(lohn.MEAL_FIELDS, meal) ||
          typeof value !== 'boolean'
        ) {
          invalid(
            'Bitte für jede Mahlzeit wahr oder falsch angeben.',
            'invalid_benefit'
          )
        }
        const field = lohn.MEAL_FIELDS[meal] as
          | 'mealBreakfast'
          | 'mealLunch'
          | 'mealDinner'
        fields[field] = value
      }
    }
  }
  const cents = optionalBenefitCents(body, 'benefitCents', 'Sachbezug')
  const kind = oneOf(
    body,
    'benefitKind',
    'Sachbezugsart',
    ['gutschein', 'sonstiges'],
    { nullable: true }
  ) as EmployeeContract['benefitKind'] | undefined
  const confirmed = body['benefitConfirmed']
  if (confirmed !== undefined && typeof confirmed !== 'boolean') {
    invalid(
      'Bitte für die Bestätigung des Sachbezugs wahr oder falsch angeben.',
      'invalid_benefit'
    )
  }
  const amount = cents !== undefined ? cents : base?.benefitCents ?? null
  const effectiveKind =
    kind !== undefined
      ? kind
      : amount === null
      ? null
      : base?.benefitKind ?? null
  if (amount === null && (effectiveKind !== null || confirmed === true)) {
    invalid(
      'Art und Bestätigung des Sachbezugs brauchen einen Betrag.',
      'invalid_benefit'
    )
  }
  if (amount !== null && effectiveKind === null) {
    invalid(
      'Bitte zum Betrag auch die Sachbezugsart angeben.',
      'invalid_benefit'
    )
  }
  if (cents !== undefined) fields.benefitCents = cents
  if (kind !== undefined || cents === null) fields.benefitKind = effectiveKind
  if (typeof confirmed === 'boolean') fields.benefitConfirmed = confirmed
  else if (
    amount !== (base?.benefitCents ?? null) ||
    effectiveKind !== (base?.benefitKind ?? null)
  ) {
    fields.benefitConfirmed = false
  }
  return fields
}

export function contractInput(
  body: Plain,
  withConfirmation = false,
  base:
    | (ContractBenefitBase & Partial<Pick<EmployeeContract, 'wageMode'>>)
    | null = null
): ContractInput {
  const wageMode = oneOf(body, 'wageMode', 'Lohnmodell', [
    'grundlohn',
    'individuell',
  ]) as ContractInput['wageMode']
  const responsibilityLevelId = idField(
    body,
    'responsibilityLevelId',
    'Verantwortungsstufe',
    { nullable: true }
  )
  const surchargeProfileId = idField(
    body,
    'surchargeProfileId',
    'Zuschlagsprofil',
    { nullable: true }
  )
  const followBaseRate = (wageMode ?? base?.wageMode) === 'grundlohn'
  const result = core.checkContractFields({
    employmentType: body['employmentType'],
    weeklyHours: body['weeklyHours'],
    hourlyWageCents: followBaseRate ? null : body['hourlyWageCents'],
    employmentConfirmed: withConfirmation
      ? body['employmentConfirmed']
      : undefined,
  })
  if (result.message) invalid(result.message)
  return {
    ...result.fields,
    ...contractBenefitInput(body, base),
    ...(wageMode === undefined ? {} : { wageMode }),
    ...(responsibilityLevelId === undefined ? {} : { responsibilityLevelId }),
    ...(surchargeProfileId === undefined ? {} : { surchargeProfileId }),
  }
}

function contractConfirmation(
  base: EmployeeContract | null,
  fields: ContractInput
): ContractInput {
  const previousType = base?.employmentType ?? null
  const type =
    fields.employmentType === undefined ? previousType : fields.employmentType
  if (fields.employmentConfirmed === true && type === null) {
    invalid('Eine offene Beschäftigungsart kann nicht bestätigt werden.')
  }
  if (fields.employmentConfirmed === undefined && type !== previousType) {
    return { ...fields, employmentConfirmed: false }
  }
  return fields
}

export function assertValidFromWithinEmployment(
  validFrom: string,
  entry: string | null,
  exit: string | null
): void {
  if (!core.validFromWithinEmployment(validFrom, entry, exit)) {
    invalid(
      '„Gültig ab“ muss innerhalb der Beschäftigungszeit liegen.',
      'valid_from_outside_employment'
    )
  }
}

export function employeeNotFound(): never {
  throw new DienstplanError(
    404,
    'employee_not_found',
    'Mitarbeiter nicht gefunden.'
  )
}

function contractNotFound(): never {
  throw new DienstplanError(
    404,
    'contract_not_found',
    'Vertragsstand nicht gefunden.'
  )
}

function shiftNotFound(): never {
  throw new DienstplanError(404, 'shift_not_found', 'Schicht nicht gefunden.')
}

function shiftBatchNotFound(): never {
  throw new DienstplanError(
    404,
    'shift_batch_not_found',
    'Wiederholung nicht gefunden.'
  )
}

function absenceNotFound(): never {
  throw new DienstplanError(
    404,
    'absence_not_found',
    'Abwesenheit nicht gefunden.'
  )
}

function templateNotFound(): never {
  throw new DienstplanError(
    404,
    'template_not_found',
    'Schichtvorlage nicht gefunden.'
  )
}

/** `?from=&to=` - both required, `from ≤ to`, at most `MAX_RANGE_DAYS`. */
export function parseRange(
  query: Record<string, unknown>,
  limit = { days: MAX_RANGE_DAYS, label: `${MAX_RANGE_DAYS} Tage` }
): {
  from: string
  to: string
} {
  const from = query['from']
  const to = query['to']
  if (!core.isValidDate(from) || !core.isValidDate(to)) {
    invalid(
      'Zeitraum bitte als from und to (JJJJ-MM-TT) angeben.',
      'invalid_range'
    )
  }
  const days = core.daysInclusive(from, to)
  if (days < 1)
    invalid('„from“ muss vor oder gleich „to“ sein.', 'invalid_range')
  if (days > limit.days) {
    invalid(
      `Der Zeitraum darf höchstens ${limit.label} lang sein.`,
      'invalid_range'
    )
  }
  return { from: from as string, to: to as string }
}

function parseRepeatPattern(raw: unknown): RepeatPatternRow[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    invalid('Bitte mindestens eine Zeile für das Wochenmuster angeben.')
  }
  return raw.map((entry, index) => {
    const line = `Musterzeile ${index + 1}`
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      invalid(`${line} ist ungültig.`)
    }
    const row = entry as Record<string, unknown>
    const employeeId = idField(row, 'employeeId', `${line}: Mitarbeiter`, {
      required: true,
    }) as number
    const weekdays = row['weekdays']
    if (
      !Array.isArray(weekdays) ||
      weekdays.length === 0 ||
      weekdays.some((d) => !Number.isInteger(d) || d < 1 || d > 7)
    ) {
      invalid(`${line}: Bitte mindestens einen Wochentag (1–7) angeben.`)
    }
    return {
      employeeId,
      weekdays: [...new Set<number>(weekdays)],
      startTime: row['startTime'] as string,
      endTime: row['endTime'] as string,
      breakMinutes: (row['breakMinutes'] ?? 0) as number,
    }
  })
}

function parseYear(raw: unknown, fallback: number): number {
  if (raw === undefined || raw === '') return fallback
  const s = String(raw)
  if (!/^\d{4}$/.test(s) || Number(s) < 2000 || Number(s) > 2100) {
    invalid('Jahr bitte als JJJJ (2000-2100) angeben.', 'invalid_year')
  }
  return Number(s)
}

/** Sort: Verkauf first, then the other areas in `AREAS` order, then name. */
export function byAreaAndName(a: Employee, b: Employee): number {
  const ai = core.AREAS.indexOf(a.area)
  const bi = core.AREAS.indexOf(b.area)
  if (ai !== bi) return ai - bi
  return a.displayName.localeCompare(b.displayName, 'de')
}

// ---------------------------------------------------------------- service

/**
 * Aktive Personen und ausgeschiedene mit Einträgen im Zeitraum.
 * Die Stundenübersicht ergänzt ausgeschiedene Personen mit Monatszulage oder Sachbezug.
 */
function shownEmployees(
  employees: Employee[],
  shifts: Shift[],
  absences: Absence[],
  hasMonthlyPay?: (employee: Employee) => boolean
): Employee[] {
  const withEntries = new Set<number>([
    ...shifts.map((s) => s.employeeId),
    ...absences.map((a) => a.employeeId),
  ])
  return employees
    .filter((e) => e.active || withEntries.has(e.id) || hasMonthlyPay?.(e))
    .sort(byAreaAndName)
}

/**
 * Schichten ab `from`, dazu die vom Vortag, die über Mitternacht in `from`
 * hineinreichen (TASK-075). Die Abfrage holt dafür den Vortag mit.
 */
function shiftsFrom(shifts: Shift[], from: string): Shift[] {
  return shifts.filter(
    (s) =>
      s.date >= from ||
      core
        .shiftMinutesByDate(s)
        .some(
          (d: { date: string; minutes: number }) =>
            d.date >= from && d.minutes > 0
        )
  )
}

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/
const hoursYearOk = (year: number) => year >= 2000 && year <= 2100

export function hoursMonth(
  value: unknown
): { from: string; to: string } | null {
  const match =
    typeof value === 'string' && value.length === 7
      ? MONTH_RE.exec(value)
      : null
  return match && hoursYearOk(Number(match[1]))
    ? core.monthOf(`${value}-01`)
    : null
}

export function hoursArea(area: unknown): string {
  if (area === undefined || area === '' || area === 'alle') return 'alle'
  if (!(core.AREAS as readonly unknown[]).includes(area)) {
    invalid(
      `Bereich bitte als ${core.AREAS.join(', ')} oder alle angeben.`,
      'invalid_area'
    )
  }
  return area as string
}

/**
 * `?week=JJJJ-MM-TT` (ein Tag der Woche) → Woche und Monat ihres
 * Donnerstags; `?month=JJJJ-MM` → nur der Monat. Jahre 2000-2100.
 */
function parseHoursPeriods(query: Record<string, unknown>): {
  week?: { from: string; to: string }
  month: { from: string; to: string }
} {
  const week = query['week']
  const month = query['month']
  const bad = (): never =>
    invalid(
      'Zeitraum bitte als week=JJJJ-MM-TT oder month=JJJJ-MM angeben.',
      'invalid_period'
    )
  if (week !== undefined && month === undefined) {
    if (!core.isValidDate(week)) bad()
    const day = week as string
    if (!hoursYearOk(Number(day.slice(0, 4)))) bad()
    return { week: core.weekOf(day), month: core.weekMonth(day) }
  }
  if (month !== undefined && week === undefined) {
    const range = hoursMonth(month)
    if (range) return { month: range }
  }
  return bad()
}

async function loadWages(transaction?: Transaction) {
  const [wageRates, levels] = await Promise.all([
    WageRate.findAll({
      order: [['validFrom', 'ASC']],
      transaction,
      logging: false,
    }),
    loadLevels(transaction),
  ])
  return { wageRates, levels }
}

function loadLevels(transaction?: Transaction) {
  return ResponsibilityLevel.findAll({
    include: [{ association: 'versions' }],
    order: [
      ['name', 'ASC'],
      ['versions', 'validFrom', 'ASC'],
    ],
    transaction,
    logging: false,
  })
}

function surchargeProfileNotFound(): never {
  throw new DienstplanError(
    404,
    'surcharge_profile_not_found',
    'Zuschlagsprofil nicht gefunden.'
  )
}

function surchargeRuleInput(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    invalid('Jede Zuschlagsregel muss ein JSON-Objekt sein.')
  }
  const body = raw as Plain
  const time = (field: string) => {
    const value = body[field]
    if (value == null || value === '') return null
    if (!core.isValidTime(value)) {
      invalid('Uhrzeiten im Zuschlagsfenster bitte als HH:MM angeben.')
    }
    return value as string
  }
  const percent = body['percent']
  if (
    typeof percent !== 'number' ||
    !/^\d{1,3}(\.\d{1,2})?$/.test(String(percent))
  ) {
    invalid(
      'Der Zuschlag muss zwischen 0 und 999,99 Prozent liegen und darf höchstens zwei Nachkommastellen haben.'
    )
  }
  const requiresStartBeforeMidnight = body['requiresStartBeforeMidnight']
  if (
    requiresStartBeforeMidnight !== undefined &&
    typeof requiresStartBeforeMidnight !== 'boolean'
  ) {
    invalid('„Nur bei Beginn vor 0 Uhr“ muss wahr oder falsch sein.')
  }
  return {
    kind: oneOf(body, 'kind', 'Zuschlagsart', lohn.SURCHARGE_KINDS, {
      required: true,
    }) as string,
    fromTime: time('fromTime'),
    toTime: time('toTime'),
    validFrom: dateField(body, 'validFrom', '„Gültig ab“', {
      required: true,
    }) as string,
    percent,
    requiresStartBeforeMidnight: requiresStartBeforeMidnight === true,
  }
}

function surchargeRuleInputs(raw: unknown, required: boolean) {
  if (raw === undefined && !required) return []
  if (!Array.isArray(raw) || (required && raw.length === 0)) {
    invalid('Bitte mindestens eine Zuschlagsregel angeben.')
  }
  const rules = raw.map(surchargeRuleInput)
  const keys = new Set(rules.map((rule) => `${rule.kind}:${rule.validFrom}`))
  if (keys.size !== rules.length) {
    invalid('Je Zuschlagsart und Datum ist nur eine Regel möglich.')
  }
  return rules
}

function loadSurchargeProfiles(transaction?: Transaction, id?: number) {
  return SurchargeProfile.findAll({
    ...(id === undefined ? {} : { where: { id } }),
    include: ['rules'],
    order: [
      ['name', 'ASC'],
      ['rules', 'validFrom', 'ASC'],
      ['rules', 'id', 'ASC'],
    ],
    transaction,
    logging: false,
  })
}

function wageRateNotFound(): never {
  throw new DienstplanError(
    404,
    'wage_rate_not_found',
    'Grundlohn-Eintrag nicht gefunden.'
  )
}

function levelNotFound(): never {
  throw new DienstplanError(
    404,
    'responsibility_level_not_found',
    'Verantwortungsstufe nicht gefunden.'
  )
}

function levelRateNotFound(): never {
  throw new DienstplanError(
    404,
    'responsibility_level_rate_not_found',
    'Zulage nicht gefunden.'
  )
}

function centsField(
  body: Plain,
  key: string,
  label: string,
  max: number
): number | null | undefined {
  if (!has(body, key)) return undefined
  const value = body[key]
  if (value === null) return null
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > max
  ) {
    invalid(`${label} bitte in Cent als ganze Zahl von 1 bis ${max} angeben.`)
  }
  return value
}

function translateWageConflict(error: unknown, message: string): never {
  if (error instanceof UniqueConstraintError) invalid(message)
  throw error
}

function wageRateData(row: WageRate) {
  return {
    ...row.get(),
    minimumWage: lohn.minimumWageCheck(row.hourlyCents, row.validFrom),
  }
}

function wageWarnings(check: {
  warning: Warning | null
}): Warning[] | undefined {
  return check.warning ? [check.warning] : undefined
}

export class DienstplanService {
  private readonly financeDir: string
  private readonly log: (message: string) => void

  constructor(private readonly options: DienstplanOptions = {}) {
    this.financeDir =
      options.financeDir ||
      process.env['HQ_FINANCE_DIR'] ||
      finance.defaultFinanceDir()
    this.log = options.log ?? ((m) => console.warn(`[WARN] ${m}`))
  }

  today(): string {
    const t = this.options.today
    if (typeof t === 'function') return t()
    return t || berlinToday()
  }

  /**
   * Ruhetage: `closed_weekdays` aus `config/targets.json`, sonst Montag.
   * Read on each call - the file is small and may change with an hq sync.
   */
  closedWeekdays(): { weekdays: number[]; source: 'config' | 'default' } {
    const file = path.join(this.financeDir, 'config', 'targets.json')
    let raw: unknown = null
    try {
      if (fs.existsSync(file)) raw = JSON.parse(fs.readFileSync(file, 'utf-8'))
    } catch (error) {
      this.log(
        `Dienstplan: ${file} not readable (${
          (error as Error).message
        }) - Ruhetag Montag`
      )
    }
    return core.closedWeekdaysFrom(raw)
  }

  /**
   * Z14: Kalender der Bäckerei (`kalender.yaml`) oder `null` - nie ein
   * Grund, den Dienstplan nicht zu zeigen.
   */
  calendarData(): unknown | null {
    if (!this.options.calendar) return null
    try {
      return this.options.calendar() ?? null
    } catch (error) {
      this.log(
        `Dienstplan: Kalender nicht lesbar (${
          (error as Error).message
        }) - Ruhetag und Feiertage wie ohne Kalender`
      )
      return null
    }
  }

  // ------------------------------------------------------------ employees

  async listEmployees(): Promise<ServiceResult> {
    const today = this.today()
    const [rows, wages] = await Promise.all([
      Employee.findAll({ include: ['contracts'] }),
      loadWages(),
    ])
    return {
      data: rows
        .sort(byAreaAndName)
        .map((e) => plainEmployee(e, today, undefined, wages)),
    }
  }

  private async loadEmployee(
    id: number,
    transaction?: Transaction
  ): Promise<Employee> {
    const row = await Employee.findByPk(id, { transaction })
    if (!row) employeeNotFound()
    return row
  }

  private async employeeInput(
    body: Record<string, unknown>,
    create: boolean,
    transaction: Transaction,
    selfId?: number
  ): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = {}
    const displayName = text(body, 'displayName', 'Name', MAX_NAME, {
      required: create,
    })
    if (displayName === null) invalid('Name fehlt.')
    if (displayName !== undefined) out['displayName'] = displayName
    const area = oneOf(body, 'area', 'Bereich', core.AREAS, {
      required: create,
    })
    if (area !== undefined) out['area'] = area
    if (has(body, 'color') && body['color'] !== undefined) {
      const c = body['color']
      if (
        c !== null &&
        c !== '' &&
        (typeof c !== 'string' || !COLOR_RE.test(c))
      ) {
        invalid('Farbe bitte als #RRGGBB angeben.')
      }
      out['color'] = c === '' ? null : c
    }
    const entry = dateField(body, 'entryDate', 'Eintrittsdatum', {
      nullable: true,
    })
    if (entry !== undefined) out['entryDate'] = entry
    const exit = dateField(body, 'exitDate', 'Austrittsdatum', {
      nullable: true,
    })
    if (exit !== undefined) out['exitDate'] = exit
    if (has(body, 'active') && body['active'] !== undefined) {
      if (typeof body['active'] !== 'boolean') {
        invalid('„active“ muss true oder false sein.')
      }
      out['active'] = body['active']
    }
    const note = text(body, 'note', 'Notiz', MAX_NOTE, { multiline: true })
    if (note !== undefined) out['note'] = note
    const userId = idField(body, 'userId', 'Benutzerkonto', { nullable: true })
    if (userId !== undefined) {
      if (userId !== null) {
        const user = await User.findByPk(userId, { transaction })
        if (!user) {
          throw new DienstplanError(
            400,
            'user_not_found',
            'Das Benutzerkonto gibt es nicht.'
          )
        }
        const other = await Employee.findOne({
          where: {
            userId,
            ...(selfId ? { id: { [Op.ne]: selfId } } : {}),
          },
          transaction,
        })
        if (other) {
          throw new DienstplanError(
            409,
            'user_linked',
            'Dieses Benutzerkonto ist schon mit einem anderen Mitarbeiter verknüpft.'
          )
        }
      }
      out['userId'] = userId
    }
    return out
  }

  /** Audit data of an employee change: no display name, no note. */
  private employeeAuditData(
    before: Plain | null,
    changes: Record<string, unknown>
  ): Record<string, unknown> {
    const data: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(changes)) {
      if (key === 'note') {
        data['noteChanged'] = true
        continue
      }
      if (key === 'displayName') {
        data['nameChanged'] = true
        continue
      }
      data[key] = before ? { from: before[key] ?? null, to: value } : value
    }
    return data
  }

  async createEmployee(req: Request): Promise<ServiceResult> {
    const body = contractBody(bodyOf(req))
    const today = this.today()
    const fields = contractInput(body)
    return getSequelize().transaction(async (transaction) => {
      const input = await this.employeeInput(body, true, transaction)
      const entry = (input['entryDate'] as string | null) ?? null
      const exit = (input['exitDate'] as string | null) ?? null
      if (entry && exit && exit < entry) {
        invalid('Das Austrittsdatum liegt vor dem Eintrittsdatum.')
      }
      const validFrom = entry ?? today
      assertValidFromWithinEmployment(validFrom, entry, exit)
      const created = await Employee.create(
        input as unknown as Parameters<typeof Employee.create>[0],
        { transaction }
      )
      await audit(
        req,
        'create',
        'employee',
        created.id,
        this.employeeAuditData(null, input),
        { transaction }
      )
      const contract = await this.saveContract(
        req,
        created.id,
        validFrom,
        fields,
        transaction
      )
      await this.mirrorContract(created, today, transaction, [contract])
      const wages = await loadWages(transaction)
      assertExitDateForAllowance(created, [contract], today, wages)
      return {
        status: 201,
        data: plainEmployee(created, today, [contract], wages),
        warnings: wageWarnings(lohn.minimumWageAt(contract, validFrom, wages)),
      }
    })
  }

  async updateEmployee(req: Request): Promise<ServiceResult> {
    const id = pathId(req.params['id'], employeeNotFound)
    const body = contractBody(bodyOf(req))
    const today = this.today()
    return getSequelize().transaction(async (transaction) => {
      const employee = await this.loadEmployee(id, transaction)
      const contracts = await this.contractRows(id, transaction)
      const before = plainEmployee(employee, today, contracts)
      const current: EmployeeContract | null = core.contractAt(contracts, today)
      const input = await this.employeeInput(body, false, transaction, id)
      const changes: Record<string, unknown> = {}
      for (const [key, value] of Object.entries(input)) {
        if (before[key] !== value) changes[key] = value
      }
      const entry = (
        has(changes, 'entryDate') ? changes['entryDate'] : employee.entryDate
      ) as string | null
      const exit = (
        has(changes, 'exitDate') ? changes['exitDate'] : employee.exitDate
      ) as string | null
      const [first, next] = contracts
      // The first state follows the entry date: later (it may not start
      // before the employment) and earlier when it started on the old entry
      // date - otherwise the new days would have no state ("offen").
      const moveFirst =
        first &&
        entry &&
        has(changes, 'entryDate') &&
        (first.validFrom < entry ||
          (entry < first.validFrom &&
            first.validFrom === (employee.entryDate ?? null)))
      if (entry && exit && exit < entry) {
        invalid('Das Austrittsdatum liegt vor dem Eintrittsdatum.')
      }
      if (moveFirst && next && entry >= next.validFrom) {
        throw new DienstplanError(
          409,
          'contract_conflict',
          'Das neue Eintrittsdatum erreicht oder überschreitet den nächsten Vertragsstand.'
        )
      }
      if (
        has(changes, 'exitDate') &&
        exit &&
        contracts.some(
          (c) => (moveFirst && c === first ? entry : c.validFrom) > exit
        )
      ) {
        throw new DienstplanError(
          409,
          'contracts_after_exit',
          'Nach dem neuen Austrittsdatum liegen noch Vertragsstände.'
        )
      }
      if (has(changes, 'entryDate') || has(changes, 'exitDate')) {
        await this.assertEntriesInside(id, entry, exit, transaction)
        const outside = [
          ...(entry ? [{ validFrom: { [Op.lt]: entry } }] : []),
          ...(exit ? [{ validFrom: { [Op.gt]: exit } }] : []),
        ]
        if (
          outside.length &&
          (await EmployeeTaxProfile.count({
            where: { employeeId: id, [Op.or]: outside },
            transaction,
            logging: false,
          }))
        ) {
          throw new DienstplanError(
            409,
            'tax_profiles_outside_employment',
            'Außerhalb der neuen Beschäftigungszeit liegen noch Steuer- und SV-Merkmale. Bitte prüfe zuerst diese Stände.'
          )
        }
      }
      // Ein Bereichswechsel lässt die Schichten stehen (Schichten gibt es in
      // allen Bereichen); sie zählen danach nur nicht mehr zum Verkauf.
      if (changes['active'] === false) {
        // Auch eine Nachtschicht von gestern, die heute noch läuft (TASK-075).
        const upcoming = shiftsFrom(
          await Shift.findAll({
            where: {
              employeeId: id,
              date: { [Op.gte]: core.addDays(today, -1) },
            },
            transaction,
          }),
          today
        ).length
        if (upcoming > 0) {
          throw new DienstplanError(
            409,
            'has_shifts',
            `Es gibt noch ${upcoming} kommende Schicht(en). Bitte erst löschen, dann deaktivieren.`
          )
        }
      }

      if (Object.keys(changes).length > 0) {
        await employee.update(changes, { transaction })
        const action =
          changes['active'] === false
            ? 'deactivate'
            : changes['active'] === true
            ? 'reactivate'
            : 'update'
        await audit(
          req,
          action,
          'employee',
          id,
          this.employeeAuditData(before, changes),
          { transaction }
        )
      }
      if (moveFirst) {
        await this.saveContract(req, id, entry, {}, transaction, first)
      }
      const correction = body['correction'] === true
      const validFrom =
        !correction &&
        [
          'employmentType',
          'employmentConfirmed',
          'weeklyHours',
          'meals',
          ...Object.keys(contractAliases),
        ].some((key) => has(body, key))
          ? dateField(body, 'validFrom', '„Gültig ab“', { nullable: true })
          : null
      const base: EmployeeContract | null = validFrom
        ? core.contractAt(contracts, validFrom)
        : current
      const checked = contractConfirmation(
        base,
        contractInput(body, true, base)
      )
      const edits: ContractInput =
        validFrom && !base ? checked : core.changedContractFields(base, checked)
      const hasEdits = Object.keys(edits).length > 0
      if (hasEdits) {
        if (
          has(body, 'correction') &&
          typeof body['correction'] !== 'boolean'
        ) {
          invalid('„correction“ muss true oder false sein.')
        }
        if (correction) {
          if (!current) {
            throw new DienstplanError(
              409,
              'no_current_contract',
              'Heute gilt kein Vertragsstand, der korrigiert werden kann.'
            )
          }
          await this.saveContract(
            req,
            id,
            current.validFrom,
            edits,
            transaction,
            current
          )
        } else {
          if (!validFrom) {
            invalid(
              'Ab wann gilt die Änderung? Bitte „gültig ab“ angeben.',
              'valid_from_required'
            )
          }
          assertValidFromWithinEmployment(validFrom, entry, exit)
          const existing = base?.validFrom === validFrom ? base : undefined
          const saved = await this.saveContract(
            req,
            id,
            validFrom,
            existing
              ? edits
              : {
                  ...contractValues(base),
                  wageMode: base?.wageMode,
                  responsibilityLevelId: base?.responsibilityLevelId,
                  surchargeProfileId: base?.surchargeProfileId,
                  employmentConfirmed: base?.employmentConfirmed,
                  mealBreakfast: base?.mealBreakfast,
                  mealLunch: base?.mealLunch,
                  mealDinner: base?.mealDinner,
                  benefitCents: base?.benefitCents,
                  benefitKind: base?.benefitKind,
                  benefitConfirmed: base?.benefitConfirmed,
                  ...edits,
                },
            transaction,
            existing
          )
          if (!existing) contracts.push(saved)
        }
      }
      if (moveFirst || hasEdits) {
        await this.mirrorContract(employee, today, transaction, contracts)
      }
      const wages = await loadWages(transaction)
      if (changes['active'] === false || has(changes, 'exitDate')) {
        assertExitDateForAllowance(employee, contracts, today, wages)
      }
      const effectiveDate =
        validFrom ?? (correction ? current?.validFrom : null) ?? today
      const terms = core.contractAt(contracts, effectiveDate)
      const warnings = [
        ...(wageWarnings(lohn.minimumWageAt(terms, effectiveDate, wages)) ??
          []),
        ...(terms && hasEdits
          ? this.salaryConversionWarnings(contracts, terms, wages)
          : []),
      ]
      return {
        data: plainEmployee(employee, today, contracts, wages),
        warnings: warnings.length ? warnings : undefined,
      }
    })
  }

  /** 409 if a shift or absence would fall outside the new employment period. */
  private async assertEntriesInside(
    employeeId: number,
    entry: string | null,
    exit: string | null,
    transaction: Transaction
  ): Promise<void> {
    const outside: unknown[] = []
    if (entry) outside.push({ [Op.lt]: entry })
    if (exit) outside.push({ [Op.gt]: exit })
    if (outside.length === 0) return
    let shifts = await Shift.count({
      where: { employeeId, date: { [Op.or]: outside } },
      transaction,
    })
    if (exit) {
      // Eine Schicht über Mitternacht am Austrittstag endet danach (TASK-075).
      const onExit = await Shift.findAll({
        where: { employeeId, date: exit },
        transaction,
      })
      shifts += onExit.filter((s) =>
        core.shiftMinutesByDate(s).some((d) => d.date > exit && d.minutes > 0)
      ).length
    }
    const absenceWhere: WhereOptions<Absence>[] = []
    if (entry) absenceWhere.push({ startDate: { [Op.lt]: entry } })
    if (exit) absenceWhere.push({ endDate: { [Op.gt]: exit } })
    const absences = await Absence.count({
      where: { employeeId, [Op.or]: absenceWhere },
      transaction,
    })
    if (shifts + absences > 0) {
      throw new DienstplanError(
        409,
        'entries_outside_employment',
        `Außerhalb der neuen Beschäftigungszeit liegen noch ${shifts} Schicht(en) und ${absences} Abwesenheit(en). Bitte erst anpassen.`
      )
    }
  }

  // ------------------------------------------------------- Grundlohn und Stufen

  async listSurchargeProfiles(req: Request): Promise<ServiceResult> {
    const raw = req.params['id']
    const id =
      raw === undefined ? undefined : pathId(raw, surchargeProfileNotFound)
    const rows = await loadSurchargeProfiles(undefined, id)
    if (id === undefined) return { data: rows }
    if (!rows.length) surchargeProfileNotFound()
    return { data: rows[0] }
  }

  async surchargeProposal(req: Request): Promise<ServiceResult> {
    const date =
      dateField(req.query, 'validFrom', '„Gültig ab“') ?? this.today()
    const rules = lohn.proposedSurchargeRules(date)
    return {
      data: { validFrom: date, status: rules ? 'ok' : 'no-config', rules },
    }
  }

  async writeSurchargeProfile(
    req: Request,
    action: 'create' | 'update' | 'delete'
  ): Promise<ServiceResult> {
    return getSequelize().transaction(async (transaction) => {
      const options = { transaction, logging: false }
      const id =
        action === 'create'
          ? undefined
          : pathId(req.params['id'], surchargeProfileNotFound)
      const row =
        id === undefined
          ? undefined
          : (await loadSurchargeProfiles(transaction, id))[0]
      if (id !== undefined && !row) surchargeProfileNotFound()
      if (action === 'delete' && row) {
        try {
          await row.destroy(options)
        } catch (error) {
          if (!(error instanceof ForeignKeyConstraintError)) throw error
          throw new DienstplanError(
            409,
            'surcharge_profile_in_use',
            'Das Zuschlagsprofil wird in einem Vertragsstand verwendet.'
          )
        }
        await audit(req, 'delete', 'surcharge_profile', row.id, {}, options)
        return { data: { id: row.id, deleted: true } }
      }

      const body = bodyOf(req)
      const name = text(body, 'name', 'Name des Zuschlagsprofils', MAX_NAME, {
        required: action === 'create' || has(body, 'name'),
      })
      const rules = surchargeRuleInputs(body['rules'], action === 'create')
      const latest = row?.rules?.at(-1)?.validFrom
      if (latest && rules.some((rule) => rule.validFrom <= latest)) {
        invalid(
          'Neue Zuschlagsregeln brauchen ein Datum nach dem letzten Regelstand.'
        )
      }

      const renamed = name !== undefined && name !== row?.name
      let profile: SurchargeProfile
      try {
        profile =
          row ??
          (await SurchargeProfile.create({ name: name as string }, options))
        if (row && renamed) await row.update({ name }, options)
      } catch (error) {
        if (!(error instanceof UniqueConstraintError)) throw error
        invalid('Diesen Namen gibt es bereits.')
      }
      if (rules.length) {
        await SurchargeRule.bulkCreate(
          rules.map((rule) => ({ ...rule, profileId: profile.id })),
          options
        )
      }
      if (!row || rules.length || renamed) {
        await audit(req, action, 'surcharge_profile', profile.id, {}, options)
      }
      const [data] = await loadSurchargeProfiles(transaction, profile.id)
      return { status: action === 'create' ? 201 : 200, data }
    })
  }

  async listWageRates(): Promise<ServiceResult> {
    const rows = await WageRate.findAll({
      order: [['validFrom', 'ASC']],
      logging: false,
    })
    return { data: rows.map(wageRateData) }
  }

  async writeWageRate(
    req: Request,
    action: 'create' | 'update' | 'delete'
  ): Promise<ServiceResult> {
    return getSequelize().transaction(async (transaction) => {
      const options = { transaction, logging: false }
      const row =
        action === 'create'
          ? null
          : await WageRate.findByPk(
              pathId(req.params['id'], wageRateNotFound),
              options
            )
      if (action !== 'create' && !row) wageRateNotFound()
      if (action === 'delete' && row) {
        await row.destroy(options)
        await audit(
          req,
          action,
          'wage_rate',
          row.id,
          { validFrom: row.validFrom },
          options
        )
        return { data: { id: row.id, deleted: true } }
      }
      const body = bodyOf(req)
      const validFrom =
        dateField(body, 'validFrom', '„Gültig ab“', { required: !row }) ??
        row?.validFrom
      const hourlyCents = centsField(
        body,
        'hourlyCents',
        'Grundlohn',
        lohn.MAX_HOURLY_WAGE_CENTS
      )
      const amount = hourlyCents === undefined ? row?.hourlyCents : hourlyCents
      if (!validFrom || amount == null)
        invalid('Bitte Datum und Grundlohn angeben.')
      const values = { validFrom, hourlyCents: amount }
      const changed =
        !row || row.validFrom !== validFrom || row.hourlyCents !== amount
      const saved = await (row
        ? row.update(values, options)
        : WageRate.create(values, options)
      ).catch((error) =>
        translateWageConflict(
          error,
          'Für dieses Datum gibt es schon einen Grundlohn.'
        )
      )
      if (changed)
        await audit(req, action, 'wage_rate', saved.id, { validFrom }, options)
      const data = wageRateData(saved)
      return {
        status: row ? 200 : 201,
        data,
        warnings: wageWarnings(data.minimumWage),
      }
    })
  }

  async listResponsibilityLevels(): Promise<ServiceResult> {
    return { data: await loadLevels() }
  }

  async writeResponsibilityLevel(
    req: Request,
    action: 'create' | 'update' | 'delete'
  ): Promise<ServiceResult> {
    return getSequelize().transaction(async (transaction) => {
      const options = { transaction, logging: false }
      const row =
        action === 'create'
          ? null
          : await ResponsibilityLevel.findByPk(
              pathId(req.params['id'], levelNotFound),
              options
            )
      if (action !== 'create' && !row) levelNotFound()
      if (action === 'delete' && row) {
        try {
          await row.destroy(options)
        } catch (error) {
          if (!(error instanceof ForeignKeyConstraintError)) throw error
          throw new DienstplanError(
            409,
            'responsibility_level_in_use',
            'Diese Stufe wird in einem Vertragsstand verwendet und kann deshalb nicht gelöscht werden.'
          )
        }
        await audit(req, action, 'responsibility_level', row.id, null, options)
        return { data: { id: row.id, deleted: true } }
      }
      const name = text(bodyOf(req), 'name', 'Name der Stufe', MAX_NAME, {
        required: true,
      }) as string
      const changed = !row || row.name !== name
      const saved = await (row
        ? row.update({ name }, options)
        : ResponsibilityLevel.create({ name }, options)
      ).catch((error) =>
        translateWageConflict(
          error,
          'Eine Stufe mit diesem Namen gibt es schon.'
        )
      )
      if (changed)
        await audit(
          req,
          action,
          'responsibility_level',
          saved.id,
          null,
          options
        )
      const levels = await loadLevels(transaction)
      return {
        status: row ? 200 : 201,
        data: levels.find((level) => level.id === saved.id),
      }
    })
  }

  async writeResponsibilityLevelRate(
    req: Request,
    action: 'create' | 'update' | 'delete'
  ): Promise<ServiceResult> {
    return getSequelize().transaction(async (transaction) => {
      const options = { transaction, logging: false }
      const responsibilityLevelId = pathId(req.params['id'], levelNotFound)
      if (!(await ResponsibilityLevel.findByPk(responsibilityLevelId, options)))
        levelNotFound()
      const row =
        action === 'create'
          ? null
          : await ResponsibilityLevelRate.findOne({
              where: {
                id: pathId(req.params['rateId'], levelRateNotFound),
                responsibilityLevelId,
              },
              ...options,
            })
      if (action !== 'create' && !row) levelRateNotFound()
      if (action === 'delete' && row) {
        await row.destroy(options)
        await audit(
          req,
          action,
          'responsibility_level_rate',
          row.id,
          { validFrom: row.validFrom },
          options
        )
        return { data: { id: row.id, deleted: true } }
      }
      const body = bodyOf(req)
      const validFrom =
        dateField(body, 'validFrom', '„Gültig ab“', { required: !row }) ??
        row?.validFrom
      const hourly = centsField(
        body,
        'centsPerHour',
        'Stundenzulage',
        lohn.MAX_HOURLY_WAGE_CENTS
      )
      const monthly = centsField(body, 'centsPerMonth', 'Monatszulage', 9999999)
      const centsPerHour =
        hourly === undefined ? row?.centsPerHour ?? null : hourly
      const centsPerMonth =
        monthly === undefined ? row?.centsPerMonth ?? null : monthly
      if (!validFrom || (centsPerHour === null) === (centsPerMonth === null)) {
        invalid(
          'Bitte Datum und genau eine Zulage angeben: je Stunde oder je Monat.'
        )
      }
      const values = {
        validFrom,
        centsPerHour,
        centsPerMonth,
        responsibilityLevelId,
      }
      const changed =
        !row ||
        row.validFrom !== validFrom ||
        row.centsPerHour !== centsPerHour ||
        row.centsPerMonth !== centsPerMonth
      const saved = await (row
        ? row.update(values, options)
        : ResponsibilityLevelRate.create(values, options)
      ).catch((error) =>
        translateWageConflict(
          error,
          'Für diese Stufe gibt es an diesem Datum schon eine Zulage.'
        )
      )
      if (changed) {
        await audit(
          req,
          action,
          'responsibility_level_rate',
          saved.id,
          { validFrom },
          options
        )
      }
      return { status: row ? 200 : 201, data: saved }
    })
  }

  // ------------------------------------------------------------ contracts

  private contractRows(
    employeeId: number,
    transaction?: Transaction
  ): Promise<EmployeeContract[]> {
    return EmployeeContract.findAll({
      where: { employeeId },
      order: [['validFrom', 'ASC']],
      transaction,
    })
  }

  private salaryConversionWarnings(
    contracts: EmployeeContract[],
    contract: EmployeeContract,
    wages: WageSettings
  ): Warning[] {
    const warning = lohn.salaryConversionWarning(contracts, contract, wages)
    return warning ? [warning] : []
  }

  private contractData(
    contracts: EmployeeContract[],
    index: number,
    currentId: number | undefined,
    wages: WageSettings
  ) {
    const contract = contracts[index]
    const next = contracts[index + 1]
    return {
      ...plainContract(contract),
      minimumWage: lohn.minimumWageAt(contract, contract.validFrom, wages),
      benefitWarnings: this.salaryConversionWarnings(
        contracts,
        contract,
        wages
      ),
      validTo: next ? core.addDays(next.validFrom, -1) : null,
      current: contract.id === currentId,
    }
  }

  private async saveContract(
    req: Request,
    employeeId: number,
    validFrom: string,
    input: ContractInput,
    transaction: Transaction,
    existing?: EmployeeContract
  ): Promise<EmployeeContract> {
    const options = { transaction, logging: false }
    // Inhaber (unbezahlt): Lohnfelder fest leer (TASK-091).
    const fields: ContractInput = core.withUnpaidContractValues(
      input,
      existing ?? null
    )
    if (
      existing &&
      validFrom === existing.validFrom &&
      core.contractsEqual(existing, fields)
    ) {
      return existing
    }
    if (
      fields.responsibilityLevelId != null &&
      !(await ResponsibilityLevel.findByPk(
        fields.responsibilityLevelId,
        options
      ))
    ) {
      invalid(
        'Diese Verantwortungsstufe gibt es nicht.',
        'unknown_responsibility_level'
      )
    }
    if (
      fields.surchargeProfileId != null &&
      !(await SurchargeProfile.findByPk(fields.surchargeProfileId, options))
    ) {
      invalid(
        'Dieses Zuschlagsprofil gibt es nicht.',
        'unknown_surcharge_profile'
      )
    }
    const contract = existing
      ? await existing.update({ ...fields, validFrom }, options)
      : await EmployeeContract.create(
          { ...fields, employeeId, validFrom },
          options
        )
    await audit(
      req,
      existing ? 'update' : 'create',
      'employee_contract',
      employeeId,
      { validFrom },
      { transaction }
    )
    return contract
  }

  /** Spiegel für ältere App-Versionen, nur beim Schreiben aktualisiert. */
  private async mirrorContract(
    employee: Employee,
    today: string,
    transaction: Transaction,
    contracts: EmployeeContract[]
  ): Promise<void> {
    await employee.update(contractValues(core.contractAt(contracts, today)), {
      transaction,
      logging: false,
    })
  }

  private assertContractDateFree(
    contracts: EmployeeContract[],
    validFrom: string,
    except?: number
  ): void {
    if (
      contracts.some(
        (contract) => contract.validFrom === validFrom && contract.id !== except
      )
    ) {
      throw new DienstplanError(
        409,
        'contract_exists',
        'Für dieses Datum gibt es bereits einen Vertragsstand.'
      )
    }
  }

  private async contractWarnings(
    employeeId: number,
    previousFirst: string,
    first: string,
    transaction: Transaction
  ): Promise<Warning[] | undefined> {
    if (first <= previousFirst) return undefined
    const shifts = await Shift.count({
      where: { employeeId, date: { [Op.lt]: first } },
      transaction,
    })
    if (!shifts) return undefined
    return [
      {
        code: 'shifts_before_first_contract',
        message:
          'Vor dem ersten Vertragsstand liegen Schichten. Für diese Schichten ist der Stundenlohn offen.',
      },
    ]
  }

  async listContracts(req: Request): Promise<ServiceResult> {
    const id = pathId(req.params['id'], employeeNotFound)
    const today = this.today()
    const employee = await Employee.findByPk(id, {
      include: [
        {
          association: 'contracts',
          separate: true,
          order: [['validFrom', 'ASC']],
        },
      ],
    })
    if (!employee) employeeNotFound()
    const contracts = employee.contracts ?? []
    const current: EmployeeContract | null = core.contractAt(contracts, today)
    const wages = await loadWages()
    return {
      data: contracts.map((_, index) =>
        this.contractData(contracts, index, current?.id, wages)
      ),
    }
  }

  async createContract(req: Request): Promise<ServiceResult> {
    const id = pathId(req.params['id'], employeeNotFound)
    const body = bodyOf(req)
    const today = this.today()
    return getSequelize().transaction(async (transaction) => {
      const employee = await this.loadEmployee(id, transaction)
      const validFrom = dateField(body, 'validFrom', '„Gültig ab“', {
        required: true,
      }) as string
      const fields = contractConfirmation(
        null,
        contractInput(contractBody(body), true)
      )
      assertValidFromWithinEmployment(
        validFrom,
        employee.entryDate,
        employee.exitDate
      )
      const contracts = await this.contractRows(id, transaction)
      this.assertContractDateFree(contracts, validFrom)
      const contract = await this.saveContract(
        req,
        id,
        validFrom,
        fields,
        transaction
      )
      contracts.push(contract)
      contracts.sort((a, b) => a.validFrom.localeCompare(b.validFrom))
      await this.mirrorContract(employee, today, transaction, contracts)
      const current: EmployeeContract | null = core.contractAt(contracts, today)
      const data = this.contractData(
        contracts,
        contracts.indexOf(contract),
        current?.id,
        await loadWages(transaction)
      )
      const warnings = [
        ...(wageWarnings(data.minimumWage) ?? []),
        ...data.benefitWarnings,
      ]
      return {
        status: 201,
        data,
        warnings: warnings.length ? warnings : undefined,
      }
    })
  }

  async updateContract(req: Request): Promise<ServiceResult> {
    const id = pathId(req.params['id'], employeeNotFound)
    const contractId = pathId(req.params['contractId'], contractNotFound)
    const body = bodyOf(req)
    const today = this.today()
    return getSequelize().transaction(async (transaction) => {
      const employee = await this.loadEmployee(id, transaction)
      const contracts = await this.contractRows(id, transaction)
      const contract = contracts.find((c) => c.id === contractId)
      if (!contract) contractNotFound()
      const fields = contractConfirmation(
        contract,
        contractInput(contractBody(body), true, contract)
      )
      const validFrom =
        dateField(body, 'validFrom', '„Gültig ab“') ?? contract.validFrom
      const moved = validFrom !== contract.validFrom
      if (moved) {
        assertValidFromWithinEmployment(
          validFrom,
          employee.entryDate,
          employee.exitDate
        )
        this.assertContractDateFree(contracts, validFrom, contractId)
      }
      const previousFirst = contracts[0].validFrom
      if (moved || !core.contractsEqual(contract, fields)) {
        await this.saveContract(
          req,
          id,
          validFrom,
          fields,
          transaction,
          contract
        )
        contracts.sort((a, b) => a.validFrom.localeCompare(b.validFrom))
        await this.mirrorContract(employee, today, transaction, contracts)
      }
      const current: EmployeeContract | null = core.contractAt(contracts, today)
      const data = this.contractData(
        contracts,
        contracts.indexOf(contract),
        current?.id,
        await loadWages(transaction)
      )
      const warnings = moved
        ? await this.contractWarnings(
            id,
            previousFirst,
            contracts[0].validFrom,
            transaction
          )
        : undefined
      const allWarnings = [
        ...(warnings ?? []),
        ...(wageWarnings(data.minimumWage) ?? []),
        ...data.benefitWarnings,
      ]
      return {
        data,
        warnings: allWarnings.length || warnings ? allWarnings : undefined,
      }
    })
  }

  async writeBenefitOverride(req: Request): Promise<ServiceResult> {
    const employeeId = pathId(req.params['id'], employeeNotFound)
    const rawMonth = req.params['month']
    const { month } = parseHoursPeriods({ month: rawMonth })
    const key = { employeeId, month: month.from.slice(0, 7) }
    let input: BenefitOverride | null = null
    if (req.method === 'PUT') {
      const body = bodyOf(req)
      const mealCents =
        optionalBenefitCents(body, 'mealCents', 'Verpflegung') ?? null
      const benefitCents =
        optionalBenefitCents(body, 'benefitCents', 'Sachbezug') ?? null
      if (mealCents === null && benefitCents === null) {
        invalid(
          'Bitte mindestens einen abweichenden Betrag angeben oder die Abweichung löschen.',
          'invalid_benefit'
        )
      }
      input = { mealCents, benefitCents }
    }
    return getSequelize().transaction(async (transaction) => {
      await this.loadEmployee(employeeId, transaction)
      const options = { transaction, logging: false }
      const previous = await EmployeeBenefitOverride.findOne({
        where: key,
        ...options,
      })
      if (
        input &&
        (previous?.mealCents !== input.mealCents ||
          previous?.benefitCents !== input.benefitCents)
      ) {
        if (previous) await previous.update(input, options)
        else await EmployeeBenefitOverride.create({ ...key, ...input }, options)
        await audit(
          req,
          previous ? 'update' : 'create',
          'employee_benefit_override',
          employeeId,
          { month: key.month },
          options
        )
      } else if (input === null && previous) {
        await previous.destroy(options)
        await audit(
          req,
          'delete',
          'employee_benefit_override',
          employeeId,
          { month: key.month },
          options
        )
      }
      return { data: input }
    })
  }

  async deleteContract(req: Request): Promise<ServiceResult> {
    const id = pathId(req.params['id'], employeeNotFound)
    const contractId = pathId(req.params['contractId'], contractNotFound)
    const today = this.today()
    return getSequelize().transaction(async (transaction) => {
      const employee = await this.loadEmployee(id, transaction)
      const contracts = await this.contractRows(id, transaction)
      const index = contracts.findIndex((c) => c.id === contractId)
      if (index === -1) contractNotFound()
      if (contracts.length === 1) {
        throw new DienstplanError(
          409,
          'last_contract',
          'Der einzige Vertragsstand kann nicht gelöscht werden.'
        )
      }
      const previousFirst = contracts[0].validFrom
      const [contract] = contracts.splice(index, 1)
      await contract.destroy({ transaction })
      await audit(
        req,
        'delete',
        'employee_contract',
        id,
        { validFrom: contract.validFrom },
        { transaction }
      )
      await this.mirrorContract(employee, today, transaction, contracts)
      return {
        data: { id: contractId, deleted: true },
        warnings: await this.contractWarnings(
          id,
          previousFirst,
          contracts[0].validFrom,
          transaction
        ),
      }
    })
  }

  async employeeProfile(req: Request): Promise<ServiceResult> {
    const id = pathId(req.params['id'], employeeNotFound)
    const employee = await Employee.findByPk(id, { include: ['contracts'] })
    if (!employee) employeeNotFound()
    const today = this.today()
    const year = parseYear(req.query['year'], Number(today.slice(0, 4)))
    const entitlements = await VacationEntitlement.findAll({
      where: { employeeId: id },
      order: [['year', 'DESC']],
    })
    const absences = await Absence.findAll({
      where: {
        employeeId: id,
        startDate: { [Op.lte]: `${year}-12-31` },
        endDate: { [Op.gte]: `${year}-01-01` },
      },
      order: [['startDate', 'ASC']],
    })
    // Kommende Schichten: ab heute, dazu eine Nachtschicht von gestern, die
    // heute noch läuft (TASK-075) - mit ihrem Startdatum.
    const order: [string, string][] = [
      ['date', 'ASC'],
      ['startTime', 'ASC'],
    ]
    const [running, fromToday] = await Promise.all([
      Shift.findAll({
        where: { employeeId: id, date: core.addDays(today, -1) },
        order,
      }),
      Shift.findAll({
        where: { employeeId: id, date: { [Op.gte]: today } },
        order,
        limit: 20,
      }),
    ])
    const upcomingShifts = [...shiftsFrom(running, today), ...fromToday].slice(
      0,
      20
    )
    const closed = this.closedWeekdays()
    const balance = await this.balanceFor(employee, year, closed.weekdays)
    const wages = await loadWages()
    const hours = await this.currentHours(
      employee,
      today,
      closed.weekdays,
      wages
    )
    return {
      data: {
        employee: plainEmployee(employee, today, undefined, wages),
        year,
        entitlements: entitlements.map(plainEntitlement),
        balance,
        // `days` covers the whole absence; `daysInYear` is the share inside
        // the shown year - the part `vacationBalance` counts for it.
        absences: absences.map((a) => ({
          ...this.plainAbsence(a, closed.weekdays),
          daysInYear: core.absenceDays(absenceShape(a), closed.weekdays, {
            from: `${year}-01-01`,
            to: `${year}-12-31`,
          }),
        })),
        upcomingShifts: upcomingShifts.map(plainShift),
        hours,
        closedWeekdays: closed,
      },
    }
  }

  /**
   * Plan und Soll der Person in der laufenden Woche (Mo-So) und im laufenden
   * Monat, je mit der geschätzten Überstundenbezahlung (`pay`;
   * `hoursOverview` in `vacation.core.js`) - für das Profil. Der Monat zählt
   * bis heute (Datum der Box), der ganze Monat steht in `month.full`.
   */
  private async currentHours(
    employee: Employee,
    today: string,
    closedWeekdays: number[],
    wages: WageSettings
  ): Promise<{ week: Plain; month: Plain; minijobYearForecast: Plain | null }> {
    const weekFrom = core.addDays(today, 1 - core.isoWeekday(today))
    const weekTo = core.addDays(weekFrom, 6)
    const monthFrom = `${today.slice(0, 7)}-01`
    const monthTo = core.addDays(core.addMonths(monthFrom, 1), -1)
    const from = weekFrom < monthFrom ? weekFrom : monthFrom
    const to = weekTo > monthTo ? weekTo : monthTo
    const year = Number(today.slice(0, 4))
    const yearFrom = `${year}-01-01`
    const yearTo = `${year}-12-31`
    const dataFrom = from < yearFrom ? from : yearFrom
    const dataTo = to > yearTo ? to : yearTo
    const [
      shifts,
      absences,
      deactivated,
      surchargeProfiles,
      benefitOverrides,
      taxProfiles,
      overtimeChoices,
    ] = await Promise.all([
      Shift.findAll({
        // Vortag mit: eine Schicht über Mitternacht zählt am Folgetag mit.
        where: {
          employeeId: employee.id,
          date: {
            [Op.between]: [core.addDays(dataFrom, -1), dataTo],
          },
        },
      }),
      Absence.findAll({
        where: {
          employeeId: employee.id,
          startDate: { [Op.lte]: dataTo },
          endDate: { [Op.gte]: dataFrom },
        },
      }),
      deactivationDates([employee], true),
      loadSurchargeProfiles(),
      loadBenefitOverrides(`${year}-01`, `${year}-12`, employee.id),
      minijobTaxProfiles(yearTo, employee.id),
      loadOvertimeChoices(year, employee.id),
    ])
    const overrides = benefitOverrides.get(employee.id)
    const person = employeeForHours(
      employee,
      today,
      deactivated.get(employee.id),
      overrides?.get(monthFrom.slice(0, 7)),
      taxProfiles.get(employee.id)
    )
    const plainShifts = shifts.map(plainShift)
    const plainAbsences = absences.map(absenceShape)
    const overview = core.hoursOverview({
      periods: {
        week: { from: weekFrom, to: weekTo },
        month: { from: monthFrom, to: monthTo },
      },
      today,
      employees: [person],
      wages,
      surchargeProfiles,
      shifts: plainShifts,
      absences: plainAbsences,
      closedWeekdays,
    })
    const row = overview.rows[0]
    return {
      week: row.week,
      month: row.month,
      minijobYearForecast: core.minijobYearForecast({
        year,
        employee: person,
        shifts: plainShifts,
        absences: plainAbsences,
        closedWeekdays,
        wages,
        surchargeProfiles,
        benefitOverrides: overrides,
        overtimeChoices: overtimeChoices.get(employee.id),
        today,
      }),
    }
  }

  // ---------------------------------------------------------- entitlements

  async listEntitlements(req: Request): Promise<ServiceResult> {
    const id = pathId(req.params['id'], employeeNotFound)
    await this.loadEmployee(id)
    const rows = await VacationEntitlement.findAll({
      where: { employeeId: id },
      order: [['year', 'DESC']],
    })
    return { data: rows.map(plainEntitlement) }
  }

  async putEntitlement(req: Request): Promise<ServiceResult> {
    const id = pathId(req.params['id'], employeeNotFound)
    const year = parseYear(req.params['year'], NaN)
    const body = bodyOf(req)
    const entitlementDays = numberField(
      body,
      'entitlementDays',
      'Jahresanspruch',
      0,
      365
    )
    const carryoverDays = numberField(body, 'carryoverDays', 'Übertrag', 0, 365)
    const row = await getSequelize().transaction(async (transaction) => {
      await this.loadEmployee(id, transaction)
      const existing = await VacationEntitlement.findOne({
        where: { employeeId: id, year },
        transaction,
      })
      const before = existing ? plainEntitlement(existing) : null
      const next = {
        entitlementDays:
          entitlementDays !== undefined
            ? entitlementDays
            : (before?.['entitlementDays'] as number | null) ?? null,
        carryoverDays:
          carryoverDays !== undefined
            ? carryoverDays
            : (before?.['carryoverDays'] as number | null) ?? null,
      }
      if (
        existing &&
        before?.['entitlementDays'] === next.entitlementDays &&
        before?.['carryoverDays'] === next.carryoverDays
      ) {
        return existing
      }
      let saved: VacationEntitlement
      if (existing) {
        saved = await existing.update(next, { transaction })
      } else {
        saved = await VacationEntitlement.create(
          { employeeId: id, year, ...next },
          { transaction }
        )
      }
      await audit(
        req,
        existing ? 'update' : 'create',
        'vacation_entitlement',
        `${id}/${year}`,
        {
          from: before
            ? {
                entitlementDays: before['entitlementDays'],
                carryoverDays: before['carryoverDays'],
              }
            : null,
          to: next,
        },
        { transaction }
      )
      return saved
    })
    return { data: plainEntitlement(row) }
  }

  // ------------------------------------------------------- shift templates

  async listTemplates(): Promise<ServiceResult> {
    const rows = await ShiftTemplate.findAll({
      order: [
        ['startTime', 'ASC'],
        ['name', 'ASC'],
      ],
    })
    return { data: rows.map(plainTemplate) }
  }

  private templateInput(
    body: Record<string, unknown>,
    current: ShiftTemplate | null
  ): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    const name = text(body, 'name', 'Name der Vorlage', MAX_TEMPLATE_NAME, {
      required: !current,
    })
    if (name === null) invalid('Name der Vorlage fehlt.')
    if (name !== undefined) out['name'] = name
    for (const key of ['startTime', 'endTime'] as const) {
      if (has(body, key) && body[key] !== undefined) out[key] = body[key]
    }
    if (has(body, 'breakMinutes') && body['breakMinutes'] !== undefined) {
      out['breakMinutes'] = body['breakMinutes'] ?? 0
    }
    const startTime = (out['startTime'] ?? current?.startTime) as string
    const endTime = (out['endTime'] ?? current?.endTime) as string
    const breakMinutes = (out['breakMinutes'] ??
      current?.breakMinutes ??
      0) as number
    const check = core.checkShiftTimes(startTime, endTime, breakMinutes)
    if (!check.ok) invalid(check.message, check.code)
    return out
  }

  async createTemplate(req: Request): Promise<ServiceResult> {
    const input = this.templateInput(bodyOf(req), null)
    const row = await getSequelize().transaction(async (transaction) => {
      const created = await ShiftTemplate.create(
        input as unknown as Parameters<typeof ShiftTemplate.create>[0],
        { transaction }
      )
      await audit(req, 'create', 'shift_template', created.id, input, {
        transaction,
      })
      return created
    })
    return { status: 201, data: plainTemplate(row) }
  }

  async updateTemplate(req: Request): Promise<ServiceResult> {
    const id = pathId(req.params['id'], templateNotFound)
    const body = bodyOf(req)
    const row = await getSequelize().transaction(async (transaction) => {
      const current = await ShiftTemplate.findByPk(id, { transaction })
      if (!current) templateNotFound()
      const before = plainTemplate(current)
      const input = this.templateInput(body, current)
      if (
        Object.entries(input).every(([key, value]) => before[key] === value)
      ) {
        return current
      }
      await current.update(input, { transaction })
      await audit(
        req,
        'update',
        'shift_template',
        id,
        { from: before, to: plainTemplate(current) },
        { transaction }
      )
      return current
    })
    return { data: plainTemplate(row) }
  }

  async deleteTemplate(req: Request): Promise<ServiceResult> {
    const id = pathId(req.params['id'], templateNotFound)
    await getSequelize().transaction(async (transaction) => {
      const current = await ShiftTemplate.findByPk(id, { transaction })
      if (!current) templateNotFound()
      const before = plainTemplate(current)
      await current.destroy({ transaction })
      await audit(req, 'delete', 'shift_template', id, before, { transaction })
    })
    return { data: { id, deleted: true } }
  }

  // ----------------------------------------------------------------- shifts

  async listShifts(req: Request): Promise<ServiceResult> {
    const { from, to } = parseRange(req.query as Record<string, unknown>)
    const employeeId = this.queryEmployeeId(req)
    const rows = await Shift.findAll({
      where: {
        date: { [Op.between]: [from, to] },
        ...(employeeId ? { employeeId } : {}),
      },
      order: [
        ['date', 'ASC'],
        ['startTime', 'ASC'],
      ],
    })
    return { data: rows.map(plainShift) }
  }

  private async loadRepeatPattern(
    body: Record<string, unknown>,
    transaction: Transaction
  ): Promise<RepeatPatternRow[]> {
    if (!has(body, 'sourceWeek')) return parseRepeatPattern(body['pattern'])
    if (has(body, 'pattern')) {
      invalid('Bitte entweder eine Quellwoche oder ein Wochenmuster angeben.')
    }
    const source = dateField(body, 'sourceWeek', 'Quellwoche', {
      required: true,
    }) as string
    const area = oneOf(body, 'area', 'Bereich', core.AREAS)
    const selected = body['employeeIds']
    if (
      selected !== undefined &&
      (!Array.isArray(selected) ||
        selected.some((id) => !Number.isInteger(id) || id <= 0))
    ) {
      invalid('Die Auswahl der Mitarbeiter ist ungültig.')
    }
    const week = core.weekOf(source)
    if (!core.isValidDate(week.from) || !core.isValidDate(week.to)) {
      invalid(
        'Die Quellwoche liegt außerhalb des unterstützten Kalenders.',
        'invalid_range'
      )
    }
    const shifts = await Shift.findAll({
      attributes: [
        'employeeId',
        'date',
        'startTime',
        'endTime',
        'breakMinutes',
      ],
      where: {
        date: { [Op.between]: [week.from, week.to] },
        ...(selected !== undefined ? { employeeId: selected } : {}),
      },
      include: area
        ? [{ association: 'employee', attributes: [], where: { area } }]
        : [],
      order: [
        ['date', 'ASC'],
        ['startTime', 'ASC'],
        ['id', 'ASC'],
      ],
      transaction,
    })
    return core.repeatPatternFromShifts(shifts)
  }

  async repeatShifts(req: Request): Promise<ServiceResult> {
    const body = bodyOf(req)
    const { from, to } = parseRange(body, {
      days: core.MAX_REPEAT_DAYS,
      label: '26 Wochen',
    })
    const previousDay = core.addDays(from, -1)
    const nextDay = core.addDays(to, 1)
    if (!core.isValidDate(previousDay) || !core.isValidDate(nextDay)) {
      invalid(
        'Der Zeitraum liegt außerhalb des unterstützten Kalenders.',
        'invalid_range'
      )
    }
    const dryRun = body['dryRun']
    if (dryRun !== undefined && typeof dryRun !== 'boolean') {
      invalid('Für die Vorschau dryRun als true oder false angeben.')
    }
    const sequelize = getSequelize()
    // Für die Vorschau reicht ein Lese-Snapshot. Beim Speichern hält
    // BEGIN IMMEDIATE die Schreibsperre schon während der neuen Prüfung.
    return sequelize.transaction(
      {
        type: dryRun ? Transaction.TYPES.DEFERRED : Transaction.TYPES.IMMEDIATE,
      },
      async (transaction) => {
        const pattern = await this.loadRepeatPattern(body, transaction)
        const check = core.checkRepeatPattern(pattern)
        if (!check.ok) invalid(check.message, check.code)
        const employeeIds = [...new Set(pattern.map((row) => row.employeeId))]
        const closedWeekdays = this.closedWeekdays().weekdays
        const calendar = this.calendarData()
        const days = [...core.listDates(from, to), nextDay].map((date) =>
          core.dayInfo(date, closedWeekdays, calendar)
        )
        const [employees, absences, existingShifts] = await Promise.all([
          Employee.findAll({
            attributes: ['id', 'active', 'entryDate', 'exitDate'],
            where: { id: employeeIds },
            transaction,
          }),
          Absence.findAll({
            attributes: ['employeeId', 'startDate', 'endDate', 'halfDay'],
            where: {
              employeeId: employeeIds,
              startDate: { [Op.lte]: nextDay },
              endDate: { [Op.gte]: from },
            },
            order: [['startDate', 'ASC']],
            transaction,
          }),
          Shift.findAll({
            attributes: ['id', 'employeeId', 'date', 'startTime', 'endTime'],
            where: {
              employeeId: employeeIds,
              date: { [Op.between]: [previousDay, nextDay] },
            },
            order: [
              ['date', 'ASC'],
              ['startTime', 'ASC'],
              ['id', 'ASC'],
            ],
            transaction,
          }),
        ])
        const {
          create,
          skipped,
          conflicts,
        }: {
          create: RepeatShift[]
          skipped: unknown[]
          conflicts: unknown[]
        } = core.repeatShifts({
          pattern,
          from,
          to,
          days,
          employees,
          absences,
          existingShifts,
        })
        if (dryRun || create.length === 0) {
          return {
            data: {
              batchId: null,
              create: create.map(shiftDetails),
              skipped,
              conflicts,
            },
          }
        }
        const batch = await ShiftBatch.create(
          {
            createdBy: req.user?.id ?? null,
            fromDate: from,
            toDate: to,
            shiftCount: create.length,
          },
          { transaction }
        )
        const saved = await Shift.bulkCreate(
          create.map((shift) => ({ ...shift, batchId: batch.id })),
          { transaction }
        )
        await audit(
          req,
          'create',
          'shift_batch',
          batch.id,
          {
            count: saved.length,
            from,
            to,
            message: `Wochenmuster übernommen: ${saved.length} Schichten, Zeitraum ${from} bis ${to}`,
          },
          { transaction }
        )
        return {
          status: 201,
          data: {
            batchId: batch.id,
            create: saved.map(plainShift),
            skipped,
            conflicts,
          },
        }
      }
    )
  }

  async listShiftBatches(): Promise<ServiceResult> {
    const rows = await getSequelize().query<{
      id: number
      from: string
      to: string
      count: number
      remainingCount: number
      undone: 0 | 1
    }>(
      `SELECT b.id, b.from_date AS "from", b.to_date AS "to",
              b.shift_count AS count, b.undone_at IS NOT NULL AS undone,
              (SELECT COUNT(*) FROM shifts s WHERE s.batch_id = b.id) AS remainingCount
       FROM shift_batches b ORDER BY b.created_at DESC, b.id DESC LIMIT 5`,
      { type: QueryTypes.SELECT }
    )
    return {
      data: rows.map((row) => ({ ...row, undone: Boolean(row.undone) })),
    }
  }

  async undoShiftBatch(req: Request): Promise<ServiceResult> {
    const id = pathId(req.params['id'], shiftBatchNotFound)
    return getSequelize().transaction(async (transaction) => {
      const batch = await ShiftBatch.findByPk(id, { transaction })
      if (!batch) shiftBatchNotFound()
      const kept = await Shift.findAll({
        where: { batchId: id, batchEdited: true },
        include: [{ association: 'employee', attributes: ['displayName'] }],
        order: [
          ['date', 'ASC'],
          ['startTime', 'ASC'],
          ['id', 'ASC'],
        ],
        transaction,
      })
      let deletedCount = 0
      if (!batch.undoneAt) {
        deletedCount = await Shift.destroy({
          where: { batchId: id, batchEdited: false },
          transaction,
        })
        await batch.update({ undoneAt: new Date() }, { transaction })
        await audit(
          req,
          'delete',
          'shift_batch',
          id,
          {
            count: deletedCount,
            message: `Wiederholung rückgängig: ${deletedCount} Schichten`,
          },
          { transaction }
        )
      }
      return {
        data: {
          id,
          deletedCount,
          kept: kept.map((shift) => ({
            id: shift.id,
            ...shiftDetails(shift),
            displayName: shift.employee?.displayName ?? null,
          })),
        },
      }
    })
  }

  private queryEmployeeId(req: Request): number | null {
    const raw = req.query['employeeId']
    if (raw === undefined || raw === '') return null
    const s = String(raw)
    if (!/^\d+$/.test(s) || Number(s) <= 0) {
      invalid('employeeId ist ungültig.')
    }
    return Number(s)
  }

  /**
   * Validates a shift (new or changed) against the rules of TASK-042 and
   * returns the warnings: active, inside the employment period,
   * times (`checkShiftTimes`), no overlap with another shift of the person
   * (409). An absence on that day or a closed day is a warning, not an error.
   */
  private async checkShift(
    shift: {
      employeeId: number
      date: string
      startTime: string
      endTime: string
      breakMinutes: number
    },
    selfId: number | null,
    transaction: Transaction
  ): Promise<Warning[]> {
    const employee = await Employee.findByPk(shift.employeeId, { transaction })
    if (!employee) employeeNotFound()
    // Schichten in allen Bereichen (Entscheidung des Inhabers 2026-11-08);
    // die Besetzung zählt trotzdem nur den Verkauf (vacation.core.js).
    if (!employee.active) {
      throw new DienstplanError(
        409,
        'employee_inactive',
        'Deaktivierte Mitarbeiter können nicht eingeplant werden.'
      )
    }
    if (
      !core.withinEmployment(shift.date, employee.entryDate, employee.exitDate)
    ) {
      invalid(
        `Am ${de(shift.date)} ist ${employee.displayName} nicht beschäftigt.`,
        'outside_employment'
      )
    }
    const check = core.checkShiftTimes(
      shift.startTime,
      shift.endTime,
      shift.breakMinutes
    )
    if (!check.ok) invalid(check.message, check.code)
    // Über Mitternacht (TASK-075): jeder Tag mit Arbeitsminuten muss in der
    // Beschäftigung liegen.
    const workDates = core
      .shiftMinutesByDate(shift)
      .filter((d) => d.minutes > 0)
      .map((d) => d.date)
    const lateDate = workDates.find(
      (date) =>
        !core.withinEmployment(date, employee.entryDate, employee.exitDate)
    )
    if (lateDate) {
      invalid(
        `Die Schicht endet am ${de(lateDate)}; da ist ${
          employee.displayName
        } nicht mehr beschäftigt.`,
        'outside_employment'
      )
    }

    // Überschneidung auch über die Tagesgrenze: Schichten vom Vortag bis
    // zum Folgetag ansehen.
    const nearby = await Shift.findAll({
      where: {
        employeeId: shift.employeeId,
        date: {
          [Op.between]: [
            core.addDays(shift.date, -1),
            core.addDays(shift.date, 1),
          ],
        },
        ...(selfId ? { id: { [Op.ne]: selfId } } : {}),
      },
      order: [
        ['date', 'ASC'],
        ['startTime', 'ASC'],
      ],
      transaction,
    })
    const clash = nearby.find((s) => core.shiftsOverlap(s, shift))
    if (clash) {
      throw new DienstplanError(
        409,
        'shift_overlap',
        `${employee.displayName} hat am ${de(
          clash.date
        )} schon eine Schicht ${core.shiftTimeText(clash)}.`
      )
    }

    const warnings: Warning[] = []
    const lastDate = workDates[workDates.length - 1] ?? shift.date
    const absences = await Absence.findAll({
      where: {
        employeeId: shift.employeeId,
        startDate: { [Op.lte]: lastDate },
        endDate: { [Op.gte]: shift.date },
      },
      order: [['startDate', 'ASC']],
      transaction,
    })
    for (const a of absences) {
      const date =
        workDates.find((d) => core.absenceCovers(absenceShape(a), d)) ??
        shift.date
      warnings.push({
        code: 'absence_overlap',
        message: `${employee.displayName} ist am ${de(date)} als „${
          core.ABSENCE_TYPE_LABELS[a.type] ?? a.type
        }“ (${a.status}${a.halfDay ? ', halber Tag' : ''}) eingetragen.`,
      })
    }
    // Eine Schicht über Mitternacht gehört für diesen Hinweis zu dem Tag mit
    // den meisten Minuten (So 23:00-05:00 zum Montag, Mo 23:00-05:00 zum
    // Dienstag) - die Nachtschicht vor einem offenen Tag ist kein Hinweis.
    const mainDate = core.shiftMainDate(shift)
    const day = core.dayInfo(
      mainDate,
      this.closedWeekdays().weekdays,
      this.calendarData()
    )
    if (day.closed) {
      warnings.push({
        code: 'closed_day',
        message:
          day.kind === 'ruhetag'
            ? `Der ${de(mainDate)} ist Ruhetag.`
            : day.kind === 'teigtag'
            ? `Am ${de(mainDate)} ist der Laden geschlossen (nur Teig${
                day.kindDetail ? `: ${day.kindDetail}` : ''
              }).`
            : day.holidayName && day.kindDetail === day.holidayName
            ? `Der ${de(mainDate)} ist ein Feiertag (${day.holidayName}).`
            : `Am ${de(mainDate)} ist der Laden geschlossen${
                day.kindDetail ? ` (${day.kindDetail})` : ''
              }.`,
      })
    }
    return warnings
  }

  private async shiftFromBody(
    body: Record<string, unknown>,
    current: Shift | null,
    transaction: Transaction
  ): Promise<{
    employeeId: number
    date: string
    startTime: string
    endTime: string
    breakMinutes: number
    note: string | null
  }> {
    const employeeId = idField(body, 'employeeId', 'Mitarbeiter', {
      required: !current,
    })
    const date = dateField(body, 'date', 'Datum', { required: !current })
    const templateId = idField(body, 'templateId', 'Schichtvorlage', {
      nullable: true,
    })
    let template: ShiftTemplate | null = null
    if (templateId) {
      template = await ShiftTemplate.findByPk(templateId, { transaction })
      if (!template) templateNotFound()
    }
    const pick = (key: 'startTime' | 'endTime' | 'breakMinutes'): unknown => {
      if (has(body, key) && body[key] !== undefined) return body[key]
      if (template) return template[key]
      return current ? current[key] : undefined
    }
    const startTime = pick('startTime')
    const endTime = pick('endTime')
    if (startTime === undefined || endTime === undefined) {
      invalid('Beginn und Ende fehlen (oder eine Schichtvorlage).')
    }
    const breakRaw = pick('breakMinutes')
    const note = text(body, 'note', 'Notiz', MAX_NOTE, { multiline: true })
    return {
      employeeId: (employeeId ?? current?.employeeId) as number,
      date: (date ?? current?.date) as string,
      startTime: startTime as string,
      endTime: endTime as string,
      breakMinutes: (breakRaw ?? 0) as number,
      note: note !== undefined ? note : current?.note ?? null,
    }
  }

  private shiftAudit(s: {
    employeeId: number
    date: string
    startTime: string
    endTime: string
    breakMinutes: number
  }): Record<string, unknown> {
    return {
      employeeId: s.employeeId,
      date: s.date,
      startTime: s.startTime,
      endTime: s.endTime,
      breakMinutes: s.breakMinutes,
    }
  }

  async createShift(req: Request): Promise<ServiceResult> {
    const body = bodyOf(req)
    const { row, warnings } = await getSequelize().transaction(
      async (transaction) => {
        const input = await this.shiftFromBody(body, null, transaction)
        const warnings = await this.checkShift(input, null, transaction)
        const row = await Shift.create(input, { transaction })
        await audit(req, 'create', 'shift', row.id, this.shiftAudit(input), {
          transaction,
        })
        return { row, warnings }
      }
    )
    return shiftWriteResult(row, warnings, 201)
  }

  async updateShift(req: Request): Promise<ServiceResult> {
    const id = pathId(req.params['id'], shiftNotFound)
    const body = bodyOf(req)
    const { row, warnings } = await getSequelize().transaction(
      async (transaction) => {
        const current = await Shift.findByPk(id, { transaction })
        if (!current) shiftNotFound()
        const before = this.shiftAudit(current)
        const input = await this.shiftFromBody(body, current, transaction)
        const after = this.shiftAudit(input)
        const timesSame = Object.entries(after).every(
          ([key, value]) => before[key] === value
        )
        const noteSame = input.note === (current.note ?? null)
        if (timesSame && noteSame) return { row: current, warnings: [] }
        // A note-only change skips the checks that depend on other entries.
        const warnings = timesSame
          ? []
          : await this.checkShift(input, id, transaction)
        await current.update(
          {
            ...input,
            ...(current.batchId !== null ? { batchEdited: true } : {}),
          },
          { transaction }
        )
        await audit(
          req,
          'update',
          'shift',
          id,
          { from: before, to: after },
          { transaction }
        )
        return { row: current, warnings }
      }
    )
    return shiftWriteResult(row, warnings)
  }

  async deleteShift(req: Request): Promise<ServiceResult> {
    const id = pathId(req.params['id'], shiftNotFound)
    await getSequelize().transaction(async (transaction) => {
      const current = await Shift.findByPk(id, { transaction })
      if (!current) shiftNotFound()
      const before = this.shiftAudit(current)
      await current.destroy({ transaction })
      await audit(req, 'delete', 'shift', id, before, { transaction })
    })
    return { data: { id, deleted: true } }
  }

  // --------------------------------------------------------------- absences

  private plainAbsence(a: Absence, closedWeekdays: number[]): Plain {
    return {
      ...absenceShape(a),
      days: core.absenceDays(absenceShape(a), closedWeekdays),
      note: a.note ?? null,
    }
  }

  async listAbsences(req: Request): Promise<ServiceResult> {
    const { from, to } = parseRange(req.query as Record<string, unknown>)
    const employeeId = this.queryEmployeeId(req)
    const rows = await Absence.findAll({
      where: {
        startDate: { [Op.lte]: to },
        endDate: { [Op.gte]: from },
        ...(employeeId ? { employeeId } : {}),
      },
      order: [
        ['startDate', 'ASC'],
        ['id', 'ASC'],
      ],
    })
    const closed = this.closedWeekdays().weekdays
    return { data: rows.map((a) => this.plainAbsence(a, closed)) }
  }

  private absenceFromBody(
    body: Record<string, unknown>,
    current: Absence | null
  ): {
    employeeId: number
    type: string
    status: string
    startDate: string
    endDate: string
    halfDay: boolean
    note: string | null
  } {
    const employeeId = idField(body, 'employeeId', 'Mitarbeiter', {
      required: !current,
    })
    const type = oneOf(body, 'type', 'Art', core.ABSENCE_TYPES, {
      required: !current,
    })
    const status = oneOf(body, 'status', 'Status', core.ABSENCE_STATUSES)
    const startDate = dateField(body, 'startDate', 'Beginn', {
      required: !current,
    })
    const endDate = dateField(body, 'endDate', 'Ende')
    if (has(body, 'halfDay') && body['halfDay'] !== undefined) {
      if (typeof body['halfDay'] !== 'boolean') {
        invalid('„halfDay“ muss true oder false sein.')
      }
    }
    const note = text(body, 'note', 'Notiz', MAX_NOTE, { multiline: true })
    const start = (startDate ?? current?.startDate) as string
    // A new absence without end is one day; a changed start without end
    // keeps the old end only if it still fits.
    const end = (endDate ??
      (current && current.endDate >= start ? current.endDate : start)) as string
    const out = {
      employeeId: (employeeId ?? current?.employeeId) as number,
      type: (type ?? current?.type) as string,
      status: (status ?? current?.status ?? 'geplant') as string,
      startDate: start,
      endDate: end,
      halfDay: (has(body, 'halfDay') && body['halfDay'] !== undefined
        ? body['halfDay']
        : Boolean(current?.halfDay)) as boolean,
      note: note !== undefined ? note : current?.note ?? null,
    }
    if (out.endDate < out.startDate) {
      invalid('Das Ende liegt vor dem Beginn.', 'invalid_range')
    }
    if (core.daysInclusive(out.startDate, out.endDate) > MAX_RANGE_DAYS) {
      invalid(
        `Eine Abwesenheit darf höchstens ${MAX_RANGE_DAYS} Tage lang sein.`,
        'invalid_range'
      )
    }
    if (out.halfDay && out.startDate !== out.endDate) {
      invalid(
        'Ein halber Tag geht nur für einen einzelnen Tag.',
        'half_day_range'
      )
    }
    return out
  }

  /**
   * Inside the employment period, no overlap with another absence of the
   * person (409, it would count twice). Shifts in the period: warning.
   */
  private async checkAbsence(
    a: { employeeId: number; startDate: string; endDate: string },
    selfId: number | null,
    transaction: Transaction
  ): Promise<Warning[]> {
    const employee = await Employee.findByPk(a.employeeId, { transaction })
    if (!employee) employeeNotFound()
    if (
      !core.withinEmployment(
        a.startDate,
        employee.entryDate,
        employee.exitDate
      ) ||
      !core.withinEmployment(a.endDate, employee.entryDate, employee.exitDate)
    ) {
      invalid(
        `Die Abwesenheit liegt nicht ganz in der Beschäftigungszeit von ${employee.displayName}.`,
        'outside_employment'
      )
    }
    const other = await Absence.findOne({
      where: {
        employeeId: a.employeeId,
        startDate: { [Op.lte]: a.endDate },
        endDate: { [Op.gte]: a.startDate },
        ...(selfId ? { id: { [Op.ne]: selfId } } : {}),
      },
      transaction,
    })
    if (other) {
      throw new DienstplanError(
        409,
        'absence_overlap',
        `${employee.displayName} hat vom ${de(other.startDate)} bis ${de(
          other.endDate
        )} schon eine Abwesenheit eingetragen.`
      )
    }
    const nearby = await Shift.findAll({
      where: {
        employeeId: a.employeeId,
        // Vortag mit: eine Schicht über Mitternacht reicht in den Zeitraum.
        date: { [Op.between]: [core.addDays(a.startDate, -1), a.endDate] },
      },
      order: [['date', 'ASC']],
      transaction,
    })
    const shifts = nearby.filter((s) =>
      core
        .shiftMinutesByDate(s)
        .some(
          (d) => d.minutes > 0 && d.date >= a.startDate && d.date <= a.endDate
        )
    )
    if (shifts.length === 0) return []
    // Eine Nachtschicht vom Vortag steht mit dem Tag in der Abwesenheit und
    // ihrem Beginn da: „09.03.2027 (Schicht vom 08.03.2027, 23:00-05:00 (+1))“.
    const dates = [
      ...new Set(
        shifts.map((s) =>
          s.date < a.startDate
            ? `${de(a.startDate)} (Schicht vom ${de(
                s.date
              )}, ${core.shiftTimeText(s)})`
            : de(s.date)
        )
      ),
    ]
    return [
      {
        code: 'shift_overlap',
        message: `${
          employee.displayName
        } hat in diesem Zeitraum Schichten: ${dates.join(', ')}.`,
      },
    ]
  }

  async createAbsence(req: Request): Promise<ServiceResult> {
    const input = this.absenceFromBody(bodyOf(req), null)
    const { row, warnings } = await getSequelize().transaction(
      async (transaction) => {
        const warnings = await this.checkAbsence(input, null, transaction)
        const row = await Absence.create(input, { transaction })
        await audit(req, 'create', 'absence', row.id, absenceShape(row), {
          transaction,
        })
        return { row, warnings }
      }
    )
    return {
      status: 201,
      data: this.plainAbsence(row, this.closedWeekdays().weekdays),
      warnings,
    }
  }

  async updateAbsence(req: Request): Promise<ServiceResult> {
    const id = pathId(req.params['id'], absenceNotFound)
    const body = bodyOf(req)
    const { row, warnings } = await getSequelize().transaction(
      async (transaction) => {
        const current = await Absence.findByPk(id, { transaction })
        if (!current) absenceNotFound()
        const before = absenceShape(current)
        const input = this.absenceFromBody(body, current)
        const unchanged =
          input.note === (current.note ?? null) &&
          Object.keys(before).every(
            (key) =>
              key === 'id' ||
              before[key] === (input as Record<string, unknown>)[key]
          )
        if (unchanged) return { row: current, warnings: [] as Warning[] }
        const warnings = await this.checkAbsence(input, id, transaction)
        await current.update(input, { transaction })
        await audit(
          req,
          'update',
          'absence',
          id,
          { from: before, to: absenceShape(current) },
          { transaction }
        )
        return { row: current, warnings }
      }
    )
    return {
      data: this.plainAbsence(row, this.closedWeekdays().weekdays),
      warnings,
    }
  }

  async deleteAbsence(req: Request): Promise<ServiceResult> {
    const id = pathId(req.params['id'], absenceNotFound)
    await getSequelize().transaction(async (transaction) => {
      const current = await Absence.findByPk(id, { transaction })
      if (!current) absenceNotFound()
      const before = absenceShape(current)
      await current.destroy({ transaction })
      await audit(req, 'delete', 'absence', id, before, { transaction })
    })
    return { data: { id, deleted: true } }
  }

  // ---------------------------------------------------------------- balance

  private async balanceFor(
    employee: Employee,
    year: number,
    closedWeekdays: number[]
  ): Promise<Plain> {
    const entitlement = await VacationEntitlement.findOne({
      where: { employeeId: employee.id, year },
    })
    const absences = await Absence.findAll({
      where: {
        employeeId: employee.id,
        type: 'urlaub',
        startDate: { [Op.lte]: `${year}-12-31` },
        endDate: { [Op.gte]: `${year}-01-01` },
      },
    })
    // Inhaber (unbezahlt) haben keinen Urlaubsanspruch (TASK-091).
    const contracts =
      employee.contracts ?? (await this.contractRows(employee.id))
    return {
      employeeId: employee.id,
      ...core.vacationBalance({
        year,
        today: this.today(),
        entitlement: entitlement ? plainEntitlement(entitlement) : null,
        entryDate: employee.entryDate,
        exitDate: employee.exitDate,
        contracts,
        absences: absences.map(absenceShape),
        closedWeekdays,
      }),
    }
  }

  async balance(req: Request): Promise<ServiceResult> {
    const year = parseYear(req.query['year'], Number(this.today().slice(0, 4)))
    const employeeId = this.queryEmployeeId(req)
    const closed = this.closedWeekdays().weekdays
    if (employeeId) {
      const employee = await this.loadEmployee(employeeId)
      return { data: await this.balanceFor(employee, year, closed) }
    }
    const employees = (await Employee.findAll({ include: ['contracts'] })).sort(
      byAreaAndName
    )
    const out: Plain[] = []
    for (const e of employees) {
      const b = await this.balanceFor(e, year, closed)
      if (b['status'] === 'not-employed') continue
      out.push({
        displayName: e.displayName,
        area: e.area,
        active: e.active,
        ...b,
      })
    }
    return { data: out }
  }

  // --------------------------------------------------------------- calendar

  /**
   * `GET /api/dienstplan?from&to`: everything the week/month/year views need
   * in one answer - employees (active ones plus inactive ones with entries
   * in the range), shifts, absences and `days[]` from `calendarDays`.
   */
  async calendar(req: Request): Promise<ServiceResult> {
    const { from, to } = parseRange(req.query as Record<string, unknown>)
    return this.calendarRange(from, to)
  }

  /** Der Kalender-Aggregat für from…to (auch für den Wochenplan, TASK-097). */
  async calendarRange(from: string, to: string): Promise<ServiceResult> {
    const closed = this.closedWeekdays()
    const previous = core.addDays(from, -1)
    const next = core.addDays(to, 1)
    const [employees, fetchedShifts, fetchedAbsences, wages] =
      await Promise.all([
        // Die Lohnhistorien werden einmal für die gesamte Ansicht geladen.
        Employee.findAll({ include: ['contracts'] }),
        // Für die Pausenabdeckung braucht eine Nachtschicht beide Tage und
        // alle Vertretungen, auch eine Nachtschicht vom Vorabend ihres Beginns.
        Shift.findAll({
          where: { date: { [Op.between]: [core.addDays(previous, -1), next] } },
          order: [
            ['date', 'ASC'],
            ['startTime', 'ASC'],
          ],
        }),
        Absence.findAll({
          where: {
            startDate: { [Op.lte]: next },
            endDate: { [Op.gte]: previous },
          },
          order: [
            ['startDate', 'ASC'],
            ['id', 'ASC'],
          ],
        }),
        loadWages(),
      ])
    const shifts = shiftsFrom(
      fetchedShifts.filter((s) => s.date <= to),
      from
    )
    const absences = fetchedAbsences.filter(
      (a) => a.startDate <= to && a.endDate >= from
    )
    const days = core.calendarDays(
      from,
      to,
      closed.weekdays,
      employees.map((e) => ({ id: e.id, area: e.area })),
      fetchedShifts,
      fetchedAbsences,
      this.calendarData()
    )
    const substituteIds = new Set<number>()
    for (const day of days) {
      for (const pause of day.besetzung?.breakCover ?? []) {
        for (const substitute of pause.coveredBy) {
          substituteIds.add(substitute.employeeId)
        }
      }
    }
    const shown = shownEmployees(employees, shifts, absences)
    const shownIds = new Set(shown.map((e) => e.id))
    const substitutes = employees
      .filter((e) => substituteIds.has(e.id) && !shownIds.has(e.id))
      .sort(byAreaAndName)
      .map(({ id, displayName, area }) => ({ id, displayName, area }))
    const plainShifts = shifts.map(plainShift)
    const shownShifts = plainShifts.filter((s) => (s['date'] as string) >= from)
    const plainAbsences = absences.map((a) =>
      this.plainAbsence(a, closed.weekdays)
    )
    const today = this.today()
    const plainEmployees = shown.map((e) =>
      plainEmployee(e, today, undefined, wages)
    )
    return {
      data: {
        from,
        to,
        today,
        closedWeekdays: closed,
        employees: plainEmployees,
        substitutes,
        shifts: shownShifts,
        absences: plainAbsences,
        days,
        // Plan- und Soll-Stunden je gezeigter Person für from…to (Woche,
        // Monat oder Jahr - der Zeitraum der Ansicht).
        hours: core.hoursByEmployee(
          from,
          to,
          shown.map((e) => employeeForHours(e, today)),
          plainShifts,
          plainAbsences,
          closed.weekdays
        ),
      },
    }
  }

  // ------------------------------------------------------------------ hours

  /**
   * `GET /api/dienstplan/hours?week=JJJJ-MM-TT | ?month=JJJJ-MM [&area=]`:
   * Stunden je Person (Plan, Soll, Differenz) und die geschätzte
   * Überstundenbezahlung (`hoursOverview` in `vacation.core.js`).
   * `week`: die Woche um das Datum und der Monat ihres Donnerstags
   * (`weekMonth`); `month`: nur der Monat. Der laufende Monat zählt bis
   * heute (`this.today()`, Datum der Box), daneben der ganze Monat, dazu
   * Lohnkosten und Minijob-Grenze (`monthHours`). `area` filtert Personen und
   * Summen (ohne: alle Bereiche). Die Übersicht zeigt aktive Personen und
   * ausgeschiedene mit Einträgen im Zeitraum oder Zulage im gewählten Monat.
   */
  async hours(req: Request): Promise<ServiceResult> {
    const query = req.query as Record<string, unknown>
    const periods = parseHoursPeriods(query)
    const area = hoursArea(query['area'])
    const inputs = await this.hoursInputs(periods, area)
    const overview = core.hoursOverview({
      ...inputs,
      periods,
      closedWeekdays: inputs.closedWeekdays.weekdays,
    })
    return {
      data: {
        today: inputs.today,
        area,
        periods: { week: periods.week ?? null, month: periods.month },
        closedWeekdays: inputs.closedWeekdays,
        employees: inputs.shown.map((e) =>
          plainEmployee(e, inputs.today, undefined, inputs.wages)
        ),
        rows: overview.rows.map((row: Plain, index: number) => ({
          ...row,
          minijobYearForecast: inputs.forecasts?.[index] ?? null,
        })),
        totals: overview.totals,
      },
    }
  }

  /** Gemeinsame Datengrundlage für Stundenansicht und Lohnschätzung. */
  async hoursInputs(
    periods: ReturnType<typeof parseHoursPeriods>,
    area: string,
    options: {
      payroll?: boolean
      employeeId?: number
      includedEmployeeIds?: ReadonlySet<number>
      includeEmployed?: boolean
    } = {}
  ) {
    const ranges = Object.values(periods) as { from: string; to: string }[]
    const from = ranges.map((r) => r.from).sort()[0]
    const to = ranges
      .map((r) => r.to)
      .sort()
      .reverse()[0]
    const closedWeekdays = this.closedWeekdays()
    const { payroll, employeeId } = options
    const month = periods.month.from.slice(0, 7)
    const year = Number(month.slice(0, 4))
    const yearFrom = `${year}-01-01`
    const yearTo = `${year}-12-31`
    const dataFrom = payroll || from < yearFrom ? from : yearFrom
    const dataTo = payroll || to > yearTo ? to : yearTo
    const employeeWhere =
      employeeId === undefined
        ? area === 'alle'
          ? {}
          : { area }
        : { id: employeeId }
    const entryWhere = employeeId === undefined ? {} : { employeeId }
    const [
      employees,
      fetchedShifts,
      fetchedAbsences,
      wages,
      surchargeProfiles,
      benefitOverrides,
      taxProfiles,
      overtimeChoices,
    ] = await Promise.all([
      Employee.findAll({ where: employeeWhere, include: ['contracts'] }),
      // Vortag mit: eine Schicht über Mitternacht zählt am Folgetag.
      Shift.findAll({
        where: {
          ...entryWhere,
          date: { [Op.between]: [core.addDays(dataFrom, -1), dataTo] },
        },
      }),
      Absence.findAll({
        where: {
          ...entryWhere,
          startDate: { [Op.lte]: dataTo },
          endDate: { [Op.gte]: dataFrom },
        },
      }),
      loadWages(),
      loadSurchargeProfiles(),
      loadBenefitOverrides(
        payroll ? month : `${year}-01`,
        payroll ? month : `${year}-12`,
        employeeId
      ),
      payroll ? undefined : minijobTaxProfiles(yearTo, employeeId),
      payroll ? undefined : loadOvertimeChoices(year, employeeId),
    ])
    if (employeeId !== undefined && !employees.length) employeeNotFound()
    const shifts = shiftsFrom(
      fetchedShifts.filter((shift) => shift.date <= to),
      from
    )
    const absences = fetchedAbsences.filter(
      (absence) => absence.startDate <= to && absence.endDate >= from
    )
    const today = this.today()
    const deactivated = await deactivationDates(employees, true)
    const forHours = (e: Employee) =>
      employeeForHours(
        e,
        today,
        deactivated.get(e.id),
        benefitOverrides.get(e.id)?.get(month),
        taxProfiles?.get(e.id)
      )
    const shown =
      employeeId !== undefined
        ? employees
        : shownEmployees(employees, shifts, absences, (e) => {
            if (
              options.includedEmployeeIds?.has(e.id) ||
              (options.includeEmployed && core.employedInMonth(e, month)) ||
              benefitOverrides.get(e.id)?.has(month)
            )
              return true
            const person = forHours(e)
            if (lohn.monthlyAllowanceCents(person, periods.month, wages) !== 0)
              return true
            const { meal, benefit } = lohn.monthBenefits(
              periods.month,
              person,
              wages
            )
            return meal.amountCents !== 0 || benefit.status !== 'none'
          })
    const people = shown.map(forHours)
    const forecasts = payroll
      ? undefined
      : people.map((employee) =>
          core.minijobYearForecast({
            year,
            employee,
            shifts: fetchedShifts
              .filter((shift) => shift.employeeId === employee.id)
              .map(plainShift),
            absences: fetchedAbsences
              .filter((absence) => absence.employeeId === employee.id)
              .map(absenceShape),
            closedWeekdays: closedWeekdays.weekdays,
            wages,
            surchargeProfiles,
            benefitOverrides: benefitOverrides.get(employee.id),
            overtimeChoices: overtimeChoices?.get(employee.id),
            today,
          })
        )
    return {
      shown,
      today,
      wages,
      employees: people,
      shifts: shifts.map(plainShift),
      surchargeProfiles,
      absences: absences.map(absenceShape),
      closedWeekdays,
      forecasts,
    }
  }
}
