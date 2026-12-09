const {
  lohnParameter,
  PARAMETER_YEARS,
  MINIJOB_LIMIT_CENTS,
  PLANNED_CHANGES_NOTE,
} = require('../../src/services/lohn-parameter.core')
const vacation = require('../../src/services/vacation.core')

describe('Lohnparameter', () => {
  it('stellt genau die hinterlegten Jahre bereit und teilt die Minijob-Grenzen mit dem Dienstplan', () => {
    expect(PARAMETER_YEARS).toEqual([2026, 2027])
    expect(lohnParameter(2025)).toBeNull()
    expect(lohnParameter(2028)).toBeNull()
    expect(lohnParameter('constructor')).toBeNull()
    expect(vacation.MINIJOB_LIMIT_CENTS).toBe(MINIJOB_LIMIT_CENTS)
    expect(vacation.minijobLimitCents(2026)).toBe(60300)
    expect(vacation.minijobLimitCents(2027)).toBe(63300)
    expect(vacation.minijobLimitCents(2028)).toBeNull()
  })

  test.each([
    [2026, 581250, 581250, 845000, 60300, 13000, 1390, 7100, 237, 13700, 457],
    [2027, 637500, 607500, 885000, 63300, 17500, 1460, 7300, 243, 14100, 470],
  ])(
    'liefert geprüfte Grenzen, Sätze und Sachbezugswerte für %i',
    (
      year,
      kv,
      pv,
      rvAv,
      minijobLimit,
      minijobKv,
      mindestlohn,
      breakfast,
      breakfastDay,
      meal,
      mealDay
    ) => {
      expect(lohnParameter(year)).toMatchObject({
        sv: {
          kvMonthlyCeilingCents: kv,
          pvMonthlyCeilingCents: pv,
          rvAvMonthlyCeilingCents: rvAv,
          kvGeneralRate: 14600,
          kvAverageAdditionalRate: 2900,
          rvRate: 18600,
          avRate: 2600,
          pvRate: 3600,
          pvChildlessRate: 600,
          pvDiscountPerChildRate: 250,
          pvMaxDiscounts: 4,
        },
        minijob: {
          limitCents: minijobLimit,
          kvEmployerRate: minijobKv,
          rvEmployerRate: 15000,
          rvEmployeeRate: 3600,
          rvMinimumBaseCents: 17500,
          flatTaxRate: 2000,
        },
        uebergangsbereich: {
          lowerLimitCents: minijobLimit + 1,
          upperLimitCents: 200000,
        },
        umlagen: { insolvencyRate: 150 },
        mindestlohn: { hourlyCents: mindestlohn },
        zuschlaege3b: {
          night: { fromHour: 20, untilHour: 6, rate: 25000 },
          nightAfterMidnight: { untilHour: 4, rate: 40000 },
          sundayRate: 50000,
          holidayRate: 125000,
          specialHolidayRate: 150000,
          eveFromHour: 14,
          holidayEve: '12-31',
          specialHolidayEve: '12-24',
          specialFullDays: ['05-01', '12-25', '12-26'],
          taxHourlyLimitCents: 5000,
          svHourlyLimitCents: 2500,
        },
        sachbezug: {
          exemptionLimitMonthlyCents: 5000,
          meals: {
            breakfast: { monthlyCents: breakfast, dailyCents: breakfastDay },
            lunchAndDinnerEach: { monthlyCents: meal, dailyCents: mealDay },
          },
        },
      })
    }
  )

  it('lässt unveröffentlichte Werte 2027 offen und weist auf die geplanten Änderungen hin', () => {
    expect(lohnParameter(2026)).toMatchObject({
      uebergangsbereich: { factorF: 6619 },
      minijob: { u1Rate: 800, u2Rate: 220 },
      umlagen: { u1Rate: 4100, u2Rate: 590 },
      notes: [],
    })
    expect(lohnParameter(2027)).toMatchObject({
      uebergangsbereich: { factorF: null },
      minijob: { u1Rate: null, u2Rate: null },
      umlagen: { u1Rate: null, u2Rate: null },
      notes: [PLANNED_CHANGES_NOTE],
    })
  })

  it('friert die Jahreswerte bis in die tiefste Gruppe ein', () => {
    function expectFrozen(value) {
      if (!value || typeof value !== 'object') return
      expect(Object.isFrozen(value)).toBe(true)
      Object.values(value).forEach(expectFrozen)
    }

    PARAMETER_YEARS.forEach((year) => expectFrozen(lohnParameter(year)))
    expectFrozen(PARAMETER_YEARS)
    expectFrozen(MINIJOB_LIMIT_CENTS)
  })
})
