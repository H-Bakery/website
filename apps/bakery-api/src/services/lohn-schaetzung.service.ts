import type { Request } from 'express'
import { Op } from 'sequelize'
import { audit } from '../auth/audit'
import {
  Employee,
  EmployeeTaxProfile,
  getSequelize,
  OvertimeChoice,
} from '../models'
import {
  bodyOf,
  DienstplanError,
  DienstplanService,
  employeeNotFound,
  hoursArea,
  hoursMonth,
  pathId,
} from './dienstplan.service'
import { payrollStatementComparison } from './lohn-abrechnung.service'
import {
  monthReadStatus,
  type ZeiterfassungMonat,
} from './zeiterfassung-monat.service'

/* eslint-disable @typescript-eslint/no-var-requires */
const {
  monthPayroll,
  monthPayrollOverview,
  OVERTIME_MODES,
} = require('./lohn-monat.core')
const { monthPhase } = require('./vacation.core')
const { paidWindow } = require('./lohn.core')
const {
  dayComparison,
  payrollPerson,
  payrollPersons,
} = require('./zeiterfassung-monat.core')
/* eslint-enable @typescript-eslint/no-var-requires */

const [payoutMode, creditMode] = OVERTIME_MODES as readonly [
  'auszahlung',
  'freizeit'
]

export function requireMonth(value: unknown) {
  const month = hoursMonth(value)
  if (!month) {
    throw new DienstplanError(
      400,
      'invalid_period',
      'Monat bitte als JJJJ-MM angeben.'
    )
  }
  return month
}

export function profileFields(row: EmployeeTaxProfile) {
  const profile = row.get({ plain: true, clone: true })
  // DECIMAL kann je SQL-Treiber als Zeichenkette vorliegen.
  for (const field of [
    'factor',
    'childAllowances',
    'kvAdditionalRate',
  ] as const) {
    if (profile[field] != null) profile[field] = Number(profile[field])
  }
  return profile
}

export async function estimatePayroll(
  req: Request,
  dienstplan: DienstplanService,
  zeiterfassung: ZeiterfassungMonat,
  detail = false
) {
  const period = requireMonth(req.query.monat)
  const employeeId = detail
    ? pathId(req.params.employeeId, employeeNotFound)
    : undefined
  const area = detail ? 'alle' : hoursArea(req.query.area)
  const zeMonth = await zeiterfassung.read(
    req,
    period,
    dienstplan.today(),
    detail
  )
  const [payroll, statement] = await Promise.all([
    estimatePayrollForMonth(
      dienstplan,
      period,
      area,
      employeeId,
      detail,
      zeMonth
    ),
    employeeId === undefined
      ? null
      : payrollStatementComparison(employeeId, period.from.slice(0, 7)),
  ])
  if (detail) {
    const {
      area: _area,
      phase: _phase,
      rows,
      totals: _totals,
      ...common
    } = payroll
    return { ...common, ...rows[0], statement }
  }
  return payroll
}

type ZeMonthRead = Awaited<ReturnType<ZeiterfassungMonat['read']>>

export async function loadPayrollInputs(
  dienstplan: DienstplanService,
  month: ReturnType<typeof requireMonth>,
  area = 'alle',
  employeeId?: number,
  {
    includeEmployed,
    zeMonth,
  }: { includeEmployed?: boolean; zeMonth?: ZeMonthRead } = {}
) {
  const employeeIds = zeMonth?.payload?.persons.length
    ? (
        await Employee.findAll({
          attributes: ['id'],
          raw: true,
          logging: false,
        })
      ).map(({ id }) => id)
    : []
  const { byEmployee, unmatched } = (
    zeMonth
      ? payrollPersons(zeMonth.payload, employeeIds)
      : { byEmployee: new Map(), unmatched: { count: 0, personIds: [] } }
  ) as {
    byEmployee: Map<number, ReturnType<typeof payrollPerson>>
    unmatched: { count: number; personIds: string[] }
  }
  const includedEmployeeIds = new Set(
    [...byEmployee]
      .filter(([, person]) => person.minutes !== null)
      .map(([id]) => id)
  )
  const inputs = await dienstplan.hoursInputs({ month }, area, {
    payroll: true,
    employeeId,
    includedEmployeeIds,
    includeEmployed,
  })
  const monthKey = month.from.slice(0, 7)
  const ids = inputs.shown.map(({ id }) => id)
  const [profiles, choices] = await Promise.all([
    EmployeeTaxProfile.findAll({
      where: {
        employeeId: { [Op.in]: ids },
        validFrom: { [Op.lte]: month.to },
      },
      logging: false,
    }),
    OvertimeChoice.findAll({
      where: { employeeId: { [Op.in]: ids }, month: monthKey },
      logging: false,
    }),
  ])
  const coverage = zeMonth?.payload?.coverage ?? null
  const rows = inputs.shown.map(({ id, displayName, area }, index) => ({
    employeeId: id,
    displayName,
    area,
    // Den ganzen Monat Inhaber (unbezahlt): keine Lohnschätzung (TASK-091).
    ...(paidWindow(inputs.employees[index], month).status === 'unpaid' && {
      unpaid: true as const,
    }),
    base: {
      month,
      today: inputs.today,
      employee: inputs.employees[index],
      taxProfiles: profiles
        .filter((profile) => profile.employeeId === id)
        .map(profileFields),
      shifts: inputs.shifts.filter((shift) => shift.employeeId === id),
      ist: zeMonth
        ? byEmployee.get(id) ?? payrollPerson(null, null)
        : undefined,
      coverage,
      actualMonthBoundary: zeMonth?.monthBoundaryEmployeeIds.has(id) ?? false,
      absences: inputs.absences.filter((absence) => absence.employeeId === id),
      wages: inputs.wages,
      surchargeProfiles: inputs.surchargeProfiles,
      closedWeekdays: inputs.closedWeekdays.weekdays,
      overtimeMode: choices.find((choice) => choice.employeeId === id)?.mode,
    },
  }))
  const common = {
    month: monthKey,
    period: month,
    today: inputs.today,
    ...(zeMonth && {
      istMonth: monthReadStatus(zeMonth),
      unmatchedPersons: unmatched,
    }),
  }
  const phase = monthPhase(month, inputs.today)
  // Die Liste zeigt nur Personen mit Lohn; die Detailseite sagt „unbezahlt“.
  return {
    ...common,
    area,
    phase,
    rows: employeeId === undefined ? rows.filter((row) => !row.unpaid) : rows,
  }
}

/**
 * Lohnschätzung eines Monats. Ohne `zeMonth` (z. B. im Abgleich, TASK-071)
 * bleibt es bei der Planbasis; mit `zeMonth` gilt Plan ↔ Ist nach TASK-074.
 */
export async function estimatePayrollForMonth(
  dienstplan: DienstplanService,
  month: ReturnType<typeof requireMonth>,
  area = 'alle',
  employeeId?: number,
  detail = false,
  zeMonth?: ZeMonthRead
) {
  const { rows: inputs, ...common } = await loadPayrollInputs(
    dienstplan,
    month,
    area,
    employeeId,
    { zeMonth }
  )
  const rows = inputs.map(({ base, ...person }) => ({
    ...person,
    ...monthPayroll(base, { detail }),
    ...(detail && {
      days: dayComparison({
        period: month,
        shifts: base.shifts,
        coverage: base.coverage,
        readCopy:
          zeMonth && base.ist && base.ist.minutes !== null
            ? zeMonth.readCopy
            : null,
        employeeId: person.employeeId,
      }),
    }),
  }))
  return { ...common, rows, totals: monthPayrollOverview(rows, common.phase) }
}

export async function putOvertimeChoice(req: Request) {
  const employeeId = pathId(req.params.employeeId, employeeNotFound)
  const period = requireMonth(req.params.month)
  const month = period.from.slice(0, 7)
  const { mode } = bodyOf(req)
  if (mode !== payoutMode && mode !== creditMode) {
    throw new DienstplanError(
      400,
      'invalid_overtime_mode',
      'Bitte Auszahlung oder Freizeitausgleich wählen.'
    )
  }
  return getSequelize().transaction(async (transaction) => {
    const options = { transaction, logging: false }
    const employee = await Employee.findByPk(employeeId, {
      ...options,
      attributes: ['id', 'entryDate', 'exitDate'],
      include: [
        {
          association: 'contracts',
          attributes: ['validFrom', 'employmentType'],
        },
      ],
    })
    if (!employee) employeeNotFound()
    // Inhaber (unbezahlt, TASK-091): keine Überstunden, nichts zu wählen.
    if (paidWindow(employee, period).status === 'unpaid') {
      throw new DienstplanError(
        409,
        'unpaid_employee',
        'Für Inhaber (unbezahlt) werden keine Überstunden bezahlt oder abgefeiert.'
      )
    }
    const where = { employeeId, month }
    const existing = await OvertimeChoice.findOne({ where, ...options })
    const changed = mode !== (existing?.mode ?? payoutMode)
    if (changed) {
      if (mode === payoutMode) await existing?.destroy(options)
      else await OvertimeChoice.create({ ...where, mode }, options)
      const [year, monthNumber] = month.split('-')
      const label = mode === creditMode ? 'Freizeitausgleich' : 'Auszahlung'
      await audit(
        req,
        'update',
        'overtime_choice',
        employeeId,
        { message: `Überstunden ${monthNumber}/${year}: ${label}` },
        { transaction }
      )
    }
    return { employeeId, month, mode }
  })
}
