'use client'
import React from 'react'
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  Drawer,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Typography,
  useMediaQuery,
} from '@mui/material'
import { useTheme } from '@mui/material/styles'
import {
  ArrowForward as ArrowForwardIcon,
  Close as CloseIcon,
  Search as SearchIcon,
  Send as SendIcon,
  Stop as StopIcon,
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
import type { SessionKind } from '../../lib/authSession'
import type { PilotRole } from '../../lib/roles'

export const ASSISTENT_TITLE_ID = 'assistent-titel'
export const ASSISTENT_WIDTH = 420

export const EXAMPLE_QUESTIONS = [
  'Was steht heute an?',
  'Wie war gestern?',
  'Offene WhatsApp-Bestellungen?',
  'Wer ist gerade da?',
] as const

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
      { id: newId(), role: 'user', content: question },
    ]
    setEntries([...history, { id: newId(), role: 'assistant', content: '' }])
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
          height: { xs: '100%', md: '100%' },
          maxWidth: '100%',
          display: 'flex',
          flexDirection: 'column',
        },
      }}
      sx={{ '@media print': { display: 'none' } }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 2,
          py: 1.5,
          flexShrink: 0,
        }}
      >
        <Typography
          id={ASSISTENT_TITLE_ID}
          variant="h6"
          component="h2"
          sx={{ flexGrow: 1 }}
        >
          Assistent
        </Typography>
        <Button
          size="small"
          onClick={newConversation}
          disabled={entries.length === 0}
        >
          Neues Gespräch
        </Button>
        <IconButton aria-label="Assistent schließen" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </Box>
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ px: 2, pb: 1, flexShrink: 0 }}
      >
        {HINT_TEXT}
      </Typography>
      <Divider />

      <Box
        ref={listRef}
        role="log"
        aria-live="polite"
        aria-label="Gespräch mit dem Assistenten"
        sx={{ flex: 1, overflowY: 'auto', px: 2, py: 1.5, minHeight: 0 }}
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
          <Box>
            <Typography color="text.secondary" sx={{ mb: 1.5 }}>
              Frag mich nach dem Tag, der Woche, Bestellungen oder dem
              Dienstplan. Ich sehe nur nach und ändere nichts.
            </Typography>
            <Stack direction="row" flexWrap="wrap" gap={1}>
              {EXAMPLE_QUESTIONS.map((question) => (
                <Chip
                  key={question}
                  label={question}
                  onClick={() => void ask(question)}
                  disabled={running}
                  clickable
                />
              ))}
            </Stack>
          </Box>
        )}

        <Stack spacing={2}>
          {entries.map((entry) => (
            <Message key={entry.id} entry={entry} onGo={go} />
          ))}
        </Stack>

        {running && statusLine && (
          <Stack
            direction="row"
            alignItems="center"
            spacing={1}
            sx={{ mt: 2 }}
            data-testid="assistent-status"
          >
            <CircularProgress size={16} />
            <Typography variant="body2" color="text.secondary">
              {statusLine}
            </Typography>
          </Stack>
        )}
        {notice && (
          <Alert severity="info" sx={{ mt: 2 }} data-testid="assistent-notice">
            {notice}
          </Alert>
        )}
      </Box>

      <Divider />
      <Box
        sx={{
          display: 'flex',
          gap: 1,
          alignItems: 'flex-end',
          p: 1.5,
          pb: 'calc(12px + env(safe-area-inset-bottom, 0px))',
          flexShrink: 0,
        }}
      >
        <TextField
          fullWidth
          multiline
          maxRows={4}
          size="small"
          value={input}
          onChange={(e) => setInput(e.target.value.slice(0, 1000))}
          onKeyDown={onKeyDown}
          placeholder="Frag etwas, z. B. „Wie war gestern?“"
          inputRef={inputRef}
          inputProps={{ 'aria-label': 'Frage an den Assistenten' }}
          disabled={running}
        />
        {running ? (
          <Button
            variant="outlined"
            onClick={stop}
            startIcon={<StopIcon />}
            sx={{ flexShrink: 0 }}
          >
            Stopp
          </Button>
        ) : (
          <Button
            variant="contained"
            onClick={() => void ask(input)}
            disabled={input.trim() === ''}
            startIcon={<SendIcon />}
            sx={{ flexShrink: 0 }}
          >
            Senden
          </Button>
        )}
      </Box>
    </Drawer>
  )
}

function Message({
  entry,
  onGo,
}: {
  entry: VerlaufEintrag
  onGo: (url: string) => void
}) {
  if (entry.role === 'user') {
    return (
      <Box sx={{ alignSelf: 'flex-end', maxWidth: '85%', ml: 'auto' }}>
        <Box
          sx={{
            bgcolor: 'action.selected',
            borderRadius: 2,
            px: 1.5,
            py: 1,
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
          }}
        >
          <Typography variant="body2">{entry.content}</Typography>
        </Box>
      </Box>
    )
  }
  return (
    <Box data-testid="assistent-antwort" sx={{ maxWidth: '95%' }}>
      {entry.content && (
        <Typography
          variant="body2"
          sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
        >
          {entry.content}
        </Typography>
      )}
      {entry.fehler && (
        <Alert severity="warning" sx={{ mt: entry.content ? 1 : 0 }}>
          {entry.fehler}
        </Alert>
      )}
      {entry.hinweis && (
        <Alert
          severity="info"
          variant="outlined"
          sx={{ mt: 1 }}
          data-testid="assistent-zahlenhinweis"
        >
          {entry.hinweis}
        </Alert>
      )}
      {entry.vorschlaege && entry.vorschlaege.length > 0 && (
        <Box sx={{ mt: 1.5 }}>
          <Typography variant="caption" color="text.secondary">
            Hier kannst du nachsehen:
          </Typography>
          <Stack spacing={1} sx={{ mt: 0.5 }}>
            {entry.vorschlaege.map((item) => (
              <Button
                key={item.url}
                size="small"
                variant="outlined"
                endIcon={<ArrowForwardIcon />}
                onClick={() => onGo(item.url)}
                sx={{ justifyContent: 'space-between', textAlign: 'left' }}
              >
                {`Zur Seite: ${item.label}`}
              </Button>
            ))}
          </Stack>
        </Box>
      )}
      {entry.quellen && entry.quellen.length > 0 && (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: 'block', mt: 1 }}
        >
          Quellen: {entry.quellen.join(' · ')}
        </Typography>
      )}
    </Box>
  )
}
