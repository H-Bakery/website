/* eslint-env jest */
const { trainingStatus } = require('../../src/services/trainings.core')

const VERA = { displayName: 'Vera Beispiel', area: 'verkauf', entryDate: null }

describe('Schulungsstatus', () => {
  it.each([
    ['2026-11-10', 'ok'],
    ['2026-11-11', 'bald'], // Genau 60 Tage bis zum Termin.
    ['2026-11-15', 'bald'],
    ['2027-01-10', 'bald'],
    ['2027-01-11', 'ueberfaellig'],
  ])('berechnet am %s den IfSG-Status %s', (today, state) => {
    const result = trainingStatus(
      VERA,
      [
        { kind: 'ifsg_belehrung', date: '2025-01-10' },
        { kind: 'ifsg_erstbelehrung', date: '2024-10-11' },
        { kind: 'sonstige', date: '2025-12-10' },
      ],
      today
    )
    expect(result.obligations[0]).toEqual({
      kind: 'ifsg_belehrung',
      last: '2025-01-10',
      due: '2027-01-10',
      state,
    })
  })

  it('zeigt beide Pflichten ohne Eintrag als offen', () => {
    expect(trainingStatus(VERA, [], '2026-11-15')).toEqual({
      required: true,
      obligations: ['ifsg_belehrung', 'hygieneschulung'].map((kind) => ({
        kind,
        last: null,
        due: null,
        state: 'offen',
      })),
      warnings: [],
      alert: 'offen',
    })
  })

  it('zeigt eine Hygieneschulung von vor 13 Monaten als überfällig', () => {
    const result = trainingStatus(
      VERA,
      [{ kind: 'hygieneschulung', date: '2025-10-15' }],
      '2026-11-15'
    )
    expect(result.obligations[1]).toEqual({
      kind: 'hygieneschulung',
      last: '2025-10-15',
      due: '2026-10-15',
      state: 'ueberfaellig',
    })
    expect(result.alert).toBe('ueberfaellig')
  })

  it('verwendet auch die Erstbelehrung für die Fälligkeit und kürzt den Schalttag', () => {
    const result = trainingStatus(
      VERA,
      [
        { kind: 'ifsg_erstbelehrung', date: '2024-02-29' },
        { kind: 'hygieneschulung', date: '2024-02-29' },
      ],
      '2024-03-01'
    )
    expect(result.obligations.map(({ due }) => due)).toEqual([
      '2026-02-28',
      '2025-02-28',
    ])
  })

  it('warnt bei einer vier Monate alten Erstbescheinigung auch nach der Folgebelehrung', () => {
    const rows = [
      { kind: 'ifsg_erstbelehrung', date: '2026-01-15' },
      { kind: 'ifsg_belehrung', date: '2026-06-15' },
    ]
    const today = '2026-11-15'
    expect(
      trainingStatus({ ...VERA, entryDate: '2026-05-15' }, rows, today).warnings
    ).toEqual([
      {
        code: 'ifsg_certificate_too_old',
        message: 'Bescheinigung bei Arbeitsbeginn älter als 3 Monate',
      },
    ])
    expect(
      trainingStatus({ ...VERA, entryDate: '2026-04-15' }, rows, today).warnings
    ).toEqual([])
    expect(trainingStatus(VERA, rows, today).warnings).toEqual([])
  })

  it('kürzt die Drei-Monats-Frist am Monatsende und nimmt den letzten Nachweis vor Eintritt', () => {
    const vera = { ...VERA, entryDate: '2024-02-29' }
    const today = '2024-04-01'
    const early = { kind: 'ifsg_erstbelehrung', date: '2023-10-31' }
    const onTime = { ...early, date: '2023-11-30' }
    const afterEntry = { ...early, date: '2024-03-01' }
    expect(
      trainingStatus(vera, [early, afterEntry], today).warnings
    ).toHaveLength(1)
    expect(
      trainingStatus(vera, [onTime, early, afterEntry], today).warnings
    ).toEqual([])
  })

  it.each(['buero', 'fahrer'])(
    'zeigt für %s ohne Einträge keine offenen Pflichten',
    (area) => {
      expect(trainingStatus({ ...VERA, area }, [], '2026-11-15')).toEqual({
        required: false,
        obligations: [],
        warnings: [],
        alert: null,
      })
    }
  )

  it('zeigt im Büro eine erfasste Schulung mit Fälligkeit, die fehlende nicht als offen', () => {
    const result = trainingStatus(
      { ...VERA, area: 'buero' },
      [{ kind: 'hygieneschulung', date: '2025-10-15' }],
      '2026-11-15'
    )
    expect(result.obligations).toEqual([
      {
        kind: 'hygieneschulung',
        last: '2025-10-15',
        due: '2026-10-15',
        state: 'ueberfaellig',
      },
    ])
    expect(result.alert).toBe('ueberfaellig')
  })
})
