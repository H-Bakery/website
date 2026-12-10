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
    minimum: false,
    openCount: 0,
  })
  expect(toDate.employerContributionsCents.value).toBe(
    known.toDate.employerContributionsCents
  )
})
