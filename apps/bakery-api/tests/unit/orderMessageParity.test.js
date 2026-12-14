/**
 * Parität zum Filter des Empfängers (TASK-093): Was der Empfänger als
 * Warenkorb-Bestellung weiterreicht, muss die API annehmen - sonst geht die
 * Bestellung verloren. Der Filter selbst liegt auf der Box (nicht in diesem
 * Repo); hier steht seine Regel als Spiegel und eine Tabelle der Varianten.
 * Synthetische Namen.
 */
const { parseOrderMessage } = require('../../src/services/order-message.core')

// Spiegel von `classify()` des Empfängers (Kopfzeile in IRGENDEINER Zeile).
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const HEADER = /^hallo,?\s+ich\s+möchte\s+vorbestellen\s*[:.]?$/iu
const REFERENCE = new RegExp(
  `^bestell[-\\s]?nr\\.?\\s*:?\\s*w-([${ALPHABET}]{4})(?![a-z0-9])`,
  'iu'
)
function receiverForwards(text) {
  const lines = text
    .normalize('NFC')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .replace(/[\u00A0\u2007\u202F]/gu, ' ')
    .split(/\r\n|\r|\n|[\u2028\u2029]/u)
    .map((l) =>
      l
        .replace(/[*_~`]/gu, '')
        .replace(/\s+/gu, ' ')
        .replace(/^(>\s*)+/u, '')
        .trim()
    )
  return (
    lines.some((l) => HEADER.test(l)) && lines.some((l) => REFERENCE.test(l))
  )
}

const base = [
  'Hallo, ich möchte vorbestellen:',
  '',
  '2× Beispielweck – Mohn',
  '',
  'Abholung: Samstag, 28.11.2026, 09:30 Uhr',
  'Abholort: Laden',
  'Name: Erika Beispielfrau',
  '',
  'Summe ca. 4,80 € (bezahlt wird bei Abholung)',
  'Bestell-Nr. W-7K3F',
]
const text = base.join('\n')
const cases = {
  plain: text,
  greetingAbove: 'Guten Tag!\n' + text,
  quoted: '> Antwort\n' + text,
  quotedBlock: '> Wie war das?\n> Danke\n\n' + text,
  headerNoSpaceComma: text.replace('Hallo,', 'Hallo'),
  refMissingNr: text.replace('Bestell-Nr. ', 'Bestellnr: '),
  refLower: text.replace('W-7K3F', 'w-7k3f'),
  refNoSpace: text.replace('Bestell-Nr. W', 'Bestell-Nr.W'),
  refInLine: text.replace('W-7K3F', 'W-7K3F danke'),
  refBold: text.replace('Bestell-Nr. W-7K3F', '*Bestell-Nr. W-7K3F*'),
  headerNoColon: text.replace('vorbestellen:', 'vorbestellen'),
  headerDot: text.replace('vorbestellen:', 'vorbestellen.'),
  crlf: base.join('\r\n'),
  headerCaps: text.replace(
    'Hallo, ich möchte vorbestellen:',
    'HALLO, ICH MÖCHTE VORBESTELLEN:'
  ),
  headerNbsp: text.replace('Hallo, ich', 'Hallo,\u00a0ich'),
  headerNfd: text.replace('ö', 'ö'),
  headerUnderscore: text.replace('Hallo,', '_Hallo,_'),
  headerTab: text.replace('Hallo, ich', 'Hallo,\tich'),
  zwsp: '\u200b' + text,
  bom: '\ufeff' + text,
  trailingAfterRef: text + '\nDanke!',
  greetingBothSides: 'Hi!\n' + text + '\nBis Samstag',
}

describe('Parität zum Filter des Empfängers', () => {
  it.each(Object.entries(cases))('%s', (_name, value) => {
    expect(receiverForwards(value)).toBe(true)
    const result = parseOrderMessage(value)
    expect(result.ok).toBe(true)
    expect(result.order.reference).toBe('W-7K3F')
    expect(result.order.items).toHaveLength(1)
    expect(result.order.name).toBe('Erika Beispielfrau')
  })

  it('nur Kopfzeile und Bestell-Nr. wird mit Hinweis „keine Positionen“ gespeichert', () => {
    const value = 'Hallo, ich möchte vorbestellen:\nBestell-Nr. W-7K3F'
    expect(receiverForwards(value)).toBe(true)
    expect(parseOrderMessage(value).order.problems).toContain('no_items')
  })

  it('Text vor der Kopfzeile steht in unparsed (Eintrag wird markiert)', () => {
    expect(parseOrderMessage(cases.greetingAbove).order.unparsed).toEqual([
      'Guten Tag!',
    ])
    expect(parseOrderMessage(cases.quotedBlock).order.unparsed).toEqual([
      'Wie war das?',
      'Danke',
    ])
  })

  it('was der Empfänger nicht weiterreicht, wird auch nicht gespeichert', () => {
    for (const value of [
      'Hallo, ich möchte vorbestellen:\n2× Beispielweck',
      '2 Weck für Samstag',
      text.replace('W-7K3F', 'W-7K'),
    ]) {
      expect(receiverForwards(value)).toBe(false)
      expect(parseOrderMessage(value).ok).toBe(false)
    }
  })
})
