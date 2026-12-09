const lohn = require('../../src/services/lohn.core')
const dienstplan = require('../../src/services/vacation.core')
const { lohnParameter } = require('../../src/services/lohn-parameter.core')
const minimumWageCents = (year) =>
  lohnParameter(year)?.mindestlohn?.hourlyCents ?? null

const person = (id, fields = {}, employment = {}) => ({
  id,
  ...employment,
  contracts: [{ validFrom: '2027-01-01', weeklyHours: 0, ...fields }],
})

describe('Grundlohn, Zulagen und Mindestlohn', () => {
  const wageRates = [
    { validFrom: '2027-07-01', hourlyCents: 1550 },
    { validFrom: '2027-01-01', hourlyCents: 1500 },
  ]

  it('wertet den Grundlohn tagesgenau aus und lässt individuellen Lohn bestehen', () => {
    const bernd = person(1, { wageMode: 'grundlohn', hourlyWageCents: 1777 })
    const vera = person(2, { wageMode: 'individuell', hourlyWageCents: 1600 })
    const settings = { wageRates, levels: [] }
    expect(lohn.hourlyRateAt(bernd, '2027-06-30', settings)).toBe(1500)
    expect(lohn.hourlyRateAt(bernd, '2027-07-01', settings)).toBe(1550)
    expect(lohn.hourlyRateAt(vera, '2027-06-30', settings)).toBe(1600)
    expect(lohn.hourlyRateAt(vera, '2027-07-01', settings)).toBe(1600)
    expect(lohn.wageComparisonAt(vera, '2027-07-01', settings)).toMatchObject({
      hourlyRateCents: 1600,
      differenceCents: 50,
      wageMode: 'individuell',
    })
    expect(
      lohn.hourlyRateAt(bernd, '2027-06-30', {
        ...settings,
        wageRates: [wageRates[0]],
      })
    ).toBeNull()
  })

  it('nutzt bei Nachtschicht und Überstunden die gültigen Sätze einschließlich Stundenzulage', () => {
    const bernd = person(1, { wageMode: 'grundlohn', responsibilityLevelId: 2 })
    const settings = {
      wageRates,
      levels: [
        {
          id: 2,
          versions: [
            { validFrom: '2027-01-01', centsPerHour: 100 },
            { validFrom: '2027-07-02', centsPerHour: 200 },
          ],
        },
      ],
    }
    expect(lohn.hourlyRateAt(bernd, '2027-06-30', settings)).toBe(1600)
    expect(lohn.hourlyRateAt(bernd, '2027-07-01', settings)).toBe(1650)
    expect(lohn.hourlyRateAt(bernd, '2027-07-02', settings)).toBe(1750)
    const overview = (date) =>
      dienstplan.hoursOverview({
        employees: [bernd],
        today: '2027-08-01',
        wages: settings,
        periods: { month: dienstplan.monthOf(date) },
        shifts: [
          {
            employeeId: 1,
            date: '2027-06-30',
            startTime: '22:00',
            endTime: '01:00',
          },
          {
            employeeId: 1,
            date: '2027-07-02',
            startTime: '06:00',
            endTime: '07:00',
          },
        ],
      }).rows[0].month
    expect(overview('2027-06-01').wageCost.full.amountCents).toBe(3200)
    const july = overview('2027-07-01')
    expect(july.wageCost.full.amountCents).toBe(3400)
    expect(july.pay).toMatchObject({
      amountCents: 3500,
      hourlyWageCents: 1750,
      wageChangedInMonth: true,
    })
    settings.wageRates = []
    expect(overview('2027-07-01').wageCost.full).toMatchObject({
      amountCents: null,
      status: 'no-wage',
    })
    expect(overview('2027-07-01').pay).toMatchObject({
      amountCents: null,
      status: 'no-wage',
    })
  })

  it('verteilt die Monatszulage auf Kalendertage mit Beschäftigung, Stufe und gültigem Betrag', () => {
    const mia = person(
      1,
      {
        wageMode: 'grundlohn',
        responsibilityLevelId: 2,
        employmentType: 'minijob',
      },
      { entryDate: '2027-06-16' }
    )
    const settings = {
      wageRates,
      levels: [
        {
          id: 2,
          versions: [{ validFrom: '2027-01-01', centsPerMonth: 10000 }],
        },
      ],
    }
    const month = dienstplan.monthOf('2027-06-16')
    expect(lohn.hourlyRateAt(mia, '2027-06-16', settings)).toBe(1500)
    expect(lohn.monthlyAllowanceCents(mia, month, settings)).toBe(5000)
    const overview = dienstplan.monthHours({
      employee: mia,
      month,
      today: '2027-06-18',
      wages: settings,
    })
    expect(overview.wageCost.toDate).toMatchObject({
      monthlyAllowanceCents: 1000,
      amountCents: 1000,
    })
    expect(overview.wageCost.full).toMatchObject({
      monthlyAllowanceCents: 5000,
      amountCents: 5000,
    })
    expect(overview.minijob.plannedCostCents).toBe(5000)

    settings.levels[0].versions.push({
      validFrom: '2027-06-21',
      centsPerMonth: 20000,
    })
    mia.exitDate = '2027-06-25'
    mia.contracts.push({ validFrom: '2027-06-24', wageMode: 'grundlohn' })
    // 5 Tage mit dem ersten und 3 Tage mit dem zweiten Satz, danach ohne Stufe.
    expect(lohn.monthlyAllowanceCents(mia, month, settings)).toBe(3667)
  })

  it('prüft den Lohn vor Zulagen am jeweiligen Tag und kennzeichnet Jahre ohne Wert', () => {
    expect(minimumWageCents(2026)).toBe(1390)
    expect(minimumWageCents(2027)).toBe(1460)
    expect(minimumWageCents(2028)).toBeNull()
    const vera = person(1, {
      wageMode: 'individuell',
      hourlyWageCents: 1400,
      responsibilityLevelId: 2,
    })
    vera.contracts[0].validFrom = '2026-01-01'
    const settings = {
      wageRates,
      levels: [
        { id: 2, versions: [{ validFrom: '2026-01-01', centsPerHour: 100 }] },
      ],
    }
    expect(lohn.wageComparisonAt(vera, '2027-01-01', settings)).toMatchObject({
      hourlyRateCents: 1500,
      minimumWage: {
        status: 'below',
        warning: {
          code: 'below_minimum_wage',
          message: expect.stringContaining('14,60 €'),
        },
      },
    })
    expect(
      lohn.minimumWageWarnings(
        vera,
        { from: '2026-12-30', to: '2027-01-02' },
        settings
      )
    ).toEqual([
      {
        date: '2027-01-01',
        code: 'below_minimum_wage',
        message: expect.any(String),
      },
    ])
    expect(
      lohn.wageComparisonAt(vera, '2028-01-01', settings).minimumWage
    ).toEqual({ status: 'no-config', limitCents: null, warning: null })
  })
})
