/**
 * Regeln der Kundenkarte (TASK-105): eigener SHA-256/HMAC gegen Node-`crypto`,
 * HOTP gegen den Testvektor aus RFC 4226 (mit SHA-256 neu gerechnet),
 * Prüfcode-Fenster, QR-Inhalt, Stand, Tageslimit, Gültigkeit, Formulare.
 */
const crypto = require('crypto')

const core = require('../../src/services/kundenkarte.core')

const key = Uint8Array.from(Buffer.from('12345678901234567890123456789012'))
const keyB64 = core.bytesToBase64url(key)

describe('SHA-256 und HMAC ohne crypto-Modul', () => {
  it.each([0, 1, 3, 55, 56, 63, 64, 65, 200])(
    'gleicht Node für %i Bytes',
    (length) => {
      const data = crypto.randomBytes(length)
      expect(Buffer.from(core.sha256(data)).toString('hex')).toBe(
        crypto.createHash('sha256').update(data).digest('hex')
      )
      const k = crypto.randomBytes(length % 2 ? 80 : 32)
      expect(Buffer.from(core.hmacSha256(k, data)).toString('hex')).toBe(
        crypto.createHmac('sha256', k).update(data).digest('hex')
      )
    }
  )

  it('Base64url hin und zurück', () => {
    for (const n of [0, 1, 2, 3, 31, 32, 33]) {
      const bytes = crypto.randomBytes(n)
      const text = core.bytesToBase64url(bytes)
      expect(text).toBe(bytes.toString('base64url'))
      expect(Buffer.from(core.base64urlToBytes(text))).toEqual(bytes)
    }
    expect(core.base64urlToBytes('a+b')).toBeNull()
    expect(core.base64urlToBytes('abcde')).toBeNull()
  })
})

describe('Prüfcode', () => {
  it('ist HOTP mit SHA-256 (RFC 4226, dynamische Kürzung)', () => {
    // Gegenrechnung mit Node
    for (const counter of [0, 1, 59, 29_000_000]) {
      const msg = Buffer.alloc(8)
      msg.writeBigUInt64BE(BigInt(counter))
      const d = crypto.createHmac('sha256', key).update(msg).digest()
      const o = d[d.length - 1] & 0x0f
      const bin = d.readUInt32BE(o) & 0x7fffffff
      expect(core.hotp(key, counter)).toBe(
        String(bin % 1_000_000).padStart(6, '0')
      )
    }
  })

  it('wechselt jede Minute und gilt eine Minute davor/danach (±1, Review #274)', () => {
    const t = Date.UTC(2026, 11, 16, 9, 30, 10)
    const code = core.currentCode(keyB64, t)
    expect(code).toMatch(/^\d{6}$/)
    expect(core.CODE_WINDOW).toBe(1)
    expect(core.currentCode(keyB64, t + 40_000)).toBe(code)
    expect(core.verifyCode(key, code, t)).toBe(true)
    expect(core.verifyCode(key, code, t + 60_000)).toBe(true)
    expect(core.verifyCode(key, code, t - 60_000)).toBe(true)
    expect(core.verifyCode(key, code, t + 2 * 60_000)).toBe(false)
    expect(core.verifyCode(key, code, t - 2 * 60_000)).toBe(false)
  })

  it('lehnt fremde Schlüssel und Unsinn ab', () => {
    const t = Date.UTC(2026, 11, 16, 9, 30)
    const other = crypto.randomBytes(32)
    expect(core.verifyCode(other, core.currentCode(keyB64, t), t)).toBe(false)
    expect(core.verifyCode(key, '12345', t)).toBe(false)
    expect(core.verifyCode(key, 'abcdef', t)).toBe(false)
    expect(core.verifyCode(new Uint8Array(4), '123456', t)).toBe(false)
    expect(core.currentCode('kurz', t)).toBeNull()
  })

  it('zählt die Sekunden bis zum nächsten Code', () => {
    expect(core.secondsUntilNextCode(Date.UTC(2026, 0, 1, 0, 0, 10))).toBe(50)
    expect(core.secondsUntilNextCode(Date.UTC(2026, 0, 1, 0, 0, 0))).toBe(60)
  })
})

describe('Kartennummer und QR', () => {
  it('normalisiert und formatiert', () => {
    expect(core.normalizeCardNumber('k7q4-m2')).toBe('K7Q4M2')
    expect(core.normalizeCardNumber(' K7Q4 M2 ')).toBe('K7Q4M2')
    expect(core.normalizeCardNumber('K7Q4M0')).toBeNull() // 0 gibt es nicht
    expect(core.normalizeCardNumber('K7Q4M')).toBeNull()
    expect(core.formatCardNumber('K7Q4M2')).toBe('K7Q4-M2')
    expect(core.cardNumberFromBytes([0, 1, 31, 32, 255, 7])).toBe('AB9A9H')
  })

  it('baut und liest den QR-Inhalt', () => {
    expect(core.buildQrPayload('K7Q4-M2', '048213')).toBe('HK1:K7Q4M2:048213')
    expect(core.buildQrPayload('K7Q4M2', '048213', 12)).toBe(
      'HK1:K7Q4M2:048213:G12'
    )
    expect(core.parseQrPayload('hk1:k7q4m2:048213\n')).toEqual({
      ok: true,
      cardNumber: 'K7Q4M2',
      code: '048213',
      gutscheinId: null,
    })
    expect(core.parseQrPayload('HK1:K7Q4M2:048213:G12').gutscheinId).toBe(12)
    for (const bad of [
      'K7Q4M2',
      'HK1:K7Q4M2',
      'HK2:K7Q4M2:048213',
      'HK1:K7Q4M2:04821',
      'HK1:K7Q4M2:048213:X1',
      'HK1:K7Q4M2:048213:G0',
      'https://example.test/?k=K7Q4M2',
      'x'.repeat(100),
    ]) {
      expect(core.parseQrPayload(bad).ok).toBe(false)
    }
  })
})

describe('Buchungen', () => {
  const day = (iso) => iso.slice(0, 10)
  const bookings = [
    { art: 'stempel', anzahl: 2, createdAt: '2026-12-15T08:00:00Z' },
    { art: 'stempel', anzahl: 1, createdAt: '2026-12-16T08:00:00Z' },
    {
      art: 'stempel',
      anzahl: 1,
      createdAt: '2026-12-16T08:05:00Z',
      storniertAt: '2026-12-16T08:05:30Z',
    },
  ]

  it('rechnet den Stand ohne Stornos, Prämie zieht ab', () => {
    expect(core.cardBalance(bookings)).toBe(3)
    expect(
      core.cardBalance([
        ...bookings,
        { art: 'praemie', anzahl: -3, createdAt: '2026-12-16T09:00:00Z' },
      ])
    ).toBe(0)
  })

  it('schneidet den Stand nicht bei 0 ab (Review #274)', () => {
    expect(
      core.cardBalance([
        { art: 'stempel', anzahl: 2 },
        { art: 'praemie', anzahl: -3 },
      ])
    ).toBe(-1)
  })

  it('zählt Stempel des Tages und begrenzt', () => {
    expect(core.stampsOnDay(bookings, '2026-12-16', day)).toBe(1)
    const rule = { stempelZiel: 10, tageslimit: 2 }
    expect(core.stampsAllowedNow(rule, 3, 1)).toBe(1)
    expect(core.stampsAllowedNow(rule, 3, 2)).toBe(0)
    expect(core.stampsAllowedNow(rule, 9, 0)).toBe(1) // nicht über das Feld
    expect(core.stampsAllowedNow(rule, 10, 0)).toBe(0)
  })

  it('prüft die Gültigkeit eines Gutscheins am Tag', () => {
    const v = {
      aktiv: true,
      gueltigVon: '2026-12-10',
      gueltigBis: '2026-12-20',
    }
    expect(core.voucherValidOn(v, '2026-12-10').ok).toBe(true)
    expect(core.voucherValidOn(v, '2026-12-20').ok).toBe(true)
    expect(core.voucherValidOn(v, '2026-12-21')).toEqual({
      ok: false,
      grund: 'abgelaufen',
    })
    expect(core.voucherValidOn(v, '2026-12-09').grund).toBe('noch_nicht')
    expect(
      core.voucherValidOn({ ...v, aktiv: false }, '2026-12-15').grund
    ).toBe('inaktiv')
  })
})

describe('Formulare des Inhabers', () => {
  it('prüft eine Stempelregel', () => {
    const ok = core.validateRule({
      name: 'Tagesbrot-Karte',
      stempelZiel: 10,
      tageslimit: 2,
      praemie: 'Gratis-Tagesbrot',
      kassenHinweis: 'Tagesbrot buchen, dann 100 % Rabatt.',
    })
    expect(ok).toMatchObject({
      ok: true,
      value: { name: 'Tagesbrot-Karte', aktiv: true, beschreibung: null },
    })
    expect(core.validateRule({ name: '', stempelZiel: 10 }).ok).toBe(false)
    expect(
      core.validateRule({
        name: 'X',
        stempelZiel: 1,
        tageslimit: 1,
        praemie: 'P',
      }).ok
    ).toBe(false)
    expect(
      core.validateRule({
        name: 'X',
        stempelZiel: 5,
        tageslimit: 0,
        praemie: 'P',
      }).ok
    ).toBe(false)
  })

  it('prüft einen Gutschein: nur Rabatt, mit Ende', () => {
    const base = {
      titel: '10 % auf ein Brot',
      wert: '−10 %',
      gueltigBis: '2026-12-31',
    }
    expect(core.validateVoucher(base).ok).toBe(true)
    expect(core.validateVoucher({ ...base, wert: '5 €' }).ok).toBe(false)
    expect(core.validateVoucher({ ...base, gueltigBis: '' }).ok).toBe(false)
    expect(core.validateVoucher({ ...base, gueltigBis: '2026-02-30' }).ok).toBe(
      false
    )
    expect(
      core.validateVoucher({ ...base, gueltigVon: '2027-01-01' }).message
    ).toMatch(/nach/)
  })
})

describe('validateAppOrder', () => {
  const ctx = {
    products: [
      { id: 'kornbrot-500g', name: 'Kornbrot 500g', price: 2.5 },
      { id: 'musterweck', name: 'Musterweck', price: 0.4 },
    ],
    today: '2027-03-02', // Dienstag
    nowTime: '08:00',
    hoursOn: (date) =>
      new Date(`${date}T12:00:00Z`).getUTCDay() === 1
        ? null
        : { opens: '06:00', closes: '13:00' },
  }
  const base = {
    bestellId: 'abcdefgh12',
    positionen: [
      { produktId: 'kornbrot-500g', menge: 1 },
      { produktId: 'kornbrot-500g', menge: 2 },
      { produktId: 'musterweck', menge: 5 },
    ],
    abholtag: '2027-03-03',
    abholzeit: '09:00',
    name: '  Erika   Beispielfrau ',
    telefon: '+49 151 0000 0000',
    anmerkung: '',
  }
  it('fasst gleiche Artikel zusammen, rechnet die Summe, normalisiert die Nummer', () => {
    const r = core.validateAppOrder(base, ctx)
    expect(r.ok).toBe(true)
    expect(r.order.items).toEqual([
      {
        productId: 'kornbrot-500g',
        name: 'Kornbrot 500g',
        quantity: 3,
        price: 2.5,
      },
      { productId: 'musterweck', name: 'Musterweck', quantity: 5, price: 0.4 },
    ])
    expect(r.order.estimate).toBe(9.5)
    expect(r.order.phone).toBe('+4915100000000')
    expect(r.order.note).toBe(null)
  })
  it.each([
    [{ positionen: [] }, 'positionen'],
    [{ positionen: [{ produktId: 'x', menge: 1 }] }, 'positionen'],
    [{ positionen: [{ produktId: 'musterweck', menge: 1.5 }] }, 'positionen'],
    [{ abholtag: '2027-03-08' }, 'abholtag'], // Montag
    [{ abholtag: '2027-03-01' }, 'abholtag'],
    [{ abholtag: '2027-03-30' }, 'abholtag'],
    [{ abholtag: '2027-02-30' }, 'abholtag'],
    [{ abholzeit: '13:00' }, 'abholzeit'],
    [{ abholtag: '2027-03-02', abholzeit: '08:30' }, 'abholzeit'], // Vorlauf
    [{ name: 'E' }, 'name'],
    [{ telefon: '12' }, 'telefon'],
    [{ telefon: 'abc defg hij' }, 'telefon'],
    [{ anmerkung: 'x'.repeat(301) }, 'anmerkung'],
  ])('%j → Feld %s', (extra, field) => {
    const r = core.validateAppOrder({ ...base, ...extra }, ctx)
    expect(r).toMatchObject({ ok: false, field })
  })
  it('heute mit 60 Minuten Vorlauf geht', () => {
    expect(
      core.validateAppOrder(
        { ...base, abholtag: '2027-03-02', abholzeit: '09:00' },
        ctx
      ).ok
    ).toBe(true)
  })
})

describe('appOrderStatus', () => {
  it('bildet den Eingang auf den Stand in der App ab', () => {
    expect(core.appOrderStatus({ status: 'neu' })).toBe('eingegangen')
    expect(core.appOrderStatus({ status: 'neu', appRueckfrage: 'x' })).toBe(
      'rueckfrage'
    )
    expect(core.appOrderStatus({ status: 'uebernommen' })).toBe('bestaetigt')
    expect(core.appOrderStatus({ status: 'verworfen' })).toBe('abgelehnt')
  })
})
