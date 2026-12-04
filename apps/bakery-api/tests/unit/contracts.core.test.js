/* eslint-env jest */
const core = require('../../src/services/vacation.core')

const january = core.monthOf('2027-01-01')
const february = core.monthOf('2027-02-01')
const base = {
  id: 1,
  entryDate: '2027-01-01',
  weeklyHours: 20,
  hourlyWageCents: 1501,
  employmentType: 'teilzeit',
}
const first = {
  validFrom: '2027-01-01',
  weeklyHours: 20,
  hourlyWageCents: 1501,
  employmentType: 'teilzeit',
}
const second = { ...first, validFrom: '2027-02-01', weeklyHours: 25 }
const vera = { ...base, contracts: [first, second] }

describe('Vertragsstände', () => {
  it('findet den jüngsten wirksamen Stand auch in einer unsortierten Liste', () => {
    const contracts = [second, first]
    expect(core.contractAt(contracts, '2026-12-31')).toBeNull()
    expect(core.contractAt(contracts, '2027-01-01')).toBe(first)
    expect(core.contractAt(contracts, '2027-01-31')).toBe(first)
    expect(core.contractAt(contracts, '2027-02-01')).toBe(second)
    expect(core.contractAt(contracts, '2027-07-01')).toBe(second)
    expect(core.contractAt([], '2027-02-01')).toBeNull()
  })

  it('lässt Veras Januar-Soll bei 20 Stunden und nimmt im Februar 25 Stunden', () => {
    for (const [month, weeklyHours] of [
      [january, 20],
      [february, 25],
    ]) {
      const expected = core.plannedHours({
        ...month,
        employee: { ...base, weeklyHours },
      })
      const hours = core.monthHours({
        month,
        today: '2027-03-01',
        employee: vera,
      })
      expect(hours.targetMinutes).toBe(expected.targetMinutes)
    }
  })

  it('teilt das Soll tageweise und rundet erst die Summe', () => {
    const employee = {
      ...base,
      contracts: [first, { ...second, validFrom: '2027-02-15' }],
    }
    // Beide Februarhälften haben je 12 Öffnungstage.
    const expected = (12 * 20 * 60) / 6 + (12 * 25 * 60) / 6
    expect(core.plannedHours({ ...february, employee }).targetMinutes).toBe(
      expected
    )
  })

  it('meldet Vertragsänderungen des ganzen Monats in Datumsreihenfolge', () => {
    const changed = {
      ...second,
      validFrom: '2027-02-15',
      hourlyWageCents: null,
      employmentType: 'minijob',
    }
    const employee = {
      ...base,
      contracts: [
        changed,
        { ...second, validFrom: '2027-02-04', employmentConfirmed: true },
        { ...changed, validFrom: '2027-03-01', weeklyHours: 9 },
        first,
        second,
      ],
    }
    const month = (range) =>
      core.monthHours({ month: range, today: '2027-02-03', employee })
    expect(month(january).contractChange).toBeNull()
    expect(month(february).contractChange).toEqual({
      hours: true,
      wage: true,
      type: true,
      dates: ['2027-02-01', '2027-02-15'],
    })
    expect(month(core.monthOf('2027-03-01')).contractChange).toEqual({
      hours: true,
      wage: false,
      type: false,
      dates: ['2027-03-01'],
    })
  })

  it.each([undefined, []])(
    'meldet keine Änderung ohne Historie (%p)',
    (contracts) => {
      expect(
        core.monthHours({
          month: february,
          today: '2027-03-01',
          employee: { ...base, contracts },
        }).contractChange
      ).toBeNull()
    }
  )

  it('meldet den ersten Stand mitten im Monat nicht als Änderung', () => {
    expect(
      core.monthHours({
        month: february,
        today: '2027-02-20',
        employee: {
          ...base,
          contracts: [{ ...first, validFrom: '2027-02-15' }],
        },
      }).contractChange
    ).toBeNull()
  })

  it('meldet nach dem Löschen des einzigen Wechsels im Monat keine Änderung', () => {
    const contracts = [first, second]
    const change = () =>
      core.monthHours({
        month: february,
        today: '2027-02-20',
        employee: { ...base, contracts },
      }).contractChange
    expect(change()?.dates).toEqual(['2027-02-01'])
    contracts.pop()
    expect(change()).toBeNull()
  })

  it('bewertet Schichten mit ihrem Lohn und Überstunden mit dem Monatsendlohn', () => {
    const employee = {
      ...base,
      contracts: [
        { ...first, weeklyHours: 0 },
        {
          ...first,
          validFrom: '2027-02-15',
          weeklyHours: 0,
          hourlyWageCents: 1819,
          employmentType: 'minijob',
        },
      ],
    }
    const shifts = [
      {
        employeeId: 1,
        date: '2027-02-03',
        startTime: '06:00',
        endTime: '07:15',
      },
      {
        employeeId: 1,
        date: '2027-02-16',
        startTime: '06:00',
        endTime: '07:15',
      },
    ]
    const hours = core.monthHours({
      month: february,
      today: '2027-02-10',
      employee,
      shifts,
    })
    expect(hours.wageCost).toMatchObject({
      toDate: { hourlyWageCents: 1501, amountCents: 1876 },
      full: { hourlyWageCents: null, amountCents: 4150 },
    })
    expect(hours.pay).toMatchObject({
      status: 'ok',
      overtimeMinutes: 75,
      hourlyWageCents: 1819,
      amountCents: 2274,
      wageChangedInMonth: true,
    })
    expect(hours.minijob).toMatchObject({
      status: 'ok',
      plannedCostCents: 2274,
    })
    // Der Minijob-Stand beginnt erst nach dem Austritt.
    expect(
      core.monthHours({
        month: february,
        today: '2027-02-20',
        employee: { ...employee, exitDate: '2027-02-14' },
        shifts,
      }).minijob
    ).toBeNull()
  })

  it.each([
    ['teilzeit', 'minijob', 7200],
    ['minijob', 'teilzeit', 3000],
  ])(
    'wertet beim Wechsel von %s zu %s nur Schichten im Minijob',
    (before, after, plannedCostCents) => {
      const employee = {
        ...base,
        contracts: [
          { ...first, employmentType: before, hourlyWageCents: 1500 },
          {
            ...second,
            validFrom: '2027-02-15',
            employmentType: after,
            hourlyWageCents: 1800,
          },
        ],
      }
      const shifts = [
        {
          employeeId: 1,
          date: '2027-02-14',
          startTime: '06:00',
          endTime: '08:00',
        },
        {
          employeeId: 1,
          date: '2027-02-15',
          startTime: '06:00',
          endTime: '07:00',
        },
        {
          employeeId: 1,
          date: '2027-02-16',
          startTime: '06:00',
          endTime: '09:00',
        },
      ]
      const hours = core.monthHours({
        month: february,
        today: '2027-03-01',
        employee,
        shifts,
      })
      expect(hours.wageCost.full.amountCents).toBe(10200)
      expect(hours.minijob).toMatchObject({ status: 'ok', plannedCostCents })
    }
  )

  it('hält Lohn und Soll bei einer Lücke vor dem ersten Stand offen', () => {
    const employee = {
      ...base,
      contracts: [{ ...first, validFrom: '2027-02-10' }],
    }
    const shifts = [
      {
        employeeId: 1,
        date: '2027-02-05',
        startTime: '06:00',
        endTime: '07:00',
      },
      {
        employeeId: 1,
        date: '2027-02-11',
        startTime: '06:00',
        endTime: '07:00',
      },
    ]
    const hours = core.monthHours({
      month: february,
      today: '2027-03-01',
      employee,
      shifts,
    })
    expect(hours).toMatchObject({
      status: 'no-target',
      targetMinutes: null,
      plannedMinutes: 120,
    })
    expect(hours.wageCost.full).toMatchObject({
      status: 'no-wage',
      amountCents: null,
    })
  })

  it('verlangt Wochenstunden nur für gewichtete Tage nach Abzug der Abwesenheit', () => {
    const employee = {
      ...vera,
      contracts: [
        { ...first, validFrom: '2027-02-02', weeklyHours: null },
        { ...second, validFrom: '2027-02-03' },
      ],
    }
    const period = { from: '2027-02-01', to: '2027-02-03', employee }
    const absence = {
      employeeId: 1,
      type: 'urlaub',
      startDate: '2027-02-02',
      endDate: '2027-02-02',
    }
    expect(core.plannedHours(period).targetMinutes).toBeNull()
    expect(
      core.plannedHours({
        ...period,
        absences: [{ ...absence, halfDay: true }],
      }).targetMinutes
    ).toBeNull()
    expect(core.plannedHours({ ...period, absences: [absence] })).toMatchObject(
      {
        status: 'ok',
        creditedDays: 1,
        targetMinutes: 250,
      }
    )
  })

  it.each([
    ['Ruhetag', [1], []],
    [
      'vollständig angerechneten Urlaubstag',
      [],
      [
        {
          employeeId: 1,
          type: 'urlaub',
          startDate: '2027-02-01',
          endDate: '2027-02-01',
        },
      ],
    ],
  ])(
    'hält das Soll mit einer Schicht ohne Vertrag am %s offen',
    (_day, closedWeekdays, absences) => {
      const employee = {
        ...base,
        contracts: [{ ...first, validFrom: '2027-02-02' }],
      }
      const input = {
        month: february,
        today: '2027-03-01',
        employee,
        closedWeekdays,
        absences,
      }
      expect(core.monthHours(input).targetMinutes).toBeGreaterThan(0)
      expect(
        core.monthHours({
          ...input,
          shifts: [
            {
              employeeId: 1,
              date: '2027-02-01',
              startTime: '06:00',
              endTime: '08:00',
            },
          ],
        })
      ).toMatchObject({
        status: 'no-target',
        plannedMinutes: 120,
        targetMinutes: null,
        diffMinutes: null,
        pay: { status: 'no-target', overtimeMinutes: null, amountCents: null },
        wageCost: { full: { status: 'no-wage', amountCents: null } },
      })
    }
  )

  it('vergleicht Dezimalwerte numerisch und unterscheidet fehlende von 0 Stunden', () => {
    expect(
      core.contractsEqual(
        { weeklyHours: '20.00', hourlyWageCents: null },
        { weeklyHours: 20, hourlyWageCents: null }
      )
    ).toBe(true)
    expect(core.contractsEqual({ weeklyHours: null }, { weeklyHours: 0 })).toBe(
      false
    )
    expect(
      core.validFromWithinEmployment('2027-02-01', '2027-02-01', '2027-02-01')
    ).toBe(true)
    expect(core.validFromWithinEmployment('2027-02-30', null, null)).toBe(false)
  })
})
