const { monthHoursReport } = require('../../src/services/lohn.core')

const employee = { id: 1, displayName: 'Bernd Muster' }
const shift = (date, startTime, endTime, breakMinutes = 0, employeeId = 1) => ({
  date,
  startTime,
  endTime,
  breakMinutes,
  employeeId,
})

function report(shifts, options) {
  return monthHoursReport({ month: '2027-01', employee, shifts, ...options })
}

const narrowNightRule = {
  kind: 'nacht',
  validFrom: '2027-01-01',
  percent: 25,
  fromTime: '22:00',
  toTime: '05:00',
}

it('schneidet die mittige Pause aus Grund- und Nachtstunden und nutzt das Fenster der Regel', () => {
  const shifts = [shift('2027-01-09', '02:00', '10:00', 30)]
  expect(report(shifts)).toMatchObject({
    source: 'plan',
    hours: { base: 7.5, estg_night_25: 3.75, estg_night_40: 0 },
    nightWindows: [[1200, 360]],
  })
  expect(
    report(shifts, {
      contracts: [{ validFrom: '2027-01-01', surchargeProfileId: 7 }],
      rules: [{ id: 7, rules: [narrowNightRule] }],
    })
  ).toMatchObject({
    hours: { base: 7.5, estg_night_25: 3 },
    nightWindows: [[1320, 300]],
  })
})

it('zählt Sonntag und Nacht kumulativ', () => {
  expect(report([shift('2027-01-10', '02:00', '08:00')]).hours).toMatchObject({
    base: 6,
    estg_night_25: 4,
    estg_sunday_50: 6,
  })
})

it('trennt Feiertage und Heiligabend/Silvester ab 14 Uhr und verdrängt den Sonntag', () => {
  const result = report(
    [
      shift('2027-12-24', '12:00', '16:00'),
      shift('2027-12-26', '03:00', '07:00'), // Sonntag
      shift('2027-12-31', '12:00', '16:00'),
    ],
    { month: '2027-12' }
  )
  expect(result.hours).toMatchObject({
    base: 12,
    estg_night_25: 3,
    estg_sunday_50: 0,
    estg_holiday_125: 2,
    estg_holiday_150: 6,
  })
})

it('zählt die Stunden 0–4 nach Mitternacht ausschließlich im 40-%-Nachtfenster', () => {
  const result = report([shift('2027-01-08', '23:00', '05:00')])
  expect(result.hours).toMatchObject({
    base: 6,
    estg_night_25: 2,
    estg_night_40: 4,
    estg_sunday_50: 0,
  })
})

it('zählt bei Samstag auf Sonntag die Sonntagszeit erst ab Mitternacht, zusätzlich zur Nacht', () => {
  const result = report([shift('2027-01-09', '23:00', '04:00')])
  expect(result.hours).toMatchObject({
    base: 5,
    estg_night_25: 1,
    estg_night_40: 4,
    estg_sunday_50: 4,
  })
  // TASK-059 verlängert bei Beginn vor Mitternacht den Sonntag bis Montag 04:00.
  expect(
    report([shift('2027-01-10', '23:00', '05:00')]).hours.estg_sunday_50
  ).toBe(5)
})

it('teilt die Schicht am Monatswechsel tageweise und nutzt die Regel des jeweiligen Tages', () => {
  const shifts = [shift('2027-01-31', '22:00', '06:00')]
  const options = {
    contracts: [
      { validFrom: '2027-01-01', mealBreakfast: false },
      { validFrom: '2027-02-01', surchargeProfileId: 7, mealBreakfast: true },
    ],
    rules: [{ id: 7, rules: [narrowNightRule] }],
  }
  expect(report(shifts, options)).toMatchObject({
    breakfast: false,
    hours: { base: 2, estg_night_25: 2, estg_night_40: 0, estg_sunday_50: 2 },
  })
  expect(report(shifts, { ...options, month: '2027-02' })).toMatchObject({
    breakfast: true,
    hours: { base: 6, estg_night_25: 1, estg_night_40: 4, estg_sunday_50: 4 },
  })
})

it('meldet ohne eigene Schichten keine Stunden und zählt Urlaubs- und Abwesenheitstage im Monat', () => {
  const absence = (type, startDate, endDate, halfDay) => ({
    employeeId: 1,
    type,
    startDate,
    endDate,
    halfDay,
  })
  expect(
    report([shift('2027-01-10', '02:00', '08:00', 0, 2)], {
      absences: [
        absence('urlaub', '2026-12-30', '2027-01-03'),
        absence('abwesend', '2027-01-12', '2027-01-12', true),
        absence('frei', '2027-01-13', '2027-01-13'),
      ],
    })
  ).toMatchObject({
    minutes: null,
    hours: null,
    vacationDays: 2,
    absentDays: 0.5,
    breakfast: null,
  })
})

it('weist bei Nachtarbeit ohne Zuschlagsprofil nach demselben Grenzwert wie die Prognose auf das ArbZG hin', () => {
  expect(
    report([
      shift('2027-01-09', '02:00', '08:00'),
      shift('2027-01-16', '02:00', '08:00'),
    ]).nightWorkWarning
  ).toMatch(/§ 6 Abs\. 5 ArbZG/)
  expect(
    report([shift('2027-01-09', '03:00', '08:00')]).nightWorkWarning
  ).toBeNull()
})

it('hält Lücken in einer zugewiesenen Nachtregel offen und rechnet Planfenster auch in Folgejahren', () => {
  const shifts = [shift('2028-01-07', '23:00', '05:00')]
  expect(report(shifts, { month: '2028-01' }).hours).toMatchObject({
    base: 6,
    estg_night_25: 2,
    estg_night_40: 4,
  })
  expect(
    report(shifts, {
      month: '2028-01',
      contracts: [{ validFrom: '2028-01-01', surchargeProfileId: 7 }],
    })
  ).toMatchObject({
    hours: { base: 6, estg_night_25: null, estg_night_40: 4 },
    nightWindows: [null],
  })
})
