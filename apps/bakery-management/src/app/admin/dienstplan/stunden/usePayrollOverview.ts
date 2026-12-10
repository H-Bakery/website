import { useEffect, useState } from 'react'
import {
  initialDienstplanMonth,
  type AreaFilter,
} from '../../../../lib/dienstplanCalendar'
import {
  fetchPayrollOverview,
  type PayrollOverview,
} from '../../../../lib/lohnApi'
import { messageOf } from '../mitarbeiter/EmployeeDialog'

export type PayrollOverviewState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ok'; value: PayrollOverview }

export function usePayrollOverview(
  enabled: boolean,
  month: string | undefined,
  area: AreaFilter
) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{
    key: string
    state: PayrollOverviewState
  }>()
  const key = JSON.stringify([month, area, attempt])

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const areaParam = area === 'alle' ? undefined : area

    async function load() {
      try {
        let value = await fetchPayrollOverview(
          month ?? initialDienstplanMonth(),
          areaParam
        )
        if (cancelled) return
        if (!month && value.month !== value.today.slice(0, 7)) {
          value = await fetchPayrollOverview(value.today.slice(0, 7), areaParam)
          if (value.month !== value.today.slice(0, 7)) {
            throw new Error(
              'Das Datum der Box hat sich geändert. Versuch es erneut.'
            )
          }
        }
        if (!cancelled) setResult({ key, state: { status: 'ok', value } })
      } catch (error) {
        if (!cancelled) {
          setResult({
            key,
            state: {
              status: 'error',
              message: messageOf(
                error,
                'Die Lohnübersicht konnte nicht geladen werden.'
              ),
            },
          })
        }
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [enabled, month, area, key])

  const state: PayrollOverviewState =
    enabled && result?.key === key ? result.state : { status: 'loading' }
  return { state, retry: () => setAttempt((n) => n + 1) }
}
