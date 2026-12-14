import { createHash } from 'node:crypto'
import type { Request } from 'express'
import { Op, Transaction } from 'sequelize'

import { audit } from '../auth/audit'
import {
  Absence,
  Employee,
  HoursReport,
  Shift,
  SurchargeProfile,
  User,
  getSequelize,
} from '../models'
import { DienstplanError, loadDeactivationDates } from './dienstplan.service'

/* eslint-disable @typescript-eslint/no-var-requires */
const { monthHoursReport, paidWindow } = require('./lohn.core')
const {
  addDays,
  dayInfo,
  listDates,
  monthOf,
  rangesOverlap,
  shiftMinutesByDate,
} = require('./vacation.core')
const { csvCell, csvTextCell, deNumber } = require('./partner-stats.core')
/* eslint-enable @typescript-eslint/no-var-requires */

const HOUR_COLUMNS = {
  base: 'Grundstunden',
  estg_night_25: 'Nachtstunden 25 %',
  estg_night_40: 'Nachtstunden 40 % (0–4 Uhr bei Beginn vor Mitternacht)',
  estg_sunday_50: 'Sonntagsstunden 50 %',
  estg_holiday_125: 'Feiertagsstunden 125 %',
  estg_holiday_150: 'Feiertagsstunden 150 %',
} as const
const hourKeys = Object.keys(HOUR_COLUMNS) as (keyof typeof HOUR_COLUMNS)[]
const columns = [
  ...Object.values(HOUR_COLUMNS),
  'Sachbezug Frühstück',
  'Urlaubstage',
  '„Abwesend“-Tage',
]

type HourValues = Record<keyof typeof HOUR_COLUMNS, number | null>
type CalculatedRow = {
  source: 'plan'
  minutes: HourValues | null
  hours: HourValues | null
  nightWindows: ([number, number, true?] | null)[]
  breakfast: boolean | null
  vacationDays: number
  absentDays: number
  absenceConflicts: { date: string; type: 'urlaub' | 'abwesend' }[]
  nightWorkWarning: string | null
}

type ReportRow = CalculatedRow & {
  employeeId: number
  displayName: string
  cells: string[]
}

type SavedConfirmation = Pick<
  HoursReport,
  'confirmedAt' | 'confirmedBy' | 'checksum'
>

function reportCells(row: CalculatedRow) {
  return [
    ...hourKeys.map((key) => {
      if (!row.hours) return key === 'base' ? 'keine Schichten geplant' : '–'
      const hours = row.hours[key]
      return hours === null ? 'offen' : deNumber(hours)
    }),
    row.breakfast === null ? 'offen' : row.breakfast ? 'ja' : 'nein',
    deNumber(row.vacationDays),
    deNumber(row.absentDays),
  ]
}

function reportChecksum(month: string, rows: ReportRow[], shifts: Shift[]) {
  // Kanonische Reihenfolge, ungerundete Minuten und die Angaben der Meldung.
  const values = rows
    .slice()
    .sort((a, b) => a.employeeId - b.employeeId)
    .map((row) => [
      row.employeeId,
      row.displayName,
      row.source,
      row.minutes && hourKeys.map((key) => row.minutes?.[key]),
      row.nightWindows,
      row.breakfast,
      row.vacationDays,
      row.absentDays,
      row.absenceConflicts.map(({ date, type }) => [date, type]),
      row.nightWorkWarning,
    ])
  const revisions = shifts
    .slice()
    .sort((a, b) => a.id - b.id)
    .map((shift) => [
      shift.id,
      shift.employeeId,
      shift.date,
      shift.startTime,
      shift.endTime,
      shift.breakMinutes,
      shift.updatedAt,
    ])
  return createHash('sha256')
    .update(JSON.stringify([month, values, revisions]))
    .digest('hex')
}

function reportMonth(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length !== 7 ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(value) ||
    Number(value.slice(0, 4)) < 2000 ||
    Number(value.slice(0, 4)) > 2100
  ) {
    throw new DienstplanError(
      400,
      'invalid_month',
      'Monat im Format JJJJ-MM angeben (2000 bis 2100).'
    )
  }
  return value
}

function checksumParam(value: unknown): string | undefined {
  if (value === undefined) return undefined
  if (
    typeof value !== 'string' ||
    value.length !== 64 ||
    !/^[a-f0-9]{64}$/.test(value)
  ) {
    throw new DienstplanError(
      400,
      'invalid_checksum',
      'Die Prüfsumme der Stundenmeldung ist ungültig.'
    )
  }
  return value
}

function assertReportChecksum(
  expected: string | undefined,
  actual: string,
  code: string
) {
  if (expected !== undefined && expected !== actual) {
    throw new DienstplanError(
      409,
      code,
      'Die Stundenmeldung hat sich geändert. Bitte prüfe die aktuelle Fassung.'
    )
  }
}

async function loadReport(
  month: string,
  closedWeekdays: number[],
  transaction: Transaction
) {
  const period: { from: string; to: string } = monthOf(`${month}-01`)
  const previous = addDays(period.from, -1)
  const options = { transaction, logging: false }
  const [employees, fetchedShifts, absences, rules, saved] = await Promise.all([
    Employee.findAll({
      ...options,
      attributes: ['id', 'displayName', 'active', 'entryDate', 'exitDate'],
      include: [
        {
          association: 'contracts',
          attributes: [
            'id',
            'employeeId',
            'validFrom',
            'employmentType',
            'surchargeProfileId',
            'mealBreakfast',
          ],
          where: { validFrom: { [Op.lte]: period.to } },
          required: false,
        },
      ],
    }),
    Shift.findAll({
      ...options,
      attributes: [
        'id',
        'employeeId',
        'date',
        'startTime',
        'endTime',
        'breakMinutes',
        'updatedAt',
      ],
      where: { date: { [Op.between]: [previous, period.to] } },
    }),
    Absence.findAll({
      ...options,
      attributes: ['employeeId', 'type', 'startDate', 'endDate', 'halfDay'],
      where: {
        type: { [Op.in]: ['urlaub', 'abwesend'] },
        startDate: { [Op.lte]: period.to },
        endDate: { [Op.gte]: period.from },
      },
    }),
    SurchargeProfile.findAll({
      ...options,
      attributes: ['id'],
      include: ['rules'],
    }),
    HoursReport.findByPk(month, options),
  ])
  const days = listDates(previous, period.to).map((date: string) =>
    dayInfo(date, closedWeekdays)
  )
  const shifts = fetchedShifts.filter((shift) =>
    shiftMinutesByDate(shift).some(
      ({ date }: { date: string }) => period.from <= date && date <= period.to
    )
  )
  const deactivated = await loadDeactivationDates(
    employees.filter((e) => !e.active && !e.exitDate).map((e) => e.id),
    transaction
  )
  const unpaidIds = new Set<number>()
  const rows = employees
    .sort(
      (a, b) => a.displayName.localeCompare(b.displayName, 'de') || a.id - b.id
    )
    .flatMap((employee): ReportRow[] => {
      const { id, entryDate, contracts, active, displayName } = employee
      const exitDate = employee.exitDate ?? deactivated.get(id)
      if (
        !rangesOverlap(
          { startDate: period.from, endDate: period.to },
          {
            startDate: entryDate ?? period.from,
            endDate: exitDate ?? period.to,
          }
        )
      )
        return []
      // Inhaber (unbezahlt) sind keine Beschäftigten: nicht in der Meldung
      // (TASK-091). Bei einem Wechsel im Monat zählt nur der bezahlte Teil.
      if (
        paidWindow({ entryDate, exitDate, contracts }, period).status ===
        'unpaid'
      ) {
        unpaidIds.add(id)
        return []
      }
      const row: CalculatedRow = monthHoursReport({
        month: period,
        employee: { id, entryDate, exitDate, contracts },
        shifts,
        absences,
        days,
        rules,
        closedWeekdays,
      })
      // Fehlen Austritt und Audit-Zeitpunkt, gilt der belegte Monat.
      if (
        !active &&
        !exitDate &&
        !row.minutes &&
        !absences.some((absence) => absence.employeeId === id)
      )
        return []
      return [
        {
          ...row,
          employeeId: id,
          displayName,
          cells: reportCells(row),
        },
      ]
    })
  // Schichten der Inhaber (unbezahlt) ändern die Meldung nicht.
  const reported = shifts.filter((shift) => !unpaidIds.has(shift.employeeId))
  return { rows, checksum: reportChecksum(month, rows, reported), saved }
}

async function reportView(
  month: string,
  rows: ReportRow[],
  checksum: string,
  saved: SavedConfirmation | null,
  transaction: Transaction
) {
  const user =
    saved &&
    (await User.findByPk(saved.confirmedBy, {
      attributes: ['displayName'],
      transaction,
      logging: false,
    }))
  return {
    month,
    source: 'plan' as const,
    sourceLabel: 'aus dem Dienstplan (Plan)',
    pauseNote: 'Pause in der Schichtmitte angenommen',
    columns,
    rows,
    checksum,
    status: !saved
      ? 'open'
      : saved.checksum === checksum
      ? 'confirmed'
      : 'changed',
    confirmation: saved && {
      confirmedAt: saved.confirmedAt,
      confirmedBy: saved.confirmedBy,
      displayName: user?.displayName ?? null,
    },
  }
}

export async function readHoursReport(
  rawMonth: unknown,
  closedWeekdays: number[],
  csvChecksum?: unknown
) {
  const month = reportMonth(rawMonth)
  const expected = checksumParam(csvChecksum)
  return getSequelize().transaction(
    { type: Transaction.TYPES.DEFERRED, logging: false },
    async (transaction) => {
      const { rows, checksum, saved } = await loadReport(
        month,
        closedWeekdays,
        transaction
      )
      assertReportChecksum(expected, checksum, 'stundenmeldung_changed')
      return reportView(month, rows, checksum, saved, transaction)
    }
  )
}

export async function confirmHoursReport(
  req: Request,
  closedWeekdays: number[]
) {
  const month = reportMonth(req.params.month)
  const expected = checksumParam(req.body?.checksum)
  const user = req.user
  if (!user)
    throw new DienstplanError(401, 'unauthorized', 'Bitte melde dich an.')

  return getSequelize().transaction(
    { type: Transaction.TYPES.IMMEDIATE, logging: false },
    async (transaction) => {
      const { rows, checksum, saved } = await loadReport(
        month,
        closedWeekdays,
        transaction
      )
      assertReportChecksum(expected, checksum, 'hours_report_changed')
      if (saved?.checksum !== checksum) {
        const confirmation = {
          checksum,
          confirmedAt: new Date(),
          confirmedBy: user.id,
        }
        await HoursReport.upsert(
          { month, ...confirmation },
          { transaction, logging: false }
        )
        const [year, nr] = month.split('-')
        await audit(
          req,
          'confirm',
          'hours_report',
          month,
          {
            message: `Stundenmeldung ${nr}/${year} bestätigt`,
          },
          { transaction }
        )
        return reportView(month, rows, checksum, confirmation, transaction)
      }
      return reportView(month, rows, checksum, saved, transaction)
    }
  )
}

export function hoursReportCsv({
  rows,
}: Awaited<ReturnType<typeof readHoursReport>>) {
  const header = ['Beschäftigte Person', ...columns].map(csvCell).join(';')
  return (
    '\uFEFF' +
    [
      header,
      ...rows.map(({ displayName, cells }) =>
        [csvTextCell(displayName), ...cells.map(csvCell)].join(';')
      ),
    ].join('\r\n') +
    '\r\n'
  )
}
