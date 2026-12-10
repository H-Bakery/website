import { apiClient } from '@bakery/shared/data-access'
import type { AreaFilter } from '../../../../lib/dienstplanCalendar'
import { PLAN_IST_TEXT } from '../../../../lib/dienstplanInfo'

interface ComparisonValues {
  workedMinutes: number | null
  nightMinutes: number | null
  sundayMinutes: number | null
  holidayMinutes: number | null
  grossCents: number | null
}

type Absence = 'urlaub' | 'feiertag' | 'sonstiges_bezahlt'

export interface PlanIstPerson {
  employeeId: number
  displayName: string
  source: 'ist' | 'plan'
  ist: {
    status: 'abgeschlossen' | 'vorläufig' | 'offen' | 'no-data'
    partialPeriod: boolean
    minutes: {
      openDays: number | null
      absence: Record<Absence, number>
    } | null
    openSessions: number | null
    daysWithWarnings: number | null
  }
  comparison: {
    plan: ComparisonValues
    ist: ComparisonValues
    monthBoundaryShift: boolean
    deltaGrossCents: number | null
  }
  full: {
    checks?: { nightWithoutSurcharge?: { message: string }[] }
    surcharges: { warnings: { code: string; message: string }[] }
    zeiterfassungControl?: {
      target: Difference | null
      balance: Difference | null
    }
  }
}

interface Difference {
  verwaltung: number
  zeiterfassung: number
}

export interface PlanIstMonthStatus {
  status: 'abgeschlossen' | 'offen' | 'no-data'
  origin: 'live' | 'snapshot' | null
  changedAt: string | null
  message: string | null
  excessiveScope: boolean
}

export interface PlanIstMonth {
  istMonth: PlanIstMonthStatus
  unmatchedPersons: { count: number; personIds: string[] }
  rows: PlanIstPerson[]
}

export interface PlanIstDetail extends PlanIstPerson {
  days: {
    date: string
    planShifts: { time: string; minutes: number }[]
    status: 'ok' | 'offen' | 'no-data'
    istMinutes: number | null
    hasWarnings: boolean
  }[]
}

const BASE = '/api/dienstplan/lohn'

function dataOf<T>(response: { data?: T }) {
  if (!response.data) throw new Error(PLAN_IST_TEXT.loadError)
  return response.data
}

export async function fetchPlanIstMonth(month: string, area: AreaFilter) {
  return dataOf(await apiClient.get<PlanIstMonth>(BASE, { monat: month, area }))
}

export async function fetchPlanIstDetail(month: string, employeeId: number) {
  return dataOf(
    await apiClient.get<PlanIstDetail>(`${BASE}/${employeeId}`, {
      monat: month,
    })
  )
}
