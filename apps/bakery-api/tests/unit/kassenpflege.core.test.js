const {
  parseListe,
  zusammenfuehren,
} = require('../../src/services/kassenpflege.core')

const punkt = (key, wert, art = 'preis') => ({
  art,
  key,
  wert,
  titel: `Punkt ${key}`,
})
const liste = (punkte) =>
  parseListe(
    JSON.stringify({
      stand: '2099-01-05',
      kassendaten: ['2098-12-23', '2099-01-05'],
      punkte,
    })
  )

describe('parseListe', () => {
  it('liest die Ausgabe des hq-Skripts', () => {
    const l = liste([punkt('preis:201', 'kasse=1;hq=2')])
    expect(l.stand).toBe('2099-01-05')
    expect(l.kassendaten).toEqual({ von: '2098-12-23', bis: '2099-01-05' })
    expect(l.punkte).toHaveLength(1)
  })

  it.each([
    ['kein JSON', 'kein json'],
    ['ohne punkte', '{"stand":"2099-01-01"}'],
    [
      'unbekannte Art',
      JSON.stringify({ punkte: [punkt('a:1', 'x', 'seltsam')] }),
    ],
    [
      'ohne key',
      JSON.stringify({ punkte: [{ art: 'preis', wert: 'x', titel: 't' }] }),
    ],
    [
      'ohne wert',
      JSON.stringify({ punkte: [{ art: 'preis', key: 'a:1', titel: 't' }] }),
    ],
  ])('weist %s ab', (_name, raw) => {
    expect(parseListe(raw)).toBeNull()
  })
})

describe('zusammenfuehren', () => {
  const erledigt = (wert) => ({
    wert,
    erledigtAm: '2099-01-05T08:00:00.000Z',
    erledigtVon: 'Test',
  })

  it('versteckt abgehakte Punkte mit gleichem Wert', () => {
    const l = liste([
      punkt('preis:201', 'kasse=1;hq=2'),
      punkt('preis:202', 'kasse=3;hq=4'),
    ])
    const r = zusammenfuehren(
      l,
      new Map([['preis:201', erledigt('kasse=1;hq=2')]])
    )
    expect(r.offen.map((p) => p.key)).toEqual(['preis:202'])
    expect(r.erledigt.map((p) => p.key)).toEqual(['preis:201'])
    expect(r.erledigt[0].erledigtVon).toBe('Test')
  })

  it('zeigt einen abgehakten Punkt wieder, wenn sich der Wert ändert', () => {
    const l = liste([punkt('preis:201', 'kasse=1;hq=2.5')])
    const r = zusammenfuehren(
      l,
      new Map([['preis:201', erledigt('kasse=1;hq=2')]])
    )
    expect(r.offen).toHaveLength(1)
    expect(r.erledigt).toHaveLength(0)
  })

  it('trennt Aufgaben von Punkten zur Kenntnis', () => {
    const l = liste([
      punkt('preis:1', 'a'),
      punkt('unklar:2', 'b', 'unklar'),
      punkt('kasse_ohne_hq:3', 'c', 'kasse_ohne_hq'),
    ])
    const r = zusammenfuehren(l, new Map())
    expect(r.offen.map((p) => p.key)).toEqual(['preis:1'])
    expect(r.zurKenntnis.map((p) => p.key)).toEqual([
      'unklar:2',
      'kasse_ohne_hq:3',
    ])
  })

  it('ignoriert Haken zu Punkten, die nicht mehr in der Liste stehen', () => {
    const r = zusammenfuehren(liste([]), new Map([['preis:9', erledigt('x')]]))
    expect(r).toEqual({ offen: [], erledigt: [], zurKenntnis: [] })
  })
})
