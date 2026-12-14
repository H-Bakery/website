/**
 * TASK-091: Beschäftigungsart „Inhaber (unbezahlt)“ (`mitinhaber`). Stunden
 * zählen, Lohn, Abrechnung, Meldung an den Steuerberater, Abgleich und
 * Urlaubsanspruch nicht. Alle Namen und Beträge sind erfunden.
 */
const {
  EMPLOYMENT_TYPES,
  UNPAID_CONTRACT_VALUES,
  checkContractFields,
  hoursOverview,
  monthOf,
  paidInMonth,
  vacationBalance,
  withUnpaidContractValues,
} = require('../../src/services/vacation.core')
const {
  UNPAID_EMPLOYMENT_TYPES,
  minimumWageAt,
  monthHoursReport,
  monthWindowMinutes,
  paidPeriodView,
  paidWindow,
  wageComparisonAt,
} = require('../../src/services/lohn.core')
const {
  monthPayroll,
  monthPayrollOverview,
} = require('../../src/services/lohn-monat.core')
const {
  monthsForReconciliation,
  reconcileMonth,
} = require('../../src/services/lohn-abgleich.core')

const wages = { levels: [], wageRates: [] }
const teilzeit = {
  validFrom: '2026-01-01',
  employmentType: 'teilzeit',
  employmentConfirmed: true,
  weeklyHours: 30,
  hourlyWageCents: 1600,
  wageMode: 'individuell',
}
const inhaber = (validFrom = '2026-01-01', extra) => ({
  validFrom,
  employmentType: 'mitinhaber',
  weeklyHours: null,
  hourlyWageCents: null,
  wageMode: 'individuell',
  ...extra,
})
// Ines Teilhaberin: von Anfang an Gesellschafterin, ohne Lohn.
const ines = {
  id: 7,
  active: true,
  entryDate: '2026-01-01',
  contracts: [inhaber()],
}
// Vera Beispiel: Teilzeit, ab 16.02.2026 Gesellschafterin.
const vera = {
  id: 1,
  active: true,
  entryDate: '2026-01-01',
  contracts: [teilzeit, inhaber('2026-02-16')],
}
const shift = (employeeId, date, startTime = '08:00', endTime = '16:00') => ({
  id: Number(`${employeeId}${date.replaceAll('-', '')}`),
  employeeId,
  date,
  startTime,
  endTime,
  breakMinutes: 0,
})
const february = monthOf('2026-02-01')
const march = monthOf('2026-03-01')

describe('Beschäftigungsart und Vertragswerte', () => {
  it('kennt „mitinhaber“ als eigene Art - nicht die Benutzerrolle „inhaber“', () => {
    expect(EMPLOYMENT_TYPES).toContain('mitinhaber')
    expect(EMPLOYMENT_TYPES).not.toContain('inhaber')
    expect(UNPAID_EMPLOYMENT_TYPES).toEqual(['mitinhaber'])
    expect(checkContractFields({ employmentType: 'mitinhaber' })).toEqual({
      fields: { employmentType: 'mitinhaber' },
    })
    expect(checkContractFields({ employmentType: 'inhaber' }).message).toMatch(
      /Beschäftigungsart muss eines von .*mitinhaber/
    )
  })

  it('leert bei „Inhaber (unbezahlt)“ alle Lohnfelder und lässt die Wochenstunden', () => {
    const fields = {
      employmentType: 'mitinhaber',
      weeklyHours: 20,
      hourlyWageCents: 1500,
      wageMode: 'grundlohn',
      responsibilityLevelId: 2,
      surchargeProfileId: 1,
      employmentConfirmed: true,
      mealBreakfast: true,
      benefitCents: 5000,
      benefitKind: 'gutschein',
      benefitConfirmed: true,
    }
    expect(withUnpaidContractValues(fields, teilzeit)).toEqual({
      ...UNPAID_CONTRACT_VALUES,
      employmentType: 'mitinhaber',
      weeklyHours: 20,
    })
    // Ohne Art im Schreibzugriff gilt die Art des bisherigen Stands.
    expect(withUnpaidContractValues({ weeklyHours: 10 }, inhaber())).toEqual({
      ...UNPAID_CONTRACT_VALUES,
      weeklyHours: 10,
    })
    // Andere Arten bleiben unverändert.
    expect(
      withUnpaidContractValues({ hourlyWageCents: 1500 }, teilzeit)
    ).toEqual({ hourlyWageCents: 1500 })
  })

  it('prüft keinen Mindestlohn und meldet keinen fehlenden Lohn', () => {
    expect(minimumWageAt(inhaber(), '2026-02-01', wages)).toEqual({
      status: 'unpaid',
      limitCents: null,
      warning: null,
    })
    expect(wageComparisonAt(ines, '2026-02-01', wages).minimumWage.status).toBe(
      'unpaid'
    )
  })
})

describe('bezahlter Teil eines Zeitraums', () => {
  it('unterscheidet bezahlt, Wechsel, unbezahlt und nicht beschäftigt', () => {
    expect(paidWindow(vera, monthOf('2026-01-01'))).toEqual({
      status: 'paid',
      from: '2026-01-01',
      to: '2026-01-31',
    })
    expect(paidWindow(vera, february)).toEqual({
      status: 'partial',
      from: '2026-02-01',
      to: '2026-02-15',
    })
    expect(paidWindow(vera, march).status).toBe('unpaid')
    expect(paidWindow(ines, monthOf('2025-12-01')).status).toBe('none')
    expect(paidInMonth(vera, '2026-02')).toBe(true)
    expect(paidInMonth(vera, '2026-03')).toBe(false)
    expect(paidInMonth(ines, '2026-02')).toBe(false)
  })

  it('endet für die Lohnrechnung am Tag vor dem Wechsel - wie ein Austritt', () => {
    const shifts = [
      shift(1, '2026-02-10'),
      shift(1, '2026-02-20'),
      shift(2, '2026-02-20'),
    ]
    const view = paidPeriodView({ employee: vera, shifts, period: february })
    expect(view.employee).toMatchObject({
      entryDate: '2026-01-01',
      exitDate: '2026-02-15',
    })
    // Fremde Schichten bleiben, die unbezahlte Schicht fällt heraus.
    expect(
      view.shifts.map(({ employeeId, date }) => [employeeId, date])
    ).toEqual([
      [1, '2026-02-10'],
      [2, '2026-02-20'],
    ])
  })
})

describe('Stunden & Lohn: Stunden zählen, Lohn nicht', () => {
  const overview = (
    employees,
    shifts,
    period = february,
    today = '2026-03-10'
  ) =>
    hoursOverview({
      periods: { month: period },
      today,
      employees,
      shifts,
      absences: [],
      closedWeekdays: [1],
      wages,
    })

  it('zeigt die Stunden einer Gesellschafterin, aber 0 € und keine offenen Angaben', () => {
    const shifts = [
      shift(7, '2026-02-03'),
      shift(7, '2026-02-04', '21:00', '05:00'),
    ]
    const { rows, totals } = overview([ines], shifts)
    const { month } = rows[0]
    expect(rows[0].unpaid).toBe(true)
    expect(month.unpaid).toBe(true)
    expect(month.plannedMinutes).toBe(16 * 60)
    expect(month.pay).toEqual({
      status: 'unpaid',
      overtimeMinutes: null,
      hourlyWageCents: null,
      amountCents: 0,
    })
    expect(month.wageCost.full).toMatchObject({
      status: 'unpaid',
      plannedMinutes: 16 * 60,
      amountCents: 0,
    })
    expect(month.minimumWageWarnings).toEqual([])
    expect(month.minijob).toBeNull()
    // Nachtarbeit ohne Profil: kein Zuschlag, kein ArbZG-Hinweis.
    expect(month.surcharges.warnings).toEqual([])
    expect(month.surcharges.contractualCents).toBe(0)
    expect(totals.month).toMatchObject({
      plannedMinutes: 16 * 60,
      noTargetCount: 0,
      missingWageCount: 0,
      full: { noTargetCount: 0 },
      wageCost: { full: { amountCents: 0, missingWageCount: 0 } },
    })
  })

  it('rechnet bei einem Wechsel im Monat Lohn und Überstunden nur bis zum Vortag', () => {
    const shifts = [shift(1, '2026-02-10'), shift(1, '2026-02-20')]
    const { rows } = overview([vera], shifts)
    const { month } = rows[0]
    expect(month.unpaid).toBeUndefined()
    expect(month.plannedMinutes).toBe(16 * 60)
    expect(month.wageCost.full).toMatchObject({
      status: 'ok',
      plannedMinutes: 8 * 60,
      hourlyWageCents: 1600,
      amountCents: 8 * 1600,
    })
    expect(month.pay.status).toBe('no-overtime')
  })

  it('zählt die Woche einer Gesellschafterin ohne Überstundenbezahlung', () => {
    const { rows, totals } = hoursOverview({
      periods: { week: { from: '2026-02-02', to: '2026-02-08' } },
      today: '2026-02-05',
      employees: [ines],
      shifts: [shift(7, '2026-02-03')],
      absences: [],
      closedWeekdays: [1],
      wages,
    })
    expect(rows[0].week.pay.status).toBe('unpaid')
    expect(totals.week).toMatchObject({
      plannedMinutes: 480,
      noTargetCount: 0,
      missingWageCount: 0,
    })
  })
})

describe('Lohnschätzung (monthPayroll)', () => {
  const base = {
    month: february,
    today: '2026-03-01',
    taxProfiles: [],
    absences: [],
    surchargeProfiles: [],
  }
  const shifts = ['03', '04', '05', '10', '11', '17', '18', '24'].map((day) =>
    shift(1, `2026-02-${day}`)
  )

  it('schätzt nach einem Wechsel zu „Inhaber (unbezahlt)“ genau wie bei einem Austritt am Vortag', () => {
    const switched = monthPayroll({
      ...base,
      employee: { id: 1, active: true, entryDate: '2026-01-01' },
      contracts: vera.contracts,
      shifts,
    })
    const exited = monthPayroll({
      ...base,
      employee: {
        id: 1,
        active: true,
        entryDate: '2026-01-01',
        exitDate: '2026-02-15',
      },
      contracts: [teilzeit],
      shifts: shifts.filter(({ date }) => date <= '2026-02-15'),
    })
    expect(switched.unpaid).toBeUndefined()
    expect(switched.full.grossCents).toBe(5 * 8 * 1600)
    expect(switched.full.grossCents).toBe(exited.full.grossCents)
    expect(switched.full.hours).toEqual(exited.full.hours)
    expect(switched.full.employerTotalCents).toBe(
      exited.full.employerTotalCents
    )
  })

  it('schätzt ab dem Monat nach dem Wechsel keinen Lohn mehr', () => {
    const result = monthPayroll({
      ...base,
      month: march,
      today: '2026-04-01',
      employee: { id: 1, active: true, entryDate: '2026-01-01' },
      contracts: vera.contracts,
      shifts: [shift(1, '2026-03-03')],
      // Erfasste Ist-Minuten ändern daran nichts.
      ist: { status: 'abgeschlossen', minutes: { worked: 480 } },
    })
    expect(result.unpaid).toBe(true)
    expect(result.full).toMatchObject({
      status: 'no-employment',
      grossCents: 0,
      employerTotalCents: 0,
      hours: { plannedMinutes: 0 },
    })
    expect(result.source).toBeUndefined()
    expect(monthPayrollOverview([result]).full.grossCents.value).toBe(0)
  })
})

describe('Stundenmeldung an den Steuerberater', () => {
  it('meldet nur die bezahlten Tage eines Wechselmonats, auch beim Urlaub', () => {
    const row = monthHoursReport({
      month: '2026-02',
      employee: vera,
      shifts: [shift(1, '2026-02-10'), shift(1, '2026-02-20')],
      absences: [
        {
          employeeId: 1,
          type: 'urlaub',
          startDate: '2026-02-12',
          endDate: '2026-02-19',
        },
      ],
      closedWeekdays: [1],
    })
    expect(row.minutes.base).toBe(8 * 60)
    // Urlaub 12.-15.02. (Do-So, Ruhetag Montag) zählt, 16.-19.02. liegt
    // nach dem Wechsel.
    expect(row.vacationDays).toBe(4)
  })

  it('wertet Schichten an unbezahlten Tagen nicht für Zuschläge aus', () => {
    const result = monthWindowMinutes({
      employee: ines,
      shifts: [shift(7, '2026-02-08', '22:00', '06:00')],
      month: february,
      wages,
    })
    expect(result.minutes.estg_night_25).toBe(0)
    expect(result.warnings).toEqual([])
  })
})

describe('Urlaubsanspruch', () => {
  const input = (contracts) => ({
    year: 2026,
    today: '2026-06-01',
    entitlement: { entitlementDays: 24, carryoverDays: null },
    entryDate: '2026-01-01',
    exitDate: null,
    contracts,
    absences: [
      {
        type: 'urlaub',
        status: 'genehmigt',
        startDate: '2026-01-13',
        endDate: '2026-01-14',
      },
      {
        type: 'urlaub',
        status: 'genehmigt',
        startDate: '2026-05-05',
        endDate: '2026-05-06',
      },
    ],
    closedWeekdays: [1],
  })

  it('hat für Gesellschafter keinen Anspruch und keinen offenen Rest', () => {
    const balance = vacationBalance(input(ines.contracts))
    expect(balance).toMatchObject({
      status: 'unpaid',
      entitlement: null,
      remainingDays: null,
      approvedDays: 4,
    })
  })

  it('rechnet den Anspruch bei einem Wechsel nur für die bezahlten Monate', () => {
    const balance = vacationBalance(input(vera.contracts))
    expect(balance).toMatchObject({
      status: 'ok',
      months: 1,
      fullYear: false,
      entitlement: 2,
      // Nur der Urlaub vor dem Wechsel zählt gegen den Anspruch.
      approvedDays: 2,
      remainingDays: 0,
    })
  })
})

describe('Abgleich Plan ↔ Abrechnung ↔ Bank', () => {
  it('erwartet von Gesellschaftern keine Auszahlung', () => {
    const settings = {
      month: '2026-03',
      today: '2026-04-20',
      transactions: [],
      payeeLinks: [],
      assignments: [],
      cashPayouts: [],
      clearings: [],
      statements: [],
      employees: [
        { id: 1, displayName: 'Vera Beispiel', ...vera },
        { id: 7, displayName: 'Ines Teilhaberin', ...ines },
      ],
      bankMonths: new Set(),
      bankPeriod: null,
    }
    const result = reconcileMonth({
      ...settings,
      estimates: monthsForReconciliation(settings).map((month) => ({
        month,
        rows: [],
        totals: monthPayrollOverview([]),
      })),
    })
    expect(result.rows.map((row) => row.employeeId)).toEqual([])
  })
})
