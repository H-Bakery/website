/**
 * TASK-101 Beiträge: die reine Logik - Übergänge, Rollen, Einstellungen,
 * Prüfungen, Zeitplan, Medien-Erkennung. Erfundene Daten.
 */
const core = require('../../src/services/beitraege.core')

function mp4(seconds, timescale = 1000, version = 0) {
  const ftyp = Buffer.concat([
    Buffer.from([0, 0, 0, 16]),
    Buffer.from('ftypisom', 'latin1'),
    Buffer.alloc(4),
  ])
  const mvhdBody = Buffer.alloc(version === 1 ? 32 + 80 : 20 + 80)
  mvhdBody[0] = version
  if (version === 1) {
    mvhdBody.writeUInt32BE(timescale, 20)
    mvhdBody.writeBigUInt64BE(BigInt(Math.round(seconds * timescale)), 24)
  } else {
    mvhdBody.writeUInt32BE(timescale, 12)
    mvhdBody.writeUInt32BE(Math.round(seconds * timescale), 16)
  }
  const mvhd = Buffer.concat([
    Buffer.from([0, 0, 0, 0]),
    Buffer.from('mvhd', 'latin1'),
    mvhdBody,
  ])
  mvhd.writeUInt32BE(mvhd.length, 0)
  const moov = Buffer.concat([
    Buffer.from([0, 0, 0, 0]),
    Buffer.from('moov', 'latin1'),
    mvhd,
  ])
  moov.writeUInt32BE(moov.length, 0)
  return Buffer.concat([ftyp, moov])
}

describe('Statusübergänge', () => {
  it('führt nur über die erlaubten Wege', () => {
    expect(core.transition('entwurf', 'freigeben')).toBe('freigegeben')
    expect(core.transition('freigegeben', 'zurueckziehen')).toBe('entwurf')
    expect(core.transition('fehler', 'erneut')).toBe('freigegeben')
    for (const status of ['entwurf', 'freigegeben', 'fehler']) {
      expect(core.transition(status, 'verwerfen')).toBe('verworfen')
    }
  })

  it('lässt Erledigtes und Laufendes in Ruhe', () => {
    for (const status of ['geplant', 'veroeffentlicht', 'verworfen']) {
      expect(core.transition(status, 'verwerfen')).toBeNull()
      expect(core.transition(status, 'freigeben')).toBeNull()
    }
    expect(core.transition('entwurf', 'erneut')).toBeNull()
    expect(core.transition('freigegeben', 'freigeben')).toBeNull()
    expect(core.transition('entwurf', 'veroeffentlichen')).toBeNull()
  })

  it('kennt `geplant` nur als Zustand des Jobs, nie als Aktion', () => {
    expect(Object.keys(core.UEBERGAENGE)).not.toContain('geplant')
  })
})

describe('Freigabe-Rollen', () => {
  const settings = core.defaultSettings()
  it('der Inhaber darf immer, Fahrer nie', () => {
    expect(core.canApprove('inhaber', { freigabeRollen: [] })).toBe(true)
    expect(core.canApprove('fahrer', settings)).toBe(false)
  })
  it('Verkauf und Backstube nach Einstellung; die Leitung zählt als Backstube', () => {
    expect(core.canApprove('verkauf', settings)).toBe(true)
    expect(core.canApprove('backstube', settings)).toBe(true)
    expect(core.canApprove('backstubenleiter', settings)).toBe(true)
    const nur = { ...settings, freigabeRollen: ['verkauf'] }
    expect(core.canApprove('backstube', nur)).toBe(false)
    expect(core.canApprove('backstubenleiter', nur)).toBe(false)
    expect(core.canApprove('verkauf', nur)).toBe(true)
  })
  it('der Agent ist keine Rolle', () => {
    expect(core.canApprove('agent', settings)).toBe(false)
    expect(core.canApprove(undefined, settings)).toBe(false)
  })
})

describe('Einstellungen', () => {
  it('Standard: nur WhatsApp, Freigabe überall nötig', () => {
    const s = core.defaultSettings()
    expect(s.kanaele).toEqual({
      whatsapp: true,
      instagram: false,
      facebook: false,
    })
    expect(Object.values(s.freigabeNoetig).every((v) => v === true)).toBe(true)
  })
  it('übernimmt Teile und lehnt Unbekanntes ab', () => {
    const ok = core.normalizeSettings({
      kanaele: { instagram: true },
      zeiten: { morgengruss: '05:45' },
      freigabeRollen: ['verkauf'],
    })
    expect(ok.ok).toBe(true)
    expect(ok.settings.kanaele.instagram).toBe(true)
    expect(ok.settings.kanaele.whatsapp).toBe(true)
    expect(ok.settings.zeiten.morgengruss).toBe('05:45')
    expect(ok.settings.freigabeRollen).toEqual(['verkauf'])
    for (const raw of [
      { kanaele: { tiktok: true } },
      { zeiten: { morgengruss: '25:00' } },
      { zeiten: { unbekannt: '06:00' } },
      { freigabeRollen: ['fahrer'] },
      { freigabeRollen: ['inhaber'] },
      { freigabeNoetig: { story: 'nein' } },
      { aktionen: [{ titel: '' }] },
      { aktionen: [{ titel: 'A', von: '2026-02-30' }] },
      { aktionen: [{ titel: 'A', von: '2026-12-10', bis: '2026-12-01' }] },
      'text',
    ]) {
      expect(core.normalizeSettings(raw).ok).toBe(false)
    }
  })
  it('Aktionen laufen von bis', () => {
    const s = core.normalizeSettings({
      aktionen: [
        { titel: 'Immer', text: '' },
        { titel: 'Dezember', von: '2026-12-01', bis: '2026-12-24' },
        { titel: 'Später', von: '2027-01-01' },
      ],
    }).settings
    expect(core.aktionenAm(s, '2026-12-15').map((a) => a.titel)).toEqual([
      'Immer',
      'Dezember',
    ])
    expect(core.aktionenAm(s, '2027-01-02').map((a) => a.titel)).toEqual([
      'Immer',
      'Später',
    ])
  })
})

describe('Zeitplan', () => {
  it('rechnet Berliner Uhrzeiten in Winter- und Sommerzeit um', () => {
    expect(core.berlinInstant('2026-12-15', '06:00').toISOString()).toBe(
      '2026-12-15T05:00:00.000Z'
    )
    expect(core.berlinInstant('2026-07-15', '06:00').toISOString()).toBe(
      '2026-07-15T04:00:00.000Z'
    )
  })
  it('fällig ist nur Freigegebenes, dessen Zeit da ist', () => {
    const now = new Date('2026-12-15T10:00:00Z')
    const due = (b) => core.isDue(b, now)
    expect(due({ status: 'freigegeben', geplantFuer: null })).toBe(true)
    expect(
      due({ status: 'freigegeben', geplantFuer: '2026-12-15T09:59:00Z' })
    ).toBe(true)
    expect(
      due({ status: 'freigegeben', geplantFuer: '2026-12-15T10:01:00Z' })
    ).toBe(false)
    for (const status of ['entwurf', 'geplant', 'verworfen', 'fehler']) {
      expect(due({ status, geplantFuer: null })).toBe(false)
    }
  })
  it('prüft den Zeitpunkt auf ein sinnvolles Fenster', () => {
    const now = new Date('2026-12-15T10:00:00Z')
    expect(core.checkPlanTime(null, now)).toEqual({ ok: true, value: null })
    expect(core.checkPlanTime('2026-12-16T05:00:00Z', now).ok).toBe(true)
    expect(core.checkPlanTime('2026-12-01T05:00:00Z', now).ok).toBe(false)
    expect(core.checkPlanTime('2027-06-01T05:00:00Z', now).ok).toBe(false)
    expect(core.checkPlanTime('gestern', now).ok).toBe(false)
  })
})

describe('Texte', () => {
  it('verlangt je Kanal einen Text und räumt Steuerzeichen auf', () => {
    const ok = core.normalizeTexte(
      { whatsapp: ' Guten Morgen\u0000!\r\n', instagram: 'x' },
      ['whatsapp']
    )
    expect(ok).toEqual({ ok: true, value: { whatsapp: 'Guten Morgen!' } })
    expect(core.normalizeTexte({ whatsapp: ' ' }, ['whatsapp']).ok).toBe(false)
    expect(core.normalizeTexte({ fax: 'x' }, ['whatsapp']).ok).toBe(false)
    expect(
      core.normalizeTexte({ whatsapp: 'a'.repeat(2201) }, ['whatsapp']).ok
    ).toBe(false)
  })
  it('Kanäle: mindestens einer, bekannte, ohne Doppelte', () => {
    expect(core.normalizeKanaele([]).ok).toBe(false)
    expect(core.normalizeKanaele(['tiktok']).ok).toBe(false)
    expect(core.normalizeKanaele(['facebook', 'whatsapp', 'facebook'])).toEqual(
      { ok: true, value: ['whatsapp', 'facebook'] }
    )
  })
})

describe('Ausverkauf-Meldung', () => {
  const known = (id) =>
    ({ semmel: 'Musterbrötchen', brot: 'Kornbrot' }[id] ?? null)
  it('nimmt Produkte aus dem Sortiment, Menge, Uhrzeit, Rabatt', () => {
    const r = core.normalizeAusverkauf(
      {
        produkte: [
          { productId: 'semmel', menge: 'wenig' },
          { productId: 'brot' },
          { productId: 'semmel' },
        ],
        ab: '11:30',
        rabattProzent: 30,
        notiz: ' Rest kostet weniger ',
      },
      known
    )
    expect(r.ok).toBe(true)
    expect(r.value.produkte).toEqual([
      { productId: 'semmel', name: 'Musterbrötchen', menge: 'wenig' },
      { productId: 'brot', name: 'Kornbrot', menge: 'ausverkauft' },
    ])
    expect(r.value.rabattProzent).toBe(30)
    expect(r.value.notiz).toBe('Rest kostet weniger')
  })
  it('lehnt Unbekanntes und Unsinn ab', () => {
    for (const body of [
      {},
      { produkte: [] },
      { produkte: [{ productId: 'torte' }] },
      { produkte: [{ productId: 'brot', menge: 'viel' }] },
      { produkte: [{ productId: 'brot' }], ab: '25:99' },
      { produkte: [{ productId: 'brot' }], rabattProzent: 90 },
      { produkte: [{ productId: 'brot' }], rabattProzent: 12.5 },
    ]) {
      expect(core.normalizeAusverkauf(body, known).ok).toBe(false)
    }
  })
})

describe('Medien', () => {
  it('erkennt Bilder an den Bytes, nicht am Namen', () => {
    const jpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.alloc(20),
    ])
    const png = Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      Buffer.alloc(20),
    ])
    const webp = Buffer.concat([
      Buffer.from('RIFF', 'latin1'),
      Buffer.alloc(4),
      Buffer.from('WEBP', 'latin1'),
      Buffer.alloc(10),
    ])
    expect(core.detectImage(jpeg)).toBe('image/jpeg')
    expect(core.detectImage(png)).toBe('image/png')
    expect(core.detectImage(webp)).toBe('image/webp')
    expect(
      core.detectImage(Buffer.from('GIF89a......................'))
    ).toBeNull()
    expect(core.detectImage(Buffer.from('<svg></svg>'))).toBeNull()
  })
  it('liest die Dauer eines MP4 (Version 0 und 1)', () => {
    expect(core.isMp4(mp4(10))).toBe(true)
    expect(core.mp4DurationSeconds(mp4(12.5))).toBeCloseTo(12.5, 2)
    expect(core.mp4DurationSeconds(mp4(75, 600, 1))).toBeCloseTo(75, 2)
    expect(core.mp4DurationSeconds(Buffer.alloc(64))).toBeNull()
    expect(core.mp4DurationSeconds(mp4(5).subarray(0, 30))).toBeNull()
    expect(core.isMp4(Buffer.from('nope'))).toBe(false)
  })
  it('Dateinamen im Speicher sind von uns erzeugt', () => {
    expect(
      core.MEDIEN_DATEI.test('123e4567-e89b-12d3-a456-426614174000.jpg')
    ).toBe(true)
    expect(core.MEDIEN_DATEI.test('../../etc/passwd')).toBe(false)
  })
})

describe('Begrenzungen (Review TASK-101)', () => {
  const settings = core.defaultSettings()

  it('defaultPlanTime setzt nie eine vergangene Zeit', () => {
    const before = new Date('2026-12-15T04:00:00Z') // 05:00 Berlin
    expect(
      core.defaultPlanTime(settings, 'morgengruss', '2026-12-15', before)
    ).toEqual(new Date('2026-12-15T05:00:00Z'))
    const late = new Date('2026-12-15T09:00:00Z')
    expect(
      core.defaultPlanTime(settings, 'morgengruss', '2026-12-15', late)
    ).toEqual(new Date(late.getTime() + 5 * 60 * 1000))
    expect(
      core.defaultPlanTime(settings, 'story', '2026-12-15', late)
    ).toBeNull()
  })

  it('isStale: mehr als 2 Stunden vorbei', () => {
    const now = new Date('2026-12-15T12:00:00Z')
    expect(core.isStale({ geplantFuer: null }, now)).toBe(false)
    expect(core.isStale({ geplantFuer: '2026-12-15T10:30:00Z' }, now)).toBe(
      false
    )
    expect(core.isStale({ geplantFuer: '2026-12-15T09:59:00Z' }, now)).toBe(
      true
    )
  })

  it('Einstellungen: „keine Freigabe“ nur für Morgengruß und Verkaufsstart', () => {
    expect(
      core.normalizeSettings({ freigabeNoetig: { morgengruss: false } }).ok
    ).toBe(true)
    for (const art of ['angebot', 'ausverkauf', 'story', 'sonstiges']) {
      expect(
        core.normalizeSettings({ freigabeNoetig: { [art]: false } }).ok
      ).toBe(false)
    }
  })

  it('öffentliche Kanäle: strengere Freigabe-Rollen und Auto nur je Kanal erlaubt', () => {
    const s = core.defaultSettings()
    expect(s.freigabeRollenOeffentlich).toEqual(['inhaber'])
    expect(core.canApprovePost('verkauf', s, ['whatsapp'])).toBe(true)
    expect(core.canApprovePost('verkauf', s, ['whatsapp', 'instagram'])).toBe(
      false
    )
    expect(core.canApprovePost('inhaber', s, ['facebook'])).toBe(true)
    const ok = core.normalizeSettings({
      freigabeRollenOeffentlich: ['verkauf'],
    })
    expect(ok.settings.freigabeRollenOeffentlich).toEqual([
      'inhaber',
      'verkauf',
    ])
    expect(core.canApprovePost('verkauf', ok.settings, ['facebook'])).toBe(true)
    expect(core.canApprovePost('backstube', ok.settings, ['facebook'])).toBe(
      false
    )
    expect(
      core.normalizeSettings({ freigabeRollenOeffentlich: ['kunde'] }).ok
    ).toBe(false)
    const auto = core.normalizeSettings({
      freigabeNoetig: { morgengruss: false },
    }).settings
    expect(
      core.autoFreigabeErlaubt(auto, 'morgengruss', { kanaele: ['whatsapp'] })
    ).toBe(true)
    expect(
      core.autoFreigabeErlaubt(auto, 'morgengruss', { kanaele: ['instagram'] })
    ).toBe(false)
    auto.autoOeffentlich.instagram = true
    expect(
      core.autoFreigabeErlaubt(auto, 'morgengruss', { kanaele: ['instagram'] })
    ).toBe(true)
    expect(
      core.autoFreigabeErlaubt(auto, 'morgengruss', {
        kanaele: ['instagram', 'facebook'],
      })
    ).toBe(false)
  })

  it('autoFreigabeErlaubt: nie mit Anlass, nie mit Medien, nie für andere Arten', () => {
    const s = core.normalizeSettings({
      freigabeNoetig: { morgengruss: false },
    }).settings
    const plain = { anlassId: null, medien: [] }
    expect(core.autoFreigabeErlaubt(s, 'morgengruss', plain)).toBe(true)
    expect(
      core.autoFreigabeErlaubt(s, 'morgengruss', { anlassId: 4, medien: [] })
    ).toBe(false)
    expect(
      core.autoFreigabeErlaubt(s, 'morgengruss', {
        anlassId: null,
        medien: [3],
      })
    ).toBe(false)
    expect(core.autoFreigabeErlaubt(s, 'verkaufsstart', plain)).toBe(false)
    expect(core.autoFreigabeErlaubt(s, 'story', plain)).toBe(false)
  })

  it('Notiz: Zeilenumbrüche werden zu Leerzeichen', () => {
    expect(core.normalizeNotiz('a\r\n\r\nb\n  c').value).toBe('a b c')
  })

  it('mp4DurationFromFile liest nur moov aus einer Datei', () => {
    const fs = require('fs')
    const os = require('os')
    const path = require('path')
    const file = path.join(os.tmpdir(), `mp4-${process.pid}.mp4`)
    fs.writeFileSync(file, Buffer.concat([mp4(12), Buffer.alloc(0)]))
    try {
      expect(core.mp4DurationFromFile(fs, file)).toBeCloseTo(12, 1)
    } finally {
      fs.rmSync(file, { force: true })
    }
  })
})
