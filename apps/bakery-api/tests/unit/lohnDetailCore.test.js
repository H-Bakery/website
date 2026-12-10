const { monthPayroll } = require('../../src/services/lohn-monat.core')
const { monthOf } = require('../../src/services/vacation.core')

const terms = {
  validFrom: '2026-01-01',
  employmentType: 'teilzeit',
  employmentConfirmed: true,
  weeklyHours: 20,
  hourlyWageCents: 1600,
  surchargeProfileId: 1,
}
const profile = {
  validFrom: '2026-01-01',
  taxClass: 1,
  childAllowances: 0,
  churchTax: false,
  healthInsurance: 'gesetzlich',
  pvChildless: true,
}
const input = {
  month: monthOf('2026-02-01'),
  today: '2026-02-05',
  employee: { id: 1, active: true, entryDate: '2026-01-01' },
  contracts: [
    terms,
    { ...terms, validFrom: '2026-02-15', hourlyWageCents: 1800 },
    { ...terms, validFrom: '2026-03-01' },
  ],
  taxProfiles: [profile],
  shifts: [
    { employeeId: 1, date: '2026-01-31', startTime: '22:00', endTime: '04:00' },
    { employeeId: 1, date: '2026-02-17', startTime: '20:00', endTime: '23:00' },
  ],
  absences: [],
  surchargeProfiles: [
    {
      id: 1,
      rules: [
        {
          kind: 'nacht',
          validFrom: terms.validFrom,
          percent: 25,
          fromTime: '20:00',
          toTime: '06:00',
        },
        {
          kind: 'nacht_0_4',
          validFrom: terms.validFrom,
          percent: 40,
          fromTime: '00:00',
          toTime: '04:00',
          requiresStartBeforeMidnight: true,
        },
        { kind: 'sonntag', validFrom: terms.validFrom, percent: 50 },
      ],
    },
  ],
}

it('zeigt Zeitfenster und Sätze aus der Monatsrechnung samt Vertragswechsel und Mitternacht', () => {
  const { full, toDate } = monthPayroll(input, { detail: true })
  expect(toDate).not.toHaveProperty('contracts')
  expect(monthPayroll(input).full).not.toHaveProperty('contracts')
  expect(full.contracts).toEqual([
    {
      from: '2026-02-01',
      to: '2026-02-14',
      validFrom: '2026-01-01',
      employmentType: 'teilzeit',
      weeklyHours: 20,
    },
    {
      from: '2026-02-15',
      to: '2026-02-28',
      validFrom: '2026-02-15',
      employmentType: 'teilzeit',
      weeklyHours: 20,
    },
  ])
  expect(full.baseWork).toEqual({
    allPlanned: false,
    rates: [
      { hourlyRateCents: 1600, minutes: 240 },
      { hourlyRateCents: 1800, minutes: 180 },
    ],
  })
  expect(full.surcharges.paidWindows).toEqual([
    {
      kind: 'nacht_0_4',
      fromTime: '00:00',
      toTime: '04:00',
      percent: 40,
      hourlyBaseCents: 1600,
      minutes: 240,
    },
    {
      kind: 'sonntag',
      fromTime: null,
      toTime: null,
      percent: 50,
      hourlyBaseCents: 1600,
      minutes: 240,
    },
    {
      kind: 'nacht',
      fromTime: '20:00',
      toTime: '06:00',
      percent: 25,
      hourlyBaseCents: 1800,
      minutes: 180,
    },
  ])
  expect(full.components).toMatchObject({
    base: 11800,
    surchargeTaxFree: 7110,
    surchargeTaxable: 0,
  })
  expect(full.parameters).toMatchObject({
    year: 2026,
    wageTax: 'Lohnsteuer nach PAP 2026',
  })
  expect(full.tax.lohnsteuer).toBe(0)
  expect(full.payoutDeductions.otherOmission).toBe(
    'Sonstige Abzüge nicht berücksichtigt.'
  )
})

it('weist einen fehlenden Vertragsstand aus und lässt Netto ohne Merkmale offen', () => {
  const { full } = monthPayroll(
    {
      ...input,
      contracts: [{ ...terms, validFrom: '2026-02-15' }],
      taxProfiles: [],
    },
    { detail: true }
  )
  expect(full.contracts[0]).toMatchObject({
    from: '2026-02-01',
    to: '2026-02-14',
    validFrom: null,
    weeklyHours: null,
  })
  expect(full.baseWork.rates).toContainEqual({
    hourlyRateCents: null,
    minutes: 240,
  })
  expect(full.netCents).toBeNull()
  expect(full.missing).toContain('tax-profile')
})

it('meldet für 2027 offene Lohnsteuer aus dem Kern', () => {
  const { full } = monthPayroll(
    {
      ...input,
      month: monthOf('2027-01-01'),
      shifts: [],
    },
    { detail: true }
  )
  expect(full.parameters).toMatchObject({
    year: 2027,
    stand: '2026-12-09',
    wageTax: expect.stringMatching(
      /Lohnsteuer 2027 offen.*noch nicht veröffentlicht/
    ),
  })
  expect(full.netCents).toBeNull()
})

it('weist bei offenem Soll den bekannten Betrag für Grundlohn und Überstunden aus', () => {
  const noTarget = {
    ...input,
    contracts: [{ ...terms, weeklyHours: null }],
    shifts: [
      {
        employeeId: 1,
        date: '2026-02-03',
        startTime: '08:00',
        endTime: '16:00',
      },
    ],
  }
  const { full } = monthPayroll(noTarget, { detail: true })
  expect(full).toMatchObject({
    grossCents: 12800,
    components: { base: null, overtime: null, baseAndOvertimeCents: 12800 },
  })
  const { full: credit } = monthPayroll(
    { ...noTarget, overtimeMode: 'freizeit' },
    { detail: true }
  )
  expect(credit.components.baseAndOvertimeCents).toBeNull()
})

it('weist den vertraglichen Zuschlag bei offener steuerlicher Aufteilung aus', () => {
  const { full } = monthPayroll(
    {
      ...input,
      month: monthOf('2028-02-01'),
      contracts: [terms],
      shifts: [
        {
          employeeId: 1,
          date: '2028-02-02',
          startTime: '20:00',
          endTime: '22:00',
        },
      ],
    },
    { detail: true }
  )
  expect(full.components).toMatchObject({
    surchargeTaxFree: null,
    surchargeTaxable: null,
    surchargeUnsplitCents: 800,
  })
  expect(full.surcharges.contractualCents).toBe(800)
})

it('liefert gebrochene Urlaubsminuten und den mit der exakten Dauer berechneten Grundlohn', () => {
  const { full } = monthPayroll(
    {
      ...input,
      contracts: [{ ...terms, weeklyHours: '16.02', hourlyWageCents: 1450 }],
      taxProfiles: [{ ...profile, pvChildless: null }],
      shifts: [],
      absences: [
        {
          employeeId: 1,
          type: 'urlaub',
          startDate: '2026-02-04',
          endDate: '2026-02-04',
        },
      ],
    },
    { detail: true }
  )
  expect(full.paidAbsence).toEqual([{ minutes: 160.2, hourlyRateCents: 1450 }])
  expect(full.components.base).toBe(3872)
  expect(full.tax.lohnsteuer).toBeNull()
  expect(full.missing).toContain('pv-merkmale')
  expect(full.parameters.wageTax).toBe(
    'Lohnsteuer offen – die Merkmale für die Pflegeversicherung fehlen.'
  )
})
