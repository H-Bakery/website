import { euro, germanDate, germanDay, percent } from './format'

describe('format', () => {
  it('formatiert Datum, Betrag und Quote deutsch', () => {
    expect(germanDate('2026-03-05')).toBe('05.03.2026')
    expect(germanDate(null)).toBe('')
    expect(germanDay('2026-03-06')).toBe('Fr, 06.03.2026')
    expect(euro(12.5).replace(/\s/g, ' ')).toBe('12,50 €')
    expect(percent(0.756)).toBe('76 %')
    expect(percent(null)).toBe('–')
  })
})
