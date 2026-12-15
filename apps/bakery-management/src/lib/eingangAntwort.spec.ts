import {
  QUICK_QUESTIONS,
  blockReasonText,
  buildConfirmationText,
  openingHoursError,
  outboxStatusText,
} from './eingangAntwort'
import type { InboxVerlaufItem } from './eingangApi'

const base: InboxVerlaufItem = {
  key: 'o1',
  richtung: 'aus',
  art: 'text',
  kind: 'rueckfrage',
  emoji: null,
  text: 'Hallo',
  status: 'gesendet',
  fehler: null,
  at: '2026-11-12T09:00:00.000Z',
}

describe('buildConfirmationText', () => {
  const input = {
    shopName: 'Beispielbäckerei',
    reference: 'W-7K3F',
    pickupDate: '2026-11-14',
    pickupTime: '09:30',
    items: [
      {
        productId: 'kornbrot-500g',
        name: 'Kornbrot 500g',
        variant: '',
        quantity: 2,
      },
      {
        productId: 'musterbrezel',
        name: 'Musterbrezel',
        variant: 'sesam',
        quantity: 1,
      },
    ],
  }

  it('Sie-Form, Bestell-Nr., Tag mit Wochentag, Uhrzeit, Positionen, Name des Ladens', () => {
    const text = buildConfirmationText(input)
    expect(text).toContain('Bestellung W-7K3F ist bestätigt')
    expect(text).toContain('Abholung: Samstag, 14.11., 09:30 Uhr')
    expect(text).toContain('• 2× Kornbrot 500g')
    expect(text).toContain('• 1× Musterbrezel (Sesam)')
    expect(text.trim().endsWith('Beispielbäckerei')).toBe(true)
    expect(text).not.toMatch(/\bdu\b|\bdein|\beuch\b/i)
    expect([...text].length).toBeLessThan(1000)
  })

  it('ohne Uhrzeit steht nur der Tag', () => {
    const text = buildConfirmationText({ ...input, pickupTime: null })
    expect(text).toContain('Abholung: Samstag, 14.11.\n')
    expect(text).not.toContain('Uhr')
  })

  it('der Text enthält nie einen Link', () => {
    expect(buildConfirmationText(input)).not.toMatch(/https?:|www\./)
  })
})

describe('Erklärungen', () => {
  it('jeder Grund hat einen deutschen Satz', () => {
    for (const reason of [
      'aus',
      'kein_chat',
      'chat_inaktiv',
      'anonymisiert',
      'verworfen',
    ] as const) {
      expect(blockReasonText(reason).length).toBeGreaterThan(10)
    }
  })

  it('Verlauf: „Chat dem Empfänger noch unbekannt“ statt eines allgemeinen Fehlers', () => {
    expect(
      outboxStatusText({ ...base, status: 'fehler', fehler: 'chat_unbekannt' })
    ).toBe('Nicht gesendet: Chat dem Empfänger noch unbekannt')
    expect(outboxStatusText({ ...base, status: 'fehler', fehler: 'x_y' })).toBe(
      'Senden fehlgeschlagen'
    )
    const cases: Array<[string, string]> = [
      ['link', 'Nicht gesendet: Enthält einen Link oder eine Web-Adresse'],
      ['emoji_unzulaessig', 'Nicht gesendet: Reaktion nicht erlaubt'],
      ['text_zu_lang', 'Nicht gesendet: Text zu lang'],
      [
        'chat_inaktiv',
        'Nicht gesendet: Kunde hat seit über 7 Tagen nicht geschrieben',
      ],
      [
        'zeitueberschreitung',
        'Nicht gesendet: Unklar, ob gesendet – bitte am Ladenhandy prüfen',
      ],
      [
        'unsicher',
        'Nicht gesendet: Unklar, ob gesendet – bitte am Ladenhandy prüfen',
      ],
      ['send_fehler', 'Senden fehlgeschlagen'],
      ['kein_einzelchat', 'Nicht gesendet: Chat ungültig'],
      ['ungueltig', 'Nicht gesendet: Chat ungültig'],
      [
        'outbox_state_defekt',
        'Nicht gesendet: Empfänger-Störung (Ausgang gesperrt)',
      ],
    ]
    for (const [code, text] of cases) {
      expect(
        outboxStatusText({ ...base, status: 'fehler', fehler: code })
      ).toBe(text)
    }
    expect(
      outboxStatusText({ ...base, status: 'wartet', fehler: 'limit_stunde' })
    ).toBe('Sendebremse erreicht – wird später erneut versucht')
    expect(
      outboxStatusText({ ...base, status: 'fehler', fehler: 'limit_tag' })
    ).toBe('Nicht gesendet: Sendebremse erreicht – wird später erneut versucht')
    expect(outboxStatusText({ ...base, status: 'wartet' })).toBe(
      'wartet auf den Versand'
    )
    expect(outboxStatusText(base)).toBe('gesendet')
  })

  it('die Schnellvorlagen sind kurz und ohne Link', () => {
    for (const text of QUICK_QUESTIONS) {
      expect(text.length).toBeLessThan(120)
      expect(text).not.toMatch(/https?:|www\./)
    }
  })
})

describe('openingHoursError', () => {
  it('prüft Format und Reihenfolge', () => {
    expect(
      openingHoursError({ '2': { opens: '05:30', closes: '13:30' }, '1': null })
    ).toBeNull()
    expect(
      openingHoursError({ '2': { opens: '14:00', closes: '13:30' } })
    ).toMatch(/Dienstag/)
    expect(
      openingHoursError({ '3': { opens: '5:30', closes: '13:30' } })
    ).toMatch(/HH:MM/)
  })
})
