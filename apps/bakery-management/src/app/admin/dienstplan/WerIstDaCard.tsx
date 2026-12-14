'use client'

import React from 'react'
import {
  Alert,
  Box,
  Chip,
  IconButton,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material'
import { Refresh as RefreshIcon } from '@mui/icons-material'
import {
  fetchAnwesenheit,
  type Anwesenheit,
  type AnwesendPerson,
} from '../../../lib/dienstplanApi'
import { formatStand } from './stunden/ZeiterfassungStatusLine'

/** Nachladen alle 30 s, solange die Seite sichtbar ist. */
export const REFRESH_MS = 30_000

/** `221` → `3:41 h`. */
export function formatDauer(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes))
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h`
}

/** „Stand: gerade eben / vor 3 min / 08.12. 14:20“. */
export function formatAlter(
  stand: string | null,
  ageMinutes: number | null,
  now: Date
): string | null {
  if (!stand) return null
  if (ageMinutes === null || ageMinutes >= 60) return formatStand(stand, now)
  if (ageMinutes < 1) return 'gerade eben'
  return `vor ${ageMinutes} min`
}

/** Die Chips einer Person, z. B. „da seit 05:02 · 3:41 h“. */
export function personTexts(
  person: AnwesendPerson,
  now: Date
): { name: string; main: string; detail: string | null } {
  const name = person.personKurz
    ? `${person.name} (${person.personKurz})`
    : person.name
  const da = `da seit ${formatStand(person.startAt, now)} · ${formatDauer(
    person.workedMinutes
  )}`
  if (person.state === 'in_pause') {
    return {
      name,
      main: `Pause seit ${formatStand(person.since, now)}`,
      detail: da,
    }
  }
  return {
    name,
    main: da,
    detail: person.breaksUnknown ? 'Pausen unbekannt' : null,
  }
}

/**
 * Die Antwort `elapsedMs` nach dem Laden: Uhr und Alter des Stands laufen
 * weiter, `stale` gilt ab `staleAt` der API - auch wenn das Nachladen
 * scheitert, steht dann nicht weiter „vor 1 min“ da. Die Regel für
 * „veraltet“ bleibt in der API (`staleAt`). Zeiten der Personen
 * (`workedMinutes`, „Gehen vergessen?“) bleiben bewusst die der letzten
 * Antwort - die Warnung „veraltet“ sagt, dass sie nicht mehr stimmen müssen.
 */
export function aged(data: Anwesenheit, elapsedMs: number): Anwesenheit {
  if (elapsedMs < 1000) return data
  const nowMs = Date.parse(data.now) + elapsedMs
  const standMs = data.stand ? Date.parse(data.stand) : NaN
  return {
    ...data,
    now: new Date(nowMs).toISOString(),
    ageMinutes:
      data.ageMinutes === null || Number.isNaN(standMs)
        ? data.ageMinutes
        : Math.max(0, Math.floor((nowMs - standMs) / 60_000)),
    stale:
      data.stale || (data.staleAt !== null && nowMs > Date.parse(data.staleAt)),
  }
}

/**
 * Text unter dem Kopf, wenn niemand in der Liste steht - nur dann „niemand
 * eingestempelt“, wenn der Stand frisch und eben geladen ist und keine
 * Sitzung unlesbar war; sonst mit dem Alter des Stands oder gar nicht (nie
 * eine leere Liste, die wie „niemand da“ aussieht).
 */
export function leerText(
  data: Anwesenheit,
  now: Date,
  failed = false
): string | null {
  if (data.people.length > 0 || data.unreadable > 0) return null
  if (data.status === 'no-config' || data.status === 'pending') return null
  if (data.status === 'ok' && !data.stale && !failed) {
    return 'Gerade ist niemand eingestempelt.'
  }
  const alter = formatAlter(data.stand, data.ageMinutes, now)
  return alter
    ? `Beim letzten Abruf (${alter}) war niemand eingestempelt.`
    : null
}

/**
 * Hinweis über der Liste: nicht eingerichtet, wird verbunden, nicht
 * erreichbar oder veraltet. `null` = alles in Ordnung.
 */
export function statusHinweis(
  data: Anwesenheit,
  now: Date
): { severity: 'info' | 'warning'; text: string } | null {
  if (data.status === 'no-config') {
    return {
      severity: 'info',
      text: 'Die Zeiterfassung ist nicht eingerichtet - ohne sie zeigt „Wer ist da“ niemanden.',
    }
  }
  if (data.status === 'pending') {
    return {
      severity: 'info',
      text: 'Die Zeiterfassung wird verbunden - der erste Abruf läuft noch.',
    }
  }
  const alter = formatAlter(data.stand, data.ageMinutes, now)
  if (data.status === 'error') {
    const grund = data.message ?? 'Die Zeiterfassung ist nicht erreichbar.'
    return {
      severity: 'warning',
      text: alter ? `${grund} Letzter erfolgreicher Abruf: ${alter}.` : grund,
    }
  }
  if (data.stale) {
    return {
      severity: 'warning',
      text: `Die Daten sind veraltet - letzter Abruf ${
        alter ?? 'unbekannt'
      }. Wer seitdem gekommen oder gegangen ist, fehlt hier.`,
    }
  }
  return null
}

function PersonRow({ person, now }: { person: AnwesendPerson; now: Date }) {
  const texts = personTexts(person, now)
  return (
    <Box
      component="li"
      data-testid={`anwesend-${person.sessionId}`}
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: 1,
        rowGap: 0.5,
        py: 0.75,
        borderTop: 1,
        borderColor: 'divider',
        '&:first-of-type': { borderTop: 0 },
      }}
    >
      <Typography
        variant="body2"
        sx={{ fontWeight: 600, flex: { xs: '1 1 100%', sm: '0 1 auto' } }}
      >
        {texts.name}
      </Typography>
      <Chip
        size="small"
        variant="outlined"
        color={person.state === 'in_pause' ? 'info' : 'success'}
        label={texts.main}
      />
      {person.forgotten && (
        <Tooltip
          title="Die Sitzung ist ungewöhnlich lange offen - in der Zeiterfassung prüfen."
          enterTouchDelay={0}
          leaveTouchDelay={4000}
          describeChild
        >
          <Chip size="small" color="warning" label="Gehen vergessen?" />
        </Tooltip>
      )}
      {texts.detail && (
        <Typography variant="caption" color="text.secondary">
          {texts.detail}
        </Typography>
      )}
    </Box>
  )
}

/**
 * „Wer ist da“ (TASK-090): wer gerade eingestempelt ist, aus der Lesekopie
 * der Zeiterfassung (API `GET /api/dienstplan/zeiterfassung/anwesend`).
 * Zeiten und Zustände kommen fertig von der API; die Karte rechnet nur das
 * Alter des Stands weiter (`aged`).
 * Lädt alle 30 s nach, solange die Seite sichtbar ist, und sofort, wenn sie
 * wieder sichtbar wird.
 */
export function WerIstDaCard() {
  const [loaded, setLoaded] = React.useState<{
    data: Anwesenheit
    at: number
  } | null>(null)
  // Neu zeichnen im Takt des Nachladens, damit das Alter weiterläuft.
  const [clock, setClock] = React.useState(() => Date.now())
  const [failed, setFailed] = React.useState(false)
  const [loading, setLoading] = React.useState(false)
  const mounted = React.useRef(true)
  const inFlight = React.useRef(false)

  const load = React.useCallback(async () => {
    if (inFlight.current) return
    inFlight.current = true
    setLoading(true)
    try {
      const value = await fetchAnwesenheit()
      if (!mounted.current) return
      const at = Date.now()
      setLoaded({ data: value, at })
      setClock(at)
      setFailed(false)
    } catch {
      if (mounted.current) setFailed(true)
    } finally {
      inFlight.current = false
      if (mounted.current) setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    mounted.current = true
    void load()
    const tick = () => {
      setClock(Date.now())
      if (document.visibilityState === 'visible') void load()
    }
    const timer = window.setInterval(tick, REFRESH_MS)
    document.addEventListener('visibilitychange', tick)
    return () => {
      mounted.current = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [load])

  const data = loaded ? aged(loaded.data, clock - loaded.at) : null
  const now = data ? new Date(data.now) : new Date()
  const hinweis = data ? statusHinweis(data, now) : null
  const alter = data ? formatAlter(data.stand, data.ageMinutes, now) : null
  const people = data?.people ?? []
  const leer = data ? leerText(data, now, failed) : null

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-labelledby="wer-ist-da-titel"
      data-testid="wer-ist-da"
      sx={{ p: { xs: 1.5, sm: 2 }, '@media print': { display: 'none' } }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Typography id="wer-ist-da-titel" variant="subtitle1" component="h2">
          Wer ist da
        </Typography>
        {data && data.status !== 'no-config' && (
          <Typography
            variant="body2"
            color="text.secondary"
            data-testid="wer-ist-da-stand"
          >
            {alter ? `Stand: ${alter}` : 'Stand: noch kein Abruf'}
          </Typography>
        )}
        <Tooltip title="Jetzt aktualisieren">
          <span style={{ marginLeft: 'auto' }}>
            <IconButton
              size="small"
              aria-label="Wer ist da aktualisieren"
              onClick={() => void load()}
              disabled={loading}
            >
              <RefreshIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      </Box>

      {failed && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          {data
            ? '„Wer ist da“ konnte nicht aktualisiert werden - angezeigt wird der letzte geladene Stand.'
            : '„Wer ist da“ konnte nicht geladen werden.'}
        </Alert>
      )}
      {hinweis && (
        <Alert severity={hinweis.severity} sx={{ mt: 1 }}>
          {hinweis.text}
        </Alert>
      )}
      {!data && !failed && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          Lädt …
        </Typography>
      )}
      {data && data.unreadable > 0 && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          {data.unreadable === 1
            ? 'Eine laufende Sitzung hat eine unlesbare Startzeit und fehlt hier - bitte in der Zeiterfassung prüfen.'
            : `${data.unreadable} laufende Sitzungen haben eine unlesbare Startzeit und fehlen hier - bitte in der Zeiterfassung prüfen.`}
        </Alert>
      )}
      {leer && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          {leer}
        </Typography>
      )}
      {people.length > 0 && (
        <Stack component="ul" sx={{ listStyle: 'none', p: 0, m: 0, mt: 1 }}>
          {people.map((person) => (
            <PersonRow key={person.sessionId} person={person} now={now} />
          ))}
        </Stack>
      )}
    </Paper>
  )
}
