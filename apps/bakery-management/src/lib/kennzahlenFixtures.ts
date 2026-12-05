/**
 * Synthetische Antworten von `GET /api/finance/kennzahlen` für Tests. Alle
 * Zahlen sind erfunden und rund (Netto-Umsatz 10.000 €, Personal 4.000 €,
 * Wareneinsatz 2.800 €) - nie einen echten Monat hineinkopieren.
 */
import type { KennzahlenMonth, KennzahlenResponse } from './kennzahlenTypes'

const MONTH_NAMES = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
]

function label(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`
}

function completeMonth(
  month: string,
  rolling: KennzahlenMonth['rolling'] = null
): KennzahlenMonth {
  return {
    month,
    label: label(month),
    complete: true,
    flags: [],
    bank_coverage: 'complete',
    kasse: {
      gross: 9630,
      net: 9000,
      report_days: 26,
      open_days: 26,
      estimated_days: 0,
    },
    revenue: { kasse_net: 9000, rechnung_net: 1000, net: 10000 },
    personal: {
      total: 4000,
      detail: { loehne: 3000, sozialversicherung: 1000 },
    },
    wareneinsatz: { gross: 2996, net: 2800 },
    verpackung: { gross: 119, net: 100 },
    ware_personal: 6800,
    ratios: { personal: 40, wareneinsatz: 28, ware_personal: 68 },
    rolling,
  }
}

function missingMonth(month: string): KennzahlenMonth {
  return {
    month,
    label: label(month),
    complete: false,
    flags: [
      { key: 'bank_missing', text: 'keine Bankdaten' },
      { key: 'kasse_missing', text: 'keine Kassenberichte' },
    ],
    bank_coverage: 'missing',
    kasse: null,
    revenue: null,
    personal: null,
    wareneinsatz: null,
    verpackung: null,
    ware_personal: null,
    ratios: { personal: null, wareneinsatz: null, ware_personal: null },
    rolling: null,
  }
}

const BENCHMARKS: KennzahlenResponse['benchmarks'] = {
  personal: { reference: 45, source: 'Innungs-Betriebsvergleich 2023: 45,3 %' },
  wareneinsatz: {
    from: 24,
    to: 30,
    warn_above: 32,
    source: 'Richtsatz-Korridor BMF 24–30 %',
  },
  ware_personal: { max: 65, source: 'Faustregel: höchstens 65 %' },
}

const NOTES: KennzahlenResponse['notes'] = [
  {
    key: 'basis',
    severity: 'info',
    text: 'Aus Bankzahlungen und Kassenberichten, nach Zahltag, nicht nach Buchhaltung. Barlöhne (Minijobs/Aushilfen), Barkäufe und kalkulatorischer Unternehmerlohn fehlen. Genau wird es mit BWA/Lohnjournal vom Steuerberater.',
  },
  {
    key: 'vat',
    severity: 'info',
    text: 'Netto gerechnet: Kasse mit der Umsatzsteuer aus dem Kassenabschluss, Rechnungsumsatz ÷ 1,07, Wareneinsatz ÷ 1,07 (7 %), Verpackung ÷ 1,19 (19 %), Personal ohne Umsatzsteuer. Die Bank kennt nur Bruttobeträge - die Sätze sind eine Annahme.',
  },
  {
    key: 'rolling',
    severity: 'info',
    text: 'Die Lohnsteuer wird quartalsweise gezahlt und steht im Monat der Zahlung - einzelne Monate springen deshalb.',
  },
]

/** Zwölf Monate bis Mai 2026: drei ohne Daten, Februar unvollständig, Mai läuft. */
export function kennzahlenFixture(): KennzahlenResponse {
  const rolling = { personal: 40, wareneinsatz: 28, ware_personal: 68 }
  const months: KennzahlenMonth[] = [
    missingMonth('2025-06'),
    missingMonth('2025-07'),
    missingMonth('2025-08'),
    completeMonth('2025-09'),
    completeMonth('2025-10'),
    completeMonth('2025-11', rolling),
    completeMonth('2025-12', rolling),
    completeMonth('2026-01', rolling),
    {
      ...completeMonth('2026-02'),
      complete: false,
      flags: [
        {
          key: 'kasse_incomplete',
          text: 'Kasse unvollständig: 8 von 24 Öffnungstagen',
        },
      ],
      ratios: { personal: 50, wareneinsatz: 35, ware_personal: 85 },
    },
    completeMonth('2026-03'),
    completeMonth('2026-04'),
    {
      ...completeMonth('2026-05'),
      complete: false,
      bank_coverage: 'partial',
      flags: [
        {
          key: 'running',
          text: 'Monat läuft noch: bisher 8 von 8 Öffnungstagen',
        },
      ],
    },
  ]
  return {
    today: '2026-05-11',
    months,
    tiles: {
      months: ['2026-01', '2026-03', '2026-04'],
      from: '2026-01',
      to: '2026-04',
      complete_window: true,
      ratios: { personal: 40, wareneinsatz: 33, ware_personal: 73 },
      status: {
        personal: 'at_or_below',
        wareneinsatz: 'warning',
        ware_personal: 'above',
      },
    },
    rolling_window: 3,
    benchmarks: BENCHMARKS,
    vat: { wareneinsatz: 7, verpackung: 19, rechnung: 7, kasse_fallback: 7 },
    config_source: 'default',
    bank_period: { from: '2025-09-01', to: '2026-05-10' },
    notes: NOTES,
  }
}

/** Noch kein vollständiger Monat: keine Kacheln. */
export function kennzahlenWithoutTilesFixture(): KennzahlenResponse {
  const base = kennzahlenFixture()
  return {
    ...base,
    months: base.months.map((m) => ({ ...m, complete: false, rolling: null })),
    tiles: null,
  }
}
