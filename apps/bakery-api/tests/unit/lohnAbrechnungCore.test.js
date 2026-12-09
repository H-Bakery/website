const {
  normalizeStatement,
  checkStatement,
  statementChecks,
  statementTotals,
} = require('../../src/services/lohn-abrechnung.core')

const complete = { grossCents: 160000, netCents: 130000, payoutCents: 130000 }

describe('Abrechnung vom Steuerberater', () => {
  it('unterscheidet fehlende Werte und ausdrücklich ausgewiesene Nullen', () => {
    const result = normalizeStatement({
      ...complete,
      hours: 2.01,
      taxGrossCents: 0,
      soliCents: '',
      lohnsteuerCents: null,
    })
    expect(result).toMatchObject({
      ok: true,
      value: {
        hours: 2.01,
        taxGrossCents: 0,
        soliCents: null,
        lohnsteuerCents: null,
        kirchensteuerCents: null,
      },
    })
  })

  it('verlangt die Hauptbeträge von Hand und erlaubt unvollständige Importe', () => {
    expect(normalizeStatement({ source: 'csv' })).toEqual({
      ok: false,
      errors: {
        grossCents: 'Gesamtbrutto fehlt.',
        netCents: 'Netto fehlt.',
        payoutCents: 'Auszahlung fehlt.',
      },
    })
    expect(normalizeStatement({}, 'csv')).toMatchObject({
      ok: true,
      value: { grossCents: null, netCents: null, payoutCents: null },
    })
    expect(
      normalizeStatement({ grossCents: 0, netCents: 0, payoutCents: 0 }).ok
    ).toBe(true)
  })

  it.each([
    ['hours', 744.01],
    ['hours', 0.001],
    ['hours', -0.01],
    ['hours', Infinity],
    ['hours', '10,50'],
    ['netCents', -1],
    ['netCents', 10000001],
    ['netCents', 1.5],
    ['netCents', '1000'],
    ['deductionsCents', -10000001],
  ])('weist %s = %s als Feldfehler aus', (field, value) => {
    expect(normalizeStatement({ ...complete, [field]: value })).toMatchObject({
      ok: false,
      errors: { [field]: expect.any(String) },
    })
  })

  it('nimmt die Grenzwerte an', () => {
    expect(
      normalizeStatement({
        ...complete,
        hours: 744,
        grossCents: 10000000,
        deductionsCents: -10000000,
      }).ok
    ).toBe(true)
  })

  const allDeductions = {
    lohnsteuerCents: 10000,
    soliCents: 0,
    kirchensteuerCents: 0,
    kvAnCents: 12000,
    rvAnCents: 5000,
    avAnCents: 1000,
    pvAnCents: 2000,
  }

  it.each([100, -100, 101, -101])(
    'prüft Netto bei vollständigen Posten und einer Abweichung von %s Cent',
    (differenceCents) => {
      const netCents = complete.netCents + differenceCents
      const { checks, checkStatuses, checkMissing } = statementChecks({
        ...complete,
        ...allDeductions,
        netCents,
        payoutCents: netCents,
      })
      expect(checkMissing.netto).toEqual([])
      if (Math.abs(differenceCents) === 100) {
        expect(checks).toEqual([])
        expect(checkStatuses.netto).toBe('ok')
      } else {
        expect(checks).toEqual([
          expect.objectContaining({
            code: 'netto',
            differenceCents,
            missing: [],
          }),
        ])
        expect(checks[0].message).toContain('1,01')
        expect(checks[0].message).not.toContain('mindestens')
        expect(checkStatuses.netto).toBe('abweichung')
      }
    }
  )

  it('zählt leere Posten nie als 0: nicht prüfbar, außer die Abweichung ist bewiesen', () => {
    const partial = {
      ...complete,
      lohnsteuerCents: 10000,
      kvAnCents: 20000,
      soliCents: 0,
    }
    const missing = [
      'kirchensteuerCents',
      'rvAnCents',
      'avAnCents',
      'pvAnCents',
    ]
    // Brutto = Netto ohne jeden Abzug: die leeren Posten könnten alles sein.
    expect(
      statementChecks({ grossCents: 1000, netCents: 1000, payoutCents: 1000 })
    ).toMatchObject({
      checks: [],
      checkStatuses: { netto: 'nicht-pruefbar' },
      checkMissing: {
        netto: [
          'lohnsteuerCents',
          'soliCents',
          'kirchensteuerCents',
          'kvAnCents',
          'rvAnCents',
          'avAnCents',
          'pvAnCents',
        ],
      },
    })
    // Netto passt zu den ausgewiesenen Posten oder liegt darunter: erklärbar.
    for (const netCents of [130000, 129000]) {
      const result = statementChecks({
        ...partial,
        netCents,
        payoutCents: netCents,
      })
      expect(result.checks).toEqual([])
      expect(result.checkStatuses.netto).toBe('nicht-pruefbar')
      expect(result.checkMissing.netto).toEqual(missing)
    }
    // Netto schon über Brutto − ausgewiesene Abzüge: kein leerer Posten erklärt das.
    const { checks, checkStatuses } = statementChecks({
      ...partial,
      netCents: 130101,
      payoutCents: 130101,
    })
    expect(checkStatuses.netto).toBe('abweichung')
    expect(checks).toEqual([
      expect.objectContaining({ code: 'netto', differenceCents: 101, missing }),
    ])
    expect(checks[0].message).toContain('mindestens 1,01')
    expect(checks[0].message).toContain('Nicht ausgewiesen: Kirchensteuer')
  })

  it('lässt die Auszahlung ohne sonstige Abzüge ungeprüft, denn die dürfen negativ sein', () => {
    const base = { netCents: 10000, mealBenefitCents: 1200, benefitCents: 0 }
    for (const payoutCents of [8800, 9000, 8000]) {
      const result = statementChecks({ ...base, payoutCents })
      expect(result.checks).toEqual([])
      expect(result.checkStatuses.auszahlung).toBe('nicht-pruefbar')
      expect(result.checkMissing.auszahlung).toEqual(['deductionsCents'])
    }
    // Ohne Sachbezug Verpflegung, aber mit Abzügen: zu hohe Auszahlung ist bewiesen.
    expect(
      checkStatement({
        netCents: 10000,
        deductionsCents: 0,
        payoutCents: 10001,
      })
    ).toEqual([
      expect.objectContaining({
        code: 'auszahlung',
        differenceCents: 1,
        missing: ['mealBenefitCents', 'benefitCents'],
      }),
    ])
  })

  it('zieht beide Sachbezüge ab und rechnet eine Erstattung hinzu', () => {
    const record = {
      netCents: 10000,
      mealBenefitCents: 1200,
      benefitCents: 650,
      deductionsCents: -170,
    }
    expect(checkStatement({ ...record, payoutCents: 8320 })).toEqual([])
    expect(checkStatement({ ...record, payoutCents: 8319 })).toEqual([
      expect.objectContaining({
        code: 'auszahlung',
        differenceCents: -1,
        missing: [],
      }),
    ])
  })

  it('unterscheidet nicht prüfbare Summen und ausgewiesene Nullen', () => {
    expect(statementChecks({ netCents: 1000, kvAgCents: 20 })).toEqual({
      checks: [],
      checkStatuses: {
        netto: 'nicht-pruefbar',
        auszahlung: 'nicht-pruefbar',
        arbeitgeber: 'nicht-pruefbar',
      },
      checkMissing: {
        netto: ['grossCents'],
        auszahlung: ['payoutCents'],
        arbeitgeber: ['employerTotalCents'],
      },
    })
    // Ausgewiesene AG-Summe ohne Einzelposten: nicht prüfbar, keine Abweichung.
    expect(statementChecks({ employerTotalCents: 21300 })).toMatchObject({
      checks: [],
      checkStatuses: { arbeitgeber: 'nicht-pruefbar' },
    })
    // Alle Einzelposten ausgewiesen, auch als 0: prüfbar.
    expect(
      statementChecks({
        employerTotalCents: 4,
        kvAgCents: 3,
        rvAgCents: 0,
        avAgCents: 0,
        pvAgCents: 0,
        leviesCents: 1,
        flatRateCents: 0,
      }).checkStatuses.arbeitgeber
    ).toBe('ok')
    expect(checkStatement({ employerTotalCents: 0, kvAgCents: 1 })).toEqual([
      expect.objectContaining({ code: 'arbeitgeber', differenceCents: -1 }),
    ])
    expect(
      checkStatement({ employerTotalCents: 4, kvAgCents: 3, leviesCents: 1 })
    ).toEqual([])
  })

  it('liefert für den Abgleich Teilbeträge mit Lücken und bevorzugt die ausgewiesene AG-Summe', () => {
    const values = {
      grossCents: 80000,
      lohnsteuerCents: 3900,
      soliCents: 0,
      kvAnCents: 800,
      kvAgCents: 1000,
      leviesCents: 90,
      flatRateCents: 170,
    }
    expect(statementTotals({ ...values, employerTotalCents: 1300 })).toEqual({
      taxCents: { cents: 3900, missing: ['kirchensteuerCents'] },
      svCents: {
        cents: 2100,
        missing: ['rvAnCents', 'avAnCents', 'pvAnCents'],
      },
      employerCostCents: { cents: 81300, missing: [] },
    })
    expect(statementTotals(values).employerCostCents).toEqual({
      cents: 81260,
      missing: ['rvAgCents', 'avAgCents', 'pvAgCents'],
    })
    expect(
      statementTotals({ employerTotalCents: 0 }).employerCostCents
    ).toEqual({
      cents: 0,
      missing: ['grossCents'],
    })
    expect(
      Object.values(statementTotals({})).map(({ cents }) => cents)
    ).toEqual([null, null, null])
  })

  it('ordnet einen erfundenen Minijob SV- und Steuersumme zu', () => {
    // Minijob mit Pauschsteuer: pauschale KV/RV bei KV/RV (AG), Pauschsteuer
    // getrennt; alles geht an die Minijob-Zentrale, nichts an das Finanzamt.
    const minijob = {
      grossCents: 50000,
      lohnsteuerCents: 0,
      soliCents: 0,
      kirchensteuerCents: 0,
      kvAnCents: 0,
      rvAnCents: 1800,
      avAnCents: 0,
      pvAnCents: 0,
      netCents: 48200,
      deductionsCents: 0,
      mealBenefitCents: 0,
      benefitCents: 0,
      payoutCents: 48200,
      kvAgCents: 6500,
      rvAgCents: 7500,
      avAgCents: 0,
      pvAgCents: 0,
      leviesCents: 700,
      flatRateCents: 1000,
      employerTotalCents: 15700,
    }
    expect(statementChecks(minijob).checkStatuses).toEqual({
      netto: 'ok',
      auszahlung: 'ok',
      arbeitgeber: 'ok',
    })
    expect(statementTotals(minijob)).toEqual({
      taxCents: { cents: 0, missing: [] },
      svCents: { cents: 17500, missing: [] },
      employerCostCents: { cents: 65700, missing: [] },
    })
  })
})
