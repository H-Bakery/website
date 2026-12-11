/**
 * Kennzahlen (`kennzahlen.core.js`, TASK-086) auf dem synthetischen Szenario
 * aus `tests/fixtures/kennzahlen.synthetic.js`. Alle Zahlen erfunden.
 */
const reportsCore = require('../../src/services/reports.core')
const kz = require('../../src/services/kennzahlen.core')
const {
  TODAY,
  PERIOD,
  CONFIG,
  MARCH_GAP,
  buildSummary,
  bankMonth,
  reportFile,
  reportDays,
  openDates,
} = require('../fixtures/kennzahlen.synthetic')

/** Tagesberichte wie `readDailyReportsInRange(…, { includeVat: true })`. */
function days(list = reportDays()) {
  return list.map(([date, opts]) =>
    reportsCore.aggregateDay(date, [{ data: reportFile(date, opts) }], {
      includeVat: true,
    })
  )
}

function build(overrides = {}) {
  const result = kz.buildKennzahlen(buildSummary(), {
    today: TODAY,
    days: days(),
    calendarConfig: CONFIG,
    reportsPeriod: { from: '2025-08-01', to: '2026-05-10' },
    ...overrides,
  })
  expect(result.status).toBe('ok')
  return result.data
}

const row = (data, month) => data.months.find((m) => m.month === month)
const pct = (part, whole) => Math.round((part / whole) * 10000) / 100
const open = (month) => openDates(CONFIG, month).length
/** Kassentage im Szenario: Februar nur 8, im März fehlt einer. */
const kasseDays = (month) =>
  month === '2026-02' ? 8 : open(month) - (month === '2026-03' ? 1 : 0)

describe('reports.core.aggregateDay - includeVat', () => {
  it('summiert die USt aller Abschlüsse eines Tages', () => {
    const day = reportsCore.aggregateDay(
      '2026-03-03',
      [{ data: reportFile('2026-03-03') }, { data: reportFile('2026-03-03') }],
      { includeVat: true }
    )
    expect(day.revenue).toBe(214)
    expect(day.vat).toEqual({ amount: 14, available: true })
  })

  it('fehlt einem Abschluss die Aufteilung, ist der Tag nicht verfügbar', () => {
    const day = reportsCore.aggregateDay(
      '2026-03-03',
      [
        { data: reportFile('2026-03-03') },
        { data: reportFile('2026-03-03', { vat: false }) },
      ],
      { includeVat: true }
    )
    expect(day.vat).toEqual({ amount: null, available: false })
  })

  it('leere Aufteilung zählt nur ohne Umsatz als 0', () => {
    const empty = reportFile('2026-03-03')
    empty.daily_summary.vat_totals = {}
    expect(
      reportsCore.aggregateDay('2026-03-03', [{ data: empty }], {
        includeVat: true,
      }).vat.available
    ).toBe(false)
    empty.daily_summary.total_revenue = 0
    empty.transactions = []
    expect(
      reportsCore.aggregateDay('2026-03-03', [{ data: empty }], {
        includeVat: true,
      }).vat
    ).toEqual({ amount: 0, available: true })
  })

  it('ohne Option kein `vat` - bestehende Antworten bleiben gleich', () => {
    const day = reportsCore.aggregateDay('2026-03-03', [
      { data: reportFile('2026-03-03') },
    ])
    expect(day).not.toHaveProperty('vat')
  })
})

describe('kennzahlen.core - Bausteine', () => {
  it('Kasse netto: USt aus dem Abschluss, sonst ÷ 1,07 und gezählt', () => {
    const list = days([
      ['2026-03-03', { vat: true }],
      ['2026-03-04', { vat: false }],
      ['2026-04-01', { vat: true }],
    ])
    expect(kz.kasseNetOf('2026-03', list, 7)).toEqual({
      gross: 21400,
      net: 20000,
      days: 2,
      estimated_days: 1,
    })
    expect(kz.kasseNetOf('2026-05', list, 7)).toBeNull()
  })

  it('bevorzugt Netto gesamt, dann Netto je Satz, dann USt-Summe und zuletzt den Schätzsatz', () => {
    const date = '2026-03-03'
    const report = (summary, vat = true) => {
      const data = reportFile(date, { vat })
      Object.assign(data.daily_summary, summary)
      return { data }
    }
    const explicit = report({
      net_revenue: 0,
      vat_breakdown: { '7%': { net: 96 } },
    })
    const breakdown = report({
      net_revenue: null,
      vat_breakdown: { '7%': { net: 70.02 }, '0%': { net: 26.98 } },
    })
    const vat = report({
      vat_breakdown: { '7%': { net: 80 }, '0%': { net: null } },
    })
    const estimated = report({}, false)
    const aggregate = (...closings) =>
      reportsCore.aggregateDay(date, closings, { includeVat: true })
    const monthlyNet = (...closings) =>
      kz.kasseNetOf('2026-03', [aggregate(...closings)], 7)
    expect(monthlyNet(explicit, breakdown, vat, estimated)).toEqual({
      gross: 42800,
      net: 29700,
      estimated_days: 1,
      days: 1,
    })
    expect(
      reportsCore.netRevenue(aggregate(explicit, breakdown), {
        closingOnly: true,
      })
    ).toEqual({ amount: 9700, estimated: false })
    expect(
      reportsCore.netRevenue(aggregate(explicit, vat), { closingOnly: true })
    ).toBeNull()
  })

  it('schätzt einen rein alten Tag bei fehlender USt weiterhin mit dem gesamten Bonumsatz', () => {
    const date = '2026-03-03'
    const day = reportsCore.aggregateDay(
      date,
      [
        { data: reportFile(date, { vat: true }) },
        { data: reportFile(date, { vat: false }) },
      ],
      { includeVat: true }
    )
    expect(kz.kasseNetOf('2026-03', [day], 10)).toMatchObject({
      gross: 21400,
      net: 19455,
      estimated_days: 1,
    })
  })

  it('Bank: Personal mit Lohnsteuer, Erstattung mindert, Waren und Verpackung netto', () => {
    const vat = kz.DEFAULTS.vat
    expect(kz.bankFiguresOf(bankMonth('2025-10'), vat)).toEqual({
      personal: 470000,
      personal_detail: {
        loehne: 300000,
        sozialversicherung: 100000,
        berufsgenossenschaft: 10000,
        lohnsteuer: 60000,
      },
      ware_gross: 214000,
      ware_net: 200000,
      pack_gross: 11900,
      pack_net: 10000,
      invoice_gross: 107000,
      invoice_net: 100000,
    })
    // SV-Erstattung größer als die Beiträge: Saldo positiv → weniger Kosten.
    const nov = kz.bankFiguresOf(bankMonth('2025-11'), vat)
    expect(nov.personal).toBe(260000)
    expect(nov.personal_detail.sozialversicherung).toBe(-50000)
    expect(nov.personal_detail).not.toHaveProperty('lohnsteuer')
  })

  it('Status gegen die Richtwerte', () => {
    const b = kz.DEFAULTS.benchmarks
    const j = (personal, wareneinsatz, ware_personal) =>
      kz.judge({ personal, wareneinsatz, ware_personal }, b)
    expect(j(45, 24, 65)).toEqual({
      personal: 'at_or_below',
      wareneinsatz: 'within',
      ware_personal: 'within',
    })
    expect(j(45.1, 23.9, 65.1)).toEqual({
      personal: 'above',
      wareneinsatz: 'below',
      ware_personal: 'above',
    })
    expect(j(40, 31, 60).wareneinsatz).toBe('above')
    expect(j(40, 32.1, 60).wareneinsatz).toBe('warning')
    expect(j(null, null, null)).toEqual({
      personal: null,
      wareneinsatz: null,
      ware_personal: null,
    })
  })
})

describe('kennzahlen.core - parseConfig', () => {
  it('ohne Datei: Vorgaben', () => {
    const parsed = kz.parseConfig(null)
    expect(parsed.source).toBe('default')
    expect(parsed.config.vat).toEqual(kz.DEFAULTS.vat)
    expect(parsed.config.benchmarks.personal.reference).toBe(45)
  })

  it('übernimmt gültige Werte, ignoriert unplausible', () => {
    const parsed = kz.parseConfig(
      JSON.stringify({
        vat: { verpackung: 7, rechnung: 99 },
        benchmarks: {
          personal: { reference: 40, source: 'Eigenes Ziel' },
          ware_personal: { max: 'viel' },
        },
        fremd: true,
      })
    )
    expect(parsed.source).toBe('hq')
    expect(parsed.config.vat.verpackung).toBe(7)
    expect(parsed.config.vat.rechnung).toBe(7)
    expect(parsed.config.benchmarks.personal).toEqual({
      reference: 40,
      source: 'Eigenes Ziel',
    })
    expect(parsed.config.benchmarks.ware_personal.max).toBe(65)
    expect(parsed.ignored).toEqual([
      'vat.rechnung',
      'benchmarks.ware_personal.max',
    ])
  })

  it('Korridor in falscher Reihenfolge fällt auf die Vorgabe zurück', () => {
    const parsed = kz.parseConfig(
      JSON.stringify({ benchmarks: { wareneinsatz: { from: 35, to: 30 } } })
    )
    expect(parsed.config.benchmarks.wareneinsatz).toEqual(
      kz.DEFAULTS.benchmarks.wareneinsatz
    )
  })

  it('kaputtes JSON: Vorgaben', () => {
    expect(kz.parseConfig('{').source).toBe('default')
  })
})

describe('kennzahlen.core - buildKennzahlen', () => {
  it('zwölf Monate bis zum laufenden, älteste zuerst', () => {
    const data = build()
    expect(data.months.map((m) => m.month)).toEqual([
      '2025-06',
      '2025-07',
      '2025-08',
      '2025-09',
      '2025-10',
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
    ])
    expect(row(data, '2025-10').label).toBe('Oktober 2025')
  })

  it('ordnet Kassentage dem richtigen Monat zu und rechnet die Quoten', () => {
    const data = build()
    const oct = row(data, '2025-10')
    const revenue = open('2025-10') * 100 + 1000
    expect(oct.complete).toBe(true)
    expect(oct.kasse).toMatchObject({
      gross: open('2025-10') * 107,
      net: open('2025-10') * 100,
      report_days: open('2025-10'),
      open_days: open('2025-10'),
      estimated_days: 1,
    })
    expect(oct.revenue).toEqual({
      kasse_net: open('2025-10') * 100,
      rechnung_net: 1000,
      net: revenue,
    })
    expect(oct.personal.total).toBe(4700)
    expect(oct.wareneinsatz).toEqual({ gross: 2140, net: 2000 })
    expect(oct.verpackung).toEqual({ gross: 119, net: 100 })
    expect(oct.ware_personal).toBe(6700)
    expect(oct.ratios).toEqual({
      personal: pct(4700, revenue),
      wareneinsatz: pct(2000, revenue),
      ware_personal: pct(6700, revenue),
    })
    // Der eine Tag ohne USt-Aufteilung steht als Hinweis da, macht den Monat
    // aber nicht unvollständig.
    expect(oct.flags).toEqual([
      {
        key: 'vat_estimated',
        text: 'USt an 1 Kassentag geschätzt (÷ 1,07)',
      },
    ])
  })

  it('Erstattung senkt die Personalkosten des Monats', () => {
    const nov = row(build(), '2025-11')
    expect(nov.personal.total).toBe(2600)
    expect(nov.ratios.personal).toBe(pct(2600, open('2025-11') * 100 + 1000))
  })

  it('kennzeichnet unvollständige Monate und rechnet ohne Kasse keine Quote', () => {
    const data = build()
    const jun = row(data, '2025-06')
    expect(jun.complete).toBe(false)
    expect(jun.flags.map((f) => f.key)).toEqual([
      'bank_missing',
      'kasse_missing',
    ])
    expect(jun.personal).toBeNull()
    expect(jun.ratios).toEqual({
      personal: null,
      wareneinsatz: null,
      ware_personal: null,
    })

    const aug = row(data, '2025-08')
    expect(aug.flags.map((f) => f.key)).toEqual(['bank_missing'])
    expect(aug.kasse.net).toBe(open('2025-08') * 100)
    expect(aug.revenue).toBeNull()
    expect(aug.ratios.personal).toBeNull()

    const feb = row(data, '2026-02')
    expect(feb.complete).toBe(false)
    expect(feb.flags).toEqual([
      {
        key: 'kasse_incomplete',
        text: `Kasse unvollständig: 8 von ${open('2026-02')} Öffnungstagen`,
      },
    ])
    // Quote wird gezeigt, aber gekennzeichnet.
    expect(feb.ratios.personal).toBe(pct(4100, 8 * 100 + 1000))

    const may = row(data, '2026-05')
    expect(may.complete).toBe(false)
    expect(may.flags[0].key).toBe('running')
    expect(may.flags[0].text).toMatch(/^Monat läuft noch: bisher \d+ von/)
    // Bankdaten bis gestern sind im laufenden Monat normal - kein Extra-Hinweis.
    expect(may.flags.map((f) => f.key)).not.toContain('bank_partial')
  })

  it('ein fehlender Kassentag: Monat zählt, mit Hinweis', () => {
    const mar = row(build(), '2026-03')
    expect(mar.complete).toBe(true)
    expect(mar.kasse.report_days).toBe(open('2026-03') - 1)
    expect(mar.flags).toEqual([
      {
        key: 'kasse_gaps',
        text: `Kasse: ${open('2026-03') - 1} von ${open(
          '2026-03'
        )} Öffnungstagen (es fehlt Di 10.03.) – zählt mit, meist ein Schließtag`,
      },
    ])
    expect(MARCH_GAP).toBe('2026-03-10')
  })

  it('Bankdaten, die vor Monatsende aufhören, machen den Monat unvollständig', () => {
    const data = build()
    const shortBank = kz.buildKennzahlen(
      buildSummary({ period: { from: '2025-09-01', to: '2026-04-20' } }),
      {
        today: TODAY,
        days: days(),
        calendarConfig: CONFIG,
      }
    ).data
    expect(row(data, '2026-04').complete).toBe(true)
    const apr = row(shortBank, '2026-04')
    expect(apr.complete).toBe(false)
    expect(apr.flags).toContainEqual({
      key: 'bank_partial',
      text: 'Bankdaten nur bis 20.04.',
    })
  })

  it('3-Monats-Mittel nur über drei vollständige Monate, aus Summen', () => {
    const data = build()
    const sums = (months) => {
      let revenue = 0
      let personal = 0
      for (const m of months) {
        revenue += open(m) * 100 + 1000
        personal += row(data, m).personal.total
      }
      return { revenue, personal }
    }
    const s = sums(['2025-09', '2025-10', '2025-11'])
    expect(row(data, '2025-11').rolling).toEqual({
      personal: pct(s.personal, s.revenue),
      wareneinsatz: pct(3 * 2000, s.revenue),
      ware_personal: pct(s.personal + 3 * 2000, s.revenue),
    })
    expect(row(data, '2025-10').rolling).toBeNull() // Fenster ragt vor die Bankdaten
    expect(row(data, '2026-01').rolling).not.toBeNull()
    for (const m of ['2026-02', '2026-03', '2026-04', '2026-05']) {
      expect(row(data, m).rolling).toBeNull() // Februar ist unvollständig
    }
  })

  it('Kacheln: die letzten drei vollständigen Monate, Lücken übersprungen', () => {
    const data = build()
    const months = ['2026-01', '2026-03', '2026-04']
    expect(data.tiles).toMatchObject({
      months,
      from: '2026-01',
      to: '2026-04',
      complete_window: true,
    })
    let revenue = 0
    let personal = 0
    for (const m of months) {
      revenue += kasseDays(m) * 100 + 1000
      personal += row(data, m).personal.total
    }
    expect(data.tiles.ratios.personal).toBe(pct(personal, revenue))
    expect(data.tiles.ratios.wareneinsatz).toBe(pct(6000, revenue))
    expect(data.tiles.status).toEqual(
      kz.judge(data.tiles.ratios, kz.DEFAULTS.benchmarks)
    )
  })

  it('ohne Öffnungskalender ist kein Monat vollständig - keine Kacheln', () => {
    const data = build({ calendarConfig: null })
    expect(data.months.every((m) => !m.complete)).toBe(true)
    expect(data.tiles).toBeNull()
    expect(row(data, '2025-10').flags.map((f) => f.key)).toContain(
      'kasse_unchecked'
    )
  })

  it('Hinweise und Annahmen kommen vom Server', () => {
    const data = build()
    expect(data.notes[0]).toEqual({
      key: 'basis',
      severity: 'info',
      text: kz.FOOTNOTE,
    })
    expect(kz.FOOTNOTE).toBe(
      'Aus Bankzahlungen und Kassenberichten, nach Zahltag, nicht nach Buchhaltung. Barlöhne (Minijobs/Aushilfen), Barkäufe und kalkulatorischer Unternehmerlohn fehlen. Genau wird es mit BWA/Lohnjournal vom Steuerberater.'
    )
    expect(data.notes.find((n) => n.key === 'vat').text).toContain(
      'Verpackung ÷ 1,19 (19 %)'
    )
    expect(data).toMatchObject({
      today: TODAY,
      rolling_window: 3,
      config_source: 'default',
      bank_period: PERIOD,
      vat: kz.DEFAULTS.vat,
    })
  })

  it('übernimmt Richtwerte und Sätze aus der Config', () => {
    const config = kz.parseConfig(
      JSON.stringify({
        vat: { verpackung: 7 },
        benchmarks: { personal: { reference: 40 } },
      })
    )
    const data = build({ config })
    expect(data.config_source).toBe('hq')
    expect(data.benchmarks.personal.reference).toBe(40)
    expect(row(data, '2025-10').verpackung.net).toBe(111.21)
  })

  it('ohne Zusammenfassung oder Stichtag: keine Daten', () => {
    expect(kz.buildKennzahlen(null, { today: TODAY }).status).toBe('no-data')
    expect(kz.buildKennzahlen(buildSummary(), {}).status).toBe('no-data')
  })
})
