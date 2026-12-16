'use strict'

/**
 * Wochenplan (TASK-097): reine Logik - Woche, Hinweise, große Vorbestellungen,
 * Schichtgruppen ohne Namen, Teil mit Namen getrennt. Erfundene Personen.
 */
const core = require('../../src/services/wochenplan.core')

const DAYS = [
  {
    date: '2026-12-21',
    weekday: 1,
    closed: true,
    kind: 'ruhetag',
    kindLabel: 'Ruhetag',
    openingHours: null,
    besetzung: null,
  },
  {
    date: '2026-12-22',
    weekday: 2,
    closed: false,
    kind: 'normal',
    kindLabel: 'Geöffnet',
    openingHours: { opens: '05:30', closes: '13:30' },
    besetzung: {
      covered: false,
      gaps: [{ from: '12:00', to: '13:30' }],
      breakCover: [],
    },
  },
]
const EMPLOYEES = [
  { id: 1, displayName: 'Vera Beispiel', area: 'verkauf' },
  { id: 2, displayName: 'Max Muster', area: 'verkauf' },
  { id: 3, displayName: 'Lina Probe', area: 'backstube' },
]
const SHIFTS = [
  { employeeId: 1, date: '2026-12-22', startTime: '05:00', endTime: '12:00' },
  { employeeId: 2, date: '2026-12-22', startTime: '05:00', endTime: '12:00' },
  { employeeId: 3, date: '2026-12-22', startTime: '02:00', endTime: '09:00' },
]

function order(over = {}) {
  return {
    code: 'T-1',
    pickupDate: '2026-12-22',
    pickupTime: '09:30',
    channel: 'telefon',
    status: 'offen',
    customerName: 'Erika Beispielfrau',
    items: [{ productName: 'Testweck', quantity: 24, unit: 'Stück' }],
    ...over,
  }
}

function build(extra = {}) {
  return core.buildWochenplan({
    bounds: { week: '2026-W52', from: '2026-12-21', to: '2026-12-27' },
    today: '2026-12-21',
    days: DAYS,
    shifts: SHIFTS,
    employees: EMPLOYEES,
    preorders: [order()],
    partners: [{ id: 5, name: 'Testmarkt Nord', deliveryDays: [2] }],
    templates: [
      {
        partnerId: 5,
        weekday: 2,
        active: true,
        items: [{ quantity: 10 }, { quantity: 5 }],
      },
    ],
    hinweise: {
      text: 'Lieferung kommt früher.',
      updatedAt: '2026-12-20T18:00:00.000Z',
    },
    offeneEingaenge: 2,
    ...extra,
  })
}

describe('parseWeek', () => {
  it('accepts ISO weeks only', () => {
    expect(core.parseWeek('2026-W52')).toMatchObject({
      from: '2026-12-21',
      to: '2026-12-27',
    })
    expect(core.parseWeek('2026-W54')).toBeNull()
    expect(core.parseWeek('2026-12-21')).toBeNull()
    expect(core.parseWeek(undefined)).toBeNull()
  })
})

describe('normalizeHinweise', () => {
  it('trims, empties to null, rejects control chars and long text', () => {
    expect(core.normalizeHinweise('  Hallo \r\n Welt ')).toEqual({
      ok: true,
      text: 'Hallo \n Welt',
    })
    expect(core.normalizeHinweise('   ')).toEqual({ ok: true, text: null })
    expect(core.normalizeHinweise(null)).toEqual({ ok: true, text: null })
    expect(core.normalizeHinweise(5).ok).toBe(false)
    expect(core.normalizeHinweise('a\u0000b').ok).toBe(false)
    expect(core.normalizeHinweise('x'.repeat(core.HINWEISE_MAX + 1)).ok).toBe(
      false
    )
    expect(core.normalizeHinweise('x'.repeat(core.HINWEISE_MAX)).ok).toBe(true)
  })
})

describe('mayReadNames', () => {
  it('owner and the bot account from a personal session only', () => {
    const u = (role, username, sessionKind = 'personal') => ({
      role,
      username,
      sessionKind,
    })
    expect(core.mayReadNames(u('inhaber', 'chef'))).toBe(true)
    expect(core.mayReadNames(u('verkauf', 'anna-bot'))).toBe(true)
    expect(core.mayReadNames(u('verkauf', 'kasse1'))).toBe(false)
    expect(core.mayReadNames(u('inhaber', 'chef', 'station'))).toBe(false)
    expect(core.mayReadNames(undefined)).toBe(false)
  })
})

describe('grosseBestellung', () => {
  it('counts pieces only, skips small and cancelled orders', () => {
    expect(core.grosseBestellung(order())).toMatchObject({
      code: 'T-1',
      stueck: 24,
      ort: 'Laden',
    })
    expect(
      core.grosseBestellung(
        order({ items: [{ productName: 'A', quantity: 19, unit: 'Stück' }] })
      )
    ).toBeNull()
    expect(
      core.grosseBestellung(
        order({ items: [{ productName: 'A', quantity: 30, unit: 'kg' }] })
      )
    ).toBeNull()
    expect(core.grosseBestellung(order({ status: 'storniert' }))).toBeNull()
    expect(core.grosseBestellung(order({ pickupPointId: 'x' })).ort).toBe(
      'Sammelstelle'
    )
  })
})

describe('kuerzelFor', () => {
  const k = (names) => [
    ...core
      .kuerzelFor(names.map((displayName, id) => ({ id, displayName })))
      .values(),
  ]

  it('uses the initials of first and last name', () => {
    expect(k(['Anna Muster', 'Max Beispiel'])).toEqual(['AM', 'MB'])
  })
  it('uses the last word as surname and handles umlauts', () => {
    expect(k(['Änne von Muster'])).toEqual(['ÄM'])
  })
  it('on a collision takes two letters of the first name plus the surname initial', () => {
    expect(k(['Anna Muster', 'Andrea Meier', 'Max Beispiel'])).toEqual([
      'AnM',
      'AnM2',
      'MB',
    ])
    expect(k(['Anna Muster', 'Axel Meier'])).toEqual(['AnM', 'AxM'])
  })
  it('without a surname uses two letters of the first name', () => {
    expect(k(['Vera', 'Max Beispiel'])).toEqual(['Ve', 'MB'])
  })
  it('a collision of two people without surname gets a number', () => {
    expect(k(['Vera', 'Vera'])).toEqual(['Ve', 'Ve2'])
  })
})

describe('buildWochenplan', () => {
  it('keeps names out of the shared part', () => {
    const plan = build()
    const text = JSON.stringify(plan.tage)
    expect(text).not.toMatch(/Vera|Max|Lina|Erika|Beispiel|Muster|Probe/)
    const di = plan.tage[1]
    expect(di.schichten.anzahl).toBe(3)
    expect(di.schichten.gruppen).toEqual([
      {
        bereich: 'Backstube',
        von: '02:00',
        bis: '09:00',
        bisFolgetag: false,
        anzahl: 1,
      },
      {
        bereich: 'Verkauf',
        von: '05:00',
        bis: '12:00',
        bisFolgetag: false,
        anzahl: 2,
      },
    ])
    expect(di.schichten.personen.map((p) => p.kuerzel)).toEqual([
      'LP',
      'MM',
      'VB',
    ])
    expect(di.oeffnungszeiten).toEqual({ opens: '05:30', closes: '13:30' })
    expect(di.grosseBestellungen).toHaveLength(1)
    expect(di.partnerlieferungen).toEqual([
      { partner: 'Testmarkt Nord', positionen: 2, stueck: 15, vorlage: true },
    ])
  })

  it('puts names, gaps and open entries into the owner part', () => {
    const plan = build()
    const di = plan.inhaber.tage[1]
    expect(di.schichten.map((s) => s.name)).toEqual([
      'Lina Probe',
      'Max Muster',
      'Vera Beispiel',
    ])
    expect(di.verkaufLuecken).toMatchObject({
      abgedeckt: false,
      luecken: [{ from: '12:00', to: '13:30' }],
    })
    expect(di.bestellungen).toEqual([
      { code: 'T-1', kunde: 'Erika Beispielfrau' },
    ])
    expect(plan.inhaber.offeneEingaenge).toBe(2)
    expect(plan.inhaber.tage[0].verkaufLuecken).toBeNull()
  })

  it('no deliveries or shifts on a closed day, notes carried', () => {
    const plan = build({
      partners: [{ id: 5, name: 'Testmarkt Nord', deliveryDays: [1, 2] }],
    })
    expect(plan.tage[0]).toMatchObject({
      geschlossen: true,
      oeffnungszeiten: null,
      partnerlieferungen: [],
    })
    expect(plan.hinweise.text).toBe('Lieferung kommt früher.')
    expect(build({ hinweise: null }).hinweise).toBeNull()
  })

  it('a shift of an unknown person shows Schicht and a dash, never undefined', () => {
    const plan = build({
      shifts: [
        {
          employeeId: 99,
          date: '2026-12-22',
          startTime: '06:00',
          endTime: '10:00',
        },
      ],
    })
    const di = plan.tage[1]
    expect(di.schichten.personen).toEqual([
      {
        kuerzel: '–',
        bereich: 'Schicht',
        von: '06:00',
        bis: '10:00',
        bisFolgetag: false,
      },
    ])
    expect(di.schichten.gruppen[0]).toMatchObject({
      bereich: 'Schicht',
      anzahl: 1,
    })
    expect(plan.inhaber.tage[1].schichten[0]).toMatchObject({
      name: 'unbekannt',
      kuerzel: '–',
      bereich: 'Schicht',
    })
    expect(JSON.stringify(plan)).not.toMatch(/undefined|null"?,"?kuerzel/)
  })

  it('partner without template is listed as vorlage:false', () => {
    const plan = build({ templates: [] })
    expect(plan.tage[1].partnerlieferungen[0]).toMatchObject({
      vorlage: false,
      stueck: 0,
    })
  })
})
