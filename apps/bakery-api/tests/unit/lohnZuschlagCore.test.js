const {
  monthWindowMinutes,
  proposedSurchargeRules,
  shiftSegments,
  shiftWindowMinutes,
  surchargeSplit,
} = require('../../src/services/lohn.core')
const { lohnParameter } = require('../../src/services/lohn-parameter.core')

const jan = { from: '2027-01-01', to: '2027-01-31' }
const friday = '2027-01-08'
const saturday = '2027-01-09'
const params = lohnParameter(2027)
const rules = proposedSurchargeRules(jan.from)
const night = rules[0]
const shift = (
  date,
  startTime,
  endTime,
  breakMinutes = 0,
  employeeId = 12
) => ({
  date,
  startTime,
  endTime,
  breakMinutes,
  employeeId,
})
const split = (work, ruleSet = rules, base = 1500) =>
  surchargeSplit(
    shiftSegments(work),
    ruleSet,
    base,
    lohnParameter(Number(work.date.slice(0, 4)))
  )

it('zieht die mittige Pause vom Vertragsfenster ab und rundet jeden Betrag kaufmännisch', () => {
  const work = shift(saturday, '02:00', '10:00', 30)
  expect(split(work, [night])).toMatchObject({
    projected: true,
    ruleMinutes: { nacht: 225 },
    contractualCents: 1406,
    taxFreeCents: 1406,
    svFreeCents: 1406,
    taxableCents: 0,
    svLiableCents: 0,
  })
  expect(split(work, [{ ...night, percent: 30 }])).toMatchObject({
    contractualCents: 1688,
    taxableCents: 281,
    svLiableCents: 281,
  })
  expect(
    split(work, [{ ...night, fromTime: '22:00', toTime: '05:00' }])
  ).toMatchObject({
    ruleMinutes: { nacht: 180 },
    contractualCents: 1125,
  })
  expect(shiftWindowMinutes(work)).toMatchObject({
    estg_night_25: 225,
    arbzg_night: 180,
  })
})

it('zählt das Vertragsfenster 20–6 auf beiden Kalendertagen', () => {
  const work = shift(friday, '22:00', '06:00')
  expect(shiftWindowMinutes(work)).toMatchObject({
    estg_night_25: 240,
    estg_night_40: 240,
    arbzg_night: 420,
  })
  expect(split(work, [night])).toMatchObject({
    ruleMinutes: { nacht: 480 },
    contractualCents: 3000,
    taxFreeCents: 3000,
  })
  expect(
    split(work, [{ ...night, fromTime: '22:00', toTime: '05:00' }]).ruleMinutes
      .nacht
  ).toBe(420)
})

it.each([
  [0, 150, 240, 3338],
  [360, 30, 0, 188],
])(
  'ersetzt 25 % durch 40 % nach Mitternacht und berücksichtigt %i Minuten Pause',
  (pause, normal, increased, cents) => {
    const work = shift(friday, '23:30', '06:00', pause)
    expect(shiftWindowMinutes(work)).toMatchObject({
      estg_night_25: normal,
      estg_night_40: increased,
    })
    expect(split(work)).toMatchObject({
      ruleMinutes: { nacht: normal, nacht_0_4: increased },
      contractualCents: cents,
      taxFreeCents: cents,
      svFreeCents: cents,
    })
  }
)

it('behält beim Pausenschnitt über Mitternacht die Zuschlagsart der beiden Arbeitsintervalle', () => {
  const work = shift(friday, '23:30', '00:30', 30)
  expect(split(work)).toMatchObject({
    ruleMinutes: { nacht: 15, nacht_0_4: 15 },
    contractualCents: 244,
    taxFreeCents: 244,
  })
})

it('beschränkt vertraglich gezahlte 40 % ohne Beginn vor 0 Uhr auf 25 % Steuerfreiheit', () => {
  const work = shift(saturday, '00:00', '06:00')
  const unconditional = rules.map((rule) => ({
    ...rule,
    requiresStartBeforeMidnight: false,
  }))
  expect(shiftWindowMinutes(work)).toMatchObject({
    estg_night_25: 360,
    estg_night_40: 0,
  })
  expect(split(work, unconditional)).toMatchObject({
    ruleMinutes: { nacht: 120, nacht_0_4: 240 },
    contractualCents: 3150,
    taxFreeCents: 2250,
    svFreeCents: 2250,
    taxableCents: 900,
    svLiableCents: 900,
  })
  expect(split(work)).toMatchObject({
    ruleMinutes: { nacht: 360, nacht_0_4: 0 },
  })
})

it('stapelt Sonntag mit Nacht und zahlt Sonntag bei Beginn am Sonntag bis Montag 04:00', () => {
  const sunday = '2027-01-10'
  expect(split(shift(sunday, '03:00', '09:00'))).toMatchObject({
    ruleMinutes: { sonntag: 360, nacht: 180 },
    contractualCents: 5625,
    taxFreeCents: 5625,
  })
  expect(split(shift(saturday, '22:00', '04:00'))).toMatchObject({
    ruleMinutes: { sonntag: 240, nacht: 120, nacht_0_4: 240 },
    contractualCents: 6150,
    taxFreeCents: 6150,
  })
  const carry = shift(sunday, '22:00', '03:00')
  expect(shiftWindowMinutes(carry)).toMatchObject({
    estg_sunday_50: 300,
    estg_night_40: 180,
  })
  const monday = shiftSegments(carry).filter((part) => part.startedPreviousDay)
  expect(surchargeSplit(monday, rules, 1500, params)).toMatchObject({
    ruleMinutes: { sonntag: 180, nacht_0_4: 180 },
    contractualCents: 4050,
    taxFreeCents: 4050,
  })
  expect(split(carry, [night]).taxFreeCents).toBe(1875)
  expect(
    shiftWindowMinutes(shift(sunday, '22:00', '06:00')).estg_sunday_50
  ).toBe(360)
})

it('priorisiert Feiertagsarten und zählt Vorabende erst ab 14 Uhr', () => {
  expect(
    shiftWindowMinutes(shift('2026-11-01', '12:00', '16:00'))
  ).toMatchObject({
    estg_sunday_50: 0,
    estg_holiday_125: 240,
    estg_holiday_150: 0,
  })
  expect(split(shift('2027-12-26', '12:00', '16:00'))).toMatchObject({
    ruleMinutes: { sonntag: 0, feiertag: 0, feiertag_hoch: 240 },
    taxFreeCents: 9000,
  })
  expect(split(shift('2027-12-24', '12:00', '16:00'))).toMatchObject({
    ruleMinutes: { feiertag_hoch: 120 },
    contractualCents: 4500,
    taxFreeCents: 4500,
  })
  expect(
    split(
      shift('2026-12-31', '12:00', '16:00'),
      proposedSurchargeRules('2026-12-01')
    )
  ).toMatchObject({
    ruleMinutes: { feiertag: 120 },
    contractualCents: 3750,
  })
  expect(
    shiftWindowMinutes(shift('2027-01-01', '22:00', '06:00')).estg_holiday_125
  ).toBe(360)
  expect(
    shiftWindowMinutes(shift('2027-12-26', '22:00', '06:00')).estg_holiday_150
  ).toBe(360)
  expect(
    shiftWindowMinutes(shift('2027-05-01', '22:00', '06:00'))
  ).toMatchObject({
    estg_holiday_150: 360,
    estg_holiday_125: 0,
    estg_sunday_50: 120,
  })
})

it('behandelt gleiche oder leere Uhrzeiten als ganztägig und begrenzt Steuer und SV separat', () => {
  const work = shift(saturday, '04:00', '05:00')
  for (const [fromTime, toTime] of [
    ['05:00', '05:00'],
    ['05:00', null],
    [null, null],
  ]) {
    expect(split(work, [{ ...night, fromTime, toTime }], 6000)).toMatchObject({
      contractualCents: 1500,
      taxFreeCents: 1250,
      svFreeCents: 625,
      taxableCents: 250,
      svLiableCents: 875,
    })
  }
})

it('begrenzt den gezahlten Betrag auch bei einem niedrigeren Vertragssatz', () => {
  const lowerNight = { ...night, percent: 20 }
  expect(
    split(shift(saturday, '04:00', '05:00'), [lowerNight], 6000)
  ).toMatchObject({
    contractualCents: 1200,
    taxFreeCents: 1200,
    svFreeCents: 625,
    taxableCents: 0,
    svLiableCents: 575,
  })
  const sunday = {
    ...rules.find((rule) => rule.kind === 'sonntag'),
    percent: 70,
  }
  expect(
    split(shift('2027-01-10', '04:00', '05:00'), [lowerNight, sunday], 6000)
  ).toMatchObject({
    contractualCents: 5400,
    taxFreeCents: 3700,
    svFreeCents: 1875,
    taxableCents: 1700,
    svLiableCents: 3525,
  })
})

const employee = {
  id: 12,
  contracts: [
    {
      validFrom: jan.from,
      surchargeProfileId: 1,
      hourlyWageCents: 1500,
      weeklyHours: 20,
    },
  ],
}
function month(shifts, options = {}) {
  return monthWindowMinutes({
    employee,
    shifts,
    month: jan,
    profiles: [{ id: 1, rules }],
    ...options,
  })
}

it('nutzt die Zulage je Vertragsdatum und den Stundensatz allein bei fehlenden Wochenstunden', () => {
  const work = shift(saturday, '04:00', '05:00')
  const contract = {
    ...employee.contracts[0],
    responsibilityLevelId: 1,
    wageMode: 'grundlohn',
  }
  const wages = {
    wageRates: [{ validFrom: jan.from, hourlyCents: 1500 }],
    levels: [
      { id: 1, versions: [{ validFrom: jan.from, centsPerMonth: 13000 }] },
    ],
  }
  expect(
    month([work], { employee: { ...employee, contracts: [contract] }, wages })
  ).toMatchObject({
    contractualCents: 412,
    taxFreeCents: 412,
    hourlyOnly: false,
  })
  expect(
    month([work], {
      employee: {
        ...employee,
        contracts: [{ ...contract, weeklyHours: null }],
      },
      wages,
    })
  ).toMatchObject({ contractualCents: 375, hourlyOnly: true })
})

it('wertet die Vertrags- und Regelstände am Kalendertag der Minute aus und filtert die Person', () => {
  const old = { ...employee.contracts[0], validFrom: '2026-12-01' }
  const change = {
    ...old,
    validFrom: '2027-01-01',
    hourlyWageCents: 2000,
    surchargeProfileId: 2,
  }
  const options = {
    employee: { ...employee, contracts: [change, old] },
    profiles: [
      { id: 1, rules: [{ ...night, validFrom: old.validFrom }] },
      {
        id: 2,
        rules: [night, { ...night, percent: 30, validFrom: '2027-01-10' }],
      },
    ],
  }
  const plan = [
    shift('2026-12-31', '22:00', '03:00'),
    shift('2027-01-16', '04:00', '05:00'),
    shift(saturday, '00:00', '06:00', 0, 99),
  ]
  expect(month(plan, options)).toMatchObject({
    minutes: { estg_night_40: 180, estg_night_25: 60 },
    ruleMinutes: { nacht: 240 },
    contractualCents: 2100,
    taxFreeCents: 2000,
  })
  expect(
    month(plan, { ...options, month: { from: '2026-12-01', to: '2026-12-31' } })
  ).toMatchObject({
    contractualCents: 750,
    minutes: { arbzg_night: 120, estg_holiday_125: 120 },
  })
})

it('liefert ArbZG-Hinweise pro Schicht und getrennt von bezahlten Nachtregeln', () => {
  const unassigned = { employee: { ...employee, contracts: [] }, profiles: [] }
  expect(month([shift(friday, '22:00', '01:00')], unassigned)).toMatchObject({
    minutes: { arbzg_night: 180 },
    contractualCents: null,
    warnings: [{ code: 'night_work_without_profile' }],
  })
  expect(month([shift(friday, '20:00', '00:00')], unassigned).warnings).toEqual(
    []
  )
  expect(
    month([shift(saturday, '00:00', '06:00')], {
      profiles: [
        {
          id: 1,
          rules: rules.map((rule) => ({
            ...rule,
            requiresStartBeforeMidnight: false,
          })),
        },
      ],
    }).warnings
  ).toMatchObject([{ code: 'night_start_not_before_midnight' }])
})

it('meldet fehlende Jahresparameter und lässt unbekannte Geldwerte offen', () => {
  const result = month([shift('2028-01-08', '04:00', '05:00')], {
    month: { from: '2028-01-01', to: '2028-01-31' },
  })
  expect(result).toMatchObject({
    taxStatus: 'no-config',
    contractualCents: 375,
    taxFreeCents: null,
    svFreeCents: null,
    taxableCents: null,
    svLiableCents: null,
    minutes: { arbzg_night: 60, estg_night_25: null },
  })
  expect(
    month([shift(saturday, '04:00', '05:00')], {
      employee: {
        ...employee,
        contracts: [{ ...employee.contracts[0], hourlyWageCents: null }],
      },
    })
  ).toMatchObject({ contractStatus: 'no-wage', contractualCents: null })
  expect(month([])).toMatchObject({
    minutes: { estg_night_25: 0 },
    contractualCents: 0,
    taxFreeCents: 0,
  })
})
