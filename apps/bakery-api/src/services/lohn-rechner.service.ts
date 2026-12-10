import type { Request } from 'express'
import { Op } from 'sequelize'
import {
  Employee,
  EmployeeContract,
  EmployeeTaxProfile,
  SurchargeProfile,
} from '../models'
import {
  bodyOf,
  DienstplanError,
  employeeNotFound,
  loadDeactivationDates,
} from './dienstplan.service'
import { profileFields, requireMonth } from './lohn-schaetzung.service'

/* eslint-disable @typescript-eslint/no-var-requires */
const { contractAt, employmentExitOpen, taxProfileAt } = require('./lohn.core')
const { withinEmployment } = require('./dienstplan-datum.core')
const { checkShiftTimes } = require('./vacation.core')
const { checkTaxProfile } = require('./lohn-steuermerkmale.core')
const {
  MAX_CALCULATOR_CENTS,
  payrollCalculator,
} = require('./lohn-rechner.core')
/* eslint-enable @typescript-eslint/no-var-requires */

function invalid(message: string): never {
  throw new DienstplanError(400, 'validation_failed', message)
}

function object(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    invalid(message)
  return value as Record<string, unknown>
}

function positiveId(value: unknown, message: string) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0)
    invalid(message)
  return value
}

function cents(value: unknown, label: string) {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > MAX_CALCULATOR_CENTS
  ) {
    invalid(
      `${label} bitte in ganzen Cent zwischen 0 und ${(
        MAX_CALCULATOR_CENTS / 100
      ).toLocaleString('de-DE')} € angeben.`
    )
  }
  return value
}

function hours(value: unknown, label: string) {
  if (
    typeof value !== 'number' ||
    value <= 0 ||
    value > 60 ||
    Number(value.toFixed(2)) !== value
  ) {
    invalid(
      `${label} bitte größer als 0 und bis 60 mit höchstens zwei Nachkommastellen angeben.`
    )
  }
  return value
}

function calculatorInput(req: Request) {
  const body = bodyOf(req)
  const {
    direction,
    month,
    employeeId,
    assumption,
    weeklyHours,
    benefitCents,
    surcharges,
  } = body
  const allowed = [
    'direction',
    'month',
    'employeeId',
    'assumption',
    'weeklyHours',
    'benefitCents',
    'surcharges',
    'grossCents',
    'targetNetCents',
  ]
  if (Object.keys(body).some((key) => !allowed.includes(key))) {
    invalid('Die Anfrage enthält ein unbekanntes Rechnerfeld.')
  }
  const period = requireMonth(month)
  const year = Number(period.from.slice(0, 4))
  if (direction !== 'net-to-gross' && direction !== 'gross-to-net') {
    invalid('Bitte eine Rechenrichtung wählen.')
  }
  const reverse = direction === 'net-to-gross'
  const amount = reverse
    ? { targetNetCents: cents(body.targetNetCents, 'Wunsch-Netto') }
    : { grossCents: cents(body.grossCents, 'Monatsgrundbrutto') }
  if ((reverse ? body.grossCents : body.targetNetCents) !== undefined) {
    invalid('Bitte nur den Betrag für die gewählte Rechenrichtung angeben.')
  }

  if (employeeId != null && assumption != null) {
    invalid('Bitte entweder eine Person oder eigene Annahmen wählen.')
  }
  const id =
    employeeId == null
      ? null
      : positiveId(employeeId, 'Bitte eine gültige Person wählen.')
  const assumptionFields =
    assumption == null
      ? null
      : object(
          assumption,
          'Bitte die angenommenen Steuermerkmale als Objekt angeben.'
        )
  if (assumptionFields) {
    const error = checkTaxProfile(assumptionFields)
    if (error) invalid(error.message)
  }

  const weekly =
    weeklyHours == null ? null : hours(weeklyHours, 'Wochenstunden')
  let night = null
  if (surcharges != null) {
    const { profileId, weeklyHours, startTime, endTime, ...rest } = object(
      surcharges,
      'Bitte die Nachtstunden mit Zuschlagsprofil und Zeitfenster angeben.'
    )
    if (Object.keys(rest).length)
      invalid('Die Anfrage enthält ein unbekanntes Zuschlagsfeld.')
    const nightHours = hours(weeklyHours, 'Nachtstunden je Woche')
    if (weekly === null || nightHours > weekly) {
      invalid(
        'Nachtstunden brauchen Wochenstunden und dürfen diese nicht übersteigen.'
      )
    }
    const window = checkShiftTimes(startTime, endTime, 0)
    if (!window.ok) invalid(window.message)
    night = {
      profileId: positiveId(
        profileId,
        'Bitte ein gültiges Zuschlagsprofil wählen.'
      ),
      weeklyHours: nightHours,
      startTime: startTime as string,
      endTime: endTime as string,
    }
  }

  return {
    period,
    year,
    direction,
    id,
    assumed:
      assumptionFields &&
      Object.values(assumptionFields).some((value) => value != null)
        ? assumptionFields
        : null,
    weeklyHours: weekly,
    benefitCents: benefitCents == null ? 0 : cents(benefitCents, 'Sachbezug'),
    night,
    ...amount,
  }
}

async function personAt(id: number, period: { from: string; to: string }) {
  const options = { logging: false }
  const person = await Employee.findByPk(id, {
    attributes: ['id', 'displayName', 'active', 'entryDate', 'exitDate'],
    ...options,
  })
  if (!person) return employeeNotFound()
  const date =
    person.exitDate && person.exitDate < period.to ? person.exitDate : period.to
  const employed =
    date >= period.from &&
    withinEmployment(date, person.entryDate, person.exitDate)
  const openExit =
    employed &&
    !person.active &&
    !person.exitDate &&
    employmentExitOpen(period.from, {
      active: person.active,
      exitDate: person.exitDate,
      deactivatedOn: (await loadDeactivationDates([id])).get(id),
    })
  const where = { employeeId: id, validFrom: { [Op.lte]: date } }
  const [contracts, profiles] =
    employed && !openExit
      ? await Promise.all([
          EmployeeContract.findAll({
            ...options,
            where,
            attributes: ['validFrom', 'employmentType', 'employmentConfirmed'],
          }),
          EmployeeTaxProfile.findAll({ ...options, where }),
        ])
      : [[], []]
  const contract: EmployeeContract | null = contractAt(contracts, date)
  const profile: EmployeeTaxProfile | null = taxProfileAt(profiles, date)
  return {
    openExit,
    profile: profile && profileFields(profile),
    person: {
      id,
      name: person.displayName,
      confirmedEmploymentType: contract?.employmentConfirmed
        ? contract.employmentType
        : null,
      profileDate: profile?.validFrom ?? null,
      ...(openExit && {
        message:
          'Austrittsdatum fehlt. Die Steuer- und SV-Merkmale bleiben offen.',
      }),
    },
  }
}

export async function calculatePayroll(req: Request) {
  const { year, period, id, assumed, night, ...input } = calculatorInput(req)
  const selected = id === null ? null : await personAt(id, period)
  const surchargeProfile = night
    ? await SurchargeProfile.findByPk(night.profileId, {
        include: ['rules'],
        logging: false,
      })
    : null
  if (night && !surchargeProfile)
    invalid('Das gewählte Zuschlagsprofil wurde nicht gefunden.')
  const surcharges = night &&
    surchargeProfile && {
      ...night,
      rules:
        surchargeProfile.rules?.map((row) => ({
          ...row.get({ plain: true }),
          percent: Number(row.percent),
        })) ?? [],
    }
  const assumptions = assumed
    ? { source: 'assumption', profile: assumed }
    : { source: selected ? 'employee' : 'open', profile: null }
  return {
    estimated: true,
    month: period.from.slice(0, 7),
    person: selected?.person ?? null,
    assumptions,
    rows: payrollCalculator({
      ...input,
      year,
      month: period.to,
      profile: selected?.profile ?? assumed,
      openExit: selected?.openExit,
      surcharges,
    }),
  }
}
