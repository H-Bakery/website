import { isoWeekKey } from './wochenplanApi'

describe('isoWeekKey', () => {
  it('uses the ISO week and the year of its Thursday', () => {
    expect(isoWeekKey('2026-12-21')).toBe('2026-W52')
    expect(isoWeekKey('2026-12-27')).toBe('2026-W52')
    expect(isoWeekKey('2026-12-28')).toBe('2026-W53')
    expect(isoWeekKey('2027-01-03')).toBe('2026-W53')
    expect(isoWeekKey('2027-01-04')).toBe('2027-W01')
    expect(isoWeekKey('2024-12-30')).toBe('2025-W01')
  })
})
