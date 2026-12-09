const {
  minijobYearForecast,
  monthHours,
  monthOf,
} = require('../../src/services/vacation.core')

const contract = (validFrom, weeklyHours, fields = {}) => ({
  validFrom,
  weeklyHours,
  employmentType: 'minijob',
  hourlyWageCents: 1400,
  ...fields,
})

const mia = {
  id: 1,
  displayName: 'Mia Test',
  entryDate: '2026-01-01',
  contracts: [
    contract('2026-01-01', 10, { responsibilityLevelId: 1 }),
    contract('2026-02-01', 10),
    contract('2026-04-01', 2),
    contract('2026-10-01', 10),
  ],
}

const shift = (date, startTime, endTime) => ({
  employeeId: mia.id,
  date,
  startTime,
  endTime,
  breakMinutes: 0,
})

// 46 h zu 14 €/h plus 6 € Monatszulage ergeben genau 650 €.
// Die Schicht an Neujahr hat in der Lohnschätzung Vorrang vor der Feiertagsgutschrift.
const input = {
  year: 2026,
  employee: mia,
  today: '2026-01-12',
  wages: {
    levels: [
      { id: 1, versions: [{ validFrom: '2026-01-01', centsPerMonth: 600 }] },
    ],
  },
  shifts: [
    ...['01', '03', '06', '07', '08'].map((day) =>
      shift(`2026-01-${day}`, '08:00', '16:00')
    ),
    shift('2026-01-09', '08:00', '14:00'),
  ],
}

it('prüft Mias saisonale Stunden mit 650 € im Januar gegen 603 € je Monat und 7.236 € im Jahr', () => {
  const forecast = minijobYearForecast(input)
  expect(forecast).toMatchObject({
    year: 2026,
    totalCents: 441133,
    limitCents: 723600,
    overLimit: false,
    monthsOver: 6,
    otherMinijobTotalCents: null,
  })
  expect(forecast.months).toHaveLength(12)
  expect(forecast.months[0]).toEqual({
    month: '2026-01',
    source: 'plan',
    earningsCents: 65000,
    status: 'over',
    otherMinijobCents: null,
  })
  expect(forecast.months[3]).toMatchObject({
    month: '2026-04',
    source: 'vertrag',
    earningsCents: 12133,
    status: 'ok',
  })
})

it('addiert 600 € aus Mias anderem Minijob je Monat von April bis September', () => {
  const forecast = minijobYearForecast({
    ...input,
    employee: {
      ...mia,
      taxProfiles: [
        { validFrom: '2026-01-01', otherMinijobCents: 0 },
        { validFrom: '2026-04-01', otherMinijobCents: 60000 },
        { validFrom: '2026-10-01', otherMinijobCents: 0 },
      ],
    },
  })
  expect(forecast).toMatchObject({
    totalCents: 801133,
    limitCents: 723600,
    overLimit: true,
    monthsOver: 12,
    otherMinijobTotalCents: 360000,
  })
  expect(forecast.months.slice(3, 9)).toEqual(
    ['04', '05', '06', '07', '08', '09'].map((month) => ({
      month: `2026-${month}`,
      source: 'vertrag',
      earningsCents: 72133,
      status: 'over',
      otherMinijobCents: 60000,
    }))
  )
})

it.each([
  ['Stundenlohn', 'hourlyWageCents'],
  ['Wochenstunden', 'weeklyHours'],
])('lässt Mias Jahresbetrag ohne %s offen', (_label, field) => {
  const forecast = minijobYearForecast({
    ...input,
    employee: {
      ...mia,
      contracts: [
        ...mia.contracts,
        contract('2026-05-01', 2, { [field]: null }),
        contract('2026-06-01', 2),
      ],
    },
  })
  expect(forecast).toMatchObject({ totalCents: null, overLimit: null })
  expect(forecast.months[4]).toMatchObject({
    month: '2026-05',
    source: 'vertrag',
    earningsCents: null,
    status: 'offen',
  })
  expect(forecast.months[5]).toMatchObject({
    month: '2026-06',
    source: 'vertrag',
    earningsCents: 12133,
  })
})

it('gewichtet Vertragswechsel und Beschäftigungstage und lässt Monate ohne Minijob aus', () => {
  const employee = {
    ...mia,
    entryDate: '2026-04-04',
    exitDate: '2026-05-31',
    contracts: [
      contract('2026-04-04', 2),
      contract('2026-04-16', 6, { hourlyWageCents: 1500 }),
      contract('2026-04-26', 6, { employmentType: 'teilzeit' }),
    ],
  }
  const forecast = minijobYearForecast({
    ...input,
    today: '2026-04-04',
    employee,
    shifts: [shift('2026-04-28', '08:00', '10:00')],
  })
  // 12 Tage zu 2 h × 14 € und 10 Tage zu 6 h × 15 €, auf 30 Tage gewichtet.
  expect(forecast.months).toMatchObject([
    { month: '2026-04', source: 'vertrag', earningsCents: 17853 },
  ])
  expect(minijobYearForecast({ ...input, year: 2027, employee })).toBeNull()
})

it.each([
  ['im ganzen Januar', '2026-02-01'],
  ['in einem Teil des Januars', '2026-01-15'],
])(
  'lässt die Jahressumme bei fehlendem Vertragsstand %s offen',
  (_label, validFrom) => {
    const forecast = minijobYearForecast({
      ...input,
      today: '2026-02-01',
      employee: { ...mia, contracts: [contract(validFrom, 10)] },
      shifts: [
        shift('2026-01-09', '08:00', '10:00'),
        shift('2026-01-20', '08:00', '10:00'),
      ],
    })
    expect(forecast).toMatchObject({ totalCents: null, overLimit: null })
    expect(forecast.months[0]).toMatchObject({
      month: '2026-01',
      earningsCents: null,
      status: 'offen',
      openReason: 'no-contract',
    })
    expect(forecast.months[1]).toMatchObject({
      month: '2026-02',
      source: 'vertrag',
      earningsCents: 60667,
    })
  }
)

it('prüft ein Jahr ohne gültigen Minijob-Stand auch bei fehlender Vertragsabdeckung nicht', () => {
  expect(
    minijobYearForecast({
      ...input,
      employee: { ...mia, contracts: [contract('2027-01-01', 10)] },
    })
  ).toBeNull()
})

it('lässt vergangene Monate ohne Minijob-Schichten offen und schätzt ab dem laufenden Monat nach Vertrag', () => {
  const forecast = minijobYearForecast({
    ...input,
    today: '2026-03-01',
    employee: { ...mia, contracts: [contract('2026-01-01', 10)] },
    shifts: [],
  })
  expect(forecast).toMatchObject({
    totalCents: null,
    overLimit: null,
    monthsOver: 10,
  })
  expect(forecast.months.slice(0, 2)).toMatchObject(
    ['2026-01', '2026-02'].map((month) => ({
      month,
      source: 'plan',
      status: 'offen',
      openReason: 'no-shifts',
      earningsCents: null,
    }))
  )
  expect(forecast.months.slice(2, 4)).toMatchObject(
    ['2026-03', '2026-04'].map((month) => ({
      month,
      source: 'vertrag',
      status: 'over',
      earningsCents: 60667,
    }))
  )
})

it('liefert ohne Jahresparameter die bekannten Beträge und lässt den Grenzvergleich offen', () => {
  const forecast = minijobYearForecast({
    year: 2028,
    today: '2028-01-01',
    employee: {
      ...mia,
      entryDate: '2028-01-01',
      exitDate: '2028-01-31',
      contracts: [contract('2028-01-01', 10)],
    },
  })
  expect(forecast).toMatchObject({
    limitCents: null,
    overLimit: null,
    totalCents: 60667,
    months: [{ month: '2028-01', status: 'no-config' }],
  })
})

it('rundet den Vertragswert erst nach der Gewichtung und rundet einen halben Cent auf', () => {
  const forecast = minijobYearForecast({
    year: 2026,
    today: '2026-01-01',
    employee: {
      ...mia,
      exitDate: '2026-01-31',
      contracts: [contract('2026-01-01', 2.5, { hourlyWageCents: 1401 })],
    },
  })
  expect(forecast.totalCents).toBe(15178)
})

it('übernimmt Schichtanteile nach Mitternacht und dieselben Zuschläge und Sachbezüge wie die Monatsprüfung', () => {
  const benefitOverride = { mealCents: 1200, benefitCents: null }
  const employee = {
    ...mia,
    entryDate: '2025-12-01',
    exitDate: '2026-01-31',
    contracts: [
      contract('2025-12-01', 10, {
        surchargeProfileId: 1,
        mealBreakfast: true,
      }),
    ],
  }
  const settings = {
    employee,
    shifts: [shift('2025-12-31', '23:00', '04:00')],
    surchargeProfiles: [
      {
        id: 1,
        rules: [
          {
            validFrom: '2025-12-01',
            kind: 'nacht_0_4',
            fromTime: '00:00',
            toTime: '04:00',
            requiresStartBeforeMidnight: true,
            percent: 50,
          },
        ],
      },
    ],
    today: '2026-02-01',
  }
  const month = monthHours({
    ...settings,
    employee: { ...employee, benefitOverride },
    month: monthOf('2026-01-01'),
  })
  const forecast = minijobYearForecast({
    ...settings,
    year: 2026,
    benefitOverrides: new Map([['2026-01', benefitOverride]]),
  })
  expect(month.surcharges.svFreeCents).toBe(2240)
  expect(forecast.months).toMatchObject([
    {
      month: '2026-01',
      source: 'ist-plan',
      earningsCents: 7360,
    },
  ])
  expect(forecast.totalCents).toBe(month.minijob.totalCents)
})
