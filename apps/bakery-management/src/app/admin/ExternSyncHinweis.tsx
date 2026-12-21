'use client'
import React, { useEffect, useState } from 'react'
import { Alert } from '@mui/material'
import { externSyncStatusLaden } from '../../lib/externSyncApi'

/**
 * Hinweis auf „Heute“ (TASK-111): der Abgleich mit dem öffentlichen Server
 * hängt, Online-Bestellungen kommen nicht an. Ohne `EXTERN_SYNC=an`, bei
 * funktionierendem Abgleich und bei jedem Ladefehler bleibt die Seite
 * unverändert - der Hinweis darf nie selbst stören.
 */
export default function ExternSyncHinweis() {
  const [hinweis, setHinweis] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    externSyncStatusLaden().then(
      (status) => {
        if (active && status?.aktiv && status.gestoert) {
          setHinweis(
            status.hinweis ?? 'Online-Bestellungen kommen gerade nicht an.'
          )
        }
      },
      () => undefined
    )
    return () => {
      active = false
    }
  }, [])
  if (!hinweis) return null
  return (
    <Alert severity="warning" sx={{ mb: 2 }} data-testid="extern-sync-hinweis">
      {hinweis}
    </Alert>
  )
}
