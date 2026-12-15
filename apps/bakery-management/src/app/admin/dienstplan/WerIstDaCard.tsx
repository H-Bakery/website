'use client'

import React from 'react'
import {
  Alert,
  Box,
  IconButton,
  Paper,
  Tooltip,
  Typography,
} from '@mui/material'
import {
  Refresh as RefreshIcon,
  WarningAmber as WarningIcon,
} from '@mui/icons-material'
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

/**
 * Die Zeile einer Person, die da ist (TASK-092): „seit 05:02 · 3:41 h“,
 * in der Pause „Pause seit 09:30“ und darunter „da seit 05:02 · 3:41 h“.
 */
export function personTexts(
  person: AnwesendPerson,
  now: Date
): { name: string; main: string; detail: string | null } {
  const name = person.personKurz
    ? `${person.name} (${person.personKurz})`
    : person.name
  const seit = `seit ${formatStand(person.startAt, now)} · ${formatDauer(
    person.workedMinutes
  )}`
  if (person.state === 'in_pause') {
    return {
      name,
      main: `Pause seit ${formatStand(person.since, now)}`,
      detail: `da ${seit}`,
    }
  }
  return {
    name,
    main: seit,
    detail: person.breaksUnknown ? 'Pausen unbekannt' : null,
  }
}

/** „Fr 11.12., 05:13“ (Berliner Zeit). */
export function formatTagZeit(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('de-DE', {
      timeZone: 'Europe/Berlin',
      ...options,
    }).format(date)
  const weekday = part({ weekday: 'short' }).replace(/\.$/, '')
  return `${weekday} ${part({ day: '2-digit', month: '2-digit' })}, ${part({
    hour: '2-digit',
    minute: '2-digit',
  })}`
}

/**
 * Sitzung ungewöhnlich lange offen („Gehen vergessen?“ der API): kein
 * „da seit … · 88:04 h“, sondern wann eingestempelt wurde.
 */
export function vergessenText(person: AnwesendPerson): string {
  return `eingestempelt seit ${formatTagZeit(person.startAt)}`
}

/** Wer da ist und wer nur noch eingestempelt ist, getrennt. */
export function splitPeople(people: readonly AnwesendPerson[]): {
  present: AnwesendPerson[]
  forgotten: AnwesendPerson[]
} {
  return {
    present: people.filter((person) => !person.forgotten),
    forgotten: people.filter((person) => person.forgotten),
  }
}

/** „2 da, davon 1 in Pause“ - `null`, wenn niemand da ist. */
export function summaryText(people: readonly AnwesendPerson[]): string | null {
  const { present } = splitPeople(people)
  if (present.length === 0) return null
  const pause = present.filter((person) => person.state === 'in_pause').length
  return `${present.length} da${pause > 0 ? `, davon ${pause} in Pause` : ''}`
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
  if (data.unreadable > 0) return null
  if (splitPeople(data.people).present.length > 0) return null
  if (data.status === 'no-config' || data.status === 'pending') return null
  // Nur offene Sitzungen (Ausstempeln fehlt): eingestempelt ja, da nein.
  const wort = data.people.length > 0 ? 'da' : 'eingestempelt'
  if (data.status === 'ok' && !data.stale && !failed) {
    return `Gerade ist niemand ${wort}.`
  }
  const alter = formatAlter(data.stand, data.ageMinutes, now)
  return alter ? `Beim letzten Abruf (${alter}) war niemand ${wort}.` : null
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

/** Eine Person, die da ist: Punkt (gefüllt = da, Ring = Pause), Name, seit wann. */
function PersonItem({ person, now }: { person: AnwesendPerson; now: Date }) {
  const texts = personTexts(person, now)
  const pause = person.state === 'in_pause'
  return (
    <Box
      component="li"
      data-testid={`anwesend-${person.sessionId}`}
      data-state={person.state}
      sx={{ display: 'flex', alignItems: 'baseline', gap: 1, minWidth: 0 }}
    >
      <Box
        aria-hidden
        sx={{
          flexShrink: 0,
          width: 10,
          height: 10,
          borderRadius: '50%',
          border: 2,
          borderColor: pause ? 'info.main' : 'success.main',
          bgcolor: pause ? 'transparent' : 'success.main',
          transform: 'translateY(1px)',
        }}
      />
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600, lineHeight: 1.3 }}>
          {texts.name}
        </Typography>
        <Typography
          variant="body2"
          sx={{
            lineHeight: 1.3,
            fontVariantNumeric: 'tabular-nums',
            color: pause ? 'info.main' : 'text.primary',
          }}
        >
          {texts.main}
        </Typography>
        {texts.detail && (
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: 'block', fontVariantNumeric: 'tabular-nums' }}
          >
            {texts.detail}
          </Typography>
        )}
      </Box>
    </Box>
  )
}

/**
 * Sitzungen, die ungewöhnlich lange offen sind: eigene, gelbe Gruppe unter
 * den Anwesenden - wer ausstempeln vergessen hat, ist nicht „da“.
 */
function ForgottenGroup({
  people,
  now,
}: {
  people: AnwesendPerson[]
  now: Date
}) {
  return (
    <Box
      data-testid="wer-ist-da-vergessen"
      sx={{
        mt: 1.5,
        pl: 1.5,
        py: 0.25,
        borderLeft: 3,
        borderColor: 'warning.main',
      }}
    >
      <Typography
        variant="body2"
        component="h3"
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.5,
          fontWeight: 600,
          color: 'warning.main',
        }}
      >
        <WarningIcon aria-hidden sx={{ fontSize: 18 }} />
        Ausstempeln fehlt
      </Typography>
      <Typography variant="caption" color="text.secondary" display="block">
        Sitzung ungewöhnlich lange offen - in der Zeiterfassung prüfen.
      </Typography>
      <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, mt: 0.5 }}>
        {people.map((person) => {
          const texts = personTexts(person, now)
          return (
            <Box
              component="li"
              key={person.sessionId}
              data-testid={`anwesend-${person.sessionId}`}
              data-state="vergessen"
              sx={{ typography: 'body2', py: 0.25 }}
            >
              <Box component="span" sx={{ fontWeight: 600 }}>
                {texts.name}
              </Box>
              {' - '}
              <Box component="span" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                {vergessenText(person)}
              </Box>
            </Box>
          )
        })}
      </Box>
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
  const { present, forgotten } = splitPeople(people)
  const summary = summaryText(people)
  const leer = data ? leerText(data, now, failed) : null

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-labelledby="wer-ist-da-titel"
      data-testid="wer-ist-da"
      data-assist-anker="wer-ist-da"
      sx={{
        px: { xs: 1.5, sm: 2 },
        py: { xs: 1, sm: 1.25 },
        '@media print': { display: 'none' },
      }}
    >
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          columnGap: 1.5,
          rowGap: 0.25,
        }}
      >
        <Typography
          id="wer-ist-da-titel"
          variant="subtitle1"
          component="h2"
          sx={{ fontWeight: 600 }}
        >
          Wer ist da
        </Typography>
        {summary && (
          <Typography variant="body2" data-testid="wer-ist-da-summary">
            {summary}
          </Typography>
        )}
        {leer && (
          <Typography variant="body2" color="text.secondary">
            {leer}
          </Typography>
        )}
        {!data && !failed && (
          <Typography variant="body2" color="text.secondary">
            Lädt …
          </Typography>
        )}
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.5,
            ml: 'auto',
          }}
        >
          {data && data.status !== 'no-config' && (
            <Typography
              variant="caption"
              color="text.secondary"
              data-testid="wer-ist-da-stand"
            >
              {alter ? `Stand: ${alter}` : 'Stand: noch kein Abruf'}
            </Typography>
          )}
          <Tooltip title="Jetzt aktualisieren">
            <span>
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
      {data && data.unreadable > 0 && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          {data.unreadable === 1
            ? 'Eine laufende Sitzung hat eine unlesbare Startzeit und fehlt hier - bitte in der Zeiterfassung prüfen.'
            : `${data.unreadable} laufende Sitzungen haben eine unlesbare Startzeit und fehlen hier - bitte in der Zeiterfassung prüfen.`}
        </Alert>
      )}
      {present.length > 0 && (
        <Box
          component="ul"
          aria-label="Da"
          sx={{
            listStyle: 'none',
            p: 0,
            m: 0,
            mt: 1,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
            columnGap: 3,
            rowGap: 1,
          }}
        >
          {present.map((person) => (
            <PersonItem key={person.sessionId} person={person} now={now} />
          ))}
        </Box>
      )}
      {forgotten.length > 0 && <ForgottenGroup people={forgotten} now={now} />}
    </Paper>
  )
}
