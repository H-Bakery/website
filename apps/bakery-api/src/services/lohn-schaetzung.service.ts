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

/* eslint-disable @typescript-eslint/no-var-requires */
const {
  monthPayroll,
  monthPayrollOverview,
  OVERTIME_MODES,
} = require('./lohn-monat.core')
const { monthPhase } = require('./vacation.core')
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
  detail = false
) {
  const period = requireMonth(req.query.monat)
  const employeeId = detail
    ? pathId(req.params.employeeId, employeeNotFound)
    : undefined
  const area = detail ? 'alle' : hoursArea(req.query.area)
  const [payroll, statement] = await Promise.all([
    estimatePayrollForMonth(dienstplan, period, area, employeeId, detail),
    employeeId === undefined
      ? null
      : payrollStatementComparison(employeeId, period.from.slice(0, 7)),
  ])
  if (detail) {
    const { month, period, today, rows } = payroll
    return { month, period, today, ...rows[0], statement }
  }
  return payroll
}

export async function estimatePayrollForMonth(
  dienstplan: DienstplanService,
  month: ReturnType<typeof requireMonth>,
  area = 'alle',
  employeeId?: number,
  detail = false
) {
  const inputs = await dienstplan.hoursInputs({ month }, area, {
    payroll: true,
    employeeId,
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
  const rows = inputs.shown.map(({ id, displayName, area }, index) => ({
    employeeId: id,
    displayName,
    area,
    ...monthPayroll(
      {
        month,
        today: inputs.today,
        employee: inputs.employees[index],
        taxProfiles: profiles
          .filter((profile) => profile.employeeId === id)
          .map(profileFields),
        shifts: inputs.shifts.filter((shift) => shift.employeeId === id),
        absences: inputs.absences.filter(
          (absence) => absence.employeeId === id
        ),
        wages: inputs.wages,
        surchargeProfiles: inputs.surchargeProfiles,
        closedWeekdays: inputs.closedWeekdays.weekdays,
        overtimeMode: choices.find((choice) => choice.employeeId === id)?.mode,
      },
      { detail }
    ),
  }))
  const common = { month: monthKey, period: month, today: inputs.today }
  const phase = monthPhase(month, inputs.today)
  return {
    ...common,
    area,
    phase,
    rows,
    totals: monthPayrollOverview(rows, phase),
  }
}

export async function putOvertimeChoice(req: Request) {
  const employeeId = pathId(req.params.employeeId, employeeNotFound)
  const month = requireMonth(req.params.month).from.slice(0, 7)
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
    if (
      !(await Employee.findByPk(employeeId, { ...options, attributes: ['id'] }))
    ) {
      employeeNotFound()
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
