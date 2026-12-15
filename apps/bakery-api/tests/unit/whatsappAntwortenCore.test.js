/**
 * TASK-094: die reinen Regeln der WhatsApp-Antworten (Links, Kennungen,
 * Öffnungszeiten). Synthetisch.
 */
const core = require('../../src/services/whatsapp-antworten.core')

describe('containsLink (mit dem Empfänger abgestimmt)', () => {
  it.each([
    'https://beispiel.de',
    'HTTP://beispiel.de/x',
    'www.beispiel.de',
    'wa.me/4915100000000',
    'shop.dev',
    'evil.page/x',
    'bit.do/x',
    'mail an a@beispiel.com',
    'Danke.Es', // Fehlalarm ist gewollt (fail-safe)
    'beispiel​.de', // mit Zero-Width-Zeichen getarnt
  ])('lehnt ab: %s', (text) => {
    expect(core.containsLink(text)).toBe(true)
  })

  it.each([
    'z.B. morgen',
    '2.50 €',
    'Nr. W-AB23',
    'Mo.-Fr. 5.30 Uhr',
    'Bis 10.12.2026 abholbar.',
    'Hallo, bitte Sorte wählen. Danke',
  ])('lässt durch: %s', (text) => {
    expect(core.containsLink(text)).toBe(false)
  })
})

describe('validateReplyText', () => {
  it('trimmt, zählt Zeichen (nicht Bytes) und nennt den Grund auf Deutsch', () => {
    expect(core.validateReplyText('  Hallo  ')).toEqual({
      ok: true,
      text: 'Hallo',
    })
    expect(core.validateReplyText('ä'.repeat(1000)).ok).toBe(true)
    expect(core.validateReplyText('ä'.repeat(1001)).error).toBe('text_too_long')
    expect(core.validateReplyText('www.beispiel.de').message).toMatch(
      /keine Links oder Web-Adressen; nach einem Punkt bitte ein Leerzeichen/
    )
    expect(core.validateReplyText(5).ok).toBe(false)
  })
})

describe('Kennungen', () => {
  it('nur Einzelchats', () => {
    expect(core.normalizeChatJid('4915100000000@s.whatsapp.net')).not.toBeNull()
    expect(core.normalizeChatJid('123456789012@lid')).not.toBeNull()
    for (const bad of ['1203@g.us', 'status@broadcast', '', 5, null, 'a@b']) {
      expect(core.normalizeChatJid(bad)).toBeNull()
    }
  })
  it('messageKey: id und remoteJid Pflicht, participant optional', () => {
    expect(core.normalizeMessageKey({ id: 'A', remoteJid: 'x@lid' })).toEqual({
      id: 'A',
      remoteJid: 'x@lid',
    })
    expect(core.normalizeMessageKey({ id: 'A' })).toBeNull()
    expect(
      core.normalizeMessageKey({ id: 'A', remoteJid: 'x', participant: 3 })
    ).toBeNull()
  })
})

describe('Öffnungszeiten', () => {
  const hours = core.normalizeOpeningHours({
    2: { opens: '05:30', closes: '13:30' },
  }).hours
  it('füllt fehlende Tage als geschlossen auf und prüft Zeiten', () => {
    expect(hours[1]).toBeNull()
    expect(
      core.normalizeOpeningHours({ 2: { opens: '14:00', closes: '13:00' } }).ok
    ).toBe(false)
    expect(core.normalizeOpeningHours({ 8: null }).ok).toBe(false)
  })
  it('rechnet in Berlin (Sommer-/Winterzeit) und kennt geschlossene Tage', () => {
    // Dienstag 2026-11-17 05:29 / 05:30 Berlin (Winterzeit = UTC+1)
    expect(core.isOpenAt(hours, new Date('2026-11-17T04:29:00Z'), false)).toBe(
      false
    )
    expect(core.isOpenAt(hours, new Date('2026-11-17T04:30:00Z'), false)).toBe(
      true
    )
    expect(core.isOpenAt(hours, new Date('2026-11-17T12:30:00Z'), false)).toBe(
      false
    )
    // Sommerzeit (UTC+2): 05:30 Berlin = 03:30 UTC
    expect(core.isOpenAt(hours, new Date('2026-06-16T03:30:00Z'), false)).toBe(
      true
    )
    // Feiertag/Ruhetag
    expect(core.isOpenAt(hours, new Date('2026-11-17T08:00:00Z'), true)).toBe(
      false
    )
    // nicht eingerichtet: immer offen
    expect(core.isOpenAt(null, new Date('2026-11-16T22:00:00Z'), true)).toBe(
      true
    )
  })
})
