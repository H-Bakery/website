'use client'

import { useEffect, useState } from 'react'
import { todayIso } from '../../../lib/backzettelFormat'
import { fetchHoursOverview } from '../../../lib/dienstplanApi'
import type { AreaFilter } from '../../../lib/dienstplanCalendar'
import type { OverviewState } from './HoursOverview'
import { messageOf } from './mitarbeiter/EmployeeDialog'

export function useHoursOverview({
  week,
  month,
  area,
}: {
  week?: string
  month?: string
  area: AreaFilter
}) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{
    key: string
    state: OverviewState
  } | null>(null)
  const [today, setToday] = useState<string>()
  const key = JSON.stringify([week, month, area, attempt])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const areaParam = area === 'alle' ? undefined : area
      try {
        // Die API verlangt einen Zeitraum. Ohne gültigen Monat dient der
        // erste Abruf nur dazu, das Datum der Box zu ermitteln.
        let overview = await fetchHoursOverview(
          week ? { week } : { month: month ?? todayIso().slice(0, 7) },
          areaParam
        )
        if (cancelled) return
        setToday(overview.today)
        if (!week && !month) {
          const boxMonth = overview.today.slice(0, 7)
          if (overview.periods.month.from.slice(0, 7) !== boxMonth) {
            overview = await fetchHoursOverview({ month: boxMonth }, areaParam)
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
  }, [week, month, area, key])

  const state: OverviewState =
    result?.key === key ? result.state : { status: 'loading' }
  return { state, today, retry: () => setAttempt((n) => n + 1) }
}
