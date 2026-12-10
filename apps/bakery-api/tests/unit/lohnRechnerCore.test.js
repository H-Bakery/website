const {
  MAX_CALCULATOR_CENTS,
  grossFromNet,
  netFromGross,
  payrollCalculator,
} = require('../../src/services/lohn-rechner.core')
const { proposedSurchargeRules } = require('../../src/services/lohn.core')
const { lohnParameter } = require('../../src/services/lohn-parameter.core')

const year = 2026
const profile = {
  taxClass: 1,
  childAllowances: 0,
  churchTax: false,
  pvChildless: false,
  pvChildrenUnder25: 2,
  rvExemptMinijob: true,
  otherMinijobCents: 0,
}
const input = { year, profile }
const { minijob, uebergangsbereich } = lohnParameter(year)

function reverse(employment, targetNetCents, options = input) {
  return grossFromNet({ ...options, targetNetCents }).find(
    (row) => row.employment === employment
  )
}

it.each([
  ['minijob', 48213],
  ['midijob', 103689],
  ['versicherungspflichtig', 207715],
])(
  'findet für %s das erste passende Brutto und den Preis für ein Euro mehr netto',
  (employment, target) => {
    const options = { ...input, weeklyHours: 38.5 }
    const found = reverse(employment, target, options)
    const back = netFromGross({
      ...options,
      employment,
      grossCents: found.baseGrossCents,
    })
    const before = netFromGross({
      ...options,
      employment,
      grossCents: found.baseGrossCents - 1,
    })
    const next = reverse(employment, found.netCents + 100, options)
    expect(found.status).toBe('ok')
    expect(found.netCents).toBeGreaterThanOrEqual(target)
    expect(found.netCents).toBeLessThanOrEqual(target + 1)
    expect(found.overshootCents).toBe(found.netCents - target)
    expect(back.netCents).toBe(found.netCents)
    expect(before.netCents).toBeLessThan(target)
    expect(back.hourlyCents).toBe(
      Math.round((found.baseGrossCents * 3) / (38.5 * 13))
    )
    expect(found.marginalEmployerCents).toBe(
      next.employerTotalCents - found.employerTotalCents
    )
  }
)

it('weist bei einem PAP-Rundungssprung drei Cent über dem Ziel aus', () => {
  const options = { ...input, profile: { ...profile, taxClass: 6 } }
  const employment = 'versicherungspflichtig'
  const row = reverse(employment, 123301, options)
  expect(row).toMatchObject({
    status: 'ok',
    baseGrossCents: 200087,
    netCents: 123304,
    overshootCents: 3,
    message: expect.stringMatching(
      /Ziel wegen eines Rundungssprungs der Lohnsteuer um 0,03\s€ überschritten/
    ),
  })
  expect(
    netFromGross({ ...options, employment, grossCents: 200086 }).netCents
  ).toBeLessThan(123301)
})

it('berechnet Mehrkosten vom erreichten Midijob-Netto an der Untergrenze', () => {
  const row = reverse('midijob', 50000)
  expect(row).toMatchObject({
    status: 'ok',
    baseGrossCents: uebergangsbereich.lowerLimitCents,
    netCents: 60301,
    overshootCents: 10301,
    message: 'Ziel liegt unter dem kleinsten Netto dieser Art.',
  })
  const extra = reverse('midijob', row.netCents + 100)
  expect(row.marginalEmployerCents).toBeGreaterThan(0)
  expect(row.marginalEmployerCents).toBe(
    extra.employerTotalCents - row.employerTotalCents
  )
})

it('unterscheidet das Rechnerlimit von den Grenzen der Beschäftigungsart', () => {
  const [mini, midi, regular] = grossFromNet({
    ...input,
    targetNetCents: MAX_CALCULATOR_CENTS,
  })
  expect(mini.status).toBe('unreachable')
  expect(midi.status).toBe('unreachable')
  expect(regular).toMatchObject({
    status: 'calculator-limit',
    message: expect.stringContaining('Rechnerlimit erreicht'),
    netCents: null,
    overshootCents: null,
  })
})

it('beendet den Minijob exakt an der Grenze und sucht ab dem nächsten Cent im Midijob', () => {
  const max = minijob.limitCents
  expect(reverse('minijob', max)).toMatchObject({
    status: 'ok',
    baseGrossCents: max,
    marginalEmployerCents: null,
  })
  expect(reverse('minijob', max + 1)).toMatchObject({
    status: 'unreachable',
    message: expect.stringContaining('nicht erreichbar'),
  })
  expect(reverse('midijob', max + 1)).toMatchObject({
    status: 'ok',
    baseGrossCents: max + 1,
    netCents: max + 1,
  })
})

it('findet trotz des Netto-Rückgangs beim Sprung in den Midijob beide Suchbereiche', () => {
  const options = { ...input, profile: { ...profile, taxClass: 6 } }
  const last = netFromGross({
    ...options,
    employment: 'minijob',
    grossCents: minijob.limitCents,
  })
  const next = netFromGross({
    ...options,
    employment: 'midijob',
    grossCents: uebergangsbereich.lowerLimitCents,
  })
  expect(next.grossCents).toBeGreaterThan(last.grossCents)
  expect(next.netCents).toBeLessThan(last.netCents)
  expect(reverse('midijob', last.netCents, options)).toMatchObject({
    netCents: last.netCents,
    status: 'ok',
  })
})

it('prüft den monotonen Minijob mit Entgelt und den Sprung beim RV-Mindestbeitrag', () => {
  const options = {
    ...input,
    profile: { ...profile, rvExemptMinijob: false },
    employment: 'minijob',
  }
  const at = (grossCents) => netFromGross({ ...options, grossCents }).netCents
  expect(at(0)).toBe(0)
  expect(at(1)).toBeLessThan(at(0))
  let previous = at(1)
  for (let gross = 2; gross <= minijob.limitCents; gross++) {
    const current = at(gross)
    if (current < previous)
      throw new Error(`Netto sinkt bei ${gross} Cent Grundbrutto.`)
    previous = current
  }
  expect(reverse('minijob', 0, options).baseGrossCents).toBe(0)
  expect(reverse('minijob', 1, options).netCents).toBe(1)
})

it.each([
  ['midijob', 100034],
  ['versicherungspflichtig', 265017],
])(
  'prüft die Netto-Monotonie in %s und überspringt bei Rundung keinen früheren Treffer',
  (employment, dip) => {
    const at = (grossCents) =>
      netFromGross({ ...input, employment, grossCents }).netCents
    const peak = at(dip - 1)
    expect(at(dip)).toBeLessThan(peak)
    const earlier = Array.from({ length: 40 }, (_, i) => dip - 40 + i).find(
      (gross) => at(gross) >= peak
    )
    expect(reverse(employment, peak).baseGrossCents).toBe(earlier)
    expect(at(dip + 100)).toBeGreaterThan(peak)
  }
)

it('trennt Sachbezug, steuerfreie Nachtzuschläge und Auszahlung und nutzt den §-3b-Split', () => {
  const surcharges = {
    weeklyHours: 4,
    startTime: '22:00',
    endTime: '02:00',
    rules: proposedSurchargeRules('2026-01-01'),
  }
  const options = {
    ...input,
    month: '2026-02-28',
    weeklyHours: 26,
    benefitCents: 2750,
    surcharges,
  }
  const regular = { employment: 'versicherungspflichtig', grossCents: 225000 }
  const base = netFromGross({ ...input, ...regular })
  const withExtras = netFromGross({ ...options, ...regular })
  expect(withExtras).toMatchObject({
    hourlyCents: 1997,
    benefitCents: 2750,
    taxFreeBenefitCents: 2750,
    taxFreeSurchargeCents: 11250,
    netBaseCents: base.netCents,
    netTaxableExtrasCents: 0,
    netCents: base.netCents + 14000,
    payoutCents: base.netCents + 11250,
  })
  const target = withExtras.netCents
  const found = reverse(regular.employment, target, options)
  expect(found.netCents).toBeGreaterThanOrEqual(target)
  expect(found.netCents).toBeLessThanOrEqual(target + 1)
  const above = netFromGross({
    ...options,
    ...regular,
    grossCents: 700000,
    benefitCents: 5225,
  })
  expect(above.svGrossCents).toBeGreaterThan(above.taxGrossCents)
  expect(above.taxFreeBenefitCents).toBe(0)
  expect(
    above.netBaseCents +
      above.taxFreeSurchargeCents +
      above.netTaxableExtrasCents
  ).toBe(above.netCents)
  expect(above.payoutCents).toBe(above.netCents - 5225)
})

it('prüft die Art über SV-Entgelt und berücksichtigt weiteren Verdienst im Minijob', () => {
  const options = {
    ...input,
    benefitCents: 2500,
    profile: { ...profile, otherMinijobCents: 2000 },
  }
  expect(reverse('minijob', minijob.limitCents + 500, options)).toMatchObject({
    baseGrossCents: minijob.limitCents - 2000,
    grossCents: minijob.limitCents + 500,
  })
  expect(reverse('minijob', minijob.limitCents + 501, options).status).toBe(
    'unreachable'
  )
  const rows = payrollCalculator({
    ...input,
    direction: 'gross-to-net',
    grossCents: minijob.limitCents - 5210,
    benefitCents: 5211,
  })
  expect(rows[0].status).toBe('unreachable')
  expect(rows[1]).toMatchObject({
    status: 'ok',
    hourlyCents: null,
    svGrossCents: uebergangsbereich.lowerLimitCents,
  })
})

it('lässt bei RV-Pflicht und einem weiteren Minijob beide Rechenrichtungen offen', () => {
  const options = {
    ...input,
    profile: { ...profile, rvExemptMinijob: false, otherMinijobCents: 7100 },
  }
  const open = {
    status: 'open',
    message: expect.stringContaining(
      'RV-Mindestbemessung bei mehreren Minijobs'
    ),
    netCents: null,
    payoutCents: null,
    marginalEmployerCents: null,
  }
  const [row] = payrollCalculator({
    ...options,
    direction: 'gross-to-net',
    grossCents: 13700,
  })
  expect(row).toMatchObject({ ...open, employerTotalCents: expect.any(Number) })
  expect(reverse('minijob', 12500, options)).toMatchObject({
    ...open,
    overshootCents: null,
  })
})

it('lässt Netto ohne Merkmale offen und berechnet 2027 nur den pauschalen Minijob', () => {
  const options = { ...input, year: 2027, targetNetCents: 54000 }
  const [mini, midi, regular] = grossFromNet(options)
  expect(mini).toMatchObject({
    status: 'ok',
    netCents: 54000,
    payoutCents: 54000,
    minimum: true,
    marginalEmployerCents: null,
  })
  for (const row of [midi, regular]) {
    expect(row).toMatchObject({
      status: 'no-config',
      netCents: null,
      message: expect.stringContaining('Programmablaufplan 2027'),
    })
  }
  expect(
    grossFromNet({ ...options, year: 2026, profile: null })[0]
  ).toMatchObject({ status: 'no-tax-profile', netCents: null })
  expect(
    netFromGross({ year, employment: 'minijob', grossCents: 35900 })
  ).toMatchObject({
    status: 'no-tax-profile',
    grossCents: 35900,
    netCents: null,
    payoutCents: null,
    employerTotalCents: expect.any(Number),
  })
  expect(
    grossFromNet({ ...options, year: 2028 }).map(({ status }) => status)
  ).toEqual(['no-config', 'no-config', 'no-config'])
})
