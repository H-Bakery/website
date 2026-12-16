import type { ReactNode } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { ApiError } from '../client'

export type AsyncState<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string; error: unknown }
  | { status: 'ready'; data: T }

/**
 * Lädt Daten (`load`) beim Einhängen und bei jeder Änderung von `deps`.
 * `reload()` lädt neu; eine veraltete Antwort überschreibt nie eine neuere.
 */
export function useAsync<T>(
  load: () => Promise<T>,
  deps: ReadonlyArray<unknown>
): AsyncState<T> & { reload: () => void } {
  const [state, setState] = useState<AsyncState<T>>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  const latest = useRef(0)
  const loader = useRef(load)
  loader.current = load
  useEffect(() => {
    const mine = ++latest.current
    setState({ status: 'loading' })
    loader.current().then(
      (data) => {
        if (mine === latest.current) setState({ status: 'ready', data })
      },
      (error: unknown) => {
        if (mine === latest.current) {
          setState({ status: 'error', message: errorMessage(error), error })
        }
      }
    )
  }, [...deps, tick])
  const reload = useCallback(() => setTick((n) => n + 1), [])
  return { ...state, reload }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message
  return 'Etwas ist schiefgelaufen. Bitte erneut versuchen.'
}

/** Lädt / Fehler (mit „Erneut versuchen“) / leer / Inhalt. */
export function StateView<T>(props: {
  state: AsyncState<T> & { reload: () => void }
  /** Ist die geladene Antwort leer? Dann erscheint `empty`. */
  isEmpty?: (data: T) => boolean
  empty?: ReactNode
  children: (data: T) => ReactNode
}) {
  const { state } = props
  if (state.status === 'loading') {
    return (
      <p role="status" className="ex-muted">
        Wird geladen …
      </p>
    )
  }
  if (state.status === 'error') {
    return (
      <div role="alert" className="ex-card">
        <p className="ex-error">{state.message}</p>
        <button type="button" className="ex-btn" onClick={state.reload}>
          Erneut versuchen
        </button>
      </div>
    )
  }
  if (props.isEmpty?.(state.data)) {
    return <p className="ex-muted">{props.empty ?? 'Keine Einträge.'}</p>
  }
  return <>{props.children(state.data)}</>
}
