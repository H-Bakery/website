import type * as dienstplanApi from '../../../lib/dienstplanApi'

const NOW = '2026-11-05T08:00:00.000Z'

// Erfundene Personen - das Repo ist öffentlich.
function employee(
  overrides: Partial<dienstplanApi.Employee>
): dienstplanApi.Employee {
  return {
    id: 1,
    displayName: 'Person',
    area: 'verkauf',
    color: null,
    employmentType: null,
    weeklyHours: null,
    hourlyWageCents: null,
    contractValidFrom: null,
    entryDate: null,
    exitDate: null,
    active: true,
    userId: null,
    note: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  }
}

export const ERIKA = employee({
  id: 3,
  displayName: 'Erika Beispiel',
  color: '#1E88E5',
  weeklyHours: 30,
  hourlyWageCents: 1390,
})
export const LENA = employee({ id: 5, displayName: 'Lena Neu' })
export const MAX = employee({
  id: 4,
  displayName: 'Max Muster',
  area: 'backstube',
})

export const WEEK = [
  '2026-11-09',
  '2026-11-10',
  '2026-11-11',
  '2026-11-12',
  '2026-11-13',
  '2026-11-14',
  '2026-11-15',
]

/** Stunden einer Person, wie die API sie liefert (erfundene Zahlen). */
export function hoursOf(
  employeeId: number,
  overrides: Partial<dienstplanApi.PlannedHours> = {}
): dienstplanApi.PlannedHours {
  return {
    employeeId,
    from: WEEK[0],
    to: WEEK[6],
    weeklyHours: null,
    plannedMinutes: 0,
    shiftCount: 0,
    targetMinutes: null,
    diffMinutes: null,
    targetDays: 6,
    creditedDays: 0,
    status: 'no-target',
    ...overrides,
  }
}

export const WEEK_HOURS: dienstplanApi.PlannedHours[] = [
  hoursOf(3, {
    weeklyHours: 30,
    plannedMinutes: 360,
    shiftCount: 1,
    targetMinutes: 1800,
    diffMinutes: -1440,
    status: 'ok',
  }),
  hoursOf(5),
  hoursOf(4, {
    weeklyHours: 40,
    targetMinutes: 1200,
    diffMinutes: -1200,
    targetDays: 3,
    creditedDays: 3,
    status: 'ok',
  }),
]

const NO_OVERTIME = (wage: number | null): dienstplanApi.OvertimePay => ({
  status: 'no-overtime',
  overtimeMinutes: 0,
  hourlyWageCents: wage,
  amountCents: 0,
})
const NO_TARGET: dienstplanApi.OvertimePay = {
  status: 'no-target',
  overtimeMinutes: null,
  hourlyWageCents: null,
  amountCents: null,
}
export const MONTH_RANGE = { from: '2026-11-01', to: '2026-11-30' }
const AS_OF = '2026-11-10'
/** Bis heute gewertet: Erster bis `AS_OF`. */
const TO_DATE = { from: '2026-11-01', to: AS_OF }

/**
 * Ein laufender Monat wie von der API (`monthHours`): `h` gilt bis heute,
 * `full` für den ganzen Monat; Lohnkosten Plan × Stundenlohn.
 */
function monthHoursOf(
  h: dienstplanApi.PlannedHours,
  pay: dienstplanApi.OvertimePay,
  fullPlannedMinutes: number,
  wage: number | null,
  fullOverrides: Partial<dienstplanApi.PlannedHours> = {}
): dienstplanApi.MonthHours {
  const cost = (minutes: number): dienstplanApi.WageCost =>
    wage === null && minutes > 0
      ? {
          status: 'no-wage',
          plannedMinutes: minutes,
          hourlyWageCents: null,
          amountCents: null,
        }
      : {
          status: 'ok',
          plannedMinutes: minutes,
          hourlyWageCents: wage,
          amountCents: wage === null ? 0 : Math.round((minutes * wage) / 60),
        }
  return {
    ...h,
    pay,
    phase: 'current',
    asOf: AS_OF,
    full: {
      ...h,
      ...MONTH_RANGE,
      plannedMinutes: fullPlannedMinutes,
      ...fullOverrides,
    },
    wageCost: {
      toDate: cost(h.plannedMinutes),
      full: cost(fullPlannedMinutes),
    },
    minijob: null,
    contractChange: null,
  }
}

/**
 * Stundenübersicht wie von der API (`hoursOverview`), erfundene Zahlen:
 * Erika hat im Monat 2:30 h Überstunden und einen Stundenlohn, Max 5 h
 * ohne Stundenlohn, Lena kein Soll.
 */
export function overview(
  period: { week: string } | { month: string } = { week: WEEK[0] }
): dienstplanApi.HoursOverview {
  const withWeek = 'week' in period
  const week = (
    h: dienstplanApi.PlannedHours,
    pay: dienstplanApi.OvertimePay
  ) => (withWeek ? { week: { ...h, pay } } : {})
  return {
    today: '2026-11-10',
    area: 'alle',
    periods: {
      week: withWeek ? { from: WEEK[0], to: WEEK[6] } : null,
      month: MONTH_RANGE,
    },
    closedWeekdays: { weekdays: [1], source: 'default' },
    employees: [ERIKA, LENA, MAX],
    rows: [
      {
        employeeId: 3,
        hourlyWageCents: 1390,
        ...week(WEEK_HOURS[0], NO_OVERTIME(1390)),
        month: monthHoursOf(
          hoursOf(3, {
            ...TO_DATE,
            weeklyHours: 30,
            plannedMinutes: 7350,
            shiftCount: 20,
            targetMinutes: 7200,
            diffMinutes: 150,
            targetDays: 24,
            status: 'ok',
          }),
          {
            status: 'ok',
            overtimeMinutes: 150,
            hourlyWageCents: 1390,
            amountCents: 3475,
          },
          9000,
          1390,
          { targetMinutes: 7200, diffMinutes: 1800 }
        ),
      },
      {
        employeeId: 5,
        hourlyWageCents: null,
        ...week(WEEK_HOURS[1], NO_TARGET),
        month: monthHoursOf(hoursOf(5, TO_DATE), NO_TARGET, 0, null),
      },
      {
        employeeId: 4,
        hourlyWageCents: null,
        ...week(WEEK_HOURS[2], NO_OVERTIME(null)),
        month: monthHoursOf(
          hoursOf(4, {
            ...TO_DATE,
            weeklyHours: 40,
            plannedMinutes: 9100,
            targetMinutes: 8800,
            diffMinutes: 300,
            status: 'ok',
          }),
          {
            status: 'no-wage',
            overtimeMinutes: 300,
            hourlyWageCents: null,
            amountCents: null,
          },
          10000,
          null,
          { targetMinutes: 9800, diffMinutes: 200 }
        ),
      },
    ],
    totals: {
      ...(withWeek
        ? {
            week: {
              plannedMinutes: 360,
              targetMinutes: 3000,
              overtimeMinutes: 0,
              amountCents: 0,
              estimatedCount: 0,
              missingWageCount: 0,
              noTargetCount: 1,
            },
          }
        : {}),
      month: {
        plannedMinutes: 16450,
        targetMinutes: 16000,
        overtimeMinutes: 450,
        amountCents: 3475,
        estimatedCount: 1,
        missingWageCount: 1,
        noTargetCount: 1,
        phase: 'current',
        asOf: AS_OF,
        full: { plannedMinutes: 19000, targetMinutes: 17000, noTargetCount: 1 },
        wageCost: {
          toDate: { amountCents: 170275, missingWageCount: 1 },
          full: { amountCents: 208500, missingWageCount: 1 },
        },
        minijob: { count: 0, overCount: 0, openCount: 0, limitCents: 60300 },
      },
    },
  }
}
