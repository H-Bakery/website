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
  plannedHours,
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

describe('Prüfrunde 1: Rückwechsel, Wechselmonat, Nachtschicht, mehrere Wechsel', () => {
  // Jonas Probe: erst Gesellschafter, ab 16.02.2026 Teilzeit mit Lohn.
  const jonas = {
    id: 3,
    active: true,
    entryDate: '2026-01-01',
    contracts: [inhaber(), { ...teilzeit, validFrom: '2026-02-16' }],
  }
  const overview = (employees, shifts, period = february) =>
    hoursOverview({
      periods: { month: period },
      today: '2026-03-10',
      employees,
      shifts,
      absences: [],
      closedWeekdays: [1],
      wages,
    })
  const payrollBase = {
    month: february,
    today: '2026-03-01',
    taxProfiles: [],
    absences: [],
    surchargeProfiles: [],
  }

  it('rechnet nach dem Rückwechsel zu bezahlt wie bei einem Eintritt am Wechseltag', () => {
    expect(paidWindow(jonas, february)).toEqual({
      status: 'partial',
      from: '2026-02-16',
      to: '2026-02-28',
    })
    expect(paidInMonth(jonas, '2026-01')).toBe(false)
    expect(paidInMonth(jonas, '2026-02')).toBe(true)
    const shifts = [shift(3, '2026-02-10'), shift(3, '2026-02-20')]
    const switched = monthPayroll({
      ...payrollBase,
      employee: { id: 3, active: true, entryDate: '2026-01-01' },
      contracts: jonas.contracts,
      shifts,
    })
    const entered = monthPayroll({
      ...payrollBase,
      employee: { id: 3, active: true, entryDate: '2026-02-16' },
      contracts: [{ ...teilzeit, validFrom: '2026-02-16' }],
      shifts: shifts.slice(1),
    })
    expect(switched.unpaid).toBeUndefined()
    expect(switched.full.grossCents).toBe(8 * 1600)
    expect(switched.full.hours).toEqual(entered.full.hours)

    const { rows } = overview([jonas], shifts)
    expect(rows[0].unpaid).toBeUndefined()
    expect(rows[0].month.plannedMinutes).toBe(16 * 60)
    expect(rows[0].month.wageCost.full).toMatchObject({
      status: 'ok',
      plannedMinutes: 8 * 60,
      amountCents: 8 * 1600,
    })
    expect(
      monthHoursReport({
        month: '2026-02',
        employee: jonas,
        shifts,
        absences: [],
        closedWeekdays: [1],
      }).minutes.base
    ).toBe(8 * 60)
    expect(
      vacationBalance({
        year: 2026,
        today: '2026-06-01',
        entitlement: { entitlementDays: 24, carryoverDays: null },
        entryDate: '2026-01-01',
        exitDate: null,
        contracts: jonas.contracts,
        absences: [],
        closedWeekdays: [1],
      })
    ).toMatchObject({ status: 'ok', months: 10, entitlement: 20 })
  })

  it('beschriftet „Stunden & Lohn“ nach dem angezeigten Monat, nicht nach heute', () => {
    // Vera war im Januar bezahlt, heute (März) ist sie Gesellschafterin.
    const january = monthOf('2026-01-01')
    const past = overview([vera], [shift(1, '2026-01-13')], january).rows[0]
    expect(past.unpaid).toBeUndefined()
    expect(past.month.wageCost.full).toMatchObject({
      status: 'ok',
      amountCents: 8 * 1600,
    })
    // Jonas war im Januar Gesellschafter, heute ist er bezahlt.
    const before = overview([jonas], [shift(3, '2026-01-13')], january).rows[0]
    expect(before.unpaid).toBe(true)
    expect(before.month.status).toBe('no-target')
  })

  it('zählt im Wechselmonat kein „Soll offen“ für die unbezahlten Tage', () => {
    const { rows, totals } = overview(
      [vera],
      [shift(1, '2026-02-10'), shift(1, '2026-02-20')]
    )
    const paidPart = plannedHours({
      from: february.from,
      to: february.to,
      employee: { ...vera, exitDate: '2026-02-15', contracts: [teilzeit] },
      shifts: [],
      absences: [],
      closedWeekdays: [1],
    })
    expect(rows[0].month.status).toBe('ok')
    expect(rows[0].month.targetMinutes).toBe(paidPart.targetMinutes)
    expect(totals.month.noTargetCount).toBe(0)
    expect(totals.month.full.noTargetCount).toBe(0)
    // Ganz unbezahlt ohne Wochenstunden: kein Soll, aber als unbezahlt markiert.
    expect(
      plannedHours({
        from: march.from,
        to: march.to,
        employee: vera,
        shifts: [],
        absences: [],
        closedWeekdays: [1],
      })
    ).toMatchObject({ targetMinutes: null, status: 'no-target', unpaid: true })
  })

  it('teilt eine Nachtschicht über den Wechsel an Mitternacht', () => {
    const toUnpaid = [shift(1, '2026-02-15', '22:00', '06:00')]
    expect(
      paidPeriodView({ employee: vera, shifts: toUnpaid, period: february })
        .shifts
    ).toEqual([
      expect.objectContaining({
        date: '2026-02-15',
        startTime: '22:00',
        endTime: '00:00',
      }),
    ])
    const payroll = monthPayroll({
      ...payrollBase,
      employee: { id: 1, active: true, entryDate: '2026-01-01' },
      contracts: vera.contracts,
      shifts: toUnpaid,
    })
    expect(payroll.full.hours.plannedMinutes).toBe(2 * 60)
    expect(payroll.full.grossCents).toBe(2 * 1600)
    expect(overview([vera], toUnpaid).rows[0].month.wageCost.full).toEqual({
      status: 'ok',
      plannedMinutes: 2 * 60,
      hourlyWageCents: 1600,
      amountCents: 2 * 1600,
    })
    expect(
      monthHoursReport({
        month: '2026-02',
        employee: vera,
        shifts: toUnpaid,
        absences: [],
        closedWeekdays: [1],
      }).minutes.base
    ).toBe(2 * 60)

    const toPaid = [shift(3, '2026-02-15', '22:00', '06:00')]
    expect(
      paidPeriodView({ employee: jonas, shifts: toPaid, period: february })
        .shifts
    ).toEqual([
      expect.objectContaining({
        date: '2026-02-16',
        startTime: '00:00',
        endTime: '06:00',
      }),
    ])
    expect(overview([jonas], toPaid).rows[0].month.wageCost.full).toMatchObject(
      { status: 'ok', plannedMinutes: 6 * 60, amountCents: 6 * 1600 }
    )
  })

  it('rechnet den Urlaubsanspruch bei mehreren Wechseln je bezahltem Abschnitt', () => {
    const balance = vacationBalance({
      year: 2026,
      today: '2026-08-01',
      entitlement: { entitlementDays: 24, carryoverDays: null },
      entryDate: '2026-01-01',
      exitDate: null,
      contracts: [
        teilzeit,
        inhaber('2026-04-01'),
        { ...teilzeit, validFrom: '2026-07-01' },
      ],
      absences: [
        // In der Zeit als Gesellschafter: zählt nicht gegen den Anspruch.
        {
          type: 'urlaub',
          status: 'genehmigt',
          startDate: '2026-05-05',
          endDate: '2026-05-06',
        },
        {
          type: 'urlaub',
          status: 'genehmigt',
          startDate: '2026-02-03',
          endDate: '2026-02-04',
        },
      ],
      closedWeekdays: [1],
    })
    expect(balance).toMatchObject({
      status: 'ok',
      months: 9,
      entitlement: 18,
      approvedDays: 2,
      remainingDays: 16,
    })
  })
})

describe('Prüfrunde 2: ohne Eintritt, Sachbezug, Differenz im Wechselmonat', () => {
  const overview = (employees, shifts, absences = []) =>
    hoursOverview({
      periods: { month: february },
      today: '2026-03-10',
      employees,
      shifts,
      absences,
      closedWeekdays: [1],
      wages,
    })

  it('wertet einen Gesellschafter ohne Eintritt auch vor dem ersten Stand als unbezahlt', () => {
    // Ohne Eintritt beginnt der erste Stand am Tag der Anlage.
    const noEntry = {
      id: 8,
      active: true,
      entryDate: null,
      contracts: [inhaber('2026-12-14')],
    }
    expect(paidInMonth(noEntry, '2026-11')).toBe(false)
    expect(paidInMonth(noEntry, '2026-12')).toBe(false)
    const payroll = monthPayroll({
      month: monthOf('2026-12-01'),
      today: '2026-12-14',
      taxProfiles: [],
      absences: [],
      surchargeProfiles: [],
      employee: { id: 8, active: true, entryDate: null },
      contracts: noEntry.contracts,
      shifts: [shift(8, '2026-12-02')],
    })
    expect(payroll.unpaid).toBe(true)
    expect(payroll.full.status).toBe('no-employment')
    // Eine bezahlte Person ohne Eintritt bleibt vor ihrem ersten Stand bezahlt.
    expect(
      paidInMonth(
        {
          entryDate: null,
          contracts: [{ ...teilzeit, validFrom: '2026-12-14' }],
        },
        '2026-11'
      )
    ).toBe(true)
  })

  it('rechnet den Sachbezug im Wechselmonat wie die Lohnschätzung', () => {
    const withVoucher = {
      ...vera,
      contracts: [
        {
          ...teilzeit,
          benefitCents: 5000,
          benefitKind: 'gutschein',
          benefitConfirmed: true,
        },
        inhaber('2026-02-16'),
      ],
    }
    const shifts = [shift(1, '2026-02-10')]
    const { month } = overview([withVoucher], shifts).rows[0]
    const payroll = monthPayroll({
      month: february,
      today: '2026-03-01',
      taxProfiles: [],
      absences: [],
      surchargeProfiles: [],
      employee: { id: 1, active: true, entryDate: '2026-01-01' },
      contracts: withVoucher.contracts,
      shifts,
    })
    expect(month.benefits.benefit.amountCents).toBe(5000)
    expect(payroll.full.components.benefit).toBe(5000)
  })

  it('zeigt Soll 0 statt „offen“, wenn der bezahlte Teil ganz Urlaub ist', () => {
    const { rows, totals } = overview(
      [vera],
      [shift(1, '2026-02-20')],
      [
        {
          employeeId: 1,
          type: 'urlaub',
          status: 'genehmigt',
          startDate: '2026-02-01',
          endDate: '2026-02-15',
        },
      ]
    )
    expect(rows[0].month).toMatchObject({ status: 'ok', targetMinutes: 0 })
    expect(totals.month.noTargetCount).toBe(0)
  })

  it('bezieht Soll und Differenz im Wechselmonat auf den bezahlten Teil', () => {
    const days = ['02', '03', '04', '05', '10', '11', '17', '18', '19', '20']
    const shifts = days.map((day) => shift(1, `2026-02-${day}`))
    const { month } = overview([vera], shifts).rows[0]
    expect(month.plannedMinutes).toBe(10 * 8 * 60)
    expect(month.paidPeriod).toEqual({
      from: '2026-02-01',
      to: '2026-02-15',
      plannedMinutes: 6 * 8 * 60,
    })
    expect(month.diffMinutes).toBe(6 * 8 * 60 - month.targetMinutes)
    expect(month.pay.overtimeMinutes).toBe(Math.max(0, month.diffMinutes))
  })
})
