'use client'
import React from 'react'
import {
  Alert,
  Avatar,
  Box,
  Button,
  Chip,
  Divider,
  Drawer,
  IconButton,
  InputAdornment,
  InputBase,
  Stack,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
} from '@mui/material'
import { keyframes, useTheme } from '@mui/material/styles'
import {
  ArrowForward as ArrowForwardIcon,
  ArrowUpward as ArrowUpwardIcon,
  AutoAwesome as AssistentIcon,
  Close as CloseIcon,
  DeleteSweepOutlined as NewChatIcon,
  Search as SearchIcon,
  Stop as StopIcon,
  WarningAmber as WarningIcon,
} from '@mui/icons-material'
import { useRouter } from 'next/navigation'
import {
  AssistentRequestError,
  reportJump,
  streamChat,
  type AssistentStatus,
} from '../../lib/assistentApi'
import {
  isShowableTarget,
  searchTargets,
  type AssistentZiel,
} from '../../lib/assistentZiele'
import {
  loadVerlauf,
  saveVerlauf,
  toApiMessages,
  type VerlaufEintrag,
} from '../../lib/assistentVerlauf'
import AssistentText from './AssistentText'
import type { SessionKind } from '../../lib/authSession'
import type { PilotRole } from '../../lib/roles'

export const ASSISTENT_TITLE_ID = 'assistent-titel'
export const ASSISTENT_WIDTH = 480

export const EXAMPLE_QUESTIONS = [
  'Umsatz gestern',
  'Was ist für Samstag vorbestellt?',
  'Wer arbeitet morgen?',
  'Offene WhatsApp-Bestellungen?',
] as const

const BODY_FONT_SIZE = '1.075rem'

const dot = keyframes`
  0%, 60%, 100% { transform: translateY(0); opacity: 0.35; }
  30% { transform: translateY(-4px); opacity: 1; }
`

export const HINT_TEXT =
  'Antworten kommen von einer lokalen KI. Zahlen stammen aus der Verwaltung – bitte sieh bei Wichtigem nach.'

let counter = 0
const newId = () => {
  counter += 1
  return `${Date.now().toString(36)}-${counter}`
}

interface Props {
  open: boolean
  onClose: () => void
  role: PilotRole | null
  sessionKind: SessionKind | null
  status: AssistentStatus | null
}

/** Die Schublade des Assistenten (TASK-096): Chat, Statuszeile, Sprungknöpfe. */
export default function AssistentDrawer({
  open,
  onClose,
  role,
  sessionKind,
  status,
}: Props) {
  const theme = useTheme()
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'))
  const router = useRouter()
  const [entries, setEntries] = React.useState<VerlaufEintrag[]>([])
  const [loaded, setLoaded] = React.useState(false)
  const [input, setInput] = React.useState('')
  const [running, setRunning] = React.useState(false)
  const [statusLine, setStatusLine] = React.useState('')
  const [notice, setNotice] = React.useState('')
  const [search, setSearch] = React.useState('')
  const abortRef = React.useRef<AbortController | null>(null)
  const listRef = React.useRef<HTMLDivElement | null>(null)
  const inputRef = React.useRef<HTMLTextAreaElement | null>(null)

  // Verlauf nur aus dem Browser (sessionStorage), einmal beim ersten Öffnen.
  React.useEffect(() => {
    if (open && !loaded) {
      setEntries(loadVerlauf())
      setLoaded(true)
    }
  }, [open, loaded])

  React.useEffect(() => {
    if (loaded && !running) saveVerlauf(entries)
  }, [entries, loaded, running])

  // Nach unten, wenn etwas Neues kommt.
  React.useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [entries, statusLine, notice])

  // Schließen oder Abmelden beendet eine laufende Antwort.
  React.useEffect(() => () => abortRef.current?.abort(), [])

  const unreachable = status !== null && status.erreichbar === false

  const patchLast = (patch: (e: VerlaufEintrag) => VerlaufEintrag) =>
    setEntries((list) => {
      if (list.length === 0) return list
      const copy = list.slice()
      copy[copy.length - 1] = patch(copy[copy.length - 1])
      return copy
    })

  const ask = async (raw: string) => {
    const question = raw.trim()
    if (!question || running) return
    setNotice('')
    setInput('')
    const history: VerlaufEintrag[] = [
      ...entries,
      { id: newId(), role: 'user', content: question, zeit: Date.now() },
    ]
    setEntries([
      ...history,
      { id: newId(), role: 'assistant', content: '', zeit: Date.now() },
    ])
    setRunning(true)
    setStatusLine('Ich überlege …')
    const controller = new AbortController()
    abortRef.current = controller
    try {
      await streamChat(
        toApiMessages(history),
        (event) => {
          if (event.type === 'status') setStatusLine(event.text)
          else if (event.type === 'text') {
            setStatusLine('')
            patchLast((e) => ({ ...e, content: e.content + event.delta }))
          } else if (event.type === 'quellen')
            patchLast((e) => ({ ...e, quellen: event.items }))
          else if (event.type === 'vorschlaege')
            patchLast((e) => ({
              ...e,
              vorschlaege: event.items.filter((item) =>
                isShowableTarget(item.url, role, sessionKind)
              ),
            }))
          else if (event.type === 'hinweis')
            patchLast((e) => ({ ...e, hinweis: event.text }))
          else if (event.type === 'fehler')
            patchLast((e) => ({ ...e, fehler: event.message }))
        },
        controller.signal
      )
    } catch (error) {
      if (controller.signal.aborted) {
        patchLast((e) => ({ ...e, fehler: 'Abgebrochen.' }))
      } else if (error instanceof AssistentRequestError) {
        // 409 „beschäftigt“, 429, 404 …: die Meldung der API, kein leerer Eintrag
        setNotice(error.message)
        setEntries(history.slice(0, -1))
        setInput(question)
      } else {
        patchLast((e) => ({
          ...e,
          fehler:
            'Die Verbindung zum Assistenten ist abgebrochen. Bitte versuche es noch einmal.',
        }))
      }
    } finally {
      abortRef.current = null
      setRunning(false)
      setStatusLine('')
    }
  }

  const stop = () => abortRef.current?.abort()

  const newConversation = () => {
    abortRef.current?.abort()
    setEntries([])
    setNotice('')
    saveVerlauf([])
  }

  const go = (url: string) => {
    if (!isShowableTarget(url, role, sessionKind)) return
    reportJump()
    onClose()
    router.push(url)
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault()
      void ask(input)
    }
  }

  const found: AssistentZiel[] =
    unreachable && search.trim().length >= 3
      ? searchTargets(search, role, sessionKind)
      : []

  const lastEntry = entries[entries.length - 1]
  const pendingId =
    running && lastEntry?.role === 'assistant' && !lastEntry.content
      ? lastEntry.id
      : null

  return (
    <Drawer
      anchor={isDesktop ? 'right' : 'bottom'}
      open={open}
      onClose={onClose}
      aria-labelledby={ASSISTENT_TITLE_ID}
      SlideProps={{ onEntered: () => inputRef.current?.focus() }}
      PaperProps={{
        'data-testid': 'assistent-drawer',
        sx: {
          width: { xs: '100%', md: ASSISTENT_WIDTH },
          // Handy: fast bis oben, mit sichtbarem Rand wie ein Bottom-Sheet
          height: { xs: 'calc(100% - 16px)', md: '100%' },
          maxWidth: '100%',
          display: 'flex',
          flexDirection: 'column',
          borderTopLeftRadius: { xs: 20, md: 0 },
          borderTopRightRadius: { xs: 20, md: 0 },
          overflow: 'hidden',
        },
      }}
      sx={{ '@media print': { display: 'none' } }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1.25,
          px: 2,
          pt: 1.5,
          pb: 1.25,
          flexShrink: 0,
        }}
      >
        <AssistentAvatar size={36} />
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Typography
            id={ASSISTENT_TITLE_ID}
            variant="h6"
            component="h2"
            sx={{ lineHeight: 1.2 }}
          >
            Assistent
          </Typography>
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: 'block' }}
          >
            sieht nur nach, ändert nichts
          </Typography>
        </Box>
        <Tooltip title="Neues Gespräch">
          <span>
            <IconButton
              aria-label="Neues Gespräch"
              onClick={newConversation}
              disabled={entries.length === 0}
            >
              <NewChatIcon />
            </IconButton>
          </span>
        </Tooltip>
        <IconButton aria-label="Assistent schließen" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </Box>
      <Divider />

      <Box
        ref={listRef}
        role="log"
        aria-live="polite"
        aria-label="Gespräch mit dem Assistenten"
        sx={{
          flex: 1,
          overflowY: 'auto',
          overflowX: 'hidden',
          px: 2,
          py: 2,
          minHeight: 0,
        }}
      >
        {unreachable && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            Der Assistent ist gerade nicht erreichbar. Du kannst trotzdem nach
            einer Seite suchen.
            <TextField
              fullWidth
              size="small"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Seite suchen, z. B. Vorbestellungen"
              inputProps={{ 'aria-label': 'Seite suchen' }}
              sx={{ mt: 1 }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
              }}
            />
            {search.trim().length >= 3 && found.length === 0 && (
              <Typography variant="body2" sx={{ mt: 1 }}>
                Keine passende Seite gefunden.
              </Typography>
            )}
            <Stack spacing={1} sx={{ mt: found.length ? 1 : 0 }}>
              {found.map((ziel) => (
                <Button
                  key={ziel.id}
                  size="small"
                  variant="outlined"
                  endIcon={<ArrowForwardIcon />}
                  onClick={() => go(ziel.url)}
                  sx={{ justifyContent: 'space-between', textAlign: 'left' }}
                >
                  {`Zur Seite: ${ziel.label}`}
                </Button>
              ))}
            </Stack>
          </Alert>
        )}

        {entries.length === 0 && !unreachable && (
          <Box
            sx={{
              textAlign: 'center',
              pt: { xs: 2, md: 4 },
              px: 0.5,
            }}
          >
            <AssistentAvatar size={56} />
            <Typography
              variant="h6"
              component="p"
              sx={{ mt: 1.5, fontWeight: 600 }}
            >
              Was möchtest du wissen?
            </Typography>
            <Typography
              color="text.secondary"
              sx={{ mt: 0.5, mb: 2.5, fontSize: BODY_FONT_SIZE }}
            >
              Ich sehe zu Tag, Woche, Bestellungen und Dienstplan nach.
            </Typography>
            <Stack
              direction="row"
              flexWrap="wrap"
              justifyContent="center"
              gap={1}
            >
              {EXAMPLE_QUESTIONS.map((question) => (
                <Chip
                  key={question}
                  label={question}
                  onClick={() => void ask(question)}
                  disabled={running}
                  clickable
                  variant="outlined"
                  color="primary"
                  sx={{
                    height: 40,
                    borderRadius: 20,
                    fontSize: '0.95rem',
                    maxWidth: '100%',
                  }}
                />
              ))}
            </Stack>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block', mt: 3 }}
            >
              {HINT_TEXT}
            </Typography>
          </Box>
        )}

        <Stack spacing={2.25}>
          {entries.map((entry) => (
            <Message
              key={entry.id}
              entry={entry}
              onGo={go}
              pending={entry.id === pendingId}
              statusLine={statusLine}
            />
          ))}
        </Stack>

        {notice && (
          <Alert severity="info" sx={{ mt: 2 }} data-testid="assistent-notice">
            {notice}
          </Alert>
        )}
      </Box>

      <Box
        sx={{
          px: 1.5,
          pt: 1,
          pb: 'calc(12px + env(safe-area-inset-bottom, 0px))',
          flexShrink: 0,
          borderTop: 1,
          borderColor: 'divider',
        }}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'flex-end',
            gap: 0.5,
            pl: 2,
            pr: 0.75,
            py: 0.75,
            borderRadius: '26px',
            border: 1,
            borderColor: 'divider',
            bgcolor: 'action.hover',
            transition: 'border-color 120ms, box-shadow 120ms',
            '&:focus-within': {
              borderColor: 'primary.main',
              boxShadow: (t) => `0 0 0 1px ${t.palette.primary.main}`,
            },
          }}
        >
          <InputBase
            fullWidth
            multiline
            maxRows={4}
            value={input}
            onChange={(e) => setInput(e.target.value.slice(0, 1000))}
            onKeyDown={onKeyDown}
            placeholder="Frag etwas …"
            inputRef={inputRef}
            inputProps={{ 'aria-label': 'Frage an den Assistenten' }}
            sx={{ fontSize: BODY_FONT_SIZE, py: 0.75, minWidth: 0 }}
          />
          {running ? (
            <IconButton
              aria-label="Stopp"
              onClick={stop}
              sx={{
                flexShrink: 0,
                width: 44,
                height: 44,
                border: 1,
                borderColor: 'divider',
              }}
            >
              <StopIcon />
            </IconButton>
          ) : (
            <IconButton
              aria-label="Senden"
              onClick={() => void ask(input)}
              disabled={input.trim() === ''}
              sx={{
                flexShrink: 0,
                width: 44,
                height: 44,
                bgcolor: 'primary.main',
                color: 'primary.contrastText',
                '&:hover': { bgcolor: 'primary.dark' },
                '&.Mui-disabled': {
                  bgcolor: 'action.disabledBackground',
                  color: 'action.disabled',
                },
              }}
            >
              <ArrowUpwardIcon />
            </IconButton>
          )}
        </Box>
      </Box>
    </Drawer>
  )
}

function AssistentAvatar({ size }: { size: number }) {
  return (
    <Avatar
      aria-hidden
      sx={{
        width: size,
        height: size,
        flexShrink: 0,
        bgcolor: 'primary.main',
        color: 'primary.contrastText',
        mx: size > 40 ? 'auto' : undefined,
      }}
    >
      <AssistentIcon sx={{ fontSize: size * 0.55 }} />
    </Avatar>
  )
}

function Zeit({ zeit }: { zeit?: number }) {
  if (!zeit) return null
  const label = new Date(zeit).toLocaleTimeString('de-DE', {
    hour: '2-digit',
    minute: '2-digit',
  })
  return (
    <Typography
      variant="caption"
      color="text.secondary"
      className="assistent-zeit"
      sx={{ display: 'block', mt: 0.25, px: 0.5, fontSize: '0.72rem' }}
    >
      {label}
    </Typography>
  )
}

/** Zeit nur beim Darüberfahren oder Fokus; am Touch-Gerät dezent immer. */
const ZEIT_SX = {
  '& .assistent-zeit': {
    opacity: 0,
    transition: 'opacity 120ms',
    '@media (hover: none)': { opacity: 0.6 },
  },
  '&:hover .assistent-zeit, &:focus-within .assistent-zeit': { opacity: 0.8 },
} as const

function Message({
  entry,
  onGo,
  pending,
  statusLine,
}: {
  entry: VerlaufEintrag
  onGo: (url: string) => void
  pending: boolean
  statusLine: string
}) {
  if (entry.role === 'user') {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', ...ZEIT_SX }}>
        <Box sx={{ maxWidth: '85%', minWidth: 0 }}>
          <Box
            sx={{
              bgcolor: 'primary.main',
              color: 'primary.contrastText',
              borderRadius: '20px 20px 6px 20px',
              px: 2,
              py: 1.1,
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
              fontSize: BODY_FONT_SIZE,
              lineHeight: 1.5,
            }}
          >
            {entry.content}
          </Box>
          <Box sx={{ textAlign: 'right' }}>
            <Zeit zeit={entry.zeit} />
          </Box>
        </Box>
      </Box>
    )
  }
  return (
    <Box
      data-testid="assistent-antwort"
      sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', ...ZEIT_SX }}
    >
      <Box sx={{ pt: 0.25 }}>
        <AssistentAvatar size={28} />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        {(entry.content || pending) && (
          <Box
            sx={{
              display: 'inline-block',
              maxWidth: '100%',
              bgcolor: 'action.hover',
              border: 1,
              borderColor: 'divider',
              borderRadius: '20px 20px 20px 6px',
              px: 2,
              py: 1.1,
              fontSize: BODY_FONT_SIZE,
              lineHeight: 1.55,
              verticalAlign: 'top',
            }}
          >
            {entry.content ? (
              <AssistentText text={entry.content} />
            ) : (
              <Stack direction="row" alignItems="center" spacing={1.25}>
                <Box
                  aria-hidden
                  sx={{
                    display: 'flex',
                    gap: '5px',
                    alignItems: 'center',
                    height: 20,
                  }}
                >
                  {[0, 1, 2].map((i) => (
                    <Box
                      key={i}
                      sx={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        bgcolor: 'text.secondary',
                        animation: `${dot} 1.2s ease-in-out ${
                          i * 0.16
                        }s infinite`,
                        '@media (prefers-reduced-motion: reduce)': {
                          animation: 'none',
                          opacity: 0.6,
                        },
                      }}
                    />
                  ))}
                </Box>
                {statusLine && (
                  <Typography
                    component="span"
                    data-testid="assistent-status"
                    color="text.secondary"
                    sx={{ fontSize: '0.9rem', overflowWrap: 'anywhere' }}
                  >
                    {statusLine}
                  </Typography>
                )}
              </Stack>
            )}
          </Box>
        )}
        {entry.fehler && (
          <Alert severity="warning" sx={{ mt: entry.content ? 1 : 0 }}>
            {entry.fehler}
          </Alert>
        )}
        {entry.hinweis && (
          <Stack
            direction="row"
            alignItems="flex-start"
            spacing={0.75}
            sx={{ mt: 0.75, px: 0.5, color: 'warning.main' }}
            data-testid="assistent-zahlenhinweis"
          >
            <WarningIcon sx={{ fontSize: 16, mt: '2px' }} aria-hidden />
            <Typography variant="caption" sx={{ lineHeight: 1.4 }}>
              {entry.hinweis}
            </Typography>
          </Stack>
        )}
        {entry.vorschlaege && entry.vorschlaege.length > 0 && (
          <Stack direction="row" flexWrap="wrap" gap={0.75} sx={{ mt: 1 }}>
            {entry.vorschlaege.map((item) => (
              <Chip
                key={item.url}
                label={`Zur Seite: ${item.label}`}
                icon={<ArrowForwardIcon />}
                onClick={() => onGo(item.url)}
                clickable
                color="primary"
                variant="outlined"
                sx={{
                  maxWidth: '100%',
                  height: 36,
                  borderRadius: 18,
                  fontSize: '0.9rem',
                }}
              />
            ))}
          </Stack>
        )}
        {entry.quellen && entry.quellen.length > 0 && (
          <Stack
            direction="row"
            flexWrap="wrap"
            alignItems="center"
            gap={0.5}
            sx={{ mt: 0.75 }}
          >
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ mr: 0.25 }}
            >
              Quelle:
            </Typography>
            {entry.quellen.map((quelle) => (
              <Chip
                key={quelle}
                label={quelle}
                size="small"
                sx={{ maxWidth: '100%', fontSize: '0.75rem' }}
              />
            ))}
          </Stack>
        )}
        {!pending && <Zeit zeit={entry.zeit} />}
      </Box>
    </Box>
  )
}
