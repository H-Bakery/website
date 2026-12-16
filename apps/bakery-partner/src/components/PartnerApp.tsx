'use client'

import { ExternShell, StateView, useAsync } from '@bakery/shared/extern-client'

import { client } from '../lib/api'
import { go, useRoute } from '../lib/route'
import type { Me } from '../lib/types'
import { useLoggedIn } from '../lib/useLoggedIn'
import { Invite, Login } from './AuthForms'
import { Backschrank } from '../screens/Backschrank'
import { BestellungDetail } from '../screens/BestellungDetail'
import { Bestellungen } from '../screens/Bestellungen'
import { NeueBestellung } from '../screens/NeueBestellung'
import { Rechnungen } from '../screens/Rechnungen'
import { Start } from '../screens/Start'

/** Wurzel: Einladung → Anmeldung → angemeldete App mit Navigation. */
export function PartnerApp() {
  const route = useRoute()
  const loggedIn = useLoggedIn()
  if (loggedIn === null) return null
  if (route.name === 'einladung') return <Invite token={route.token} />
  if (!loggedIn) return <Login />
  return <Signed />
}

function Signed() {
  const route = useRoute()
  const me = useAsync(
    () => client.get<{ data: Me }>('/partner/me').then((r) => r.data),
    []
  )
  const current =
    route.name === 'bestellung' || route.name === 'bestellung-neu'
      ? 'bestellungen'
      : route.name
  const link = (name: string, label: string, href: string) => (
    <a
      href={href}
      aria-current={current === name ? 'page' : undefined}
      style={current === name ? { fontWeight: 700 } : undefined}
    >
      {label}
    </a>
  )
  const hasBackschrank = me.status === 'ready' && me.data.hasBackschrank
  return (
    <ExternShell
      title="Bäckerei Heusser Partner"
      nav={
        <>
          {link('start', 'Start', '#/')}
          {link('bestellungen', 'Bestellungen', '#/bestellungen')}
          {link('rechnungen', 'Rechnungen', '#/rechnungen')}
          {hasBackschrank
            ? link('backschrank', 'Backschrank', '#/backschrank')
            : null}
          <button
            type="button"
            className="ex-link"
            onClick={() => {
              void client.logout().then(() => go('/'))
            }}
          >
            Abmelden
          </button>
        </>
      }
    >
      <StateView state={me}>
        {(m) => (
          <>
            <p className="ex-muted">
              {m.geschaeftskunde.name} · {m.displayName}
            </p>
            {route.name === 'start' ? <Start /> : null}
            {route.name === 'bestellungen' ? <Bestellungen /> : null}
            {route.name === 'bestellung-neu' ? (
              <NeueBestellung fromRef={route.fromRef} />
            ) : null}
            {route.name === 'bestellung' ? (
              <BestellungDetail orderRef={route.ref} />
            ) : null}
            {route.name === 'rechnungen' ? <Rechnungen /> : null}
            {route.name === 'backschrank' ? (
              m.hasBackschrank ? (
                <Backschrank />
              ) : (
                <p className="ex-muted">
                  Für Ihren Zugang gibt es keinen Backschrank.
                </p>
              )
            ) : null}
          </>
        )}
      </StateView>
    </ExternShell>
  )
}
