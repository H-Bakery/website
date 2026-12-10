const {
  monthPayroll,
  monthPayrollOverview,
} = require('../../src/services/lohn-monat.core')
const { monthOf } = require('../../src/services/vacation.core')

function payroll(day, extra = {}) {
  const validFrom = day.slice(0, 7) + '-01'
  return monthPayroll({
    month: monthOf(day),
    today: day,
    employee: { active: true, entryDate: validFrom },
    contracts: [
      {
        validFrom,
        employmentType: 'minijob',
        employmentConfirmed: true,
        weeklyHours: 8,
        hourlyWageCents: 1600,
        benefitCents: 2500,
        benefitKind: 'gutschein',
        benefitConfirmed: true,
        mealBreakfast: true,
      },
    ],
    taxProfiles: [{ validFrom, minijobFlatTax: true, rvExemptMinijob: true }],
    shifts: [{ date: day, startTime: '06:00', endTime: '10:00' }],
    absences: [],
    ...extra,
  })
}

it('liefert den Satz am letzten Beschäftigungstag je Zeitraum', () => {
  const { full, toDate } = payroll('2026-02-10', {
    employee: {
      active: false,
      entryDate: '2026-02-01',
      exitDate: '2026-02-22',
    },
    contracts: [
      {
        validFrom: '2026-02-01',
        employmentType: 'teilzeit',
        hourlyWageCents: 1600,
      },
      {
        validFrom: '2026-02-15',
        employmentType: 'teilzeit',
        hourlyWageCents: 1800,
      },
    ],
  })
  expect(toDate).toMatchObject({
    hourlyRateCents: 1600,
    hourlyRateDate: '2026-02-10',
  })
  expect(full).toMatchObject({
    hourlyRateCents: 1800,
    hourlyRateDate: '2026-02-22',
  })
})

it('lässt den Satz bei unbekanntem Austritt oder fehlendem Vertragsstand offen', () => {
  expect(
    payroll('2026-02-10', {
      employee: {
        active: false,
        entryDate: '2026-02-01',
        deactivatedOn: '2026-02-05',
      },
    }).full
  ).toMatchObject({
    status: 'no-exit',
    hourlyRateCents: null,
    hourlyRateDate: null,
  })
  expect(payroll('2026-02-10', { contracts: [] }).toDate).toMatchObject({
    hourlyRateCents: null,
    hourlyRateDate: null,
  })
})

it('summiert Sachbezug und Arbeitgeberanteile und erhält offene Umlagen als Untergrenze', () => {
  const known = payroll('2027-02-09', {
    employee: {
      active: true,
      entryDate: '2027-02-01',
      benefitOverride: { mealCents: 1200, benefitCents: null },
    },
  })
  const unknown = payroll('2027-02-09', { contracts: [] })
  expect(known.full.components.benefitsTotal).toBe(3700)
  expect(known.full.employerContributionsCents).toBeGreaterThan(0)
  expect(known.full.employerContributionsCents + known.full.grossCents).toBe(
    known.full.employerTotalCents
  )
  expect(known.full.minimum).toBe(true)
  expect(unknown.full.employerContributionsCents).toBeNull()
  const { full, toDate } = monthPayrollOverview([known, unknown], 'current')
  expect(full.employerContributionsCents).toEqual({
    value: known.full.employerContributionsCents,
    minimum: true,
    openCount: 2,
  })
  expect(full.components.benefitsTotal).toEqual({
    value: 3700,
    minimum: true,
    openCount: 1,
  })
  expect(toDate.employerContributionsCents.value).toBe(
    known.toDate.employerContributionsCents
  )
})

it('unterscheidet vor dem ersten Vertragsstand zwischen offenem Sachbezug und belegten 0 Cent', () => {
  const contracts = [{ validFrom: '2026-03-01', employmentType: 'minijob' }]
  const gap = payroll('2026-02-10', {
    employee: { active: true, entryDate: null },
    contracts,
  })
  expect(gap.full).toMatchObject({
    components: {
      mealBenefit: null,
      benefit: null,
      benefitsTotal: null,
      benefitsMinimum: null,
    },
    missing: expect.arrayContaining(['benefit-contract']),
  })
  expect(
    monthPayrollOverview([gap], 'current').full.components.benefitsTotal
  ).toEqual({ value: null, minimum: true, openCount: 1 })

  const beforeEntry = payroll('2026-02-10', {
    employee: { active: true, entryDate: '2026-03-01' },
    contracts,
  })
  const noBenefits = payroll('2026-03-10', { contracts })
  for (const row of [beforeEntry, noBenefits]) {
    expect(row.full.components.benefitsTotal).toBe(0)
    expect(row.full.missing).not.toContain('benefit-contract')
  }
})

it.each([
  ['mealCents', 1200],
  ['benefitCents', 2500],
  ['mealCents', 0],
])(
  'übernimmt die erfasste Monatsabweichung %s als Untergrenze',
  (field, amount) => {
    const gap = payroll('2026-02-10', {
      employee: {
        active: true,
        entryDate: null,
        benefitOverride: { [field]: amount },
      },
      contracts: [{ validFrom: '2026-03-01', employmentType: 'minijob' }],
    })
    expect(gap.full.components).toMatchObject({
      benefitsTotal: null,
      benefitsMinimum: amount,
    })
    const { full, toDate } = monthPayrollOverview([gap], 'current')
    for (const totals of [full, toDate]) {
      expect(totals.components.benefitsTotal).toEqual({
        value: amount,
        minimum: true,
        openCount: 1,
      })
    }
  }
)

it('zählt bekannte Vertragstage für Verpflegung und übernimmt den Gutschein zum Monatsstichtag', () => {
  const validFrom = '2026-02-16'
  const contracts = [
    {
      validFrom,
      employmentType: 'minijob',
      hourlyWageCents: 1600,
      weeklyHours: 8,
      mealBreakfast: true,
      benefitCents: 2500,
      benefitConfirmed: true,
    },
  ]
  const gap = payroll('2026-02-10', {
    employee: { active: true, entryDate: null },
    contracts,
  })
  const known = payroll('2026-02-10', {
    employee: { active: true, entryDate: validFrom },
    contracts,
  })
  expect(known.full.components.benefitsTotal).toBeGreaterThan(2500)
  expect(gap.full.components).toMatchObject({
    mealBenefit: null,
    benefit: 2500,
    benefitsTotal: null,
    benefitsMinimum: known.full.components.benefitsTotal,
  })
  expect(gap.toDate.components).toMatchObject({
    mealBenefit: null,
    benefit: 2500,
    benefitsTotal: null,
    benefitsMinimum: 2500,
  })
})

it('liefert für die Untergrenze der Midijob-Kosten 2027 den fehlenden Faktor F neben dem PAP', () => {
  const { full } = payroll('2027-02-09', {
    contracts: [
      {
        validFrom: '2027-02-01',
        employmentType: 'midijob',
        hourlyWageCents: 1600,
        weeklyHours: 20,
      },
    ],
    shifts: ['01', '02', '03', '04', '05', '08', '09', '10', '11'].map(
      (day) => ({
        date: `2027-02-${day}`,
        startTime: '06:00',
        endTime: '11:00',
      })
    ),
  })
  expect(full).toMatchObject({
    grossCents: 72000,
    employerTotalCents: 72000,
    employerContributionsCents: null,
    minimum: true,
    status: 'no-config',
    missing: expect.arrayContaining(['pap', 'faktor-f']),
  })
})
