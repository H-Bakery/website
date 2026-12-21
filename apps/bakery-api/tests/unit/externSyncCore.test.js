/**
 * Vertrag des Abgleichs Box <-> VM (TASK-111 T1): Schemas, `version()`,
 * Signatur-Text mit festen Vektoren, Zeit- und Nonce-Regeln, Rückfrage-Text.
 * Nur synthetische Daten.
 */
const crypto = require('crypto')

const core = require('../../src/services/extern-sync.core')

const HASH = 'a'.repeat(64)
const UID = 'AAAAAAAAAAAAAAAAAAAAAA'
const UID2 = 'BBBBBBBBBBBBBBBBBBBBBB'
const INSTANZ = 'CCCCCCCCCCCCCCCCCCCCCC'
const NONCE = 'DDDDDDDDDDDDDDDDDDDDDD'
const QR = 'E'.repeat(43)
const SIG = 'F'.repeat(86)

const tag = { opens: '06:00', closes: '13:00' }
const zustand = {
  stempel: [{ regelId: 1, stand: 3 }],
  eingeloest: [{ gutscheinId: 4, am: '2027-03-01' }],
  verlauf: [
    {
      art: 'stempel',
      anzahl: 1,
      am: '2027-03-01T08:12:00.000Z',
      text: '1 Stempel',
    },
  ],
}
const kartenZeile = () => {
  const z = { kartennummer: 'K7Q4M2', status: 'aktiv', zustand }
  return { ...z, version: core.zeilenVersion(z) }
}
const kennung = {
  instanz: INSTANZ,
  uid: UID,
  kartennummer: 'K7Q4M2',
  bestellId: 'abcdefgh12',
}
const statusZeile = (extra = {}) => {
  const z = {
    ...kennung,
    status: 'rueckfrage',
    rueckfrage: 'Passt Dienstag um 9 Uhr?',
    bestaetigt: null,
    reference: 'A-K7Q4',
    ...extra,
  }
  return { ...z, version: core.zeilenVersion(z) }
}

describe('version()', () => {
  it('ist unabhängig von der Reihenfolge der Schlüssel', () => {
    const a = { x: 1, y: { b: [1, 2, { q: 1, p: 2 }], a: 'ä' } }
    const b = { y: { a: 'ä', b: [1, 2, { p: 2, q: 1 }] }, x: 1 }
    expect(core.version(a)).toBe(core.version(b))
    expect(core.version(a)).toMatch(/^[0-9a-f]{64}$/)
  })
  it('ändert sich mit dem Inhalt und der Listenreihenfolge', () => {
    expect(core.version({ a: [1, 2] })).not.toBe(core.version({ a: [2, 1] }))
    expect(core.version({ a: 1 })).not.toBe(core.version({ a: '1' }))
  })
  it('hat feste Vektoren', () => {
    expect(core.kanonisch({ b: 1, a: [true, null, 'x'] })).toBe(
      '{"a":[true,null,"x"],"b":1}'
    )
    expect(core.version({})).toBe(
      crypto.createHash('sha256').update('{}').digest('hex')
    )
    expect(core.version({ a: 1 })).toBe(
      '015abd7f5cc57a2dd94b7590f04ad8084273905ee33ec5cebeae62276a97f862'
    )
  })
  it('lässt undefined weg und lehnt Unbrauchbares ab', () => {
    expect(core.version({ a: 1, b: undefined })).toBe(core.version({ a: 1 }))
    expect(() => core.version({ a: NaN })).toThrow()
    expect(() => core.version({ a: new Date() })).toThrow()
    expect(() => core.version(() => 1)).toThrow()
  })
  it('zeilenVersion lässt das eigene Feld version aus', () => {
    expect(core.zeilenVersion({ a: 1, version: 'x' })).toBe(
      core.version({ a: 1 })
    )
  })
  it('inhaltHash: leerer Körper = Hash von nichts', () => {
    expect(core.inhaltHash()).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    )
    expect(core.inhaltHash(Buffer.from('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    )
  })
})

describe('Signatur', () => {
  const anfrage = {
    methode: 'PUT',
    pfad: '/api/sync/v1/karten?x=1',
    zeit: 1798761600,
    nonce: NONCE,
    inhalt: HASH,
  }
  it('Text der Anfrage (fester Vektor)', () => {
    expect(core.signaturText('anfrage', anfrage)).toBe(
      `BAKERY-SYNC-1\nPUT\n/api/sync/v1/karten?x=1\n1798761600\n${NONCE}\n${HASH}`
    )
  })
  it('Text der Antwort (fester Vektor)', () => {
    expect(
      core.signaturText('antwort', {
        nonce: NONCE,
        status: 200,
        instanz: INSTANZ,
        inhalt: HASH,
      })
    ).toBe(`BAKERY-SYNC-1-ANTWORT\n${NONCE}\n200\n${INSTANZ}\n${HASH}`)
  })
  it.each([
    ['methode klein', { methode: 'put' }],
    ['Zeilenumbruch im Pfad', { pfad: '/a\nPUT' }],
    ['Leerzeichen im Pfad', { pfad: '/a b' }],
    ['Pfad ohne Schrägstrich', { pfad: 'a' }],
    ['Nonce zu kurz', { nonce: 'abc' }],
    ['Hash zu kurz', { inhalt: 'abc' }],
    ['Hash groß', { inhalt: 'A'.repeat(64) }],
    ['Zeit negativ', { zeit: -1 }],
  ])('wirft bei ungültigem Feld: %s', (_name, extra) => {
    expect(() =>
      core.signaturText('anfrage', { ...anfrage, ...extra })
    ).toThrow()
  })
  it('wirft bei falscher Art oder ungültiger Antwort', () => {
    expect(() => core.signaturText('x', {})).toThrow()
    expect(() =>
      core.signaturText('antwort', {
        nonce: NONCE,
        status: 99,
        instanz: INSTANZ,
        inhalt: HASH,
      })
    ).toThrow()
  })
  it('signiert und prüft mit Ed25519; Fälschungen fallen durch', () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
    const other = crypto.generateKeyPairSync('ed25519')
    const text = core.signaturText('anfrage', anfrage)
    const sig = core.signiere(privateKey, text)
    expect(sig).toMatch(/^[A-Za-z0-9_-]{86}$/)
    expect(core.pruefeSignatur(publicKey, text, sig)).toBe(true)
    expect(core.pruefeSignatur(publicKey, text + 'x', sig)).toBe(false)
    expect(core.pruefeSignatur(other.publicKey, text, sig)).toBe(false)
    expect(core.pruefeSignatur(publicKey, text, SIG)).toBe(false)
    expect(core.pruefeSignatur(publicKey, text, 'kurz')).toBe(false)
    expect(core.pruefeSignatur('kein Schlüssel', text, sig)).toBe(false)
  })
})

describe('Kopfzeilen, Zeit, Nonce', () => {
  const kopf = {
    'x-bakery-zeit': '1798761600',
    'x-bakery-nonce': NONCE,
    'x-bakery-inhalt': HASH,
    'x-bakery-signatur': SIG,
  }
  it('liest gültige Kopfzeilen', () => {
    expect(core.leseAnfrageKopf(kopf)).toEqual({
      ok: true,
      value: { zeit: 1798761600, nonce: NONCE, inhalt: HASH, signatur: SIG },
    })
  })
  it.each([
    ['x-bakery-zeit', 'gestern'],
    ['x-bakery-zeit', undefined],
    ['x-bakery-nonce', 'kurz'],
    ['x-bakery-inhalt', 'Z'.repeat(64)],
    ['x-bakery-signatur', 'x'.repeat(85)],
    ['x-bakery-signatur', [SIG, SIG]],
  ])('lehnt %s = %j ab', (name, wert) => {
    expect(core.leseAnfrageKopf({ ...kopf, [name]: wert }).ok).toBe(false)
  })
  it('Zeitfenster ±300 s', () => {
    expect(core.ZEITFENSTER_S).toBe(300)
    expect(core.zeitImFenster(1000, 1300)).toBe(true)
    expect(core.zeitImFenster(1000, 700)).toBe(true)
    expect(core.zeitImFenster(1000, 1301)).toBe(false)
    expect(core.zeitImFenster(1000, 699)).toBe(false)
    expect(core.zeitImFenster(NaN, 1000)).toBe(false)
  })
  it('Nonce bleibt bis Zeit + 360 s', () => {
    expect(core.NONCE_AUFBEWAHRUNG_S).toBe(360)
    expect(core.nonceBehaltenBis(1000)).toBe(1360)
  })
  it('hat die Grenzen des Designs', () => {
    expect(core.MAX_LISTE).toBe(200)
    expect(core.MAX_KARTEN_ABHOLEN).toBe(200)
    expect(core.MAX_BESTELLUNGEN_ABHOLEN).toBe(50)
    expect(core.JSON_MAX_BYTES).toBe(1048576)
    expect(core.MEDIEN_TEIL_MAX_BYTES).toBe(4194304)
    expect(core.RUECKFRAGE_MAX_ZEICHEN).toBe(500)
    expect(core.MEDIEN_TTL_MIN).toBe(60)
    expect(core.BOX_STILL_MIN).toBe(15)
    expect(core.SNAPSHOT_MAX_ALTER_TAGE).toBe(7)
  })
})

describe('Rückfrage-Text', () => {
  it('nimmt normalen Text an (Umbruch erlaubt)', () => {
    expect(core.validateRueckfrage('Passt 9 Uhr?\nBitte melden.').ok).toBe(true)
  })
  it.each([
    ['leer', '  '],
    ['501 Zeichen', 'x'.repeat(501)],
    ['Steuerzeichen', 'a\u0000b'],
    ['C1-Zeichen', 'a\u0085b'],
    ['Link', 'Siehe https://shop.example/x'],
    ['Link ohne http', 'Siehe shop.dev'],
    ['Link mit Zero-Width', 'www\u200b.shop.example'],
    ['Zahl', 5],
  ])('lehnt ab: %s', (_n, text) => {
    expect(core.validateRueckfrage(text).ok).toBe(false)
  })
  it('500 Zeichen gehen, gezählt als Zeichen (Emoji = 1)', () => {
    expect(core.validateRueckfrage('😀'.repeat(500)).ok).toBe(true)
    expect(core.validateRueckfrage('😀'.repeat(501)).ok).toBe(false)
  })
  it('„Nr. W-AB23“ und „2.50 €“ sind keine Links', () => {
    expect(core.validateRueckfrage('Nr. W-AB23 kostet 2.50 €').ok).toBe(true)
  })
})

describe('Schemas: Gültiges geht, unbekannte Felder fallen weg', () => {
  const gueltig = {
    halloAnfrage: {},
    halloAntwort: {
      instanz: INSTANZ,
      zeit: '2027-03-01T08:00:00.000Z',
      versionen: { sortiment: HASH, zeiten: null, kundenkarte: HASH },
      wartend: { karten: 1, bestellungen: 2 },
      aeltesteWartendeAm: null,
      freierPlatzMb: 1200,
      medien: { anzahl: 0, belegtMb: 0 },
      vollabgleichNoetig: false,
      ereignisse: {
        eingang_voll: 0,
        heute_nicht_online: 1,
        nicht_bereit: 0,
        signatur_abgewiesen: 3,
      },
    },
    snapshotAntwort: { ok: true, version: HASH },
    kartenQuittungAnfrage: { kartennummern: ['K7Q4M2'] },
    quittungAntwort: { ok: true, anzahl: 1 },
    bestellungenQuittungAnfrage: {
      quittungen: [
        {
          uid: UID,
          kartennummer: 'K7Q4M2',
          bestellId: 'abcdefgh12',
          ergebnis: 'eingang',
          reference: 'A-K7Q4',
        },
        {
          uid: UID2,
          kartennummer: 'K7Q4M2',
          bestellId: 'abcdefgh13',
          ergebnis: 'ungueltig',
          reference: null,
        },
      ],
    },
    kartenAnfrage: { karten: [kartenZeile()] },
    kartenAntwort: {
      ergebnisse: [{ kartennummer: 'K7Q4M2', ergebnis: 'unbekannt' }],
    },
    registerAnfrage: {
      karten: [
        {
          kartennummer: 'ZK7Q4M',
          geheimnisHash: HASH,
          qrSchluessel: QR,
          status: 'gesperrt',
        },
      ],
      ersetzen: true,
    },
    registerAntwort: {
      ergebnisse: [{ kartennummer: 'ZK7Q4M', ergebnis: 'ersetzt' }],
    },
    statusAnfrage: {
      bestellungen: [
        statusZeile(),
        statusZeile({
          status: 'bestaetigt',
          rueckfrage: null,
          bestaetigt: {
            abholtag: '2027-03-03',
            abholzeit: null,
            storniert: false,
          },
        }),
        { ...kennung, geloescht: true },
      ],
    },
    statusAntwort: { ergebnisse: [{ uid: UID, ergebnis: 'abweichend' }] },
    standKartenAntwort: {
      art: 'karten',
      eintraege: [{ kartennummer: 'K7Q4M2', version: HASH }],
      weiter: 'K7Q4M2',
    },
    standBestellungenAntwort: {
      art: 'bestellungen',
      eintraege: [{ uid: UID, version: HASH }],
      weiter: null,
    },
    medienAnlegenAnfrage: {
      sha256: HASH,
      groesse: 5 * 1024 * 1024,
      mime: 'image/jpeg',
      teile: 2,
      zweck: 'meta',
    },
    medienAnlegenAntwort: { id: UID },
    medienTeilAntwort: { ok: true },
    medienFertigAntwort: {
      url: `https://shop.example/api/extern/medien/${QR}`,
      gueltigBis: '2027-03-01T09:00:00.000Z',
    },
    medienLoeschenAntwort: { ok: true },
  }

  it('deckt jede Nachricht ab', () => {
    expect(Object.keys(gueltig).sort()).toEqual([...core.NACHRICHTEN].sort())
  })
  it.each(Object.keys(gueltig))('%s: gültig, Fremdfeld fällt weg', (name) => {
    const r = core.pruefeNachricht(name, gueltig[name])
    expect(r.ok).toBe(true)
    expect(r.value).toEqual(gueltig[name])
    const mitFremd = core.pruefeNachricht(name, { ...gueltig[name], boese: 1 })
    expect(mitFremd.ok).toBe(true)
    expect(mitFremd.value).not.toHaveProperty('boese')
  })
  it('wirft bei unbekanntem Namen', () => {
    expect(() => core.pruefeNachricht('gibtsnicht', {})).toThrow()
  })
  it('lehnt Nicht-Objekte und null ab', () => {
    for (const bad of [null, [], 'x', 5, undefined]) {
      expect(core.pruefeNachricht('kartenAnfrage', bad).ok).toBe(false)
    }
  })

  // Tabellentests: je Feld eine Verletzung, der Pfad steht in der Meldung
  const verletzungen = [
    [
      'kartenAnfrage',
      (b) => (b.karten[0].kartennummer = 'k7q4m2'),
      'karten[0].kartennummer',
    ],
    [
      'kartenAnfrage',
      (b) => (b.karten[0].kartennummer = 'K7Q4M'),
      'karten[0].kartennummer',
    ],
    [
      'kartenAnfrage',
      (b) => (b.karten[0].kartennummer = 'K0Q4M2'),
      'karten[0].kartennummer',
    ],
    ['kartenAnfrage', (b) => (b.karten[0].status = 'weg'), 'karten[0].status'],
    ['kartenAnfrage', (b) => delete b.karten[0].zustand, 'karten[0].zustand'],
    [
      'kartenAnfrage',
      (b) => (b.karten[0].zustand.stempel[0].stand = 1.5),
      'karten[0].zustand.stempel[0].stand',
    ],
    [
      'kartenAnfrage',
      (b) => (b.karten[0].zustand.stempel[0].stand = '3'),
      'karten[0].zustand.stempel[0].stand',
    ],
    [
      'kartenAnfrage',
      (b) => (b.karten[0].zustand.eingeloest[0].am = '2027-02-30'),
      'karten[0].zustand.eingeloest[0].am',
    ],
    [
      'kartenAnfrage',
      (b) => (b.karten[0].zustand.verlauf[0].am = 'gestern'),
      'karten[0].zustand.verlauf[0].am',
    ],
    [
      'kartenAnfrage',
      (b) => (b.karten[0].zustand.verlauf[0].art = 'x'),
      'karten[0].zustand.verlauf[0].art',
    ],
    [
      'kartenAnfrage',
      (b) => (b.karten[0].zustand.verlauf[0].text = 'x'.repeat(201)),
      'karten[0].zustand.verlauf[0].text',
    ],
    [
      'kartenAnfrage',
      (b) =>
        (b.karten[0].zustand.verlauf = Array(11).fill(
          b.karten[0].zustand.verlauf[0]
        )),
      'karten[0].zustand.verlauf',
    ],
    [
      'kartenAnfrage',
      (b) => (b.karten[0].version = 'xyz'),
      'karten[0].version',
    ],
    ['kartenAnfrage', (b) => (b.karten = 'x'), 'karten'],
    [
      'registerAnfrage',
      (b) => (b.karten[0].geheimnisHash = 'A'.repeat(64)),
      'karten[0].geheimnisHash',
    ],
    [
      'registerAnfrage',
      (b) => (b.karten[0].qrSchluessel = 'kurz'),
      'karten[0].qrSchluessel',
    ],
    ['registerAnfrage', (b) => (b.ersetzen = 'ja'), 'ersetzen'],
    [
      'kartenQuittungAnfrage',
      (b) => (b.kartennummern = ['K7Q4M2', 5]),
      'kartennummern[1]',
    ],
    [
      'bestellungenQuittungAnfrage',
      (b) => (b.quittungen[0].ergebnis = 'ok'),
      'quittungen[0].ergebnis',
    ],
    [
      'bestellungenQuittungAnfrage',
      (b) => (b.quittungen[0].reference = 'W-K7Q4'),
      'quittungen[0].reference',
    ],
    [
      'bestellungenQuittungAnfrage',
      (b) => (b.quittungen[0].uid = 'zu kurz'),
      'quittungen[0].uid',
    ],
    [
      'bestellungenQuittungAnfrage',
      (b) => (b.quittungen[0].bestellId = 'kurz'),
      'quittungen[0].bestellId',
    ],
    [
      'statusAnfrage',
      (b) => (b.bestellungen[0].instanz = 'x'),
      'bestellungen[0].instanz',
    ],
    [
      'statusAnfrage',
      (b) => (b.bestellungen[0].status = 'offen'),
      'bestellungen[0].status',
    ],
    [
      'statusAnfrage',
      (b) => (b.bestellungen[0].rueckfrage = 'x'.repeat(501)),
      'bestellungen[0].rueckfrage',
    ],
    [
      'statusAnfrage',
      (b) => (b.bestellungen[0].rueckfrage = 'Siehe https://x.example'),
      'bestellungen[0].rueckfrage',
    ],
    [
      'statusAnfrage',
      (b) => (b.bestellungen[1].bestaetigt.abholtag = '2027-13-01'),
      'bestellungen[1].bestaetigt.abholtag',
    ],
    [
      'statusAnfrage',
      (b) => (b.bestellungen[1].bestaetigt.abholzeit = '25:00'),
      'bestellungen[1].bestaetigt.abholzeit',
    ],
    [
      'statusAnfrage',
      (b) => (b.bestellungen[1].bestaetigt.storniert = 0),
      'bestellungen[1].bestaetigt.storniert',
    ],
    [
      'statusAnfrage',
      (b) => (b.bestellungen[2].geloescht = false),
      'bestellungen[2].geloescht',
    ],
    [
      'statusAnfrage',
      (b) => delete b.bestellungen[2].uid,
      'bestellungen[2].uid',
    ],
    ['halloAntwort', (b) => (b.instanz = 'x'), 'instanz'],
    ['halloAntwort', (b) => (b.zeit = '2027-03-01'), 'zeit'],
    [
      'halloAntwort',
      (b) => (b.versionen.sortiment = 'x'),
      'versionen.sortiment',
    ],
    ['halloAntwort', (b) => (b.wartend.karten = -1), 'wartend.karten'],
    [
      'halloAntwort',
      (b) => (b.vollabgleichNoetig = 'nein'),
      'vollabgleichNoetig',
    ],
    [
      'halloAntwort',
      (b) => delete b.ereignisse.eingang_voll,
      'ereignisse.eingang_voll',
    ],
    ['standKartenAntwort', (b) => (b.art = 'bestellungen'), 'art'],
    ['standKartenAntwort', (b) => (b.weiter = 'a b'), 'weiter'],
    [
      'standBestellungenAntwort',
      (b) => (b.eintraege[0].version = 'x'),
      'eintraege[0].version',
    ],
    ['medienAnlegenAnfrage', (b) => (b.mime = 'image/png'), 'mime'],
    ['medienAnlegenAnfrage', (b) => (b.sha256 = 'x'), 'sha256'],
    ['medienAnlegenAnfrage', (b) => (b.groesse = 0), 'groesse'],
    ['medienAnlegenAnfrage', (b) => (b.groesse = 9 * 1024 * 1024), 'groesse'],
    ['medienAnlegenAnfrage', (b) => (b.teile = 1), 'teile'],
    ['medienAnlegenAnfrage', (b) => (b.zweck = 'oeffentlich'), 'zweck'],
    ['medienAnlegenAntwort', (b) => (b.id = 'x'), 'id'],
    ['medienFertigAntwort', (b) => (b.gueltigBis = 'bald'), 'gueltigBis'],
  ]
  it.each(verletzungen)('%s: Verletzung → Feld %#', (name, mutate, field) => {
    const body = JSON.parse(JSON.stringify(gueltig[name]))
    mutate(body)
    const r = core.pruefeNachricht(name, body)
    expect(r).toMatchObject({ ok: false, field })
    expect(typeof r.code).toBe('string')
    expect(JSON.stringify(r)).not.toMatch(/https:\/\/x\.example/)
  })

  it('Listen über 200 Einträgen werden abgewiesen, genau 200 gehen', () => {
    const z = kartenZeile()
    expect(
      core.pruefeNachricht('kartenAnfrage', { karten: Array(200).fill(z) }).ok
    ).toBe(true)
    expect(
      core.pruefeNachricht('kartenAnfrage', { karten: Array(201).fill(z) })
    ).toMatchObject({
      ok: false,
      code: 'zu_viele',
      field: 'karten',
    })
    expect(
      core.pruefeNachricht('kartenQuittungAnfrage', {
        kartennummern: Array(201).fill('K7Q4M2'),
      }).ok
    ).toBe(false)
    expect(
      core.pruefeNachricht('statusAnfrage', {
        bestellungen: Array(201).fill({ ...kennung, geloescht: true }),
      }).ok
    ).toBe(false)
  })
  it('Fehlermeldungen nennen nie den Wert', () => {
    const r = core.pruefeNachricht('kartenAnfrage', {
      karten: [{ ...kartenZeile(), status: 'GEHEIMER-WERT' }],
    })
    expect(JSON.stringify(r)).not.toContain('GEHEIMER-WERT')
  })
  it('liest keine geerbten Felder (Prototype)', () => {
    const body = JSON.parse('{"karten":[],"__proto__":{"karten":[1]}}')
    expect(core.pruefeNachricht('kartenAnfrage', body).ok).toBe(true)
  })
})

describe('PUT /karten und /bestellungen/status: Version muss zur Zeile passen', () => {
  it('akzeptiert eine richtige Version', () => {
    expect(core.pruefeKartenAnfrage({ karten: [kartenZeile()] }).ok).toBe(true)
    expect(
      core.pruefeStatusAnfrage({
        bestellungen: [statusZeile(), { ...kennung, geloescht: true }],
      }).ok
    ).toBe(true)
  })
  it('lehnt eine falsche Version ab', () => {
    const z = { ...kartenZeile(), version: HASH }
    expect(core.pruefeKartenAnfrage({ karten: [z] })).toMatchObject({
      ok: false,
      code: 'version',
      field: 'karten[0].version',
    })
    const s = { ...statusZeile(), version: HASH }
    expect(core.pruefeStatusAnfrage({ bestellungen: [s] })).toMatchObject({
      ok: false,
      code: 'version',
      field: 'bestellungen[0].version',
    })
  })
  it('kartenVersion = zeilenVersion einer Zeile ohne version', () => {
    const z = kartenZeile()
    expect(core.kartenVersion(z.kartennummer, z.status, z.zustand)).toBe(
      z.version
    )
  })
})

describe('Snapshots', () => {
  const sortiment = {
    produkte: [
      {
        id: 'kornbrot-500g',
        name: 'Kornbrot 500g',
        category: 'brot',
        price: 2.5,
        short_description: 'Kräftig.',
        description: 'Zeile 1\nZeile 2',
        allergens: ['Gluten'],
        vegan: true,
        seasonal: false,
        image: null,
      },
    ],
  }
  const zeiten = {
    zeiten: { 1: null, 2: tag, 3: tag, 4: tag, 5: tag, 6: tag, 7: null },
    quelle: 'eingestellt',
    abholtage: { '2027-03-02': tag, '2027-03-08': null },
  }
  const kundenkarte = {
    regeln: [
      {
        id: 1,
        name: 'Brotkarte',
        beschreibung: null,
        stempelZiel: 10,
        tageslimit: 2,
        praemie: 'Ein Laib Brot',
      },
    ],
    gutscheine: [
      {
        id: 4,
        titel: 'Frühlingsgruß',
        wert: '−10 %',
        bedingung: null,
        gueltigVon: null,
        gueltigBis: '2027-04-30',
      },
    ],
  }
  const snap = { sortiment, zeiten, kundenkarte }

  it.each(core.SNAPSHOT_ARTEN)('%s: gültig, Version geprüft', (art) => {
    const body = { version: core.version(snap[art]), daten: snap[art] }
    const r = core.pruefeSnapshot(art, body)
    expect(r).toEqual({ ok: true, value: { art, ...body } })
  })
  it.each(core.SNAPSHOT_ARTEN)('%s: falsche Version → version', (art) => {
    expect(
      core.pruefeSnapshot(art, { version: HASH, daten: snap[art] })
    ).toMatchObject({
      ok: false,
      code: 'version',
    })
  })
  it('Fremdfelder fallen vor der Versionsprüfung weg (Hash der geprüften Daten)', () => {
    const daten = {
      ...kundenkarte,
      regeln: [{ ...kundenkarte.regeln[0], stempelHinweis: 'intern' }],
    }
    const r = core.pruefeSnapshot('kundenkarte', {
      version: core.version(kundenkarte),
      daten,
    })
    expect(r.ok).toBe(true)
    expect(JSON.stringify(r.value.daten)).not.toContain('intern')
  })
  it('unbekannte Art', () => {
    expect(
      core.pruefeSnapshot('geheim', { version: HASH, daten: {} })
    ).toMatchObject({
      ok: false,
      field: 'art',
    })
  })
  const bad = [
    ['sortiment', (d) => (d.produkte[0].price = -1), 'daten.produkte[0].price'],
    [
      'sortiment',
      (d) => (d.produkte[0].price = '2,50'),
      'daten.produkte[0].price',
    ],
    ['sortiment', (d) => (d.produkte[0].name = ''), 'daten.produkte[0].name'],
    [
      'sortiment',
      (d) => (d.produkte[0].allergens = [1]),
      'daten.produkte[0].allergens[0]',
    ],
    [
      'sortiment',
      (d) => (d.produkte[0].seasonal = 1),
      'daten.produkte[0].seasonal',
    ],
    [
      'sortiment',
      (d) => (d.produkte[0].description = 'x'.repeat(4001)),
      'daten.produkte[0].description',
    ],
    [
      'zeiten',
      (d) => (d.zeiten[2] = { opens: '6:00', closes: '13:00' }),
      'daten.zeiten.2.opens',
    ],
    ['zeiten', (d) => delete d.zeiten[7], 'daten.zeiten.7'],
    ['zeiten', (d) => (d.quelle = 'geraten'), 'daten.quelle'],
    ['zeiten', (d) => (d.abholtage['morgen'] = null), 'daten.abholtage'],
    [
      'kundenkarte',
      (d) => (d.regeln[0].stempelZiel = 1),
      'daten.regeln[0].stempelZiel',
    ],
    [
      'kundenkarte',
      (d) => (d.regeln[0].tageslimit = 11),
      'daten.regeln[0].tageslimit',
    ],
    [
      'kundenkarte',
      (d) => (d.gutscheine[0].gueltigBis = '2027-4-30'),
      'daten.gutscheine[0].gueltigBis',
    ],
    [
      'kundenkarte',
      (d) => (d.gutscheine[0].wert = 'x'.repeat(13)),
      'daten.gutscheine[0].wert',
    ],
    [
      'kundenkarte',
      (d) => delete d.regeln[0].praemie,
      'daten.regeln[0].praemie',
    ],
  ]
  it.each(bad)('%s: Verletzung %#', (art, mutate, field) => {
    const daten = JSON.parse(JSON.stringify(snap[art]))
    mutate(daten)
    const r = core.pruefeSnapshot(art, { version: core.version(daten), daten })
    expect(r).toMatchObject({ ok: false, field })
  })
  it('Zeiten: mehr als 60 Abholtage werden abgewiesen', () => {
    const daten = JSON.parse(JSON.stringify(zeiten))
    for (let i = 0; i < 61; i += 1) {
      daten.abholtage[`2027-05-${String((i % 28) + 1).padStart(2, '0')}`] = null
      daten.abholtage[`2027-06-${String((i % 28) + 1).padStart(2, '0')}`] = null
      daten.abholtage[`2027-07-${String((i % 28) + 1).padStart(2, '0')}`] = null
    }
    expect(
      core.pruefeSnapshot('zeiten', { version: core.version(daten), daten }).ok
    ).toBe(false)
  })
})

describe('Karten und Bestellungen abholen (tolerant bei Einzelzeilen)', () => {
  const neu = (extra = {}) => ({
    kartennummer: 'K7Q4M2',
    geheimnisHash: HASH,
    qrSchluessel: QR,
    erstelltAm: '2027-03-01T08:00:00.000Z',
    ...extra,
  })
  const jetzt = Date.parse('2027-03-01T09:00:00.000Z')
  it('verwirft kaputte Karten einzeln, nimmt die übrigen', () => {
    const r = core.pruefeKartenNeu(
      {
        karten: [
          neu(),
          neu({ kartennummer: 'ZK7Q4M' }), // Z… gibt die VM nie aus
          neu({ geheimnisHash: 'x' }),
          neu({ kartennummer: 'M2K7Q4' }),
          neu({ erstelltAm: '2027-03-01T09:10:00.000Z' }), // Zukunft
        ],
      },
      { jetzt }
    )
    expect(r.ok).toBe(true)
    expect(r.value.karten.map((k) => k.kartennummer)).toEqual([
      'K7Q4M2',
      'M2K7Q4',
    ])
    expect(r.value.verworfen).toBe(3)
  })
  it('ohne jetzt keine Zeitprüfung; Fremdfelder fallen weg', () => {
    const r = core.pruefeKartenNeu({
      karten: [neu({ erstelltAm: '2099-01-01T00:00:00.000Z', x: 1 })],
    })
    expect(r.value.karten).toHaveLength(1)
    expect(r.value.karten[0]).not.toHaveProperty('x')
  })
  it('zu viele Zeilen oder kaputter Rahmen sind ein Fehler', () => {
    expect(core.pruefeKartenNeu({ karten: Array(201).fill(neu()) }).ok).toBe(
      false
    )
    expect(core.pruefeKartenNeu({ karten: 'x' }).ok).toBe(false)
    expect(core.pruefeKartenNeu(null).ok).toBe(false)
  })

  const eingabe = {
    positionen: [{ produktId: 'kornbrot-500g', menge: 2 }],
    abholtag: '2027-03-03',
    abholzeit: '09:00',
    name: 'Erika Beispielfrau',
    telefon: '+49 151 0000 0000',
    anmerkung: null,
  }
  const best = (extra = {}) => ({
    uid: UID,
    kartennummer: 'K7Q4M2',
    bestellId: 'abcdefgh12',
    reference: 'A-K7Q4',
    eingabe,
    eingegangenAm: '2027-03-01T08:00:00.000Z',
    ...extra,
  })
  it('kaputte Eingabe → eingabe null (wird ungueltig quittiert), kaputter Rahmen → verworfen', () => {
    const r = core.pruefeBestellungenNeu({
      bestellungen: [
        best(),
        best({ uid: UID2, eingabe: { ...eingabe, positionen: 'x' } }),
        best({ uid: 'kurz' }),
        best({ eingabe: null, uid: 'GGGGGGGGGGGGGGGGGGGGGG' }),
      ],
    })
    expect(r.ok).toBe(true)
    expect(r.value.bestellungen.map((b) => b.eingabe !== null)).toEqual([
      true,
      false,
      false,
    ])
    expect(r.value.verworfen).toBe(1)
  })
  it('Eingabe lässt Fremdfelder fallen und Texte unverändert', () => {
    const r = core.pruefeBestellungenNeu({
      bestellungen: [
        best({ eingabe: { ...eingabe, name: 'Zoë\u202e Test', extra: 1 } }),
      ],
    })
    expect(r.value.bestellungen[0].eingabe).not.toHaveProperty('extra')
    expect(r.value.bestellungen[0].eingabe.name).toBe('Zoë\u202e Test')
  })
  it('mehr als 50 Zeilen sind ein Fehler', () => {
    expect(
      core.pruefeBestellungenNeu({ bestellungen: Array(51).fill(best()) }).ok
    ).toBe(false)
    expect(
      core.pruefeBestellungenNeu({ bestellungen: Array(50).fill(best()) }).ok
    ).toBe(true)
  })
  it('begrenzt eingegangenAm auf [jetzt − 15 Tage, jetzt + 5 min]', () => {
    expect(
      core.begrenzeEingegangenAm('2027-03-01T08:00:00.000Z', jetzt)
    ).toEqual({
      wert: '2027-03-01T08:00:00.000Z',
      begrenzt: false,
    })
    expect(
      core.begrenzeEingegangenAm('2026-12-01T08:00:00.000Z', jetzt)
    ).toEqual({
      wert: '2027-02-14T09:00:00.000Z',
      begrenzt: true,
    })
    expect(
      core.begrenzeEingegangenAm('2027-03-01T09:06:00.000Z', jetzt)
    ).toEqual({
      wert: '2027-03-01T09:05:00.000Z',
      begrenzt: true,
    })
    expect(core.begrenzeEingegangenAm('kaputt', jetzt).begrenzt).toBe(true)
  })
  it('eingabeFuerPruefung bringt die bestellId neben die Eingabe', () => {
    expect(core.eingabeFuerPruefung(best())).toMatchObject({
      bestellId: 'abcdefgh12',
      abholtag: '2027-03-03',
    })
  })
})

describe('Abfragen, Medien', () => {
  it('limit beim Abholen', () => {
    expect(core.pruefeAbholenAbfrage('karten', {})).toEqual({
      ok: true,
      value: { limit: 200 },
    })
    expect(core.pruefeAbholenAbfrage('bestellungen', {})).toEqual({
      ok: true,
      value: { limit: 50 },
    })
    expect(core.pruefeAbholenAbfrage('bestellungen', { limit: '50' }).ok).toBe(
      true
    )
    for (const [art, limit] of [
      ['bestellungen', '51'],
      ['karten', '201'],
      ['karten', '0'],
      ['karten', 'x'],
      ['karten', ['1', '2']],
    ]) {
      expect(core.pruefeAbholenAbfrage(art, { limit }).ok).toBe(false)
    }
  })
  it('Stand-Abfrage', () => {
    expect(core.pruefeStandAbfrage({ art: 'karten' })).toEqual({
      ok: true,
      value: { art: 'karten', nach: null, limit: 200 },
    })
    expect(
      core.pruefeStandAbfrage({ art: 'bestellungen', nach: UID, limit: '20' })
        .value
    ).toEqual({
      art: 'bestellungen',
      nach: UID,
      limit: 20,
    })
    for (const q of [
      {},
      { art: 'x' },
      { art: 'karten', nach: 'a b' },
      { art: 'karten', limit: '201' },
      { art: 'karten', limit: '0' },
    ]) {
      expect(core.pruefeStandAbfrage(q).ok).toBe(false)
    }
  })
  it('Teil-Parameter', () => {
    expect(core.pruefeMedienTeilParameter(UID, '0', 2)).toEqual({
      ok: true,
      value: { id: UID, n: 0 },
    })
    expect(core.pruefeMedienTeilParameter(UID, '1', 2).ok).toBe(true)
    expect(core.pruefeMedienTeilParameter(UID, '2', 2).ok).toBe(false)
    expect(core.pruefeMedienTeilParameter(UID, '-1', 2).ok).toBe(false)
    expect(core.pruefeMedienTeilParameter('x', '0', 2).ok).toBe(false)
  })
  it('Medien: Größen je Typ', () => {
    const base = {
      sha256: HASH,
      groesse: 1000,
      mime: 'video/mp4',
      teile: 1,
      zweck: 'meta',
    }
    expect(
      core.pruefeNachricht('medienAnlegenAnfrage', {
        ...base,
        groesse: 100 * 1024 * 1024,
        teile: 25,
      }).ok
    ).toBe(true)
    expect(
      core.pruefeNachricht('medienAnlegenAnfrage', {
        ...base,
        groesse: 100 * 1024 * 1024,
        teile: 24,
      }).ok
    ).toBe(false)
    expect(
      core.pruefeNachricht('medienAnlegenAnfrage', {
        ...base,
        groesse: 100 * 1024 * 1024 + 1,
        teile: 26,
      }).ok
    ).toBe(false)
    expect(
      core.pruefeNachricht('medienAnlegenAnfrage', {
        ...base,
        mime: 'image/jpeg',
        groesse: 8 * 1024 * 1024,
        teile: 2,
      }).ok
    ).toBe(true)
  })
  it('URL der Datei: genau Präfix + 43 Zeichen', () => {
    const basis = 'https://shop.example'
    expect(
      core.pruefeMedienUrl(`${basis}/api/extern/medien/${QR}`, basis).ok
    ).toBe(true)
    expect(
      core.pruefeMedienUrl(`${basis}/api/extern/medien/${QR}`, `${basis}/`).ok
    ).toBe(true)
    for (const url of [
      `https://boese.example/api/extern/medien/${QR}`,
      `${basis}/api/extern/medien/${QR}?x=1`,
      `${basis}/api/extern/medien/${QR}/`,
      `${basis}/api/extern/medien/kurz`,
      `${basis}.boese.example/api/extern/medien/${QR}`,
      `${basis}/api/extern/medien/../${QR}`,
      42,
    ]) {
      expect(core.pruefeMedienUrl(url, basis).ok).toBe(false)
    }
  })
  it('Magic Bytes', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])
    const mp4 = Buffer.from([
      0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
    ])
    expect(core.passtZuTyp('image/jpeg', jpeg)).toBe(true)
    expect(core.passtZuTyp('video/mp4', mp4)).toBe(true)
    expect(core.passtZuTyp('image/jpeg', mp4)).toBe(false)
    expect(core.passtZuTyp('video/mp4', jpeg)).toBe(false)
    expect(core.passtZuTyp('image/png', jpeg)).toBe(false)
    expect(core.passtZuTyp('image/jpeg', Buffer.from([0xff]))).toBe(false)
  })
})
