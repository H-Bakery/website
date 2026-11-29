'use client'
import React from 'react'
import { Button } from '@mui/material'
import { Block as BlockIcon } from '@mui/icons-material'
import Link from 'next/link'
import { isPilotPathAllowed } from '../../lib/pilotMode'
import { isPathAllowedForRole, startPathForRole } from '../../lib/roles'
import { useOptionalSession } from '../../lib/session'
import { EmptyState, PageLayout } from '../layout'

/**
 * Ersatzseite für Routen, die im Pilotbetrieb gesperrt sind
 * (`NEXT_PUBLIC_PILOT_MODE=1`, siehe src/lib/pilotMode.ts). Wird von
 * admin/layout.tsx anstelle der eigentlichen Seite gezeigt.
 */
export default function PilotUnavailable() {
  const session = useOptionalSession()
  const role = session?.user?.role
  const href = role ? startPathForRole(role) : null
  const action =
    href &&
    isPathAllowedForRole(href, role, session?.sessionKind) &&
    isPilotPathAllowed(href) ? (
      <Button variant="contained" component={Link} href={href}>
        {href === '/admin' ? 'Heute öffnen' : 'Zur Startseite'}
      </Button>
    ) : undefined
  return (
    <PageLayout title="Im Pilotbetrieb nicht verfügbar" width="narrow">
      <EmptyState
        icon={<BlockIcon />}
        title="Diese Seite ist während des Pilotbetriebs noch nicht freigegeben."
        action={action}
      />
    </PageLayout>
  )
}
