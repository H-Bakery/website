const {
  socialInsurance,
  employerCost,
} = require('../../src/services/lohn.core')
const {
  lohnParameter,
  PLANNED_CHANGES_NOTE,
} = require('../../src/services/lohn-parameter.core')
const { drv, gkv } = require('../fixtures/lohn-amtliche-beispiele.json')

const regular = { employment: 'versicherungspflichtig' }
const minijob = { employment: 'minijob' }
const parent = { pvChildless: false, pvChildrenUnder25: 0 }

describe.each([2026, 2027])('Sozialversicherung %i', (year) => {
  test.each([
    // 3.200 € × 8,75 / 9,3 / 1,3 / 1,8 % = 280 / 297,60 / 41,60 / 57,60 €.
    ['ohne Abschlag', parent, 5760, 67680],
    // Nur AN: 3.200 € × 2,4 % (kinderlos ab 23), 1,55 % (2) bzw. 1,3 % (3).
    ['kinderlos ab 23', { pvChildless: true }, 7680, 69600],
    [
      'zwei Kinder unter 25',
      { pvChildless: false, pvChildrenUnder25: 2 },
      4960,
      66880,
    ],
    [
      'drei Kinder unter 25',
      { pvChildless: false, pvChildrenUnder25: 3 },
      4160,
      66080,
    ],
    // Höchstens 4 Abschläge: 3.200 € × (1,8 − 4 × 0,25) % = 25,60 €.
    [
      'mehr als fünf Kinder unter 25',
      { pvChildless: false, pvChildrenUnder25: 7 },
      2560,
      64480,
    ],
    [
      'Kinderlosenzuschlag hat Vorrang',
      { pvChildless: true, pvChildrenUnder25: 3 },
      7680,
      69600,
    ],
  ])('berechnet Vollzeit unter den BBG (%s)', (_label, profile, pv, total) => {
    const result = socialInsurance({
      ...regular,
      year,
      svGrossCents: 320000,
      profile,
    })
    expect(result).toMatchObject({
      status: 'ok',
      estimated: true,
      year,
      kind: 'regulaer',
      bases: {
        kvCents: 320000,
        pvCents: 320000,
        rvCents: 320000,
        avCents: 320000,
      },
      ag: { kv: 28000, rv: 29760, av: 4160, pv: 5760, total: 67680 },
      an: { kv: 28000, rv: 29760, av: 4160, pv, total },
      assumptions: ['Durchschnittlicher KV-Zusatzbeitrag verwendet.'],
      missing: [],
    })
  })

  it('rundet genau einen halben Cent auf beiden Seiten auf', () => {
    // 327.720 Cent × 8,75 % = 28.675,5 Cent; binär mit 0,0875 ergibt sich ein Wert knapp darunter.
    const result = socialInsurance({
      ...regular,
      year,
      svGrossCents: 327720,
      profile: parent,
    })
    expect(result.ag.kv).toBe(28676)
    expect(result.an.kv).toBe(28676)
  })

  it('verwendet einen eigenen Zusatzbeitrag von 0 % und lässt unbekannte PV-Merkmale offen', () => {
    // 3.200 € × (14,6 % + 0 %) / 2 = 233,60 € KV, AG-PV weiter 57,60 €.
    const result = socialInsurance({
      ...regular,
      year,
      svGrossCents: 320000,
      profile: { kvAdditionalRate: 0, pvChildless: false },
    })
    expect(result).toMatchObject({
      status: 'ok',
      ag: { kv: 23360, rv: 29760, av: 4160, pv: 5760, total: 63040 },
      an: { kv: 23360, rv: 29760, av: 4160, pv: null, total: null },
      missing: ['pv-merkmale'],
      assumptions: [],
    })
  })

  test.each([false, true])(
    'berechnet den gewerblichen Minijob bei RV-Befreiung %s',
    (rvExemptMinijob) => {
      // 500 € × 13 % bzw. 17,5 % KV = 65 € bzw. 87,50 €; RV: 75 € AG, 93 − 75 = 18 € AN.
      const kv = year === 2026 ? 6500 : 8750
      const agTotal = year === 2026 ? 14000 : 16250
      const rv = rvExemptMinijob ? 0 : 1800
      expect(
        socialInsurance({
          ...minijob,
          year,
          svGrossCents: 50000,
          profile: { rvExemptMinijob },
        })
      ).toMatchObject({
        status: 'ok',
        kind: 'minijob',
        ag: { kv, rv: 7500, av: 0, pv: 0, total: agTotal },
        an: { kv: 0, rv, av: 0, pv: 0, total: rv },
        missing: [],
      })
    }
  )

  test.each([false, true])(
    'berechnet privaten Minijob unter 175 € bei RV-Befreiung %s',
    (rvExemptMinijob) => {
      // 100 € × 15 % = 15 € AG. RV-pflichtig: 175 € × 18,6 % − 15 € = 17,55 € AN.
      const rv = rvExemptMinijob ? 0 : 1755
      expect(
        socialInsurance({
          ...minijob,
          year,
          svGrossCents: 10000,
          profile: { healthInsurance: 'privat', rvExemptMinijob },
        })
      ).toMatchObject({
        status: 'ok',
        bases: {
          kvCents: 0,
          rvCents: 10000,
          employeeMinijobRvCents: rvExemptMinijob ? 0 : 17500,
        },
        ag: { kv: 0, rv: 1500, av: 0, pv: 0, total: 1500 },
        an: { kv: 0, rv, av: 0, pv: 0, total: rv },
      })
    }
  )
})

describe('Beitragsbemessungsgrenzen', () => {
  test.each([
    // 2026: 5.812,50 € × 8,75 % bzw. 1,8 % = 508,59 € / 104,63 €.
    // 8.450 € × 9,3 % bzw. 1,3 % = 785,85 € / 109,85 €.
    [
      2026,
      581250,
      581250,
      845000,
      { kv: 50859, pv: 10463, rv: 78585, av: 10985, total: 150892 },
    ],
    // 2027: 6.375 € × 8,75 % = 557,81 €; 6.075 € × 1,8 % = 109,35 €.
    // 8.850 € × 9,3 % bzw. 1,3 % = 823,05 € / 115,05 €.
    [
      2027,
      637500,
      607500,
      885000,
      { kv: 55781, pv: 10935, rv: 82305, av: 11505, total: 160526 },
    ],
  ])(
    'begrenzt alle Zweige bei hohem Entgelt %i',
    (year, kv, pv, rvAv, shares) => {
      expect(
        socialInsurance({
          ...regular,
          year,
          svGrossCents: 900000,
          profile: parent,
        })
      ).toMatchObject({
        status: 'ok',
        bases: { kvCents: kv, pvCents: pv, rvCents: rvAv, avCents: rvAv },
        an: shares,
        ag: shares,
      })
    }
  )

  test.each([
    // Monats-BBG × 13/30, danach auf Cent gerundet (845.000 × 13/30 = 366.166,666…).
    [
      2026,
      251875,
      251875,
      366167,
      { kv: 22039, pv: 4534, rv: 34054, av: 4760, total: 65387 },
    ],
    [
      2027,
      276250,
      263250,
      383500,
      { kv: 24172, pv: 4739, rv: 35666, av: 4986, total: 69563 },
    ],
  ])(
    'anteilige BBG und Beiträge im Teilmonat %i',
    (year, kv, pv, rvAv, shares) => {
      expect(
        socialInsurance({
          ...regular,
          year,
          svGrossCents: 500000,
          svDays: 13,
          profile: parent,
        })
      ).toMatchObject({
        status: 'ok',
        kind: 'regulaer',
        bases: { kvCents: kv, pvCents: pv, rvCents: rvAv, avCents: rvAv },
        ag: shares,
        an: shares,
      })
    }
  )
})

describe('Übergangsbereich', () => {
  const insurance = { ...regular, year: 2026 }

  it('berechnet Entgelt unter und genau auf der Geringfügigkeitsgrenze bei Versicherungspflicht', () => {
    // 500 € × 0,6619 = 330,95 € BE, 603 € × 0,6619 = 399,13 € BE.
    // AG trägt je Zweig den doppelten gerundeten Halbanteil; AN nur 0,6 % × BE.
    const profile = { pvChildless: true }
    const below = socialInsurance({
      ...insurance,
      svGrossCents: 50000,
      profile,
    })
    expect(below).toMatchObject({
      kind: 'uebergangsbereich',
      bases: { rvCents: 33095, employeeTransitionCents: 0 },
      ag: { kv: 5792, rv: 6156, av: 860, pv: 1192, total: 14000 },
      an: { kv: 0, rv: 0, av: 0, pv: 199, total: 199 },
    })
    const at = socialInsurance({ ...insurance, svGrossCents: 60300, profile })
    expect(at).toMatchObject({
      kind: 'uebergangsbereich',
      bases: { rvCents: 39913, employeeTransitionCents: 0 },
      ag: { kv: 6984, rv: 7424, av: 1038, pv: 1436, total: 16882 },
      an: { kv: 0, rv: 0, av: 0, pv: 239, total: 239 },
    })
  })

  it('rechnet ab dem ersten Cent über der Geringfügigkeitsgrenze', () => {
    // BE = 399,1257 € + 1,145937… × 0,01 € → 399,14 €.
    // AN-BE = 2.000/1.397 × 0,01 € → 0,01 €, jeder Beitrag darauf rundet auf 0 €.
    expect(
      socialInsurance({ ...insurance, svGrossCents: 60301, profile: parent })
    ).toMatchObject({
      kind: 'uebergangsbereich',
      bases: { rvCents: 39914, employeeTransitionCents: 1 },
      ag: { kv: 6984, rv: 7424, av: 1038, pv: 1436, total: 16882 },
      an: { kv: 0, rv: 0, av: 0, pv: 0, total: 0 },
    })
  })

  it('berechnet die Mitte mit Kinderabschlag und ohne Änderung des AG-Anteils', () => {
    // Bei 1.301,50 € liegt BE genau zwischen 399,1257 € und 2.000 € → 1.199,56 €.
    // AN-BE = 1.000 €. PV: 2 × 21,59 € − 18 € = 25,18 € AG, 18 € − 5 € = 13 € AN.
    expect(
      socialInsurance({
        ...insurance,
        svGrossCents: 130150,
        profile: { pvChildless: false, pvChildrenUnder25: 3 },
      })
    ).toMatchObject({
      kind: 'uebergangsbereich',
      bases: { rvCents: 119956, employeeTransitionCents: 100000 },
      ag: { kv: 12242, rv: 13012, av: 1818, pv: 2518, total: 29590 },
      an: { kv: 8750, rv: 9300, av: 1300, pv: 1300, total: 20650 },
    })
  })

  it('schließt die Obergrenze ein und rechnet einen Cent darüber regulär', () => {
    // Bei 2.000 € sind beide Bemessungsgrundlagen 2.000 € und die Beiträge hälftig.
    const shares = { kv: 17500, rv: 18600, av: 2600, pv: 3600, total: 42300 }
    expect(
      socialInsurance({ ...insurance, svGrossCents: 200000, profile: parent })
    ).toMatchObject({
      kind: 'uebergangsbereich',
      bases: { rvCents: 200000, employeeTransitionCents: 200000 },
      ag: shares,
      an: shares,
    })
    expect(
      socialInsurance({ ...insurance, svGrossCents: 200001, profile: parent })
    ).toMatchObject({
      kind: 'regulaer',
      bases: { rvCents: 200001 },
      ag: shares,
      an: shares,
    })
  })

  it('rundet die Bemessungsgrundlagen im Teilmonat erst nach der Rückrechnung', () => {
    // 310,43 € × 30/13 → AE 716,376923… €, daraus BE 529,048536… €, AN-BE 162,314850… €.
    // × 13/30 ergibt 229,254365… € bzw. 70,336435… €, gerundet 229,25 € bzw. 70,34 €.
    expect(
      socialInsurance({
        ...insurance,
        svGrossCents: 31043,
        svDays: 13,
        profile: parent,
      })
    ).toMatchObject({
      kind: 'uebergangsbereich',
      bases: { rvCents: 22925, employeeTransitionCents: 7034 },
    })
  })

  it('entspricht dem veröffentlichten Beispiel des DRV-Übergangsbereichsrechners', () => {
    expect(socialInsurance(drv.input)).toMatchObject({
      status: 'ok',
      kind: 'uebergangsbereich',
      assumptions: [],
      ...drv.expected,
    })
  })

  it('entspricht dem PV-Beispiel des GKV-Spitzenverbands mit Jahresparametern aus 2025', () => {
    const current = lohnParameter(2026)
    const params = {
      ...current,
      sv: { ...current.sv, pvRate: gkv.params.pvRate },
      uebergangsbereich: gkv.params.uebergangsbereich,
    }
    const result = socialInsurance({ ...gkv.input, params })
    const { beforeDiscountCents, discountCents, ...expected } = gkv.expected
    expect(result).toMatchObject({ status: 'ok', year: 2025, ...expected })
    const withoutDiscount = socialInsurance({
      ...gkv.input,
      params,
      profile: parent,
    })
    expect(withoutDiscount.ag.pv + withoutDiscount.an.pv).toBe(
      beforeDiscountCents
    )
    expect(withoutDiscount.an.pv - result.an.pv).toBe(discountCents)
  })

  test.each([63300, 63301, 130150, 200000])(
    'lässt 2027 bei %i Cent den Faktor F offen',
    (svGrossCents) => {
      expect(
        socialInsurance({
          ...regular,
          year: 2027,
          svGrossCents,
          profile: parent,
        })
      ).toMatchObject({
        status: 'no-config',
        message: 'Der Faktor F für 2027 ist noch nicht amtlich bekanntgegeben.',
        notes: [PLANNED_CHANGES_NOTE],
        missing: ['faktor-f'],
      })
    }
  )
})

describe('Fehlende Parameter und Beschäftigungsarten', () => {
  it('liefert für 2028 keine Beiträge auf Basis eines anderen Jahres', () => {
    const result = socialInsurance({
      ...regular,
      year: 2028,
      svGrossCents: 320000,
      profile: parent,
    })
    expect(result).toMatchObject({
      status: 'no-config',
      message: 'Parameter 2028 nicht hinterlegt',
      missing: ['parameter'],
    })
    expect(result).not.toHaveProperty('ag')
  })

  it('meldet privat Versicherte mit Versicherungspflicht und kurzfristig Beschäftigte', () => {
    const input = { year: 2026, svGrossCents: 320000 }
    expect(
      socialInsurance({
        ...input,
        ...regular,
        profile: { healthInsurance: 'privat' },
      })
    ).toMatchObject({
      status: 'unsupported',
      message: expect.stringContaining('privat Versicherte'),
    })
    expect(
      socialInsurance({ ...input, employment: 'kurzfristig' })
    ).toMatchObject({
      status: 'unsupported',
      message: expect.stringContaining('kurzfristige Beschäftigungen'),
    })
  })
})

describe('Arbeitgeberkosten', () => {
  const input = { ...regular, grossCents: 320000, svGrossCents: 320000 }

  it('rechnet 2026 mit der gekennzeichneten Umlage-Vorgabe auch ohne PV-Merkmale', () => {
    // 3.200 € + 676,80 € AG + 131,20 € U1 + 18,88 € U2 + 4,80 € Insolvenzgeld = 4.031,68 €.
    expect(employerCost({ ...input, year: 2026 })).toMatchObject({
      status: 'ok',
      grossCents: 320000,
      sv: { missing: ['pv-merkmale'] },
      levies: { baseCents: 320000, u1: 13120, u2: 1888, insolvency: 480 },
      flatTaxCents: 0,
      totalCents: 403168,
      minimum: false,
      missing: [],
      assumptions: expect.arrayContaining([
        'Umlagesatz geschätzt (U1).',
        'Umlagesatz geschätzt (U2).',
      ]),
    })
  })

  it('bemisst Umlagen im Übergangsbereich aus der BE und regulär aus der gedeckelten RV-Basis', () => {
    // 1.199,56 € × 4,1 / 0,59 / 0,15 % → 49,18 / 7,08 / 1,80 €; AG-SV 295,90 €.
    expect(
      employerCost({
        ...input,
        year: 2026,
        grossCents: 130150,
        svGrossCents: 130150,
      })
    ).toMatchObject({
      levies: { baseCents: 119956, u1: 4918, u2: 708, insolvency: 180 },
      totalCents: 165546,
    })
    // 8.450 € × 4,1 / 0,59 / 0,15 % → 346,45 / 49,86 / 12,68 €.
    expect(
      employerCost({
        ...input,
        year: 2026,
        grossCents: 900000,
        svGrossCents: 900000,
      })
    ).toMatchObject({
      levies: { baseCents: 845000, u1: 34645, u2: 4986, insolvency: 1268 },
    })
  })

  it('kennzeichnet den Mindestwert bei fehlenden Umlagesätzen 2027', () => {
    // 3.200 € + 676,80 € AG + 4,80 € Insolvenzgeld = 3.881,60 € an bekannten Kosten.
    expect(employerCost({ ...input, year: 2027 })).toMatchObject({
      status: 'ok',
      levies: { baseCents: 320000, u1: null, u2: null, insolvency: 480 },
      totalCents: 388160,
      minimum: true,
      missing: ['u1', 'u2'],
      notes: expect.arrayContaining([
        PLANNED_CHANGES_NOTE,
        'Umlagesatz U1 offen.',
        'Umlagesatz U2 offen.',
      ]),
    })
  })

  it('akzeptiert individuelle Sätze einschließlich null und 0 %', () => {
    // 3.200 € × 1,7 % = 54,40 € U1. U2 ist ausdrücklich offen, also ohne 2026-Vorgabe.
    expect(
      employerCost({ ...input, year: 2026, levyRates: { u1: 1.7, u2: null } })
    ).toMatchObject({
      levies: { u1: 5440, u2: null },
      totalCents: 393600,
      minimum: true,
      missing: ['u2'],
      assumptions: ['Durchschnittlicher KV-Zusatzbeitrag verwendet.'],
    })
    // 0 € U1, 3.200 € × 0,51 % = 16,32 € U2.
    expect(
      employerCost({ ...input, year: 2027, levyRates: { u1: 0, u2: '0.51' } })
    ).toMatchObject({
      levies: { u1: 0, u2: 1632 },
      totalCents: 389792,
      minimum: false,
      missing: [],
    })
  })

  it('nutzt im Minijob das tatsächliche SV-Entgelt für Umlagen und das Steuerbrutto für die Pauschsteuer', () => {
    const job = {
      ...minijob,
      grossCents: 52000,
      svGrossCents: 50000,
      taxGrossCents: 51000,
    }
    // Umlagen 2026: 500 € × 0,8 / 0,22 / 0,15 % = 4 / 1,10 / 0,75 €.
    // Pauschsteuer: 510 € × 2 % = 10,20 €. 520 € + 140 € AG + 5,85 € Umlagen + 10,20 €.
    expect(employerCost({ ...job, year: 2026 })).toMatchObject({
      levies: { baseCents: 50000, u1: 400, u2: 110, insolvency: 75 },
      flatTaxCents: 1020,
      totalCents: 67605,
      minimum: false,
    })
    // 2027: 520 € + 162,50 € AG + 0,75 € Insolvenzgeld + 10,20 € Pauschsteuer.
    expect(employerCost({ ...job, year: 2027 })).toMatchObject({
      levies: { baseCents: 50000, u1: null, u2: null, insolvency: 75 },
      flatTaxCents: 1020,
      totalCents: 69345,
      minimum: true,
      missing: ['u1', 'u2'],
    })
    expect(
      employerCost({ ...job, year: 2026, profile: { minijobFlatTax: false } })
    ).toMatchObject({
      flatTaxCents: 0,
      totalCents: 66585,
    })

    // Bei 100 € Entgelt und 175 € RV-Mindestbemessung bleiben 100 € umlagepflichtig.
    expect(
      employerCost({
        ...job,
        year: 2026,
        grossCents: 10000,
        svGrossCents: 10000,
      })
    ).toMatchObject({
      levies: { baseCents: 10000, u1: 80, u2: 22, insolvency: 15 },
    })
  })

  it('lässt den Gesamtbetrag bei fehlender SV-Konfiguration offen', () => {
    expect(employerCost({ ...input, year: 2028 })).toMatchObject({
      status: 'no-config',
      grossCents: 320000,
      totalCents: null,
      missing: ['parameter'],
    })
  })
})
