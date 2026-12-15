'use client'
import React from 'react'
import { Button, IconButton, Tooltip, useMediaQuery } from '@mui/material'
import { useTheme } from '@mui/material/styles'
import { AutoAwesome as AssistentIcon } from '@mui/icons-material'
import { useOptionalSession } from '../../lib/session'
import {
  fetchAssistentStatus,
  type AssistentStatus,
} from '../../lib/assistentApi'
import AssistentDrawer from './AssistentDrawer'

/**
 * Knopf „Assistent“ in der oberen Leiste und die Schublade dazu (TASK-096).
 * Nur für den Inhaber mit persönlicher Anmeldung - und nur, wenn die API ein
 * Modell eingerichtet hat (`GET /api/assistent/status`). Alle anderen sehen
 * nichts; die API prüft die Rolle ohnehin. Strg/Cmd + K öffnet die Schublade.
 */
export default function AssistentLauncher() {
  const session = useOptionalSession()
  const role = session?.user?.role ?? null
  const sessionKind = session?.sessionKind ?? null
  const eligible = role === 'inhaber' && sessionKind === 'personal'
  const userId = session?.user?.id ?? null
  const [status, setStatus] = React.useState<AssistentStatus | null>(null)
  const [open, setOpen] = React.useState(false)
  const theme = useTheme()
  const compact = useMediaQuery(theme.breakpoints.down('sm'))

  React.useEffect(() => {
    if (!eligible) {
      setStatus(null)
      return
    }
    let cancelled = false
    void fetchAssistentStatus().then((value) => {
      if (!cancelled) setStatus(value)
    })
    return () => {
      cancelled = true
    }
  }, [eligible, userId])

  // Beim Öffnen frisch fragen, ob das Modell antwortet.
  const openDrawer = React.useCallback(() => {
    setOpen(true)
    void fetchAssistentStatus().then((value) => {
      if (value) setStatus(value)
    })
  }, [])

  const visible = eligible && status?.aktiv === true

  React.useEffect(() => {
    if (!visible) return
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        openDrawer()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [visible, openDrawer])

  if (!visible) return null

  return (
    <>
      {compact ? (
        <Tooltip title="Assistent (Strg+K)">
          <IconButton
            color="inherit"
            aria-label="Assistent öffnen"
            onClick={openDrawer}
            sx={{ flexShrink: 0 }}
          >
            <AssistentIcon />
          </IconButton>
        </Tooltip>
      ) : (
        <Button
          color="inherit"
          startIcon={<AssistentIcon />}
          onClick={openDrawer}
          aria-label="Assistent öffnen"
          title="Assistent (Strg+K)"
          sx={{ flexShrink: 0, ml: 1 }}
        >
          Assistent
        </Button>
      )}
      <AssistentDrawer
        open={open}
        onClose={() => setOpen(false)}
        role={role}
        sessionKind={sessionKind}
        status={status}
      />
    </>
  )
}
