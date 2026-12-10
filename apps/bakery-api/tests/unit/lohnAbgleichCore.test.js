const {
  assignWagePayments,
  monthsForReconciliation,
  reconcileMonth,
  svWindow,
  taxPeriod,
} = require('../../src/services/lohn-abgleich.core')
const { STATEMENT_FIELDS } = require('../../src/services/lohn-abrechnung.core')
const {
  monthPayroll,
  monthPayrollOverview,
} = require('../../src/services/lohn-monat.core')
const { monthOf } = require('../../src/services/vacation.core')
const {
  buildSyntheticPayrollMonths,
} = require('../fixtures/finance-transactions.synthetic')

const files = buildSyntheticPayrollMonths()
const id = (suffix) => `071000000000${suffix}`
const month = '2026-01'
const today = '2026-10-12'
const transactions = Object.values(files).flatMap((file) => file.transactions)
const people = [
  { id: 1, displayName: 'Vera Beispiel' },
  { id: 2, displayName: 'Bernd Muster' },
  { id: 3, displayName: 'Mia Test' },
  { id: 4, displayName: 'Theo Probe' },
]
const payeeLinks = [{ counterpartyKey: 'beispiel vera', employeeId: 1 }]
const full = (payoutCents, plannedMinutes = 60) => ({
  payoutCents,
  grossCents: payoutCents,
  hours: { plannedMinutes },
  sv: {},
  surcharges: { taxFreeCents: 0 },
})
const statement = (employeeId, month, fields) => ({
  ...Object.fromEntries(STATEMENT_FIELDS.map(({ name }) => [name, 0])),
  employeeId,
  month,
  ...fields,
})
const base = {
  month,
  today,
  transactions,
  payeeLinks,
  assignments: [],
  cashPayouts: [],
  clearings: [],
  employees: people,
  bankMonths: new Set(Object.keys(files)),
  statements: [],
}
const estimate = (month, rows = []) => ({
  month,
  rows,
  totals: monthPayrollOverview(rows),
})

function run(overrides) {
  const settings = { ...base, ...overrides }
  return reconcileMonth({
    ...settings,
    estimates: monthsForReconciliation(settings).map((month) =>
      estimate(month, settings.rows?.[month] ?? [])
    ),
  })
}

it('addiert Abschlag und Rest vom 3., zeigt den falschen Zweckmonat und nutzt Einzelzuordnung vor Gegenseite', () => {
  const result = run({
    assignments: [{ transactionId: id('0015'), employeeId: 1, month }],
    rows: { [month]: [{ employeeId: 1, full: full(100000) }] },
    statements: [
      statement(1, month, { payoutCents: 102401, netCents: 105000 }),
    ],
  })
  const vera = result.rows.find((row) => row.employeeId === 1)
  expect(vera.transferredCents).toBe(102401)
  expect(vera.payments.map((payment) => payment.id)).toEqual([
    id('0001'),
    id('0009'),
    id('0015'),
  ])
  expect(vera.payments[0]).toMatchObject({ month, purposeMonth: '2026-02' })
  expect(vera.payments[2]).toMatchObject({
    month,
    manual: true,
    automaticMonth: '2026-09',
  })
  expect(vera.planDifference).toEqual({ cents: 2401, flagged: true })
  expect(vera.bankDifference).toEqual({ cents: 0, flagged: false })
  expect(result.unassigned).toEqual([
    expect.objectContaining({
      id: id('0007'),
      employeeId: null,
      suggestedEmployeeId: 2,
    }),
  ])
  const [moved] = assignWagePayments({
    transactions: [files['2026-01'].transactions[0]],
    payeeLinks,
    assignments: [
      { transactionId: id('0001'), employeeId: 2, month: '2025-12' },
    ],
  })
  expect(moved).toMatchObject({ employeeId: 2, month: '2025-12', manual: true })
})

it('zeigt andere Auszahlung, fehlende Auszahlung und Zahlungen ohne geplante Stunden', () => {
  const result = run({
    cashPayouts: [
      { employeeId: 3, month, amountCents: 35500 },
      { employeeId: 1, month, amountCents: 101 },
    ],
    rows: {
      [month]: [3, 4].map((employeeId) => ({ employeeId, full: full(34000) })),
    },
    statements: [
      statement(1, month, { payoutCents: 100001 }),
      statement(3, month, { payoutCents: 35400 }),
      statement(4, month, { payoutCents: 35500 }),
    ],
  })
  expect(result.rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        employeeId: 3,
        transferredCents: null,
        cashCents: 35500,
        actualCents: 35500,
        bankDifference: { cents: 100, flagged: true },
      }),
      expect.objectContaining({
        employeeId: 4,
        actualCents: null,
        planDifference: null,
        bankDifference: null,
        hints: ['no-payment'],
      }),
      expect.objectContaining({
        employeeId: 1,
        actualCents: 100101,
        hints: ['unplanned-payment'],
      }),
    ])
  )
})

it('vergleicht vier SV-Abbuchungen, führt eine U1-Gutschrift separat und erkennt den Ausgleich im Folgemonat', () => {
  expect(svWindow(month)).toEqual({
    from: '2026-01-23',
    to: '2026-02-02',
    dueOn: '2026-01-28',
  })
  const result = run({
    statements: [
      statement(1, month, {
        employerTotalCents: 29000,
        kvAgCents: 600,
        kvAnCents: 2000,
        payoutCents: 100000,
      }),
      statement(1, '2026-02', { employerTotalCents: 28000, kvAnCents: 3000 }),
    ],
  })
  expect(result.sv).toMatchObject({
    statementCents: 31000,
    actualCents: 30000,
    refundsCents: 2701,
    bankDifference: { cents: -1000, flagged: true },
    compensatedWith: ['2026-02'],
  })
  expect(svWindow('2026-12').dueOn).toBe('2026-12-28')
})

it('summiert die Lohnsteuer aus dem Quartal und zeigt die BG als Jahres-Ist', () => {
  const statements = ['2026-01', '2026-02', '2026-03'].map((month) =>
    statement(1, month, {
      lohnsteuerCents: 3700,
      soliCents: 100,
      kirchensteuerCents: 200,
    })
  )
  expect(run({ statements }).tax).toMatchObject({
    dueOn: '2026-04-10',
    period: month,
    end: '2026-03',
    statementCents: 12000,
    actualCents: 12000,
    bankDifference: { cents: 0, flagged: false },
  })
  expect(run({ statements, today: '2026-04-08' }).tax).toMatchObject({
    actualCents: null,
    bankDifference: null,
    hints: ['not-due'],
  })
  expect(taxPeriod('2026-02', 'monatlich').dueOn).toBe('2026-03-10')
  expect(taxPeriod('2026-02', 'jaehrlich').dueOn).toBe('2027-01-10')
  const annual = run({ month: undefined, year: 2026, statements })
  expect(annual.bg).toEqual({
    planCents: null,
    actualCents: 17300,
    bankMonths: 5,
  })
  expect(annual.tax.map((entry) => entry.dueOn)).toEqual([
    '2026-04-10',
    '2026-07-10',
    '2026-10-10',
    '2027-01-10',
  ])
  expect(annual.payouts.actual).toEqual({
    cents: 102401,
    monthsWithAmounts: 2,
    complete: false,
  })
})

it('behandelt fehlende Bankdateien und offene Abrechnungsposten als Lücken', () => {
  const result = run({
    month: '2026-06',
    rows: { '2026-06': [{ employeeId: 3, full: full(55000) }] },
    statements: [{ employeeId: 3, month: '2026-06', netCents: 57000 }],
  })
  expect(result.rows[0]).toMatchObject({
    statementCents: null,
    bankDifference: null,
    actualCents: null,
    hints: ['open-statement', 'no-bank-data', 'no-payment'],
  })
  expect(result.sv).toMatchObject({
    statementCents: null,
    actualCents: null,
    bankDifference: null,
  })
  expect(result.tax.statementCents).toBeNull()
})

it('meldet fehlende oder unvollständige Monatsdateien und lässt Vergleiche mit Ist offen', () => {
  const options = {
    statements: [statement(1, month, { payoutCents: 101400 })],
    transactions,
  }
  expect(run({ ...options, bankMonths: new Set(['2026-02']) })).toMatchObject({
    bankStatus: 'no-bank-data',
    rows: [
      expect.objectContaining({
        transferredCents: 100000,
        bankDifference: null,
      }),
    ],
    sv: { planCents: null },
  })
  expect(run({ ...options, bankMonths: new Set(['2026-01']) }).bankStatus).toBe(
    'partial-bank-data'
  )
})

it('warnt erst bei regelmäßiger Überschreitung der Netto-Grenze im Minijob', () => {
  const months = ['2026-01', '2026-02', '2026-03']
  const profile = {
    validFrom: '2026-01-01',
    rvExemptMinijob: false,
    minijobFlatTax: true,
  }
  const mia = {
    ...people[2],
    entryDate: '2026-01-01',
    contracts: [
      {
        validFrom: '2026-01-01',
        employmentType: 'minijob',
        weeklyHours: 8,
        hourlyWageCents: 1400,
      },
    ],
    taxProfiles: [profile],
  }
  const rows = Object.fromEntries(
    months.map((month) => [
      month,
      [
        {
          employeeId: mia.id,
          ...monthPayroll({
            employee: mia,
            month: monthOf(`${month}-01`),
            today,
            taxProfiles: [profile],
            shifts: [
              {
                employeeId: mia.id,
                date: `${month}-12`,
                startTime: '08:00',
                endTime: '16:00',
                breakMinutes: 30,
              },
            ],
            absences: [],
          }),
        },
      ],
    ])
  )
  const cashPayouts = months.map((month) => ({
    employeeId: mia.id,
    month,
    amountCents: 59800,
  }))
  const options = { month: '2026-03', employees: [mia], rows, cashPayouts }
  expect(run(options).rows[0].hints).toContain('employment-mismatch')
  expect(
    run({ ...options, cashPayouts: cashPayouts.slice(1) }).rows[0].hints
  ).not.toContain('employment-mismatch')
})
