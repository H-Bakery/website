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

describe('kartenHerkunft (TASK-111)', () => {
  it('Z… ist die Box, alles andere die VM, Ungültiges null', () => {
    expect(core.kartenHerkunft('ZK7Q4M')).toBe('box')
    expect(core.kartenHerkunft('zk7q-4m')).toBe('box')
    expect(core.kartenHerkunft('K7Q4M2')).toBe('vm')
    expect(core.kartenHerkunft('K7Q4-M2')).toBe('vm')
    expect(core.kartenHerkunft('K0Q4M2')).toBe(null)
    expect(core.kartenHerkunft(null)).toBe(null)
    expect(core.kartenHerkunft('')).toBe(null)
  })
})

describe('zustandAusBuchungen und composeStand (TASK-111)', () => {
  const regeln = [
    {
      id: 1,
      name: 'Brotkarte',
      beschreibung: 'Jedes Brot zählt.',
      stempelZiel: 3,
      tageslimit: 2,
      praemie: 'Ein Brot',
    },
    {
      id: 2,
      name: 'Kaffeekarte',
      beschreibung: null,
      stempelZiel: 5,
      tageslimit: 1,
      praemie: 'Ein Kaffee',
    },
  ]
  const gutscheine = [
    {
      id: 7,
      titel: 'Spätsommer',
      wert: '10 %',
      bedingung: null,
      gueltigVon: null,
      gueltigBis: '2027-03-05',
    },
    {
      id: 6,
      titel: 'Frühling',
      wert: '5 %',
      bedingung: 'Nur Brötchen',
      gueltigVon: '2027-03-01',
      gueltigBis: '2027-03-05',
    },
    {
      id: 5,
      titel: 'Alt',
      wert: '5 %',
      bedingung: null,
      gueltigVon: null,
      gueltigBis: '2027-02-01',
    },
  ]
  // neueste zuerst
  const buchungen = [
    {
      id: 5,
      art: 'gutschein',
      anzahl: 1,
      regelId: null,
      gutscheinId: 6,
      createdAt: new Date('2027-03-02T23:30:00Z'),
    },
    {
      id: 4,
      art: 'stempel',
      anzahl: 1,
      regelId: 1,
      gutscheinId: null,
      createdAt: new Date('2027-03-02T08:00:00Z'),
      storniertAt: new Date('2027-03-02T08:00:30Z'),
    },
    {
      id: 3,
      art: 'praemie',
      anzahl: -3,
      regelId: 1,
      gutscheinId: null,
      createdAt: '2027-03-01T10:00:00.000Z',
    },
    {
      id: 2,
      art: 'stempel',
      anzahl: 2,
      regelId: 1,
      gutscheinId: null,
      createdAt: '2027-03-01T09:00:00.000Z',
    },
    {
      id: 1,
      art: 'stempel',
      anzahl: 2,
      regelId: 1,
      gutscheinId: null,
      createdAt: '2027-03-01T08:00:00.000Z',
    },
  ]

  it('zustandAusBuchungen: Stände, Einlösungen (Tag in Berlin), Verlauf mit Text', () => {
    const z = core.zustandAusBuchungen(
      regeln,
      gutscheine.slice(0, 2),
      buchungen
    )
    expect(z.stempel).toEqual([
      { regelId: 1, stand: 1 },
      { regelId: 2, stand: 0 },
    ])
    // 23:30 UTC am 2. März = 00:30 Berlin am 3. März
    expect(z.eingeloest).toEqual([{ gutscheinId: 6, am: '2027-03-03' }])
    expect(z.verlauf.map((v) => v.text)).toEqual([
      'Gutschein eingelöst: Frühling',
      'Prämie eingelöst (Brotkarte)',
      '2 Stempel',
      '2 Stempel',
    ])
    expect(z.verlauf[0].am).toBe('2027-03-02T23:30:00.000Z')
  })
  it('zustandAusBuchungen: nur die letzten 10, unbekannte Namen ohne Zusatz', () => {
    const viele = Array.from({ length: 15 }, (_, i) => ({
      id: 100 - i,
      art: 'stempel',
      anzahl: 1,
      regelId: 9,
      createdAt: '2027-03-01T08:00:00.000Z',
    }))
    expect(core.zustandAusBuchungen([], [], viele).verlauf).toHaveLength(10)
    const z = core.zustandAusBuchungen(
      [],
      [],
      [
        {
          art: 'praemie',
          anzahl: -3,
          regelId: 9,
          createdAt: '2027-03-01T08:00:00.000Z',
        },
        {
          art: 'gutschein',
          anzahl: 1,
          gutscheinId: 99,
          createdAt: '2027-03-01T08:00:00.000Z',
        },
      ]
    )
    expect(z.verlauf.map((v) => v.text)).toEqual([
      'Prämie eingelöst',
      'Gutschein eingelöst',
    ])
  })
  const snapshot = { regeln: [...regeln].reverse(), gutscheine }
  const ERSTELLT = { erstelltAt: '2027-03-01T08:00:00.000Z' }
  it('composeStand: Prämie bereit, Reihenfolge, abgelaufene Gutscheine fallen weg', () => {
    const zustand = {
      stempel: [{ regelId: 1, stand: 3 }],
      eingeloest: [{ gutscheinId: 6, am: '2027-03-03' }],
      verlauf: [
        {
          art: 'stempel',
          anzahl: 1,
          am: '2027-03-01T08:00:00.000Z',
          text: '1 Stempel',
        },
      ],
    }
    const stand = core.composeStand(snapshot, zustand, '2027-03-04', ERSTELLT)
    expect(stand.karten).toEqual([
      {
        regelId: 1,
        name: 'Brotkarte',
        beschreibung: 'Jedes Brot zählt.',
        stempelZiel: 3,
        tageslimit: 2,
        praemie: 'Ein Brot',
        stand: 3,
        praemieBereit: true,
      },
      {
        regelId: 2,
        name: 'Kaffeekarte',
        beschreibung: null,
        stempelZiel: 5,
        tageslimit: 1,
        praemie: 'Ein Kaffee',
        stand: 0,
        praemieBereit: false,
      },
    ])
    // gleiche gueltigBis: nach id; „Alt“ (2027-02-01) fällt weg
    expect(stand.gutscheine.map((g) => [g.id, g.eingeloestAm])).toEqual([
      [6, '2027-03-03'],
      [7, null],
    ])
    expect(stand.gutscheine[0]).toEqual({
      id: 6,
      titel: 'Frühling',
      wert: '5 %',
      bedingung: 'Nur Brötchen',
      gueltigVon: '2027-03-01',
      gueltigBis: '2027-03-05',
      eingeloestAm: '2027-03-03',
    })
    expect(stand.verlauf).toEqual(zustand.verlauf)
    // am letzten Gültigkeitstag gilt der Gutschein noch, danach nicht
    expect(
      core.composeStand(snapshot, zustand, '2027-03-05', ERSTELLT).gutscheine
    ).toHaveLength(2)
    expect(
      core.composeStand(snapshot, zustand, '2027-03-06', ERSTELLT).gutscheine
    ).toHaveLength(0)
    expect(stand).not.toHaveProperty('kartennummer')
    expect(stand).not.toHaveProperty('qrSchluessel')
    expect(stand.stand).toBe('2027-03-01T08:00:00.000Z')
  })
  it('composeStand: leere Eingaben und Stand nie null', () => {
    const leer = core.composeStand({}, {}, '2027-03-04', ERSTELLT)
    expect(leer).toEqual({
      karten: [],
      gutscheine: [],
      verlauf: [],
      stand: '2027-03-01T08:00:00.000Z',
    })
    // ohne erstelltAt gibt es kein stand: Fehler statt undefined/null
    for (const bad of [
      undefined,
      {},
      { bestaetigtAt: '2027-03-01T09:00:00Z' },
      { erstelltAt: 'kaputt' },
    ]) {
      expect(() => core.composeStand({}, {}, '2027-03-04', bad)).toThrow()
    }
    const mit = core.composeStand({}, {}, '2027-03-04', {
      erstelltAt: '2027-03-01T08:00:00.000Z',
      bestaetigtAt: null,
    })
    expect(mit.stand).toBe('2027-03-01T08:00:00.000Z')
  })
})

describe('validateAppOrder: Codes und Betriebsart eingang (TASK-111)', () => {
  const ctx = {
    products: [{ id: 'kornbrot-500g', name: 'Kornbrot 500g', price: 2.5 }],
    today: '2027-03-02', // Dienstag
    nowTime: '08:00',
    hoursOn: (date) =>
      new Date(`${date}T12:00:00Z`).getUTCDay() === 1
        ? null
        : { opens: '06:00', closes: '13:00' },
  }
  const eingang = { ...ctx, betriebsart: 'eingang' }
  const base = {
    bestellId: 'abcdefgh12',
    positionen: [{ produktId: 'kornbrot-500g', menge: 2 }],
    abholtag: '2027-03-03',
    abholzeit: '09:00',
    name: 'Erika Beispielfrau',
    telefon: '+49 151 0000 0000',
    anmerkung: '',
  }

  it.each([
    [{ bestellId: 'x' }, 'bestellId', 'bestell_id'],
    [{ positionen: [] }, 'positionen', 'positionen_leer'],
    [
      { positionen: Array(31).fill({ produktId: 'kornbrot-500g', menge: 1 }) },
      'positionen',
      'positionen_zu_viele',
    ],
    [
      { positionen: [{ produktId: 'x', menge: 1 }] },
      'positionen',
      'produkt_unbekannt',
    ],
    [
      { positionen: [{ produktId: 'kornbrot-500g', menge: 21 }] },
      'positionen',
      'menge',
    ],
    [
      {
        positionen: [
          { produktId: 'kornbrot-500g', menge: 12 },
          { produktId: 'kornbrot-500g', menge: 12 },
        ],
      },
      'positionen',
      'menge_summe',
    ],
    [{ abholtag: '2027-02-30' }, 'abholtag', 'abholtag_ungueltig'],
    [{ abholtag: '2027-03-01' }, 'abholtag', 'abholtag_vergangenheit'],
    [{ abholtag: '2027-03-30' }, 'abholtag', 'abholtag_zu_weit'],
    [{ abholtag: '2027-03-08' }, 'abholtag', 'tag_geschlossen'],
    [{ abholzeit: '13:00' }, 'abholzeit', 'abholzeit_ausserhalb'],
    [{ abholzeit: 'neun' }, 'abholzeit', 'abholzeit_ungueltig'],
    [{ abholtag: '2027-03-02', abholzeit: '08:30' }, 'abholzeit', 'vorlauf'],
    [{ name: 'E' }, 'name', 'name'],
    [{ telefon: '12' }, 'telefon', 'telefon'],
    [{ anmerkung: 'x'.repeat(301) }, 'anmerkung', 'anmerkung'],
  ])('Standard: %j → %s / %s', (extra, field, code) => {
    expect(core.validateAppOrder({ ...base, ...extra }, ctx)).toMatchObject({
      ok: false,
      field,
      code,
      message: expect.any(String),
    })
  })
  it('Standard: ohne probleme-Feld, Ergebnis wie bisher', () => {
    const r = core.validateAppOrder(base, ctx)
    expect(r.ok).toBe(true)
    expect(r).not.toHaveProperty('probleme')
  })
  it('alle Codes stehen in APP_ORDER_CODES', () => {
    expect(core.APP_ORDER_CODES.weich).toEqual(
      expect.arrayContaining([
        'produkt_unbekannt',
        'vorlauf',
        'tag_geschlossen',
      ])
    )
    for (const c of core.APP_ORDER_CODES.weich) {
      expect(core.APP_ORDER_CODES.hart).toContain(c)
    }
  })

  it('eingang: gültige Bestellung ohne Probleme', () => {
    const r = core.validateAppOrder(base, eingang)
    expect(r.ok).toBe(true)
    expect(r.probleme).toEqual([])
    expect(r.order.estimate).toBe(5)
  })
  it.each([
    [
      { positionen: [{ produktId: 'altes-brot', menge: 2 }] },
      ['produkt_unbekannt'],
    ],
    [{ abholtag: '2027-03-01' }, ['abholtag_vergangenheit']],
    [{ abholtag: '2027-03-30' }, ['abholtag_zu_weit']],
    [{ abholtag: '2027-03-08' }, ['tag_geschlossen']],
    [{ abholzeit: '13:30' }, ['abholzeit_ausserhalb']],
    [{ abholtag: '2027-03-02', abholzeit: '08:30' }, ['vorlauf']],
    [
      { abholtag: '2027-03-30', abholzeit: '14:00' },
      ['abholtag_zu_weit', 'abholzeit_ausserhalb'],
    ],
  ])('eingang weich: %j → Probleme %j (nicht abgebrochen)', (extra, codes) => {
    const r = core.validateAppOrder({ ...base, ...extra }, eingang)
    expect(r.ok).toBe(true)
    expect(r.probleme.map((p) => p.code)).toEqual(codes)
    for (const p of r.probleme) expect(p.message).toEqual(expect.any(String))
  })
  it('eingang: unbekannter Artikel heißt „Artikel <id> (nicht im Sortiment)“, Preis fehlt', () => {
    const r = core.validateAppOrder(
      {
        ...base,
        positionen: [
          { produktId: 'kornbrot-500g', menge: 1 },
          { produktId: 'altes-brot', menge: 3 },
          { produktId: 'altes-brot', menge: 1 },
        ],
      },
      eingang
    )
    expect(r.ok).toBe(true)
    expect(r.order.items).toEqual([
      {
        productId: 'kornbrot-500g',
        name: 'Kornbrot 500g',
        quantity: 1,
        price: 2.5,
      },
      {
        productId: 'altes-brot',
        name: 'Artikel altes-brot (nicht im Sortiment)',
        quantity: 4,
        price: null,
      },
    ])
    expect(r.order.estimate).toBe(null)
    expect(r.probleme).toHaveLength(1)
  })
  it.each([
    [{ positionen: [{ produktId: 'böse id', menge: 1 }] }, 'produkt_id'],
    [{ positionen: [{ produktId: 'x'.repeat(65), menge: 1 }] }, 'produkt_id'],
    [{ positionen: [{ produktId: 5, menge: 1 }] }, 'produkt_id'],
    [{ positionen: ['kornbrot-500g'] }, 'positionen_typ'],
    [{ positionen: [null] }, 'positionen_typ'],
    [{ positionen: [{ produktId: 'kornbrot-500g', menge: 0 }] }, 'menge'],
    [{ abholzeit: '25:00' }, 'abholzeit_ungueltig'],
    [{ abholzeit: undefined }, 'abholzeit_ungueltig'],
    [{ abholtag: 'morgen' }, 'abholtag_ungueltig'],
    [{ bestellId: 'x' }, 'bestell_id'],
    [{ name: '\u200b\u202e' }, 'name'],
    [{ telefon: 'abc' }, 'telefon'],
  ])('eingang hart: %j → %s (bricht ab)', (extra, code) => {
    expect(core.validateAppOrder({ ...base, ...extra }, eingang)).toMatchObject(
      {
        ok: false,
        code,
      }
    )
  })
  it('eingang entfernt C1-, Bidi- und Null-Breite-Zeichen aus Name und Anmerkung', () => {
    const r = core.validateAppOrder(
      {
        ...base,
        name: 'Er\u202eika\u200b Bei\u0085spiel\ufeff',
        anmerkung: 'Bi\u2066tte\u2069 ohne\u200f Nuss\u2060\u009f',
      },
      eingang
    )
    expect(r.order.name).toBe('Erika Beispiel')
    expect(r.order.note).toBe('Bitte ohne Nuss')
  })
  it('Standard lässt diese Zeichen unverändert (Verhalten für die VM bleibt gleich)', () => {
    const r = core.validateAppOrder({ ...base, name: 'Er\u200bika' }, ctx)
    expect(r.order.name).toBe('Er\u200bika')
  })
})

describe('Eingang: unsichtbare Zeichen (Review)', () => {
  const ctx = {
    products: [{ id: 'kornbrot-500g', name: 'Kornbrot 500g', price: 2.5 }],
    today: '2027-03-02',
    nowTime: '08:00',
    hoursOn: () => ({ opens: '06:00', closes: '13:00' }),
    betriebsart: 'eingang',
  }
  const order = (extra) => ({
    bestellId: 'abcdefgh12',
    positionen: [{ produktId: 'kornbrot-500g', menge: 1 }],
    abholtag: '2027-03-03',
    abholzeit: '09:00',
    name: 'Erika Beispielfrau',
    telefon: '+49 151 0000 0000',
    ...extra,
  })
  it('entfernt U+061C, U+2028/2029, U+00AD und Tag-Zeichen, lässt U+200D (Emoji-Folgen)', () => {
    const r = core.validateAppOrder(
      order({
        name: 'Er\u061cika\u2028 Bei\u00adspiel\u2029',
        anmerkung: 'Danke\u{e0041}\u{e007f}',
      }),
      ctx
    )
    expect(r.order.name).toBe('Erika Beispiel')
    expect(r.order.note).toBe('Danke')
    const familie = '👨\u200d👩\u200d👧'
    expect(
      core.validateAppOrder(order({ anmerkung: `Gruß ${familie}` }), ctx).order
        .note
    ).toBe(`Gruß ${familie}`)
  })
})
