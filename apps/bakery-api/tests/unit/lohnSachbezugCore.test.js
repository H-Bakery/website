const {
  mealBenefit,
  benefitCheck,
  monthBenefits,
  salaryConversionWarning,
  payoutFromNet,
  employerCost,
} = require('../../src/services/lohn.core')
const { lohnParameter } = require('../../src/services/lohn-parameter.core')
const { monthHours } = require('../../src/services/vacation.core')

const january = { from: '2027-01-01', to: '2027-01-31' }
const params = lohnParameter(2027)
const breakfast = {
  validFrom: january.from,
  meals: { breakfast: true },
  employmentType: 'minijob',
}
const voucher = (amountCents, confirmed = true) => ({ amountCents, confirmed })
const grant = (benefitCents, benefitConfirmed = true) => ({
  benefitCents,
  benefitKind: 'gutschein',
  benefitConfirmed,
})

it('liefert für Frühstück und freien Gutschein die Beiträge zum Brutto und zur Kürzung des gegebenen Netto', () => {
  const { meal, benefit } = monthBenefits(january, {
    contracts: [{ ...breakfast, ...grant(5000) }],
  })
  expect(meal).toEqual({
    status: 'ok',
    amountCents: 7300,
    grossCents: 7300,
    taxableCents: 7300,
    svLiableCents: 7300,
    minijobCents: 7300,
    payoutDeductionCents: 7300,
  })
  expect(benefit).toMatchObject({
    status: 'free',
    grossCents: 5000,
    taxableCents: 0,
    svLiableCents: 0,
    minijobCents: 0,
    payoutDeductionCents: 5000,
  })
  expect(
    payoutFromNet({
      netCents: 120300,
      mealCents: meal.payoutDeductionCents,
      benefitCents: benefit.payoutDeductionCents,
      deductionsCents: 375,
    })
  ).toEqual({ payoutCents: 107625 })
})

it('rechnet ab dem Eintritt am 16. und bis zum Austritt mit Tageswerten einschließlich der Grenztage', () => {
  expect(
    mealBenefit({ ...january, entryDate: '2027-01-16' }, [breakfast], params)
      .amountCents
  ).toBe(243 * 16)
  expect(
    mealBenefit({ ...january, exitDate: '2027-01-12' }, [breakfast], params)
      .amountCents
  ).toBe(243 * 12)
})

it('verwendet Tageswerte beim Mahlzeitenwechsel und den Monatswert bei einem Wechsel ohne geänderte Mahlzeiten', () => {
  const change = {
    ...breakfast,
    validFrom: '2027-01-16',
    meals: { breakfast: true, lunch: true, dinner: true },
  }
  expect(mealBenefit(january, [change, breakfast], params).amountCents).toBe(
    15 * 243 + 16 * (243 + 2 * 470)
  )
  expect(
    mealBenefit(
      january,
      [breakfast, { ...change, meals: breakfast.meals }],
      params
    ).amountCents
  ).toBe(7300)
})

it('lässt fehlende amtliche Werte offen, akzeptiert manuelle Werte und kennzeichnet Sonderfälle', () => {
  expect(mealBenefit(january, [breakfast], null)).toMatchObject({
    status: 'no-config',
    amountCents: null,
    minijobCents: null,
  })
  expect(mealBenefit(january, [], null)).toMatchObject({
    status: 'ok',
    amountCents: 0,
    minijobCents: 0,
  })
  expect(
    mealBenefit(january, [breakfast], null, { mealCents: 425 })
  ).toMatchObject({ status: 'ok', amountCents: 425, minijobCents: 425 })
  expect(
    mealBenefit(january, [breakfast], params, { mealCents: 0 }).amountCents
  ).toBe(0)
  for (const override of [{ coPaymentCents: 150 }, { flatTax: true }]) {
    expect(mealBenefit(january, [breakfast], params, override)).toMatchObject({
      status: 'unsupported',
      amountCents: null,
    })
  }
  expect(
    payoutFromNet({ netCents: 120300, mealCents: null, benefitCents: 0 })
  ).toEqual({ payoutCents: null })
})

it('vergleicht die Summe der relevanten Sachbezüge mit der Freigrenze', () => {
  expect(benefitCheck(january, [voucher(5000)], params)).toMatchObject({
    status: 'free',
    taxableCents: 0,
    svLiableCents: 0,
  })
  for (const grants of [
    [voucher(5001)],
    [voucher(3100), voucher(1901, false)],
  ]) {
    expect(benefitCheck(january, grants, params)).toMatchObject({
      status: 'taxable',
      grossCents: 5001,
      minijobCents: 5001,
      payoutDeductionCents: 5001,
      taxableCents: 5001,
      svLiableCents: 5001,
      warnings: [
        {
          code: 'benefit_limit_exceeded',
          message: 'Freigrenze überschritten - ganzer Betrag steuerpflichtig',
        },
      ],
    })
  }
  expect(benefitCheck(january, [voucher(5000, false)], params)).toMatchObject({
    status: 'open',
    taxableCents: null,
    svLiableCents: null,
    variants: {
      ifFree: {
        grossCents: 5000,
        taxableCents: 0,
        svLiableCents: 0,
        minijobCents: 0,
        payoutDeductionCents: 5000,
      },
      ifTaxable: {
        grossCents: 5000,
        taxableCents: 5000,
        svLiableCents: 5000,
        minijobCents: 5000,
        payoutDeductionCents: 5000,
      },
    },
  })
  expect(benefitCheck(january, [voucher(5000)], null)).toMatchObject({
    status: 'no-config',
    amountCents: 5000,
    taxableCents: null,
  })
})

it('nimmt den vollen Gutschein des letzten Beschäftigungstags und bevorzugt einen manuell erfassten Betrag', () => {
  const first = { validFrom: '2027-01-16', ...grant(5000) }
  const next = { validFrom: '2027-01-26', ...grant(5001) }
  const employee = {
    entryDate: first.validFrom,
    exitDate: '2027-01-25',
    contracts: [next, first],
  }
  expect(monthBenefits(january, employee).benefit).toMatchObject({
    status: 'free',
    amountCents: 5000,
  })
  expect(
    monthBenefits(january, { ...employee, exitDate: null }).benefit
  ).toMatchObject({ status: 'taxable', amountCents: 5001 })
  expect(
    monthBenefits(january, employee, undefined, { benefitCents: 3450 }).benefit
  ).toMatchObject({ status: 'free', amountCents: 3450 })
  expect(
    monthBenefits(january, employee, undefined, { benefitCents: 0 }).benefit
  ).toMatchObject({ status: 'none', amountCents: 0 })
})

it('erhöht mit dem Bruttobeitrag des freien Gutscheins die Arbeitgeberkosten und kürzt ein gegebenes Netto', () => {
  const benefit = benefitCheck(january, [voucher(5000)], params)
  const grossCents = 187500
  const svGrossCents = grossCents
  const employment = 'versicherungspflichtig'
  const before = employerCost({
    year: 2027,
    grossCents,
    svGrossCents,
    employment,
  })
  const after = employerCost({
    year: 2027,
    grossCents: grossCents + benefit.grossCents,
    svGrossCents: svGrossCents + benefit.svLiableCents,
    employment,
  })
  expect(after.totalCents - before.totalCents).toBe(5000)
  expect(
    payoutFromNet({
      netCents: 128456,
      mealCents: 0,
      benefitCents: benefit.payoutDeductionCents,
    })
  ).toEqual({ payoutCents: 123456 })
})

it('erkennt die Gehaltsumwandlung anhand des wirksamen Grundlohns einschließlich Stundenzulage', () => {
  const before = {
    validFrom: january.from,
    wageMode: 'grundlohn',
    responsibilityLevelId: 1,
  }
  const after = {
    validFrom: '2027-01-16',
    wageMode: 'grundlohn',
    ...grant(5000),
  }
  const wages = {
    wageRates: [{ validFrom: january.from, hourlyCents: 1580 }],
    levels: [
      { id: 1, versions: [{ validFrom: january.from, centsPerHour: 135 }] },
    ],
  }
  expect(salaryConversionWarning([before], after, wages)).toEqual({
    code: 'salary_conversion',
    message: 'Gehaltsumwandlung - der Gutschein wäre steuerpflichtig',
  })
  expect(
    salaryConversionWarning([{ ...before, ...grant(5000) }], after, wages)
  ).toBeNull()
  expect(
    salaryConversionWarning(
      [before],
      { ...after, responsibilityLevelId: 1 },
      wages
    )
  ).toBeNull()
  expect(
    salaryConversionWarning([before], { ...after, benefitCents: 3400 }, wages)
  ).not.toBeNull()
})

it('zählt zum Minijob nur beitragspflichtige Sachbezüge und gibt bei offenen Gutscheinen beide Prüfungen aus', () => {
  const overview = (terms) =>
    monthHours({
      month: january,
      today: '2027-01-31',
      employee: {
        id: 1,
        contracts: [
          {
            validFrom: january.from,
            employmentType: 'minijob',
            hourlyWageCents: 1860,
            ...terms,
          },
        ],
      },
      shifts: [1, 2, 3].map((day) => ({
        employeeId: 1,
        date: `2027-01-0${day}`,
        startTime: '07:00',
        endTime: '17:00',
        breakMinutes: 0,
      })),
      absences: [],
      closedWeekdays: [],
    }).minijob
  expect(overview({})).toMatchObject({ status: 'ok', plannedCostCents: 55800 })
  expect(overview({ ...breakfast, ...grant(5000) })).toMatchObject({
    status: 'ok',
    plannedCostCents: 63100,
  })
  expect(overview({ ...breakfast, ...grant(5001) })).toMatchObject({
    status: 'over',
    plannedCostCents: 68101,
  })
  expect(overview({ ...breakfast, ...grant(5000, false) })).toMatchObject({
    status: 'open-benefit',
    plannedCostCents: null,
    variants: {
      ifFree: { plannedCostCents: 63100 },
      ifTaxable: { plannedCostCents: 68100, overCents: 4800 },
    },
  })
})

it('ordnet bei einem Wechsel der Beschäftigungsart Verpflegung nach Tagen und Gutschein dem letzten Stand zu', () => {
  const first = { ...breakfast, ...grant(5190) }
  const second = {
    ...first,
    validFrom: '2027-01-16',
    employmentType: 'teilzeit',
  }
  const employee = { contracts: [first, second] }
  expect(monthBenefits(january, employee)).toMatchObject({
    minijobVoucher: false,
    meal: { amountCents: 7300, minijobCents: 3532 },
    benefit: { amountCents: 5190, status: 'taxable' },
  })
  expect(
    monthBenefits(january, employee, undefined, { mealCents: 3100 }).meal
  ).toMatchObject({ amountCents: 3100, minijobCents: 1500 })
  const changedMeals = { ...second, meals: { lunch: true } }
  expect(
    monthBenefits(january, { contracts: [first, changedMeals] }).meal
  ).toMatchObject({ amountCents: 15 * 243 + 16 * 470, minijobCents: 15 * 243 })
})

it('liefert für bestätigte und unbestätigte Sachbezüge zusammen nur die offenen Anteile als zusätzliche Belastung', () => {
  const result = benefitCheck(
    january,
    [voucher(2650), { ...voucher(2350, false), minijob: false }],
    params
  )
  expect(result.variants).toEqual({
    ifFree: {
      grossCents: 5000,
      taxableCents: 0,
      svLiableCents: 0,
      minijobCents: 0,
      payoutDeductionCents: 5000,
    },
    ifTaxable: {
      grossCents: 5000,
      taxableCents: 2350,
      svLiableCents: 2350,
      minijobCents: 0,
      payoutDeductionCents: 5000,
    },
  })
})

describe('Sachbezug bei unbekanntem Austrittsdatum', () => {
  const employee = {
    id: 1,
    active: false,
    deactivatedOn: '2027-01-14',
    exitDate: null,
  }
  const minijob = {
    validFrom: january.from,
    employmentType: 'minijob',
    hourlyWageCents: 2000,
  }
  const partTime = {
    ...minijob,
    validFrom: '2027-01-16',
    employmentType: 'teilzeit',
  }
  const hours = (contracts, exitDate = null) =>
    monthHours({
      month: january,
      today: '2027-01-31',
      employee: { ...employee, exitDate, contracts },
      shifts: [4, 5, 6].map((day) => ({
        employeeId: employee.id,
        date: `2027-01-0${day}`,
        startTime: '07:00',
        endTime: '17:00',
        breakMinutes: 0,
      })),
      absences: [],
      closedWeekdays: [],
    })

  it('lässt die Minijob-Prüfung bei einem möglichen beitragspflichtigen Gutschein offen', () => {
    const contracts = [{ ...minijob, ...grant(5001) }, partTime]
    expect(hours(contracts)).toMatchObject({
      benefits: {
        benefit: {
          status: 'no-exit',
          minijobCents: null,
          warnings: [{ code: 'benefit_no_exit' }],
        },
      },
      minijob: { status: 'open-benefit', plannedCostCents: null },
    })
    expect(hours(contracts, '2027-01-14').minijob).toMatchObject({
      status: 'over',
      plannedCostCents: 65001,
    })
    expect(hours(contracts, '2027-01-16').minijob).toMatchObject({
      status: 'ok',
      plannedCostCents: 60000,
    })
  })

  it('prüft den Minijob weiter, wenn der mögliche Gutschein beitragsfrei ist', () => {
    expect(hours([{ ...minijob, ...grant(5000) }, partTime])).toMatchObject({
      benefits: { benefit: { status: 'no-exit', minijobCents: 0 } },
      minijob: { status: 'ok', plannedCostCents: 60000 },
    })
  })

  it('prüft den Minijob weiter, wenn Verpflegung erst im Teilzeitstand beginnt', () => {
    expect(
      hours([minijob, { ...partTime, meals: breakfast.meals }])
    ).toMatchObject({
      benefits: {
        meal: { status: 'no-exit', amountCents: null, minijobCents: 0 },
      },
      minijob: { status: 'ok', plannedCostCents: 60000 },
    })
    expect(
      hours([{ ...minijob, meals: breakfast.meals }, partTime])
    ).toMatchObject({
      benefits: {
        meal: { status: 'no-exit', amountCents: null, minijobCents: null },
      },
      minijob: { status: 'open-benefit', plannedCostCents: null },
    })
  })

  it('behält den abweichend gewährten Betrag bei offener Minijob-Zuordnung bei', () => {
    const result = monthBenefits(
      january,
      {
        ...employee,
        contracts: [
          { ...minijob, ...grant(5000) },
          { ...partTime, ...grant(5000) },
        ],
      },
      undefined,
      { benefitCents: 5001 }
    )
    expect(result.benefit).toMatchObject({
      status: 'no-exit',
      grossCents: 5001,
      payoutDeductionCents: 5001,
      taxableCents: 5001,
      svLiableCents: 5001,
      minijobCents: null,
      warnings: [
        { code: 'benefit_limit_exceeded' },
        { code: 'benefit_no_exit' },
      ],
    })
  })
})
