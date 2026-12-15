/**
 * TASK-096: Zahlen-Wächter - deutsche/englische Schreibweise, Rundung,
 * Ausnahmen, Daten. Erfundene Werte.
 */
const {
  buildSupport,
  candidates,
  unsupportedNumbers,
} = require('../../src/services/assistent-zahlen.core')

const TODAY = '2026-12-16'
const RESULT = JSON.stringify({
  von: '2026-12-14',
  bis: '2026-12-15',
  umsatz: 1180,
  umsatzText: '1.180,00 €',
  durchschnittBon: 6.56,
  bons: 180,
  prozent: -12.1,
  differenzText: '-162,50 €',
  gross: 12345.5,
})
const support = (extra = {}) =>
  buildSupport({
    sources: [RESULT],
    questions: ['Wie war der Umsatz am 14.12.?'],
    today: TODAY,
    ...extra,
  })
const bad = (answer, extra) => unsupportedNumbers(answer, support(extra))

describe('candidates', () => {
  it('liest deutsche und englische Schreibweise, auch das mehrdeutige 1.234', () => {
    expect(candidates('1.234,56')).toEqual([{ value: 1234.56, decimals: 2 }])
    expect(candidates('1234.56')).toEqual([{ value: 1234.56, decimals: 2 }])
    expect(candidates('1.234').map((c) => c.value)).toEqual([1234, 1.234])
    expect(candidates('7')).toEqual([{ value: 7, decimals: 0 }])
  })
})

describe('unsupportedNumbers', () => {
  it('belegte Zahlen in deutscher Schreibweise, mit Euro und Prozent, bleiben still', () => {
    expect(
      bad('Der Umsatz lag bei 1.180,00 € bei 180 Bons, Ø 6,56 €.')
    ).toEqual([])
    expect(bad('Das sind 162,50 € weniger, also −12,1 %.')).toEqual([])
  })

  it('gerundete Zahlen sind belegt, falsche nicht', () => {
    expect(bad('Etwa 1.180 € und 6,6 € je Bon.')).toEqual([])
    expect(bad('Etwa 1.200 € Umsatz.')).toEqual(['1.200'])
    expect(bad('Es waren 181 Bons.')).toEqual(['181'])
  })

  it('große Zahlen mit Tausenderpunkt und englische Schreibweise der Quelle', () => {
    expect(bad('Brutto 12.345,50 €.')).toEqual([])
    expect(bad('Brutto 12.345,60 €.')).toEqual(['12.345,60'])
  })

  it('ganze Zahlen von 0 bis 10 sind ausgenommen, 11 nicht', () => {
    expect(bad('Es gibt 2 Posten und 10 Bestellungen.')).toEqual([])
    expect(bad('Es gibt 11 Bestellungen.')).toEqual(['11'])
    expect(bad('Etwa 2,5 Stunden.')).toEqual(['2,5'])
  })

  it('Zahlen aus der Frage des Nutzers und das heutige Jahr sind belegt', () => {
    expect(
      bad('Du hast nach 42 gefragt.', { questions: ['Was ist 42?'] })
    ).toEqual([])
    expect(bad('Wir haben 2026.')).toEqual([])
  })

  it('Uhrzeiten werden nicht geprüft', () => {
    expect(bad('Von 05:30 bis 13:15 Uhr.')).toEqual([])
  })

  it('Daten: Ergebnis, Bereich dazwischen, heute und Frage sind belegt, fremde nicht', () => {
    expect(bad('Am 14.12.2026 und 15.12. lag es vorn.')).toEqual([])
    expect(bad('Heute, 16.12.2026, ist Mittwoch.')).toEqual([])
    expect(bad('Am 14.12. war es ruhig.')).toEqual([])
    expect(bad('Am 03.11.2026 war es ruhig.')).toEqual(['03.11.2026'])
    expect(bad('Am 03.11. war es ruhig.')).toEqual(['03.11.'])
    // Tage zwischen frühestem und spätestem Datum eines Ergebnisses
    const week = JSON.stringify({ von: '2026-12-07', bis: '2026-12-13' })
    expect(
      bad('Am Mittwoch, 09.12., war viel los.', { sources: [week] })
    ).toEqual([])
  })

  it('ein Datum zählt nicht zugleich als Zahl (keine Doppelmeldung)', () => {
    expect(bad('Am 03.11.2026 waren es 1.180,00 €.')).toEqual(['03.11.2026'])
  })
})
