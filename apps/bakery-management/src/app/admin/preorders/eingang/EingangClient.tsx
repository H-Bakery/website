'use client'

import React, { useCallback, useEffect, useState } from 'react'
import NextLink from 'next/link'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { PreordersPageLayout } from '../PreordersPageLayout'
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../../../components/layout'
import {
  discardInboxEntry,
  formatAgo,
  getInboxEntry,
  getInboxSettings,
  getKiStats,
  listInbox,
  listInboxReplies,
  markInboxSeen,
  saveInboxOpeningHours,
  sendInboxText,
  setAppRueckfrage,
  type InboxEntry,
  type InboxSettings,
  type KiStats,
  type OpeningHours,
} from '../../../../lib/eingangApi'
import {
  QUICK_QUESTIONS,
  blockReasonText,
  openingHoursError,
  outboxStatusText,
  weekdayName,
} from '../../../../lib/eingangAntwort'
import { useOptionalSession } from '../../../../lib/session'
import { preorderErrorMessage } from '../../../../lib/preordersApi'
import { formatDateWithWeekday } from '../../../../lib/preordersTypes'

/** Wie oft die Liste von selbst nachlädt. */
export const INBOX_REFRESH_MS = 60_000

function pickupLabel(entry: InboxEntry): string {
  const order = entry.order
  if (!order?.pickupDate) return 'Abholtag unklar'
  return `${formatDateWithWeekday(order.pickupDate)}${
    order.pickupTime ? `, ${order.pickupTime} Uhr` : ''
  }`
}

/** „Verlauf“ und „Rückfrage stellen“ eines Eintrags (TASK-094). */
function ReplyPanel({
  entry,
  mode,
  onChanged,
}: {
  entry: InboxEntry
  mode: 'rueckfrage' | 'verlauf'
  onChanged: (entry: InboxEntry) => void
}) {
  const [detail, setDetail] = useState<InboxEntry | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    let active = true
    getInboxEntry(entry.id).then(
      (loaded) => {
        if (!active) return
        setDetail(loaded)
        // Wer den Verlauf aufmacht, hat die Antwort gesehen.
        if (loaded.whatsapp?.replyUnseen) {
          markInboxSeen(entry.id).then(
            () => active && onChanged(loaded),
            () => undefined
          )
        }
      },
      (err) =>
        active &&
        setError(
          preorderErrorMessage(err, 'Der Verlauf konnte nicht geladen werden.')
        )
    )
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.id])

  const whatsapp = (detail ?? entry).whatsapp
  const send = async () => {
    setBusy(true)
    setError(null)
    setDone(false)
    try {
      const updated = await sendInboxText(entry.id, 'rueckfrage', text)
      setDetail(updated)
      setText('')
      setDone(true)
      onChanged(updated)
    } catch (err) {
      setError(
        preorderErrorMessage(err, 'Die Rückfrage konnte nicht gesendet werden.')
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Stack spacing={1.5} data-testid="eingang-panel">
      {error && <Alert severity="error">{error}</Alert>}
      {mode === 'rueckfrage' &&
        (whatsapp?.canSend ? (
          <Stack spacing={1}>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              {QUICK_QUESTIONS.map((question) => (
                <Chip
                  key={question}
                  label={question}
                  onClick={() => setText(question)}
                  sx={{ minHeight: 36, height: 'auto', py: 0.5 }}
                />
              ))}
            </Stack>
            <TextField
              label="Rückfrage an die Kundschaft"
              value={text}
              onChange={(event) => setText(event.target.value)}
              multiline
              minRows={2}
              fullWidth
              helperText={`${text.length} / 1000 Zeichen - ohne Links`}
              inputProps={{ maxLength: 1000 }}
            />
            <Box>
              <Button
                variant="contained"
                onClick={send}
                disabled={busy || text.trim() === ''}
                sx={{ minHeight: 48 }}
              >
                Rückfrage senden
              </Button>
            </Box>
            {done && (
              <Alert severity="success">
                Die Rückfrage ist eingeplant und geht in wenigen Sekunden raus.
              </Alert>
            )}
          </Stack>
        ) : (
          whatsapp?.reason && (
            <Alert severity="info" data-testid="eingang-no-send">
              {blockReasonText(whatsapp.reason)}
            </Alert>
          )
        ))}
      {!detail ? (
        !error && (
          <Typography color="text.secondary">Verlauf wird geladen …</Typography>
        )
      ) : (
        <Stack
          component="ul"
          spacing={0.75}
          sx={{ listStyle: 'none', m: 0, p: 0 }}
          aria-label="Verlauf"
          data-testid="eingang-verlauf"
        >
          {(detail.verlauf ?? []).map((item) => (
            <Box
              component="li"
              key={item.key}
              sx={{
                alignSelf: item.richtung === 'aus' ? 'flex-end' : 'flex-start',
                maxWidth: '92%',
                px: 1.5,
                py: 0.75,
                borderRadius: 1,
                bgcolor:
                  item.richtung === 'aus' ? 'action.selected' : 'action.hover',
              }}
            >
              {item.art === 'reaktion' ? (
                <Typography>
                  Reaktion {item.emoji} · {outboxStatusText(item)}
                </Typography>
              ) : (
                <>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    component="div"
                  >
                    {item.art === 'bestellung'
                      ? 'Bestellung vom Kunden'
                      : item.art === 'nachricht'
                      ? 'Antwort vom Kunden'
                      : item.kind === 'bestaetigung'
                      ? 'Bestätigung an den Kunden'
                      : 'Rückfrage an den Kunden'}
                    {' · '}
                    {formatAgo(item.at)}
                    {item.art === 'text' && ` · ${outboxStatusText(item)}`}
                  </Typography>
                  <Typography
                    sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
                  >
                    {item.text || '(gelöscht)'}
                  </Typography>
                </>
              )}
            </Box>
          ))}
        </Stack>
      )}
    </Stack>
  )
}

/** Öffnungszeiten für 💤 / 👀 - nur der Inhaber (TASK-094). */
function OpeningHoursSettings() {
  const [settings, setSettings] = useState<InboxSettings | null>(null)
  const [hours, setHours] = useState<OpeningHours>({})
  const [message, setMessage] = useState<{
    severity: 'success' | 'error'
    text: string
  } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    getInboxSettings().then(
      (loaded) => {
        setSettings(loaded)
        setHours(loaded.oeffnungszeiten ?? {})
      },
      () => setSettings(null)
    )
  }, [])

  if (!settings) return null
  const update = (
    weekday: number,
    patch: Partial<{ opens: string; closes: string }> | null
  ) =>
    setHours((current) => {
      const key = String(weekday)
      if (patch === null) return { ...current, [key]: null }
      const base = current[key] ?? { opens: '05:30', closes: '13:30' }
      return { ...current, [key]: { ...base, ...patch } }
    })

  const save = async (next: OpeningHours | null) => {
    setBusy(true)
    setMessage(null)
    try {
      const saved = await saveInboxOpeningHours(next)
      setSettings(saved)
      setHours(saved.oeffnungszeiten ?? {})
      setMessage({
        severity: 'success',
        text: next
          ? 'Gespeichert: außerhalb dieser Zeiten reagiert die App mit 💤.'
          : 'Zurückgesetzt: die App reagiert immer mit 👀.',
      })
    } catch (err) {
      setMessage({
        severity: 'error',
        text: preorderErrorMessage(err, 'Das Speichern ist fehlgeschlagen.'),
      })
    } finally {
      setBusy(false)
    }
  }

  const problem = openingHoursError(hours)
  return (
    <Paper variant="outlined" sx={{ p: 2 }} data-testid="eingang-zeiten">
      <Stack spacing={1.5}>
        <Typography variant="h3" component="h2">
          Öffnungszeiten für die WhatsApp-Reaktion
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Eine neue Bestellung bekommt 👀, außerhalb dieser Zeiten (und an
          Ruhetagen und Feiertagen) 💤 - sobald geöffnet ist, wird daraus 👀.
          Ohne Einstellung gibt es immer 👀. Das Senden ist auf der Box{' '}
          {settings.antwortenAktiv ? 'eingeschaltet' : 'ausgeschaltet'}.
        </Typography>
        {[1, 2, 3, 4, 5, 6, 7].map((weekday) => {
          const day = hours[String(weekday)]
          return (
            <Stack
              key={weekday}
              direction="row"
              spacing={1}
              alignItems="center"
              flexWrap="wrap"
              useFlexGap
            >
              <FormControlLabel
                sx={{ minWidth: 150 }}
                control={
                  <Checkbox
                    checked={Boolean(day)}
                    onChange={(event) =>
                      update(weekday, event.target.checked ? {} : null)
                    }
                  />
                }
                label={weekdayName(weekday)}
              />
              {day ? (
                <>
                  <TextField
                    size="small"
                    type="time"
                    label={`${weekdayName(weekday)} von`}
                    value={day.opens}
                    onChange={(event) =>
                      update(weekday, { opens: event.target.value })
                    }
                    InputLabelProps={{ shrink: true }}
                  />
                  <TextField
                    size="small"
                    type="time"
                    label={`${weekdayName(weekday)} bis`}
                    value={day.closes}
                    onChange={(event) =>
                      update(weekday, { closes: event.target.value })
                    }
                    InputLabelProps={{ shrink: true }}
                  />
                </>
              ) : (
                <Typography color="text.secondary">geschlossen</Typography>
              )}
            </Stack>
          )
        })}
        {problem && <Alert severity="warning">{problem}</Alert>}
        {message && <Alert severity={message.severity}>{message.text}</Alert>}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <Button
            variant="contained"
            disabled={busy || Boolean(problem)}
            onClick={() => save(hours)}
            sx={{ minHeight: 48 }}
          >
            Öffnungszeiten speichern
          </Button>
          <Button
            variant="outlined"
            disabled={busy}
            onClick={() => setHours(settings.standard)}
            sx={{ minHeight: 48 }}
          >
            Ladenzeiten übernehmen
          </Button>
          <Button
            variant="outlined"
            color="inherit"
            disabled={busy || !settings.oeffnungszeiten}
            onClick={() => save(null)}
            sx={{ minHeight: 48 }}
          >
            Zurücksetzen (immer 👀)
          </Button>
        </Stack>
      </Stack>
    </Paper>
  )
}

/**
 * Zähler der KI-Vorschläge (nur der Inhaber, ohne Inhalte): lohnt sich die KI?
 * „Verworfen“ enthält die Fälle „Kein Bestellwunsch“ (Fehlalarme).
 */
function KiStatistik() {
  const [stats, setStats] = useState<KiStats | null>(null)
  useEffect(() => {
    getKiStats().then(setStats, () => setStats(null))
  }, [])
  if (!stats || (!stats.aktiv && stats.vorgeschlagen === 0)) return null
  const rows: Array<[string, number, string]> = [
    ['Vorgeschlagen', stats.vorgeschlagen, 'ki-vorgeschlagen'],
    ['Übernommen', stats.uebernommen, 'ki-uebernommen'],
    ['Verworfen', stats.verworfen, 'ki-verworfen'],
    ['davon „Kein Bestellwunsch“', stats.keinBestellwunsch, 'ki-fehlalarm'],
    ['Noch offen', stats.offen, 'ki-offen'],
    ['Modellfehler', stats.modellfehler, 'ki-modellfehler'],
    ['Zu lang', stats.zuLang, 'ki-zu-lang'],
  ]
  return (
    <Paper variant="outlined" sx={{ p: 2 }} data-testid="eingang-ki-statistik">
      <Stack spacing={1}>
        <Typography variant="h3" component="h2">
          KI-Vorschläge der letzten {stats.tage} Tage
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {stats.aktiv
            ? 'Die KI liest Freitext-Nachrichten und schlägt Bestellungen vor; ihr entscheidet.'
            : 'Die KI ist ausgeschaltet (kein Sprachmodell eingerichtet).'}{' '}
          Gezählt wird ohne Inhalte. Nachrichten, die die KI als „keine
          Bestellung“ erkannt hat: {stats.keineBestellung}.
        </Typography>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          {rows.map(([label, value, id]) => (
            <Chip
              key={id}
              data-testid={id}
              label={`${label}: ${value}`}
              variant="outlined"
              sx={{ minHeight: 32 }}
            />
          ))}
        </Stack>
      </Stack>
    </Paper>
  )
}

/**
 * TASK-105: Rückfrage an eine Bestellung aus der Kunden-App. Kein WhatsApp:
 * der Text erscheint in der App (mit Anruf-Knopf), bis die Bestellung
 * übernommen oder verworfen ist.
 */
function AppRueckfragePanel({
  entry,
  onChanged,
}: {
  entry: InboxEntry
  onChanged: () => void
}) {
  const current = entry.app?.rueckfrage ?? ''
  const [text, setText] = useState(current)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const save = async (value: string) => {
    setBusy(true)
    setError(null)
    try {
      await setAppRueckfrage(entry.id, value)
      setDone(
        value
          ? 'Die Rückfrage steht jetzt in der App.'
          : 'Rückfrage zurückgenommen.'
      )
      onChanged()
    } catch (err) {
      setError(
        preorderErrorMessage(
          err,
          'Die Rückfrage konnte nicht gespeichert werden.'
        )
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <Stack spacing={1.5} data-testid="eingang-app-rueckfrage">
      <Typography variant="body2" color="text.secondary">
        Die Kundschaft sieht die Rückfrage in der Kunden-App und kann im Laden
        anrufen. Eine Telefonnummer steht auch in der Bestellung.
      </Typography>
      <TextField
        label="Rückfrage"
        value={text}
        onChange={(e) => setText(e.target.value)}
        multiline
        minRows={2}
        inputProps={{ maxLength: 500 }}
      />
      {error && <Alert severity="error">{error}</Alert>}
      {done && <Alert severity="success">{done}</Alert>}
      <Stack direction="row" spacing={1}>
        <Button
          variant="contained"
          disabled={busy || !text.trim()}
          onClick={() => save(text.trim())}
        >
          In der App zeigen
        </Button>
        {current && (
          <Button disabled={busy} onClick={() => save('')}>
            Zurücknehmen
          </Button>
        )}
      </Stack>
    </Stack>
  )
}

function EntryCard({
  entry,
  now,
  onDiscarded,
  onChanged,
}: {
  entry: InboxEntry
  now: number
  onDiscarded: () => void
  onChanged: () => void
}) {
  const [panel, setPanel] = useState<'rueckfrage' | 'verlauf' | null>(null)
  const [confirming, setConfirming] = useState<
    false | 'verwerfen' | 'kein_bestellwunsch'
  >(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const order = entry.order
  const name = order?.name || entry.pushName || 'Name unbekannt'
  const unmatched = order
    ? order.items.filter((item) => item.match.status !== 'matched').length
    : 0

  const discard = async (reason?: 'kein_bestellwunsch') => {
    setBusy(true)
    setError(null)
    try {
      if (reason) await discardInboxEntry(entry.id, reason)
      else await discardInboxEntry(entry.id)
      onDiscarded()
    } catch (err) {
      setError(preorderErrorMessage(err, 'Das Verwerfen ist fehlgeschlagen.'))
      setBusy(false)
    }
  }

  return (
    <Paper
      variant="outlined"
      data-testid="eingang-entry"
      aria-label={`${
        entry.app
          ? 'Bestellung aus der Kunden-App'
          : entry.ki
          ? 'KI-Vorschlag'
          : 'WhatsApp-Bestellung'
      } ${entry.reference} von ${name}`}
      sx={{
        p: 2,
        ...(entry.whatsapp?.replyUnseen && {
          borderColor: 'info.main',
          borderWidth: 2,
        }),
      }}
    >
      <Stack spacing={1.5}>
        <Stack
          direction="row"
          spacing={1}
          alignItems="flex-start"
          justifyContent="space-between"
          flexWrap="wrap"
          useFlexGap
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography
              variant="h3"
              component="h2"
              sx={{ wordBreak: 'break-word' }}
            >
              {name}
            </Typography>
            <Typography color="text.secondary">
              {entry.reference} · {formatAgo(entry.receivedAt, now)}
            </Typography>
          </Box>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            {entry.app && (
              <Chip
                color="primary"
                label="Kunden-App"
                data-testid="eingang-app-badge"
                sx={{ minHeight: 32 }}
              />
            )}
            {entry.app?.rueckfrage && (
              <Chip label="Rückfrage in der App" sx={{ minHeight: 32 }} />
            )}
            {entry.ki && (
              <Chip
                color="secondary"
                label="KI-Vorschlag"
                data-testid="eingang-ki-badge"
                sx={{ minHeight: 32 }}
              />
            )}
            {entry.whatsapp?.replyUnseen && (
              <Chip color="info" label="Antwort da" sx={{ minHeight: 32 }} />
            )}
            {entry.whatsapp?.questionOpen && (
              <Chip label="Rückfrage offen" sx={{ minHeight: 32 }} />
            )}
            {entry.whatsapp && entry.whatsapp.failed > 0 && (
              <Chip
                color="error"
                label="Senden fehlgeschlagen"
                sx={{ minHeight: 32 }}
              />
            )}
            {entry.attention && (
              <Chip
                color="warning"
                label={
                  unmatched > 0
                    ? `${unmatched} nicht zugeordnet`
                    : 'Bitte prüfen'
                }
                sx={{ minHeight: 32 }}
              />
            )}
          </Stack>
        </Stack>
        <Typography>
          {pickupLabel(entry)} · {order?.items.length ?? 0}{' '}
          {order?.items.length === 1 ? 'Position' : 'Positionen'}
        </Typography>
        {entry.ki && entry.rawText && (
          <Typography
            variant="body2"
            data-testid="eingang-ki-text"
            sx={{
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              px: 1.5,
              py: 0.75,
              borderRadius: 1,
              bgcolor: 'action.hover',
            }}
          >
            {entry.rawText}
          </Typography>
        )}
        {error && <Alert severity="error">{error}</Alert>}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <Button
            component={NextLink}
            href={`/admin/preorders/neu?eingang=${entry.id}`}
            variant="contained"
            sx={{ minHeight: 48 }}
          >
            Übernehmen
          </Button>
          <Button
            variant="outlined"
            onClick={() =>
              setPanel(panel === 'rueckfrage' ? null : 'rueckfrage')
            }
            aria-expanded={panel === 'rueckfrage'}
            sx={{ minHeight: 48 }}
          >
            {entry.app ? 'Rückfrage in der App' : 'Rückfrage stellen'}
          </Button>
          <Button
            variant="outlined"
            color="inherit"
            onClick={() => setPanel(panel === 'verlauf' ? null : 'verlauf')}
            aria-expanded={panel === 'verlauf'}
            sx={{ minHeight: 48 }}
          >
            Verlauf
          </Button>
          {confirming ? (
            <>
              <Button
                color="error"
                variant="contained"
                onClick={() =>
                  discard(
                    confirming === 'kein_bestellwunsch'
                      ? 'kein_bestellwunsch'
                      : undefined
                  )
                }
                disabled={busy}
                sx={{ minHeight: 48 }}
              >
                {confirming === 'kein_bestellwunsch'
                  ? 'Ja, kein Bestellwunsch'
                  : 'Ja, verwerfen'}
              </Button>
              <Button
                onClick={() => setConfirming(false)}
                disabled={busy}
                sx={{ minHeight: 48 }}
              >
                Abbrechen
              </Button>
            </>
          ) : (
            <>
              {entry.ki && (
                <Button
                  variant="outlined"
                  color="inherit"
                  onClick={() => setConfirming('kein_bestellwunsch')}
                  sx={{ minHeight: 48 }}
                >
                  Kein Bestellwunsch
                </Button>
              )}
              <Button
                variant="outlined"
                color="inherit"
                onClick={() => setConfirming('verwerfen')}
                sx={{ minHeight: 48 }}
              >
                Verwerfen
              </Button>
            </>
          )}
        </Stack>
        {panel === 'rueckfrage' && entry.app ? (
          <AppRueckfragePanel entry={entry} onChanged={() => onChanged()} />
        ) : (
          panel && (
            <ReplyPanel
              key={panel}
              entry={entry}
              mode={panel}
              onChanged={() => onChanged()}
            />
          )
        )}
      </Stack>
    </Paper>
  )
}

/** Antwort der Kundschaft zu einer schon übernommenen Bestellung. */
function ReplyCard({
  entry,
  now,
  onSeen,
}: {
  entry: InboxEntry
  now: number
  onSeen: () => void
}) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const name = entry.order?.name || entry.pushName || 'Name unbekannt'
  const seen = async () => {
    try {
      await markInboxSeen(entry.id)
      onSeen()
    } catch (err) {
      setError(preorderErrorMessage(err, 'Das hat nicht geklappt.'))
    }
  }
  return (
    <Paper
      variant="outlined"
      sx={{ p: 2, borderColor: 'info.main', borderWidth: 2 }}
      data-testid="eingang-reply"
    >
      <Stack spacing={1.5}>
        <Stack
          direction="row"
          spacing={1}
          alignItems="center"
          flexWrap="wrap"
          useFlexGap
        >
          <Chip color="info" label="Antwort da" sx={{ minHeight: 32 }} />
          <Typography sx={{ fontWeight: 600 }}>{name}</Typography>
          <Typography color="text.secondary">
            {entry.reference} ·{' '}
            {formatAgo(entry.whatsapp?.lastIncomingAt ?? entry.receivedAt, now)}
          </Typography>
        </Stack>
        {error && <Alert severity="error">{error}</Alert>}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <Button
            variant="outlined"
            onClick={() => setOpen(!open)}
            sx={{ minHeight: 48 }}
          >
            Verlauf
          </Button>
          {entry.preorderId && (
            <Button
              component={NextLink}
              href={`/admin/preorders/${entry.preorderId}`}
              variant="outlined"
              color="inherit"
              sx={{ minHeight: 48 }}
            >
              Bestellung öffnen
            </Button>
          )}
          <Button variant="contained" onClick={seen} sx={{ minHeight: 48 }}>
            Gesehen
          </Button>
        </Stack>
        {open && (
          <ReplyPanel
            entry={entry}
            mode="verlauf"
            onChanged={() => undefined}
          />
        )}
      </Stack>
    </Paper>
  )
}

/**
 * Offene WhatsApp-Bestellungen. „Übernehmen“ öffnet die Erfassungsmaske
 * vorausgefüllt - erst dort, mit „Speichern“, entsteht die Vorbestellung.
 * Bis dahin zählen die Einträge nirgends (nicht im Backzettel).
 */
export default function EingangClient() {
  const [entries, setEntries] = useState<InboxEntry[] | null>(null)
  const [replies, setReplies] = useState<InboxEntry[]>([])
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const session = useOptionalSession()
  const isOwner = session?.user?.role === 'inhaber'

  const load = useCallback(() => {
    // Antworten zu übernommenen Bestellungen: ein Fehler hier stört den Eingang nicht
    listInboxReplies().then(setReplies, () => setReplies([]))
    listInbox('neu').then(
      (list) => {
        setEntries(list)
        setError(null)
        setNow(Date.now())
      },
      (err) =>
        setError(
          preorderErrorMessage(
            err,
            'Der WhatsApp-Eingang konnte nicht geladen werden.'
          )
        )
    )
  }, [])

  useEffect(() => {
    load()
    const timer = window.setInterval(load, INBOX_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [load])

  return (
    <PreordersPageLayout
      title="WhatsApp-Eingang"
      subtitle="Bestellungen aus dem Warenkorb der Website und Vorschläge der KI aus Freitext-Nachrichten, noch nicht gespeichert"
    >
      {error && !entries ? (
        <ErrorState message={error} onRetry={load} />
      ) : !entries ? (
        <LoadingState label="Eingang wird geladen …" />
      ) : (
        <Stack spacing={1.5} data-assist-anker="eingang-offen">
          {error && <Alert severity="warning">{error}</Alert>}
          {isOwner && <KiStatistik />}
          {replies.length > 0 && (
            <Stack
              spacing={1.5}
              aria-label="Antworten zu übernommenen Bestellungen"
            >
              <Typography variant="h3" component="h2">
                Antworten der Kundschaft
              </Typography>
              {replies.map((entry) => (
                <ReplyCard
                  key={entry.id}
                  entry={entry}
                  now={now}
                  onSeen={() =>
                    setReplies((list) => list.filter((e) => e.id !== entry.id))
                  }
                />
              ))}
            </Stack>
          )}
          {entries.length === 0 ? (
            <EmptyState
              title="Nichts offen"
              description="Neue WhatsApp-Bestellungen erscheinen hier von selbst."
            />
          ) : (
            <>
              <Typography variant="body2" color="text.secondary">
                „Übernehmen“ öffnet die Erfassungsmaske vorausgefüllt. Erst mit
                „Vorbestellung speichern“ zählt die Bestellung.{' '}
                {entries.some((e) => e.whatsapp?.enabled)
                  ? 'Danach fragt die App, ob die Bestätigung an die Kundschaft gesendet werden soll; Rückfragen stellt ihr hier am Eintrag.'
                  : 'Die Bestätigung an die Kundschaft schreibt ihr weiter von Hand im WhatsApp.'}
              </Typography>
              {entries.map((entry) => (
                <EntryCard
                  key={entry.id}
                  entry={entry}
                  now={now}
                  onChanged={load}
                  onDiscarded={() =>
                    setEntries(
                      (list) => list?.filter((e) => e.id !== entry.id) ?? []
                    )
                  }
                />
              ))}
            </>
          )}
          {isOwner && <OpeningHoursSettings />}
        </Stack>
      )}
    </PreordersPageLayout>
  )
}
