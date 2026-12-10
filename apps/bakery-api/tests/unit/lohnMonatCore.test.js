const {
  monthPayroll,
  monthPayrollOverview,
} = require('../../src/services/lohn-monat.core')
const { wageTax } = require('../../src/services/lohn.core')
const { lohnsteuer2026 } = require('../../src/services/lohnsteuer-2026.core')
const { monthOf, monthHours } = require('../../src/services/vacation.core')

const february = monthOf('2026-02-01')
const validFrom = '2026-01-01'
const terms = (employmentType = 'teilzeit', extra) => ({
  validFrom,
  employmentType,
  employmentConfirmed: true,
  weeklyHours: 30,
  hourlyWageCents: 1600,
  ...extra,
})
const profile = {
  validFrom,
  taxClass: 1,
  childAllowances: 0,
  churchTax: false,
  healthInsurance: 'gesetzlich',
  pvChildless: true,
  minijobFlatTax: true,
  rvExemptMinijob: true,
  otherMinijobCents: 0,
}
const shift = (date, startTime = '08:00', endTime = '16:00') => ({
  employeeId: 1,
  date,
  startTime,
  endTime,
})
const surchargeProfiles = [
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
      { validFrom, kind: 'sonntag', percent: 50 },
    ],
  },
]
const sampleShifts = [
  '03',
  '04',
  '05',
  '06',
  '07',
  '10',
  '11',
  '12',
  '13',
  '14',
  '17',
  '18',
  '19',
  '20',
  '21',
].map((day) => shift(`2026-02-${day}`))

function invariant(result, meal, voucher) {
  if (result.netCents === null) {
    expect(result.payoutCents).toBeNull()
    return
  }
  expect(result.netCents).toBe(
    result.grossCents -
      result.tax.lohnsteuer -
      result.tax.soli -
      result.tax.kirchensteuer -
      result.sv.an.total
  )
  expect(result.payoutCents).toBe(
    result.netCents - meal - voucher - result.deductionsCents
  )
}

function payroll(overrides = {}) {
  const row = monthPayroll({
    month: february,
    today: '2026-03-01',
    employee: { id: 1, active: true, entryDate: validFrom },
    contracts: [terms()],
    taxProfiles: [profile],
    shifts: sampleShifts,
    absences: [],
    surchargeProfiles,
    ...overrides,
  })
  for (const item of [row.full, row.toDate].filter(Boolean)) {
    const { mealBenefit, benefit } = item.components
    invariant(item, mealBenefit, benefit)
    for (const variant of Object.values(item.variants ?? {})) {
      invariant(variant, mealBenefit, benefit)
    }
  }
  return row
}

it('schätzt Vera Beispiel in Teilzeit ohne Zuschläge mit der AG-Summe aus Brutto, SV und Umlagen', () => {
  const { full } = payroll()
  expect(full).toMatchObject({
    status: 'ok',
    employment: 'versicherungspflichtig',
    hours: { plannedMinutes: 7200, targetMinutes: 7200, overtimeMinutes: 0 },
    components: {
      base: 192000,
      overtime: 0,
      surchargeTaxFree: 0,
      surchargeTaxable: 0,
    },
    grossCents: 192000,
    taxGrossCents: 192000,
    svGrossCents: 192000,
    minimum: false,
  })
  const {
    sv: { ag, levies, flatTaxCents },
  } = full
  expect(full.employerTotalCents).toBe(
    192000 + ag.total + levies.u1 + levies.u2 + levies.insolvency + flatTaxCents
  )
  expect(full.notes).toContain('BG-Beitrag nicht enthalten.')
  expect(full.assumptions).toContain('Sonstige Abzüge nicht berücksichtigt.')
})

it('baut Bernds Frühstück und Nacht-/Sonntagszuschläge in der Reihenfolge des Gehaltszettels auf', () => {
  const { full } = payroll({
    contracts: [
      terms('vollzeit', {
        weeklyHours: 36,
        surchargeProfileId: 1,
        meals: { breakfast: true },
      }),
    ],
    shifts: [...sampleShifts, shift('2026-02-21', '22:00', '06:00')],
  })
  // 8 Nachtstunden im Fenster 20–6 plus 6 Sonntagsstunden nach Mitternacht.
  expect(full).toMatchObject({
    status: 'ok',
    components: {
      base: 204800,
      mealBenefit: 7100,
      surchargeTaxFree: 8000,
      surchargeTaxable: 0,
    },
    grossCents: 219900,
    taxGrossCents: 211900,
    svGrossCents: 211900,
  })
})

it('trennt bei höherem Stundenlohn Steuerfreiheit und Beitragsfreiheit der Zuschläge', () => {
  const { full } = payroll({
    contracts: [
      terms('vollzeit', { hourlyWageCents: 4000, surchargeProfileId: 1 }),
    ],
    shifts: [shift('2026-02-03', '02:00', '04:00')],
  })
  expect(full).toMatchObject({
    grossCents: 10000,
    taxGrossCents: 8000,
    svGrossCents: 8750,
    surcharges: { taxFreeCents: 2000, svFreeCents: 1250, svLiableCents: 750 },
  })
})

it('prüft Mias Minijob einschließlich weiterem Verdienst, ohne die Beschäftigungsart umzuschalten', () => {
  const { full } = payroll({
    contracts: [terms('minijob', { weeklyHours: 6 })],
    taxProfiles: [{ ...profile, otherMinijobCents: 50000 }],
    shifts: [shift('2026-02-03')],
  })
  expect(full).toMatchObject({
    status: 'ok',
    employment: 'minijob',
    tax: { lohnsteuer: 0, soli: 0, kirchensteuer: 0 },
    checks: {
      minijob: { status: 'over', plannedCostCents: 12800, totalCents: 62800 },
    },
  })
  expect(full.sv.flatTaxCents).toBe(256)
  expect(full.checks.minijob).not.toHaveProperty('otherMinijobCents')
})

it('lässt Netto und Auszahlung bei RV-Pflicht und einem weiteren Minijob offen', () => {
  const { full } = payroll({
    contracts: [terms('minijob', { weeklyHours: 6 })],
    taxProfiles: [
      { ...profile, otherMinijobCents: 7100, rvExemptMinijob: false },
    ],
    shifts: [shift('2026-02-03')],
  })
  expect(full).toMatchObject({
    status: 'open',
    message: expect.stringContaining(
      'RV-Mindestbemessung bei mehreren Minijobs'
    ),
    grossCents: 12800,
    netCents: null,
    payoutCents: null,
    sv: { an: { rv: null, total: null }, ag: { rv: expect.any(Number) } },
    employerTotalCents: expect.any(Number),
    minimum: false,
  })
  expect(full.missing).toContain('minijob-rv-mindestbemessung')
})

it('rechnet Theo im Midijob und hält fehlende Merkmale oder Teilbeträge offen', () => {
  const contracts = [terms('midijob', { employmentConfirmed: false })]
  const shifts = sampleShifts.slice(0, 10)
  const theo = payroll({ contracts, shifts }).full
  const unknown = payroll({ contracts, shifts, taxProfiles: [] }).full
  expect(theo).toMatchObject({
    status: 'ok',
    employment: 'midijob',
    grossCents: 128000,
  })
  expect(theo.sv.an.rv).toBeLessThan(theo.sv.ag.rv)
  expect(theo.assumptions).toContain('Beschäftigungsart nicht bestätigt.')
  expect(unknown).toMatchObject({
    status: 'no-tax-profile',
    grossCents: theo.grossCents,
    netCents: null,
    employerTotalCents: theo.employerTotalCents,
    missing: ['tax-profile'],
    sv: { an: { pv: null, total: null } },
  })
  expect(unknown.assumptions).toContain(
    'Durchschnittlicher KV-Zusatzbeitrag verwendet.'
  )
  const partial = payroll({
    taxProfiles: [{ ...profile, churchTax: null, childAllowances: null }],
  }).full
  expect(partial.tax.lohnsteuer).toBeGreaterThan(0)
  expect(partial).toMatchObject({
    status: 'open',
    tax: { soli: null, kirchensteuer: null },
    netCents: null,
  })
})

it('bewertet Normalstunden je Tagessatz und Mehrarbeit einmal zum Satz am Monatsende', () => {
  const options = {
    contracts: [
      terms('minijob', { weeklyHours: 6 }),
      terms('vollzeit', {
        validFrom: '2026-02-15',
        weeklyHours: 12,
        hourlyWageCents: 2000,
      }),
    ],
    shifts: [
      shift('2026-02-14', '22:00', '06:00'),
      shift('2026-02-17'),
      shift('2026-02-18'),
      shift('2026-02-19'),
      shift('2026-02-20'),
    ],
  }
  const paid = payroll(options).full
  const credit = payroll({ ...options, overtimeMode: 'freizeit' }).full
  expect(paid).toMatchObject({
    employment: 'versicherungspflichtig',
    wageChangedInMonth: true,
    hours: {
      plannedMinutes: 2400,
      targetMinutes: 2160,
      overtimeMinutes: 240,
      normalWorkMinutes: 2160,
    },
    components: { base: 71200, overtime: 8000 },
    grossCents: 79200,
    overtimeCreditMinutes: 0,
    checks: { minijob: { plannedCostCents: 3200 } },
  })
  expect(credit).toMatchObject({
    components: { base: 71200, overtime: 0 },
    grossCents: 71200,
    overtimeCreditMinutes: 240,
  })
})

it('bezahlt Urlaub, halbtägige Abwesenheit und den Feiertag einmal und gibt Schichten Vorrang', () => {
  const absence = (date, type, halfDay = false) => ({
    employeeId: 1,
    startDate: date,
    endDate: date,
    type,
    halfDay,
  })
  const { full } = payroll({
    month: monthOf('2026-05-01'),
    today: '2026-06-01',
    shifts: [shift('2026-05-06', '08:00', '13:00')],
    absences: [
      absence('2026-05-05', 'urlaub'),
      absence('2026-05-06', 'urlaub'),
      absence('2026-05-08', 'abwesend', true),
    ],
  })
  // Zwei Feiertage an offenen Wochentagen. Pfingstmontag ist Ruhetag.
  expect(full.hours).toMatchObject({
    plannedMinutes: 300,
    paidAbsenceMinutes: 1050,
    creditedDays: 1.5,
    overtimeMinutes: 0,
  })
  expect(full.components.base).toBe(36000)
  expect(full.assumptions.join(' ')).toContain('13-Wochen-Durchschnitt')
})

it('liefert beide Gutscheinvarianten und verwendet Monatsabweichungen vor Vertragswerten', () => {
  const { full } = payroll({
    employee: {
      id: 1,
      active: true,
      benefitOverride: { mealCents: 1360, benefitCents: 4300 },
    },
    contracts: [terms('teilzeit', { benefitCents: 2500, mealBreakfast: true })],
  })
  expect(full).toMatchObject({
    status: 'open',
    grossCents: 197660,
    netCents: null,
    taxGrossCents: null,
    components: { mealBenefit: 1360, benefit: 4300 },
    checks: { benefitLimit: { status: 'open' } },
  })
  const { ifFree, ifTaxable } = full.variants
  expect(ifFree.status).toBe('ok')
  expect(ifTaxable.status).toBe('ok')
  expect(ifFree.taxGrossCents).toBe(193360)
  expect(ifTaxable.taxGrossCents).toBe(197660)
  expect(ifFree.payoutCents).toBeGreaterThan(ifTaxable.payoutCents)
  const over = payroll({
    contracts: [terms('teilzeit', { benefitCents: 5001 })],
  }).full
  expect(over.checks.benefitLimit.warnings[0].code).toBe(
    'benefit_limit_exceeded'
  )
  expect(over.taxGrossCents).toBe(over.grossCents)
})

it('prüft Nachtarbeit je Schicht über Mitternacht und trennt den Mindestlohn-Hinweis', () => {
  const { full } = payroll({
    contracts: [terms('teilzeit', { hourlyWageCents: 1100 })],
    shifts: [
      shift('2026-02-04', '01:00', '03:00'),
      shift('2026-02-04', '04:00', '05:00'),
      shift('2026-02-07', '22:30', '01:30'),
    ],
  })
  expect(full.checks.nightWithoutSurcharge).toMatchObject([
    { date: '2026-02-07', minutes: 180, uncoveredMinutes: 180 },
  ])
  expect(full.checks.minimumWage).toHaveLength(1)
  expect(full.components.surchargeTaxFree).toBe(0)
})

it.each([
  ['Sonntagsregel', [{ validFrom, kind: 'sonntag', percent: 50 }], 180],
  [
    'teilweise Nachtregel',
    [
      {
        validFrom,
        kind: 'nacht_0_4',
        fromTime: '00:00',
        toTime: '04:00',
        percent: 40,
      },
    ],
    90,
  ],
  ['volle Nachtregel', surchargeProfiles[0].rules, 0],
])('prüft die Nachtminuten mit %s', (_label, rules, uncoveredMinutes) => {
  const { full } = payroll({
    contracts: [terms('teilzeit', { surchargeProfileId: 1 })],
    shifts: [shift('2026-02-07', '22:30', '01:30')],
    surchargeProfiles: [{ id: 1, rules }],
  })
  expect(full.checks.nightWithoutSurcharge).toMatchObject(
    uncoveredMinutes ? [{ minutes: 180, uncoveredMinutes }] : []
  )
  expect(full.checks.nightWithoutSurcharge).toHaveLength(
    uncoveredMinutes ? 1 : 0
  )
})

it('liefert bis heute und den ganzen Monat, für die Zukunft nur die Planung', () => {
  const current = payroll({
    today: '2026-02-14',
    contracts: [terms('teilzeit', { mealBreakfast: true })],
  })
  expect(current).toMatchObject({
    phase: 'current',
    asOf: '2026-02-14',
    toDate: {
      hours: { plannedMinutes: 4800 },
      components: { mealBenefit: 3318 },
    },
    full: {
      hours: { plannedMinutes: 7200 },
      components: { mealBenefit: 7100 },
    },
  })
  const future = payroll({
    today: '2026-01-31',
    shifts: [...sampleShifts, shift('2026-02-22')],
  })
  expect(future).toMatchObject({
    phase: 'future',
    toDate: null,
    full: { hours: { overtimeMinutes: 480 }, components: { overtime: 12800 } },
  })
})

it('lässt Netto in einem Jahr ohne Parameter oder PAP offen und summiert bekannte Beträge als Mindestbetrag', () => {
  const rows = [
    payroll(),
    payroll({
      month: monthOf('2027-02-01'),
      today: '2027-03-01',
      shifts: [shift('2027-02-03')],
    }),
    payroll({
      month: monthOf('2028-02-01'),
      today: '2028-03-01',
      shifts: [shift('2028-02-03')],
    }),
  ]
  expect(rows[1].full).toMatchObject({
    status: 'no-config',
    netCents: null,
    payoutCents: null,
    minimum: true,
    missing: expect.arrayContaining(['pap', 'u1', 'u2']),
    message: expect.stringContaining('Programmablaufplan'),
  })
  expect(rows[2].full).toMatchObject({
    status: 'no-config',
    netCents: null,
    employerTotalCents: 12800,
    minimum: true,
    message: expect.stringContaining('2028'),
  })
  const { full } = monthPayrollOverview(rows)
  expect(full.netCents).toEqual({
    value: rows[0].full.netCents,
    minimum: true,
    openCount: 2,
  })
  expect(full.employerTotalCents.openCount).toBe(2)
  expect(monthPayrollOverview(rows.slice(1)).full.netCents).toEqual({
    value: null,
    minimum: true,
    openCount: 2,
  })
})

it('meldet fehlenden Stundenlohn und kurzfristige Beschäftigung mit bekanntem Brutto', () => {
  expect(
    payroll({ contracts: [terms('teilzeit', { hourlyWageCents: null })] }).full
  ).toMatchObject({ status: 'no-wage', grossCents: null, netCents: null })
  expect(
    payroll({ contracts: [terms('aushilfe', { weeklyHours: null })] }).full
  ).toMatchObject({
    status: 'unsupported',
    grossCents: 192000,
    netCents: null,
    sv: { status: 'unsupported' },
    employerTotalCents: 192000,
    minimum: true,
  })
})

it('nutzt im Teilmonat den Tages-PAP, das Austrittsmerkmal und die anteilige SV-BBG', () => {
  const endProfile = {
    ...profile,
    validFrom: '2026-02-12',
    taxClass: 5,
    churchTax: true,
    monthlyAllowanceCents: 3500,
  }
  const { full } = payroll({
    employee: {
      id: 1,
      entryDate: '2026-02-10',
      exitDate: '2026-02-13',
      active: false,
    },
    contracts: [terms('vollzeit', { hourlyWageCents: 35000 })],
    shifts: sampleShifts.filter(
      ({ date }) => date >= '2026-02-10' && date <= '2026-02-13'
    ),
    taxProfiles: [profile, endProfile, { ...profile, validFrom: '2026-02-14' }],
  })
  const tax = wageTax({
    year: 2026,
    employment: 'versicherungspflichtig',
    monthlyTaxGrossCents: full.taxGrossCents,
    profile: endProfile,
    taxDays: 4,
  })
  expect(tax.papInput).toMatchObject({
    LZZ: 4,
    RE4: 280000,
    LZZFREIB: 117,
    STKL: 5,
    ALTER1: 0,
  })
  const direct = lohnsteuer2026(tax.papInput)
  expect(full.tax).toEqual({
    status: 'ok',
    lohnsteuer: direct.LSTLZZ * 4,
    soli: direct.SOLZLZZ * 4,
    kirchensteuer: Math.floor(direct.BK * 4 * 0.09),
  })
  expect(full.sv.levies.baseCents).toBe(112667)
  expect(full.notes.join(' ')).toContain('Teillohnzahlungszeitraum')
})

it('nutzt Grundlohn, Stunden- und Monatszulage aus den datierten Tabellen', () => {
  const { full, toDate } = payroll({
    today: '2026-02-14',
    contracts: [
      terms('teilzeit', {
        wageMode: 'grundlohn',
        hourlyWageCents: null,
        responsibilityLevelId: 1,
      }),
    ],
    wages: {
      wageRates: [{ validFrom, hourlyCents: 1650 }],
      levels: [
        {
          id: 1,
          versions: [
            { validFrom, centsPerHour: 150 },
            { validFrom: '2026-02-15', centsPerMonth: 14000 },
          ],
        },
      ],
    },
  })
  expect(full.components).toMatchObject({ base: 210000, allowance: 7000 })
  expect(toDate.components).toMatchObject({
    base: 108000,
    allowance: 0,
    overtime: 33000,
  })
})

it('lässt bei fehlendem Soll die Aufteilung offen und schätzt bei gleichem Satz den Auszahlungsfall', () => {
  const input = {
    contracts: [terms('teilzeit', { weeklyHours: null })],
    shifts: [shift('2026-02-03')],
  }
  const paid = payroll(input).full
  expect(paid).toMatchObject({
    status: 'open',
    missing: ['target-hours'],
    grossCents: 12800,
    components: { base: null, overtime: null },
    hours: {
      plannedMinutes: 480,
      targetMinutes: null,
      normalWorkMinutes: null,
      overtimeMinutes: null,
    },
  })
  expect(paid.assumptions).toContain(
    'Soll offen – Aufteilung Grundlohn/Überstunden offen.'
  )
  expect(payroll({ ...input, overtimeMode: 'freizeit' }).full).toMatchObject({
    status: 'open',
    grossCents: null,
    overtimeCreditMinutes: null,
    components: { base: null, overtime: null },
    missing: expect.arrayContaining(['target-hours']),
  })
  expect(
    payroll({
      ...input,
      contracts: [
        ...input.contracts,
        terms('teilzeit', {
          validFrom: '2026-02-15',
          weeklyHours: null,
          hourlyWageCents: 1800,
        }),
      ],
    }).full
  ).toMatchObject({
    status: 'open',
    grossCents: null,
    wageChangedInMonth: true,
    components: { base: null, overtime: null },
    hours: { overtimeMinutes: null },
  })
})

it('lässt bezahlte Abwesenheit ohne Tagessoll auch bei bekanntem Schichtlohn offen', () => {
  const { full } = payroll({
    shifts: [shift('2026-02-03')],
    contracts: [terms('teilzeit', { weeklyHours: null })],
    absences: [
      {
        employeeId: 1,
        type: 'urlaub',
        startDate: '2026-02-04',
        endDate: '2026-02-04',
      },
    ],
  })
  expect(full).toMatchObject({
    status: 'open',
    grossCents: null,
    missing: expect.arrayContaining(['target-hours']),
    hours: { paidAbsenceMinutes: null },
  })
})

it('lässt nach einer Deaktivierung im Februar ohne Austrittsdatum die Ansprüche im Mai offen', () => {
  const input = {
    month: monthOf('2026-05-01'),
    today: '2026-06-01',
    employee: {
      id: 1,
      displayName: 'Vera Beispiel',
      active: false,
      deactivatedOn: '2026-02-12',
    },
    contracts: [
      terms('teilzeit', { mealBreakfast: true, responsibilityLevelId: 1 }),
    ],
    wages: {
      levels: [{ id: 1, versions: [{ validFrom, centsPerMonth: 4500 }] }],
    },
    absences: [
      {
        employeeId: 1,
        type: 'urlaub',
        startDate: '2026-05-05',
        endDate: '2026-05-05',
      },
    ],
  }
  const withoutShifts = payroll({ ...input, shifts: [] })
  expect(withoutShifts.full).toMatchObject({
    status: 'no-exit',
    missing: expect.arrayContaining(['exit-date']),
    grossCents: null,
    grossMinimumCents: null,
    employerTotalCents: null,
    hours: { paidAbsenceMinutes: null, plannedMinutes: 0, targetMinutes: null },
    components: {
      allowance: null,
      mealBenefit: null,
      base: null,
      overtime: null,
    },
  })
  const withShift = payroll({
    ...input,
    shifts: [shift('2026-05-06', '08:00', '10:00')],
  })
  expect(withShift.full).toMatchObject({
    status: 'no-exit',
    grossCents: null,
    grossMinimumCents: 3200,
    employerTotalCents: 3200,
    minimum: true,
    hours: {
      paidAbsenceMinutes: null,
      plannedMinutes: 120,
      targetMinutes: null,
    },
  })
  expect(
    monthPayrollOverview([withoutShifts, withShift]).full.grossCents
  ).toEqual({
    value: 3200,
    minimum: true,
    openCount: 2,
  })
})

it('zieht im RV-pflichtigen Minijob ohne Entgelt keine Beiträge von der Auszahlung ab', () => {
  const { full } = payroll({
    contracts: [terms('minijob', { weeklyHours: 6 })],
    taxProfiles: [{ ...profile, rvExemptMinijob: false }],
    shifts: [],
  })
  expect(full).toMatchObject({
    status: 'ok',
    grossCents: 0,
    svGrossCents: 0,
    netCents: 0,
    payoutCents: 0,
    employerTotalCents: 0,
    sv: { an: { total: 0 }, ag: { total: 0 } },
  })
})

it('rundet 160,2 Minuten Urlaub zu 14,50 €/h kaufmännisch auf 3.872 Cent', () => {
  const vacation = {
    employeeId: 1,
    type: 'urlaub',
    startDate: '2026-02-04',
    endDate: '2026-02-04',
  }
  const input = {
    contracts: [
      terms('teilzeit', { weeklyHours: '16.02', hourlyWageCents: 1450 }),
    ],
    shifts: [],
  }
  const { full } = payroll({ ...input, absences: [vacation] })
  expect(full.hours.paidAbsenceMinutes).toBe(160.2)
  expect(full.components.base).toBe(3872)
  expect(
    monthHours({
      month: february,
      today: '2026-03-01',
      employee: { id: 1, contracts: input.contracts },
      shifts: [],
      absences: [vacation],
    })
  ).toMatchObject({
    targetMinutes: 3685,
    wageCost: { full: { amountCents: 0 } },
  })

  const nextDay = {
    ...vacation,
    startDate: '2026-02-05',
    endDate: '2026-02-05',
  }
  expect(
    payroll({ ...input, absences: [vacation, nextDay] }).full.components.base
  ).toBe(7743)
  expect(
    payroll({
      ...input,
      absences: [vacation],
      shifts: [shift('2026-02-03', '08:00', '09:00')],
    }).full.components.base
  ).toBe(5322)
})
