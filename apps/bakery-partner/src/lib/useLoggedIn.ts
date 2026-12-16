import { useEffect, useState } from 'react'

import { client } from './api'

/** Folgt der Sitzung des Clients (Anmelden, Abmelden, abgelaufen). */
export function useLoggedIn(): boolean | null {
  const [state, setState] = useState<boolean | null>(null)
  useEffect(() => {
    setState(client.isLoggedIn())
    return client.subscribe(() => setState(client.isLoggedIn()))
  }, [])
  return state
}
