import { buildPrefill, NOTE_MAX, type PrefillSource } from './eingangPrefill'
import { readOrderMessage } from './orderMessage'
import { CATALOGUE, POINT } from './testing/preorderFixtures'

const VARIANTS = { mustersemmel: ['nuss', 'mohn'] }

const MESSAGE = [
  'Hallo, ich möchte vorbestellen:',
  '',
  '2× Kornbrot 500g',
  '3× Musterweck – ohne Kruste',
  '1× Mustersemmel – Nuss',
  '1× Mustersemmel',
  '1× Beispieltorte (ganz) – Aufschrift „Alles Gute“',
  '',
  'Abholung: Samstag, 14.11.2026, 09:30 Uhr',
  'Abholort: Laden',
  'Name: Erika Beispielfrau',
  'Anmerkung: bitte geschnitten',
  '',
  'Summe offen (bezahlt wird bei Abholung)',
  'Bestell-Nr. W-7K3F',
].join('\n')

function source(text = MESSAGE): PrefillSource {
  const order = readOrderMessage(text, CATALOGUE, VARIANTS)
  if (!order) throw new Error('nicht gelesen')
  return {
    inboxId: 5,
    order,
    reference: order.reference ?? '',
    phone: '+4915100000000',
    rawText: text,
  }
}

describe('buildPrefill', () => {
  const fill = buildPrefill(source(), CATALOGUE, [POINT])

  it('belegt Kunde, Abholung und Anmerkung vor', () => {
    expect(fill).toMatchObject({
      customerName: 'Erika Beispielfrau',
      customerPhone: '+4915100000000',
      pickupPointId: '',
      pickupDate: '2026-11-14',
      pickupTime: '09:30',
    })
    expect(fill.note).toBe(
      'WhatsApp W-7K3F · bitte geschnitten · Musterweck: ohne Kruste'
    )
  })

  it('übernimmt nur eindeutig zugeordnete Positionen mit Sorte', () => {
    expect(
      fill.lines.map((l) => [l.productId, l.variant, l.quantity, l.unitPrice])
    ).toEqual([
      ['kornbrot-500g', '', 2, 2.5],
      ['musterweck', '', 3, 0.5],
      ['mustersemmel', 'nuss', 1, 0.6],
    ])
  })

  it('nennt alles andere als Hinweis, statt zu raten', () => {
    expect(fill.hints).toEqual([
      '1× Mustersemmel: bitte die Sorte wählen und die Position hinzufügen.',
      '1× Beispieltorte (ganz) – Aufschrift „Alles Gute“: nicht zugeordnet - bitte von Hand hinzufügen.',
    ])
  })

  it('findet eine Sammelstelle über ihren Namen, sonst ein Hinweis', () => {
    const atPoint = buildPrefill(
      source(MESSAGE.replace('Abholort: Laden', 'Abholort: Kita Teststraße')),
      CATALOGUE,
      [POINT]
    )
    expect(atPoint.pickupPointId).toBe(POINT.id)
    expect(atPoint.pickupTime).toBe('')
    const unknown = buildPrefill(
      source(MESSAGE.replace('Abholort: Laden', 'Abholort: Irgendwo')),
      CATALOGUE,
      [POINT]
    )
    expect(unknown.pickupPointId).toBe('')
    expect(unknown.hints).toContain(
      'Abholort laut Nachricht: Irgendwo - bitte prüfen.'
    )
  })

  it('fasst gleiche Positionen zusammen und begrenzt die Menge', () => {
    const merged = buildPrefill(
      source(MESSAGE.replace('1× Mustersemmel – Nuss', '4× Kornbrot 500g')),
      CATALOGUE,
      [POINT]
    )
    expect(merged.lines[0]).toMatchObject({
      productId: 'kornbrot-500g',
      quantity: 6,
    })
    const tooMany = buildPrefill(
      source(MESSAGE.replace('2× Kornbrot 500g', '120× Kornbrot 500g')),
      CATALOGUE,
      [POINT]
    )
    expect(tooMany.lines.map((l) => l.productId)).not.toContain('kornbrot-500g')
    expect(tooMany.hints[0]).toContain('Menge prüfen')
  })

  it('lässt Unlesbares leer und sagt es', () => {
    const broken = buildPrefill(
      source(
        MESSAGE.replace('Samstag, 14.11.2026, 09:30 Uhr', 'bald').replace(
          'Name: Erika Beispielfrau\n',
          ''
        )
      ),
      CATALOGUE,
      [POINT]
    )
    expect(broken.pickupDate).toBe('')
    expect(broken.customerName).toBe('')
    expect(broken.hints).toEqual(
      expect.arrayContaining([
        'Der Abholtag war nicht lesbar - bitte wählen.',
        'Der Name fehlt in der Nachricht.',
      ])
    )
  })

  it('stellt einen Hinweis zur Herkunft voran und nennt fehlende Kopfzeile', () => {
    const text = MESSAGE.replace('Hallo, ich möchte vorbestellen:\n', '')
    const order = readOrderMessage(text, CATALOGUE, VARIANTS)
    if (!order) throw new Error('nicht gelesen')
    const withNotice = buildPrefill(
      {
        order,
        reference: order.reference ?? '',
        phone: null,
        rawText: text,
        notice: 'Diese Bestellung liegt auch im WhatsApp-Eingang.',
      },
      CATALOGUE,
      [POINT]
    )
    expect(withNotice.hints[0]).toBe(
      'Diese Bestellung liegt auch im WhatsApp-Eingang.'
    )
    expect(withNotice.hints).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          'Die Kopfzeile „Hallo, ich möchte vorbestellen“ fehlt'
        ),
      ])
    )
  })

  it('kürzt eine zu lange Anmerkung auf das Limit der API', () => {
    const long = buildPrefill(
      source(MESSAGE.replace('bitte geschnitten', 'x'.repeat(700))),
      CATALOGUE,
      [POINT]
    )
    expect(long.note).toHaveLength(NOTE_MAX)
    expect(long.hints.some((h) => h.includes('gekürzt'))).toBe(true)
  })
})

describe('readOrderMessage', () => {
  it('liefert null für Text, der keine Warenkorb-Nachricht ist', () => {
    expect(
      readOrderMessage('2 Weck für Samstag', CATALOGUE, VARIANTS)
    ).toBeNull()
  })
})

describe('KI-Vorschlag (TASK-095)', () => {
  it('nimmt die Produkt-ID des Modells, zeigt Hinweise und die neuen Probleme', () => {
    const order = {
      reference: 'KI-AB2C',
      items: [
        {
          name: 'Musterweck',
          productId: 'musterweck',
          quantity: 3,
          note: null,
          text: '3 Wecke',
          match: {
            status: 'matched' as const,
            productId: 'musterweck',
            productName: 'Musterweck',
            variant: '',
          },
        },
        {
          name: 'Pizza',
          quantity: 1,
          note: null,
          text: 'eine Pizza',
          match: { status: 'unmatched' as const, reason: 'unknown' },
        },
      ],
      pickupDate: '2026-11-14',
      pickupTime: null,
      place: null,
      name: null,
      note: null,
      estimate: null,
      unparsed: [],
      problems: [
        'date_check',
        'time_unconfirmed',
        'change_or_cancel',
        'rest_day',
      ],
      hints: ['Menge geraten'],
    }
    const fill = buildPrefill(
      {
        inboxId: 9,
        order,
        reference: 'KI-AB2C',
        phone: null,
        rawText: '3 Wecke und eine Pizza',
        ki: true,
      },
      CATALOGUE,
      [POINT]
    )
    expect(fill.lines.map((l) => [l.productId, l.quantity])).toEqual([
      ['musterweck', 3],
    ])
    expect(fill.pickupTime).toBe('')
    expect(fill.hints).toEqual(
      expect.arrayContaining([
        expect.stringContaining('1× eine Pizza: nicht zugeordnet'),
        expect.stringContaining('eine Woche oder mehr'),
        expect.stringContaining('nicht wörtlich in der Nachricht'),
        expect.stringContaining('ändern oder absagen'),
        expect.stringContaining('Ruhetag'),
        'KI-Hinweis: Menge geraten',
      ])
    )
    expect(fill.note).toBe('WhatsApp KI-AB2C')
  })
})
