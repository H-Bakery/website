/**
 * Warenkorb-Nachricht lesen (TASK-093). Synthetische Namen und Produkte.
 * Der Round-Trip gegen `buildOrderMessage()` der Landing-Page steht in
 * `apps/bakery-landing/src/lib/order/order-message.roundtrip.spec.ts`.
 */
const {
  parseOrderMessage,
  matchOrderItems,
  needsAttention,
  MAX_TEXT_BYTES,
} = require('../../src/services/order-message.core')

const MESSAGE = `Hallo, ich möchte vorbestellen:

2× Beispielbrot 1 kg
3× Beispielweck
1× Beispieltorte (ganz) – Aufschrift „Alles Gute“

Abholung: Samstag, 28.11.2026, 09:30 Uhr
Abholort: Laden
Name: Erika Beispielfrau
Anmerkung: bitte geschnitten

Summe ca. 24,80 € (bezahlt wird bei Abholung)
Bestell-Nr. W-7K3F`

function parsed(text) {
  const result = parseOrderMessage(text)
  expect(result.ok).toBe(true)
  return result.order
}

describe('parseOrderMessage', () => {
  it('liest die vereinbarte Nachricht', () => {
    expect(parsed(MESSAGE)).toEqual({
      reference: 'W-7K3F',
      items: [
        {
          name: 'Beispielbrot 1 kg',
          quantity: 2,
          note: null,
          text: 'Beispielbrot 1 kg',
        },
        { name: 'Beispielweck', quantity: 3, note: null, text: 'Beispielweck' },
        {
          name: 'Beispieltorte (ganz)',
          quantity: 1,
          note: 'Aufschrift „Alles Gute“',
          text: 'Beispieltorte (ganz) – Aufschrift „Alles Gute“',
        },
      ],
      pickupDate: '2026-11-28',
      pickupTime: '09:30',
      place: 'Laden',
      name: 'Erika Beispielfrau',
      note: 'bitte geschnitten',
      estimate: 24.8,
      unparsed: [],
      problems: [],
    })
  })

  it('verträgt CRLF, Leerzeichen am Zeilenende und fehlende Leerzeilen', () => {
    const mangled = MESSAGE.replace(/\n\n/g, '\n')
      .replace(/\n/g, '  \r\n')
      .replace(/ /g, (m, i) => (i % 7 === 0 ? ' ' : m))
    const order = parsed(mangled)
    expect(order.items).toHaveLength(3)
    expect(order.pickupDate).toBe('2026-11-28')
    expect(order.name).toBe('Erika Beispielfrau')
    expect(order.reference).toBe('W-7K3F')
    expect(order.problems).toEqual([])
  })

  it('akzeptiert x statt ×, - statt – und Punkt oder Komma im Betrag', () => {
    const text = MESSAGE.replace('2× ', '2x ')
      .replace('3× ', '3 X ')
      .replace('ganz) – Aufschrift', 'ganz) - Aufschrift')
      .replace('24,80', '24.80')
    const order = parsed(text)
    expect(order.items.map((i) => i.quantity)).toEqual([2, 3, 1])
    expect(order.items[2].note).toBe('Aufschrift „Alles Gute“')
    expect(order.estimate).toBe(24.8)
  })

  it.each([
    ['Summe ca. 1.234,50 € (bezahlt wird bei Abholung)', 1234.5],
    ['Summe ca. 12 € (bezahlt wird bei Abholung)', 12],
    ['Summe ca. 7,5 € (bezahlt wird bei Abholung)', 7.5],
    ['Summe offen (bezahlt wird bei Abholung)', null],
  ])('Summe: %s', (line, expected) => {
    const text = MESSAGE.replace(
      'Summe ca. 24,80 € (bezahlt wird bei Abholung)',
      line
    )
    const order = parsed(text)
    expect(order.estimate).toBe(expected)
    expect(order.problems).toEqual([])
  })

  it('liest eine Nachricht ohne Anmerkung und ohne Summenzeile', () => {
    const text = MESSAGE.replace('Anmerkung: bitte geschnitten\n', '').replace(
      /Summe .*\n/,
      ''
    )
    const order = parsed(text)
    expect(order.note).toBeNull()
    expect(order.estimate).toBeNull()
    expect(order.problems).toEqual([])
  })

  it('trennt Name und Notiz erst am Gedankenstrich mit Leerzeichen', () => {
    const order = parsed(
      MESSAGE.replace('3× Beispielweck', '3× Beispiel-Weck – ohne Mohn')
    )
    expect(order.items[1]).toMatchObject({
      name: 'Beispiel-Weck',
      note: 'ohne Mohn',
    })
  })

  it('deutet Freitext nicht', () => {
    expect(parseOrderMessage('2 Weck für Samstag')).toEqual({
      ok: false,
      reason: 'no_header',
    })
  })

  it('findet die Kopfzeile in jeder Zeile: Text davor wird nicht gedeutet, aber gezeigt', () => {
    const greeting = parsed('Guten Tag!\n' + MESSAGE)
    expect(greeting.reference).toBe('W-7K3F')
    expect(greeting.items).toHaveLength(3)
    expect(greeting.unparsed).toEqual(['Guten Tag!'])
    expect(greeting.problems).toEqual([])
    const quoted = parsed('> Antwort auf eure Frage\n\n' + MESSAGE)
    expect(quoted.unparsed).toEqual(['Antwort auf eure Frage'])
    expect(needsAttention(quoted, [])).toBe(true)
  })

  it('ohne Kopfzeile, aber mit Bestell-Nr.: wird gelesen und mit Problem „header“ markiert', () => {
    const order = parsed(
      MESSAGE.replace('Hallo, ich möchte vorbestellen:\n', '')
    )
    expect(order.reference).toBe('W-7K3F')
    expect(order.items).toHaveLength(3)
    expect(order.problems).toEqual(['header'])
  })

  it('Kopfzeile ohne Bestell-Nr. ist keine Bestellung (nichts benennt den Eintrag)', () => {
    expect(
      parseOrderMessage('Hallo, ich möchte vorbestellen:\n2× Beispielweck')
    ).toEqual({ ok: false, reason: 'no_reference' })
  })

  it('die Bestell-Nr. hat genau vier Zeichen aus dem Alphabet der Landing-Page', () => {
    for (const bad of ['W-7K3', 'W-7K3FX', 'W-7K30', 'W-7KIF', 'W-7K3F9']) {
      expect(parseOrderMessage(MESSAGE.replace('W-7K3F', bad)).ok).toBe(false)
    }
    expect(parsed(MESSAGE.replace('W-7K3F', 'w-7k3f')).reference).toBe('W-7K3F')
  })

  it('verlangt die Bestellnummer', () => {
    expect(
      parseOrderMessage(MESSAGE.replace('Bestell-Nr. W-7K3F', ''))
    ).toEqual({ ok: false, reason: 'no_reference' })
  })

  it.each([[''], ['   \n '], [null], [undefined], [42]])(
    'leerer Text (%p) ist keine Bestellung',
    (value) => {
      expect(parseOrderMessage(value)).toEqual({ ok: false, reason: 'empty' })
    }
  )

  it('liest keine Nachricht über dem Größenlimit', () => {
    const big = MESSAGE.replace(
      'Name: Erika',
      `Name: ${'a'.repeat(MAX_TEXT_BYTES)} Erika`
    )
    expect(parseOrderMessage(big).ok).toBe(false)
  })

  it('rät nichts: unlesbare Felder bleiben leer und stehen in problems', () => {
    const order = parsed(
      MESSAGE.replace('Samstag, 28.11.2026, 09:30 Uhr', 'irgendwann')
        .replace('Name: Erika Beispielfrau\n', '')
        .replace('Summe ca. 24,80 €', 'Summe ca. viel')
    )
    expect(order.pickupDate).toBeNull()
    expect(order.pickupTime).toBeNull()
    expect(order.name).toBeNull()
    expect(order.estimate).toBeNull()
    expect(order.problems).toEqual(
      expect.arrayContaining(['pickup_date', 'pickup_time', 'name', 'estimate'])
    )
  })

  it('weist ein Datum zurück, das es nicht gibt', () => {
    const order = parsed(MESSAGE.replace('28.11.2026', '31.11.2026'))
    expect(order.pickupDate).toBeNull()
    expect(order.problems).toContain('pickup_date')
  })

  it('hebt Zeilen heraus, die zu nichts passen', () => {
    const order = parsed(
      MESSAGE.replace('3× Beispielweck', '3 Beispielweck\n2× Beispielweck')
    )
    expect(order.unparsed).toEqual(['3 Beispielweck'])
    expect(order.items).toHaveLength(3)
  })

  it('übernimmt Steuerzeichen nicht in die Felder', () => {
    const order = parsed(MESSAGE.replace('Erika', 'Er​i‮ka'))
    expect(order.name).toBe('Erika Beispielfrau')
  })
})

describe('parseOrderMessage - was der Empfänger weiterreicht', () => {
  const variants = [
    [
      'Zeichen, die der Formatierer entfernt (weicher Trenner, ZWJ, Variation)',
      (t) => t.replace('Beispielweck', 'Beispiel\u00adweck\u200d\ufe0f'),
    ],
    [
      'WhatsApp-Auszeichnung',
      (t) =>
        t
          .replace('Name: Erika Beispielfrau', '*Name:* _Erika Beispielfrau_')
          .replace('Bestell-Nr. W-7K3F', '~Bestell-Nr. W-7K3F~'),
    ],
    [
      'Zitat-Präfix',
      (t) =>
        t
          .split('\n')
          .map((l) => `> ${l}`)
          .join('\n'),
    ],
    ['Kopfzeile mit Punkt', (t) => t.replace('vorbestellen:', 'vorbestellen.')],
    [
      'Kopfzeile ohne Zeichen',
      (t) => t.replace('vorbestellen:', 'vorbestellen'),
    ],
    [
      'Kopfzeile in Großbuchstaben',
      (t) =>
        t.replace(
          'Hallo, ich möchte vorbestellen:',
          'HALLO, ICH MÖCHTE VORBESTELLEN:'
        ),
    ],
    [
      'Bestellnr ohne Bindestrich',
      (t) => t.replace('Bestell-Nr.', 'Bestellnr'),
    ],
    ['Bestell-Nr ohne Punkt', (t) => t.replace('Bestell-Nr.', 'Bestell-Nr')],
    [
      'Bestell-Nr.: mit Doppelpunkt',
      (t) => t.replace('Bestell-Nr.', 'Bestell-Nr.:'),
    ],
    ['Text hinter der Bestellnummer', (t) => t + ' Danke!'],
    ['kleingeschriebene Bestellnummer', (t) => t.replace('W-7K3F', 'w-7k3f')],
    [
      'CRLF, geschützte Leerzeichen, Leerzeichen am Ende',
      (t) => t.replace(/\n/g, ' \u00a0\r\n').replace('Name: ', 'Name:\u00a0'),
    ],
  ]
  it.each(variants)('%s', (_label, change) => {
    const result = parseOrderMessage(change(MESSAGE))
    expect(result.ok).toBe(true)
    expect(result.order.reference).toBe('W-7K3F')
    expect(result.order.items).toHaveLength(3)
    expect(result.order.pickupDate).toBe('2026-11-28')
    expect(result.order.name).toBe('Erika Beispielfrau')
    expect(result.order.problems).toEqual([])
  })

  it('Kopfzeile und Bestellnummer genügen: der Rest darf unlesbar sein (kein 422)', () => {
    const garbled = [
      'Hallo, ich möchte vorbestellen',
      'irgendwas Wirres',
      'Abholung: demnächst',
      'Bestell-Nr. W-7K3F',
    ].join('\n')
    const result = parseOrderMessage(garbled)
    expect(result.ok).toBe(true)
    expect(result.order.reference).toBe('W-7K3F')
    expect(result.order.unparsed).toEqual(['irgendwas Wirres'])
    expect(result.order.problems).toEqual(
      expect.arrayContaining(['no_items', 'pickup_date', 'name'])
    )
  })
})

describe('matchOrderItems', () => {
  const products = [
    { id: 'beispielbrot-1kg', name: 'Beispielbrot 1 kg' },
    { id: 'beispielweck', name: 'Beispielweck' },
    { id: 'beispiel-doppelt-a', name: 'Doppelname' },
    { id: 'beispiel-doppelt-b', name: 'doppelname' },
    { id: 'beispiel-fuellung', name: 'Beispielsemmel gefüllt' },
    { id: 'beispiel-dash', name: 'Beispiel – Dinkel' },
  ]
  const variants = { 'beispiel-fuellung': ['nuss', 'schoko'] }
  const match = (text) =>
    matchOrderItems(parsed(text).items, products, variants).map((i) => i.match)

  it('ordnet eindeutige Namen zu, ohne auf Groß-/Kleinschreibung zu achten', () => {
    const text = MESSAGE.replace('Beispielweck', 'BEISPIELWECK')
    expect(match(text).slice(0, 2)).toEqual([
      expect.objectContaining({
        status: 'matched',
        productId: 'beispielbrot-1kg',
        variant: '',
      }),
      expect.objectContaining({ status: 'matched', productId: 'beispielweck' }),
    ])
  })

  it('lässt Unbekanntes und Mehrdeutiges als Text stehen', () => {
    const text = MESSAGE.replace('3× Beispielweck', '3× Unbekannt').replace(
      '1× Beispieltorte (ganz) – Aufschrift „Alles Gute“',
      '1× Doppelname'
    )
    const [, unknown, ambiguous] = match(text)
    expect(unknown).toEqual({ status: 'unmatched', reason: 'unknown' })
    expect(ambiguous).toEqual({ status: 'unmatched', reason: 'ambiguous' })
  })

  it('erkennt die Sorte nur, wenn die Notiz genau eine nennt', () => {
    const base = MESSAGE.replace(
      '1× Beispieltorte (ganz) – Aufschrift „Alles Gute“',
      '1× Beispielsemmel gefüllt – Nuss'
    )
    expect(match(base)[2]).toMatchObject({
      status: 'matched',
      productId: 'beispiel-fuellung',
      variant: 'nuss',
    })
    expect(
      match(base.replace('– Nuss', '– Nuss oder Schoko'))[2]
    ).toMatchObject({ status: 'variant_open', variant: '' })
    expect(match(base.replace(' – Nuss', ''))[2]).toMatchObject({
      status: 'variant_open',
    })
  })

  it.each([
    'ohne Nuss',
    'nicht Nuss',
    'kein Nuss',
    'keine Nuss bitte',
    'lieber Nuss',
    'statt Nuss',
    'anstatt Nuss',
    'Nuss, aber ohne Rosinen',
  ])('verneinte Sorte „%s“ bleibt offen', (note) => {
    const text = MESSAGE.replace(
      '1× Beispieltorte (ganz) – Aufschrift „Alles Gute“',
      `1× Beispielsemmel gefüllt – ${note}`
    )
    expect(match(text)[2]).toMatchObject({
      status: 'variant_open',
      variant: '',
    })
  })

  it('findet ein Produkt, dessen Name selbst einen Gedankenstrich enthält', () => {
    const text = MESSAGE.replace(
      '1× Beispieltorte (ganz) – Aufschrift „Alles Gute“',
      '1× Beispiel – Dinkel'
    )
    expect(match(text)[2]).toMatchObject({
      status: 'matched',
      productId: 'beispiel-dash',
    })
  })

  it('needsAttention markiert Unzugeordnetes, Probleme und Rest-Zeilen', () => {
    const order = parsed(MESSAGE)
    const items = matchOrderItems(order.items, products, variants)
    expect(needsAttention(order, items)).toBe(true) // Torte ist nicht im Katalog
    const clean = matchOrderItems(order.items.slice(0, 2), products, variants)
    expect(
      needsAttention({ ...order, problems: [], unparsed: [] }, clean)
    ).toBe(false)
    expect(
      needsAttention({ ...order, problems: [], unparsed: ['?'] }, clean)
    ).toBe(true)
  })
})
