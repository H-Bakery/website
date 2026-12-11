const {
  buildWeek,
  evaluateTarget,
  plannedMinutesByDay,
  validTargetBand,
  weekBounds,
  weekWindows,
} = require('../../src/services/kennzahlen-woche.core')
const reports = require('../../src/services/reports.core')
const { rate } = require('../../src/services/rest-am-abend.core')

const TODAY = '2027-01-18'
const windows = weekWindows(undefined, TODAY)

function sources(overrides = {}) {
  return {
    today: TODAY,
    reports: new Map(),
    closedWeekdays: [1, 4, 5, 6, 7],
    calendar: null,
    restDays: new Map(),
    staffMinutes: new Map(),
    plu: { status: 'missing' },
    targets: new Map(),
    ...overrides,
  }
}

function report(date, { bons = 10, price = 3, products } = {}) {
  const rows = products ?? [
    { product_id: 501, product: 'Musterbrot', total: price, quantity: 1 },
  ]
  return reports.aggregateDay(
    date,
    [
      {
        transactions: Array.from({ length: bons }, () => ({
          type: 'sale',
          total: price,
          timestamp: `${date}T08:03:00`,
          operator: 'Vera Beispiel',
          items: rows,
        })),
      },
    ],
    { includeProductGroups: true }
  )
}

function fullCash(windows, input, create = (d) => report(d)) {
  for (const [i, week] of windows.entries()) {
    for (const offset of [1, 2]) {
      const date = reports.addDays(week.from, offset)
      input.reports.set(date, create(date, i, offset))
    }
  }
}

function addRest(input, week, status = 'counted', restOne = 20, restTwo = 0) {
  for (const [offset, remaining] of [
    [1, restOne],
    [2, restTwo],
  ]) {
    const date = reports.addDays(week.from, offset)
    input.restDays.set(date, {
      date,
      status,
      restExceedsItems: [],
      byUnit: {
        Stück: { rest: remaining, shopBaked: 100, rate: rate(remaining, 100) },
        L: { rest: 0, shopBaked: 100, rate: 0 },
      },
      countedBy: 'Max Muster',
    })
  }
}

const tile = (data, key) => data.kacheln.find((entry) => entry.key === key)
const stand = (data, key) => data.datenstand.find((entry) => entry.key === key)

it('verwendet letzte abgeschlossene ISO-Woche und validiert Woche 53 über den Jahreswechsel', () => {
  expect(weekWindows(undefined, '2027-01-04')).toMatchObject({
    current: { week: '2026-W53', from: '2026-12-28', to: '2027-01-03' },
    lastYear: null,
    next: '2027-W01',
  })
  expect(weekWindows('2027-W01', TODAY).previous[0].week).toBe('2026-W53')
  expect(weekBounds('2027-W53')).toBeNull()
  expect(weekBounds('2027-W00')).toBeNull()
  expect(weekBounds(['2027-W01'])).toBeNull()
})

it('prüft auch die für den Rest-Dienst benötigten Vorwochen auf gültige Kalenderdaten', () => {
  expect(weekBounds('0099-W20')).toBeNull()
  expect(weekWindows('0100-W04', TODAY)).toBeNull()
  expect(weekWindows('0100-W05', TODAY)).toMatchObject({
    current: { week: '0100-W05' },
    lastYear: null,
  })
})

it('liefert sechs Nullwerte mit Gründen und den Datenstand ohne Quellen', () => {
  const data = buildWeek(windows, sources())
  expect(data.kacheln).toHaveLength(6)
  for (const kpi of data.kacheln) {
    expect(kpi).toMatchObject({
      wert: null,
      status: 'no-data',
      fehlt: expect.stringMatching(/^Daten fehlen:/),
      zielband: null,
      zielstatus: 'kein_ziel',
    })
  }
  expect(stand(data, 'letzte_kasse').text).toMatch(
    /Daten fehlen: kein lesbarer Kassenbericht/
  )
  expect(stand(data, 'rest').text).toMatch(
    /0 von 2 Öffnungstagen vollständig gezählt/
  )
  expect(stand(data, 'backzettel').text).toMatch(
    /0 von 2 Öffnungstagen freigegeben/
  )
  expect(stand(data, 'bwa').text).toMatch(/nicht in der App/)
  expect(stand(data, 'einkaufspreise').text).toMatch(/nicht in der App/)
  expect(data.empfehlungen).toEqual([])
  expect(data.empfehlungen_hinweis).toMatch(/Zu wenig Daten/)
})

it('berechnet Kacheln und Trends aus Kasse, Stück-Rest und geteilten Nachtschichten', () => {
  const input = sources()
  fullCash(
    [windows.current, windows.previous[0], windows.lastYear],
    input,
    (date, i) => report(date, { price: [6, 4, 3][i] })
  )
  addRest(input, windows.current)
  addRest(input, windows.previous[0], 'counted', 10)
  input.staffMinutes = plannedMinutesByDay([
    {
      employeeId: 12345,
      date: '2027-01-10',
      startTime: '23:00',
      endTime: '04:00',
      breakMinutes: 0,
    },
    {
      employeeId: 34567,
      date: '2027-01-17',
      startTime: '23:00',
      endTime: '03:00',
      breakMinutes: 0,
    },
  ])
  input.lastReportDate = '2027-01-13'
  input.abgleich = { days: [{ date: '2027-01-12', basis: 'freigegeben' }] }
  input.targets.set('umsatz', { min: 110, max: null })
  const data = buildWeek(windows, input)
  expect(tile(data, 'umsatz')).toMatchObject({
    wert: 120,
    status: 'ok',
    zielstatus: 'im_band',
    vorwoche: { wert: 80, differenz_prozent: 50 },
    vorjahreswoche: { wert: 60, differenz_prozent: 100 },
  })
  expect(tile(data, 'bons').wert).toBe(20)
  expect(tile(data, 'bon_durchschnitt').wert).toBe(6)
  expect(tile(data, 'umsatz_oeffnungsstunde').wert).toBe(7.5)
  expect(tile(data, 'restquote')).toMatchObject({
    wert: 10,
    vorwoche: { wert: 5, differenz_prozent: 100 },
  })
  expect(tile(data, 'umsatz_personalstunde').wert).toBe(24)
  expect(stand(data, 'letzte_kasse').text).toBe('Liegt vor bis 13.01.2027.')
  expect(stand(data, 'dienstplan').status).toBe('unvollstaendig')
  expect(stand(data, 'backzettel')).toMatchObject({
    anzahl: 1,
    oeffnungstage: 2,
    status: 'unvollstaendig',
  })
  expect(data.treiber.stunden).toEqual([{ stunde: '08', umsatz: 120 }])
  expect(data.treiber.wochentage[1]).toMatchObject({
    umsatz: 60,
    bons: 10,
    umsatz_mittel: 40,
    historie_tage: 1,
  })
  const json = JSON.stringify(data)
  expect(json).not.toMatch(
    /employeeId|operator|countedBy|Vera Beispiel|Max Muster|12345|34567/
  )
})

it('bewertet Personalstunden nur bei belegten Planstunden an jedem Öffnungstag', () => {
  const input = sources()
  const previous = windows.previous[0]
  fullCash([windows.current, previous], input)
  input.targets.set('umsatz_personalstunde', { min: 5, max: 40 })
  input.staffMinutes.set('2027-01-12', 60)
  for (const offset of [1, 2]) {
    input.staffMinutes.set(reports.addDays(previous.from, offset), 60)
  }
  const key = 'umsatz_personalstunde'
  let data = buildWeek(windows, input)
  expect(tile(data, key)).toMatchObject({
    wert: 60,
    status: 'unvollstaendig',
    hinweis: expect.stringContaining('1 von 2 Öffnungstagen mit Planstunden'),
    zielstatus: null,
    vorwoche: { wert: null, differenz_prozent: null },
  })
  expect(stand(data, 'dienstplan')).toMatchObject({
    status: 'unvollstaendig',
    anzahl: 1,
    oeffnungstage: 2,
  })

  input.staffMinutes.set('2027-01-13', 60)
  data = buildWeek(windows, input)
  expect(tile(data, key)).toMatchObject({
    wert: 30,
    status: 'ok',
    zielstatus: 'im_band',
    vorwoche: { wert: 30, differenz_prozent: 0 },
  })
  input.staffMinutes.delete(reports.addDays(previous.from, 2))
  expect(tile(buildWeek(windows, input), key).vorwoche).toMatchObject({
    wert: null,
    differenz_prozent: null,
  })
})

it('verwendet für Umsatz und Stunden dieselben geöffneten Berichtstage', () => {
  const input = sources()
  fullCash([windows.current], input, (date) => report(date, { price: 4 }))
  const closed = windows.current.from
  input.reports.set(closed, report(closed, { bons: 5, price: 4 }))

  const data = buildWeek(windows, input)
  expect(tile(data, 'umsatz')).toMatchObject({
    wert: 100,
    status: 'unvollstaendig',
    hinweis: expect.stringContaining('laut Kalender geschlossen'),
  })
  expect(tile(data, 'umsatz_oeffnungsstunde')).toMatchObject({
    wert: 5,
    status: 'ok',
  })
})

it('bewertet den centgerundeten Bon-Durchschnitt aus dem Kassenaggregat', () => {
  const input = sources()
  input.reports.set(
    '2027-01-12',
    report('2027-01-12', { bons: 1, price: 4.01 })
  )
  input.reports.set('2027-01-13', report('2027-01-13', { bons: 2, price: 4 }))
  input.targets.set('bon_durchschnitt', { min: null, max: 4 })
  expect(tile(buildWeek(windows, input), 'bon_durchschnitt')).toMatchObject({
    wert: 4,
    status: 'ok',
    zielstatus: 'im_band',
  })
})

it('wertet sieben Prozent Rest an der Obergrenze als im Band', () => {
  const input = sources()
  addRest(input, windows.current, 'counted', 7, 7)
  input.targets.set('restquote', { min: null, max: 7 })
  expect(tile(buildWeek(windows, input), 'restquote')).toMatchObject({
    wert: 7,
    zielstatus: 'im_band',
  })
  input.targets.set('restquote', { min: 7.004, max: null })
  expect(tile(buildWeek(windows, input), 'restquote').zielstatus).toBe(
    'im_band'
  )
  input.targets.set('restquote', { min: 7.005, max: null })
  expect(tile(buildWeek(windows, input), 'restquote').zielstatus).toBe(
    'darunter'
  )
  input.targets.set('restquote', { min: null, max: 6.99 })
  expect(tile(buildWeek(windows, input), 'restquote').zielstatus).toBe(
    'darueber'
  )
})

it('lässt Trends aus und markiert Teilwerte an Öffnungstagen mit Lücken', () => {
  const input = sources()
  const date = '2027-01-12'
  input.reports.set(date, report(date, { price: 4 }))
  addRest(input, windows.current, 'partial')
  const data = buildWeek(windows, input)
  expect(tile(data, 'umsatz')).toMatchObject({
    wert: 40,
    status: 'unvollstaendig',
    vorwoche: {
      wert: null,
      differenz_prozent: null,
      fehlt: expect.any(String),
    },
    vorjahreswoche: {
      wert: null,
      differenz_prozent: null,
      fehlt: expect.any(String),
    },
  })
  expect(tile(data, 'umsatz_oeffnungsstunde').wert).toBe(5)
  expect(tile(data, 'restquote')).toMatchObject({
    wert: 10,
    status: 'unvollstaendig',
  })
  expect(tile(data, 'umsatz_personalstunde')).toMatchObject({
    wert: null,
    fehlt: expect.stringContaining('kein Dienstplan'),
  })
  expect(data.treiber.wochentage[2]).toMatchObject({
    umsatz: null,
    bons: null,
    hinweis: expect.stringContaining('kein Kassenbericht'),
  })
})

it('würdigt Kalender-Schließtag und verkürzte Sonderöffnung auch am Ruhetag', () => {
  const { normalizeKalender } = require('../../src/services/kalender.core')
  const input = sources({
    calendar: normalizeKalender({
      feiertage: { 2027: [] },
      tage: [
        {
          datum: '2027-01-11',
          typ: 'sonderoeffnung',
          wie: 2,
          offen_bis: '10:30',
        },
        { datum: '2027-01-12', typ: 'geschlossen' },
      ],
    }),
  })
  input.reports.set('2027-01-11', report('2027-01-11'))
  input.reports.set('2027-01-13', report('2027-01-13'))
  const data = buildWeek(windows, input)
  expect(stand(data, 'kasse')).toMatchObject({ anzahl: 2, oeffnungstage: 2 })
  expect(tile(data, 'umsatz_oeffnungsstunde').wert).toBeCloseTo(60 / 13)
})

it.each([
  [10, null, 'kein_ziel'],
  [10, { min: 10, max: 12 }, 'im_band'],
  [9, { min: 10, max: null }, 'darunter'],
  [13, { min: null, max: 12 }, 'darueber'],
  [null, { min: 10, max: 12 }, 'kein_ziel'],
])('bewertet Zielwerte %p mit Band %p als %s', (value, band, expected) => {
  expect(evaluateTarget(value, band)).toBe(expected)
  if (band) expect(validTargetBand(band.min, band.max)).toBe(true)
})
it('verwirft leere, vertauschte und ungültige Zielgrenzen', () => {
  expect(validTargetBand(null, null)).toBe(false)
  expect(validTargetBand(5, 4)).toBe(false)
  expect(validTargetBand(null, '4')).toBe(false)
  expect(validTargetBand(0, null)).toBe(true)
})

it('verwendet PLU, group_name oder den deterministischen Sammelnamen', () => {
  const input = sources()
  const date = '2027-01-12'
  const products = [
    {
      product_id: 10,
      product: 'Musterbrot',
      group_name: 'Brot',
      quantity: 1,
      total: 8,
    },
    {
      product_id: 11,
      product: 'Brot Extra',
      group_name: 'Brot',
      quantity: 1,
      total: 2,
    },
    { product_id: 20, product: 'Musterbrezel', quantity: 1, total: 10 },
  ]
  input.reports.set(date, report(date, { products }))
  let data = buildWeek(windows, input)
  expect(stand(data, 'sammeltasten')).toMatchObject({
    wert: null,
    text: expect.stringContaining('PLU-Zuordnung liegt nicht vor'),
  })
  expect(data.treiber.positionen.top).toEqual([
    { name: 'Brot', typ: 'gruppe', umsatz: 100 },
    { name: 'Musterbrezel', typ: 'position', umsatz: 100 },
  ])

  input.plu = {
    status: 'ok',
    entries: new Map([['11', { sammel: true, gruppe: 'Brot' }]]),
  }
  data = buildWeek(windows, input)
  expect(stand(data, 'sammeltasten').wert).toBe(10)
  expect(data.treiber.positionen.gruppen_ohne_produktrangliste).toEqual([
    'Brot',
  ])
  expect(
    data.treiber.positionen.top.some((row) => row.name === 'Brot Extra')
  ).toBe(false)

  input.plu = { status: 'missing' }
  products[1].product = 'Brot, sonstige'
  input.reports.set(date, report(date, { products }))
  expect(stand(buildWeek(windows, input), 'sammeltasten').wert).toBe(10)
})

it('unterscheidet Kassenabdeckung von belegter Sammel- und Einzelklassifikation', () => {
  const input = sources({
    plu: { status: 'ok', entries: new Map([['501', { gruppe: 'Brot' }]]) },
  })
  const share = () => stand(buildWeek(windows, input), 'sammeltasten')
  fullCash([windows.current], input)
  expect(share()).toMatchObject({ wert: null, status: 'no-data' })

  input.plu.entries.set('501', { sammel: false })
  expect(share()).toMatchObject({ wert: 0, status: 'ok' })

  input.plu.entries.set('501', { sammel: true })
  input.reports.delete('2027-01-13')
  expect(share()).toMatchObject({
    wert: 100,
    status: 'unvollstaendig',
    hinweis: expect.stringContaining('1 von 2 Öffnungstagen'),
  })

  input.reports.set(
    '2027-01-13',
    report('2027-01-13', {
      products: [
        { product_id: 502, product: 'Musterbrezel', total: 3, quantity: 1 },
      ],
    })
  )
  expect(share()).toMatchObject({
    wert: 50,
    status: 'unvollstaendig',
    hinweis: expect.stringContaining('fehlt die Klassifikation'),
  })
})

it('zählt jede PLU der Woche einmal und unterscheidet fehlende Einträge von fehlenden Produktzuordnungen', () => {
  const input = sources({
    plu: {
      status: 'ok',
      format: 'plus',
      entries: new Map([
        ['501', { sammel: false, hatProduktzuordnung: false }],
        ['502', { sammel: false, hatProduktzuordnung: true }],
        ['503', { sammel: true, hatProduktzuordnung: false }],
        ['504', { sammel: false, hatProduktzuordnung: false }],
        ['505', { sammel: false, hatProduktzuordnung: false }],
        ['506', { hatProduktzuordnung: false }],
      ]),
    },
  })
  fullCash([windows.current], input, (date) =>
    report(date, {
      products: [501, 502, 503, 505, 506, 507, 508].map((id) => ({
        product_id: id,
        product: `Testartikel ${id}`,
        total: 3,
        quantity: 1,
      })),
    })
  )

  const { hinweis } = stand(buildWeek(windows, input), 'sammeltasten')
  expect(hinweis).toContain('2 PLUs der Woche ohne Eintrag.')
  expect(hinweis).toContain('2 Einzel-PLUs der Woche ohne Produktzuordnung.')
})

it('liefert für die Öffnungstage auch die Lücke zwischen freigegebenen Backzetteln', () => {
  const input = sources({
    closedWeekdays: [1, 6, 7],
    abgleich: {
      configStatus: 'ok',
      days: [
        { date: '2027-01-11', basis: 'freigegeben' },
        { date: '2027-01-12', basis: 'freigegeben' },
        { date: '2027-01-13', status: 'no_backzettel' },
        { date: '2027-01-14', basis: 'freigegeben' },
        { date: '2027-01-15', basis: 'geplant' },
      ],
    },
  })
  expect(stand(buildWeek(windows, input), 'backzettel')).toMatchObject({
    anzahl: 2,
    oeffnungstage: 4,
    freigaben: [
      { datum: '2027-01-12', status: 'freigegeben' },
      { datum: '2027-01-13', status: 'fehlt' },
      { datum: '2027-01-14', status: 'freigegeben' },
      { datum: '2027-01-15', status: 'geplant' },
    ],
  })
})

it('führt ältere Berichte ohne Gruppennamen in die eindeutig bekannte Warengruppe ein', () => {
  const input = sources()
  input.reports.set(
    '2027-01-12',
    report('2027-01-12', {
      products: [
        {
          product_id: 501,
          product: 'Musterbrot',
          group_name: 'Brot',
          quantity: 1,
          total: 9,
        },
        {
          product_id: 599,
          product: 'Brot, sonstige',
          group_name: 'Brot',
          quantity: 1,
          total: 3,
        },
      ],
    })
  )
  input.reports.set(
    '2027-01-13',
    report('2027-01-13', {
      products: [
        { product_id: 501, product: 'Musterbrot', quantity: 1, total: 4 },
      ],
    })
  )
  const positions = buildWeek(windows, input).treiber.positionen
  expect(positions.top).toEqual([{ name: 'Brot', typ: 'gruppe', umsatz: 160 }])
  expect(positions.gruppen_ohne_produktrangliste).toEqual(['Brot'])
})

const weekSet = [windows.current, ...windows.previous]
const recs = (input) =>
  buildWeek(windows, input).empfehlungen.map((item) => item.titel)
const released = {
  days: [1, 2].map((n) => ({
    date: reports.addDays(windows.current.from, n),
    basis: 'freigegeben',
  })),
}

it('schlägt Zählroutine nur bei dokumentierter Freigabe und zu wenigen vollständigen Zähltagen vor', () => {
  const input = sources({ abgleich: released })
  expect(recs(input)).toEqual([expect.stringContaining('Zählroutine')])
  addRest(input, windows.current)
  expect(recs(input)).toEqual([])
  input.abgleich = null
  input.restDays.clear()
  expect(recs(input)).toEqual([])
})

it('schlägt Mengenversuch nur nach vier bestätigten Wochen über dem jeweiligen Rest-Wochenmittel vor', () => {
  const input = sources()
  for (const week of windows.previous) addRest(input, week)
  expect(recs(input)).toEqual([expect.stringContaining('Backmenge')])
  addRest(input, windows.previous[2], 'partial')
  expect(recs(input)).toEqual([])
})

it('schlägt Warenkorb-Test nur nach vier Rückgängen bei stabiler Bonzahl vor', () => {
  const input = sources()
  fullCash(weekSet, input, (date, i) => report(date, { price: 5 + i }))
  expect(recs(input)).toEqual([expect.stringContaining('Produktempfehlung')])
  input.reports.set('2027-01-12', report('2027-01-12', { bons: 20 }))
  expect(recs(input)).toEqual([])
})

it('schlägt einen Hinweis vor dem Laden erst nach vier Vergleichstagen und deutlichem Bonrückgang vor', () => {
  const input = sources()
  fullCash(weekSet, input, (date, i, d) =>
    report(date, { bons: i === 0 && d === 1 ? 8 : 10 })
  )
  expect(recs(input)).toEqual([
    expect.stringContaining('Hinweis vor dem Laden'),
  ])
  input.reports.delete(reports.addDays(windows.previous[3].from, 1))
  expect(recs(input)).toEqual([])
})

it('priorisiert deterministisch maximal drei von vier ausgelösten Regeln', () => {
  const input = sources({ abgleich: released })
  for (const week of windows.previous) addRest(input, week)
  fullCash(weekSet, input, (date, i, d) =>
    report(date, { price: 5 + i, bons: i === 0 ? (d === 1 ? 8 : 12) : 10 })
  )
  const data = buildWeek(windows, input)
  expect(data.empfehlungen).toHaveLength(3)
  expect(data.empfehlungen.map((item) => item.titel)).toEqual([
    expect.stringContaining('Zählroutine'),
    expect.stringContaining('Backmenge'),
    expect.stringContaining('Produktempfehlung'),
  ])
  expect(
    data.empfehlungen.every(
      (item) => item.evidenz === 'Hinweis, kein Beweis' && item.testplan.abbruch
    )
  ).toBe(true)
  expect(
    buildWeek(windows, { ...input, today: windows.current.to }).empfehlungen
  ).toEqual([])
})

it('nennt für jede der vier Regeln eine messbare Erfolgsschwelle', () => {
  const input = sources({ abgleich: released })
  for (const week of windows.previous) addRest(input, week)
  fullCash(weekSet, input, (date, i, d) =>
    report(date, { price: 5 + i, bons: i === 0 ? (d === 1 ? 8 : 12) : 10 })
  )
  expect(
    buildWeek(windows, input).empfehlungen.map(
      (item) => item.testplan.erfolgsschwelle
    )
  ).toEqual([
    expect.stringContaining('mindestens 80 %'),
    expect.stringContaining('mindestens 2 Prozentpunkte unter'),
    expect.stringContaining('mindestens 5 % über'),
  ])
  input.abgleich = null
  expect(
    buildWeek(windows, input).empfehlungen.map(
      (item) => item.testplan.erfolgsschwelle
    )
  ).toContainEqual(
    expect.stringContaining(
      'mittlere Bonzahl der Testtage liegt mindestens 10 % über'
    )
  )
})
