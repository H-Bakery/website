/**
 * Synthetische Daten für die Kennzahlen (`kennzahlen.core.js`, TASK-086).
 * Alle Zahlen sind erfunden und so gewählt, dass die Erwartungen im Kopf
 * nachrechenbar sind:
 *
 *   Kassentag:   107,00 € brutto, davon 7,00 € USt → 100,00 € netto
 *   Rechnung:    1.070 € brutto → 1.000 € netto (÷ 1,07)
 *   Personal:    Löhne −3.000, SV −1.000, BG −100 je Monat;
 *                Lohnsteuer −600 im Quartalsmonat (Jan, Apr, Jul, Okt)
 *   Wareneinsatz Mehl −1.070, Sonstige −1.070 → 2.000 € netto (÷ 1,07)
 *   Verpackung   −119 → 100 € netto (÷ 1,19)
 *
 * Stichtag 2026-05-11, Bankdaten 01.09.2025 bis 10.05.2026:
 *   2025-06/07  keine Bank, keine Kasse
 *   2025-08     Kasse vollständig, keine Bank
 *   2025-09 …   vollständig, außer:
 *   2025-11     SV-Erstattung: SV +500 (Saldo positiv)
 *   2026-02     Kasse nur an 8 Öffnungstagen
 *   2026-03     ein Öffnungstag ohne Bericht (Di 10.03.) - zählt mit Hinweis
 *   2026-05     läuft noch
 */

'use strict'

const {
  calendarConfig,
  openDates,
  datesOf,
} = require('./finance-report.synthetic')

const TODAY = '2026-05-11'
const PERIOD = { from: '2025-09-01', to: '2026-05-10' }
const CONFIG = calendarConfig()

function bucket(amount, subcategories = {}) {
  const values = Object.values(subcategories)
  const income = values.filter((v) => v > 0).reduce((s, v) => s + v, 0)
  const expense = values.filter((v) => v < 0).reduce((s, v) => s + v, 0)
  return {
    amount,
    count: Math.max(values.length, 1),
    income: values.length ? income : Math.max(amount, 0),
    expense: values.length ? expense : Math.min(amount, 0),
    subcategories,
  }
}

/** Ein Öffnungstag im März ohne Bericht (Di 10.03.2026): zählt mit Hinweis. */
const MARCH_GAP = '2026-03-10'

const QUARTER_MONTHS = new Set(['01', '04', '07', '10'])

function bankMonth(month) {
  const sv = month === '2025-11' ? 500 : -1000
  const personal = {
    loehne: -3000,
    sozialversicherung: sv,
    berufsgenossenschaft: -100,
  }
  const personalSum = Object.values(personal).reduce((s, v) => s + v, 0)
  const categories = {
    umsatz: bucket(1070 + 2000, { bar: 1500, karte: 500, rechnung: 1070 }),
    personal: bucket(personalSum, personal),
    wareneinsatz: bucket(-2140, { mehl: -1070, sonstige: -1070 }),
    verpackung: bucket(-119, { verpackung: -119 }),
    energie: bucket(-500, { strom: -500 }),
  }
  if (QUARTER_MONTHS.has(month.slice(5, 7))) {
    categories.steuern = bucket(-600 - 300, {
      lohnsteuer: -600,
      umsatzsteuer: -300,
    })
  }
  return { month, transactions: 10, categories }
}

const BANK_MONTHS = [
  '2025-09',
  '2025-10',
  '2025-11',
  '2025-12',
  '2026-01',
  '2026-02',
  '2026-03',
  '2026-04',
  '2026-05',
]

/** Bereinigte Zusammenfassung in der Form von `finance.sanitizeSummary`. */
function buildSummary({ period = PERIOD, months = BANK_MONTHS } = {}) {
  return {
    generated_at: '2026-05-11T07:00:00+02:00',
    schema_version: 1,
    period,
    months: months.map(bankMonth),
  }
}

/**
 * Ein Tagesfile wie in `converted/`: ein Bar-Bon über 107 €, im
 * Kassenabschluss 7 € USt (1,90 € zu 19 %, 5,10 € zu 7 %). `vat: false`
 * lässt die Aufteilung weg (wie in alten Exporten).
 */
function reportFile(date, { vat = true } = {}) {
  return {
    date,
    register_id: '4711',
    report_number: 1,
    company: 'Testbäckerei',
    transactions: [
      {
        id: `B-${date}`,
        timestamp: `${date}T09:00:00+01:00`,
        type: 'sale',
        user: 'Kasse',
        payment: 'Bar',
        total: 107,
        items: [
          {
            product: 'Testbrot',
            product_id: '101',
            quantity: 1,
            price: 107,
            total: 107,
          },
        ],
      },
    ],
    daily_summary: {
      total_revenue: 107,
      cash_revenue: 107,
      transaction_count: 1,
      ...(vat ? { vat_totals: { '19%': 1.9, '7%': 5.1, '0%': 0 } } : {}),
    },
  }
}

/** Kassentage `[date, { vat }]` des Szenarios oben. */
function reportDays() {
  const out = []
  const months = ['2025-08', ...BANK_MONTHS]
  for (const month of months) {
    let dates = openDates(CONFIG, month)
    if (month === '2026-02') dates = dates.slice(0, 8)
    if (month === '2026-03') dates = dates.filter((d) => d !== MARCH_GAP)
    if (month === '2026-05') dates = dates.filter((d) => d < TODAY)
    for (const date of dates) {
      out.push([date, { vat: date !== '2025-10-07' }])
    }
  }
  return out
}

module.exports = {
  TODAY,
  PERIOD,
  CONFIG,
  MARCH_GAP,
  buildSummary,
  bankMonth,
  reportFile,
  reportDays,
  openDates,
  datesOf,
}
