import { abholtage, abholzeiten, Abholtage, tagZeit } from './kunde'

jest.mock('./api', () => ({
  client: { get: jest.fn(), post: jest.fn() },
  API_URL: 'http://127.0.0.1:5010',
}))

// Erfundene Woche um Weihnachten: 21.12.2026 ist ein Montag.
const offen = { opens: '08:00', closes: '12:30' }
const wochentabelle = Object.fromEntries(
  [1, 2, 3, 4, 5, 6, 7].map((i) => [i, offen])
)
const HEUTE = '2026-12-20' // Sonntag
const kalender: Abholtage = {
  '2026-12-20': offen,
  '2026-12-21': null, // Montag: Ruhetag
  '2026-12-22': offen,
  '2026-12-23': offen,
  '2026-12-24': offen,
  '2026-12-25': null, // Feiertag
  '2026-12-26': null, // Feiertag
  '2026-12-27': offen,
}

describe('Abholtage aus dem Bäckereikalender', () => {
  it('bietet einen geschlossenen Montag und einen Feiertag nie an', () => {
    const tage = abholtage(wochentabelle, HEUTE, '06:00', kalender)
    expect(tage).toEqual(
      expect.arrayContaining(['2026-12-22', '2026-12-24', '2026-12-27'])
    )
    expect(tage).not.toContain('2026-12-21')
    expect(tage).not.toContain('2026-12-25')
    expect(tage).not.toContain('2026-12-26')
  })

  it('gibt für einen geschlossenen Tag keine Uhrzeiten', () => {
    expect(
      abholzeiten(wochentabelle, '2026-12-25', HEUTE, '06:00', kalender)
    ).toEqual([])
    expect(
      abholzeiten(wochentabelle, '2026-12-24', HEUTE, '06:00', kalender)
    ).toContain('08:00')
  })

  it('fällt ohne das Feld auf die Wochentabelle zurück (ältere VM)', () => {
    const tage = abholtage(wochentabelle, HEUTE, '06:00')
    expect(tage).toContain('2026-12-21')
    expect(tage).toContain('2026-12-25')
  })

  it('zählt mit dem Feld nur die Tabelle: Tage außerhalb des Fensters sind zu (wie bei der VM)', () => {
    expect(tagZeit(wochentabelle, '2027-03-01', kalender)).toBeNull()
    expect(tagZeit(wochentabelle, '2026-12-25', kalender)).toBeNull()
    expect(tagZeit(wochentabelle, '2026-12-24', kalender)).toEqual(offen)
    expect(tagZeit(wochentabelle, '2027-03-01')).toEqual(offen)
  })
})
