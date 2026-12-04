'use client'

import { useEffect, useState } from 'react'
import { todayIso } from '../../../lib/backzettelFormat'
import { fetchHoursOverview } from '../../../lib/dienstplanApi'
import {
  YEAR_MIN,
  YEAR_MAX,
  type AreaFilter,
} from '../../../lib/dienstplanCalendar'
import type { OverviewState } from './HoursOverview'
import { messageOf } from './mitarbeiter/EmployeeDialog'

/** Gültiger erster Abruf, um den Monat der Box zu erfahren. */
function initialMonth(): string {
  const [year, month] = todayIso().split('-')
  const clampedYear = Math.min(YEAR_MAX, Math.max(YEAR_MIN, Number(year)))
  return `${clampedYear}-${month}`
}

export function useHoursOverview({
  week,
  month,
  area,
  enabled = true,
  revision = 0,
}: {
  week?: string
  month?: string
  area: AreaFilter
  enabled?: boolean
  revision?: number
}) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{
    key: string
    state: OverviewState
  } | null>(null)
  const [today, setToday] = useState<string>()
  const key = JSON.stringify([week, month, area, revision, attempt])

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const load = async () => {
      const areaParam = area === 'alle' ? undefined : area
      try {
        // Die API verlangt einen Zeitraum. Ohne gültigen Monat dient der
        // erste Abruf nur dazu, das Datum der Box zu ermitteln.
        let overview = await fetchHoursOverview(
          week ? { week } : { month: month ?? initialMonth() },
          areaParam
        )
        if (cancelled) return
        if (!week && !month) {
          const boxMonth = overview.today.slice(0, 7)
          if (overview.periods.month.from.slice(0, 7) !== boxMonth) {
            overview = await fetchHoursOverview({ month: boxMonth }, areaParam)
          }
          if (
            overview.periods.month.from.slice(0, 7) !==
            overview.today.slice(0, 7)
          ) {
            throw new Error(
              'Das Datum der Box hat sich geändert. Versuch es erneut.'
            )
          }
        }
        if (cancelled) return
        setToday(overview.today)
        setResult({ key, state: { status: 'ok', value: overview } })
      } catch (err) {
        if (cancelled) return
        setResult({
          key,
          state: {
            status: 'error',
            message: messageOf(
              err,
              'Die Stunden konnten nicht geladen werden.'
            ),
          },
        })
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [enabled, week, month, area, key])

  const state: OverviewState =
    enabled && result?.key === key ? result.state : { status: 'loading' }
  return { state, today, retry: () => setAttempt((n) => n + 1) }
}
