const {
  minijobCheck,
  monthHours,
  monthOf,
  otherMinijobForMonth,
  taxProfileAt,
} = require('../../src/services/vacation.core')

const summer = { validFrom: '2027-01-01', otherMinijobCents: 0 }
const winter = { validFrom: '2027-11-18', otherMinijobCents: 62800 }
const mia = {
  id: 21,
  entryDate: '2027-01-01',
  contracts: [
    {
      validFrom: '2027-01-01',
      employmentType: 'minijob',
      hourlyWageCents: 1600,
    },
  ],
  taxProfiles: [winter, summer],
}

it('liest den jüngsten gültigen Stand auch aus einer unsortierten Liste', () => {
  expect(taxProfileAt(mia.taxProfiles, '2027-11-18')).toBe(winter)
  expect(taxProfileAt(mia.taxProfiles, '2027-11-17')).toBe(summer)
  expect(taxProfileAt(mia.taxProfiles, '2026-12-31')).toBeNull()
})

function check(date, employee = mia) {
  return monthHours({
    month: monthOf(date),
    today: '2027-11-01',
    employee,
    shifts: [
      {
        employeeId: mia.id,
        date,
        startTime: '08:00',
        endTime: '09:00',
        breakMinutes: 0,
      },
    ],
    absences: [],
    closedWeekdays: [],
  }).minijob
}

it('warnt Mia im Winter auch bei kleinem eigenen Lohn und zeigt den Spielraum im Sommer', () => {
  expect(check('2027-07-08')).toMatchObject({
    status: 'ok',
    plannedCostCents: 1600,
    otherMinijobCents: 0,
    totalCents: 1600,
    remainingCents: 61700,
    overCents: null,
  })
  expect(check('2027-11-08')).toMatchObject({
    status: 'over',
    plannedCostCents: 1600,
    otherMinijobCents: 62800,
    totalCents: 64400,
    remainingCents: 0,
    overCents: 1100,
  })
})

it('liest am früheren Austritt und unterscheidet einen leeren Stand von null Euro', () => {
  expect(check('2027-11-08', { ...mia, exitDate: '2027-11-17' })).toMatchObject(
    {
      status: 'ok',
      otherMinijobCents: 0,
    }
  )
  expect(check('2027-11-08', { ...mia, exitDate: '2027-11-18' }).status).toBe(
    'over'
  )
  expect(
    otherMinijobForMonth(
      { ...mia, exitDate: '2027-10-30' },
      monthOf('2027-11-01')
    )
  ).toBeNull()
  expect(
    check('2027-11-08', {
      ...mia,
      taxProfiles: [
        ...mia.taxProfiles,
        { validFrom: '2027-11-30', otherMinijobCents: null },
      ],
    })
  ).toMatchObject({
    status: 'ok',
    otherMinijobCents: null,
    remainingCents: 61700,
  })
  expect(
    check('2027-11-08', { ...mia, taxProfiles: [] }).otherMinijobCents
  ).toBeNull()
})

it('rechnet den anderen Job in beiden Sachbezug-Szenarien ein', () => {
  const check = minijobCheck({ amountCents: 200 }, 2027, {
    employee: { employmentType: 'minijob', taxProfiles: [winter] },
    month: monthOf('2027-11-08'),
    minijobSvLiableCents: 0,
    benefits: {
      benefit: {
        minijobCents: null,
        variants: {
          ifFree: { minijobCents: 0 },
          ifTaxable: { minijobCents: 450 },
        },
      },
    },
  })
  expect(check).toMatchObject({
    status: 'open-benefit',
    totalCents: null,
    remainingCents: null,
    variants: {
      ifFree: { totalCents: 63000, overCents: null, remainingCents: 300 },
      ifTaxable: { totalCents: 63450, overCents: 150, remainingCents: 0 },
    },
  })
})
