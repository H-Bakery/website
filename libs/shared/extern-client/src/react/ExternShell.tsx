import type { ReactNode } from 'react'

import { useOnline } from '../pwa'
import { baseStyles } from '../styles'

export interface ExternShellProps {
  title: string
  /** Navigation und Abmelden (rechts im Kopf). */
  nav?: ReactNode
  children: ReactNode
}

/** Rahmen aller externen Apps: Kopf, Offline-Hinweis, Inhalt. */
export function ExternShell({ title, nav, children }: ExternShellProps) {
  const online = useOnline()
  return (
    <div className="ex-shell">
      <style>{baseStyles()}</style>
      <header className="ex-header">
        <h1>{title}</h1>
        {nav ? <nav className="ex-nav">{nav}</nav> : null}
      </header>
      {online ? null : (
        <div className="ex-banner" role="status">
          Sie sind offline. Angezeigte Daten sind möglicherweise nicht aktuell,
          Änderungen sind erst mit Verbindung möglich.
        </div>
      )}
      <main className="ex-main">{children}</main>
    </div>
  )
}
