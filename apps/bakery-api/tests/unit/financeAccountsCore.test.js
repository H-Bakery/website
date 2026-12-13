const {
  buildAccountsResponse,
  parseBalances,
} = require('../../src/services/finance-accounts.core')
const {
  syntheticBalances,
  syntheticBookings,
} = require('../fixtures/finance-accounts.synthetic')

const today = '2026-02-13'

function build({
  source = syntheticBalances(),
  rawTransactions = syntheticBookings(),
  year = '2026',
} = {}) {
  const { accounts } = parseBalances(JSON.stringify(source))
  return buildAccountsResponse({ accounts, rawTransactions, year, today }).data
}

describe('finance-accounts.core', () => {
  it('trennt Umbuchungen je Konto und saldiert sie über beide Konten', () => {
    const { accounts, total, current_month } = build()
    const sparkasse = accounts.find(({ key }) => key === 'ksk')
    const bank = accounts.find(({ key }) => key === 'bank1saar')
    expect(current_month).toBe('2026-02')
    expect(sparkasse).toMatchObject({
      label: 'Sparkasse',
      short: 'SPK',
      year_flow: {
        income: 100.1,
        expense: -20.23,
        transfers_in: 0,
        transfers_out: -50.2,
        net: 29.67,
      },
      month_flow: {
        income: 0,
        expense: -20.23,
        transfers_out: -50.2,
        net: -70.43,
      },
      transactions: 4,
      first_booking: '2025-12-30',
      last_booking: '2026-02-09',
      balance: -234.56,
      overdrawn: true,
      stale: true,
      checks: { ok: 2, mismatch_count: 1 },
    })
    expect(bank).toMatchObject({
      label: 'Bank 1 Saar',
      short: 'B1S',
      stale: false,
      month_flow: { income: 0, expense: 0, transfers_in: 50.2, net: 50.2 },
    })
    expect(total).toMatchObject({
      balance: 222.22,
      balance_reason: null,
      year_flow: {
        income: 100.1,
        expense: -20.23,
        transfers_in: 50.2,
        transfers_out: -50.2,
        net: 79.87,
      },
      month_flow: { net: -20.23 },
    })
  })

  it('übernimmt den letzten Punkt je Tag und Monatsende mit Lücken vor der Historie', () => {
    const { accounts } = build()
    const sparkasse = accounts.find(({ key }) => key === 'ksk')
    const bank = accounts.find(({ key }) => key === 'bank1saar')
    expect(sparkasse.daily[0]).toEqual({ date: '2026-01-01', balance: 1234.56 })
    expect(sparkasse.daily.at(-1)).toEqual({ date: today, balance: -234.56 })
    expect(sparkasse.months).toMatchObject([
      { month: '2026-01', balance: 1334.66, income: 100.1 },
      { month: '2026-02', balance: -234.56, expense: -20.23 },
    ])
    expect(
      bank.daily.find(({ date }) => date === '2026-02-07').balance
    ).toBeNull()
    expect(bank.months[0]).toEqual({
      month: '2026-01',
      balance: null,
      income: null,
      expense: null,
    })
  })

  it('zeigt für Vorjahre zwölf Monate und keine laufenden Monatssummen', () => {
    const { current_month, accounts, total, years } = build({ year: '2025' })
    const sparkasse = accounts.find(({ key }) => key === 'ksk')
    expect(current_month).toBeNull()
    expect(years).toEqual(['2026', '2025'])
    expect(total.month_flow).toBeNull()
    expect(sparkasse.month_flow).toBeNull()
    expect(sparkasse.year_flow.income).toBe(1234.56)
    expect(sparkasse.months).toHaveLength(12)
    expect(sparkasse.months.at(-2).balance).toBeNull()
    expect(sparkasse.months.at(-1)).toMatchObject({
      month: '2025-12',
      balance: 1234.56,
    })
  })

  it('vereinigt Konten aus beiden Quellen und schätzt keinen fehlenden Stand', () => {
    const source = syntheticBalances()
    delete source.accounts.bank1saar
    const rawTransactions = syntheticBookings().filter((tx) =>
      tx.source.startsWith('bank1saar/')
    )
    const { accounts, total } = build({ source, rawTransactions })
    expect(accounts).toMatchObject([
      {
        key: 'bank1saar',
        transactions: 1,
        balance: null,
        as_of: null,
        stale: true,
        checks: null,
      },
      { key: 'ksk', balance: -234.56, year_flow: null, month_flow: null },
    ])
    expect(total.balance).toBeNull()
    expect(total.balance_reason).toMatch(/kein Kontostand gemeldet/)
    expect(total.month_flow.transfers_in).toBe(50.2)
  })

  it('behandelt null als nicht gemeldet und null beim Datum als veraltet', () => {
    const source = syntheticBalances()
    source.accounts.ksk.balance = 0
    source.accounts.ksk.as_of = null
    source.accounts.bank1saar.balance = null
    source.accounts.bank1saar.as_of = null
    source.accounts.bank1saar.history = []
    const { accounts, total } = build({ source, rawTransactions: [] })
    expect(accounts).toMatchObject([
      { key: 'bank1saar', balance: null, overdrawn: false, stale: true },
      { key: 'ksk', balance: 0, overdrawn: false, stale: true },
    ])
    expect(total).toMatchObject({
      balance: null,
      year_flow: null,
      month_flow: null,
    })
  })

  it.each([
    '{',
    '{"schema_version":2,"accounts":{}}',
    '{"schema_version":1,"accounts":[]}',
    '{"schema_version":1,"accounts":{"ksk":{"balance":"offen"}}}',
  ])('meldet einen ungültigen Export als no-data (%s)', (text) => {
    expect(parseBalances(text)).toMatchObject({
      status: 'no-data',
      reason: expect.any(String),
    })
  })

  it('verwirft Mismatch-Einträge ohne Datum', () => {
    const source = syntheticBalances()
    source.accounts.bank1saar.checks.mismatches = [null, {}, false]
    expect(parseBalances(JSON.stringify(source)).status).toBe('no-data')
  })

  it('nimmt keine IBAN-artigen Schlüssel an', () => {
    const source = syntheticBalances()
    source.accounts.de00123456780000000000 = source.accounts.bank1saar
    expect(parseBalances(JSON.stringify(source)).status).toBe('no-data')
  })
})
