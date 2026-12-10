const { monthPayroll } = require('../../src/services/lohn-monat.core')
const { actualContractualTarget } = require('../../src/services/lohn-ist.core')
const { proposedSurchargeRules } = require('../../src/services/lohn.core')
const {
  parseEnvelope,
  SCHEMAS,
} = require('../../src/services/zeiterfassung.core')
const {
  mergeMonthResponses,
  normalizeMonthStatus,
  normalizeMonthSummary,
  payrollPerson,
  dayComparison,
} = require('../../src/services/zeiterfassung-monat.core')

const month = { from: '2027-01-01', to: '2027-01-31' }
const rules = proposedSurchargeRules(month.from)
const contract = {
  validFrom: month.from,
  employmentType: 'teilzeit',
  employmentConfirmed: true,
  weeklyHours: 6,
  hourlyWageCents: 1600,
  surchargeProfileId: 1,
}
const shift = {
  employeeId: 7,
  date: '2027-01-05',
  startTime: '08:00',
  endTime: '09:00',
  breakMinutes: 0,
}
const buckets = {
  estg_night_25: 60,
  estg_night_40: 60,
  estg_sunday_50: 120,
  estg_holiday_125: 60,
  estg_holiday_150: 60,
  arbzg_night: 180,
}
const minutes = {
  worked: 480,
  soll: 1500,
  balanceDelta: 0,
  openDays: 0,
  absence: { urlaub: 60, feiertag: 90, sonstiges_bezahlt: 30 },
  buckets,
}

function fromZe(status, input = minutes) {
  const closeHash =
    status === 'abgeschlossen' ? `sha256:${'a'.repeat(64)}` : null
  const fields = { month: '2027-01', status, closeHash }
  const person = { personId: 'p_vera_test', personRef: 'bakery-employee:7' }
  const envelope = (schema, details) =>
    parseEnvelope(
      {
        success: true,
        schema,
        coverage: month,
        data: { ...fields, ...details },
      },
      schema
    )
  const monthStatus = normalizeMonthStatus(
    fields.month,
    envelope(SCHEMAS.monat, {
      closedAt: closeHash ? '2027-02-01T10:00:00+01:00' : null,
      persons:
        status === 'no-data'
          ? []
          : [{ ...person, openSessions: 1, daysWithWarnings: 2 }],
    })
  )
  const summary = normalizeMonthSummary(
    fields.month,
    envelope(SCHEMAS.monatssumme, {
      persons: status === 'no-data' ? [] : [{ ...person, minutes: input }],
    })
  )
  const result = mergeMonthResponses(month, monthStatus, summary)
  return result
    ? payrollPerson(result.payload, result.payload.persons[0])
    : null
}

function estimate(ist, overrides = {}, options) {
  return monthPayroll(
    {
      month,
      today: '2027-02-03',
      employee: { id: 7, active: true, entryDate: month.from },
      contracts: [contract],
      closedWeekdays: [1],
      shifts: [shift],
      absences: [
        {
          employeeId: 7,
          type: 'urlaub',
          startDate: '2027-01-07',
          endDate: '2027-01-09',
        },
      ],
      surchargeProfiles: [{ id: 1, rules }],
      coverage: month,
      ist,
      ...overrides,
    },
    options
  )
}

it('bewertet die fertigen Ist-Fenster kumulativ mit der bestehenden §-3b-Aufteilung', () => {
  const row = estimate(
    fromZe('abgeschlossen', {
      ...minutes,
      buckets: { ...buckets, neues_fenster: 480 },
    })
  )
  expect(row).toMatchObject({
    source: 'ist',
    full: {
      hours: {
        plannedMinutes: 60,
        workedMinutes: 480,
        paidAbsenceMinutes: 180,
        targetMinutes: 1440,
      },
      components: { base: 17600, surchargeTaxFree: 7040, surchargeTaxable: 0 },
      grossCents: 24640,
      surcharges: {
        projected: false,
        ruleMinutes: {
          nacht: 60,
          nacht_0_4: 60,
          sonntag: 120,
          feiertag: 60,
          feiertag_hoch: 60,
        },
      },
      zeiterfassungControl: {
        target: { verwaltung: 1620, zeiterfassung: 1500 },
        balance: { verwaltung: -960, zeiterfassung: 0 },
      },
    },
    comparison: {
      plan: { workedMinutes: 60 },
      ist: {
        workedMinutes: 480,
        nightMinutes: 120,
        sundayMinutes: 120,
        holidayMinutes: 120,
      },
    },
  })
  expect(row.comparison.deltaGrossCents).toBe(
    24640 - estimate().full.grossCents
  )
  expect(row.full.surcharges.minutes).toEqual(buckets)
  expect(row.ist.minutes.absence).toEqual(minutes.absence)
})

it('liefert im Detail die Ist-Minuten je Vertragsfenster (TASK-067)', () => {
  const row = estimate(fromZe('abgeschlossen', minutes), {}, { detail: true })
  expect(row.source).toBe('ist')
  const windows = row.full.surcharges.paidWindows
  expect(Array.isArray(windows)).toBe(true)
  expect(windows.length).toBeGreaterThan(0)
  for (const window of windows) {
    expect(window).toEqual(
      expect.objectContaining({
        kind: expect.any(String),
        percent: expect.any(Number),
        minutes: expect.any(Number),
      })
    )
  }
  expect(
    estimate(fromZe('abgeschlossen', minutes)).full.surcharges
  ).not.toHaveProperty('paidWindows')
})

it('übernimmt Feiertag und höhere Feiertagsminuten ohne fiktiven Sonntag', () => {
  const row = estimate(
    fromZe('abgeschlossen', {
      ...minutes,
      buckets: { ...buckets, estg_sunday_50: 0 },
    })
  )
  expect(row.full.surcharges).toMatchObject({
    contractualCents: 5440,
    ruleMinutes: { sonntag: 0, feiertag: 60, feiertag_hoch: 60 },
  })
})

it('nutzt die SV-Kappung aus der bestehenden Aufteilung und lässt ArbZG-Minuten aus der Bewertung', () => {
  const row = estimate(fromZe('abgeschlossen'), {
    contracts: [{ ...contract, hourlyWageCents: 4000 }],
  })
  expect(row.full.surcharges).toMatchObject({
    contractualCents: 17600,
    taxFreeCents: 17600,
    svFreeCents: 11000,
    svLiableCents: 6600,
  })
  const note = estimate(fromZe('abgeschlossen'), {
    contracts: [{ ...contract, surchargeProfileId: null }],
  }).full.surcharges
  expect(note.contractualCents).toBe(0)
  expect(note.nightWithoutSurcharge).toMatchObject([{ minutes: 180 }])
})

it('verwendet den regulären Nachtsatz auch im erhöhten Steuerfenster, wenn kein erhöhter Satz vereinbart ist', () => {
  const row = estimate(fromZe('abgeschlossen'), {
    surchargeProfiles: [
      { id: 1, rules: rules.filter(({ kind }) => kind !== 'nacht_0_4') },
    ],
  })
  expect(row.full.surcharges).toMatchObject({
    contractualCents: 6800,
    ruleMinutes: { nacht: 120, nacht_0_4: 0 },
  })
})

it.each(['bucket', 'anderes Fenster'])(
  'hält den Zuschlag bei fehlendem %s offen',
  (reason) => {
    const withoutSunday = { ...buckets }
    delete withoutSunday.estg_sunday_50
    const profile = rules.map((rule) =>
      rule.kind === 'sonntag' && reason !== 'bucket'
        ? { ...rule, fromTime: '07:00', toTime: '15:00' }
        : rule
    )
    const row = estimate(
      fromZe('abgeschlossen', {
        ...minutes,
        buckets: reason === 'bucket' ? withoutSunday : buckets,
      }),
      { surchargeProfiles: [{ id: 1, rules: profile }] }
    )
    expect(row.full.surcharges).toMatchObject({
      contractStatus: 'open',
      ruleMinutes: { sonntag: null, nacht: 60 },
      contractualCents: null,
    })
    expect(row.comparison.deltaGrossCents).toBeNull()
  }
)

it('lässt bei einem Satzwechsel nur zuordenbare Beträge stehen und berechnet das Soll tageweise', () => {
  const row = estimate(fromZe('abgeschlossen'), {
    contracts: [
      contract,
      {
        ...contract,
        validFrom: '2027-01-16',
        hourlyWageCents: 1700,
        weeklyHours: 12,
      },
    ],
  })
  expect(row).toMatchObject({
    source: 'ist',
    full: {
      grossCents: null,
      hours: { workedMinutes: 480, paidAbsenceMinutes: 180 },
      components: { base: null, overtime: 0 },
      surcharges: { contractStatus: 'open' },
      zeiterfassungControl: { target: { verwaltung: 2460 } },
    },
  })
})

it('bewertet einen Teilzeitraum nur dann als Ist, wenn er die gesamte Beschäftigung im Monat abdeckt', () => {
  const coverage = { from: '2027-01-15', to: '2027-01-30' }
  const ist = fromZe('abgeschlossen')
  expect(estimate(ist, { coverage })).toMatchObject({
    source: 'plan',
    ist: { status: 'vorläufig', partialPeriod: true },
    comparison: {
      ist: { workedMinutes: 480, grossCents: null },
      deltaGrossCents: null,
    },
  })
  expect(
    estimate(ist, {
      coverage,
      employee: {
        id: 7,
        active: true,
        entryDate: coverage.from,
        exitDate: coverage.to,
      },
      shifts: [],
      absences: [],
    })
  ).toMatchObject({
    source: 'ist',
    ist: { status: 'abgeschlossen', partialPeriod: false },
    full: { hours: { workedMinutes: 480 } },
  })
})

it.each(['2026-12-31', '2027-01-31'])(
  'hält Ist-Brutto und Bruttodifferenz bei einer Schicht über die Monatsgrenze am %s offen',
  (date) => {
    const row = estimate(fromZe('abgeschlossen'), {
      shifts: [{ ...shift, date, startTime: '23:00', endTime: '05:00' }],
    })
    expect(row).toMatchObject({
      source: 'plan',
      comparison: {
        monthBoundaryShift: true,
        ist: { workedMinutes: 480, grossCents: null },
        deltaGrossCents: null,
      },
    })
  }
)

it('wertet eine Schicht bis genau Mitternacht am Monatsende ohne Monatswechselhinweis aus', () => {
  const row = estimate(fromZe('abgeschlossen'), {
    shifts: [
      { ...shift, date: month.to, startTime: '23:00', endTime: '00:00' },
    ],
  })
  expect(row).toMatchObject({
    source: 'ist',
    comparison: { monthBoundaryShift: false },
  })
})

it('rundet das Vertrags-Soll einschließlich Feiertag einmal und bewahrt das Plan-Soll', () => {
  const ist = fromZe('abgeschlossen', {
    ...minutes,
    worked: 1631,
    soll: 1631,
    balanceDelta: 0,
    absence: { urlaub: 0, feiertag: 0, sonstiges_bezahlt: 0 },
  })
  const overrides = {
    contracts: [{ ...contract, weeklyHours: 6.04 }],
    absences: [],
  }
  expect(estimate(ist, overrides)).toMatchObject({
    full: {
      hours: { targetMinutes: 1631, overtimeMinutes: 0 },
      zeiterfassungControl: { target: null, balance: null },
    },
  })
  expect(estimate(undefined, overrides).full.hours.targetMinutes).toBe(1570)
})

it('bewertet gleichwertige Zuschlagsbasen bei einem Wechsel der Wochenstunden', () => {
  const row = estimate(fromZe('abgeschlossen'), {
    contracts: [
      contract,
      { ...contract, validFrom: '2027-01-16', weeklyHours: 12 },
    ],
  })
  expect(row.full.surcharges).toMatchObject({
    contractStatus: 'ok',
    contractualCents: 7040,
    ruleMinutes: { nacht: 60, nacht_0_4: 60 },
  })
})

it('meldet bei Teilabdeckung keine Soll- oder Saldoabweichung', () => {
  const cases = [
    {
      ist: fromZe('abgeschlossen'),
      coverage: { ...month, from: '2027-01-15' },
    },
    {
      ist: fromZe('offen'),
      today: '2027-01-05',
      coverage: { ...month, to: '2027-01-05' },
    },
  ]
  for (const { ist, ...overrides } of cases) {
    const row = estimate(ist, overrides)
    expect(row.source).toBe('plan')
    expect(row.full.zeiterfassungControl).toBeUndefined()
    expect(row.comparison.ist.workedMinutes).toBe(480)
  }
})

it('akzeptiert im offenen Monat Zuschlagsminuten von heute neben Arbeitsminuten bis gestern', () => {
  const input = {
    ...minutes,
    buckets: { ...buckets, estg_night_25: 481 },
  }
  expect(estimate(fromZe('offen', input))).toMatchObject({
    source: 'plan',
    comparison: {
      ist: { workedMinutes: 480, nightMinutes: 541, grossCents: null },
    },
  })
  expect(fromZe('abgeschlossen', input)).toBeNull()
})

it('rundet einen halben Ist-Soll-Minutenwert bei Vertragswechsel exakt auf', () => {
  const period = { from: '2027-12-01', to: '2027-12-31' }
  const employee = {
    id: 7,
    contracts: [
      { ...contract, weeklyHours: 6.04 },
      { ...contract, validFrom: '2027-12-25', weeklyHours: 12.49 },
    ],
  }
  expect(
    actualContractualTarget({ employee, period, closedWeekdays: [] })
  ).toBe(1913)
})

it.each([
  ['offen', minutes, 'vorläufig', 480],
  [
    'offen',
    { ...minutes, worked: null, balanceDelta: null, openDays: 4 },
    'offen',
    null,
  ],
  ['abgeschlossen', null, 'no-data', null],
  ['no-data', null, 'no-data', null],
])(
  'belässt die Schätzung bei Plan für Monatsstand %s und Personenstand %s',
  (status, input, personStatus, worked) => {
    const row = estimate(fromZe(status, input))
    expect(row.source).toBe('plan')
    const { zeiterfassungControl, ...plan } = row.full
    expect(plan).toEqual(estimate().full)
    if (input === null) {
      expect(zeiterfassungControl).toBeUndefined()
    } else {
      expect(zeiterfassungControl).toMatchObject({
        target: { verwaltung: 1620, zeiterfassung: 1500 },
        balance:
          worked === null ? null : { verwaltung: -960, zeiterfassung: 0 },
      })
    }
    expect(row.ist.status).toBe(personStatus)
    expect(row.comparison.ist.workedMinutes).toBe(worked)
    expect(row.comparison.ist.nightMinutes).toBe(input === null ? null : 120)
    expect(row.comparison.deltaGrossCents).toBeNull()
  }
)

it('lässt Tage ohne Eintrag, außerhalb der Abdeckung und mit laufender Sitzung offen', () => {
  const session = (netMinutes, running, warnings = []) => ({
    netMinutes,
    running,
    warnings,
  })
  const readCopy = {
    covered: { from: '2027-01-01', to: '2027-01-05' },
    employees: [
      {
        employeeId: 7,
        days: [
          {
            date: '2027-01-02',
            sessions: [
              session(45, false),
              session(60, false, ['PAUSE_ZU_KURZ']),
            ],
          },
          {
            date: '2027-01-03',
            sessions: [session(30, false), session(null, true)],
          },
          { date: '2027-01-05', sessions: [session(25, false)] },
        ],
      },
    ],
  }
  expect(
    dayComparison({
      period: { from: '2027-01-02', to: '2027-01-05' },
      employeeId: 7,
      shifts: [
        { ...shift, date: '2027-01-02', startTime: '22:00', endTime: '01:00' },
      ],
      coverage: { from: '2027-01-01', to: '2027-01-04' },
      readCopy,
    })
  ).toEqual([
    {
      date: '2027-01-02',
      planShifts: [{ time: '22:00-01:00 (+1)', minutes: 180 }],
      status: 'ok',
      istMinutes: 105,
      hasWarnings: true,
    },
    {
      date: '2027-01-03',
      planShifts: [],
      status: 'offen',
      istMinutes: null,
      hasWarnings: false,
    },
    {
      date: '2027-01-04',
      planShifts: [],
      status: 'no-data',
      istMinutes: null,
      hasWarnings: false,
    },
    {
      date: '2027-01-05',
      planShifts: [],
      status: 'no-data',
      istMinutes: null,
      hasWarnings: false,
    },
  ])
})
