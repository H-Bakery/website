const {
  socialInsurance,
  employerCost,
  wageTax,
} = require('../../src/services/lohn.core')
const {
  lohnParameter,
  PLANNED_CHANGES_NOTE,
} = require('../../src/services/lohn-parameter.core')
const {
  drv,
  gkv,
  grExample6,
} = require('../fixtures/lohn-amtliche-beispiele.json')
const { faelle: bmfCases } = require('../fixtures/lohnsteuer-2026-bmf.json')

const regular = { employment: 'versicherungspflichtig' }
const midijob = { employment: 'midijob' }
const minijob = { employment: 'minijob' }
const parent = { pvChildless: false, pvChildrenUnder25: 0 }

describe.each([2026, 2027])('Sozialversicherung %i', (year) => {
  test.each([
    // 3.200 € × 7,3 % + 3.200 € × 1,45 % = 233,60 € + 46,40 € KV.
    // RV 297,60 €, AV 41,60 €, PV regulär 57,60 € (jeweils der halbe Satz).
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
    // 229.000 Cent × 1,45 % = 3.320,5 Cent; binär mit 1,45/100 ergibt sich ein Wert knapp darunter.
    // Allgemeiner Beitrag: 229.000 Cent × 7,3 % = 16.717 Cent.
    const result = socialInsurance({
      ...regular,
      year,
      svGrossCents: 229000,
      profile: parent,
    })
    const shares = { kv: 20038, kvParts: { allgemein: 16717, zusatz: 3321 } }
    expect(result.ag).toMatchObject(shares)
    expect(result.an).toMatchObject(shares)
  })

  it('berechnet bei regelmäßig 2.400 € auch einen Monat mit 1.500 € regulär', () => {
    // Die bestätigte Einstufung bleibt regulär. 1.500 € × 7,3 % und × 1,45 % ergeben 109,50 € und 21,75 € KV.
    const shares = {
      kv: 13125,
      kvParts: { allgemein: 10950, zusatz: 2175 },
      rv: 13950,
      av: 1950,
      pv: 2700,
      total: 31725,
    }
    expect(
      socialInsurance({
        ...regular,
        year,
        svGrossCents: 150000,
        profile: parent,
      })
    ).toMatchObject({
      status: 'ok',
      kind: 'regulaer',
      bases: { rvCents: 150000 },
      ag: shares,
      an: shares,
      missing: [],
    })
  })

  it('rundet die beiden KV-Beiträge vor dem Addieren', () => {
    // 150.006 Cent × 7,3 % = 10.950,438 Cent, × 1,45 % = 2.175,087 Cent.
    const shares = { kv: 13125, kvParts: { allgemein: 10950, zusatz: 2175 } }
    const result = socialInsurance({
      ...regular,
      year,
      svGrossCents: 150006,
      profile: parent,
    })
    expect(result.ag).toMatchObject(shares)
    expect(result.an).toMatchObject(shares)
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
      // 500 € × 13 % bzw. 17,5 % KV = 65 € bzw. 87,50 €; RV: 75 € AG (15 %), 18 € AN (3,6 %).
      const kv = year === 2026 ? 6500 : 8750
      const agTotal = year === 2026 ? 14000 : 16250
      const rv = rvExemptMinijob ? 0 : 1800
      expect(
        socialInsurance({
          ...minijob,
          year,
          svGrossCents: 50000,
          profile: { healthInsurance: 'gesetzlich', rvExemptMinijob },
        })
      ).toMatchObject({
        status: 'ok',
        kind: 'minijob',
        ag: { kv, rv: 7500, av: 0, pv: 0, total: agTotal },
        an: { kv: 0, rv, av: 0, pv: 0, total: rv },
        assumptions: [],
        missing: [],
      })
    }
  )

  it('nennt die Annahmen bei fehlenden Minijob-Merkmalen', () => {
    // 500 € × 13 % bzw. 17,5 % KV und 500 € × 3,6 % AN-RV.
    expect(
      socialInsurance({ ...minijob, year, svGrossCents: 50000 })
    ).toMatchObject({
      status: 'ok',
      ag: { kv: year === 2026 ? 6500 : 8750 },
      an: { rv: 1800 },
      assumptions: [
        'Gesetzliche Krankenversicherung im Minijob angenommen.',
        'Rentenversicherungspflicht im Minijob angenommen.',
      ],
    })
  })

  it('setzt im RV-pflichtigen Minijob ohne Arbeitsentgelt auch die Mindestbemessung auf null Cent', () => {
    const zero = { kv: 0, rv: 0, av: 0, pv: 0, total: 0 }
    expect(
      socialInsurance({
        ...minijob,
        year,
        svGrossCents: 0,
        profile: { healthInsurance: 'gesetzlich', rvExemptMinijob: false },
      })
    ).toMatchObject({
      status: 'ok',
      kind: 'minijob',
      missing: [],
      bases: { rvCents: 0, employeeMinijobRvCents: 0 },
      an: zero,
      ag: zero,
    })
  })

  it('rundet den AN-RV-Eigenanteil oberhalb der Mindestbemessung separat', () => {
    // 175,03 € × 3,6 % = 6,30108 € → 6,30 €; AG: 175,03 € × 15 % → 26,25 €.
    expect(
      socialInsurance({ ...minijob, year, svGrossCents: 17503 })
    ).toMatchObject({
      bases: { employeeMinijobRvCents: 17503 },
      an: { rv: 630 },
      ag: { rv: 2625 },
    })
  })

  it('berücksichtigt die anteilige RV-Mindestbemessung bei einem Minijob im Teilmonat', () => {
    // 175 € × 20/30 → 116,67 €; bei 100 €: 21,70 € Mindestbeitrag − 15 € AG = 6,70 € AN.
    const input = { ...minijob, year, svDays: 20 }
    expect(socialInsurance({ ...input, svGrossCents: 10000 })).toMatchObject({
      bases: { rvCents: 10000, employeeMinijobRvCents: 11667 },
      an: { rv: 670 },
      ag: { rv: 1500 },
    })
    // 120 € liegen über der anteiligen Mindestbemessung. AN: 120 € × 3,6 % = 4,32 €.
    expect(socialInsurance({ ...input, svGrossCents: 12000 })).toMatchObject({
      bases: { rvCents: 12000, employeeMinijobRvCents: 12000 },
      an: { rv: 432 },
      ag: { rv: 1800 },
    })
  })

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
    // 2026: 5.812,50 € × 7,3 % bzw. 1,45 % → 424,31 € + 84,28 € KV; × 1,8 % → 104,63 € PV.
    // 8.450 € × 9,3 % bzw. 1,3 % = 785,85 € / 109,85 €.
    [
      2026,
      581250,
      581250,
      845000,
      { kv: 50859, pv: 10463, rv: 78585, av: 10985, total: 150892 },
    ],
    // 2027: 6.375 € × 7,3 % bzw. 1,45 % → 465,38 € + 92,44 € KV; 6.075 € × 1,8 % → 109,35 € PV.
    // 8.850 € × 9,3 % bzw. 1,3 % = 823,05 € / 115,05 €.
    [
      2027,
      637500,
      607500,
      885000,
      { kv: 55782, pv: 10935, rv: 82305, av: 11505, total: 160527 },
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
  const insurance = { ...midijob, year: 2026 }

  it('berechnet Entgelt im bestätigten Midijob bis zur Geringfügigkeitsgrenze', () => {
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
    // 399,13 € × 7,3 % → 29,14 €, × 1,45 % → 5,79 €. Verdoppelt sind das 69,86 € AG-KV.
    const at = socialInsurance({ ...insurance, svGrossCents: 60300, profile })
    expect(at).toMatchObject({
      kind: 'uebergangsbereich',
      bases: { rvCents: 39913, employeeTransitionCents: 0 },
      ag: {
        kv: 6986,
        kvParts: { allgemein: 5828, zusatz: 1158 },
        rv: 7424,
        av: 1038,
        pv: 1436,
        total: 16884,
      },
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
      ag: {
        kv: 6986,
        kvParts: { allgemein: 5828, zusatz: 1158 },
        rv: 7424,
        av: 1038,
        pv: 1436,
        total: 16884,
      },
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
      ag: {
        kv: 12242,
        kvParts: { allgemein: 10214, zusatz: 2028 },
        rv: 13012,
        av: 1818,
        pv: 2518,
        total: 29590,
      },
      an: {
        kv: 8750,
        kvParts: { allgemein: 7300, zusatz: 1450 },
        rv: 9300,
        av: 1300,
        pv: 1300,
        total: 20650,
      },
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

  it('rundet Monatsentgelt, Monatsbemessungen und anteilige Bemessungen auf Cent', () => {
    // 310,43 € × 30/13 → AE 716,38 €, daraus BE 529,05 €, AN-BE 162,32 €.
    // × 13/30 und auf Cent gerundet: 229,26 € und 70,34 €.
    expect(
      socialInsurance({
        ...insurance,
        svGrossCents: 31043,
        svDays: 13,
        profile: parent,
      })
    ).toMatchObject({
      kind: 'uebergangsbereich',
      bases: { rvCents: 22926, employeeTransitionCents: 7034 },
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

  it('entspricht dem amtlichen Teilmonat aus Beispiel 6 des Gemeinsamen Rundschreibens', () => {
    const {
      input,
      monthlyGrossCents,
      expectedMonthlyBases,
      expectedPartialBases,
    } = grExample6
    const params = { ...lohnParameter(2026), ...grExample6.params }
    expect(
      socialInsurance({
        ...input,
        params,
        svDays: 30,
        svGrossCents: monthlyGrossCents,
      })
    ).toMatchObject({
      status: 'ok',
      kind: 'uebergangsbereich',
      bases: expectedMonthlyBases,
    })
    expect(socialInsurance({ ...input, params })).toMatchObject({
      status: 'ok',
      kind: 'uebergangsbereich',
      bases: expectedPartialBases,
    })
  })

  test.each([63300, 63301, 150000, 200000])(
    'lässt 2027 bei %i Cent den Faktor F offen',
    (svGrossCents) => {
      expect(
        socialInsurance({
          ...midijob,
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
  it('rechnet einen Midijob 2027 oberhalb der Übergangsgrenze regulär', () => {
    expect(
      socialInsurance({
        ...midijob,
        year: 2027,
        svGrossCents: 200001,
        profile: parent,
      })
    ).toMatchObject({
      status: 'ok',
      kind: 'regulaer',
      bases: { rvCents: 200001 },
      missing: [],
    })
  })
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

  test.each([regular, midijob])(
    'meldet privat Versicherte mit Beschäftigungsart $employment und kurzfristig Beschäftigte',
    (employment) => {
      const input = { year: 2026, svGrossCents: 150000 }
      expect(
        socialInsurance({
          ...input,
          ...employment,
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
    }
  )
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
        ...midijob,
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

  it('nutzt das tatsächliche SV-Entgelt für Minijob-Umlagen und die Pauschsteuer', () => {
    const job = {
      ...minijob,
      grossCents: 52000,
      svGrossCents: 50000,
    }
    // Umlagen 2026: 500 € × 0,8 / 0,22 / 0,15 % = 4 / 1,10 / 0,75 €.
    // Pauschsteuer: 500 € × 2 % = 10 €. 520 € + 140 € AG + 5,85 € Umlagen + 10 €.
    expect(employerCost({ ...job, year: 2026 })).toMatchObject({
      levies: { baseCents: 50000, u1: 400, u2: 110, insolvency: 75 },
      flatTaxCents: 1000,
      totalCents: 67585,
      minimum: false,
    })
    // 2027: 520 € + 162,50 € AG + 0,75 € Insolvenzgeld + 10 € Pauschsteuer.
    expect(employerCost({ ...job, year: 2027 })).toMatchObject({
      levies: { baseCents: 50000, u1: null, u2: null, insolvency: 75 },
      flatTaxCents: 1000,
      totalCents: 69325,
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

describe('Lohnsteuerschätzung für laufenden Monatslohn', () => {
  const input = {
    year: 2026,
    monthlyTaxGrossCents: 320000,
    ...regular,
  }
  const taxProfile = {
    taxClass: 1,
    churchTax: true,
    childAllowances: 0,
    monthlyAllowanceCents: 0,
    kvAdditionalRate: 3,
    ...parent,
  }

  test.each([
    [
      'klasse-i-standard',
      regular,
      { taxClass: 1, pvChildless: true, childAllowances: 0, churchTax: false },
      {
        LZZ: 2,
        STKL: 1,
        af: 0,
        f: 1,
        R: 0,
        PVZ: 1,
        KVZ: 2.9,
        PVS: 0,
        ALTER1: 0,
      },
      0,
    ],
    [
      'klasse-iv-faktor',
      regular,
      {
        taxClass: 4,
        factor: 0.912,
        childAllowances: 2.5,
        churchTax: true,
        kvAdditionalRate: '3.50',
        pvChildless: false,
        pvChildrenUnder25: 2,
        monthlyAllowanceCents: 12345,
      },
      { af: 1, f: 0.912, ZKF: 2.5, R: 1, KVZ: 3.5, PVA: 1, LZZFREIB: 12345 },
      3130,
    ],
    [
      'midijob',
      midijob,
      { taxClass: 1, pvChildless: true, childAllowances: 0, churchTax: false },
      { PKV: 0, KRV: 0, ALV: 0, PVZ: 1 },
      0,
    ],
    [
      'minijob-rv-pflichtig',
      minijob,
      {
        taxClass: 6,
        minijobFlatTax: false,
        rvExemptMinijob: false,
        childAllowances: 0,
        churchTax: false,
      },
      { PKV: 1, PKPV: 0, KRV: 0, ALV: 1, PVZ: 0, PVA: 0 },
      0,
    ],
    [
      'minijob-rv-befreit',
      minijob,
      {
        taxClass: 6,
        minijobFlatTax: false,
        rvExemptMinijob: true,
        childAllowances: 0,
        churchTax: true,
      },
      { PKV: 1, PKPV: 0, KRV: 1, ALV: 1, PVZ: 0, PVA: 0 },
      693, // BK = 7708 Cent × 9 % = 693,72 Cent. Bruchteile entfallen.
    ],
    [
      'pv-abschlag-vier',
      regular,
      {
        taxClass: 3,
        pvChildless: false,
        pvChildrenUnder25: 7,
        childAllowances: 0,
        churchTax: true,
      },
      { PVA: 4, PVZ: 0 },
      4700,
    ],
  ])(
    'übernimmt die PAP-Werte für %s',
    (name, employment, profile, mapping, churchTaxCents) => {
      const { eingaben, ausgaben } = bmfCases.find(
        (entry) => entry.name === name
      )
      const result = wageTax({
        ...input,
        ...employment,
        monthlyTaxGrossCents: eingaben.RE4,
        profile,
      })
      expect(result).toMatchObject({
        status: 'ok',
        year: 2026,
        kind: 'pap',
        estimated: true,
        papInput: { ...eingaben, ...mapping },
        lohnsteuerCents: ausgaben.LSTLZZ,
        soliCents: ausgaben.SOLZLZZ,
        kirchensteuerBaseCents: ausgaben.BK,
        kirchensteuerCents: churchTaxCents,
        missing: [],
      })
    }
  )

  test.each([undefined, null])(
    'lässt bei Kirchensteuerpflicht %p nur Kirchensteuer und Basis offen',
    (churchTax) => {
      const month = { ...input, monthlyTaxGrossCents: 850000 }
      const known = wageTax({ ...month, profile: taxProfile })
      expect(known.kirchensteuerCents).toBeGreaterThan(0)
      expect(known.soliCents).toBeGreaterThan(0)

      expect(
        wageTax({ ...month, profile: { ...taxProfile, churchTax } })
      ).toMatchObject({
        status: 'ok',
        kind: 'pap',
        lohnsteuerCents: known.lohnsteuerCents,
        soliCents: known.soliCents,
        kirchensteuerCents: null,
        kirchensteuerBaseCents: null,
        missing: ['kirchensteuer'],
        assumptions: [],
      })
    }
  )

  test.each([undefined, null])(
    'lässt bei Kinderfreibeträgen %p Soli, Kirchensteuer und Basis offen',
    (childAllowances) => {
      const month = { ...input, monthlyTaxGrossCents: 850000 }
      const without = wageTax({ ...month, profile: taxProfile })
      const withChild = wageTax({
        ...month,
        profile: { ...taxProfile, childAllowances: 1 },
      })
      expect(withChild.lohnsteuerCents).toBe(without.lohnsteuerCents)
      expect(withChild.soliCents).toBeLessThan(without.soliCents)
      expect(withChild.kirchensteuerBaseCents).toBeLessThan(
        without.kirchensteuerBaseCents
      )

      expect(
        wageTax({ ...month, profile: { ...taxProfile, childAllowances } })
      ).toMatchObject({
        status: 'ok',
        kind: 'pap',
        lohnsteuerCents: withChild.lohnsteuerCents,
        soliCents: null,
        kirchensteuerCents: null,
        kirchensteuerBaseCents: null,
        missing: ['kinderfreibetraege'],
        assumptions: [],
      })
    }
  )

  test.each([undefined, null])(
    'verwendet bei Monatsfreibetrag %p die dokumentierte Vorgabe',
    (monthlyAllowanceCents) => {
      const result = wageTax({
        ...input,
        profile: { ...taxProfile, monthlyAllowanceCents },
      })
      expect(result).toEqual({
        ...wageTax({ ...input, profile: taxProfile }),
        assumptions: ['Kein Lohnsteuer-Freibetrag eingetragen.'],
      })
      expect(result.papInput.LZZFREIB).toBe(0)
    }
  )

  test.each([
    [regular, { pvChildless: undefined, pvChildrenUnder25: 2 }],
    [midijob, { pvChildless: false, pvChildrenUnder25: null }],
    [regular, { pvChildless: false, pvChildrenUnder25: -1 }],
  ])('lässt bei %p mit PV-Merkmalen %p die Steuern offen', (job, pv) => {
    const profile = { ...taxProfile, ...pv }
    expect(
      socialInsurance({ ...job, year: 2026, svGrossCents: 145000, profile })
    ).toMatchObject({
      status: 'ok',
      an: { pv: null },
      missing: ['pv-merkmale'],
    })
    expect(wageTax({ ...input, ...job, profile })).toMatchObject({
      status: 'ok',
      kind: 'pap',
      lohnsteuerCents: null,
      soliCents: null,
      kirchensteuerCents: null,
      kirchensteuerBaseCents: null,
      papInput: null,
      missing: ['pv-merkmale'],
      assumptions: [],
    })
  })

  test('übernimmt bei Kinderlosenzuschlag keinen PV-Abschlag', () => {
    const profile = { ...taxProfile, pvChildless: true, pvChildrenUnder25: 2 }
    const job = { ...regular, year: 2026, svGrossCents: 145000 }
    expect(socialInsurance({ ...job, profile })).toEqual(
      socialInsurance({
        ...job,
        profile: { ...profile, pvChildrenUnder25: undefined },
      })
    )
    expect(wageTax({ ...input, profile })).toMatchObject({
      status: 'ok',
      papInput: { PVZ: 1, PVA: 0 },
      missing: [],
    })
  })

  test('meldet alle offenen Kirchensteuer-, Kinder- und PV-Merkmale', () => {
    expect(wageTax({ ...input, profile: { taxClass: 1 } })).toMatchObject({
      status: 'ok',
      missing: ['kirchensteuer', 'kinderfreibetraege', 'pv-merkmale'],
    })
  })

  test('übergibt anteiligen Monatslohn mit dem Monatszeitraum an den PAP', () => {
    expect(
      wageTax({ ...input, monthlyTaxGrossCents: 125000, profile: taxProfile })
    ).toMatchObject({ status: 'ok', papInput: { LZZ: 2, RE4: 125000 } })
  })

  test('nennt den Durchschnittszusatzbeitrag als Annahme', () => {
    const result = wageTax({
      ...input,
      profile: { ...taxProfile, kvAdditionalRate: undefined },
    })
    expect(result.papInput.KVZ).toBe(2.9)
    expect(result.assumptions).toContain(
      'Durchschnittlicher Zusatzbeitrag zur Krankenversicherung verwendet.'
    )
  })

  test('berücksichtigt den Faktor nur in Steuerklasse IV', () => {
    const result = wageTax({
      ...input,
      profile: { ...taxProfile, factor: 0.912 },
    })
    expect(result.papInput).toMatchObject({ af: 0, f: 1 })
    expect(() =>
      wageTax({ ...input, profile: { taxClass: 4, factor: 0.9123 } })
    ).toThrow(TypeError)
  })

  test.each([undefined, null, {}, { minijobFlatTax: true }])(
    'pauschaler Minijob ohne Steuerklasse (%p) hat keinen AN-Steuerabzug',
    (profile) => {
      expect(
        wageTax({
          ...input,
          ...minijob,
          monthlyTaxGrossCents: 55234,
          profile,
        })
      ).toMatchObject({
        status: 'ok',
        estimated: true,
        kind: 'pauschal',
        papInput: null,
        lohnsteuerCents: 0,
        soliCents: 0,
        kirchensteuerCents: 0,
        kirchensteuerBaseCents: 0,
        missing: [],
        assumptions: profile?.minijobFlatTax
          ? []
          : ['Pauschalbesteuerung im Minijob angenommen.'],
      })
    }
  )

  test('individuell besteuerter Minijob benötigt eine Steuerklasse', () => {
    expect(
      wageTax({ ...input, ...minijob, profile: { minijobFlatTax: false } })
    ).toMatchObject({ status: 'no-tax-profile', missing: ['taxClass'] })
  })

  test.each([undefined, null, {}])(
    'fehlende Steuerklasse (%p) bleibt offen',
    (profile) => {
      expect(wageTax({ ...input, profile })).toMatchObject({
        status: 'no-tax-profile',
        estimated: true,
        missing: ['taxClass'],
      })
    }
  )

  test.each([
    ['versicherungspflichtig', 'privat'],
    ['midijob', 'privat'],
    ['kurzfristig', 'gesetzlich'],
  ])('meldet %s / %s als nicht unterstützt', (employment, healthInsurance) => {
    expect(
      wageTax({
        ...input,
        employment,
        profile: { taxClass: 1, healthInsurance },
      })
    ).toMatchObject({
      status: 'unsupported',
      estimated: true,
      missing: ['lohnsteuer'],
    })
  })

  test.each([2027, 2028])(
    'ohne PAP für %i bleibt die Lohnsteuer offen',
    (year) => {
      expect(
        wageTax({ ...input, year, params: lohnParameter(2026) })
      ).toMatchObject({
        status: 'no-config',
        estimated: true,
        year,
        message: `Lohnsteuer ${year} offen – der endgültige Programmablaufplan ${year} ist noch nicht veröffentlicht.`,
        missing: ['pap'],
      })
    }
  )

  test.each([2026, 2027])(
    'Saarland-Satz der Kirchensteuer ist 9 %% für %i',
    (year) => {
      expect(lohnParameter(year).kirchensteuer.saarlandRate).toBe(9000)
    }
  )
})
