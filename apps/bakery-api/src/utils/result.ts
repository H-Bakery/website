/**
 * `Result<T>`: Ergebnis eines Dienstes ohne Ausnahme - Erfolg mit Status und
 * Daten oder ein `Failure` mit Fehlercode und deutscher Meldung. Eigene Datei,
 * damit auch die VM (TASK-111) es nutzen kann, ohne `preorders.service.ts` und
 * damit die Modelle der Box zu laden.
 */
export interface Failure {
  ok: false
  status: number
  error: string
  message: string
  extra?: Record<string, unknown>
}

export type Result<T> = { ok: true; status: number; data: T } | Failure

/**
 * Type guard - the bundle's tsconfig runs without `strictNullChecks`, where
 * `ok: true | false` does not narrow the union on its own.
 */
export function isFailure<T>(result: Result<T>): result is Failure {
  return result.ok === false
}
