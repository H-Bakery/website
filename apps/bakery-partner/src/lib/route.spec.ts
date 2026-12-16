import { parseHash } from './route'

describe('parseHash', () => {
  it.each([
    ['', { name: 'start' }],
    ['#/', { name: 'start' }],
    ['#/bestellungen', { name: 'bestellungen' }],
    ['#/bestellungen/b12', { name: 'bestellung', ref: 'b12' }],
    ['#/bestellungen/v3', { name: 'bestellung', ref: 'v3' }],
    ['#/bestellungen/neu', { name: 'bestellung-neu', fromRef: null }],
    ['#/bestellungen/neu?von=b7', { name: 'bestellung-neu', fromRef: 'b7' }],
    ['#/rechnungen', { name: 'rechnungen' }],
    ['#/backschrank', { name: 'backschrank' }],
    [
      '#einladung=pi_abc-DEF_123',
      { name: 'einladung', token: 'pi_abc-DEF_123' },
    ],
    ['#/bestellungen/../../x', { name: 'bestellungen' }],
    ['#/unbekannt', { name: 'start' }],
  ])('%s', (hash, expected) => {
    expect(parseHash(hash)).toEqual(expected)
  })
})
