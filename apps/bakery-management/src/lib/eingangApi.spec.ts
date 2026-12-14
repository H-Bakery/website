import { formatAgo } from './eingangApi'

describe('formatAgo', () => {
  const now = Date.parse('2026-11-12T10:00:00.000Z')
  it.each([
    ['2026-11-12T10:00:00.000Z', 'gerade eben'],
    ['2026-11-12T09:55:00.000Z', 'vor 5 Min.'],
    ['2026-11-12T07:00:00.000Z', 'vor 3 Std.'],
    ['2026-11-11T09:00:00.000Z', 'vor 1 Tag'],
    ['2026-11-09T10:00:00.000Z', 'vor 3 Tagen'],
    ['2026-11-12T10:05:00.000Z', 'gerade eben'],
    ['kaputt', ''],
  ])('%s → %s', (iso, text) => {
    expect(formatAgo(iso, now)).toBe(text)
  })
})
