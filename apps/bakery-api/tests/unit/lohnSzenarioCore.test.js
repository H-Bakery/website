const {
  scenario,
  scenarioOverview,
} = require('../../src/services/lohn-szenario.core')
const { monthPayroll } = require('../../src/services/lohn-monat.core')
const { monthOf } = require('../../src/services/vacation.core')

const validFrom = '2026-01-01'
const month = monthOf('2026-02-01')
const profile = {
  validFrom,
  taxClass: 1,
  churchTax: false,
  childAllowances: 0,
  healthInsurance: 'gesetzlich',
  pvChildless: true,
  minijobFlatTax: true,
  rvExemptMinijob: true,
}
const stand = {
  validFrom,
  employmentType: 'teilzeit',
  employmentConfirmed: true,
  weeklyHours: 20,
  wageMode: 'individuell',
  hourlyWageCents: 1600,
}
const shift = (
  date,
  startTime = '08:00',
  endTime = '16:00',
  employeeId = 1
) => ({ employeeId, date, startTime, endTime })

function inputs(overrides = {}) {
  return {
    employee: { id: 1, active: true, entryDate: validFrom },
    month,
    today: '2026-02-15',
    shifts: ['03', '04', '05', '06', '10', '11', '12', '13', '17', '18'].map(
      (day) => shift(`2026-02-${day}`)
    ),
    closedWeekdays: [1],
    absences: [],
    contracts: [stand],
    taxProfiles: [profile],
    ...overrides,
  }
}

it('rechnet fünf zusätzliche Wochenstunden aus dem Soll und hält die Monatsbasis am Plan', () => {
  const base = inputs()
  const changed = scenario({ base, changes: { contract: { weeklyHours: 25 } } })
  expect(changed.basis).toEqual(monthPayroll(base))
  expect(changed).toMatchObject({
    modelWork: true,
    hasPlan: true,
    baseMinutes: 4800,
    scenarioMinutes: 6000,
  })
  expect(changed.result.full.hours).toMatchObject({
    targetMinutes: 6000,
    overtimeMinutes: 0,
  })
  expect(changed.comparison.month.delta.grossCents.value).toBe(32000)
  expect(changed.comparison.year.delta.grossCents.value).toBe(384000)
})

it('skaliert die Nachtminuten des Plans ab Mitternacht und rechnet ohne Schichten ohne Zuschläge', () => {
  const base = inputs({
    shifts: [shift('2026-01-31', '22:00', '06:00')],
    contracts: [{ ...stand, surchargeProfileId: 1 }],
    surchargeProfiles: [
      {
        id: 1,
        rules: [
          {
            validFrom,
            kind: 'nacht',
            fromTime: '20:00',
            toTime: '06:00',
            percent: 25,
          },
        ],
      },
    ],
  })
  const changes = { contract: { weeklyHours: 25 } }
  const changed = scenario({ base, changes })
  expect(changed.basis.full.surcharges.ruleMinutes.nacht).toBe(360)
  expect(changed.result.full.surcharges.ruleMinutes.nacht).toBe(6000)
  expect(changed.result.full.surcharges.contractualCents).toBe(40000)
  const withoutPlan = scenario({ base: { ...base, shifts: [] }, changes })
  expect(withoutPlan).toMatchObject({
    modelWork: true,
    hasPlan: false,
    scenarioMinutes: 6000,
  })
  expect(withoutPlan.result.full.surcharges.contractualCents).toBe(0)
})

it('erhöht bei einem bestätigten zusätzlichen Gutschein um 50 € Netto und AG-Kosten, ohne SV oder Auszahlung zu erhöhen', () => {
  const changed = scenario({
    base: inputs(),
    changes: {
      contract: {
        benefitCents: 5000,
        benefitKind: 'gutschein',
        benefitConfirmed: true,
      },
    },
  })
  expect(changed.comparison.month.delta).toMatchObject({
    grossCents: { value: 5000 },
    netCents: { value: 5000 },
    payoutCents: { value: 0 },
    employerTotalCents: { value: 5000 },
  })
  expect(changed.result.full.svGrossCents).toBe(changed.basis.full.svGrossCents)
  expect(changed.result.full.sv).toEqual(changed.basis.full.sv)
})

it('prüft Gehaltsumwandlung anhand der wirksamen Sätze und rechnet den Gutschein steuerpflichtig', () => {
  const changed = scenario({
    base: inputs(),
    changes: {
      contract: {
        hourlyWageCents: 1300,
        benefitCents: 5000,
        benefitKind: 'gutschein',
        benefitConfirmed: true,
      },
    },
  })
  expect(changed.messages).toEqual(
    expect.arrayContaining([
      'Gehaltsumwandlung - der Gutschein wäre steuerpflichtig',
      expect.stringContaining('unter Mindestlohn'),
    ])
  )
  expect(changed.result.full.checks.benefitLimit.status).toBe('taxable')
  expect(changed.result.full.svGrossCents).toBe(changed.result.full.grossCents)
})

it('berechnet 50 Cent mehr Grundlohn für drei Personen und die Summe je Monat und Jahr', () => {
  const people = ['Vera Beispiel', 'Bernd Muster', 'Mia Test', 'Theo Probe']
  const bases = people.map((displayName, index) => {
    const id = index + 1
    return {
      employeeId: id,
      displayName,
      base: inputs({
        employee: { id, active: true, entryDate: validFrom },
        shifts: [shift('2026-02-03', '08:00', '16:00', id)],
        contracts: [
          { ...stand, wageMode: index === 3 ? 'individuell' : 'grundlohn' },
        ],
        wages: { wageRates: [{ validFrom, hourlyCents: 1650 }] },
      }),
    }
  })
  const result = scenarioOverview({ bases, baseRate: { deltaCents: 50 } })
  expect(result.rows.map((row) => row.displayName)).toEqual(people.slice(0, 3))
  expect(
    result.rows.map((row) => row.comparison.month.delta.grossCents.value)
  ).toEqual([400, 400, 400])
  expect(result.comparison.month.delta.grossCents.value).toBe(1200)
  expect(result.comparison.year.delta.grossCents.value).toBe(14400)
  expect(
    scenarioOverview({ bases, baseRate: { hourlyCents: 1700 } }).comparison
  ).toEqual(result.comparison)
})

it('meldet das Überschreiten der Minijob-Grenze ohne die Art selbst zu wechseln', () => {
  const changed = scenario({
    base: inputs({
      contracts: [{ ...stand, employmentType: 'minijob', weeklyHours: 5 }],
      shifts: [shift('2026-02-03'), shift('2026-02-04')],
    }),
    changes: { contract: { weeklyHours: 10 } },
  })
  expect(changed.basis.full.checks.minijob.status).toBe('ok')
  expect(changed.result.full.checks.minijob.status).toBe('over')
  expect(changed.result.full.employment).toBe('minijob')
  expect(changed.messages.join(' ')).toMatch(
    /Minijob-Grenze überschritten.*Midijob/
  )
})

it('behält bei leeren Änderungen auch mit Vertragswechsel und Monatsabweichung den Plan centgenau bei', () => {
  const base = inputs({
    contracts: [
      stand,
      { ...stand, validFrom: '2026-02-14', hourlyWageCents: 1850 },
    ],
    employee: { ...inputs().employee, benefitOverride: { mealCents: 1300 } },
  })
  const changed = scenario({ base, changes: {} })
  expect(changed.modelWork).toBe(false)
  expect(
    Object.values(changed.comparison.month.delta).map(({ value }) => value)
  ).toEqual([0, 0, 0, 0])
  expect(changed.comparison.year.delta).toEqual(changed.comparison.month.delta)
})

it('behält 2027 Netto und Auszahlung offen und weist Brutto und bekannte AG-Anteile aus', () => {
  const changed = scenario({
    base: inputs({
      month: monthOf('2027-02-01'),
      today: '2027-01-15',
      shifts: [shift('2027-02-03')],
    }),
    changes: { contract: { hourlyWageCents: 1700 } },
  })
  expect(changed.comparison.month.delta).toMatchObject({
    grossCents: { value: 800 },
    netCents: { value: null },
    payoutCents: { value: null },
    employerTotalCents: { value: expect.any(Number), partial: true },
  })
  expect(changed.messages.join(' ')).toMatch(/Lohnsteuer|PAP/)
})

it('übernimmt geänderte Steuermerkmale zum Monatsstichtag und behält übrige Merkmale bei', () => {
  const base = inputs({
    taxProfiles: [{ ...profile, taxClass: 4, factor: 0.875 }],
  })
  const changed = scenario({ base, changes: { taxProfile: { taxClass: 6 } } })
  expect(changed.result.full.tax.lohnsteuer).toBeGreaterThan(
    changed.basis.full.tax.lohnsteuer
  )
  expect(changed.result.full.sv).toEqual(changed.basis.full.sv)
  expect(changed.canAdopt).toBe(false)
  expect(base.taxProfiles[0].factor).toBe(0.875)
})

it('lässt das Stundenmodell ohne Austrittsdatum offen und verwendet für die Untergrenze belegte Schichten', () => {
  const base = inputs({
    employee: {
      ...inputs().employee,
      active: false,
      deactivatedOn: '2026-02-10',
    },
    shifts: [shift('2026-02-03')],
  })
  const changed = scenario({ base, changes: { contract: { weeklyHours: 25 } } })
  expect(changed).toMatchObject({
    modelWork: true,
    scenarioMinutes: null,
    canAdopt: false,
  })
  expect(changed.result.full.grossMinimumCents).toBe(12800)
  expect(changed.comparison.month.delta.grossCents.value).toBeNull()
})

it('zeigt bekannte AG-Mehrkosten 2027 auch beim Sprung von einem leeren Plan zu modellierten Stunden', () => {
  const base = inputs({ month: monthOf('2027-02-01'), shifts: [] })
  const changed = scenario({ base, changes: { contract: { weeklyHours: 25 } } })
  expect(changed.comparison.month).toMatchObject({
    base: { employerTotalCents: { value: 0, minimum: false } },
    delta: { employerTotalCents: { value: expect.any(Number), partial: true } },
  })
})

it.each([null, 16])(
  'behält bei offenen Wochenstunden für eine Aushilfe mit bisher %s Wochenstunden den Schichtlohn',
  (weeklyHours) => {
    const base = inputs({
      contracts: [{ ...stand, employmentType: 'aushilfe', weeklyHours }],
      shifts: [shift('2026-02-03'), shift('2026-02-04')],
    })
    const changed = scenario({
      base,
      changes: { contract: { weeklyHours: null } },
    })
    expect(changed).toMatchObject({ modelWork: false, scenarioMinutes: 960 })
    expect(changed.result.full.hours.targetMinutes).toBeNull()
    expect(changed.comparison.month).toMatchObject({
      base: { grossCents: { value: 25600 } },
      scenario: { grossCents: { value: 25600 } },
      delta: { grossCents: { value: 0 } },
    })
  }
)

it('erkennt die Gehaltsumwandlung bei einer Lohnsenkung vor dem letzten Vertragswechsel des Monats', () => {
  const base = inputs({
    contracts: [
      stand,
      { ...stand, validFrom: '2026-02-16', hourlyWageCents: 1400 },
    ],
  })
  const changed = scenario({
    base,
    changes: {
      contract: {
        hourlyWageCents: 1400,
        benefitCents: 5000,
        benefitKind: 'gutschein',
        benefitConfirmed: true,
      },
    },
  })
  expect(changed.basis.full.hourlyRateCents).toBe(
    changed.result.full.hourlyRateCents
  )
  expect(changed.messages).toContain(
    'Gehaltsumwandlung - der Gutschein wäre steuerpflichtig'
  )
  expect(changed.result.full.checks.benefitLimit.status).toBe('taxable')
  expect(changed.result.full.taxGrossCents).toBe(changed.result.full.grossCents)
  expect(changed.result.full.svGrossCents).toBe(changed.result.full.grossCents)
})

it('meldet eine überschrittene Minijob-Grenze auch beim Wechsel zu Teilzeit im Monat', () => {
  const base = inputs({
    contracts: [
      {
        ...stand,
        employmentType: 'minijob',
        weeklyHours: 40,
        hourlyWageCents: 1400,
      },
      {
        ...stand,
        validFrom: '2026-02-16',
        weeklyHours: 40,
        hourlyWageCents: 1400,
      },
    ],
    shifts: ['03', '04', '05', '06', '10'].map((day) =>
      shift(`2026-02-${day}`)
    ),
  })
  const changed = scenario({
    base,
    changes: { contract: { hourlyWageCents: 1800 } },
  })
  expect(changed.basis.full.checks.minijob.status).toBe('ok')
  expect(changed.result.full.employment).toBe('versicherungspflichtig')
  expect(changed.result.full.checks.minijob).toMatchObject({
    status: 'over',
    totalCents: 72000,
  })
  expect(changed.messages).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/Minijob-Grenze.*überschritten/),
    ])
  )
})

it('prüft die Midijob-Obergrenze im Teilmonat mit dem SV-Monatsäquivalent', () => {
  const base = inputs({
    employee: { ...inputs().employee, exitDate: '2026-02-15' },
    contracts: [{ ...stand, employmentType: 'midijob', weeklyHours: 40 }],
    shifts: ['03', '04', '05', '06', '10'].map((day) =>
      shift(`2026-02-${day}`)
    ),
  })
  const changed = scenario({
    base,
    changes: { contract: { hourlyWageCents: 3000 } },
  })
  expect(changed.result.full).toMatchObject({
    employment: 'midijob',
    svGrossCents: 120000,
    svMonthlyEquivalentCents: 240000,
    sv: { levies: { baseCents: 120000 } },
  })
  expect(changed.messages).toEqual(
    expect.arrayContaining([
      expect.stringContaining('Obergrenze des Übergangsbereichs überschritten'),
    ])
  )
})
