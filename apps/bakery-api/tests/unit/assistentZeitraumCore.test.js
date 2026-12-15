/**
 * TASK-096: Zeiträume des Assistenten - der Kalender rechnet, nie das Modell.
 * Heute ist in allen Fällen Dienstag, der 2026-12-15.
 */
const core = require('../../src/services/assistent-zeitraum.core')

const TODAY = '2026-12-15'
const r = (spec, today = TODAY) => core.resolveZeitraum(spec, today)

describe('Alias', () => {
  it.each([
    ['heute', '2026-12-15', '2026-12-15', 'tag'],
    ['gestern', '2026-12-14', '2026-12-14', 'tag'],
    ['vorgestern', '2026-12-13', '2026-12-13', 'tag'],
    ['morgen', '2026-12-16', '2026-12-16', 'tag'],
    ['uebermorgen', '2026-12-17', '2026-12-17', 'tag'],
    ['diese_woche', '2026-12-14', '2026-12-20', 'woche'],
    ['letzte_woche', '2026-12-07', '2026-12-13', 'woche'],
    ['naechste_woche', '2026-12-21', '2026-12-27', 'woche'],
    ['dieser_monat', '2026-12-01', '2026-12-31', 'monat'],
    ['letzter_monat', '2026-11-01', '2026-11-30', 'monat'],
    ['naechster_monat', '2027-01-01', '2027-01-31', 'monat'],
    ['letzte_7_tage', '2026-12-09', '2026-12-15', 'bereich'],
    ['letzte_30_tage', '2026-11-16', '2026-12-15', 'bereich'],
  ])('%s', (alias, von, bis, art) => {
    expect(r({ zeitraum: alias })).toMatchObject({ ok: true, von, bis, art })
  })

  it('Wochen laufen Montag bis Sonntag, auch wenn heute Sonntag ist', () => {
    expect(r({ zeitraum: 'diese_woche' }, '2026-12-20')).toMatchObject({
      von: '2026-12-14',
      bis: '2026-12-20',
    })
    expect(r({ zeitraum: 'letzte_woche' }, '2026-12-14')).toMatchObject({
      von: '2026-12-07',
      bis: '2026-12-13',
    })
  })

  it('Jahres- und Monatswechsel, Schaltjahr', () => {
    expect(r({ zeitraum: 'letzter_monat' }, '2027-01-05')).toMatchObject({
      von: '2026-12-01',
      bis: '2026-12-31',
    })
    expect(r({ zeitraum: 'naechster_monat' }, '2026-12-31')).toMatchObject({
      von: '2027-01-01',
      bis: '2027-01-31',
    })
    expect(r({ zeitraum: 'dieser_monat' }, '2028-02-10')).toMatchObject({
      bis: '2028-02-29',
      tage: 29,
    })
    expect(r({ zeitraum: 'morgen' }, '2026-12-31').von).toBe('2027-01-01')
  })

  it('Ein Tag nennt den Wochentag, ein Bereich nicht', () => {
    expect(r({ zeitraum: 'gestern' })).toMatchObject({
      wochentag: 'Montag',
      beschreibung: 'Montag, 14.12.2026',
      tage: 1,
    })
    expect(r({ zeitraum: 'diese_woche' })).toMatchObject({
      wochentag: null,
      tage: 7,
      beschreibung: '14.12.2026 bis 20.12.2026',
    })
  })

  it('unbekannter Alias → Fehlermeldung mit der Liste', () => {
    const res = r({ zeitraum: 'uebernaechstes_jahr' })
    expect(res).toMatchObject({ ok: false, reason: 'unknown_alias' })
    expect(res.message).toContain('letzte_woche')
  })
})

describe('Datum und Tag.Monat', () => {
  it('ein ausdrückliches Datum nahe heute gilt', () => {
    expect(r({ datum: '2026-12-03' })).toMatchObject({
      ok: true,
      von: '2026-12-03',
      wochentag: 'Donnerstag',
    })
  })

  it('ein Datum weit weg von heute (falsches Jahr!) wird abgelehnt', () => {
    expect(r({ datum: '2025-12-03' })).toMatchObject({
      ok: false,
      reason: 'implausible_date',
    })
    expect(r({ datum: '2024-12-15' })).toMatchObject({ ok: false })
    expect(r({ datum: '2026-12-15' }).ok).toBe(true)
  })

  it('ungültige Daten', () => {
    for (const datum of ['2026-02-30', '15.12.2026', '2026-13-01', 'morgen'])
      expect(r({ datum })).toMatchObject({ ok: false, reason: 'invalid_date' })
  })

  it('tag_monat wählt das Jahr, das heute am nächsten liegt', () => {
    expect(r({ tag_monat: '24.12.' }).von).toBe('2026-12-24')
    expect(r({ tag_monat: '3.12' }).von).toBe('2026-12-03')
    expect(r({ tag_monat: '2.1.' }).von).toBe('2027-01-02')
    expect(r({ tag_monat: '28.11.' }, '2027-01-05').von).toBe('2026-11-28')
    expect(r({ tag_monat: '29.2.' }, '2028-03-01').von).toBe('2028-02-29')
  })

  it('tag_monat ohne es das Datum gibt, ungültiges Format', () => {
    expect(r({ tag_monat: '31.4.' })).toMatchObject({
      ok: false,
      reason: 'invalid_day_month',
    })
    expect(r({ tag_monat: 'Heiligabend' })).toMatchObject({ ok: false })
  })
})

describe('Eingabeprüfung', () => {
  it('genau eine Angabe', () => {
    expect(r({})).toMatchObject({ ok: false, reason: 'missing' })
    expect(r({ zeitraum: 'heute', datum: '2026-12-15' })).toMatchObject({
      ok: false,
      reason: 'ambiguous',
    })
    expect(r(undefined)).toMatchObject({ ok: false, reason: 'missing' })
  })

  it('verlangt ein gültiges "heute"', () => {
    expect(() => r({ zeitraum: 'heute' }, 'gestern')).toThrow()
  })
})

describe('Richtung für Daten ohne Jahr (tag_monat)', () => {
  const core = require('../../src/services/assistent-zeitraum.core')
  const day = (text, today, direction) =>
    core.resolveZeitraum({ tag_monat: text }, today, direction)

  it('past: das jüngste Datum nicht nach heute, auch über den Jahreswechsel', () => {
    expect(day('10.01.', '2026-12-15', 'past').von).toBe('2026-01-10')
    expect(day('28.12.', '2027-01-05', 'past').von).toBe('2026-12-28')
    expect(day('15.12.', '2026-12-15', 'past').von).toBe('2026-12-15')
    expect(day('29.02.', '2026-03-01', 'past').von).toBe('2024-02-29')
  })

  it('future: das nächste Datum ab heute, höchstens 60 Tage voraus', () => {
    expect(day('10.01.', '2026-12-15', 'future').von).toBe('2027-01-10')
    expect(day('28.12.', '2027-01-05', 'future').von).toBe('2026-12-28')
    expect(day('15.12.', '2026-12-15', 'future').von).toBe('2026-12-15')
    // weiter als 60 Tage voraus: das jüngste vergangene
    expect(day('10.03.', '2026-12-15', 'future').von).toBe('2026-03-10')
  })

  it('ohne Richtung bleibt es beim nächstliegenden Datum', () => {
    expect(day('24.12.', '2026-03-12').von).toBe('2025-12-24')
  })
})

describe('shiftRange', () => {
  const core = require('../../src/services/assistent-zeitraum.core')
  const month = (von, bis) => ({ art: 'monat', von, bis })

  it('Monate: Kalendermonat davor und Vorjahresmonat mit vollen Grenzen', () => {
    expect(
      core.shiftRange(month('2026-11-01', '2026-11-30'), 'vorperiode')
    ).toEqual({
      von: '2026-10-01',
      bis: '2026-10-31',
    })
    expect(
      core.shiftRange(month('2026-12-01', '2026-12-31'), 'ein_jahr_frueher')
    ).toEqual({
      von: '2025-12-01',
      bis: '2025-12-31',
    })
  })

  it('Jahreswechsel, Februar und Schaltjahr', () => {
    expect(
      core.shiftRange(month('2027-01-01', '2027-01-31'), 'vorperiode')
    ).toEqual({
      von: '2026-12-01',
      bis: '2026-12-31',
    })
    expect(
      core.shiftRange(month('2028-03-01', '2028-03-31'), 'vorperiode')
    ).toEqual({
      von: '2028-02-01',
      bis: '2028-02-29',
    })
    expect(
      core.shiftRange(month('2028-02-01', '2028-02-29'), 'ein_jahr_frueher')
    ).toEqual({
      von: '2027-02-01',
      bis: '2027-02-28',
    })
    expect(
      core.shiftRange(month('2027-02-01', '2027-02-28'), 'ein_jahr_frueher')
    ).toEqual({
      von: '2026-02-01',
      bis: '2026-02-28',
    })
  })

  it('Tage und Wochen: 7 Tage, 364 Tage, gleich lange Vorperiode', () => {
    const week = { art: 'woche', von: '2026-12-14', bis: '2026-12-20' }
    expect(core.shiftRange(week, 'eine_woche_frueher')).toEqual({
      von: '2026-12-07',
      bis: '2026-12-13',
    })
    expect(core.shiftRange(week, 'vorperiode')).toEqual({
      von: '2026-12-07',
      bis: '2026-12-13',
    })
    expect(core.shiftRange(week, 'ein_jahr_frueher')).toEqual({
      von: '2025-12-15',
      bis: '2025-12-21',
    })
    expect(
      core.shiftRange({ art: 'tag', von: '2026-12-15', bis: '2026-12-15' }, 'x')
    ).toBeNull()
  })

  it('ein Monat um eine Woche verschoben bleibt eine Tagesverschiebung', () => {
    expect(
      core.shiftRange(month('2026-11-01', '2026-11-30'), 'eine_woche_frueher')
    ).toEqual({
      von: '2026-10-25',
      bis: '2026-11-23',
    })
  })
})
