'use strict'

const reports = require('./reports.core')
const rest = require('./rest-am-abend.core')
const { isCollectivePosition } = require('./abgleich.core')
const {
  dayInfo,
  timeToMinutes,
  shiftMinutesByDate,
} = require('./vacation.core')

const RULES = Object.freeze({
  restCoverage: 0.8,
  weekdayRestGap: 0.05,
  restTestReductionPoints: 2,
  basketStableReceipts: 0.1,
  basketTestIncreasePercent: 5,
  weekdayReceiptDrop: 0.2,
  weekdayTestIncreasePercent: 10,
  collectiveLimit: 0.1,
  historyWeeks: 4,
  recommendationLimit: 3,
})

// Rest am Abend rundet die Quote vor der Umrechnung auf vier Nachkommastellen.
const REST_PERCENT_DECIMALS = 2

const KPIS = Object.freeze({
  umsatz: {
    titel: 'Umsatz pro Woche',
    einheit: 'EUR',
    quellen: ['Kassenberichte'],
  },
  bons: {
    titel: 'Bons pro Woche',
    einheit: 'Bons',
    quellen: ['Kassenberichte'],
  },
  bon_durchschnitt: {
    titel: 'Bon-Durchschnitt',
    einheit: 'EUR',
    quellen: ['Kassenberichte'],
  },
  umsatz_oeffnungsstunde: {
    titel: 'Umsatz je Öffnungsstunde',
    einheit: 'EUR/h',
    quellen: ['Kassenberichte', 'Öffnungszeiten und Kalender'],
  },
  restquote: {
    titel: 'Restquote (Stück)',
    einheit: '%',
    quellen: ['Rest am Abend', 'Freigegebene Backzettel'],
  },
  umsatz_personalstunde: {
    titel: 'Umsatz je Personalstunde',
    einheit: 'EUR/h',
    quellen: ['Kassenberichte', 'Dienstplan (Planstunden)'],
  },
})

/** Resolve a week by round-tripping with the reports ISO calendar. */
function weekBounds(week) {
  const match =
    typeof week === 'string' && /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/.exec(week)
  if (!match) return null
  const firstMonday = reports.isoWeekStart(`${match[1]}-01-04`)
  if (!rest.isCalendarDate(firstMonday)) return null
  const from = reports.addDays(firstMonday, (Number(match[2]) - 1) * 7)
  if (!rest.isCalendarDate(from)) return null
  const to = reports.addDays(from, 6)
  return rest.isCalendarDate(to) && reports.isoWeek(from) === week
    ? { week, from, to }
    : null
}

function weekWindows(week, today) {
  const latest = reports.isoWeek(
    reports.addDays(reports.isoWeekStart(today), -7)
  )
  const current = weekBounds(week === undefined ? latest : week)
  if (!current) return null
  const previous = Array.from({ length: RULES.historyWeeks }, (_, i) =>
    weekBounds(reports.isoWeek(reports.addDays(current.from, -(i + 1) * 7)))
  )
  if (previous.some((value) => !value)) return null
  const lastYear = String(Number(current.week.slice(0, 4)) - 1).padStart(4, '0')
  return {
    current,
    previous,
    lastYear: weekBounds(`${lastYear}${current.week.slice(4)}`),
    latest,
    next:
      weekBounds(reports.isoWeek(reports.addDays(current.from, 7)))?.week ??
      null,
  }
}

function plannedMinutesByDay(shifts) {
  const minutes = new Map()
  for (const shift of shifts) {
    for (const part of shiftMinutesByDate(shift)) {
      minutes.set(part.date, (minutes.get(part.date) ?? 0) + part.minutes)
    }
  }
  return minutes
}

function validTargetBand(min, max) {
  return (
    (min !== null || max !== null) &&
    [min, max].every((v) => v === null || Number.isFinite(v)) &&
    (min === null || max === null || min <= max)
  )
}

function evaluateTarget(value, band, normalize = (number) => number) {
  if (!band || value === null) return 'kein_ziel'
  const normalizedValue = normalize(value)
  if (band.min !== null && normalizedValue < normalize(band.min))
    return 'darunter'
  if (band.max !== null && normalizedValue > normalize(band.max))
    return 'darueber'
  return 'im_band'
}

const euro = new Intl.NumberFormat('de-DE', {
  style: 'currency',
  currency: 'EUR',
})
const decimal = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 })
const percent = (n) => `${decimal.format(n)} %`
const restPercentFormat = new Intl.NumberFormat('en', {
  useGrouping: false,
  maximumFractionDigits: REST_PERCENT_DECIMALS,
})
const roundRestPercent = (value) => Number(restPercentFormat.format(value))
const mean = (values) => values.reduce((sum, n) => sum + n, 0) / values.length
const deDate = (date) => date.split('-').reverse().join('.')
const missing = (grund) => ({
  wert: null,
  status: 'no-data',
  fehlt: `Daten fehlen: ${grund}`,
  hinweis: null,
})

function measured(wert, complete, hinweis) {
  return {
    wert,
    status: complete ? 'ok' : 'unvollstaendig',
    fehlt: null,
    hinweis: complete ? null : hinweis,
  }
}

function restTotals(days) {
  let baked = 0
  let remaining = 0
  for (const day of days) {
    const unit = day.rest?.byUnit?.['Stück']
    if (day.rest?.restExceedsItems?.length || !unit) continue
    baked += unit.shopBaked
    remaining += unit.rest
  }
  return rest.rate(remaining, baked)
}

function summarizeWeek(window, input) {
  const days = reports.listDates(window.from, window.to).map((date) => ({
    ...dayInfo(date, input.closedWeekdays, input.calendar),
    report: input.reports.get(date),
    rest: input.restDays.get(date),
    minutes: input.staffMinutes.get(date),
  }))
  const open = days.filter((d) => !d.closed)
  const openReported = open.filter((d) => d.report)
  const cash = days.flatMap((d) => (d.report ? [d.report] : []))
  const aggregate = reports.aggregateRange(window.from, window.to, cash)
  const complete =
    open.length > 0 &&
    openReported.length === open.length &&
    window.to < input.today
  const cashHint =
    window.to >= input.today
      ? 'Die Woche ist noch nicht abgeschlossen.'
      : `Kasse unvollständig (${openReported.length} von ${open.length} Öffnungstagen).`
  const noCash = missing('kein Kassenbericht in der Woche.')
  const closedReports = cash.length - openReported.length
  const comparableCash = complete && closedReports === 0
  const cashCompleteness =
    [
      complete ? null : cashHint,
      closedReports
        ? 'Es gibt Kassenberichte an Tagen, die laut Kalender geschlossen sind.'
        : null,
    ]
      .filter(Boolean)
      .join(' ') || null
  const cashValue = (n) =>
    cash.length ? measured(n, comparableCash, cashCompleteness) : noCash

  const { revenue, receiptCount, avgReceipt } = aggregate
  const openingRevenue = closedReports
    ? reports.aggregateRange(
        window.from,
        window.to,
        openReported.map((day) => day.report)
      ).revenue
    : revenue
  const minutesOpen = openReported.reduce((sum, day) => {
    const hours = day.openingHours
    return (
      sum +
      (hours ? timeToMinutes(hours.closes) - timeToMinutes(hours.opens) : 0)
    )
  }, 0)
  const reportedHoursKnown = openReported.every((day) => day.openingHours)
  const staff = days.filter((d) => d.minutes > 0)
  const staffMinutes = staff.reduce((sum, day) => sum + day.minutes, 0)
  const staffedOpenDays = open.filter((d) => d.minutes > 0).length
  const staffComplete = open.length > 0 && staffedOpenDays === open.length
  const staffHint = `Dienstplan unvollständig (${staffedOpenDays} von ${open.length} Öffnungstagen mit Planstunden).`
  const counted = open.filter((d) => d.rest?.status === 'counted')
  const noCount = !open.some(
    (d) => d.rest?.status === 'counted' || d.rest?.status === 'partial'
  )
  const restRate = restTotals(open)
  const restComplete =
    open.length > 0 &&
    open.every(
      (d) =>
        ['counted', 'nothing_baked'].includes(d.rest?.status) &&
        !d.rest?.restExceedsItems?.length
    ) &&
    window.to < input.today

  return {
    ...window,
    days,
    open,
    cash,
    cashCompleteness,
    counted,
    staff,
    staffedOpenDays,
    staffComplete,
    openReported,
    kpis: {
      umsatz: cashValue(revenue),
      bons: cashValue(receiptCount),
      bon_durchschnitt: !cash.length
        ? noCash
        : receiptCount > 0
        ? cashValue(avgReceipt)
        : missing('kein zählbarer Bon für den Durchschnitt.'),
      umsatz_oeffnungsstunde: !cash.length
        ? noCash
        : !reportedHoursKnown || !minutesOpen
        ? missing('keine passenden Öffnungsstunden zu den Kassenberichten.')
        : measured(openingRevenue / (minutesOpen / 60), complete, cashHint),
      restquote:
        restRate === null
          ? missing(
              noCount
                ? 'keine auswertbare Rest-Zählung an einem Öffnungstag.'
                : 'keine auswertbare Zählmenge und Backmenge in Stück.'
            )
          : measured(
              roundRestPercent(restRate * 100),
              restComplete,
              'Rest-Zählung oder Backzettel unvollständig oder Zählung zu prüfen.'
            ),
      umsatz_personalstunde: !staffMinutes
        ? missing('kein Dienstplan mit Arbeitsstunden für die Woche.')
        : !cash.length
        ? noCash
        : measured(
            revenue / (staffMinutes / 60),
            comparableCash && staffComplete,
            [staffComplete ? null : staffHint, cashCompleteness]
              .filter(Boolean)
              .join(' ')
          ),
    },
  }
}

function trend(current, comparison, key) {
  const week = comparison?.week ?? null
  const value = comparison?.kpis[key]
  const fehlt = !comparison
    ? 'Daten fehlen: Diese ISO-Woche gibt es im Vorjahr nicht.'
    : !value || value.status !== 'ok'
    ? value?.fehlt ?? 'Daten fehlen: Die Vergleichswoche ist unvollständig.'
    : current.status !== 'ok'
    ? 'Daten fehlen: Die gewählte Woche ist unvollständig oder ohne Wert.'
    : value.wert <= 0
    ? 'Daten fehlen: Für die prozentuale Differenz ist ein positiver Vergleichswert erforderlich.'
    : null
  return {
    week,
    wert: current.status === 'ok' && value?.status === 'ok' ? value.wert : null,
    differenz_prozent: fehlt
      ? null
      : ((current.wert - value.wert) / value.wert) * 100,
    fehlt,
  }
}

function reportText(date, reason) {
  return date ? `Liegt vor bis ${deDate(date)}.` : `Daten fehlen: ${reason}`
}

function collectiveShare(total, collective, unclassified) {
  return total > 0 && (collective !== 0 || !unclassified)
    ? collective / total
    : null
}

function positionDrivers(cash, plu, cashCompleteness) {
  const available =
    cash.length > 0 &&
    cash.every(
      (d) => !d.positionsMissing && d.products.every((p) => !p.revenueMissing)
    )
  const rows = new Map()
  const grouped = new Map()
  const fromPlus = plu.format === 'plus'
  const bookedPositions = cash.flatMap((day) => day.products)
  let withoutEntry = 0
  let withoutProduct = 0
  if (plu.entries) {
    const bookedPluIds = new Set(
      bookedPositions
        .map((position) => position.productId?.trim())
        .filter((id) => /^\d+$/.test(id))
    )
    for (const id of bookedPluIds) {
      const entry = plu.entries.get(id)
      if (!entry) withoutEntry += 1
      else if (entry.sammel === false && entry.hatProduktzuordnung === false)
        withoutProduct += 1
    }
  }
  const uncertain = fromPlus
    ? [...plu.entries.values()].filter((entry) => entry.unsicher).length
    : 0
  const mappingHints = [
    withoutEntry === 1
      ? '1 PLU der Woche ohne Eintrag.'
      : withoutEntry
      ? `${withoutEntry} PLUs der Woche ohne Eintrag.`
      : null,
    withoutProduct === 1
      ? '1 Einzel-PLU der Woche ohne Produktzuordnung.'
      : withoutProduct
      ? `${withoutProduct} Einzel-PLUs der Woche ohne Produktzuordnung.`
      : null,
    uncertain === 1
      ? '1 Zuordnung unsicher.'
      : uncertain
      ? `${uncertain} Zuordnungen unsicher.`
      : null,
  ]
  let total = 0
  let collective = 0
  let unclassified = false
  const positionsWithGroups = available
    ? bookedPositions.map((position) => {
        const assignment = plu.entries?.get(position.productId?.trim())
        const name = assignment?.produkt ?? (position.productName?.trim() || '')
        return {
          key: position.productId
            ? `plu:${position.productId}`
            : `name:${name}`,
          position,
          name,
          assignment,
          group: assignment?.gruppe ?? position.groupName ?? null,
        }
      })
    : []
  const groupsByPosition = new Map()
  for (const { key, group } of positionsWithGroups) {
    if (!group) continue
    const names = groupsByPosition.get(key) ?? new Set()
    names.add(group)
    groupsByPosition.set(key, names)
  }
  for (const {
    key,
    position,
    name,
    assignment,
    group,
  } of positionsWithGroups) {
    const knownGroups = groupsByPosition.get(key)
    const groupName =
      group ?? (knownGroups?.size === 1 ? [...knownGroups][0] : null)
    const sammel =
      assignment?.sammel ??
      (!fromPlus && isCollectivePosition(position.productName) ? true : null)
    const amount = reports.toCents(position.revenue)
    const unknown = amount !== 0 && sammel === null
    unclassified ||= unknown
    total += amount
    if (sammel) collective += amount
    const map = groupName ? grouped : rows
    const rowKey = groupName ?? key
    const row = map.get(rowKey) ?? {
      name:
        groupName ??
        (name ||
          (position.productId
            ? `Kassenposition ${position.productId}`
            : 'Unbenannte Kassenposition')),
      umsatz: 0,
      sammel: 0,
      unclassified: false,
      typ: groupName ? 'gruppe' : 'position',
    }
    row.umsatz += amount
    if (sammel) row.sammel += amount
    row.unclassified ||= unknown
    map.set(rowKey, row)
  }
  const share = collectiveShare(total, collective, unclassified)
  const groupShares = fromPlus
    ? [...grouped.values()]
        .flatMap((group) => {
          const value = collectiveShare(
            group.umsatz,
            group.sammel,
            group.unclassified
          )
          return value === null
            ? []
            : [
                {
                  gruppe: group.name,
                  wert: value * 100,
                  teilwert: Boolean(cashCompleteness || group.unclassified),
                },
              ]
        })
        .sort((a, b) => a.gruppe.localeCompare(b.gruppe, 'de'))
    : []
  const groupsWithCollective = [...grouped.values()]
    .filter(
      (g) =>
        (collectiveShare(g.umsatz, g.sammel, g.unclassified) ?? 0) >
        RULES.collectiveLimit
    )
    .map((g) => g.name)
    .sort((a, b) => a.localeCompare(b, 'de'))
  const allowedPositions = [...rows.entries()]
    .filter(
      ([key]) =>
        ![...(groupsByPosition.get(key) ?? [])].some((group) =>
          groupsWithCollective.includes(group)
        )
    )
    .map(([, row]) => row)
  const positions = [...grouped.values(), ...allowedPositions]
    .sort((a, b) => b.umsatz - a.umsatz || a.name.localeCompare(b.name, 'de'))
    .map(({ name, typ, umsatz }) => ({
      name,
      typ,
      umsatz: reports.fromCents(umsatz),
    }))
  const pluNote = {
    missing: 'PLU-Zuordnung liegt nicht vor.',
    invalid: 'PLU-Zuordnung nicht lesbar.',
  }[plu.status]
  const positionsReason = !available
    ? 'Kassenberichte oder vollständige Positionsdaten fehlen.'
    : null
  const reason =
    pluNote ??
    positionsReason ??
    (total <= 0
      ? 'kein positiver Positionsumsatz.'
      : 'keine vollständige Klassifikation als Sammel- oder Einzelposition.')

  const classificationHint = unclassified
    ? 'Für einen Teil des Positionsumsatzes fehlt die Klassifikation als Sammel- oder Einzelposition.'
    : null
  const incompleteShare = [cashCompleteness, classificationHint]
    .filter(Boolean)
    .join(' ')
  const shareHint = [
    incompleteShare,
    pluNote,
    fromPlus
      ? 'Erfasst sind die in der PLU-Datei markierten Sammeltasten.'
      : 'Erfasst sind zugeordnete und am Namen erkennbare Sammeltasten.',
  ]
    .filter(Boolean)
    .join(' ')

  return {
    anteil:
      share === null
        ? missing(reason)
        : measured(share * 100, !incompleteShare, incompleteShare),
    hinweis:
      [share === null ? positionsReason : shareHint, ...mappingHints]
        .filter(Boolean)
        .join(' ') || null,
    ...(groupShares.length ? { gruppenanteile: groupShares } : {}),
    gruppen_ohne_produktrangliste: groupsWithCollective,
    top: positions.slice(0, 5),
    flop: positions.slice(-5).reverse(),
    fehlt: positions.length
      ? null
      : `Daten fehlen: ${positionsReason ?? 'keine Kassenpositionen.'}`,
  }
}

function sameDay(a, b) {
  return (
    !a.closed &&
    !b.closed &&
    a.kind === 'normal' &&
    b.kind === 'normal' &&
    a.openingHours &&
    b.openingHours &&
    a.openingHours.opens === b.openingHours.opens &&
    a.openingHours.closes === b.openingHours.closes
  )
}

function weekdayDrivers(current, previous) {
  return current.days.map((d, index) => {
    const history = previous
      .map((week) => week.days[index])
      .filter(
        (day, i) =>
          previous[i].to < current.from && sameDay(d, day) && day.report
      )
    return {
      datum: d.date,
      tag: reports.weekdayLabel(d.date),
      umsatz: d.report?.revenue ?? null,
      bons: d.report?.receiptCount ?? null,
      historie_tage: history.length,
      umsatz_mittel: history.length
        ? mean(history.map((h) => h.report.revenue))
        : null,
      bons_mittel: history.length
        ? mean(history.map((h) => h.report.receiptCount))
        : null,
      hinweis: d.closed
        ? 'Laut Kalender geschlossen.'
        : !d.report
        ? 'Daten fehlen: kein Kassenbericht.'
        : null,
    }
  })
}

function hourDrivers(cash) {
  const hours = new Map()
  for (const day of cash) {
    for (const hour of day.hours) {
      hours.set(
        hour.hour,
        (hours.get(hour.hour) ?? 0) + reports.toCents(hour.revenue)
      )
    }
  }
  return [...hours.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([stunde, cents]) => ({ stunde, umsatz: reports.fromCents(cents) }))
}

function dataStand(current, input, abgleich, positions) {
  const latest = (days) => days.at(-1)?.date ?? null
  const lastCash = input.lastReportDate ?? null
  const abgleichDays = new Map((abgleich?.days ?? []).map((d) => [d.date, d]))
  const freigaben = current.open.map(({ date }) => {
    const day = abgleichDays.get(date)
    const status =
      day?.basis ??
      (date > input.today
        ? 'zukuenftig'
        : day?.status === 'no_backzettel' &&
          abgleich.configStatus !== 'no-config'
        ? 'fehlt'
        : 'unbekannt')
    return { datum: date, status }
  })
  const released = freigaben
    .filter((d) => d.status === 'freigegeben')
    .map(({ datum }) => ({ date: datum }))
  const countText = (days, action, noDataReason) =>
    current.open.length
      ? `${days.length} von ${
          current.open.length
        } Öffnungstagen ${action}. ${reportText(latest(days), noDataReason)}`
      : 'Keine Öffnungstage in der Woche.'
  const notInApp = (key, titel, hinweis) => ({
    key,
    titel,
    bis: null,
    status: 'no-data',
    text: `Daten fehlen: ${hinweis} (nicht in der App).`,
  })
  const covering = (key, titel, days, action, reason) => ({
    key,
    titel,
    bis: latest(days),
    status: !days.length
      ? 'no-data'
      : days.length === current.open.length
      ? 'ok'
      : 'unvollstaendig',
    text: countText(days, action, reason),
    anzahl: days.length,
    oeffnungstage: current.open.length,
  })
  return [
    {
      key: 'letzte_kasse',
      titel: 'Letzter Kassentag',
      bis: lastCash,
      status: lastCash ? 'ok' : 'no-data',
      text: reportText(lastCash, 'kein lesbarer Kassenbericht.'),
    },
    covering(
      'kasse',
      'Kasse in der Woche',
      current.openReported,
      'mit Kassenbericht',
      'kein Bericht an einem Öffnungstag.'
    ),
    covering(
      'rest',
      'Rest-Zählung',
      current.counted,
      'vollständig gezählt',
      'keine vollständige Zählung an einem Öffnungstag.'
    ),
    {
      ...covering(
        'backzettel',
        'Backzettel',
        released,
        'freigegeben',
        'kein freigegebener Backzettel an einem Öffnungstag.'
      ),
      freigaben,
    },
    {
      key: 'dienstplan',
      titel: 'Dienstplan (geplant)',
      bis: latest(current.staff),
      status: !current.staff.length
        ? 'no-data'
        : current.staffComplete
        ? 'ok'
        : 'unvollstaendig',
      text: current.staff.length
        ? `${current.staffedOpenDays} von ${
            current.open.length
          } Öffnungstagen mit Planstunden. ${reportText(latest(current.staff))}`
        : reportText(null, 'kein Dienstplan mit Arbeitsstunden in der Woche.'),
      anzahl: current.staffedOpenDays,
      oeffnungstage: current.open.length,
    },
    {
      key: 'sammeltasten',
      titel: 'Sammeltasten-Anteil',
      wert: positions.anteil.wert,
      bis: positions.anteil.wert === null ? null : latest(current.cash),
      status: positions.anteil.status,
      text:
        positions.anteil.fehlt ??
        `${percent(positions.anteil.wert)} des Positionsumsatzes. ${reportText(
          latest(current.cash)
        )}`,
      hinweis: positions.hinweis,
      ...(positions.gruppenanteile
        ? { gruppenanteile: positions.gruppenanteile }
        : {}),
    },
    {
      key: 'kalender',
      titel: 'Öffnungskalender',
      bis: null,
      status: !input.calendar
        ? 'no-data'
        : current.days.some((d) => d.calendar === 'year-missing')
        ? 'unvollstaendig'
        : 'ok',
      text: !input.calendar
        ? 'Daten fehlen: kein lesbarer Sonderkalender. Es gelten Wochenplan und gesetzliche Feiertage.'
        : current.days.some((d) => d.calendar === 'year-missing')
        ? 'Daten fehlen: Kalenderjahr ohne Sonderkalender. Es gelten Wochenplan und gesetzliche Feiertage.'
        : reportText(current.to),
    },
    notInApp('bwa', 'BWA', 'betriebswirtschaftliche Auswertung'),
    notInApp(
      'einkaufspreise',
      'Einkaufspreise',
      'Einkaufspreise für die Wochenanalyse'
    ),
  ]
}

function recommend(title, why, testplan) {
  return {
    titel: title,
    warum: why,
    evidenz: 'Hinweis, kein Beweis',
    testplan: { dauer_wochen: 8, ...testplan },
  }
}

function recommendations(current, previous, weekdays, reference, today) {
  if (current.to >= today) {
    return {
      items: [],
      erklaerung:
        'Zu wenig Daten für Empfehlungen: Die Woche ist noch nicht abgeschlossen.',
    }
  }
  const items = []
  const open = current.open.length
  const release = reference.find((source) => source.key === 'backzettel').anzahl
  const countCoverage = open >= 2 && release === open
  if (countCoverage && current.counted.length / open < RULES.restCoverage) {
    items.push(
      recommend(
        'Eine feste Zählroutine bei Ladenschluss erproben.',
        `Rest-Zählung im Datenstand: ${current.counted.length} von ${open} Öffnungstagen vollständig gezählt.`,
        {
          design:
            'Zwei Wochen Ausgangslage erfassen, dann vier Wochen mit fester Zählroutine vergleichen.',
          dauer_wochen: 6,
          messgroesse: 'Anteil vollständig gezählter Öffnungstage',
          erfolgsschwelle: `In der Testphase sind mindestens ${percent(
            RULES.restCoverage * 100
          )} der Öffnungstage vollständig gezählt und der Anteil liegt über der Ausgangslage.`,
          leitplanken: 'Umsatz und Bons wie bisher erfassen.',
          abbruch:
            'Test unterbrechen, wenn der reguläre Ladenschluss wiederholt verzögert wird.',
        }
      )
    )
  }

  const weeks = [current, ...previous]
  const restSample = current.days
    .map((day, i) => {
      const comparisons = previous.map((w) => ({
        day: w.days[i],
        average: w.kpis.restquote.wert,
      }))
      if (
        comparisons.some(
          ({ day: past, average }) =>
            !sameDay(day, past) ||
            average === null ||
            past.rest?.status !== 'counted' ||
            past.rest.restExceedsItems?.length ||
            past.rest.byUnit?.['Stück']?.rate == null
        )
      )
        return null
      if (previous.some((w) => w.kpis.restquote.status !== 'ok')) return null
      const values = comparisons.map(({ day: past, average }) => ({
        quote: past.rest.byUnit['Stück'].rate * 100,
        woche: average,
      }))
      return {
        tag: reports.weekdayLabel(day.date),
        von: previous.at(-1).from,
        bis: previous[0].to,
        werte: values,
        luecke: Math.min(
          ...values.map((entry) => (entry.quote - entry.woche) / 100)
        ),
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.luecke - a.luecke)
  const excess = restSample.find(
    (d) => d.luecke >= RULES.weekdayRestGap - Number.EPSILON
  )
  if (excess) {
    items.push(
      recommend(
        `Am ${excess.tag} eine kleinere Backmenge für einen Teil des Sortiments erproben.`,
        `Rest am Abend: Die Stückquote am ${
          excess.tag
        } lag in jeder der vier Vorwochen mindestens ${decimal.format(
          excess.luecke * 100
        )} Prozentpunkte über der jeweiligen Wochenquote (${deDate(
          excess.von
        )} bis ${deDate(excess.bis)}).`,
        {
          design:
            'Acht Wochen abwechselnd mit der üblichen und einer leicht verringerten Menge an diesem Wochentag backen.',
          messgroesse: 'Restquote in Stück am Testtag',
          erfolgsschwelle: `Die Stück-Restquote der Testtage liegt mindestens ${RULES.restTestReductionPoints} Prozentpunkte unter der Quote der Vergleichstage.`,
          leitplanken:
            'Umsatz, Bons und vorzeitigen Ausverkauf je Testtag erfassen.',
          abbruch:
            'Zur Ausgangsmenge zurückkehren, wenn ein Testartikel wiederholt vorzeitig ausverkauft ist.',
        }
      )
    )
  }

  const basketBasis = weeks.every(
    (w) =>
      w.kpis.bon_durchschnitt.status === 'ok' &&
      w.kpis.bons.wert > 0 &&
      w.open.length === current.open.length
  )
  if (basketBasis) {
    const counts = weeks.map((w) => w.kpis.bons.wert)
    const basket = weeks.map((w) => w.kpis.bon_durchschnitt.wert)
    if (
      basket.slice(0, -1).every((n, i) => n < basket[i + 1]) &&
      Math.max(...counts) / Math.min(...counts) - 1 <=
        RULES.basketStableReceipts + Number.EPSILON
    ) {
      items.push(
        recommend(
          'Eine sichtbare Produktempfehlung an der Theke erproben.',
          `Kassenberichte und Bon-Durchschnitt: ${euro.format(
            basket.at(-1)
          )} in der ersten, ${euro.format(
            basket[0]
          )} in der gewählten Woche. Vier Rückgänge in Folge bei ${Math.min(
            ...counts
          )} bis ${Math.max(...counts)} Bons je Woche.`,
          {
            design:
              'Acht Wochen dieselbe Produktempfehlung wochenweise ein- und ausblenden.',
            messgroesse: 'Bon-Durchschnitt',
            erfolgsschwelle: `Der Bon-Durchschnitt in den Testwochen liegt mindestens ${percent(
              RULES.basketTestIncreasePercent
            )} über dem Bon-Durchschnitt der Vergleichswochen.`,
            leitplanken:
              'Umsatz und Bons beobachten. Preise und Öffnungszeiten gleich lassen.',
            abbruch:
              'Test abbrechen, wenn Umsatz oder Bons in zwei Testwochen unter der jeweiligen Vergleichswoche liegen.',
          }
        )
      )
    }
  }

  const weekdayBasis = weekdays.filter(
    (d) =>
      d.bons !== null &&
      d.bons_mittel > 0 &&
      d.historie_tage === RULES.historyWeeks
  )
  const lowerTraffic = weekdayBasis
    .map((d) => ({ ...d, drop: 1 - d.bons / d.bons_mittel }))
    .sort((a, b) => b.drop - a.drop)
    .find((d) => d.drop >= RULES.weekdayReceiptDrop - Number.EPSILON)
  if (lowerTraffic) {
    items.push(
      recommend(
        `Am ${lowerTraffic.tag} einen saisonalen Hinweis vor dem Laden erproben.`,
        `Kassenberichte und Wochentagstabelle: ${lowerTraffic.bons} Bons am ${
          lowerTraffic.tag
        } gegenüber Ø ${decimal.format(
          lowerTraffic.bons_mittel
        )} in den vier Vorwochen.`,
        {
          design:
            'Acht Wochen am selben Wochentag den Hinweis abwechselnd aufstellen und weglassen.',
          messgroesse: 'Bons am Testtag',
          erfolgsschwelle: `Die mittlere Bonzahl der Testtage liegt mindestens ${percent(
            RULES.weekdayTestIncreasePercent
          )} über der mittleren Bonzahl der Vergleichstage.`,
          leitplanken:
            'Bruttoumsatz und Bon-Durchschnitt je Testtag beobachten.',
          abbruch:
            'Test beenden, wenn in zwei Testwochen gleichzeitig Umsatz und Bon-Durchschnitt sinken.',
        }
      )
    )
  }

  return {
    items: items.slice(0, RULES.recommendationLimit),
    rest_wochentage: restSample,
    erklaerung: items.length
      ? null
      : countCoverage || restSample.length || basketBasis || weekdayBasis.length
      ? 'Keine Regel ausgelöst.'
      : 'Zu wenig Daten für Empfehlungen: Es fehlen vergleichbare Kassenberichte oder dokumentierte Zähl- und Backtage.',
  }
}

/** Input maps contain dated aggregates only. The output is explicitly projected. */
function buildWeek(windows, input) {
  const current = summarizeWeek(windows.current, input)
  const previous = windows.previous.map((week) => summarizeWeek(week, input))
  const lastYear = windows.lastYear && summarizeWeek(windows.lastYear, input)
  let netCents = 0
  const missingNet = []
  // Alte vat_totals konnten 7 % und 0 % vermischen. Für Wochen-Netto
  // zählen nur die neuen Nettofelder. Die Finanzkennzahlen nutzen den
  // Fallback für ihre als Zahlungssicht gekennzeichnete Auswertung.
  for (const day of current.cash) {
    const net = reports.netRevenue(day, { closingOnly: true })
    if (net) netCents += net.amount
    else missingNet.push(day.date)
  }
  const position = positionDrivers(
    current.cash,
    input.plu,
    current.cashCompleteness
  )
  const wochentage = weekdayDrivers(current, previous)
  const stand = dataStand(current, input, input.abgleich, position)
  const advice = recommendations(
    current,
    previous,
    wochentage,
    stand,
    input.today
  )
  return {
    week: current.week,
    von: current.from,
    bis: current.to,
    vorherige_woche: previous[0].week,
    naechste_woche: windows.next,
    letzte_abgeschlossene_woche: windows.latest,
    datenstand: stand,
    hinweise: [
      'Netto stammt aus den Kassenabschlüssen, wenn für jeden ausgewerteten Abschluss Netto vorliegt.',
      `${rest.RATE_BASIS} Die Kachel vergleicht Stückmengen.`,
      'Personalstunden sind die geplanten Arbeitsstunden aller Bereiche nach Pausen.',
    ],
    kacheln: Object.entries(KPIS).map(([key, info]) => {
      const currentValue = current.kpis[key]
      const zielband = input.targets.get(key) ?? null
      return {
        key,
        ...info,
        ...currentValue,
        ...(key === 'umsatz'
          ? {
              netto:
                current.cash.length && !missingNet.length
                  ? reports.fromCents(netCents)
                  : null,
              netto_hinweis: missingNet.length
                ? `Netto fehlt für ${missingNet.map(deDate).join(', ')}.`
                : null,
            }
          : {}),
        zeitraum: { von: current.from, bis: current.to },
        zielband,
        zielstatus:
          zielband && currentValue.status !== 'ok'
            ? null
            : evaluateTarget(
                currentValue.wert,
                zielband,
                key === 'restquote' ? roundRestPercent : undefined
              ),
        vorwoche: trend(currentValue, previous[0], key),
        vorjahreswoche: trend(currentValue, lastYear, key),
      }
    }),
    treiber: {
      wochentage,
      stunden: hourDrivers(current.cash),
      positionen: position,
      rest_wochentage: advice.rest_wochentage ?? [],
    },
    empfehlungen: advice.items,
    empfehlungen_hinweis: advice.erklaerung,
  }
}

module.exports = {
  KPIS,
  RULES,
  weekBounds,
  weekWindows,
  plannedMinutesByDay,
  validTargetBand,
  evaluateTarget,
  buildWeek,
}
