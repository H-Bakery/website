/**
 * TASK-096: die feste Zieltabelle - URLs baut nur sie, nie das Modell.
 */
const core = require('../../src/services/assistent-ziele.core')

describe('buildZielUrl', () => {
  it('baut Pfad, Suchparameter und Anker aus der Tabelle', () => {
    expect(core.buildZielUrl('kassentag', { datum: '2026-12-14' })).toEqual({
      ok: true,
      id: 'kassentag',
      label: 'Kassenabschluss 14.12.',
      url: '/admin/reports/2026-12-14?assist=kasse-kennzahlen',
      anker: 'kasse-kennzahlen',
    })
    expect(
      core.buildZielUrl(
        'vorbestellungen_tag',
        { datum: '2026-12-16' },
        'vorbestellungen-summen'
      ).url
    ).toBe('/admin/preorders/tag?date=2026-12-16&assist=vorbestellungen-summen')
    expect(core.buildZielUrl('heute').url).toBe('/admin?assist=heute-karten')
    expect(core.buildZielUrl('rezepte').url).toBe('/admin/rezepte')
  })

  it('optionale Parameter dürfen fehlen', () => {
    expect(core.buildZielUrl('dienstplan', {}).url).toBe(
      '/admin/dienstplan?assist=wer-ist-da'
    )
    expect(core.buildZielUrl('dienstplan', { datum: '2026-12-14' }).url).toBe(
      '/admin/dienstplan?woche=2026-12-14&assist=wer-ist-da'
    )
  })

  it.each([
    ['gibt-es-nicht', {}, null, 'unknown_target'],
    ['kassentag', {}, null, 'missing_param'],
    ['kassentag', { datum: '2026-02-30' }, null, 'invalid_param'],
    ['kassentag', { datum: '../../etc' }, null, 'invalid_param'],
    ['kassentag', { datum: 20261214 }, null, 'invalid_param'],
    ['kassentag', { datum: '2026-12-14', x: '1' }, null, 'unknown_param'],
    ['kassentag', { datum: '2026-12-14' }, 'frei-erfunden', 'unknown_anchor'],
    ['finanzen_monat', { monat: '2026-13' }, null, 'invalid_param'],
    ['heute', { datum: '2026-12-14' }, null, 'unknown_param'],
  ])('verwirft %s %j %s', (id, params, anker, reason) => {
    expect(core.buildZielUrl(id, params, anker)).toEqual({ ok: false, reason })
  })

  it('jedes Ziel ist ohne Fehler baubar (mit Beispielwerten)', () => {
    for (const ziel of core.ZIELE) {
      const params = {}
      for (const [name, type] of Object.entries(ziel.params))
        params[name] = type === 'monat' ? '2026-11' : '2026-12-14'
      expect(core.buildZielUrl(ziel.id, params)).toMatchObject({ ok: true })
      for (const anker of ziel.anker)
        expect(core.buildZielUrl(ziel.id, params, anker)).toMatchObject({
          ok: true,
          anker,
        })
    }
  })

  it('IDs, Pfade und Anker sind eindeutig und nur Inhaber-Seiten unter /admin', () => {
    const ids = core.ZIELE.map((z) => z.id)
    expect(new Set(ids).size).toBe(ids.length)
    const anker = core.ZIELE.flatMap((z) => z.anker)
    expect(new Set(anker).size).toBe(anker.length)
    for (const ziel of core.ZIELE) expect(ziel.path).toMatch(/^\/admin(\/|$)/)
  })
})

describe('matchZielUrl', () => {
  it('erkennt jede gebaute URL wieder', () => {
    for (const ziel of core.ZIELE) {
      const params = {}
      for (const [name, type] of Object.entries(ziel.params))
        params[name] = type === 'monat' ? '2026-11' : '2026-12-14'
      const built = core.buildZielUrl(ziel.id, params)
      expect(core.matchZielUrl(built.url)).toEqual({
        ok: true,
        id: ziel.id,
        anker: built.anker,
      })
    }
  })

  it.each([
    '/admin/users',
    '/admin/reports/2026-12-14?assist=erfunden',
    '/admin/reports/2026-02-30',
    '/admin/reports/2026-12-14?x=1',
    '/admin/reports/2026-12-14?assist=kasse-liste',
    '/admin//reports',
    '/admin/reports/../users',
    '/admin?assist=heute-karten&assist=heute-karten',
    '/admin?assist=heute-karten#x',
    'https://fremd.example/admin',
    '//fremd.example/admin',
    '/admin/reports/2026-12-14%2e',
    '',
    null,
  ])('verwirft %s', (url) => {
    expect(core.matchZielUrl(url)).toEqual({ ok: false })
  })
})

describe('searchZiele', () => {
  it('findet Seiten nach Stichwort, ohne Modell', () => {
    expect(
      core
        .searchZiele('WhatsApp Bestellungen')
        .slice(0, 2)
        .map((h) => h.id)
    ).toContain('whatsapp_eingang')
    expect(core.searchZiele('WhatsApp')[0].id).toBe('whatsapp_eingang')
    expect(core.searchZiele('Wo sind die Rezepte?')[0].id).toBe('rezepte')
    expect(core.searchZiele('Urlaub')[0].id).toBe('dienstplan')
  })

  it('liefert fertige URLs und keine Ziele, die einen Wert brauchen', () => {
    const hits = core.searchZiele('kasse umsatz')
    expect(hits.map((h) => h.id)).toContain('kasse_tage')
    expect(hits.map((h) => h.id)).not.toContain('kassentag')
    for (const hit of hits)
      expect(core.matchZielUrl(hit.url)).toMatchObject({ ok: true })
  })

  it('nichts gefunden / nur Füllwörter / höchstens 5', () => {
    expect(core.searchZiele('xyzzy')).toEqual([])
    expect(core.searchZiele('wie ist das')).toEqual([])
    expect(core.searchZiele('')).toEqual([])
    expect(
      core.searchZiele('rest kasse backzettel finanzen produkte').length
    ).toBeLessThanOrEqual(5)
  })
})
