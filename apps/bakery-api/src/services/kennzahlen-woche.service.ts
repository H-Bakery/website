import path from 'path'
import { Op, QueryTypes } from 'sequelize'
import { getSequelize, Shift } from '../models'
import type { AbgleichService } from './abgleich.service'
import type { BackzettelSource } from './backzettel-source'
import type { DienstplanService } from './dienstplan.service'
import type { RestOptions, RestService } from './rest-am-abend.service'

/* eslint-disable @typescript-eslint/no-var-requires */
const core = require('./kennzahlen-woche.core')
const reports = require('./reports.core')
const files = require('./reports-files.core')
const restCore = require('./rest-am-abend.core')
const { loadKalender } = require('./kalender.loader')
const { loadPluProdukte } = require('./plu-produkte.loader')
/* eslint-enable @typescript-eslint/no-var-requires */

export type TargetBand = { min: number | null; max: number | null }

interface Window {
  week: string
  from: string
  to: string
}

type Options = Pick<RestOptions, 'today' | 'log'>

export function createKennzahlenWocheService(
  source: BackzettelSource,
  rest: RestService,
  abgleich: AbgleichService,
  dienstplan: DienstplanService,
  options: Options
) {
  function windows(week: unknown) {
    const today =
      (typeof options.today === 'function' ? options.today() : options.today) ??
      restCore.berlinToday()
    return { today, windows: core.weekWindows(week, today) }
  }

  async function readWeek(selection: ReturnType<typeof windows>) {
    const { today, windows } = selection
    const current: Window = windows.current
    const historyFrom: string = windows.previous.at(-1).from
    const lastYear: Window | null = windows.lastYear
    const ranges = [{ from: historyFrom, to: current.to }]
    if (lastYear) ranges.push(lastYear)
    const loaded = source.load()
    const calendar = loaded.ok
      ? loaded.config.calendar
      : loadKalender(source.paths.kalenderPath).calendar
    const plu = loadPluProdukte(
      path.join(source.paths.hqDir, 'config', 'plu-produkte.yaml')
    )
    const cash = new Map()
    const reportOptions = {
      includeProductGroups: true,
      includeClosingCoverage: true,
      includeVat: true,
    }
    const usableReport = (report: {
      status: string
      closingsComplete: boolean
    }) => report.status === 'ok' && report.closingsComplete
    for (const range of ranges) {
      for (const report of files.readDailyReportsInRange(
        rest.reportsDir,
        range.from,
        range.to,
        options.log,
        reportOptions
      )) {
        if (usableReport(report)) cash.set(report.date, report)
      }
    }

    let lastReportDate: string | null = null
    const reportDates: string[] = files.listReportDates(
      rest.reportsDir,
      options.log
    )
    for (const date of reportDates.reverse()) {
      if (date > today) continue
      if (
        cash.has(date) ||
        (!ranges.some(({ from, to }) => date >= from && date <= to) &&
          files
            .readDailyReportsInRange(
              rest.reportsDir,
              date,
              date,
              options.log,
              reportOptions
            )
            .some(usableReport))
      ) {
        lastReportDate = date
        break
      }
    }

    const [restSummaries, reconciliation, shifts, targetRows] =
      await Promise.all([
        Promise.all(ranges.map((range) => rest.summary(range))),
        abgleich.reconcile({ from: current.from, to: current.to }),
        Shift.findAll({
          attributes: ['date', 'startTime', 'endTime', 'breakMinutes'],
          where: {
            [Op.or]: ranges.map(({ from, to }) => ({
              date: { [Op.between]: [reports.addDays(from, -1), to] },
            })),
          },
        }),
        getSequelize().query<TargetBand & { kpi_key: string }>(
          'SELECT kpi_key, min, max FROM kennzahlen_ziele',
          { type: QueryTypes.SELECT }
        ),
      ])

    const restDays = new Map()
    for (const summary of restSummaries) {
      for (const day of summary.days) restDays.set(day.date, day)
    }

    return core.buildWeek(windows, {
      today,
      calendar,
      closedWeekdays: dienstplan.closedWeekdays().weekdays,
      reports: cash,
      lastReportDate,
      restDays,
      abgleich: reconciliation,
      staffMinutes: core.plannedMinutesByDay(shifts),
      targets: new Map(
        targetRows.map(({ kpi_key, min, max }) => [kpi_key, { min, max }])
      ),
      plu,
    })
  }

  return { windows, readWeek }
}

export type KennzahlenWocheService = ReturnType<
  typeof createKennzahlenWocheService
>
