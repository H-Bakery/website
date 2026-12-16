const core = require('../../src/services/partner-portal.core')

describe('partner-portal.core', () => {
  const ctx = {
    lookup: (id) =>
      id === 'weck' ? { id, name: 'Weck', price: 0.5, available: true } : null,
    earliest: () => ({ date: '2030-01-02', message: 'zu früh' }),
    isClosed: (date) => (date === '2030-01-07' ? { message: 'Ruhetag' } : null),
    lastDate: '2031-01-01',
  }
  const order = (extra = {}) => ({
    pickupDate: '2030-01-03',
    items: [{ productId: 'weck', quantity: 4 }],
    ...extra,
  })

  it('normalisiert Logins', () => {
    expect(core.normalizeLogin(' Test@Example.test ')).toBe('test@example.test')
    expect(core.normalizeLogin('a b')).toBeNull()
    expect(core.normalizeLogin('')).toBeNull()
  })

  it('rechnet die Summe aus dem Katalog in Cent und führt gleiche Produkte zusammen', () => {
    const r = core.validateOrder(
      order({
        items: [
          { productId: 'weck', quantity: 4 },
          { productId: 'weck', quantity: 6, unitPrice: 0 },
        ],
      }),
      ctx
    )
    expect(r.ok).toBe(true)
    expect(r.value.items).toEqual([
      { productId: 'weck', name: 'Weck', unitPrice: 0.5, quantity: 10 },
    ])
    expect(r.value.totalCents).toBe(500)
  })

  it.each([
    [{ items: [] }, 'items_required'],
    [{ items: [{ productId: 'weck', quantity: 1.5 }] }, 'invalid_quantity'],
    [{ items: [{ productId: 'nix', quantity: 1 }] }, 'product_unavailable'],
    [{ pickupDate: '2030-02-30' }, 'invalid_pickup_date'],
    [{ pickupDate: '2030-01-01' }, 'lead_time'],
    [{ pickupDate: '2032-01-01' }, 'too_far_ahead'],
    [{ pickupDate: '2030-01-07' }, 'closed_day'],
    [{ pickupTime: '25:00' }, 'invalid_pickup_time'],
    [{ requestId: 'x' }, 'invalid_request_id'],
  ])('lehnt %j ab (%s)', (extra, code) => {
    const r = core.validateOrder(order(extra), ctx)
    expect(r.ok).toBe(false)
    expect(r.error).toBe(code)
    expect(r.message).toMatch(/\S/)
  })

  it('prüft Geschäftskunden', () => {
    expect(core.validateKunde({}, null).error).toBe('name_required')
    expect(
      core.validateKunde({ name: 'A', art: 'verein', partnerId: 3 }, null).error
    ).toBe('partner_needs_backschrank')
    const ok = core.validateKunde(
      { name: ' Verein ', art: 'verein', email: 'a@example.test' },
      null
    )
    expect(ok.ok).toBe(true)
    expect(ok.value.name).toBe('Verein')
    expect(core.validateKunde({ name: 'A', email: 'kaputt' }, null).error).toBe(
      'invalid_email'
    )
  })

  it('fasst Tageszahlen je Woche zusammen (Montag als Wochenanfang)', () => {
    const weeks = core.groupDaysByWeek([
      {
        businessDate: '2026-03-02',
        deliveredQty: 5,
        soldQty: 3,
        returnedQty: 2,
        revenue: 7.5,
        isOpen: false,
        isComplete: true,
      },
      {
        businessDate: '2026-03-08',
        deliveredQty: 1,
        soldQty: 1,
        returnedQty: 0,
        revenue: 2.5,
        isOpen: false,
        isComplete: true,
      },
      {
        businessDate: '2026-03-09',
        deliveredQty: 4,
        soldQty: 0,
        returnedQty: 0,
        revenue: 0,
        isOpen: true,
        isComplete: true,
      },
    ])
    expect(weeks.map((w) => w.weekStart)).toEqual(['2026-03-09', '2026-03-02'])
    expect(weeks[1]).toMatchObject({
      deliveredQty: 6,
      soldQty: 4,
      revenue: 10,
      isProvisional: false,
    })
    expect(weeks[0].isProvisional).toBe(true)
  })
})
