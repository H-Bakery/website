'use client'

import React from 'react'
import { Box, Typography } from '@mui/material'
import {
  fetchZeiterfassungStatus,
  type ZeiterfassungStatus,
} from '../../../../lib/dienstplanApi'

/** `2026-12-09T13:20:00Z` → `14:20` (heute) bzw. `08.12. 14:20`, Ortszeit Berlin. */
export function formatStand(iso: string, now: Date = new Date()): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const day = (d: Date) =>
    new Intl.DateTimeFormat('de-DE', {
      timeZone: 'Europe/Berlin',
      day: '2-digit',
      month: '2-digit',
    }).format(d)
  const time = new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
  return day(date) === day(now) ? time : `${day(date)} ${time}`
}

/**
 * Die Zeile „Zeiterfassung: …“ und der Hinweis auf Personen ohne Zuordnung
 * (TASK-073). Rechnet nichts - die API sagt, ob verbunden, nicht
 * eingerichtet oder nicht erreichbar.
 */
export function zeiterfassungTexts(
  status: ZeiterfassungStatus,
  now: Date = new Date()
): { line: string; detail: string | null; unmatched: string | null } {
  let line: string
  let detail: string | null = null
  if (status.status === 'no-config') {
    line = 'Zeiterfassung: nicht eingerichtet'
  } else if (status.status === 'pending') {
    line = 'Zeiterfassung: wird verbunden …'
  } else if (status.status === 'ok') {
    line = status.lastSuccessAt
      ? `Zeiterfassung: verbunden, Stand ${formatStand(
          status.lastSuccessAt,
          now
        )}`
      : 'Zeiterfassung: verbunden'
  } else {
    line = status.failingSince
      ? `Zeiterfassung: nicht erreichbar seit ${formatStand(
          status.failingSince,
          now
        )}`
      : 'Zeiterfassung: nicht erreichbar'
    detail = status.message
    if (status.lastSuccessAt) {
      detail = `${detail ? `${detail} ` : ''}Letzter Stand: ${formatStand(
        status.lastSuccessAt,
        now
      )}.`
    }
  }
  const count = status.unmatchedPersons?.count ?? 0
  const unmatched =
    count > 0
      ? `In der Zeiterfassung ohne Zuordnung: ${count} ${
          count === 1 ? 'Person' : 'Personen'
        } - dort externalRef „bakery-employee:<Nr.>“ setzen`
      : null
  return { line, detail, unmatched }
}

export function ZeiterfassungStatusLine() {
  const [status, setStatus] = React.useState<ZeiterfassungStatus | null>(null)
  const [failed, setFailed] = React.useState(false)

  React.useEffect(() => {
    let cancelled = false
    fetchZeiterfassungStatus().then(
      (value) => {
        if (!cancelled) setStatus(value)
      },
      () => {
        if (!cancelled) setFailed(true)
      }
    )
    return () => {
      cancelled = true
    }
  }, [])

  if (!status && !failed) return null
  const texts = status
    ? zeiterfassungTexts(status)
    : {
        line: 'Zeiterfassung: Stand nicht abrufbar',
        detail: null,
        unmatched: null,
      }
  const isError = failed || status?.status === 'error'
  return (
    <Box
      data-testid="zeiterfassung-status"
      sx={{ '@media print': { display: 'none' } }}
    >
      <Typography
        variant="body2"
        color={isError ? 'warning.main' : 'text.secondary'}
      >
        {texts.line}
      </Typography>
      {texts.detail && (
        <Typography variant="body2" color="text.secondary">
          {texts.detail}
        </Typography>
      )}
      {texts.unmatched && (
        <Typography variant="body2" color="text.secondary">
          {texts.unmatched}
        </Typography>
      )}
    </Box>
  )
}
